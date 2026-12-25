import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { cart, landingPage, order } from "../src/schema.ts";
import { withStore } from "../src/platform/tenant.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { customRange } from "../src/seller/commerce/dashboard.ts";
import { sellerLandingResults, sellerTraffic } from "../src/seller/commerce/insights.ts";
import { appendBlock, createLandingPage, getLandingPage, newBlock, publishLandingPage, saveDraft, unpublishLandingPage } from "../src/storefront/landing.ts";
import { landingTrafficDaily, storeTrafficDaily } from "../src/storefront/schema-traffic.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { recordTraffic } from "../src/storefront/traffic.ts";
import { admin, buyer, db, makeStore } from "./helpers.ts";

// T-204 S-09: which landing page an order came from, visits per landing page, and what the seller reads of both.

type Store = Awaited<ReturnType<typeof makeStore>>;
const NOW = new Date("2026-12-16T05:00:00Z"); // noon in Jakarta
const base = { source: "meta_ads", device: "phone", step: "landing" } as const;
const week = customRange("2026-12-10", "2026-12-16", NOW)!;

async function published(s: Store, slug: string) {
  const id = await createLandingPage(s.owner, { title: slug, slug });
  const p = (await getLandingPage(s.owner, id))!;
  await publishLandingPage(s.owner, id, await saveDraft(s.owner, id, p.draft.id, appendBlock(p.draft.document, { ...newBlock("order"), productId: s.productId } as never)));
  return id;
}
const pageOfCart = async (id: string) => (await admin.select({ p: cart.landingPageId }).from(cart).where(eq(cart.id, id)))[0]!.p;
const line = (s: Store) => ({ variantId: s.variantId, quantity: 1 });
/** A real order of one item (Rp 100.000), then dated and marked as asked. */
async function buy(s: Store, slug: string | undefined, over: { day?: string; status?: "cancelled"; test?: boolean } = {}) {
  const cartId = await setCartLine(s.sf, undefined, line(s), "add", "meta_ads", slug);
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerPhone: `08${String(Math.random()).slice(2, 12)}` }), fakeProviders);
  await admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.update(order).set({ createdAt: new Date(`${over.day ?? "2026-12-15"}T10:00:00+07:00`), ...(over.status && { status: over.status }), ...(over.test && { testOrder: true }) }).where(eq(order.id, orderId));
  });
  return (await admin.select().from(order).where(eq(order.id, orderId)))[0]!;
}
const visit = (s: Store, page: string, day = "2026-12-15") => recordTraffic(s.sf, { ...base, page }, new Date(`${day}T03:00:00Z`));

