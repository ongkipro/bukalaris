import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listOwnMemberships, reviewMembership } from "../src/affiliate/membership.ts";
import { captureReferralClick } from "../src/affiliate/click.ts";
import { saveAffiliatePolicy } from "../src/affiliate/seller.ts";
import { affiliateLink, affiliateMembership } from "../src/affiliate/schema-affiliate.ts";
import type { Tx } from "../src/client.ts";
import { withAffiliate, withStore } from "../src/platform/tenant.ts";
import { cart, mailOutbox, media, order, product, promoHub, store, user } from "../src/schema.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { getPublicMedia } from "../src/storefront/content.ts";
import { listStoreMedia } from "../src/storefront/landing.ts";
import { ORDER_SOURCES, TRAFFIC_SOURCES } from "../src/storefront/schema-traffic.ts";
import { admin, db, makeStore, platform } from "./helpers.ts";
import { addProduct, attributionOf, buy, click, code, link, makeAffiliate, member, openStore, resetFixtures, type A, type S } from "./t52-fixtures.ts";

// Migration 0049 (T-182, gaps C49 to C61): the isolation and state rules the database itself holds, under the real roles.
beforeEach(resetFixtures);

/** The Postgres code of a refusal, "ok" when it went through. */
const pg = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? String(e));
type Row = Record<string, unknown>;
const rows = async (tx: Pick<Tx, "execute">, q: ReturnType<typeof sql>) => [...((await tx.execute(q)) as unknown as Row[])];
const asStore = <T>(s: S, fn: (tx: Tx) => Promise<T>) => withStore(db, s.storeId, fn);
const asAffiliate = <T>(a: A, fn: (tx: Tx) => Promise<T>) => withAffiliate(db, a.affiliateId, fn);

describe("C49: the source of an order the seller entered", () => {
  it("an order may carry `chat`, a cart may not (no browser can claim it), and an unknown word is refused", async () => {
    const s = await makeStore("toko-a");
    const { orderId, cartId } = await buy(s);
    expect(await pg(asStore(s, (tx) => tx.update(order).set({ source: "chat" }).where(eq(order.id, orderId))))).toBe("ok");
    expect(await pg(platform.update(cart).set({ source: "chat" }).where(eq(cart.id, cartId)))).toBe("23514");
    expect(await pg(platform.update(order).set({ source: "marketplace" }).where(eq(order.id, orderId)))).toBe("23514");
    for (const source of ORDER_SOURCES) expect(await pg(platform.update(order).set({ source }).where(eq(order.id, orderId)))).toBe("ok");
    expect(TRAFFIC_SOURCES).not.toContain("chat");
  });
});

describe("C50: order_mail_status()", () => {
  const status = (tx: Pick<Tx, "execute">, id: number) => rows(tx, sql`select * from public.order_mail_status(${id}::bigint)`);
  const mail = (s: S, id: number, recipient: "buyer" | "seller", subject: string) =>
    asStore(s, (tx) => tx.execute(sql`select public.mail_enqueue(${`${recipient}@pribadi.example`}, ${subject}, 'isi rahasia', null, null, null, ${id}::bigint, ${recipient})`));

  it("shows the calling store one row per buyer mail, without address or body; another store, no store and the platform role get nothing", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const { orderId } = await buy(a);
    for (const subject of ["satu", "dua", "tiga", "empat", "lima"]) await mail(a, orderId, "buyer", subject);
    await mail(a, orderId, "seller", "untuk penjual");
    for (const [subject, to] of [["dua", "accepted"], ["tiga", "failed"], ["empat", "expired"], ["lima", "bounced"]] as const) await admin.update(mailOutbox).set({ deliveryStatus: to }).where(eq(mailOutbox.subject, subject));
    const seen = await asStore(a, (tx) => status(tx, orderId));
    expect(seen.map((r) => [r.r_subject, r.r_status])).toEqual([["satu", "pending"], ["dua", "accepted"], ["tiga", "failed"], ["empat", "expired"], ["lima", "failed"]]);
    expect(Object.keys(seen[0]!).sort()).toEqual(["r_accepted_at", "r_created_at", "r_mail_id", "r_status", "r_subject"]);
    expect(JSON.stringify(seen)).not.toMatch(/pribadi|rahasia/);
    expect(await asStore(b, (tx) => status(tx, orderId))).toEqual([]);
    expect(await status(db, orderId)).toEqual([]);
    expect(await pg(status(platform, orderId))).toBe("42501");
  });

  it("shows nothing for a redacted order", async () => {
    const s = await makeStore("toko-a");
    const { orderId } = await buy(s);
    await mail(s, orderId, "buyer", "satu");
    await redactOrders(s.owner, { orderIds: [orderId], override: true, reason: "permintaan pembeli" });
    expect(await admin.$count(mailOutbox, eq(mailOutbox.orderId, orderId))).toBe(1); // the row is still there
    expect(await asStore(s, (tx) => status(tx, orderId))).toEqual([]);
  });
});

