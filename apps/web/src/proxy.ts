import { cachedPrimaryHost, customHostStore } from "@bukalaris/db/custom-host";
import { dispatchHostPath, hostRootsFromEnv, hstsPolicyFromEnv, normalizeHostname, resolveHostSurface, surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { NextResponse, type NextRequest } from "next/server";
import { AFFILIATE_PATH_HEADER, DUPLICATE_COOKIES_HEADER, duplicateCookieList, HOST_STORE_HEADER, WWW_REDIRECT_HEADER } from "./lib/host-header";
import { REQUEST_ID_COOKIE, REQUEST_ID_HEADER, validRequestId } from "./lib/request-id";
import { CSP_HEADER, contentSecurityPolicy, HSTS_HEADER, hstsValue, newNonce, NONCE_HEADER } from "./lib/security-headers";

/**
 * The image routes, which send their own sandboxing CSP (`imageResponse`, lib/media.ts): a product image and the store logo (T-136)
 * under `/s/<slug>` (the store host's paths are tested after its rewrite), and the Seller Admin image routes. Matched against the
 * path the request is served at, and only when the host serves it (T-136 review finding 3): a 404 page, whatever its path, keeps the CSP.
 */
const IMAGE_ROUTE = /^\/s\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:media|logo)\/[0-9]{1,15}$|^\/seller\/(?:(?:products\/[0-9]{1,15}\/)?media|settings\/logo)\/[0-9]{1,15}$/;
/** T-113: the two proof-of-transfer download routes (HTTP-34, HTTP-35) set their own sandboxing CSP; anchored, case-insensitive UUID. */
const PROOF_DOWNLOAD = /^\/(?:o\/[^/]+|seller\/orders\/[0-9]{1,15})\/proof\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[1-3]$/i;

