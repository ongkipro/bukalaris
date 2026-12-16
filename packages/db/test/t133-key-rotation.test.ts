import { createCipheriv, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { and, eq, inArray, SQL, sql, StringChunk } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { enqueuePlatform, registeredKinds, runOnce } from "../src/ops/jobs/jobs.ts";
import { registeredSchedules } from "../src/ops/jobs/scheduler.ts";
import { buyerFingerprintKeyring } from "../src/buyer/fingerprint.ts";
import { openProviderKey, saveProviderKey, shippingReadiness } from "../src/payments/provider-accounts.ts";
import { storePaymentAccount } from "../src/payments/schema-payments.ts";
import { resealPaymentCredentials } from "../src/payments/seller.ts";
import { bindSession, DomainError } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { auditLog, signalDestination } from "../src/schema.ts";
import { resealShippingCredentials } from "../src/shipping/accounts.ts";
import { fakeSellerMengantar } from "../src/shipping/seller.ts";
import { RESUME_KEYRING_ENV, resumeKeyring } from "../src/seller/commerce/abandoned.ts";
import { integrationKeyring, resealKeyMissing, resealRowFailure, shippingKeyring } from "../src/shipping/credentials.ts";
import "../src/shipping/jobs.ts"; // the worker's registrations: JOB-23
import { storeShippingAccount } from "../src/shipping/schema-accounts.ts";
import { storeShippingSync } from "../src/shipping/schema-fulfillment.ts";
import { setPickupAddress } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount, mengantarWebhookSignature, receiveMengantarWebhook, resealWebhookSecrets, setWebhookSecret, shippingSync } from "../src/shipping/sync.ts";
import "../src/storefront/jobs.ts"; // the worker's registrations: JOB-40
import { INTEGRATION_TOKEN_RESEAL, openToken, resealIntegrationTokens, saveDestination, sealToken } from "../src/storefront/signals.ts";
import type { Tx } from "../src/client.ts";
import { admin, db, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-133 (SEC-22, D-63): a ring rotation never makes a stored value unreadable, and never unbinds what names a key. The Meta and TikTok
// server tokens are sealed under the integration ring with their key id; the hourly re-seal jobs move tokens (JOB-40), seller keys and
// Webhook Secrets (JOB-23) to the first ring key, so the old key can be removed. The tokens, keys and Webhook Secrets here are canaries.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fakeSellerMengantar.accounts.clear();
});

const RING = process.env.KEYRING_INTEGRATION_TOKENS!; // the configured test ring, id `testint`
const SHIP_RING = process.env.KEYRING_SHIPPING_CREDENTIALS!;
const newKey = () => randomBytes(32).toString("base64");
const code = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
/** A token sealed before T-133: `v1.<iv>.<ct>.<tag>` under `INTEGRATION_TOKEN_KEY`, without a key id. */
function legacyToken(plain: string, storeId: number, provider: string, key: string, iv = randomBytes(12)): string {
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  cipher.setAAD(Buffer.from(`${storeId}:${provider}`));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64")}.${ct.toString("base64")}.${cipher.getAuthTag().toString("base64")}`;
}
const tokenOf = async (storeId: number) => (await platform.select({ t: signalDestination.tokenCiphertext }).from(signalDestination).where(eq(signalDestination.storeId, storeId)))[0]!.t!;
const setToken = (storeId: number, sealed: string) => platform.update(signalDestination).set({ tokenCiphertext: sealed }).where(eq(signalDestination.storeId, storeId));
/** Runs the worker until no job is left, as it would after a scheduler tick. */
async function drain() {
  for (let i = 0; i < 10 && (await runOnce(platform, { workerId: "T133" })).length; i++);
}
/** The envelope with its GCM tag replaced: it names its key, which the ring has, and does not open under it. */
const tamper = (sealed: string) => sealed.replace(/\.[^.]+$/, `.${Buffer.alloc(16).toString("base64")}`);
/** How a sweep failed: a `DomainError`'s code, else the message (the credential and key errors are codes). */
const failure = (run: Promise<unknown>) => run.then(() => "resolved", (err: { code?: string; message?: string }) => err.code ?? err.message);
/** The worker's re-seal lines (`resealSweep`), parsed. */
const skipLines = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);