describe("C55: the store's public contact", () => {
  it("starts empty; a store writes its own only; the networks take an account name, never an address", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const read = async (s: S) => (await platform.select({ address: store.publicAddress, city: store.publicCity, email: store.publicEmail, instagram: store.instagram, tiktok: store.tiktok }).from(store).where(eq(store.id, s.storeId)))[0];
    const empty = { address: null, city: null, email: null, instagram: null, tiktok: null };
    expect(await read(a)).toEqual(empty);
    const filled = { publicAddress: "Jl. Mawar 1", publicCity: "Bandung", publicEmail: "halo@toko-a.example", instagram: "toko.a_1", tiktok: "toko.a" };
    await asStore(a, (tx) => tx.update(store).set(filled)); // no WHERE on purpose: the store policy is the only filter
    expect(await read(a)).toEqual({ address: "Jl. Mawar 1", city: "Bandung", email: "halo@toko-a.example", instagram: "toko.a_1", tiktok: "toko.a" });
    expect(await read(b)).toEqual(empty);
    for (const bad of [{ publicAddress: "  " }, { publicAddress: "x".repeat(301) }, { publicCity: "" }, { publicEmail: "bukan email" }, { publicEmail: "a@b.example?bcc=c@d.example" }, { instagram: "https://evil.example/x" }, { instagram: ".." }, { instagram: "Toko" }, { tiktok: "a/b" }, { tiktok: "@toko" }])
      expect([bad, await pg(asStore(a, (tx) => tx.update(store).set(bad)))]).toEqual([bad, "23514"]);
  });
});

describe("C56: images of the store itself", () => {
  const image = (s: S, productId: number | null = null) => ({ storeId: s.storeId, productId, position: 0, mime: "image/webp" as const, width: 1200, height: 400, bytes: 1000 });

  it("a store keeps an image without a product; it is not public, only its own store's pickers list it, and no other store reads, takes or plants one", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const [m] = await asStore(a, (tx) => tx.insert(media).values(image(a)).returning({ id: media.id }));
    expect(await getPublicMedia(a.sf, m!.id)).toBeNull(); // closed until a published use opens it
    expect(await listStoreMedia(a.owner)).toMatchObject([{ id: m!.id, productId: null, productTitle: null }]);
    expect(await listStoreMedia(b.owner)).toEqual([]);
    expect(await asStore(b, (tx) => tx.select().from(media))).toEqual([]);
    expect(await asStore(b, (tx) => tx.delete(media).where(eq(media.id, m!.id)).returning())).toEqual([]);
    expect(await pg(asStore(b, (tx) => tx.insert(media).values(image(a))))).toBe("42501");
    expect(await pg(asStore(b, (tx) => tx.insert(promoHub).values({ storeId: b.storeId, bannerMediaId: m!.id })))).toBe("23503");
    expect(await pg(asStore(a, (tx) => tx.insert(promoHub).values({ storeId: a.storeId, bannerMediaId: m!.id })))).toBe("ok");
    expect(await pg(asStore(a, (tx) => tx.delete(media).where(eq(media.id, m!.id))))).toBe("23503"); // in use as the banner
  });

  it("the store key holds without a product, and a product of another store is still refused", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    expect(await pg(admin.insert(media).values({ ...image(a), storeId: 999_999_999 }))).toBe("23503");
    expect(await pg(asStore(a, (tx) => tx.insert(media).values(image(a, b.productId))))).toBe("23503");
  });
});

