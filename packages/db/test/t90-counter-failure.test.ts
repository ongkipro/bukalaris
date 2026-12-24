import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startAffiliateSignup } from "../src/affiliate/accounts.ts";
import { captureReferralClick } from "../src/affiliate/click.ts";
import { applyToStore } from "../src/affiliate/membership.ts";
import { usableTypedCode } from "../src/affiliate/referral.ts";
import { affiliateClick } from "../src/affiliate/schema-affiliate.ts";
import { limitStepUpAttempts, refundStepUpAttempt } from "../src/ledger/stepup.ts";
import { requestPaymentCheck } from "../src/payments/seller.ts";
import { uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { dbMailer } from "../src/platform/accounts.ts";
import { authRateLimitStorage, COUNTER_RETRY_SEC, CounterUnavailableError, hit, peekHits, refundHit } from "../src/platform/rate-limit.ts";
import { order, rateLimit, user, variant } from "../src/schema.ts";
import { captureCheckoutSession, resumeCheckout, signResumeToken } from "../src/seller/commerce/abandoned.ts";
import { checkoutPromotionPreview, enforceLimits, limitCartMutation, placeOrder } from "../src/seller/commerce/checkout.ts";
import { resolveOrderDigitalGrants } from "../src/seller/commerce/digital.ts";
import { limitSellerProviderUse } from "../src/shipping/rules.ts";
import { limitFeedFetch } from "../src/storefront/feeds.ts";
import { storefrontBadTokenBlocked, storefrontBadTokenHit, storefrontChannelHit } from "../src/storefront/idempotency.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, platform, withoutCounter } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { link, makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

// T-90 (PR-14, D-24 D6): what each class of bucket does while the shared counter cannot be read or written. The failure is real: the
// application role loses its privileges on `rate_limit`, so the driver error happens inside the same transaction a request would use.
billingTestSetup();
const RULE = { limit: 5, windowSec: 600 };
const IP = "203.0.113.77";
const refused = { code: "temporarily_unavailable", retryAfterSec: COUNTER_RETRY_SEC };
let log: ReturnType<typeof vi.spyOn>;
const lines = () => (log.mock.calls as unknown[][]).map((c) => JSON.parse(String(c[0])) as Record<string, unknown>).filter((l) => l.event === "rate_limit_store_failed");
beforeEach(() => {
  resetFixtures();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("T-90 closed buckets refuse with one temporary error", () => {
  it("sign-in and recovery: 429 semantics with a bounded wait, on every surface", async () => {
    await withoutCounter(async () => {
      for (const surface of ["local", "owner", "seller", "affiliate", "buyer"]) {
        const storage = authRateLimitStorage(() => db, surface);
        expect(await storage.consume(`${IP}|/sign-in/email`, { window: 10, max: 3 })).toEqual({ allowed: false, retryAfter: 10 });
        expect(await storage.consume(`${IP}|/request-password-reset`, { window: 60, max: 3 })).toEqual({ allowed: false, retryAfter: 60 });
      }
    });
    expect((await authRateLimitStorage(() => db, "seller").consume(`${IP}|/sign-in/email`, { window: 10, max: 3 })).allowed, "no lockout after recovery").toBe(true);
  });

  it("step-up: refused before the code is looked at; a refund that fails costs nothing but the slot", async () => {
    const s = await makeStore("toko-a");
    await withoutCounter(async () => {
      await expect(limitStepUpAttempts(s.owner)).rejects.toMatchObject(refused);
      await expect(refundStepUpAttempt(s.owner)).resolves.toBeUndefined();
      await expect(refundHit(db, "mfa-manage:u1", RULE)).resolves.toBeUndefined();
    });
    await expect(limitStepUpAttempts(s.owner)).resolves.toBeUndefined();
  });

  it("token guesses: Storefront API tokens, affiliate codes and resume links get no answer", async () => {
    const s = await makeStore("toko-a");
    const token = signResumeToken(s.storeId, "a".repeat(32), new Date()).token;
    await withoutCounter(async () => {
      await expect(storefrontBadTokenBlocked(db, IP)).rejects.toMatchObject(refused);
      await expect(storefrontBadTokenHit(db, IP)).rejects.toMatchObject(refused);
      await expect(peekHits(db, "code:cart:x", RULE)).rejects.toMatchObject(refused);
      await expect(usableTypedCode(db, s.storeId, randomUUID(), "KODE1")).rejects.toMatchObject(refused);
      expect(await resumeCheckout(db, token, { clientIp: IP })).toEqual({ ok: false, reason: "temporarily_unavailable" });
    });
  });

  it("affiliate sign-up and store application: nothing is created", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    const a = await makeAffiliate();
    const users = (await platform.select().from(user)).length;
    await withoutCounter(async () => {
      const hash = vi.fn(async () => "hashed");
      await expect(startAffiliateSignup(db, dbMailer(db), { email: "t90@example.com", displayName: "Afiliator", phone: "081234567891", clientIp: IP }, hash, (t) => t)).rejects.toMatchObject(refused);
      expect(hash).not.toHaveBeenCalled();
      await expect(applyToStore(db, a.affiliateId, { storeId: s.storeId, noticeVersion: 1 })).rejects.toMatchObject(refused);
    });
    expect((await platform.select().from(user)).length).toBe(users);
  });

  it("checkout: cart changes, previews, provider quotes and the order are refused; stock, cart and orders are untouched, and the same request works afterwards", async () => {
    const s = await makeStore("toko-a", { stock: 10 });
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add");
    const input = buyer();
    await withoutCounter(async () => {
      await expect(limitCartMutation(db, { clientIp: IP, cartId })).rejects.toMatchObject(refused);
      await expect(checkoutPromotionPreview(db, cartId, { buyerPhone: input.buyerPhone, paymentMethod: "cod" })).rejects.toMatchObject(refused);
      await expect(limitSellerProviderUse(db, "quote", s.storeId, IP)).rejects.toMatchObject(refused);
      await expect(placeOrder(db, cartId, input, undefined, { clientIp: IP })).rejects.toMatchObject(refused);
      await expect(storefrontChannelHit(db, 1, "write")).rejects.toMatchObject(refused);
      await expect(requestPaymentCheck(db, { storeId: s.storeId, orderId: 1 }, { clientIp: IP })).rejects.toMatchObject(refused);
      await expect(uploadPaymentProof(db, { storeId: s.storeId, orderId: 1 }, [], async () => {})).rejects.toMatchObject(refused);
    });
    const stock = async () => (await platform.select({ n: variant.stock }).from(variant).where(eq(variant.id, s.variantId)))[0]!.n;
    expect(await platform.select().from(order)).toEqual([]);
    expect(await stock()).toBe(10);
    const placed = await placeOrder(db, cartId, input, undefined, { clientIp: IP });
    expect(placed.replayed).toBe(false);
    expect(await stock()).toBe(8);
    // The idempotent replay is answered before anything is counted, so an outage never turns a retry into a second order or an error.
    await withoutCounter(async () => expect(await placeOrder(db, cartId, input, undefined, { clientIp: IP })).toEqual({ orderId: placed.orderId, replayed: true }));
    expect(await stock()).toBe(8);
  });

  it("optional or partial views degrade: the capture is dropped and digital links stay hidden", async () => {
    const s = await makeStore("toko-a");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await withoutCounter(async () => {
      expect(await captureCheckoutSession(db, cartId, { buyerName: "Budi" }, { clientIp: IP })).toEqual({ saved: false });
      expect(await resolveOrderDigitalGrants(db, { storeId: s.storeId, orderId: 1 }, { clientIp: IP })).toEqual({ storeSuspended: false, rateLimited: true, retryAfterSec: COUNTER_RETRY_SEC, grants: [] });
    });
  });
});

describe("T-90 open buckets let the request pass uncounted", () => {
  it("storefront reads, feeds and ad signals", async () => {
    const s = await makeStore("toko-a");
    await withoutCounter(async () => {
      expect((await storefrontChannelHit(db, 1, "read")).allowed).toBe(true);
      expect(await limitFeedFetch(db, s.sf)).toBeNull();
      await expect(enforceLimits(db, [{ key: `signal:ip:${IP}`, rule: RULE }], "open")).resolves.toBeUndefined();
    });
    expect(await platform.select().from(rateLimit)).toEqual([]);
  });

  it("a referral click is redirected and captured, also inside the store host's transaction", async () => {
    const s = await makeStore("toko-a");
    await openStore(s, 1_000);
    await optIn(s);
    const a = await makeAffiliate();
    await member(a, s);
    const { token } = await link(a, s);
    await withoutCounter(async () => {
      const input = { token, decision: "capture", clientIp: IP } as const;
      expect(await captureReferralClick(db, input)).toMatchObject({ mode: "capture", target: { storeSlug: "toko-a" } });
      // The failed counter statement must not abort the caller's transaction (route `/r/[token]` on a store host).
      expect(await db.transaction((tx) => captureReferralClick(tx, input))).toMatchObject({ mode: "capture" });
    });
    expect(await platform.select().from(affiliateClick)).toHaveLength(2);
  });

  it("a counter that works still limits an open bucket", async () => {
    for (let i = 0; i < 2; i++) await enforceLimits(db, [{ key: "signal:ip:203.0.113.78", rule: { limit: 2, windowSec: 86_400 } }], "open");
    await expect(enforceLimits(db, [{ key: "signal:ip:203.0.113.78", rule: { limit: 2, windowSec: 86_400 } }], "open")).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("T-90 the log signal", () => {
  it("is one line per bucket, outcome and minute, counts what it held back, and names no key", async () => {
    let now = Date.now();
    const at = vi.spyOn(Date, "now").mockImplementation(() => now);
    await withoutCounter(async () => {
      for (let i = 0; i < 20; i++) await expect(hit(db, `t90sig:user:secret-user-${i}`, RULE)).rejects.toBeInstanceOf(CounterUnavailableError);
      await hit(db, `t90sig:ip:${IP}`, RULE, "open");
      expect(lines()).toEqual([
        expect.objectContaining({ level: "error", bucket: "t90sig", outcome: "refused", code: "42501", suppressed: 0 }),
        expect.objectContaining({ bucket: "t90sig", outcome: "allowed", code: "42501", suppressed: 0 }),
      ]);
      now += 60_000;
      await expect(hit(db, "t90sig:user:secret-user-21", RULE)).rejects.toMatchObject(refused);
    });
    at.mockRestore();
    expect(lines()).toHaveLength(3);
    expect(lines()[2]).toMatchObject({ outcome: "refused", suppressed: 19 });
    expect(log.mock.calls.flat().join("\n")).not.toMatch(/secret-user|203\.0\.113|insert into|params/i);
  });

  it("a missing key ring stays its own error, also for an open bucket; sign-in still refuses and names it", async () => {
    vi.stubEnv("KEYRING_BUYER_FINGERPRINT", "");
    try {
      for (const mode of ["closed", "open"] as const) await expect(hit(db, `t90ring:ip:${IP}`, RULE, mode)).rejects.toThrow("buyer_key_unavailable");
      expect(lines()).toEqual([]);
      // A surface no other case here uses: a repeated line of the same bucket is held back for a minute.
      expect(await authRateLimitStorage(() => db, "ringless").consume(`${IP}|/sign-in/email`, { window: 10, max: 3 })).toEqual({ allowed: false, retryAfter: 10 });
      expect(lines()).toEqual([expect.objectContaining({ bucket: "auth:ringless", outcome: "refused", code: "buyer_key_unavailable" })]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("the refusal carries no key, database text or cause", async () => {
    const err = await withoutCounter(() => hit(db, "t90err:user:secret-user", RULE).catch((e: unknown) => e as CounterUnavailableError));
    expect(err).toBeInstanceOf(CounterUnavailableError);
    expect(err).not.toHaveProperty("cause");
    expect((err as Error).message).toBe(`Layanan sedang sibuk. Coba lagi dalam ${COUNTER_RETRY_SEC} detik.`);
  });
});
