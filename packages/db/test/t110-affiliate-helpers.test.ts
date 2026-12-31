import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { eq, like, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  affiliateContext,
  completeAffiliateVerification,
  createCode,
  listOwnCodes,
  previewAffiliateVerification,
  startAffiliateSignup,
} from "../src/affiliate/accounts.ts";
import { sellerWaiting } from "../src/seller/commerce/waiting.ts";
import { listOpenAffiliateStores, listStoreAffiliateProducts, openAffiliateProgramme } from "../src/affiliate/membership.ts";
import { sellerAffiliateFreezeStatus, setOfferStatus } from "../src/affiliate/seller.ts";
import { RL_AFF_STEPUP } from "../src/affiliate/settings.ts";
import { acceptAffiliateProgrammeTerms, sellerAffiliateTermsStatus } from "../src/affiliate/terms.ts";
import { affiliateArrearsPolicy, freezeAffiliateProgramme, listFrozenAffiliateProgrammes, unfreezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { dbMailer } from "../src/platform/accounts.ts";
import { hit, peekHits, refundHit } from "../src/platform/rate-limit.ts";
import { account, auditLog, mailOutbox, rateLimit, user, verification } from "../src/schema.ts";
import { admin, db, makeOperator, makeStore, makeUser, platform } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { errCode, makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

billingTestSetup();
beforeEach(resetFixtures);

describe("T-110 affiliate screen helpers", () => {
  it("affiliate signup creates no user before verification, mails a single-use link, verifies once without mutating on preview, and avoids enumeration or premature hashing", async () => {
    const mailer = dbMailer(db);
    let mailedToken = "";
    let hashCalls = 0;
    const hashFn = async () => {
      hashCalls += 1;
      return `hashed-pw-${hashCalls}`;
    };
    const out = await startAffiliateSignup(
      db,
      mailer,
      { email: "baru-aff@example.com", displayName: "Afiliator Baru", phone: "081234567890", clientIp: "198.51.100.1" },
      hashFn,
      (token) => {
        mailedToken = token;
        return `https://affiliate.bukalaris.com/affiliate/apply/verify/${token}`;
      },
    );
    expect(out).toEqual({ outcome: "queued" });
    expect(hashCalls).toBe(1);
    expect(mailedToken.length).toBeGreaterThanOrEqual(32);

    // S-1: no user or credential account row exists until email verification succeeds (prevents unverified login & squatting).
    expect(await admin.select().from(user).where(eq(user.email, "baru-aff@example.com"))).toHaveLength(0);
    expect(await admin.select().from(account)).toHaveLength(0);

    // Mail was queued with one-time purpose and the seller-pays disclosure.
    const mails = await admin.select().from(mailOutbox).where(eq(mailOutbox.toEmail, "baru-aff@example.com"));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.oneTimePurpose).toBe("invitation");
    expect(mails[0]!.textBody).toContain(mailedToken);
    expect(mails[0]!.textBody).toContain("Komisi dibayar langsung oleh toko");
    // D-53 (T-156): the address and the name are both the applicant's choice, so the name is not mailed.
    expect(mails[0]!.textBody).not.toContain("Afiliator Baru");

    // Preview is read-only: calling it twice returns valid and creates no user or affiliate yet.
    const preview1 = await previewAffiliateVerification(db, mailedToken);
    const preview2 = await previewAffiliateVerification(db, mailedToken);
    expect(preview1).toEqual({ status: "valid", email: "baru-aff@example.com" });
    expect(preview2).toEqual(preview1);
    expect(await admin.select().from(user).where(eq(user.email, "baru-aff@example.com"))).toHaveLength(0);

    // Completing verification creates the verified user + credential account + active affiliate once.
    const done = await completeAffiliateVerification(db, platform, mailedToken);
    expect(done).toMatchObject({ ok: true, email: "baru-aff@example.com" });
    if (!done.ok) throw new Error("unreachable");

    // Second use of the same token fails cleanly.
    expect(await completeAffiliateVerification(db, platform, mailedToken)).toEqual({ ok: false, code: "invalid" });
    expect(await previewAffiliateVerification(db, mailedToken)).toEqual({ status: "invalid" });

    // Affiliate context resolves cleanly and never exposes contactPhone.
    const [createdUser] = await admin.select().from(user).where(eq(user.email, "baru-aff@example.com"));
    expect(createdUser!.emailVerified).toBe(true);
    const ctx = await affiliateContext(platform, createdUser!.id);
    expect(ctx).toMatchObject({
      ok: true,
      affiliate: { id: done.affiliateId, displayName: "Afiliator Baru", status: "active", email: "baru-aff@example.com", emailVerified: true },
    });
    expect(JSON.stringify(ctx)).not.toContain("81234567890");

    // Audit entry recorded without phone or email.
    const audits = await admin.select().from(auditLog).where(eq(auditLog.action, "affiliate.signup.verified"));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).not.toContain("81234567890");

    // Existing seller email gets the exact same uniform queued response, sends no mail, skips password hashing (S-4), and creates no affiliate row.
    const sellerUserId = await makeUser("seller-existing");
    const [sellerRow] = await admin.select({ email: user.email }).from(user).where(eq(user.id, sellerUserId));
    const mailCountBefore = (await admin.select().from(mailOutbox)).length;
    const hashCallsBefore = hashCalls;
    const dup = await startAffiliateSignup(
      db,
      mailer,
      { email: sellerRow!.email, displayName: "Hijack", phone: "081234567899", clientIp: "198.51.100.2" },
      hashFn,
      (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
    );
    expect(dup).toEqual({ outcome: "queued" });
    expect(hashCalls).toBe(hashCallsBefore);
    expect((await admin.select().from(mailOutbox)).length).toBe(mailCountBefore);
    expect(await affiliateContext(platform, sellerUserId)).toEqual({ ok: false, reason: "not_affiliate" });
  });

  it("expired token allows re-registration and concurrent duplicate verifications succeed at most once without 23505 crashes (S-1)", async () => {
    const mailer = dbMailer(db);
    let token1 = "";
    await startAffiliateSignup(
      db,
      mailer,
      { email: "ulang@example.com", displayName: "Ulang", phone: "081234567880", clientIp: "198.51.100.21" },
      async () => "hash-1",
      (t) => ((token1 = t), `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`),
    );
    // Expire token1.
    await admin.update(verification).set({ expiresAt: new Date(Date.now() - 60_000) });
    expect(await previewAffiliateVerification(db, token1)).toEqual({ status: "expired" });
    expect(await completeAffiliateVerification(db, platform, token1)).toEqual({ ok: false, code: "expired" });

    // Re-registering the same email succeeds cleanly and issues two concurrent tokens to test race safety.
    let token2 = "";
    let token3 = "";
    await startAffiliateSignup(
      db,
      mailer,
      { email: "ulang@example.com", displayName: "Ulang", phone: "081234567880", clientIp: "198.51.100.22" },
      async () => "hash-2",
      (t) => ((token2 = t), `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`),
    );
    await startAffiliateSignup(
      db,
      mailer,
      { email: "ulang@example.com", displayName: "Ulang", phone: "081234567880", clientIp: "198.51.100.23" },
      async () => "hash-3",
      (t) => ((token3 = t), `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`),
    );
    const [r2, r3] = await Promise.all([
      completeAffiliateVerification(db, platform, token2),
      completeAffiliateVerification(db, platform, token3),
    ]);
    const okCount = [r2, r3].filter((r) => r.ok).length;
    const invalidCount = [r2, r3].filter((r) => !r.ok && r.code === "invalid").length;
    expect({ okCount, invalidCount }).toEqual({ okCount: 1, invalidCount: 1 });
  });

  it("a verification that loses the race for its e-mail answers invalid and spends its token, without a database error (S-1, T-110 follow-up)", async () => {
    let token = "";
    await startAffiliateSignup(
      db,
      dbMailer(db),
      { email: "balapan@example.com", displayName: "Balapan", phone: "081234567881", clientIp: "198.51.100.24" },
      async () => "hash-race",
      (t) => ((token = t), `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`),
    );
    const verifications = () => admin.select({ id: verification.id }).from(verification).where(like(verification.identifier, "affiliate-verify:%"));
    expect(await verifications(), "the signup left its one verification").toHaveLength(1);
    // Another verification for the same e-mail has inserted its user and not committed yet. This one's check does not see that user, so its
    // insert waits on the unique e-mail index and fails once the other commits: the order the flaky concurrent case above hits by chance.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const other = admin.transaction(async (tx) => {
      await tx.insert(user).values({ id: randomUUID(), email: "balapan@example.com", name: "Lain" });
      held();
      await released;
    });
    await holding;
    const verifying = completeAffiliateVerification(db, platform, token);
    for (let i = 0; ; i++) {
      const [w] = (await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[];
      if (w!.n > 0) break;
      if (i > 200) throw new Error("the verification never waited on the e-mail index");
      await sleep(25);
    }
    release();
    await other;
    expect(await verifying).toEqual({ ok: false, code: "invalid" });
    expect(await verifications(), "the token is spent: its verification row is gone").toEqual([]);
    expect(await admin.select({ id: user.id }).from(user).where(eq(user.email, "balapan@example.com")), "only the other user").toHaveLength(1);
    expect(await admin.select({ id: account.id }).from(account).where(eq(account.password, "hash-race")), "no credential of the loser").toEqual([]);
  });

  it("RL-AFF-SIGNUP hashes both IP and email, checks IP before email quota, skips hashing when limited, and refundHit returns step-up slots (C-3, S-4)", async () => {
    const mailer = dbMailer(db);
    let hashCalls = 0;
    const hashFn = async () => `h-${++hashCalls}`;

    // 3 attempts for one email across different IPs pass; 4th is rate-limited without hashing.
    for (let i = 1; i <= 3; i++) {
      await startAffiliateSignup(
        db,
        mailer,
        { email: "capped-email@example.com", displayName: "Uji", phone: "081234567891", clientIp: `198.51.100.${10 + i}` },
        hashFn,
        (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
      );
    }
    const hashesBeforeEmailCap = hashCalls;
    expect(
      await errCode(
        startAffiliateSignup(
          db,
          mailer,
          { email: "capped-email@example.com", displayName: "Uji", phone: "081234567891", clientIp: "198.51.100.14" },
          hashFn,
          (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
        ),
      ),
    ).toBe("rate_limited");
    expect(hashCalls).toBe(hashesBeforeEmailCap);

    // 5 attempts from one IP pass; 6th targeting a fresh victim email is blocked on IP BEFORE charging victim's email quota.
    for (let i = 1; i <= 5; i++) {
      await startAffiliateSignup(
        db,
        mailer,
        { email: `ip-user-${i}@example.com`, displayName: "Uji", phone: "081234567892", clientIp: "198.51.100.50" },
        hashFn,
        (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
      );
    }
    const hashesBeforeIpCap = hashCalls;
    expect(
      await errCode(
        startAffiliateSignup(
          db,
          mailer,
          { email: "victim-untouched@example.com", displayName: "Uji", phone: "081234567892", clientIp: "198.51.100.50" },
          hashFn,
          (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
        ),
      ),
    ).toBe("rate_limited");
    expect(hashCalls).toBe(hashesBeforeIpCap);

    // Victim's email still gets all 3 attempts from clean IPs (proves IP limit fired before email quota).
    for (let i = 1; i <= 3; i++) {
      await startAffiliateSignup(
        db,
        mailer,
        { email: "victim-untouched@example.com", displayName: "Uji", phone: "081234567892", clientIp: `198.51.100.${60 + i}` },
        hashFn,
        (t) => `https://affiliate.bukalaris.com/affiliate/apply/verify/${t}`,
      );
    }

    // Neither raw email nor raw IP appears anywhere in rate_limit.key.
    const keys = (await admin.select({ key: rateLimit.key }).from(rateLimit)).map((r) => r.key);
    expect(keys.some((k) => k.includes("capped-email@example.com"))).toBe(false);
    expect(keys.some((k) => k.includes("198.51.100."))).toBe(false);

    // Step-up refund helper returns a slot cleanly on the app role.
    const stepKey = "aff-stepup:test-user";
    expect((await hit(db, stepKey, RL_AFF_STEPUP)).count).toBe(1);
    await refundHit(db, stepKey, RL_AFF_STEPUP);
    expect(await peekHits(db, stepKey, RL_AFF_STEPUP)).toBe(0);
  });

  it("own codes, seller terms/freeze status, open stores directory, store offers, and console frozen list/policy enforce boundaries", async () => {
    const s = await makeStore("toko-open", { price: 100_000, stock: 20 });
    const sClosed = await makeStore("toko-closed", { price: 50_000, stock: 10 });
    void sClosed;
    const scope = s.owner;

    // Before accepting terms.
    const beforeTerms = await sellerAffiliateTermsStatus(scope);
    expect(beforeTerms.acceptedCurrent).toBe(false);
    expect(beforeTerms.current.version).toBe(1);
    expect(beforeTerms.current.isDraft).toBe(true);
    await acceptAffiliateProgrammeTerms(scope, { version: beforeTerms.current.version, agreed: true });
    const afterTerms = await sellerAffiliateTermsStatus(scope);
    expect(afterTerms.acceptedCurrent).toBe(true);
    expect(afterTerms.acceptedAt).toBeInstanceOf(Date);

    // Open store appears in directory; closed store does not.
    await openStore(s, 1_000);
    await optIn(s, s.productId, 1_500);
    const openStores = await listOpenAffiliateStores(platform);
    expect(openStores.map((x) => x.slug)).toEqual(["toko-open"]);
    const offers = await listStoreAffiliateProducts(platform, s.storeId);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.rateBps).toBe(1_500);

    // Own codes isolated per affiliate under RLS.
    const a1 = await makeAffiliate();
    const a2 = await makeAffiliate();
    await createCode(db, a1.affiliateId, { code: "SATU10" });
    await createCode(db, a2.affiliateId, { code: "DUA20" });
    expect((await listOwnCodes(db, a1.affiliateId)).map((c) => c.code)).toEqual(["SATU10"]);
    expect((await listOwnCodes(db, a2.affiliateId)).map((c) => c.code)).toEqual(["DUA20"]);

    // Freeze removes store from open directory, shows on seller freeze status and console frozen list even with zero arrears.
    const op = await makeOperator(["affiliate.arrears.read", "affiliate.programme.freeze", "affiliate.policy.manage"]);
    const opNoCap = await makeOperator(["dashboard.read"]);
    expect(await errCode(listFrozenAffiliateProgrammes(opNoCap))).toBe("forbidden");
    expect(await errCode(affiliateArrearsPolicy(opNoCap))).toBe("forbidden");

    const policy = await affiliateArrearsPolicy(op);
    expect(policy.arrearsDays).toBe(14);
    expect(policy.minRateBps).toBe(100);
    expect(policy.maxRateBps).toBe(5000);

    await freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Tunggakan uji T110" });
    expect(await sellerAffiliateFreezeStatus(scope)).toMatchObject({ frozen: true, reason: "Tunggakan uji T110" });
    expect(await listOpenAffiliateStores(platform)).toEqual([]);
    expect(await listStoreAffiliateProducts(platform, s.storeId)).toEqual([]);
    const frozenList = await listFrozenAffiliateProgrammes(op);
    expect(frozenList).toHaveLength(1);
    expect(frozenList[0]).toMatchObject({ storeId: s.storeId, storeSlug: "toko-open", reason: "Tunggakan uji T110" });

    // Unfreezing restores open directory and clears frozen list.
    await unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Sudah diselesaikan" });
    expect(await sellerAffiliateFreezeStatus(scope)).toMatchObject({ frozen: false, reason: null });
    expect(await listFrozenAffiliateProgrammes(op)).toEqual([]);
    expect((await listOpenAffiliateStores(platform)).map((x) => x.slug)).toEqual(["toko-open"]);

    // Suspended user identity is rejected by affiliateContext.
    await admin.execute(sql`update "user" set suspended_at = now() where id = ${a1.userId}`);
    expect(await affiliateContext(platform, a1.userId)).toEqual({ ok: false, reason: "identity_suspended" });
  });

  it("the recruiting link opens only a running programme: unknown, malformed, closed, frozen and inactive stores answer the same nothing; the seller counts waiting applications of its own store", async () => {
    const s = await makeStore("toko-rekrut", { price: 100_000, stock: 5 });
    const other = await makeStore("toko-lain", { price: 100_000, stock: 5 });
    expect(await openAffiliateProgramme(platform, "toko-rekrut")).toBeNull(); // closed by default
    await openStore(s, 750);
    await openStore(other, 1_000);
    expect(await openAffiliateProgramme(platform, "toko-rekrut")).toEqual({ storeId: s.storeId, slug: "toko-rekrut", name: "Toko toko-rekrut", defaultRateBps: 750, autoApprove: false, holdDays: 3, paysCommission: true });
    // Without a standard rate it pays only through an active product with a rate of its own.
    const pays = async () => (await openAffiliateProgramme(platform, "toko-rekrut"))!.paysCommission;
    await openStore(s, null);
    expect(await pays()).toBe(false);
    const offerId = await optIn(s, s.productId, 1_500);
    expect(await pays()).toBe(true);
    await setOfferStatus(s.owner, { offerId, status: "paused" });
    expect(await pays()).toBe(false);
    await openStore(s, 750);
    for (const slug of ["toko-hilang", "", "TOKO-REKRUT", "toko-rekrut\u0000", "../toko-rekrut", "%"]) expect(await openAffiliateProgramme(platform, slug), slug).toBeNull();

    await member(await makeAffiliate(), s, "pending");
    await member(await makeAffiliate(), s, "active");
    await member(await makeAffiliate(), other, "pending");
    expect((await sellerWaiting(s.owner)).affiliates).toBe(1);

    const op = await makeOperator(["affiliate.programme.freeze"]);
    await freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Tunggakan komisi" });
    expect(await openAffiliateProgramme(platform, "toko-rekrut")).toBeNull();
    await unfreezeAffiliateProgramme(op, { storeId: s.storeId, reason: "Sudah dibayar" });
    expect(await openAffiliateProgramme(platform, "toko-rekrut")).not.toBeNull();
    await admin.execute(sql`update store set status = 'suspended' where id = ${s.storeId}`);
    expect(await openAffiliateProgramme(platform, "toko-rekrut")).toBeNull();
    await openStore(other, 1_000, "closed");
    expect(await openAffiliateProgramme(platform, "toko-lain")).toBeNull();
  });
});
