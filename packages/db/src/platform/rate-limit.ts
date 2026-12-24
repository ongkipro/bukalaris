import { sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { rateLimit } from "../schema.ts";
import { buyerFingerprint } from "../buyer/fingerprint.ts";
import { findDatabaseIdentityError } from "./db-identity.ts";
import { DomainError } from "./scoped.ts";

// The fixed-window counter shared by checkout (T-30, SEC-16) and the affiliate click and code limits (T-52, RL-CLICK, RL-CODE): one upsert per key in
// Postgres, no extra service. A key never holds a raw contact or client address: callers pass opaque ids or keyed fingerprints,
// and a client address is passed only as the `:ip:` dimension, which `storedKey` replaces by a keyed fingerprint (T-132).

export type LimitRule = { limit: number; windowSec: number };

/**
 * T-90 (PR-14): what a caller does when the counter store fails. `closed` (the default, so a new bucket is safe until decided otherwise):
 * the request is refused with `CounterUnavailableError`. `open`: the request passes uncounted; only for storefront reads, referral
 * clicks and ad signals, where a refusal costs the buyer more than an uncounted request.
 */
export type CounterFailure = "closed" | "open";

/** Seconds a refused caller is asked to wait: long enough not to feed a retry storm, short enough never to look like a lockout. */
export const COUNTER_RETRY_SEC = 30;
/** The temporary refusal of a `closed` bucket: no bucket, key or database text in it, and no `cause` (a driver error can quote the key). */
export class CounterUnavailableError extends DomainError {
  readonly retryAfterSec = COUNTER_RETRY_SEC;
  constructor() {
    super("temporarily_unavailable", `Layanan sedang sibuk. Coba lagi dalam ${COUNTER_RETRY_SEC} detik.`);
  }
}

const SIGNAL_EVERY_MS = 60_000;
const signals = new Map<string, { at: number; suppressed: number }>();
/**
 * One log line per bucket, outcome and minute in this process, with the number held back since the last one. It names the first segment of the key
 * (always a literal of the caller; for sign-in also the surface) and an error code only: keys hold ids and fingerprints, and driver messages can
 * quote them. A failure without a code (key ring, wrong database role) is named by its own code word or its error class.
 */
function signalCounterFailure(key: string, outcome: "refused" | "allowed" | "not_refunded", err: unknown): void {
  const bucket = /^auth:[a-z]+/.exec(key)?.[0] ?? key.split(":", 1)[0]!;
  const id = `${bucket}:${outcome}`;
  const last = signals.get(id);
  const now = Date.now();
  if (last && now - last.at < SIGNAL_EVERY_MS) return void last.suppressed++;
  signals.set(id, { at: now, suppressed: 0 });
  const e = err as { code?: unknown; name?: unknown; message?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.cause?.code ?? e?.code ?? (typeof e?.message === "string" && /^[a-z_]{3,60}$/.test(e.message) ? e.message : e?.name);
  console.error(JSON.stringify({ ts: new Date(now).toISOString(), level: "error", event: "rate_limit_store_failed", bucket, outcome, code: typeof code === "string" ? code : "unknown", suppressed: last?.suppressed ?? 0 }));
}
/** A `closed` failure: signalled, then the one temporary refusal. A pool on the wrong database role stays its own error (SEC-25). */
function refuseUncounted(key: string, err: unknown): never {
  if (findDatabaseIdentityError(err)) throw err;
  signalCounterFailure(key, "refused", err);
  throw new CounterUnavailableError();
}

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

/**
 * Count one hit on `key` in its current window; returns the count and seconds until the window ends. When the counter store fails, a
 * `closed` bucket throws `CounterUnavailableError` and an `open` one answers a count of 0 (T-90).
 */
export async function hit(exec: Executor, key: string, rule: LimitRule, onFailure: CounterFailure = "closed"): Promise<{ count: number; retryAfterSec: number }> {
  const stored = storedKey(key); // outside the try: a missing key ring is a configuration error, not a failing counter store
  try {
    // Inside a caller's transaction a failed statement aborts everything after it; an open bucket must leave that transaction usable.
    if (onFailure === "open" && "rollback" in exec) return await exec.transaction((tx) => count(tx, stored, rule));
    return await count(exec, stored, rule);
  } catch (err) {
    if (onFailure === "closed" || findDatabaseIdentityError(err)) return refuseUncounted(key, err);
    signalCounterFailure(key, "allowed", err);
    return { count: 0, retryAfterSec: 1 };
  }
}

async function count(exec: Executor, stored: string, rule: LimitRule): Promise<{ count: number; retryAfterSec: number }> {
  const rows = (await exec.execute(sql`
    insert into ${rateLimit} (key, window_start, count)
    values (${stored}, to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec}), 1)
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
 * never a bypass (T-90 class `closed`).
 *
 * T-90: a path that is not one of the auth endpoints (`knownPath`) shares one `*` budget per client, so an anonymous client cannot
 * create a counter row per made-up path or per `/reset-password/<token>`.
 */
export function authRateLimitStorage(exec: () => Executor, surface: string, knownPath: (path: string) => boolean = () => true) {
  return {
    async consume(key: string, rule: { window: number; max: number }): Promise<{ allowed: boolean; retryAfter: number | null }> {
      const bucket = `auth:${surface}:`;
      try {
        const at = key.indexOf("|") + 1;
        const client = knownPath(key.slice(at)) ? key : `${key.slice(0, at)}*`;
        const { count, retryAfterSec } = await hit(exec(), `${bucket}${buyerFingerprint("rate.auth_client", "ip", client)}`, { limit: rule.max, windowSec: rule.window });
        return count <= rule.max ? { allowed: true, retryAfter: null } : { allowed: false, retryAfter: retryAfterSec };
      } catch (err) {
        if (!(err instanceof CounterUnavailableError)) signalCounterFailure(bucket, "refused", err); // failed before the counter: no pool or no key ring
        return { allowed: false, retryAfter: rule.window };
      }
    },
  };
}

/** The count of `key` in its current window without counting a hit (0 when the window has no row yet). Always `closed`: only guess limits peek. */
export async function peekHits(exec: Executor, key: string, rule: LimitRule): Promise<number> {
  const stored = storedKey(key);
  try {
    const rows = (await exec.execute(sql`
      select count from ${rateLimit}
      where key = ${stored} and window_start = to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec})
    `)) as unknown as { count: number }[];
    return Number(rows[0]?.count ?? 0);
  } catch (err) {
    return refuseUncounted(key, err);
  }
}

/**
 * Give back one slot in the current window (e.g. after a correct step-up code so legitimate uses never lock out). Never throws: the code was
 * already right, and a slot that could not be given back ends with its window. Call it on a pool, not inside a transaction.
 */
export async function refundHit(exec: Executor, key: string, rule: LimitRule): Promise<void> {
  try {
    await exec.execute(sql`
      update ${rateLimit} set count = greatest(count - 1, 0)
      where key = ${storedKey(key)} and window_start = to_timestamp(floor(extract(epoch from now()) / ${rule.windowSec}) * ${rule.windowSec})
    `);
  } catch (err) {
    signalCounterFailure(key, "not_refunded", err);
  }
}
