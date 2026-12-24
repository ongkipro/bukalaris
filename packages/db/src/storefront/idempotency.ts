import { createHash } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { pgCode } from "../ops/capabilities.ts";
import { DomainError, type StorefrontScope } from "../platform/scoped.ts";
import { hit, peekHits } from "../platform/rate-limit.ts";
import { inStore } from "../platform/tenant.ts";
import { storefrontIdempotency } from "./schema-channels.ts";

/** Replay retention (openapi `IdempotencyKey`: at least 24 hours). */
export const IDEMPOTENCY_RETENTION_HOURS = 24;
const KEY_RE = /^[\x21-\x7e]{16,128}$/;

export type Replayable = { status: number; body: unknown };

/**
 * Run a Storefront API mutation at most once per (store, channel, operation, key). The claim row, the mutation and the stored response share
 * one store transaction: a failed mutation leaves no claim (the retry runs again), a concurrent duplicate waits on the primary key and then
 * replays, and a different request body under the same key is refused (`idempotency_conflict`, 409). Without a key the mutation just runs.
 */
export async function idempotent(
  scope: StorefrontScope,
  k: { channelId: number; operation: string; key: string | null; request: string },
  run: (scope: StorefrontScope) => Promise<Replayable>,
): Promise<Replayable & { replayed: boolean }> {
  if (k.key === null) return { ...(await run(scope)), replayed: false };
  if (!KEY_RE.test(k.key)) throw new DomainError("invalid_idempotency_key", "Idempotency-Key harus 16 sampai 128 karakter ASCII yang terlihat.");
  const requestSha256 = createHash("sha256").update(`${k.operation}\n${k.request}`).digest("hex");
  return inStore(scope, async (s) => {
    const id = { storeId: s.storeId, channelId: k.channelId, operation: k.operation, key: k.key! };
    // A duplicate waits on the first request's uncommitted claim; bounded, so a burst of retries cannot hold the pool (then: retry later).
    await s.exec.execute(sql`select set_config('lock_timeout', '5s', true)`);
    const [claimed] = await s.exec
      .insert(storefrontIdempotency)
      .values({ ...id, requestSha256 })
      .onConflictDoNothing()
      .returning({ key: storefrontIdempotency.key })
      .catch((err) => {
        if (pgCode(err) === "55P03") throw new DomainError("idempotency_in_progress", "Permintaan dengan Idempotency-Key ini masih diproses. Coba lagi sebentar.");
        throw err;
      });
    await s.exec.execute(sql`select set_config('lock_timeout', '0', true)`);
    if (!claimed) {
      const [prev] = await s.exec
        .select()
        .from(storefrontIdempotency)
        .where(and(eq(storefrontIdempotency.storeId, id.storeId), eq(storefrontIdempotency.channelId, id.channelId), eq(storefrontIdempotency.operation, id.operation), eq(storefrontIdempotency.key, id.key)));
      if (!prev || prev.requestSha256 !== requestSha256 || prev.statusCode === null)
        throw new DomainError("idempotency_conflict", "Idempotency-Key ini sudah dipakai untuk permintaan lain. Pakai kunci baru.");
      return { status: prev.statusCode, body: prev.response, replayed: true };
    }
    const result = await run(s);
    await s.exec
      .update(storefrontIdempotency)
      .set({ statusCode: result.status, response: result.body as never })
      .where(and(eq(storefrontIdempotency.storeId, id.storeId), eq(storefrontIdempotency.channelId, id.channelId), eq(storefrontIdempotency.operation, id.operation), eq(storefrontIdempotency.key, id.key)));
    return { ...result, replayed: false };
  });
}

/** Cleanup (platform pool): replay records older than the retention window. */
export async function purgeIdempotency(exec: Executor): Promise<number> {
  const rows = await exec
    .delete(storefrontIdempotency)
    .where(lt(storefrontIdempotency.createdAt, sql`now() - ${IDEMPOTENCY_RETENTION_HOURS} * interval '1 hour'`))
    .returning({ key: storefrontIdempotency.key });
  return rows.length;
}

/**
 * RL-STOREFRONT-API (T-16/T-19, docs/16): every authenticated request counts against its channel; failed token checks count against the
 * client IP, and an IP over that budget is refused before the token is even looked up (no token-guessing oracle). Engineering defaults on
 * the shared `rate_limit` counter, sized for a server-to-server backend; the fixed-window ceiling of docs/DECISIONS.md applies.
 */
export const RL_STOREFRONT_API = { channel: { limit: 300, windowSec: 60 }, badToken: { limit: 20, windowSec: 600 } } as const;

/** T-90: when the counter store fails a read passes uncounted; a cart write is refused with the temporary error. */
export async function storefrontChannelHit(exec: Executor, channelId: number, access: "read" | "write"): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const { count, retryAfterSec } = await hit(exec, `sfapi:channel:${channelId}`, RL_STOREFRONT_API.channel, access === "read" ? "open" : "closed");
  return { allowed: count <= RL_STOREFRONT_API.channel.limit, retryAfterSec };
}

/** Seconds until the bad-token window of `ip` ends while it is over budget; null when the IP may try. Without an IP the dimension is skipped. */
export async function storefrontBadTokenBlocked(exec: Executor, ip: string | undefined): Promise<number | null> {
  if (!ip) return null;
  const rule = RL_STOREFRONT_API.badToken;
  if ((await peekHits(exec, `sfapi:badtoken:ip:${ip}`, rule)) < rule.limit) return null; // the address is stored as a keyed fingerprint (T-132)
  return rule.windowSec - (Math.floor(Date.now() / 1000) % rule.windowSec); // app clock: skew only shifts the hint
}

export async function storefrontBadTokenHit(exec: Executor, ip: string | undefined): Promise<void> {
  if (ip) await hit(exec, `sfapi:badtoken:ip:${ip}`, RL_STOREFRONT_API.badToken);
}