/**
 * Storefront host resolution (TEN-2, DOM-1 subset): `<slug>.<STORE_ROOT_DOMAIN>`
 * is rewritten to `/s/<slug>/...`; platform surfaces live on `PLATFORM_ROOT_DOMAIN` (ADR-0014, T-102; unset = the
 * store root). Hosted checkout and auth stay at their own paths. The internal header is always overwritten so a client cannot forge it.
 * Also stamps the per-request security headers (SEC-14): nonce CSP on HTML routes and
 * HSTS when `HSTS_MAX_AGE` is set and the request arrived over HTTPS (T-94; runtime env, so it cannot
 * live in next.config.ts, which is evaluated at build time).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host");
  const roots = hostRootsFromEnv(process.env);
  // T-15 (DOM-2): which store, if any, a host outside both roots serves, and the primary host of the store asked for. Probes ask nothing: they must
  // answer while the database is away. A lookup that fails is a 503 without store data, never "no such store" and never another store.
  const forwarded = request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() || null;
  const custom = new Map<string, string | null>();
  let primary: string | null | undefined;
  if (pathname !== "/api/health" && pathname !== "/api/ready") {
    try {
      for (const name of new Set([host, forwarded])) if (name) custom.set(normalizeHostname(name), await customHostStore(name));
      const surface = resolveHostSurface(host, roots, (name) => custom.get(name) ?? null);
      if (surface.kind === "store" && (request.method === "GET" || request.method === "HEAD")) primary = await cachedPrimaryHost(surface.slug);
    } catch (err) {
      const requestId = crypto.randomUUID();
      console.error(JSON.stringify({ level: "error", event: "proxy.host_lookup", requestId, message: err instanceof Error ? err.name : "unknown" }));
      return new NextResponse(null, { status: 503, headers: { "cache-control": "no-store", "retry-after": "5", [REQUEST_ID_HEADER]: requestId } });
    }
  }
  const customDomainStore = (name: string) => custom.get(name) ?? null;
  // T-82 #31: after a successful hydrated Server Action redirect, Next renders the target with an internal
  // fetch to its listener origin, so the app sees Host=localhost (one-host path mode, no session) while the
  // browser's real host survives only in x-forwarded-host. Rendering that request would show the wrong surface
  // (login, wrong CSRF binding). Refuse it instead: Next then sends the redirect without Flight data and the
  // browser navigates itself with its real Host. x-forwarded-host is only ever used to REFUSE, never to choose
  // a surface or grant authority, so a forged value can only deny the forger's own request.
  if (forwarded && misdirectedInternalRender(host, forwarded, customDomainStore)) {
    // Traceable without echoing the forwarded value (review 089b6b7e).
    return new NextResponse(null, { status: 421, headers: { "cache-control": "no-store", [REQUEST_ID_HEADER]: crypto.randomUUID() } });
  }
  const headers = new Headers(request.headers);
  headers.delete(HOST_STORE_HEADER);
  headers.delete(WWW_REDIRECT_HEADER);
  headers.delete(AFFILIATE_PATH_HEADER);
  // T-130 (D-58): the T82 refusal of repeated session and cart cookies needs the raw header, which only the proxy still sees.
  const duplicates = duplicateCookieList(request.headers.get(DUPLICATE_COOKIES_HEADER), request.headers.get("cookie") ?? "");
  if (duplicates) headers.set(DUPLICATE_COOKIES_HEADER, duplicates);
  else headers.delete(DUPLICATE_COOKIES_HEADER);
  // Correlation id (OBS): minted here. An inbound x-request-id is honoured only with
  // TRUST_PROXY_REQUEST_ID=1, i.e. when the reverse proxy in front is known to set or overwrite
  // it; otherwise a client could pick the id its log lines carry. Never identity or authorization.
  const inbound = process.env.TRUST_PROXY_REQUEST_ID === "1" ? request.headers.get(REQUEST_ID_HEADER) : null;
  const requestId = validRequestId(inbound) ? inbound : crypto.randomUUID();
  headers.set(REQUEST_ID_HEADER, requestId);
  const https = (request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "")) === "https";
  const hsts = hstsValue(hstsPolicyFromEnv(process.env), { https, host, roots: [roots.platform, roots.store] });
  const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
  const decision = dispatchHostPath({
    host,
    rootDomain: roots,
    customDomainStore,
    primaryHost: primary,
    pathname,
    search: request.nextUrl.search,
    method: request.method,
    proto,
    devOutbox: process.env.DEV_OUTBOX === "1" && process.env.NODE_ENV !== "production",
    checkoutOrigin: surfaceOriginsFromEnv(process.env).checkoutOrigin,
  });
  // JSON API routes carry no HTML, and the image routes (`IMAGE_ROUTE`) set their own sandboxing CSP in lib/media.ts, which a proxy
  // header would overwrite. T-113: so do the proof-of-transfer downloads (`.../proof/<uuid>/<n>`, payments/proof-store.ts `proofResponse`).
  // Both are recognised on the path the host serves (after a store host's rewrite), so a refused or redirected path keeps the CSP.
  // Everything else gets a fresh nonce that Next reads from the request header and applies to its inline scripts.
  const served = decision.action === "rewrite" ? decision.pathname : decision.action === "pass" ? pathname : null;
  if (served?.startsWith("/affiliate")) headers.set(AFFILIATE_PATH_HEADER, served + request.nextUrl.search);
  const ownCsp = served !== null && (IMAGE_ROUTE.test(served) || PROOF_DOWNLOAD.test(served) || /^\/dev\/outbox\/\d+$/.test(served));
  let csp: string | null = null;
  if (!pathname.startsWith("/api/") && !ownCsp) {
    const nonce = newNonce();
    csp = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development", https });
    headers.set(NONCE_HEADER, nonce);
    headers.set(CSP_HEADER, csp);
  }
  const finish = (res: NextResponse) => {
    res.headers.set(REQUEST_ID_HEADER, requestId);
    if (!decision.noCookies) {
      res.cookies.set(REQUEST_ID_COOKIE, requestId, { path: "/", sameSite: "lax", maxAge: 300 });
    }
    if (csp) res.headers.set(CSP_HEADER, csp);
    if (hsts) res.headers.set(HSTS_HEADER, hsts);
    return res;
  };
  if (decision.action === "not_found") {
    const url = request.nextUrl.clone();
    url.pathname = "/_not-found";
    return finish(NextResponse.rewrite(url, { status: 404, request: { headers } }));
  }
  if (decision.action === "redirect") {
    if (decision.surface === "www" || decision.surface === "store_apex") {
      // Emit the apex Location from a route response, outside Next's middleware redirect relativization.
      headers.set(WWW_REDIRECT_HEADER, decision.location);
      const url = request.nextUrl.clone();
      url.pathname = "/api/internal/www-redirect";
      return finish(NextResponse.rewrite(url, { request: { headers } }));
    }
    const res = NextResponse.redirect(new URL(decision.location), decision.status);
    // A browser may keep a 308 for ever: once the owner picks another primary host, a kept one would send it round in circles.
    if (decision.toPrimary) res.headers.set("cache-control", "no-store");
    return finish(res);
  }
  if (decision.storeSlug) {
    headers.set(HOST_STORE_HEADER, decision.storeSlug);
  }
  if (decision.action === "rewrite") {
    const url = request.nextUrl.clone();
    url.pathname = decision.pathname;
    return finish(NextResponse.rewrite(url, { request: { headers } }));
  }
  return finish(NextResponse.next({ request: { headers } }));
}

/**
 * True when the first x-forwarded-host names a different surface than Host. Locally the internal render arrives as
 * localhost (local_path); with a real root domain the same listener host resolves to `unknown`, so the comparison is
 * by resolved surface rather than by "is localhost". Ordinary requests (Next sets x-forwarded-host = Host, and a
 * Host-preserving reverse proxy does the same) never differ.
 */
function misdirectedInternalRender(host: string | null, forwarded: string, customDomainStore: (name: string) => string | null) {
  const roots = hostRootsFromEnv(process.env);
  const key = (name: string | null) => JSON.stringify(resolveHostSurface(name, roots, customDomainStore));
  return key(host) !== key(forwarded);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/).*)"],
};
