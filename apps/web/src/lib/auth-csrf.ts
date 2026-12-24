import "server-only";
import { customHostCandidate, DomainError, orderForIdempotentReplay, ownsOpenCart, type StorefrontScope } from "@bukalaris/db";
import { hostRootsFromEnv, resolveHostSurface, surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { createCookieGetter, getCookies, parseCookies } from "better-auth/cookies";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { withError } from "./errors";
import { cache } from "react";
import { authForHost, surfaceSecret } from "./auth";
import { createCsrfToken, csrfFormToken, validCsrfOrigin, validCsrfToken, type CsrfBinding } from "./auth-csrf-token.mts";
import { STORE_COOKIE } from "./context";
import { DUPLICATE_COOKIES_HEADER, duplicateCookieNames, HOST_STORE_HEADER } from "./host-header";
import { cartCookie } from "./storefront";

const refuse = () => new DomainError("csrf", "Sesi formulir berubah. Muat ulang halaman, lalu coba lagi.");
// T82: a repeated session or cart cookie is ambiguous. The proxy's list covers pages and actions, whose cookie header Next
// may already have merged by name (T-130, D-58); the raw header covers requests whose headers arrive as sent.
const duplicatedCookie = (h: Headers, name: string) =>
  duplicateCookieNames(h.get("cookie") ?? "").includes(name) || (h.get(DUPLICATE_COOKIES_HEADER) ?? "").split(",").includes(name);

/** Read-only session resolution; never refresh a session merely to issue/check a token. */
export async function portalCsrfContext(h: Headers) {
  const selected = authForHost(h.get("host"));
  if (!selected) return null;
  const { surface, auth, origin } = selected;
  const pendingName = createCookieGetter(auth.options)("two_factor").name;
  const names = [getCookies(auth.options).sessionToken.name, pendingName];
  const raw = h.get("cookie") ?? "";
  const ambiguous = names.some((name) => duplicatedCookie(h, name));
  const secret = surfaceSecret(surface, process.env) ?? "";
  if (ambiguous) return { surface, origin, secret, binding: null, ambiguous };
  const current = await auth.api.getSession({ headers: h, query: { disableCookieCache: true, disableRefresh: true } });
  // The native endpoint still authenticates/expires/consumes this challenge. Its MAC only protects the request intent.
  const pending = parseCookies(raw).get(pendingName);
  if (pending && pending.length > 4096) return { surface, origin, secret, binding: null, ambiguous: true };
  const binding: CsrfBinding | null = current
    ? { kind: "session", surface, origin, id: current.session.id, store: parseCookies(raw).get(STORE_COOKIE) }
    : pending ? { kind: "pending-mfa", surface, origin, id: pending } : null;
  return { surface, origin, secret, binding, ambiguous };
}

const requestPortalContext = cache(async () => portalCsrfContext(await headers()));

/** Only the opaque MAC crosses into rendered HTML; no session identifier or signing material does. */
export async function portalCsrfToken(): Promise<string | null> {
  const context = await requestPortalContext();
  return context?.binding?.kind === "session" ? createCsrfToken(context.binding, context.secret) : null;
}

/** Original-action check. Redirect forms may name their server-controlled internal recovery route; state actions catch the DomainError. */
export async function requirePortalCsrf(input: unknown, failurePath?: string): Promise<void> {
  const context = await requestPortalContext();
  const token = typeof input === "string" ? input : csrfFormToken(input);
  if (!context || context.ambiguous || context.binding?.kind !== "session" || !validCsrfOrigin(await headers(), context.origin) || !validCsrfToken(token, context.binding, context.secret)) {
    const error = refuse();
    if (failurePath) redirect(withError(failurePath, error.message));
    throw error;
  }
  if (input instanceof FormData) input.delete("_csrf");
}

async function cartCsrfContext(scope: StorefrontScope) {
  const h = await headers();
  const host = h.get("host");
  const roots = hostRootsFromEnv(process.env);
  // T-15: a store's own domain is a store host too. The proxy resolved it and names the store in a header that no client can set.
  const served = h.get(HOST_STORE_HEADER);
  const surface = resolveHostSurface(host, roots, () => served);
  const origins = surfaceOriginsFromEnv();
  let origin: string;
  if (surface.kind === "local_path") origin = origins.platformOrigin;
  else if (surface.kind === "checkout") origin = origins.checkoutOrigin;
  else if (surface.kind === "store" && surface.slug === scope.storeSlug) {
    const configured = new URL(origins.platformOrigin);
    // The store host lives on the store root (ADR-0014); scheme and port come from the configured platform origin.
    configured.hostname = customHostCandidate(host, roots) ?? `${scope.storeSlug}.${roots.store}`;
    origin = configured.origin;
  } else throw refuse();
  // Configuration, never Origin/forwarded headers, selects the MAC audience. Next may render a redirect through its internal loopback host.
  const hostMatches = new URL(origin).host.toLowerCase() === host?.trim().toLowerCase();
  if (duplicatedCookie(h, cartCookie(scope.storeId))) throw refuse();
  const id = (await cookies()).get(cartCookie(scope.storeId))?.value;
  const binding: CsrfBinding = { kind: "cart", surface: surface.kind, origin, storeId: scope.storeId, id: id && await ownsOpenCart(scope, id) ? id : null };
  return { binding, secret: process.env.BETTER_AUTH_SECRET ?? "", hostMatches, cartId: id };
}

export async function cartCsrfToken(scope: StorefrontScope): Promise<string> {
  const { binding, secret } = await cartCsrfContext(scope);
  return createCsrfToken(binding, secret);
}

export async function requireCartCsrf(scope: StorefrontScope, data: unknown, opts: { idempotentCheckout?: boolean } = {}): Promise<void> {
  const { binding, secret, hostMatches, cartId } = await cartCsrfContext(scope);
  // Strict request-host matching belongs to mutation enforcement, not read-only token issuance during an internal redirect render.
  if (!hostMatches || !validCsrfOrigin(await headers(), binding.origin)) throw refuse();
  const token = csrfFormToken(data);
  if (!validCsrfToken(token, binding, secret) && !(opts.idempotentCheckout && await idempotentCheckoutReplay(scope, data, cartId, token, binding, secret))) throw refuse();
  if (data instanceof FormData) data.delete("_csrf");
}

/**
 * T-97: a duplicate submit of one rendered checkout form arrives after the first submit closed the cart, so the live binding
 * is now the empty-cart binding and the form's token no longer matches. It is still accepted when ALL hold: the token is the
 * MAC of this same cart while it was open (same surface, origin, store and cart id: a token rendered for another cart, store,
 * host or an anonymous cart cannot match), and this store already holds the order for this cart under the form's own
 * idempotency key. `placeOrder` then only replays that order; it never creates one for a closed cart.
 */
async function idempotentCheckoutReplay(scope: StorefrontScope, data: unknown, cartId: string | undefined, token: string | undefined, binding: CsrfBinding, secret: string): Promise<boolean> {
  if (!cartId || binding.kind !== "cart" || binding.id !== null || !(data instanceof FormData)) return false;
  if (!validCsrfToken(token, { ...binding, id: cartId }, secret)) return false;
  return (await orderForIdempotentReplay(scope, cartId, data.get("idempotencyKey"))) !== null;
}