describe("T-133 integration-token ring (SEC-22, D-63)", () => {
  it("seals under the first ring key with its id, opens under every listed key, and refuses an unlisted key or no ring", () => {
    const sealed = sealToken("EAAB-T133-canary", 1, "meta");
    expect(sealed.startsWith("v2.testint.")).toBe(true);
    expect(openToken(sealed, 1, "meta")).toBe("EAAB-T133-canary");
    const k2 = `k2:${newKey()}`;
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `${k2},${RING}`);
    expect(openToken(sealed, 1, "meta"), "the old key is still listed").toBe("EAAB-T133-canary");
    expect(sealToken("EAAB-T133-next", 1, "meta").startsWith("v2.k2."), "the first key seals new tokens").toBe(true);
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", k2);
    expect(code(() => openToken(sealed, 1, "meta")), "the old key removed before the re-seal").toBe("token_unreadable");
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", RING);
    expect(code(() => openToken(sealed.replace("v2.testint.", "v2.other."), 1, "meta")), "a key id in no ring").toBe("token_unreadable");
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", "");
    expect(code(() => openToken(sealed, 1, "meta")), "no ring").toBe("token_unreadable");
    expect(code(() => sealToken("EAAB-T133-canary", 1, "meta")), "no ring: nothing is sealed").toBe("no_token_key");
  });

  it("a token sealed before the ring opens with INTEGRATION_TOKEN_KEY while it is set, and only then", () => {
    const legacy = newKey();
    const old = legacyToken("EAAB-T133-legacy", 7, "tiktok", legacy);
    vi.stubEnv("INTEGRATION_TOKEN_KEY", legacy);
    expect(openToken(old, 7, "tiktok")).toBe("EAAB-T133-legacy");
    expect(code(() => openToken(old, 7, "meta")), "another row").toBe("token_unreadable");
    vi.stubEnv("INTEGRATION_TOKEN_KEY", "");
    expect(code(() => openToken(old, 7, "tiktok")), "the legacy key unset").toBe("token_unreadable");
  });

  it("each envelope opens with its own key only: a v2 key id never falls back to INTEGRATION_TOKEN_KEY, a v1 token never to a ring key", () => {
    const legacy = newKey();
    const ringKey = RING.slice(RING.indexOf(":") + 1);
    vi.stubEnv("INTEGRATION_TOKEN_KEY", legacy);
    const underLegacy = legacyToken("EAAB-T133-fallback", 3, "meta", legacy);
    expect(code(() => openToken(underLegacy.replace(/^v1\./, "v2.gone."), 3, "meta")), "an unknown key id, sealed under the legacy key").toBe("token_unreadable");
    const underRing = legacyToken("EAAB-T133-fallback", 3, "meta", ringKey);
    expect(code(() => openToken(underRing, 3, "meta")), "a v1 envelope sealed under a ring key").toBe("token_unreadable");
    vi.stubEnv("INTEGRATION_TOKEN_KEY", "");
    expect(code(() => openToken(underRing, 3, "meta")), "and with no legacy key set").toBe("token_unreadable");
    expect(openToken(underRing.replace(/^v1\./, "v2.testint."), 3, "meta"), "the same envelope under its own id opens").toBe("EAAB-T133-fallback");
    const longIv = legacyToken("EAAB-T133-fallback", 3, "meta", ringKey, randomBytes(16)).replace(/^v1\./, "v2.testint.");
    expect(code(() => openToken(longIv, 3, "meta")), "a valid envelope with a 16-byte IV: only the 12-byte IV that sealToken writes opens").toBe("token_unreadable");
  });

  it("the integration ring refuses a key of another purpose and may repeat its own legacy key, in either encoding", () => {
    const k = newKey();
    const hex = Buffer.from(k, "base64").toString("hex");
    const env = (over: Record<string, string>) => ({ ...process.env, ...over });
    expect(() => integrationKeyring(env({ KEYRING_INTEGRATION_TOKENS: `i1:${k}`, KEYRING_SHIPPING_CREDENTIALS: `s1:${k}` }))).toThrow("integration_key_purpose_reused");
    expect(() => integrationKeyring(env({ KEYRING_INTEGRATION_TOKENS: `i1:${k}`, KEYRING_PAYMENT_CREDENTIALS: `p1:${k}` }))).toThrow("integration_key_purpose_reused");
    expect(() => integrationKeyring(env({ KEYRING_INTEGRATION_TOKENS: `i1:${k}`, KEYRING_TAX_IDENTITY: `t1:${k}` }))).toThrow("integration_key_purpose_reused");
    expect(() => shippingKeyring(env({ KEYRING_INTEGRATION_TOKENS: `i1:${k}`, KEYRING_SHIPPING_CREDENTIALS: `s1:${k}` })), "and the other ring sees it").toThrow("shipping_key_purpose_reused");
    expect(integrationKeyring(env({ KEYRING_INTEGRATION_TOKENS: `i1:${k}`, INTEGRATION_TOKEN_KEY: hex })).map((r) => r.keyId), "its own legacy key, hex").toEqual(["i1"]);
    expect(() => shippingKeyring(env({ KEYRING_SHIPPING_CREDENTIALS: `s1:${k}`, INTEGRATION_TOKEN_KEY: hex })), "the legacy key stays the integration ring's own").toThrow("shipping_key_purpose_reused");
  });

  it("the re-seal moves legacy and old-key tokens to the first ring key, skips one it cannot open and continues past it", async () => {
    const legacy = newKey();
    vi.stubEnv("INTEGRATION_TOKEN_KEY", legacy);
    const stores = [await makeStore("t133-a"), await makeStore("t133-b"), await makeStore("t133-c")];
    for (const s of stores) await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: `EAAB-T133-${s.storeId}`, enabled: true });
    const [broken, before, oldKey] = stores as [(typeof stores)[0], (typeof stores)[0], (typeof stores)[0]];
    // The first destination by id does not open under its key (its tag was altered); the second was sealed before the ring; the third is under the old key.
    const damaged = tamper(await tokenOf(broken.storeId));
    await setToken(broken.storeId, damaged);
    await setToken(before.storeId, legacyToken(`EAAB-T133-${before.storeId}`, before.storeId, "meta", legacy));
    const k2 = `k2:${newKey()}`;
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `${k2},${RING}`);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await resealIntegrationTokens(platform)).toEqual({ changed: 2, failed: 1 });
    // The worker's line names the event, the store and a code, never the token, the envelope or an error message.
    expect(skipLines(log)).toEqual([{ ts: expect.any(String), level: "warn", event: "integration.tokens.reseal_skipped", storeId: broken.storeId, code: "token_unreadable" }]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/EAAB|v2\.testint\./);
    for (const s of [before, oldKey]) expect((await tokenOf(s.storeId)).startsWith("v2.k2."), `store ${s.storeId}`).toBe(true);
    expect(await tokenOf(broken.storeId), "the unreadable token is left as it was").toBe(damaged);
    // Every moved token opens with the old ring key and the legacy key gone.
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", k2);
    vi.stubEnv("INTEGRATION_TOKEN_KEY", "");
    for (const s of [before, oldKey]) expect(openToken(await tokenOf(s.storeId), s.storeId, "meta")).toBe(`EAAB-T133-${s.storeId}`);
    // With the old ring key removed, the unreadable token still names it: a key the server lacks is passed, and the sweep fails the job each
    // hour until the key is back or the seller enters the token again.
    expect(await failure(resealIntegrationTokens(platform)), "nothing else left to move").toBe("integration_key_unavailable");
  });

  it("the limit counts moved tokens only, and a row whose write the database refuses is skipped like one that does not open", async () => {
    const stores = [await makeStore("t133-lim-a"), await makeStore("t133-lim-b"), await makeStore("t133-lim-c"), await makeStore("t133-lim-d")];
    for (const s of stores) await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: `EAAB-T133-${s.storeId}`, enabled: true });
    const [broken, refused, first, second] = stores as [(typeof stores)[0], (typeof stores)[0], (typeof stores)[0], (typeof stores)[0]];
    await setToken(broken.storeId, tamper(await tokenOf(broken.storeId)));
    // The database refuses the second destination's write: a stand-in for any refusal (a constraint, a trigger, a missing grant).
    await admin.execute(sql.raw(`create or replace function public.t133_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused' using errcode = '23514'; end $$`));
    await admin.execute(sql.raw(`create trigger t133_refuse before update on public.signal_destination for each row when (old.store_id = ${refused.storeId}) execute function public.t133_refuse()`));
    try {
      vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `k2:${newKey()},${RING}`);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      expect(await resealIntegrationTokens(platform, 1), "two skipped rows do not use up a limit of one").toEqual({ changed: 1, failed: 2 });
      expect(skipLines(log).map((l) => [l.storeId, l.code])).toEqual([[broken.storeId, "token_unreadable"], [refused.storeId, "23514"]]);
      expect(await resealIntegrationTokens(platform), "the next run tries the skipped rows again and moves the rest").toEqual({ changed: 1, failed: 2 });
      // A refusal that is not the row's own (here a missing grant, 42501; also a read-only database, a lost connection) would fail every row:
      // the sweep stops and the job fails, so the job system retries it and the failure shows, instead of an hourly walk of skipped rows.
      await admin.execute(sql.raw(`create or replace function public.t133_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused' using errcode = '42501'; end $$`));
      const thrown = await resealIntegrationTokens(platform).then(() => null, (err: { cause?: { code?: string } }) => err.cause?.code);
      expect(thrown, "the sweep fails with the database's code").toBe("42501");
    } finally {
      await admin.execute(sql.raw("drop trigger if exists t133_refuse on public.signal_destination"));
      await admin.execute(sql.raw("drop function if exists public.t133_refuse()"));
    }
    for (const s of [first, second]) expect((await tokenOf(s.storeId)).startsWith("v2.k2."), `store ${s.storeId}`).toBe(true);
    expect((await tokenOf(refused.storeId)).startsWith("v2.testint."), "the refused write left the row as it was").toBe(true);
  });

  it("a key the server lacks fails the sweep after the tokens under other keys moved: an unknown ring key id, or a v1 token with INTEGRATION_TOKEN_KEY unset", async () => {
    const legacy = newKey();
    vi.stubEnv("INTEGRATION_TOKEN_KEY", legacy);
    const [gone, old, cur] = [await makeStore("t133-gone"), await makeStore("t133-old"), await makeStore("t133-cur")];
    for (const s of [gone, old, cur]) await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: `EAAB-T133-${s.storeId}`, enabled: true });
    const valid = await tokenOf(gone.storeId);
    await setToken(gone.storeId, valid.replace("v2.testint.", "v2.gone."));
    await setToken(old.storeId, legacyToken(`EAAB-T133-${old.storeId}`, old.storeId, "meta", legacy));
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `k2:${newKey()},${RING}`);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await failure(resealIntegrationTokens(platform)), "a ring key id the server lacks").toBe("integration_key_unavailable");
    expect([await tokenOf(old.storeId), await tokenOf(cur.storeId)].map((t) => t.slice(0, 6)), "the tokens after it moved").toEqual(["v2.k2.", "v2.k2."]);
    expect((await tokenOf(gone.storeId)).startsWith("v2.gone."), "the token under the missing key is left as it is").toBe(true);
    await setToken(gone.storeId, valid);
    await setToken(old.storeId, legacyToken(`EAAB-T133-${old.storeId}`, old.storeId, "meta", legacy));
    vi.stubEnv("INTEGRATION_TOKEN_KEY", "");
    expect(await failure(resealIntegrationTokens(platform)), "a v1 token with the legacy key unset").toBe("no_token_key");
    expect((await tokenOf(gone.storeId)).startsWith("v2.k2."), "the token before it moved").toBe(true);
    expect((await tokenOf(old.storeId)).startsWith("v1."), "the v1 token is left for the legacy key").toBe(true);
    expect(skipLines(log).map((l) => [l.storeId, l.code]), "each passed row is logged with its store and the key it lacks").toEqual([[gone.storeId, "integration_key_unavailable"], [old.storeId, "no_token_key"]]);
  });

  it("a re-seal failure on a row is the row's own (skipped), a key the server lacks (passed, then the job fails) or the job's (fails at once)", () => {
    const pgErr = (sqlstate: string) => Object.assign(new Error("Failed query"), { cause: Object.assign(new Error("driver"), { code: sqlstate }) });
    const table: [unknown, string][] = [
      [pgErr("22P02"), "skip 22P02"], [pgErr("23514"), "skip 23514"], [pgErr("40001"), "skip 40001"], [pgErr("40P01"), "skip 40P01"], [pgErr("P0001"), "skip P0001"],
      [Object.assign(new Error("at commit"), { code: "23505" }), "skip 23505"],
      [new Error("token_unreadable"), "skip token_unreadable"], [new Error("shipping_envelope_invalid"), "skip shipping_envelope_invalid"], [new DomainError("payment_envelope_invalid", "x"), "skip payment_envelope_invalid"],
      [new Error("shipping_key_unavailable"), "key shipping_key_unavailable"], [new Error("payment_key_unavailable"), "key payment_key_unavailable"],
      [new Error("integration_key_unavailable"), "key integration_key_unavailable"], [new DomainError("no_token_key", "x"), "key no_token_key"], [new DomainError("bad_token_key", "x"), "key bad_token_key"],
      [pgErr("42501"), "fail"], [pgErr("25006"), "fail"], [pgErr("08006"), "fail"], [pgErr("57P01"), "fail"], [pgErr("53300"), "fail"],
      [Object.assign(new Error("write EPIPE"), { code: "EPIPE" }), "fail"], [Object.assign(new Error("connect"), { code: "ECONNREFUSED" }), "fail"], [new TypeError("undefined is not a function"), "fail"],
    ];
    const kind = (err: unknown) => {
      const own = resealRowFailure(err);
      if (own) return `skip ${own}`;
      const key = resealKeyMissing(err);
      return key ? `key ${key}` : "fail";
    };
    expect(table.map(([err]) => kind(err))).toEqual(table.map(([, want]) => want));
  });

  it("the buyer fingerprint ring and the resume-link ring refuse a key of the integration ring", () => {
    const shared = newKey();
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `t133int:${shared}`);
    vi.stubEnv("KEYRING_BUYER_FINGERPRINT", `t133buy:${newKey()}`);
    expect(code(() => buyerFingerprintKeyring()), "a key of its own").toBe("ok");
    expect(code(() => resumeKeyring({ ...process.env, [RESUME_KEYRING_ENV]: `t133res:${newKey()}` })), "a key of its own").toBe("ok");
    expect(code(() => resumeKeyring({ ...process.env, [RESUME_KEYRING_ENV]: `t133res:${shared}` }))).toBe("resume_key_unavailable");
    vi.stubEnv("KEYRING_BUYER_FINGERPRINT", `t133buy:${shared}`);
    expect(code(() => buyerFingerprintKeyring())).toBe("Error: buyer_key_purpose_reused");
  });

  it("JOB-40 runs hourly in the worker: the kind is allowed, registered and scheduled", async () => {
    const s = await makeStore("t133-job");
    await saveDestination(s.owner, "tiktok", { pixelId: "C4T133ABCDEFGHIJKLMN", token: "TT-T133-canary", enabled: true });
    const k2 = `k2:${newKey()}`;
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", `${k2},${RING}`);
    expect(registeredKinds()).toContain(INTEGRATION_TOKEN_RESEAL);
    expect(registeredSchedules().find((x) => x.kind === INTEGRATION_TOKEN_RESEAL)).toMatchObject({ period: "hour" });
    await enqueuePlatform(platform, { kind: INTEGRATION_TOKEN_RESEAL, key: "t133" }); // the database refuses a platform kind it does not list
    await drain();
    vi.stubEnv("KEYRING_INTEGRATION_TOKENS", k2);
    expect(openToken(await tokenOf(s.storeId), s.storeId, "tiktok")).toBe("TT-T133-canary");
  });

  it("the worker imports every module that registers a schedule, JOB-40's among them", async () => {
    const src = fileURLToPath(new URL("../src/", import.meta.url));
    const worker = await readFile(`${src}worker.ts`, "utf8");
    const scheduling: string[] = [];
    for (const f of (await readdir(src, { recursive: true })).filter((f) => f.endsWith(".ts") && f !== "ops/jobs/scheduler.ts")) {
      if (/\bregisterSchedule\(/.test(await readFile(`${src}${f}`, "utf8"))) scheduling.push(f);
    }
    expect(scheduling).toContain("storefront/jobs.ts");
    for (const f of scheduling) expect(worker, `src/worker.ts imports ./${f}`).toMatch(new RegExp(`^import [^\\n]*"\\./${f.replace(/[.]/g, "\\.")}";`, "m"));
  });
});