describe("C58: named links to a product", () => {
  const add = (a: A, s: S, over: Partial<typeof affiliateLink.$inferInsert>) =>
    asAffiliate(a, async (tx) => (await tx.insert(affiliateLink).values({ affiliateId: a.affiliateId, token: `tok${Math.random().toString(36).slice(2).padEnd(20, "0")}`, storeId: s.storeId, ...over }).returning())[0]!);
  const target = async (token: string) => (await captureReferralClick(db, { token, decision: "capture" }))?.target;

  it("another store's product is refused by the database, and a link has one destination that never moves", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await openStore(s);
    const a = await makeAffiliate();
    const offerId = Number((await rows(admin, sql`insert into affiliate_offer (store_id, product_id, updated_by) values (${s.storeId}, ${s.productId}, 'uji') returning id`))[0]!.id);
    expect(await pg(add(a, s, { productId: other.productId }))).toBe("23503");
    expect(await pg(add(a, s, { productId: s.productId, offerId }))).toBe("23514");
    expect(await pg(add(a, s, { label: "   " }))).toBe("23514");
    const l = await add(a, s, { productId: s.productId, label: "Bio Instagram" });
    const second = await addProduct(s, 50_000);
    const set = (who: A, v: Partial<typeof affiliateLink.$inferInsert>) => asAffiliate(who, (tx) => tx.update(affiliateLink).set(v).where(eq(affiliateLink.id, l.id)).returning({ label: affiliateLink.label }));
    expect(await pg(set(a, { productId: second.productId }))).toBe("23514");
    expect(await pg(set(a, { productId: null }))).toBe("23514");
    expect(await set(a, { label: "Bio baru" })).toEqual([{ label: "Bio baru" }]);
    expect(await set(await makeAffiliate(), { label: "dibajak" })).toEqual([]);
  });

  it("the click goes to the stored product without an offer row, to the store front once the product is off sale; an old link still works", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    const a = await makeAffiliate();
    const l = await add(a, s, { productId: s.productId });
    const [p] = await platform.select({ catalogId: product.catalogId }).from(product).where(eq(product.id, s.productId));
    expect(await target(l.token)).toEqual({ storeSlug: "toko-a", productPath: p!.catalogId });
    await admin.update(product).set({ status: "archived" }).where(eq(product.id, s.productId));
    expect(await target(l.token)).toEqual({ storeSlug: "toko-a", productPath: null });
    expect(await target((await link(a, s)).token)).toEqual({ storeSlug: "toko-a", productPath: null });
  });
});

