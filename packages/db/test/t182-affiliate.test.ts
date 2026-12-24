import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createLink, listOwnLinks, renameLink, revokeLink } from "../src/affiliate/accounts.ts";
import { captureReferralClick } from "../src/affiliate/click.ts";
import { ownLinkResults } from "../src/affiliate/ledger.ts";
import { affiliateProgrammeLimits, listOwnMemberships, listStoreAffiliateProducts, reviewMembership } from "../src/affiliate/membership.ts";
import { setOfferStatus } from "../src/affiliate/seller.ts";
import { mailOutbox, product, store, user } from "../src/schema.ts";
import { admin, db, makeStore, platform, seller as sellerScope } from "./helpers.ts";
import { addProduct, buy, click, code, errCode, link, makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

// T-182 (C58 to C61), the services of the affiliate portal on migration 0049; the database's own rules are in t182-wave3.test.ts.
beforeEach(resetFixtures);

describe("C58: links to any earning product, with a name", () => {
  it("lists every active product with a rate, with or without a rule of its own; paused, draft and rateless ones are left out", async () => {
    const s = await makeStore("toko-a");
    await openStore(s, 1_000);
    const [special, paused, draft] = [await addProduct(s, 50_000, "Khusus"), await addProduct(s, 50_000, "Jeda"), await addProduct(s, 50_000, "Draf")];
    const offerId = await optIn(s, special.productId, 1_500);
    await setOfferStatus(s.owner, { offerId: await optIn(s, paused.productId), status: "paused" });
    await admin.update(product).set({ status: "draft" }).where(eq(product.id, draft.productId));
    const list = async () => (await listStoreAffiliateProducts(platform, s.storeId)).map((p) => [p.productId, p.rateBps, p.special, p.offerId]).sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(await list()).toEqual([[s.productId, 1_000, false, null], [special.productId, 1_500, true, offerId]]);
    await openStore(s, null); // no standard rate: only the product with its own earns
    expect((await list()).map((p) => p[0])).toEqual([special.productId]);
  });

  it("a named product link leads to its product; its name is one line of 60 at most, changes and clears, and nobody else can touch it", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await openStore(s);
    const [a, b] = [await makeAffiliate(), await makeAffiliate()];
    const l = await createLink(db, a.affiliateId, { storeId: s.storeId, productId: s.productId, label: "  Bio\n Instagram " });
    const own = async () => (await listOwnLinks(db, a.affiliateId)).map((x) => [x.id, x.productId, x.label]);
    expect(await own()).toEqual([[l.id, s.productId, "Bio Instagram"]]);
    const [p] = await platform.select({ catalogId: product.catalogId }).from(product).where(eq(product.id, s.productId));
    expect((await captureReferralClick(db, { token: l.token, decision: "capture" }))?.target.productPath).toBe(p!.catalogId);
    expect(await errCode(createLink(db, a.affiliateId, { storeId: s.storeId, productId: other.productId }))).toBe("not_found");
    expect(await errCode(createLink(db, a.affiliateId, { storeId: s.storeId, label: "x".repeat(61) }))).not.toBe("ok");
    expect(await errCode(renameLink(db, b.affiliateId, l.id, "dibajak"))).toBe("not_found");
    expect(await errCode(revokeLink(db, b.affiliateId, l.id))).toBe("not_found");
    await renameLink(db, a.affiliateId, l.id, "Bio baru");
    expect(await own()).toEqual([[l.id, s.productId, "Bio baru"]]);
    await renameLink(db, a.affiliateId, l.id, " ");
    expect(await own()).toEqual([[l.id, s.productId, null]]);
  });
});