describe("T-133 shipping ring rotation keeps what names the key (SEC-22, D-63)", { timeout: 60_000 }, () => {
  const KEY = "CANARY-T133-seller-key-0123456789abcdef";
  const SECRET = "CANARY-T133-webhook-secret-9f8e7d6c5b4a";
  let ts = Date.now();

  /** A store with its own Mengantar account (sandbox) and a session with a fresh second factor. */
  async function seller(slug: string) {
    const s = await makeStore(slug);
    const me = bindSession(s.owner, await sessionOf(s.ownerId));
    await acceptSellerTerms(me, { version: 1, agreed: true });
    const connect = async (apiKey: string) => saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
    const setSecret = async (secret: string) => setWebhookSecret(me, { secret, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar_webhook" }) });
    return { ...s, slug, me, connect, setSecret };
  }
  /** The store's own Mengantar account row (every store also keeps its platform rows, which hold no key). */
  const own = (storeId: number) => and(eq(storeShippingAccount.storeId, storeId), eq(storeShippingAccount.kind, "seller_owned"));
  const row = async (storeId: number) => ({
    acct: (await platform.select().from(storeShippingAccount).where(and(eq(storeShippingAccount.storeId, storeId), eq(storeShippingAccount.kind, "seller_owned"))))[0]!,
    sync: (await platform.select().from(storeShippingSync).where(eq(storeShippingSync.storeId, storeId)))[0]!,
  });
  /** One signed Mengantar delivery to the store's webhook address. */
  async function deliver(storeId: number, secret: string) {
    const { sync } = await row(storeId);
    const raw = JSON.stringify({ cnote_no: "RESI-T133", order_id: "ORD-T133", courier: "JNE", status_category: "DELIVERED" });
    const t = String(ts++);
    return receiveMengantarWebhook(db, { hookId: sync.hookId, rawBody: raw, timestamp: t, signature: mengantarWebhookSignature(secret, t, raw), environment: null });
  }
  /** JOB-23 rotates the shipping ring: a new first key, the job run, then the old key removed. */
  async function rotate(remove = true) {
    const next = `t133:${newKey()}`;
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `${next},${SHIP_RING}`);
    await enqueuePlatform(platform, { kind: "shipping.credentials.reseal", key: `t133-${ts++}` });
    await drain();
    if (remove) vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", next);
  }

  it("after JOB-23 and with the old key removed, the webhook still verifies, the confirmation still shows and the pickup stays registered", async () => {
    const s = await seller("t133-ship");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await s.setSecret(SECRET);
    expect(await shippingReadiness(s.me)).toEqual({ ready: true, missing: [] });
    const accepted = await deliver(s.storeId, SECRET);
    expect(accepted.status).toBe(200);
    const before = await row(s.storeId);

    await rotate();

    expect(await deliver(s.storeId, SECRET), "the Webhook Secret still opens and is still bound to the re-sealed key").toEqual(accepted);
    const view = await shippingSync(s.me);
    expect(view.webhook.secretSet).toBe(true);
    expect(view.dedicated.confirmedAt).not.toBeNull();
    // The database drops a pickup registration when the key's fingerprint changes; the re-seal keeps the account, so it puts it back.
    expect(await shippingReadiness(s.me), "a re-seal changes no readiness: the store can still take physical orders").toEqual({ ready: true, missing: [] });
    const after = await row(s.storeId);
    expect([after.acct.pickupRegisteredAt, after.acct.pickupAddressId]).toEqual([before.acct.pickupRegisteredAt, before.acct.pickupAddressId]);
    expect(after.acct.keyFingerprint, "the fingerprint is keyed by the ring key, so it moved").not.toBe(before.acct.keyFingerprint);
    expect([after.acct.keyId, after.sync.webhookKeyId, after.sync.webhookSealedAt]).toEqual(["t133", "t133", before.sync.webhookSealedAt]);
    expect(await resealWebhookSecrets(platform), "nothing left on an old key").toEqual({ changed: 0, failed: 0 });
  });

  it("the same key saved again while a rotation is under way keeps the pickup registration, the confirmation and the Webhook Secret (T-134)", async () => {
    const s = await seller("t134-same");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await s.setSecret(SECRET);
    const accepted = await deliver(s.storeId, SECRET);
    expect(accepted.status).toBe(200);
    const before = await row(s.storeId);
    // The new key is first and JOB-23 has not run: the stored fingerprint is keyed by the old ring key.
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t134:${newKey()},${SHIP_RING}`);
    // The account now also holds an order from elsewhere: the T-115 check would refuse a new account, so the save passing shows it was not
    // run again for the account already checked.
    fakeSellerMengantar.accounts.set(KEY, [{ providerOrderId: "T134FOREIGN1", trackingNumber: "T134RESI1", status: "DELIVERED", createdAt: "2026-01-02T03:04:05.000Z" }]);
    await s.connect(KEY);
    fakeSellerMengantar.accounts.delete(KEY);
    const after = await row(s.storeId);
    expect([after.acct.keyId, after.acct.keyFingerprint, after.acct.sealedKey], "the stored envelope and fingerprint are kept for JOB-23").toEqual([before.acct.keyId, before.acct.keyFingerprint, before.acct.sealedKey]);
    expect(after.acct.revision, "the save itself was recorded").toBe(before.acct.revision + 1);
    expect(after.acct.stepUpRef, "the step-up reference moves only with the envelope").toBe(before.acct.stepUpRef);
    const audit = await platform.select({ reason: auditLog.reason }).from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "provider.key.replace")));
    expect(audit, "the save is audited under the fingerprint the account keeps").toEqual([{ reason: `environment=sandbox; fingerprint=${before.acct.keyFingerprint}` }]);
    expect(await shippingReadiness(s.me), "the pickup registration stays").toEqual({ ready: true, missing: [] });
    expect((await shippingSync(s.me)).dedicated.confirmedAt, "the confirmation stays").not.toBeNull();
    expect(await deliver(s.storeId, SECRET), "the Webhook Secret stays bound").toEqual(accepted);
    // JOB-23 then moves the key with everything that names it.
    await enqueuePlatform(platform, { kind: "shipping.credentials.reseal", key: `t134-${ts++}` });
    await drain();
    expect((await row(s.storeId)).acct.keyId).toBe("t134");
    expect(await shippingReadiness(s.me)).toEqual({ ready: true, missing: [] });
    expect(await deliver(s.storeId, SECRET)).toEqual(accepted);
    // Another key is another account, as before: a new pickup registration, confirmation and Webhook Secret are needed.
    await s.connect(`${KEY}-other`);
    expect(await shippingReadiness(s.me), "another key needs its own confirmation and pickup registration").toEqual({ ready: false, missing: ["dedicated", "pickup_registered"] });
    const sync = await shippingSync(s.me);
    expect([sync.dedicated.confirmedAt, sync.webhook.secretSet], "the confirmation and the Webhook Secret were bound to the other key").toEqual([null, false]);
  });

  it("the same key whose ring key is gone cannot be compared: it is sealed again as another account (T-134, D-63)", async () => {
    const s = await seller("t134-gone");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await s.setSecret(SECRET);
    expect(await shippingReadiness(s.me)).toEqual({ ready: true, missing: [] });
    // The ring no longer holds the key that sealed the stored envelope, so the stored key does not open and the save starts over.
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t134g:${newKey()}`);
    await s.connect(KEY);
    expect((await row(s.storeId)).acct.keyId).toBe("t134g");
    expect(await shippingReadiness(s.me)).toEqual({ ready: false, missing: ["dedicated", "pickup_registered"] });
    const sync = await shippingSync(s.me);
    expect([sync.dedicated.confirmedAt, sync.webhook.secretSet]).toEqual([null, false]);
  });

  it("another key of the same length saved while a rotation is under way is another account: every byte is compared, not the length (T-134)", async () => {
    const s = await seller("t134-len");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await s.setSecret(SECRET);
    expect(await shippingReadiness(s.me)).toEqual({ ready: true, missing: [] });
    const before = await row(s.storeId);
    // Inside the rotation window: the new key is first and JOB-23 has not run, so the fingerprints differ and the stored key is opened.
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t134l:${newKey()},${SHIP_RING}`);
    const other = `${KEY.slice(0, -1)}0`;
    expect([other.length, other === KEY]).toEqual([KEY.length, false]);
    await s.connect(other);
    const after = await row(s.storeId);
    expect([after.acct.keyId, after.acct.keyFingerprint === before.acct.keyFingerprint], "sealed again under the first ring key").toEqual(["t134l", false]);
    expect(await openProviderKey(s.me, "mengantar"), "the new key is the one stored").toBe(other);
    expect(await shippingReadiness(s.me)).toEqual({ ready: false, missing: ["dedicated", "pickup_registered"] });
    const sync = await shippingSync(s.me);
    expect([sync.dedicated.confirmedAt, sync.webhook.secretSet]).toEqual([null, false]);
  });

  it("a stored envelope that does not open is not the same key: the key saved again is sealed as another account, never refused (T-134, D-63)", async () => {
    const s = await seller("t134-bad");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await s.setSecret(SECRET);
    // The stored envelope's tag no longer verifies under its listed key; D-63's recovery is to enter the key again.
    const { acct } = await row(s.storeId);
    await admin.update(storeShippingAccount).set({ sealedKey: tamper(acct.sealedKey!) }).where(eq(storeShippingAccount.id, acct.id));
    await expect(openProviderKey(s.me, "mengantar")).rejects.toThrow("shipping_envelope_invalid");
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t134b:${newKey()},${SHIP_RING}`);
    await s.connect(KEY);
    expect((await row(s.storeId)).acct.keyId).toBe("t134b");
    expect(await openProviderKey(s.me, "mengantar")).toBe(KEY);
    expect(await shippingReadiness(s.me)).toEqual({ ready: false, missing: ["dedicated", "pickup_registered"] });
  });

  it("a database failure while the stored key is opened fails the save: the account, its bindings and the step-up proof are left as they were (T-134)", async () => {
    const s = await seller("t134-fault");
    await s.connect(KEY);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await setPickupAddress(s.me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    const before = await row(s.storeId);
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t134f:${newKey()},${SHIP_RING}`);
    const proofId = await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "mengantar" });
    // The comparison's envelope read fails as a lost connection would; every other statement runs.
    const real = db.transaction.bind(db);
    const envelopeRead = (q: unknown) => q instanceof SQL && q.queryChunks.some((c) => c instanceof StringChunk && c.value.some((v) => v.includes("provider_key_envelope")));
    vi.spyOn(db, "transaction").mockImplementation(((fn: (tx: Tx) => Promise<unknown>) =>
      real(async (tx) => {
        const execute = tx.execute.bind(tx);
        tx.execute = ((q: SQL) => (envelopeRead(q) ? Promise.reject(Object.assign(new Error("connection lost"), { code: "57P01" })) : execute(q))) as unknown as typeof tx.execute;
        return fn(tx);
      })) as typeof db.transaction);
    const saved = await saveProviderKey(s.me, { provider: "mengantar", environment: "sandbox", apiKey: KEY, proofId }).then(() => "ok", (err: { code?: string }) => err.code ?? String(err));
    vi.mocked(db.transaction).mockRestore();
    expect(saved, "the failure reaches the seller instead of a save as another account").toBe("57P01");
    const after = await row(s.storeId);
    expect([after.acct.keyId, after.acct.keyFingerprint, after.acct.sealedKey, after.acct.revision, after.acct.pickupRegisteredAt]).toEqual([before.acct.keyId, before.acct.keyFingerprint, before.acct.sealedKey, before.acct.revision, before.acct.pickupRegisteredAt]);
    expect((await admin.execute(sql`select consumed_at from store_step_up_proof where id = ${proofId}`))[0]).toEqual({ consumed_at: null });
  });

  it("the same AutoLaris key saved again during a payment ring rotation keeps its envelope until JOB-25 moves it (T-134)", async () => {
    const s = await seller("t134-pay");
    const save = async () => saveProviderKey(s.me, { provider: "autolaris", environment: "sandbox", apiKey: "CANARY-T134-pay-key-0123456789abcdef", proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
    const pay = async () => (await platform.select().from(storePaymentAccount).where(eq(storePaymentAccount.storeId, s.storeId)))[0]!;
    await save();
    const before = await pay();
    vi.stubEnv("KEYRING_PAYMENT_CREDENTIALS", `t134p:${newKey()},${process.env.KEYRING_PAYMENT_CREDENTIALS}`);
    await save();
    const after = await pay();
    expect([after.keyId, after.keyFingerprint, after.sealedKey, after.stepUpRef], "the envelope, fingerprint and step-up reference are kept").toEqual([before.keyId, before.keyFingerprint, before.sealedKey, before.stepUpRef]);
    expect([after.revision, after.lastResult]).toEqual([before.revision + 1, "ready"]);
    expect(await resealPaymentCredentials(platform)).toMatchObject({ failed: 0 });
    expect((await pay()).keyId, "JOB-25 moves it").toBe("t134p");
  });

  it("a Webhook Secret and a confirmation given for an earlier key stay unbound after the re-seal", async () => {
    const s = await seller("t133-earlier");
    await s.connect(`${KEY}-earlier`);
    await confirmDedicatedAccount(s.me, { confirmed: true });
    await s.setSecret(SECRET);
    await s.connect(`${KEY}-now`); // another account: the secret and the confirmation belong to the earlier one
    const unbound = { secretSet: false, confirmedAt: null };
    const seen = async () => ({ secretSet: (await shippingSync(s.me)).webhook.secretSet, confirmedAt: (await shippingSync(s.me)).dedicated.confirmedAt });
    expect(await seen()).toEqual(unbound);
    expect((await deliver(s.storeId, SECRET)).status).toBe(401);
    await rotate();
    expect(await seen(), "the re-seal moves only what names the key being re-sealed").toEqual(unbound);
    expect((await deliver(s.storeId, SECRET)).status).toBe(401);
  });

  it("the binding moves only within the store re-sealed: two stores on one key, the other store's account skipped", async () => {
    const [x, y] = [await seller("t133-share-x"), await seller("t133-share-y")];
    for (const s of [x, y]) {
      await s.connect(KEY); // the same key value: the same fingerprint
      await confirmDedicatedAccount(s.me, { confirmed: true });
      await s.setSecret(`${SECRET}-${s.slug}`);
    }
    // The second store's account key cannot be opened, so the sweep skips it and its fingerprint stays as it is.
    await platform.update(storeShippingAccount).set({ sealedKey: "AAAA.AAAA.AAAA" }).where(own(y.storeId));
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t133:${newKey()},${SHIP_RING}`);
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await resealShippingCredentials(platform)).toEqual({ changed: 1, failed: 1 });
    expect(await resealWebhookSecrets(platform)).toEqual({ changed: 2, failed: 0 });
    for (const s of [x, y]) {
      const { acct, sync } = await row(s.storeId);
      expect([sync.webhookFingerprint, sync.dedicatedFingerprint], `${s.slug}: the secret and the confirmation name its own store's account`).toEqual([acct.keyFingerprint, acct.keyFingerprint]);
      expect((await shippingSync(s.me)).dedicated.confirmedAt, s.slug).not.toBeNull();
      expect((await deliver(s.storeId, `${SECRET}-${s.slug}`)).status, s.slug).toBe(200);
    }
  });

  it("an account or a Webhook Secret that does not open is skipped and the sweep continues past it", async () => {
    const stores = [await seller("t133-skip-a"), await seller("t133-skip-b")];
    for (const [i, s] of stores.entries()) {
      await s.connect(`${KEY}-${i}`);
      await s.setSecret(`${SECRET}-${i}`);
    }
    // The first store's account key and Webhook Secret are both damaged: neither opens.
    const first = stores[0]!.storeId;
    await platform.update(storeShippingAccount).set({ sealedKey: "AAAA.AAAA.AAAA" }).where(own(first));
    await platform.update(storeShippingSync).set({ sealedWebhookSecret: "AAAA.AAAA.AAAA" }).where(eq(storeShippingSync.storeId, first));
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t133:${newKey()},${SHIP_RING}`);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await resealShippingCredentials(platform)).toEqual({ changed: 1, failed: 1 });
    expect(await resealWebhookSecrets(platform)).toEqual({ changed: 1, failed: 1 });
    expect(skipLines(log).map((l) => [l.event, l.storeId])).toEqual([["shipping.credentials.reseal_skipped", first], ["shipping.webhook_secret.reseal_skipped", first]]);
    const { acct, sync } = await row(stores[1]!.storeId);
    expect([acct.keyId, sync.webhookKeyId]).toEqual(["t133", "t133"]);
  });

  it("an account, a Webhook Secret or a payment key under a key the ring lacks fails its sweep after the others moved; JOB-23 still runs its second sweep", async () => {
    const stores = [await seller("t133-gone-ship"), await seller("t133-next-ship")];
    for (const [i, s] of stores.entries()) {
      await s.connect(`${KEY}-${i}`);
      await s.setSecret(`${SECRET}-${i}`);
      await saveProviderKey(s.me, { provider: "autolaris", environment: "sandbox", apiKey: `CANARY-T133-pay-${i}-0123456789abcdef`, proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
    }
    await drain(); // what the saves queued runs under the configured rings
    const [gone, next] = stores.map((s) => s.storeId) as [number, number];
    await platform.update(storeShippingAccount).set({ keyId: "gone" }).where(own(gone));
    await platform.update(storeShippingSync).set({ webhookKeyId: "gone" }).where(eq(storeShippingSync.storeId, gone));
    await platform.update(storePaymentAccount).set({ keyId: "gone" }).where(eq(storePaymentAccount.storeId, gone));
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t133:${newKey()},${SHIP_RING}`);
    vi.stubEnv("KEYRING_PAYMENT_CREDENTIALS", `t133p:${newKey()},${process.env.KEYRING_PAYMENT_CREDENTIALS}`);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    // JOB-23 in the worker: the account sweep fails on the first store, the Webhook Secret sweep still runs, then the job fails and is retried.
    await enqueuePlatform(platform, { kind: "shipping.credentials.reseal", key: `t133-${ts++}` });
    const ran = (await runOnce(platform, { workerId: "T133" })).filter((j) => j.kind === "shipping.credentials.reseal");
    expect(ran.map((j) => [j.status, j.error]), "JOB-23 failed with the missing key and waits for its retry").toEqual([["pending", "Error: shipping_key_unavailable"]]);
    const { acct, sync } = await row(next);
    expect([acct.keyId, sync.webhookKeyId], "the other store's key and Webhook Secret moved").toEqual(["t133", "t133"]);
    expect(skipLines(log).map((l) => [l.event, l.storeId, l.code]), "the rows under the missing key, logged by store and code").toEqual([
      ["shipping.credentials.reseal_skipped", gone, "shipping_key_unavailable"],
      ["shipping.webhook_secret.reseal_skipped", gone, "shipping_key_unavailable"],
    ]);
    expect(await failure(resealPaymentCredentials(platform)), "JOB-25 the same way").toBe("payment_key_unavailable");
    const pay = await platform.select({ storeId: storePaymentAccount.storeId, keyId: storePaymentAccount.keyId }).from(storePaymentAccount).where(inArray(storePaymentAccount.storeId, [gone, next]));
    expect(Object.fromEntries(pay.map((r) => [r.storeId, r.keyId])), "the other store's payment key moved").toEqual({ [gone]: "gone", [next]: "t133p" });
  });

  it("JOB-23 still fails when only its account sweep meets a missing key, though every Webhook Secret moved", async () => {
    const s = await seller("t133-acct-only");
    await s.connect(KEY);
    await s.setSecret(SECRET);
    await platform.update(storeShippingAccount).set({ keyId: "gone" }).where(own(s.storeId));
    vi.stubEnv("KEYRING_SHIPPING_CREDENTIALS", `t133:${newKey()},${SHIP_RING}`);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await enqueuePlatform(platform, { kind: "shipping.credentials.reseal", key: `t133-${ts++}` });
    const ran = (await runOnce(platform, { workerId: "T133" })).filter((j) => j.kind === "shipping.credentials.reseal");
    expect(ran.map((j) => [j.status, j.error]), "the account sweep's failure fails the job after the second sweep").toEqual([["pending", "Error: shipping_key_unavailable"]]);
    expect((await row(s.storeId)).sync.webhookKeyId, "the Webhook Secret sweep ran and moved the secret").toBe("t133");
    expect(skipLines(log).map((l) => [l.event, l.storeId, l.code])).toEqual([["shipping.credentials.reseal_skipped", s.storeId, "shipping_key_unavailable"]]);
  });

  describe("a seller write that names the key waits for a re-seal holding the account (LOW-3)", () => {
    /** Resolves true once a session waits on a row lock, false after five seconds (the write did not wait). Never rejects. */
    async function waitedOnLock() {
      for (let i = 0; i < 200; i++) {
        const [r] = (await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[];
        if (r!.n > 0) return true;
        await sleep(25);
      }
      return false;
    }
    /** JOB-23 in the middle of a move: the account row locked and its fingerprint moved, not yet committed. */
    function midMove(storeId: number) {
      let release!: () => void;
      const released = new Promise<void>((r) => (release = r));
      let held!: () => void;
      const holding = new Promise<void>((r) => (held = r));
      const done = platform.transaction(async (tx) => {
        await tx.execute(sql`select id from public.store_shipping_account where store_id = ${storeId} and kind = 'seller_owned' for update`);
        await tx.execute(sql`update public.store_shipping_account set key_fingerprint = 'moved-by-job-23' where store_id = ${storeId} and kind = 'seller_owned'`);
        held();
        await released;
      });
      return { holding, release, done };
    }

    it("setting the Webhook Secret binds it to the fingerprint the account has when the write commits", async () => {
      const s = await seller("t133-lock-secret");
      await s.connect(KEY);
      const job = midMove(s.storeId);
      await job.holding;
      const write = s.setSecret(SECRET).then(() => "ok", (err: { code?: string }) => err.code ?? String(err));
      try {
        await Promise.race([waitedOnLock(), write]);
      } finally {
        job.release(); // whatever happened, the holder ends, so no lock outlives the test
        await job.done;
      }
      expect(await write).toBe("ok");
      const { acct, sync } = await row(s.storeId);
      expect([acct.keyFingerprint, sync.webhookFingerprint]).toEqual(["moved-by-job-23", "moved-by-job-23"]);
    });

    it("the dedicated-account confirmation is refused as a conflict instead of naming the key the re-seal replaced", async () => {
      const s = await seller("t133-lock-dedicated");
      await s.connect(KEY);
      const job = midMove(s.storeId);
      await job.holding;
      const write = confirmDedicatedAccount(s.me, { confirmed: true }).then(() => "ok", (err: { code?: string }) => err.code ?? String(err));
      try {
        await Promise.race([waitedOnLock(), write]);
      } finally {
        job.release();
        await job.done;
      }
      expect(await write).toBe("conflict");
      const [sync] = await platform.select({ fingerprint: storeShippingSync.dedicatedFingerprint }).from(storeShippingSync).where(eq(storeShippingSync.storeId, s.storeId));
      expect(sync?.fingerprint ?? null, "nothing was confirmed").toBeNull();
    });
  });
});
