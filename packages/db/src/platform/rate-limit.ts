import { sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { rateLimit } from "../schema.ts";
import { buyerFingerprint } from "../buyer/fingerprint.ts";

// The fixed-window counter shared by checkout (T-30, SEC-16) and the affiliate click and code limits (T-52, RL-CLICK, RL-CODE): one upsert per key in
// Postgres, no extra service. A key never holds a raw contact or client address: callers pass opaque ids or keyed fingerprints,
// and a client address is passed only as the `:ip:` dimension, which `storedKey` replaces by a keyed fingerprint (T-132).

export type LimitRule = { limit: number; windowSec: number };

/**
 * PRIV-1 (T-132, D-62): the key as stored. Callers pass `<scope>:ip:<address>` (or `ip:<address>`); the table holds
 * `<scope>:ip:<key id>.<hmac>`, the keyed fingerprint of scope and address under the current buyer-fingerprint key (`buyerFingerprint`,
 * purpose `rate.client_ip`), never the address. With the scope in the input, one client cannot be linked across limiters or stores.
 * Not idempotent: pass the key as built, never a key read back from the table. A key rotation starts new counters, which is harmless:
 * a window lasts a day at most.
 */
export function storedKey(key: string): string {
  const m = /(^|:)ip:/.exec(key);
  if (!m) return key;
  const at = m.index + (m[1] ?? "").length; // where `ip:` starts
  return `${key.slice(0, at)}ip:${buyerFingerprint("rate.client_ip", "ip", `${key.slice(0, m.index)}\0${key.slice(at + 3)}`)}`;
}

/** Count one hit on `key` in its current window; returns the count and seconds until the window ends. */
export async function hit(exec: Executor, key: string, rule: LimitRule): Promise<{ count: number; retryAfterSec: number }> {
  const rows = (await exec.execute(sql`
    insert into ${rateLimit} (key, window_start, count)
    values (${storedKey(key)}, to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec}), 1)
    on conflict (key, window_start) do update set count = ${rateLimit}.count + 1
    returning count, ceil(extract(epoch from (window_start + ${rule.windowSec} * interval '1 second' - now())))::int as retry_after_sec
  `)) as unknown as { count: number; retry_after_sec: number }[];
  return { count: Number(rows[0]!.count), retryAfterSec: Math.max(1, Number(rows[0]!.retry_after_sec)) };
}

/**
 * Better Auth rate-limit storage on the shared counter (T-83, RL-LOGIN). Every web instance and every restart reads the
 * same Postgres rows, so the sign-in/reset budgets Better Auth computes (`rule`: its own numeric bounds, unchanged) are
 * global per surface and client key instead of per process. Better Auth's key is `<ip>|<path>`; it is stored only as a
 * keyed fingerprint under `auth:<surface>:` (purpose `rate.auth_client`, T-132, D-62), so the table never holds a raw IP and the key
 * length is bounded.
 *
 * Fixed window (`hit`) instead of Better Auth's rolling window: the same limit per window, with the usual boundary
 * ceiling (up to 2x the limit across two adjacent windows), recorded in docs/DECISIONS.md.
 *
 * A failing counter store refuses the request (`allowed: false`, retry after one window): a bounded, recoverable 429,
 * never a bypass. Broader per-bucket failure policy is T-90.
 */
export function authRateLimitStorage(exec: () => Executor, surface: string, onError: (err: unknown) => void = () => {}) {
  return {
    async consume(key: string, rule: { window: number; max: number }): Promise<{ allowed: boolean; retryAfter: number | null }> {
      try {
        const { count, retryAfterSec } = await hit(exec(), `auth:${surface}:${buyerFingerprint("rate.auth_client", "ip", key)}`, { limit: rule.max, windowSec: rule.window });
        return count <= rule.max ? { allowed: true, retryAfter: null } : { allowed: false, retryAfter: retryAfterSec };
      } catch (err) {
        onError(err);
        return { allowed: false, retryAfter: rule.window };
      }
    },
  };
}

/** The count of `key` in its current window without counting a hit (0 when the window has no row yet). */
export async function peekHits(exec: Executor, key: string, rule: LimitRule): Promise<number> {
  const rows = (await exec.execute(sql`
    select count from ${rateLimit}
    where key = ${storedKey(key)} and window_start = to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec})
  `)) as unknown as { count: number }[];
  return Number(rows[0]?.count ?? 0);
}

/** Give back one slot in the current window (e.g. after a correct step-up code so legitimate uses never lock out). */
export async function refundHit(exec: Executor, key: string, rule: LimitRule): Promise<void> {
  await exec.execute(sql`
    update ${rateLimit} set count = greatest(count - 1, 0)
    where key = ${storedKey(key)} and window_start = to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec})
  `);
}