describe("C59: results per link", () => {
  it("each affiliate reads only its own totals, over 1 to 90 WIB days ending today", async () => {
    const s = await makeStore("toko-a", { price: 100_000, stock: 50 });
    await openStore(s, 1_000);
    const [a, b] = [await makeAffiliate(), await makeAffiliate()];
    for (const x of [a, b]) await member(x, s);
    const [la, lb] = [await link(a, s), await link(b, s)];
    await code(a, "HEMAT10");
    await click(la.token);
    await buy(s, { clicks: [await click(la.token)] });
    await buy(s, { code: "HEMAT10" });
    await click(lb.token);
    for (const days of [1, 90]) {
      expect(await ownLinkResults(db, a.affiliateId, days)).toEqual([{ linkId: la.id, clicks: 2, orders: 1, commissionIdr: 10_000 }, { linkId: null, clicks: null, orders: 1, commissionIdr: 10_000 }]);
      expect(await ownLinkResults(db, b.affiliateId, days)).toEqual([{ linkId: lb.id, clicks: 1, orders: 0, commissionIdr: 0 }]);
    }
    const day = 86_400_000;
    const clicks = async (days: number, ahead: number) => (await ownLinkResults(db, a.affiliateId, days, new Date(Date.now() + ahead * day)))[0]!.clicks;
    expect([await clicks(7, 6), await clicks(7, 7)]).toEqual([2, 0]); // today is the first of the seven days, then the day before them
    for (const days of [0, 91, 1.5]) expect(await errCode(ownLinkResults(db, a.affiliateId, days)), String(days)).not.toBe("ok");
  });
});

describe("C60 and C61: a decision reaches the affiliate", () => {
  it("the affiliate reads the reason of its own refusal; each decision mails its own address once, without the reason; a refused decision mails nobody", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await openStore(s);
    await platform.update(store).set({ name: "Toko\u0007 Ayu" }).where(eq(store.id, s.storeId)); // a control character in the name must not stop the decision
    const owner = await sellerScope(s.ownerId, s.storeId);
    const [a, b] = [await makeAffiliate(), await makeAffiliate()];
    const membershipId = await member(a, s, "pending");
    await member(b, s, "pending");
    const mails = async () => admin.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox).where(sql`${mailOutbox.eventKey} like 'affiliate-%'`).orderBy(mailOutbox.id);
    const reasons = async (id: number) => (await listOwnMemberships(db, id)).map((m) => [m.status, m.reason]);

    expect(await errCode(reviewMembership(other.owner, { membershipId, to: "active" }))).toBe("not_found");
    expect(await errCode(reviewMembership(owner, { membershipId, to: "suspended", reason: "belum anggota" }))).toBe("illegal_transition");
    expect(await mails()).toEqual([]);

    expect(await reviewMembership(owner, { membershipId, to: "rejected", reason: "Kanal belum cocok" })).toBeUndefined(); // the store learns nothing about the address
    expect(await reasons(a.affiliateId)).toEqual([["rejected", "Kanal belum cocok"]]);
    expect(await reasons(b.affiliateId)).toEqual([["pending", null]]);
    await member(a, s, "pending"); // applies again: the old reason is gone
    expect(await reasons(a.affiliateId)).toEqual([["pending", null]]);
    await reviewMembership(owner, { membershipId, to: "active" });
    await reviewMembership(owner, { membershipId, to: "suspended", reason: "Promosi menyesatkan" });
    expect(await reasons(a.affiliateId)).toEqual([["suspended", "Promosi menyesatkan"]]);

    const [{ email }] = (await platform.select({ email: user.email }).from(user).where(eq(user.id, a.userId))) as [{ email: string }];
    const sent = await mails();
    expect(sent.map((m) => m.to)).toEqual([email, email, email]);
    expect(sent.map((m) => m.subject)).toEqual(["Pengajuan afiliasi ke Toko Ayu ditolak", "Keanggotaan afiliasi di Toko Ayu aktif", "Keanggotaan afiliasi di Toko Ayu ditangguhkan"]);
    expect(sent[0]!.text).toContain(`/affiliate?panel=toko-${membershipId}\n`);
    expect(JSON.stringify(sent)).not.toMatch(/Kanal belum cocok|Promosi menyesatkan/);
  });

  it("the rules an affiliate sees are the platform's limits", async () => {
    const [row] = (await admin.execute(sql`select attribution_window_days as w, hold_days as h from affiliate_policy`)) as unknown as { w: number; h: number }[];
    expect(await affiliateProgrammeLimits(db)).toEqual({ windowDays: row!.w, holdDays: row!.h });
  });
});