describe("T-204 S-09 the landing page of a cart and its order", () => {
  it("the order copies the page of its cart; the last landing page wins; the shop itself changes nothing", async () => {
    const s = await makeStore("lp-asal");
    const [one, two] = [await published(s, "promo-satu"), await published(s, "promo-dua")];
    const id = await setCartLine(s.sf, undefined, line(s), "add", "direct");
    expect(await pageOfCart(id)).toBeNull();
    await setCartLine(s.sf, id, line(s), "add", "direct", "promo-satu");
    expect(await pageOfCart(id)).toBe(one);
    await setCartLine(s.sf, id, line(s), "add");
    expect(await pageOfCart(id)).toBe(one);
    expect((await buy(s, "promo-dua")).landingPageId).toBe(two);
    expect((await buy(s, undefined)).landingPageId).toBeNull();
  });

  it("another store's page, a draft and an unknown address are no page, and the item still goes in the cart", async () => {
    const [a, b] = [await makeStore("lp-toko-a"), await makeStore("lp-toko-b")];
    const foreign = await published(b, "punya-b");
    await createLandingPage(a.owner, { title: "Draf", slug: "masih-draf" });
    for (const slug of ["punya-b", "masih-draf", "tidak-ada", String(foreign)]) expect(await pageOfCart(await setCartLine(a.sf, undefined, line(a), "add", "direct", slug)), slug).toBeNull();
    // The database refuses it too, for the cart as for the order and the counter.
    const mine = await setCartLine(a.sf, undefined, line(a), "add");
    const refused = (constraint_name: string) => ({ cause: { constraint_name } });
    await expect(withStore(db, a.storeId, (tx) => tx.update(cart).set({ landingPageId: foreign }).where(eq(cart.id, mine)))).rejects.toMatchObject(refused("cart_landing_page_fk"));
    const placed = await buy(a, undefined);
    await expect(admin.update(order).set({ landingPageId: foreign }).where(eq(order.id, placed.id))).rejects.toMatchObject(refused("order_landing_page_fk"));
    await expect(withStore(db, a.storeId, (tx) => tx.insert(landingTrafficDaily).values({ storeId: a.storeId, landingPageId: foreign, day: "2026-12-15", visits: 1 }))).rejects.toMatchObject(refused("landing_traffic_daily_page_fk"));
    // And the app may change nothing else of a cart.
    await expect(withStore(db, a.storeId, (tx) => tx.update(cart).set({ source: "search" }).where(eq(cart.id, mine)))).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});

describe("T-204 S-09 visits per landing page", () => {
  it("counts one per call, only for a page this store shows, and leaves the store's own totals alone", async () => {
    const [a, b] = [await makeStore("lp-visit-a"), await makeStore("lp-visit-b")];
    const id = await published(a, "promo");
    await published(b, "punya-b");
    await createLandingPage(a.owner, { title: "Draf", slug: "draf" });
    await Promise.all(Array.from({ length: 6 }, () => visit(a, "promo")));
    for (const page of ["punya-b", "draf", "tidak-ada"]) expect(await visit(a, page), page).toBe(false);
    // The whole row: a page, a day and a number, nothing about the visitor.
    expect(await admin.select().from(landingTrafficDaily)).toEqual([{ storeId: a.storeId, landingPageId: id, day: "2026-12-15", visits: 6 }]);
    expect(await admin.select().from(storeTrafficDaily)).toEqual([]);
    for (const bad of [{ ...base }, { ...base, step: "visit", page: "promo" }, { ...base, page: "promo", again: true }, { ...base, page: id }]) await expect(recordTraffic(a.sf, bad)).rejects.toThrow();
  });
});

describe("T-204 S-09 results per landing page", () => {
  it("visits, orders, value and conversion of the days asked for, without cancelled and test orders, of this store only", async () => {
    const [s, other] = [await makeStore("lp-hasil", { stock: 99 }), await makeStore("lp-hasil-lain")];
    const [one, two] = [await published(s, "satu"), await published(s, "dua")];
    await published(other, "satu");
    for (let i = 0; i < 8; i++) await visit(s, "satu");
    await visit(s, "satu", "2026-12-05"); // before the range, so the whole range is known
    await visit(other, "satu");
    await buy(s, "satu");
    await buy(s, "satu", { day: "2026-12-10" });
    await buy(s, "satu", { day: "2026-12-09" });
    await buy(s, "satu", { status: "cancelled" });
    await buy(s, "satu", { test: true });
    await buy(s, "dua");
    await buy(s, "dua");
    await visit(s, "dua");
    await buy(s, undefined);
    await buy(other, "satu");
    const r = await sellerLandingResults(s.owner, week, NOW);
    expect({ ...r, pages: [...r.pages].sort((a, b) => a[0] - b[0]) }).toEqual({
      counted: true,
      since: null,
      pages: [
        [one, { orders: 2, valueIdr: 200_000, visits: 8, conversionBps: 2500 }],
        [two, { orders: 2, valueIdr: 200_000, visits: 1, conversionBps: null }], // an order came from a visit nobody could count: no invented rate
      ],
    });
    // What the store itself counts does not change by it.
    expect((await sellerTraffic(s.owner, week, NOW)).funnel).toBeNull();
  });

  it("days before the first figure are unknown, not zero", async () => {
    const s = await makeStore("lp-mulai");
    await published(s, "satu");
    expect(await sellerLandingResults(s.owner, week, NOW)).toEqual({ counted: false, since: null, pages: new Map() });
    await visit(s, "satu", "2026-12-14");
    expect(await sellerLandingResults(s.owner, week, NOW)).toMatchObject({ counted: true, since: "2026-12-14" });
    expect(await sellerLandingResults(s.owner, customRange("2026-12-01", "2026-12-13", NOW)!, NOW)).toMatchObject({ counted: false, since: null });
    await buy(s, "satu", { day: "2026-12-12" }); // an order can come from a visit nobody could count
    expect(await sellerLandingResults(s.owner, week, NOW)).toMatchObject({ counted: true, since: "2026-12-12" });
  });

  it("needs the right to read orders", async () => {
    const s = await makeStore("lp-izin");
    await expect(sellerLandingResults({ ...s.owner, role: "nobody" } as never, week, NOW)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a page taken from the store keeps its history, and a page with history cannot be deleted from under it", async () => {
    const s = await makeStore("lp-tarik");
    const id = await published(s, "satu");
    await visit(s, "satu");
    await buy(s, "satu");
    await unpublishLandingPage(s.owner, id);
    expect((await sellerLandingResults(s.owner, week, NOW)).pages.get(id)).toEqual({ orders: 1, valueIdr: 100_000, visits: 1, conversionBps: 10_000 });
    await expect(admin.delete(landingPage).where(and(eq(landingPage.storeId, s.storeId), eq(landingPage.id, id)))).rejects.toMatchObject({ cause: { code: "23503" } });
  });
});
