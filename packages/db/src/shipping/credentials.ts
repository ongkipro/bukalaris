import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import type { Db, Tx } from "../client.ts";

// Sealed provider credentials (ADR-0007 decision 6, ADR-0013 decision 5): AES-256-GCM under a purpose-separated keyring with `key_id`
// versioning. `shipping_credentials` seals Mengantar keys (Partner-provisioned and, since T-104, the seller's own); `payment_credentials`
// seals the seller's own AutoLaris key. The additional data binds purpose, store, account row and account kind, so an envelope copied to
// another store's row (or to another kind) never opens. `integration_tokens` (T-133, D-63) is the ring of the Meta and TikTok server
// tokens; their envelope is `storefront/signals.ts` `sealToken`, only the ring is shared.

export type CredentialPurpose = "shipping_credentials" | "payment_credentials" | "integration_tokens";
export type ShippingKey = { keyId: string; key: Buffer };
const RING_ENV: Record<CredentialPurpose, string> = { shipping_credentials: "KEYRING_SHIPPING_CREDENTIALS", payment_credentials: "KEYRING_PAYMENT_CREDENTIALS", integration_tokens: "KEYRING_INTEGRATION_TOKENS" };
const LABEL: Record<CredentialPurpose, string> = { shipping_credentials: "shipping", payment_credentials: "payment", integration_tokens: "integration" };
/** The same reading as `tokenKey` (INTEGRATION_TOKEN_KEY is 32 bytes in hex OR base64): a key reused under the other encoding must still be recognised. */
const keyBytes = (raw: string): Buffer => (/^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64"));
const ringValues = (raw: string | undefined) => (raw ?? "").split(",").map((x) => x.slice(x.indexOf(":") + 1));

export function credentialKeyring(purpose: CredentialPurpose, env: NodeJS.ProcessEnv = process.env): ShippingKey[] {
  const label = LABEL[purpose];
  const fail = () => { throw new Error(`${label}_key_unavailable`); };
  const ring = (env[RING_ENV[purpose]] ?? "").split(",").map((entry) => {
    const colon = entry.indexOf(":");
    const keyId = entry.slice(0, colon), encoded = entry.slice(colon + 1);
    const key = Buffer.from(encoded, "base64");
    if (colon < 1 || !/^[A-Za-z0-9_-]+$/.test(keyId) || key.length !== 32 || key.toString("base64") !== encoded) fail();
    return { keyId, key };
  });
  if (!ring.length || new Set(ring.map((k) => k.keyId)).size !== ring.length) fail();
  // Every other purpose's keys. `INTEGRATION_TOKEN_KEY` is the integration ring's own legacy key (D-63): that ring may repeat it.
  const otherRings = (Object.keys(RING_ENV) as CredentialPurpose[]).filter((p) => p !== purpose).flatMap((p) => ringValues(env[RING_ENV[p]]));
  const others = [purpose === "integration_tokens" ? undefined : env.INTEGRATION_TOKEN_KEY, ...otherRings, ...ringValues(env.KEYRING_TAX_IDENTITY), ...ringValues(env.KEYRING_BUYER_FINGERPRINT), env.IDENTITY_FINGERPRINT_KEY?.split(":").at(-1)];
  if (ring.some((k) => others.some((s) => s && k.key.equals(keyBytes(s))))) throw new Error(`${label}_key_purpose_reused`);
  return ring;
}
export const shippingKeyring = (env: NodeJS.ProcessEnv = process.env) => credentialKeyring("shipping_credentials", env);
export const paymentKeyring = (env: NodeJS.ProcessEnv = process.env) => credentialKeyring("payment_credentials", env);
export const integrationKeyring = (env: NodeJS.ProcessEnv = process.env) => credentialKeyring("integration_tokens", env);

/** The codes of a value that does not open under the key it names: one row's failure. A key the server lacks is not (`*_key_unavailable`). */
const UNREADABLE = new Set(["token_unreadable", "shipping_envelope_invalid", "payment_envelope_invalid"]);
/** The codes of a key the server lacks for a row: removed too early, or `INTEGRATION_TOKEN_KEY` unset or malformed while a `v1` token remains. */
const KEY_MISSING = new Set(["shipping_key_unavailable", "payment_key_unavailable", "integration_key_unavailable", "no_token_key", "bad_token_key"]);
/**
 * Why a re-seal sweep may skip a row, or null when the failure is not the row's own. A row's own failure is a value that does not open under
 * the key it names (its code above) or a database refusal of this row's write: SQLSTATE class 22 (data), 23 (integrity), 40 (rollback:
 * deadlock, serialization) or P0 (a trigger's raise). A key the server lacks is `resealKeyMissing`. Anything else would fail every row the
 * same way, so it fails the job at once, which the job system retries: a lost connection, a missing grant, a read-only database, exhausted
 * resources, a programming error.
 */
export function resealRowFailure(err: unknown): string | null {
  const e = err as { code?: unknown; message?: unknown; cause?: { code?: unknown } } | null;
  const sqlstate = [e?.cause?.code, e?.code].find((c): c is string => typeof c === "string" && /^[0-9A-Z]{5}$/.test(c));
  if (sqlstate) return /^(22|23|40|P0)/.test(sqlstate) ? sqlstate : null;
  return [e?.code, e?.message].find((c): c is string => typeof c === "string" && UNREADABLE.has(c)) ?? null;
}
/** The key a row names that the server lacks, or null. The sweep passes the row, so the rows under other keys still move, then fails the job. */
export function resealKeyMissing(err: unknown): string | null {
  const e = err as { code?: unknown; message?: unknown } | null;
  return [e?.code, e?.message].find((c): c is string => typeof c === "string" && KEY_MISSING.has(c)) ?? null;
}

/**
 * The shape of every re-seal sweep (JOB-23, JOB-25, JOB-40; T-133). One row per committed transaction, taken after a cursor with `SKIP LOCKED`,
 * so each row is tried at most once per run and a row another transaction holds waits for the next run. A row's own failure
 * (`resealRowFailure`) is logged with its code (the event, the store and the code, never a message or a value) and skipped, and the sweep
 * goes on past it. A key the server lacks (`resealKeyMissing`) is logged and passed the same way, and the sweep then fails with it: one row
 * under a removed key holds back no other row, and the job still fails until the key is back. The failure is caught outside the
 * transaction: postgres.js rejects a transaction with any query error raised in it, even one the code caught. `limit` counts moved rows
 * only, so rows that never open cannot hold the others back.
 */
export async function resealSweep<R extends { id: number; storeId: number }>(
  db: Db,
  event: string,
  next: (tx: Tx, after: number) => Promise<R | undefined>,
  move: (tx: Tx, row: R) => Promise<void>,
  limit = 100,
): Promise<{ changed: number; failed: number }> {
  let changed = 0, failed = 0, after = 0;
  let keyMissing: unknown = null;
  while (changed < limit) {
    const cur: { row?: R } = {};
    try {
      const moved = await db.transaction(async (tx) => {
        cur.row = await next(tx, after);
        if (!cur.row) return false;
        await move(tx, cur.row);
        return true;
      });
      if (!moved) break;
      changed++;
    } catch (err) {
      const own = cur.row ? resealRowFailure(err) : null;
      const missing = cur.row && !own ? resealKeyMissing(err) : null;
      if (!own && !missing) throw err; // no row was taken, or a failure that is not the row's: the job fails and is retried
      console.log(JSON.stringify({ ts: new Date().toISOString(), level: "warn", event, storeId: cur.row!.storeId, code: own ?? missing }));
      if (own) failed++;
      else keyMissing ??= err; // the rows under other keys still move; the job fails after the sweep
    }
    after = cur.row!.id;
  }
  if (keyMissing) throw keyMissing;
  return { changed, failed };
}

const aad = (purpose: CredentialPurpose, storeId: number, accountId: number, kind: string) => Buffer.from(JSON.stringify([purpose, storeId, accountId, kind]));
export function sealCredential(purpose: CredentialPurpose, value: string, storeId: number, accountId: number, kind: string) {
  const current = credentialKeyring(purpose)[0]!;
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", current.key, iv);
  cipher.setAAD(aad(purpose, storeId, accountId, kind));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { keyId: current.keyId, sealedKey: [iv, encrypted, cipher.getAuthTag()].map((x) => x.toString("base64")).join("."), sealedAt: new Date() };
}
/** Server-side provider clients only. Never re-exported by the browser-facing package entry point. */
export function unsealCredential(purpose: CredentialPurpose, envelope: string, keyId: string, storeId: number, accountId: number, kind: string) {
  const label = LABEL[purpose];
  const key = credentialKeyring(purpose).find((k) => k.keyId === keyId);
  if (!key) throw new Error(`${label}_key_unavailable`);
  try {
    const parts = envelope.split(".").map((x) => Buffer.from(x, "base64"));
    if (parts.length !== 3 || parts[0]!.length !== 12 || parts[2]!.length !== 16) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key.key, parts[0]!);
    decipher.setAAD(aad(purpose, storeId, accountId, kind)); decipher.setAuthTag(parts[2]!);
    return Buffer.concat([decipher.update(parts[1]!), decipher.final()]).toString("utf8");
  } catch { throw new Error(`${label}_envelope_invalid`); }
}
export const sealShippingKey = (value: string, storeId: number, accountId: number, kind = "partner_managed") => sealCredential("shipping_credentials", value, storeId, accountId, kind);
/** Worker-only primitive. Never re-exported by the browser-facing package entry point. */
export const unsealShippingKey = (envelope: string, keyId: string, storeId: number, accountId: number, kind = "partner_managed") => unsealCredential("shipping_credentials", envelope, keyId, storeId, accountId, kind);

/**
 * Audit identifier of a key (ADR-0013 decision 6): an HMAC keyed per purpose, so a short key cannot be guessed offline from an audit row.
 * The HMAC key is derived (HKDF) from the purpose's CURRENT ring key: a ring rotation changes fingerprints, and the re-seal job writes the
 * new fingerprint with the new envelope (`resealShippingCredentials`). Equal keys under one ring key give equal fingerprints.
 */
export function keyFingerprint(purpose: CredentialPurpose, value: string): string {
  const ringKey = credentialKeyring(purpose)[0]!.key;
  const macKey = Buffer.from(hkdfSync("sha256", ringKey, Buffer.alloc(0), `bukalaris:${purpose}:key-fingerprint`, 32));
  return `hmac:${createHmac("sha256", macKey).update(value, "utf8").digest("hex").slice(0, 16)}`;
}
/** The only form of a key a screen shows (ADR-0013 decision 7): shorter than 24 characters fully masked, otherwise the first and last four. */
export const keyHint = (value: string) => (value.length < 24 ? "••••••••" : `${value.slice(0, 4)}••••${value.slice(-4)}`);
