import { createHash, createHmac, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startAffiliateSignup } from "../src/affiliate/accounts.ts";
import { dbMailer } from "../src/platform/accounts.ts";
import { authRateLimitStorage, hit, peekHits, refundHit, storedKey } from "../src/platform/rate-limit.ts";
import { rateLimit } from "../src/schema.ts";
import { storefrontBadTokenBlocked, storefrontBadTokenHit } from "../src/storefront/idempotency.ts";
import { db, platform } from "./helpers.ts";

// T-132 (PRIV-1, D-62): the shared counter never stores a client address; it stores keyed fingerprints (`<key id>.<hmac>`).
const RULE = { limit: 5, windowSec: 600 };
const keys = async () => (await platform.select({ key: rateLimit.key, count: rateLimit.count }).from(rateLimit)).map((r) => ({ ...r, count: Number(r.count) }));
afterEach(() => vi.unstubAllEnvs());

// The expected fingerprint, computed here from the configured ring rather than by the code under test.
const RING = process.env.KEYRING_BUYER_FINGERPRINT!.split(",")[0]!;
const KEY_ID = RING.slice(0, RING.indexOf(":"));
const fp = (purpose: string, kind: string, value: string) =>
  `${KEY_ID}.${createHmac("sha256", Buffer.from(RING.slice(RING.indexOf(":") + 1), "base64")).update(`buyer.${purpose}\u0000${kind}\u0000${value}`).digest("hex")}`;
/** The `ip:` value of a stored key: scope and address under purpose `rate.client_ip`. */
const ipFp = (scope: string, address: string) => fp("rate.client_ip", "ip", `${scope}\u0000${address}`);

describe("T-132 rate-limit keys hold no client address", () => {
  it("an IPv4 or IPv6 address never reaches the table; the stored key is the keyed fingerprint of scope and address", async () => {
    for (const ip of ["203.0.113.7", "2001:db8::1"]) {
      await hit(db, `order:ip:${ip}`, RULE);
      await hit(db, `order:ip:${ip}`, RULE);
    }
    await hit(db, "voucher:42:ip:203.0.113.7", RULE);
    await storefrontBadTokenHit(db, "203.0.113.7");
    const rows = await keys();
    expect(rows.map((r) => r.key).filter((k) => k.includes("203.0.113.7") || k.includes("2001:db8"))).toEqual([]);
    expect(rows.find((r) => r.key === `order:ip:${ipFp("order", "203.0.113.7")}`)?.count, "two hits on one address, under the ring's secret").toBe(2);
    expect(rows.find((r) => r.key === `order:ip:${ipFp("order", "2001:db8::1")}`)?.count).toBe(2);
    expect(rows.some((r) => r.key === `voucher:42:ip:${ipFp("voucher:42", "203.0.113.7")}`), "a store-scoped limiter").toBe(true);
    expect(rows.some((r) => r.key === `sfapi:badtoken:ip:${ipFp("sfapi:badtoken", "203.0.113.7")}`), "the Storefront API bad-token key").toBe(true);
    expect(storedKey("order:ip:203.0.113.7").split(":ip:")[1], "one client in two limiters is not linkable").not.toBe(storedKey("voucher:42:ip:203.0.113.7").split(":ip:")[1]);
    expect(storedKey("ip:203.0.113.7"), "an `ip:` dimension at the start of a key").toBe(`ip:${ipFp("", "203.0.113.7")}`);
    expect(storedKey("order:cart:7f0c"), "keys without an address are unchanged").toBe("order:cart:7f0c");
  });

  it("peek and refund find the same stored row", async () => {
    await hit(db, "resume:ip:198.51.100.4", RULE);
    expect(await peekHits(db, "resume:ip:198.51.100.4", RULE)).toBe(1);
    await refundHit(db, "resume:ip:198.51.100.4", RULE);
    expect(await peekHits(db, "resume:ip:198.51.100.4", RULE)).toBe(0);
    expect(await storefrontBadTokenBlocked(db, "198.51.100.5"), "an address under its bad-token budget may try").toBeNull();
  });

  it("the fingerprint is keyed: the same key id with another secret gives another stored key", () => {
    const before = storedKey("order:ip:203.0.113.7");
    vi.stubEnv("KEYRING_BUYER_FINGERPRINT", `${KEY_ID}:${randomBytes(32).toString("base64")}`);
    const after = storedKey("order:ip:203.0.113.7");
    expect(after.startsWith(`order:ip:${KEY_ID}.`)).toBe(true);
    expect(after).not.toBe(before);
  });

  it("the sign-in limiter stores the keyed fingerprint of `<ip>|<path>` under its own purpose, not the address and not a plain hash", async () => {
    const storage = authRateLimitStorage(() => db, "seller");
    const betterAuthKey = "203.0.113.7|/sign-in/email";
    expect(await storage.consume(betterAuthKey, { window: 10, max: 3 })).toEqual({ allowed: true, retryAfter: null });
    const auth = (await keys()).filter((r) => r.key.startsWith("auth:"));
    expect(auth.map((r) => r.key)).toEqual([`auth:seller:${fp("rate.auth_client", "ip", betterAuthKey)}`]);
    expect(auth[0]!.key, "the unkeyed SHA-256 of T-83").not.toContain(createHash("sha256").update(betterAuthKey).digest("hex"));
  });

  it("the sign-in limiter refuses for one window and logs no address when the ring is unusable", async () => {
    vi.stubEnv("KEYRING_BUYER_FINGERPRINT", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = authRateLimitStorage(() => db, "seller");
    expect(await storage.consume("203.0.113.7|/sign-in/email", { window: 10, max: 3 })).toEqual({ allowed: false, retryAfter: 10 });
    const lines = log.mock.calls.flat().join("\n");
    log.mockRestore();
    expect(lines).toContain("rate_limit_store_failed");
    expect(lines).not.toContain("203.0.113.7");
    expect((await keys()).filter((r) => r.key.startsWith("auth:"))).toEqual([]);
  });

  it("the affiliate sign-up limiter keys the e-mail and the address with keyed fingerprints under their own purposes", async () => {
    const email = "t132-aff@example.com";
    await startAffiliateSignup(db, dbMailer(db), { email, displayName: "Afiliator T132", phone: "081234567891", clientIp: "198.51.100.77" }, async () => "hashed", (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`);
    const signup = (await keys()).map((r) => r.key).filter((k) => k.startsWith("aff-signup:")).sort();
    expect(signup).toEqual([`aff-signup:email:${fp("rate.aff_signup_email", "email", email)}`, `aff-signup:ip:${ipFp("aff-signup", "198.51.100.77")}`].sort());
    expect(signup.join(" "), "the unkeyed SHA-256 used before").not.toContain(createHash("sha256").update(email).digest("hex").slice(0, 32));
  });
});