describe("C59: affiliate_link_results()", () => {
  const today = sql`(now() at time zone 'Asia/Jakarta')::date`;
  const results = async (a: A, from = today, to = today) =>
    (await asAffiliate(a, (tx) => rows(tx, sql`select * from public.affiliate_link_results(${from}, ${to})`))).map((r) => ({ link: r.r_link_id === null ? null : Number(r.r_link_id), clicks: r.r_clicks === null ? null : Number(r.r_clicks), orders: Number(r.r_orders), idr: Number(r.r_commission_idr) }))
      .sort((x, y) => (x.link ?? Infinity) - (y.link ?? Infinity)); // the function promises no order: the page looks rows up by link

  async function world() {
    const s = await makeStore("toko-a", { price: 100_000, stock: 200 });
    await openStore(s, 1_000);
    const [a, b] = [await makeAffiliate(), await makeAffiliate({ name: "Afiliasi Dua" })];
    for (const x of [a, b]) await member(x, s);
    return { s, a, b, la: await link(a, s), la2: await link(a, s), lb: await link(b, s) };
  }

  it("counts the signed-in affiliate's links only; void is left out; a code order and an order whose click is gone share the row without a link", async () => {
    const { s, a, b, la, la2, lb } = await world();
    await code(a, "HEMAT10");
    const viaLink = await buy(s, { clicks: [await click(la.token)] });
    await click(la.token);
    const cancelled = await buy(s, { clicks: [await click(la2.token)] });
    await transitionOrder(s.owner, cancelled.orderId, "reject", { reason: "uji batal" });
    await buy(s, { code: "HEMAT10" });
    await buy(s, { clicks: [await click(lb.token)] });
    const mine = [{ link: la.id, clicks: 2, orders: 1, idr: 10_000 }, { link: la2.id, clicks: 1, orders: 0, idr: 0 }];
    expect(await results(a)).toEqual([...mine, { link: null, clicks: null, orders: 1, idr: 10_000 }]);
    expect(await results(b)).toEqual([{ link: lb.id, clicks: 1, orders: 1, idr: 10_000 }]);
    // the raw click retires: its order moves to the row without a link, the money stays the same
    const clickId = (await attributionOf(viaLink.orderId))!.clickId!;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select set_config('bukalaris.affiliate_retention', 'on', true)`);
      await tx.execute(sql`update affiliate_attribution set click_id = null, click_detached_at = now() where click_id = ${clickId}`);
      await tx.execute(sql`delete from affiliate_click where id = ${clickId}`);
    });
    expect(await results(a)).toEqual([{ link: la.id, clicks: 1, orders: 0, idr: 0 }, mine[1], { link: null, clicks: null, orders: 2, idr: 20_000 }]);
    // no affiliate context, a store context and the platform role see nothing
    const call = sql`select * from public.affiliate_link_results(${today}, ${today})`;
    expect(await rows(db, call)).toEqual([]);
    expect(await asStore(s, (tx) => rows(tx, call))).toEqual([]);
    expect(await pg(platform.execute(call))).toBe("42501");
  });

  it("the period is 1 to 90 WIB days, and clicks before the retained period are unknown, not zero", async () => {
    const { a, la, la2 } = await world();
    const day = (iso: string) => sql`${iso}::date`;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`alter table affiliate_link disable trigger affiliate_selector_guard`);
      await tx.execute(sql`update affiliate_link set created_at = '2026-01-01' where id = ${la.id}`);
      await tx.execute(sql`alter table affiliate_link enable trigger affiliate_selector_guard`);
      // 23:59 and 00:01 WIB around the end of 10 March
      await tx.execute(sql`insert into affiliate_click (id, link_id, affiliate_id, store_id, captured_at, expires_at)
        select 'c' || md5(v.at::text), l.id, l.affiliate_id, l.store_id, v.at, v.at + interval '30 days' from affiliate_link l, (values ('2026-03-10T16:59:00Z'::timestamptz), ('2026-03-10T17:01:00Z')) v(at) where l.id = ${la.id}`);
    });
    const clicks = async (from: string, to: string) => (await results(a, day(from), day(to))).map((r) => r.clicks);
    expect(await clicks("2026-03-10", "2026-03-10")).toEqual([1, 0]);
    expect(await clicks("2026-03-10", "2026-03-11")).toEqual([2, 0]);
    expect(await pg(clicks("2026-01-01", "2026-03-31"))).toBe("ok"); // 90 days
    expect(await pg(clicks("2026-01-01", "2026-04-01"))).toBe("22023");
    expect(await pg(clicks("2026-03-11", "2026-03-10"))).toBe("22023");
    await admin.execute(sql`insert into retention_policy (class, period_days) values ('affiliate_click', 30)`);
    try {
      expect((await results(a, sql`${today} - 60`)).map((r) => [r.link, r.clicks])).toEqual([[la.id, null], [la2.id, 0]]); // the second link is younger than the retained period
      expect((await results(a, sql`${today} - 29`)).map((r) => r.clicks)).toEqual([0, 0]);
    } finally {
      await admin.execute(sql`delete from retention_policy where class = 'affiliate_click'`);
    }
  });
});

describe("C60: the seller's reason", () => {
  it("is hidden unless that review shared it, belongs to its own affiliate, and sharing never carries over or changes afterwards", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    const [a, b] = [await makeAffiliate(), await makeAffiliate()];
    const membershipId = await member(a, s);
    await member(b, s);
    const reason = async (x: A) => (await asAffiliate(x, (tx) => rows(tx, sql`select r_reason from public.affiliate_own_memberships()`))).map((r) => r.r_reason);
    const suspend = (reasonShared?: boolean) =>
      asStore(s, (tx) => tx.update(affiliateMembership).set({ status: "suspended", statusReason: "alasan toko", reviewedBy: s.ownerId, ...(reasonShared === undefined ? {} : { reasonShared }) }).where(eq(affiliateMembership.id, membershipId)));
    const activate = () => reviewMembership(s.owner, { membershipId, to: "active" });
    await suspend(); // as every review before 0049 (and any form that does not tell the seller)
    expect(await reason(a)).toEqual([null]);
    expect(await pg(asStore(s, (tx) => tx.update(affiliateMembership).set({ reasonShared: true }).where(eq(affiliateMembership.id, membershipId))))).toBe("23514");
    await activate();
    await suspend(true);
    expect(await reason(a)).toEqual(["alasan toko"]);
    expect(await reason(b)).toEqual([null]);
    expect((await listOwnMemberships(db, b.affiliateId)).length).toBe(1);
    await activate();
    await suspend();
    expect(await reason(a)).toEqual([null]);
  });
});

describe("C61: affiliate_notify()", () => {
  const notify = (tx: Pick<Tx, "execute">, kind: string, id: number, subject: string | null = "Kabar dari toko") => rows(tx, sql`select public.affiliate_notify(${kind}, ${id}::bigint, ${subject}, 'isi', null) as sent`).then((r) => r[0]!.sent);
  /** Members join without a review, so no service has mailed the event yet. */
  const autoApprove = (s: S) => saveAffiliatePolicy(s.owner, { participation: "open", defaultRateBps: 1_000, autoApprove: true });
  const sent = () => admin.select({ to: mailOutbox.toEmail, key: mailOutbox.eventKey }).from(mailOutbox).where(sql`${mailOutbox.eventKey} is not null`).orderBy(mailOutbox.id);

  it("writes one mail per decision to the affiliate's own address, none after a rollback, and tells the store only that it did", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    await autoApprove(s);
    const a = await makeAffiliate();
    const membershipId = await member(a, s);
    const [{ email }] = (await platform.select({ email: user.email }).from(user).where(eq(user.id, a.userId))) as [{ email: string }];
    await expect(asStore(s, async (tx) => { expect(await notify(tx, "membership", membershipId)).toBe(true); throw new Error("batal"); })).rejects.toThrow("batal");
    expect(await sent()).toEqual([]);
    expect(await asStore(s, (tx) => notify(tx, "membership", membershipId))).toBe(true);
    expect(await asStore(s, (tx) => notify(tx, "membership", membershipId))).toBe(false);
    expect((await sent()).map((m) => m.to)).toEqual([email]);
    expect(await rows(admin, sql`select count(*)::int as n from job where kind = 'mail.deliver' and store_id is null`)).toEqual([{ n: 1 }]);
    await asStore(s, (tx) => tx.update(affiliateMembership).set({ status: "suspended", statusReason: "uji", reviewedBy: s.ownerId }).where(eq(affiliateMembership.id, membershipId)));
    const both = await Promise.all([0, 1].map(() => asStore(s, (tx) => notify(tx, "membership", membershipId))));
    expect(both.sort()).toEqual([false, true]); // concurrent calls: still one
    expect((await sent()).length).toBe(2);
    // the store role reads neither the mail nor the way to its address
    expect(await pg(asStore(s, (tx) => tx.select().from(mailOutbox)))).toBe("42501");
    expect(await asStore(s, (tx) => rows(tx, sql`select * from affiliate`))).toEqual([]);
    expect(await asStore(s, (tx) => rows(tx, sql`select * from job where kind = 'mail.deliver'`))).toEqual([]);
    const refused = await asStore(s, (tx) => notify(tx, "membership", membershipId, null)).catch((e: { cause?: object }) => JSON.stringify({ ...e.cause, m: String(e.cause) }));
    expect(refused).toContain("22023");
    expect(refused).not.toContain(email);
    expect(await pg(asStore(s, (tx) => notify(tx, "membership", membershipId, "a\nBcc: x@y.example")))).toBe("22023");
  });

  it("mails at most five decisions on one membership a day; every decision stands, and the skipped mail is logged without an address", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    await autoApprove(s);
    const [a, b] = [await makeAffiliate(), await makeAffiliate()];
    const [mine, other] = [await member(a, s), await member(b, s)];
    const decide = (membershipId: number, i: number) => reviewMembership(s.owner, i % 2 ? { membershipId, to: "active" } : { membershipId, to: "suspended", reason: "uji" });
    const status = async () => (await listOwnMemberships(db, a.affiliateId))[0]!.status;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const skipped = () => log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("affiliate_decision_mail_skipped"));
      for (let i = 0; i < 5; i++) await decide(mine, i);
      expect(await status()).toBe("suspended");
      await decide(mine, 1);
      expect(await status()).toBe("active");
      expect((await sent()).length).toBe(5);
      expect(skipped().map((l) => JSON.parse(l) as object)).toMatchObject([{ storeId: s.storeId, membershipId: mine, reason: "limit" }]);
      await decide(other, 0); // each membership has its own ceiling
      expect((await sent()).length).toBe(6);

      // A counter that fails costs the mail, never the decision.
      await admin.execute(sql`revoke insert on rate_limit from bukalaris_app`);
      try {
        await decide(other, 1);
      } finally {
        await admin.execute(sql`grant insert on rate_limit to bukalaris_app`);
      }
      expect((await listOwnMemberships(db, b.affiliateId))[0]!.status).toBe("active");
      expect((await sent()).length).toBe(6);
      expect(JSON.parse(skipped()[1]!)).toMatchObject({ membershipId: other, reason: "counter_failed" });
      expect(skipped().join()).not.toContain("@");
    } finally {
      log.mockRestore();
      errors.mockRestore();
    }
  });

  it("refuses a record of another store, an undecided application, an unknown event, and every other role or context", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    for (const x of [s, other]) await openStore(x);
    await autoApprove(s);
    const a = await makeAffiliate();
    const membershipId = await member(a, s);
    const waiting = await member(a, other, "pending");
    expect(await pg(asStore(other, (tx) => notify(tx, "membership", membershipId)))).toBe("42501");
    expect(await pg(asStore(other, (tx) => notify(tx, "membership", waiting)))).toBe("42501");
    expect(await pg(asStore(s, (tx) => notify(tx, "payout", membershipId)))).toBe("22023");
    expect(await pg(notify(db, "membership", membershipId))).toBe("42501");
    expect(await pg(asAffiliate(a, (tx) => notify(tx, "membership", membershipId)))).toBe("42501");
    expect(await pg(notify(platform, "membership", membershipId))).toBe("42501");
    // a payment: its own store once, never another one (the row is planted, the payment rules have their own suite)
    const [p] = await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      return rows(tx, sql`insert into affiliate_payment (store_id, affiliate_id, amount_idr, method, payer_bank_code, payer_account_name, payee_bank_code, payee_account_number, bank_reference, transferred_at, recorded_by)
        values (${s.storeId}, ${a.affiliateId}, 5000, 'bank_transfer', 'BCA', 'Pemilik', 'BRI', '0012345678901', 'TRX-UJI', now(), ${s.ownerId}) returning id`);
    });
    expect(await pg(asStore(other, (tx) => notify(tx, "payment", Number(p!.id))))).toBe("42501");
    expect(await sent()).toEqual([]);
    expect(await asStore(s, (tx) => notify(tx, "payment", Number(p!.id)))).toBe(true);
    expect(await asStore(s, (tx) => notify(tx, "payment", Number(p!.id)))).toBe(false);
    expect((await sent()).map((m) => m.key)).toEqual([`affiliate-payment:${p!.id}`]);
  });
});
