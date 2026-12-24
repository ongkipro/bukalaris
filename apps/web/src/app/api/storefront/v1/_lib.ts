import "server-only";
import { authenticateChannel, CounterUnavailableError, db, DomainError, getCart, idempotent, resolveClientIp, storefrontBadTokenBlocked, storefrontBadTokenHit, storefrontChannelHit, type ChannelAuth, type Replayable, type StorefrontScope } from "@bukalaris/db";
import { randomUUID } from "node:crypto";
import { z, ZodError } from "zod";

// Storefront API v1 (API-8, IAM-11): server-to-server, authenticated by a private
// channel token. The channel decides the store; JSON errors carry stable codes;
// numeric ids are strings; money is integer IDR. No CORS headers on purpose.

type Live = Extract<ChannelAuth, { ok: true }>;
export const NO_STORE = { "Cache-Control": "no-store" };

export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: NO_STORE });

export function apiError(req: Request, status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  const correlation_id = req.headers.get("x-correlation-id") ?? randomUUID();
  return json({ code, message, correlation_id, ...extra }, status);
}

/** Expected service failures → stable HTTP codes; anything else is a 500 (never leaked). */
const DOMAIN_STATUS: Record<string, number> = { not_found: 404, empty: 409, cart_checked_out: 409, store_unavailable: 403, cart_not_found: 404, idempotency_conflict: 409, idempotency_in_progress: 409, invalid_idempotency_key: 400 };

const rateLimited = (req: Request, retryAfterSec: number) => {
  const res = apiError(req, 429, "rate_limited", "Terlalu banyak permintaan. Coba lagi setelah Retry-After.");
  res.headers.set("Retry-After", String(retryAfterSec));
  return res;
};

/** T-90: a request that must be counted and could not be: nothing ran, not even the answer to a failed token. */
const uncounted = (req: Request, err: CounterUnavailableError) => {
  const res = apiError(req, 503, err.code, err.message);
  res.headers.set("Retry-After", String(err.retryAfterSec));
  return res;
};

export async function withChannel(req: Request, handler: (auth: Live) => Promise<Response>): Promise<Response> {
  try {
    return await channelRequest(req, handler);
  } catch (err) {
    if (err instanceof CounterUnavailableError) return uncounted(req, err);
    throw err;
  }
}

async function channelRequest(req: Request, handler: (auth: Live) => Promise<Response>): Promise<Response> {
  // RL-STOREFRONT-API (T-16/T-19, D-41): an IP over its failed-token budget gets 429 for every further failed token, so guessing gets no
  // answer; a valid token still passes from that IP (channel backends often share a NAT or serverless egress IP with strangers).
  const ip = resolveClientIp((name) => req.headers.get(name));
  const auth = await authenticateChannel(db(), req.headers.get("authorization"));
  if (!auth.ok) {
    if (auth.reason === "store_unavailable") return apiError(req, 403, "store_unavailable", "Toko sedang tidak menerima pesanan.");
    const blocked = await storefrontBadTokenBlocked(db(), ip);
    if (blocked !== null) return rateLimited(req, blocked);
    await storefrontBadTokenHit(db(), ip);
    return apiError(req, 401, "unauthorized", "Token channel tidak valid, kedaluwarsa atau dicabut.");
  }
  const budget = await storefrontChannelHit(db(), auth.channel.id, req.method === "GET" || req.method === "HEAD" ? "read" : "write");
  if (!budget.allowed) return rateLimited(req, budget.retryAfterSec);
  try {
    return await handler(auth);
  } catch (err) {
    if (err instanceof CounterUnavailableError) throw err;
    if (err instanceof DomainError) return apiError(req, DOMAIN_STATUS[err.code] ?? 409, err.code, err.message);
    if (err instanceof ZodError)
      return apiError(req, 422, "validation", "Data tidak valid.", {
        field_errors: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
      });
    if (err instanceof SyntaxError) return apiError(req, 400, "invalid_json", "Body harus JSON yang valid.");
    throw err;
  }
}

export const money = (amount: number) => ({ amount, currency: "IDR" as const });
/** Canonical storefront path: readable slug, else the external catalog id (never the database id). */
export const canonicalPath = (storeSlug: string, p: { catalogId: string; slug: string | null }) =>
  `/s/${storeSlug}/products/${p.slug ?? p.catalogId}`;

export function cartJson(c: Awaited<ReturnType<typeof getCart>>) {
  return {
    id: c.id,
    lines: c.lines.map((l) => ({
      variant_id: String(l.variantId),
      product_id: String(l.productId),
      title: `${l.productTitle} · ${l.variantTitle}`,
      quantity: l.quantity,
      unit_price: money(l.price),
      line_total: money(l.price * l.quantity),
    })),
    subtotal: money(c.subtotal),
  };
}

export const cartItemInput = z.strictObject({
  variant_id: z.string().regex(/^[1-9][0-9]*$/, "variant_id harus angka dalam string."),
  quantity: z.number().int().min(1).max(99),
});

/**
 * A replayable mutation (T-16/T-19): with an `Idempotency-Key` header the first successful result is stored with the mutation and a retry
 * with the same key and body gets it again (`Idempotent-Replayed: true`); the same key with another body is 409. Without the header the
 * mutation just runs. Errors are never stored: the retry evaluates again.
 */
export async function replayable(req: Request, { scope, channel }: Live, operation: string, run: (scope: StorefrontScope, body: unknown) => Promise<Replayable>): Promise<Response> {
  const text = await req.text();
  const body: unknown = JSON.parse(text);
  const r = await idempotent(scope, { channelId: channel.id, operation, key: req.headers.get("idempotency-key"), request: text }, (s) => run(s, body));
  const res = json(r.body, r.status);
  if (r.replayed) res.headers.set("Idempotent-Replayed", "true");
  return res;
}
