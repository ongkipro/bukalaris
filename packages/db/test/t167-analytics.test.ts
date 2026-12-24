import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, jakartaDate } from "../src/billing/period.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { FAKE_AREAS, fakeProviders } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { membership, order } from "../src/schema.ts";
import { sellerAnalytics, type AnalyticsRange } from "../src/seller/commerce/analytics.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { customRange, sellerDashboard, startOfJakartaDay, type Period } from "../src/seller/commerce/dashboard.ts";
import { applyProviderTransition, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { addProductMedia } from "../src/storefront/content.ts";
import { collectFunnelEvent, saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image } from "./images.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";

// T-167: seller analytics read service (daily WIB series, previous comparison, funnel, top products, couriers, areas, COD).

process.env.INTEGRATION_TOKEN_KEY ??= Buffer.alloc(32, 9).toString("base64");

type Store = Awaited<ReturnType<typeof makeStore>>;
type OwnStore = Store & { me: SellerScope };

let seq = 0;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const at = (orderId: number, when: Date) => platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
const markReal = (ids: number[]) =>
  withoutGuard(`"order"`, "order_test_marker_guard", async () => {
    for (const id of ids) await admin.execute(sql`update "order" set test_order = false where id = ${id}`);
  });

async function placeAt(s: Store, when: Date, over: Record<string, unknown> = {}, variantId = s.variantId, qty = 1) {
  const cartId = await setCartLine(s.sf, undefined, { variantId, quantity: qty }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerPhone: `0814${String(++seq).padStart(8, "0")}`, ...over }), fakeProviders);
  await at(orderId, when);
  return orderId;
}

async function ship(s: Store, orderId: number) {
  await transitionOrder(s.owner, orderId, "confirm");
  await transitionOrder(s.owner, orderId, "process");
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `T167-${orderId}` });
}

async function returnOrder(s: Store, orderId: number) {
  await ship(s, orderId);
  await withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, orderId, "returned", { source: "provider", note: "RTS T167" }));
}

async function ownStore(slug: string): Promise<OwnStore> {
  const s = await makeStore(slug, { stock: 100 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T167-${slug}-0123456789abcdef`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }, { courierCode: "SiCepat", enabled: true, codEnabled: false }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  return { ...s, me };
}

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

describe("T-167 sellerAnalytics", () => {
  it("daily series fills empty WIB days, splits cleanly at WIB midnight, matches previous period, reconciles with sellerDashboard, excludes test orders, and keeps redacted orders", async () => {
    const s = await ownStore("t167-daily");
    const now = new Date();
    const today = startOfJakartaDay(now);
    const yesterday = new Date(today.getTime() - DAY_MS);

    const submitAt = async (when: Date, over: Record<string, unknown> = {}) => {
      const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
      const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
      const { orderId } = await placeOrder(db, cartId, buyer({ shippingQuote: formatShippingQuote(quote.options), buyerPhone: `0814${String(++seq).padStart(8, "0")}`, ...over }), fakeProviders);
      await at(orderId, when);
      return orderId;
    };

    // Today 00:00:00 WIB: completed COD (real)
    const oToday = await submitAt(today);
    await ship(s, oToday);
    await deliver(s.storeId, oToday);
    // Today 00:05 WIB: completed then redacted (financial/analytics record stays!)
    const oRedacted = await submitAt(new Date(today.getTime() + 5 * 60_000));
    await ship(s, oRedacted);
    await deliver(s.storeId, oRedacted);
    await redactOrders(s.owner, { orderIds: [oRedacted] });
    // Yesterday 23:59:59.999 WIB: cancelled COD (outside "today", inside "7d" and inside previous of "today")
    const oYesterdayLate = await submitAt(new Date(today.getTime() - 1));
    await transitionOrder(s.owner, oYesterdayLate, "reject", { reason: "pembeli membatalkan lewat telepon" });
    // 4 days ago (inside 7d): open COD; leaves empty days between -4d and yesterday.
    const oFourDays = await submitAt(new Date(today.getTime() - 4 * DAY_MS + 60_000));
    // 8 days ago (in the previous 7d window): completed COD
    const oPrevWeek = await submitAt(new Date(today.getTime() - 8 * DAY_MS + 60_000));
    await ship(s, oPrevWeek);
    await deliver(s.storeId, oPrevWeek);
    // Today sandbox test order: MUST NOT enter any analytics number!
    await submitAt(new Date(today.getTime() + 10 * 60_000));

    await markReal([oToday, oRedacted, oYesterdayLate, oFourDays, oPrevWeek]);

    // Check "today" vs "yesterday" (previous) across WIB midnight, including exact daily WIB bucket counts.
    const todayRes = await sellerAnalytics(s.me, "today", now);
    const todayDash = await sellerDashboard(s.me, "today", now);
    expect(todayRes.daily).toEqual([
      {
        day: jakartaDate(today),
        orders: 2,
        cancelled: 0,
        orderValueIdr: todayDash.money.orderValue.amountIdr,
        goodsRevenueIdr: todayDash.kpi.goodsRevenue,
      },
    ]);
    expect(todayRes.totals.orders).toBe(2);
    expect(todayRes.totals.cancelled).toBe(0);
    expect(todayRes.totals.orderValueIdr).toBe(todayDash.money.orderValue.amountIdr);
    expect(todayRes.totals.goodsRevenueIdr).toBe(todayDash.kpi.goodsRevenue);
    expect(todayRes.previous.total).toBe(1);
    expect(todayRes.previous.cancelled).toBe(1);
    expect(todayRes.previous.orders).toBe(0);
    expect(todayRes.previous.averageOrderValueIdr).toBeNull();

    // Check "7d" daily has all 7 WIB days including empty ones, puts 00:00 WIB on today and 23:59:59.999 WIB on yesterday, and reconciles with dashboard.
    const weekRes = await sellerAnalytics(s.me, "7d", now);
    const weekDash = await sellerDashboard(s.me, "7d", now);
    expect(weekRes.daily).toHaveLength(7);
    const weekByDay = new Map(weekRes.daily.map((d) => [d.day, d]));
    expect(weekByDay.get(jakartaDate(today))).toMatchObject({ orders: 2, cancelled: 0 });
    expect(weekByDay.get(jakartaDate(yesterday))).toMatchObject({ orders: 0, cancelled: 1 });
    expect(weekRes.daily.filter((d) => d.orders === 0 && d.cancelled === 0).length).toBeGreaterThanOrEqual(4);
    expect(weekRes.daily.reduce((sum, d) => sum + d.orders, 0)).toBe(weekRes.totals.orders);
    expect(weekRes.daily.reduce((sum, d) => sum + d.cancelled, 0)).toBe(weekRes.totals.cancelled);
    expect(weekRes.daily.reduce((sum, d) => sum + d.orderValueIdr, 0)).toBe(weekRes.totals.orderValueIdr);
    expect(weekRes.daily.reduce((sum, d) => sum + d.goodsRevenueIdr, 0)).toBe(weekRes.totals.goodsRevenueIdr);
    expect(weekRes.totals.orders).toBe(weekDash.kpi.orders);
    expect(weekRes.totals.cancelled).toBe(weekDash.kpi.cancelled);
    expect(weekRes.totals.goodsRevenueIdr).toBe(weekDash.kpi.goodsRevenue);
    expect(weekRes.totals.shippingCollectedIdr).toBe(weekDash.kpi.shippingCollected);
    expect(weekRes.totals.averageOrderValueIdr).toBe(weekDash.kpi.averageOrderValue);
    expect(weekRes.totals.orderValueIdr).toBe(weekDash.money.orderValue.amountIdr);
    // Previous 7d matches calling sellerAnalytics directly on previousRange.
    expect(weekRes.previous).toEqual((await sellerAnalytics(s.me, weekRes.previousRange, now)).totals);
    expect(weekRes.previous.orders).toBe(1);

    // Custom single-day range for yesterday.
    const yDay = jakartaDate(yesterday);
    const custom = await sellerAnalytics(s.me, customRange(yDay, yDay, now)!, now);
    expect(custom.period).toBe("custom");
    expect(custom.daily).toHaveLength(1);
    expect(custom.daily[0]).toMatchObject({ day: yDay, orders: 0, cancelled: 1 });
  });

  it("aggregates products with covers, returned units, and signal views/addToCart (null when untracked, deduplicated when tracked)", async () => {
    const s = await makeStore("t167-prod", { price: 100_000, stock: 100 });
    const now = new Date();
    const t = new Date(startOfJakartaDay(now).getTime() + 60_000);

    // Upload a real PNG cover for product 1.
    const cover = await addProductMedia(s.owner, s.productId, await image(32, 32, "png"), "Kaos utama");
    const p2 = await createProduct(s.owner, { title: "Celana Tanpa Cover", status: "active", variant: { title: "L", price: 60_000, stock: 50, weightGrams: 500 } });
    const [v1] = await platform.query.variant.findMany({ where: (v, { eq }) => eq(v.id, s.variantId) });
    const [v2] = await platform.query.variant.findMany({ where: (v, { eq }) => eq(v.productId, p2) });

    // Product 1: 2 units completed + 1 unit returned = 3 units, 1 returned.
    const o1 = await placeAt(s, t, {}, s.variantId, 2);
    await ship(s, o1);
    await deliver(s.storeId, o1);
    const o2 = await placeAt(s, t, {}, s.variantId, 1);
    await returnOrder(s, o2);
    // Product 2: 1 unit placed.
    await placeAt(s, t, {}, v2!.id, 1);

    // Before enabling signals: views & addToCart are null (never invented zeros).
    const before = await sellerAnalytics(s.owner, "today", now);
    expect(before.funnel.enabled).toBe(false);
    expect(before.products).toEqual([
      {
        productId: s.productId,
        title: "Kaos t167-prod",
        cover: { id: cover.id, alt: "Kaos utama", width: 32, height: 32 },
        units: 3,
        valueIdr: 300_000,
        returnedUnits: 1,
        views: null,
        addToCart: null,
      },
      {
        productId: p2,
        title: "Celana Tanpa Cover",
        cover: null,
        units: 1,
        valueIdr: 60_000,
        returnedUnits: 0,
        views: null,
        addToCart: null,
      },
    ]);

    // Enable Meta + TikTok destinations: 2 signal rows per event, deduplicated by event_id.
    await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "EAAB-tok", enabled: true });
    await saveDestination(s.owner, "tiktok", { pixelId: "C0FAKEPIXEL0001", token: "tt-tok", enabled: true });
    const req = { cookies: {}, clientIp: "203.0.113.7", userAgent: "test", url: "https://t167-prod.localhost/" };
    const uuid = (n: number) => `22222222-3333-4444-8555-${String(n).padStart(12, "0")}`;
    await collectFunnelEvent(s.sf, { event: "ViewContent", eventId: uuid(1), items: [{ id: v1!.catalogId, quantity: 1 }] }, req);
    await collectFunnelEvent(s.sf, { event: "ViewContent", eventId: uuid(2), items: [{ id: v1!.catalogId, quantity: 1 }] }, req);
    await collectFunnelEvent(s.sf, { event: "AddToCart", eventId: uuid(3), items: [{ id: v1!.catalogId, quantity: 1 }] }, req);

    const after = await sellerAnalytics(s.owner, "today", now);
    expect(after.funnel.enabled).toBe(true);
    expect(after.funnel.steps).toEqual([
      { event: "ViewContent", count: 2 },
      { event: "AddToCart", count: 1 },
      { event: "InitiateCheckout", count: 0 },
      { event: "Purchase", count: 0 },
    ]);
    expect(after.products[0]).toMatchObject({ productId: s.productId, views: 2, addToCart: 1 });
    expect(after.products[1]).toMatchObject({ productId: p2, views: 0, addToCart: 0 });
  });

  it("computes courier delivery/return rates, area city+province rollups, and COD rates with exact denominators", async () => {
    const s = await makeStore("t167-ops", { price: 100_000, stock: 100 });
    const now = new Date();
    const t = new Date(startOfJakartaDay(now).getTime() + 60_000);
    const [braga, cihapit, menteng, gubeng] = FAKE_AREAS;

    // 1. JNE COD to Braga (Bandung, Jawa Barat) -> delivered
    const o1 = await placeAt(s, t, { courier: "JNE", destinationAreaId: braga!.id, destinationAreaLabel: braga!.label });
    await ship(s, o1);
    await deliver(s.storeId, o1);
    // 2. JNE COD to Cihapit (Bandung, Jawa Barat) -> returned (merges with Braga into Bandung, Jawa Barat!)
    const o2 = await placeAt(s, t, { courier: "JNE", destinationAreaId: cihapit!.id, destinationAreaLabel: cihapit!.label });
    await returnOrder(s, o2);
    // 3. JNE COD to Menteng (Jakarta Pusat, DKI Jakarta) -> shipped (in transit)
    const o3 = await placeAt(s, t, { courier: "JNE", destinationAreaId: menteng!.id, destinationAreaLabel: menteng!.label });
    await ship(s, o3);
    // 4. JNE COD to Menteng -> awaiting confirmation (not shipped)
    await placeAt(s, t, { courier: "JNE", destinationAreaId: menteng!.id, destinationAreaLabel: menteng!.label });
    // 5. JNE COD to Menteng -> rejected (cancelled)
    const o5 = await placeAt(s, t, { courier: "JNE", destinationAreaId: menteng!.id, destinationAreaLabel: menteng!.label });
    await transitionOrder(s.owner, o5, "reject", { reason: "nomor tidak aktif" });
    // 6. SiCepat prepaid to Gubeng (Surabaya, Jawa Timur) -> shipped (in transit only -> returnRate bps null!)
    const o6 = await placeAt(s, t, { courier: "SiCepat", paymentMethod: "manual_transfer", destinationAreaId: gubeng!.id, destinationAreaLabel: gubeng!.label });
    await transitionOrder(s.owner, o6, "pay");
    await transitionOrder(s.owner, o6, "process");
    await transitionOrder(s.owner, o6, "ship", { trackingNumber: `SICEPAT-${o6}` });

    const a = await sellerAnalytics(s.owner, "today", now);
    expect(a.couriers).toEqual([
      {
        courierCode: "JNE",
        courier: "JNE Express",
        shipped: 3,
        delivered: 1,
        returned: 1,
        inTransit: 1,
        returnRate: { numerator: 1, denominator: 2, bps: null },
      },
      {
        courierCode: "SiCepat",
        courier: "SiCepat Ekspres",
        shipped: 1,
        delivered: 0,
        returned: 0,
        inTransit: 1,
        returnRate: { numerator: 0, denominator: 0, bps: null },
      },
    ]);

    // Areas: cancelled order o5 is excluded; Braga + Cihapit roll up into Bandung, Jawa Barat (tie on value breaks by province asc).
    expect(a.areas.map((x) => ({ city: x.city, province: x.province, orders: x.orders, returned: x.returned }))).toEqual([
      { city: "Bandung", province: "Jawa Barat", orders: 2, returned: 1 },
      { city: "Jakarta Pusat", province: "DKI Jakarta", orders: 2, returned: 0 },
      { city: "Surabaya", province: "Jawa Timur", orders: 1, returned: 0 },
    ]);

    // COD: 5 total (1 awaiting, 3 confirmed, 1 rejected, 1 delivered, 1 returned).
    expect(a.cod).toEqual({
      total: 5,
      awaiting: 1,
      confirmed: 3,
      rejected: 1,
      delivered: 1,
      returned: 1,
      confirmationRate: { numerator: 3, denominator: 5, bps: 6000 },
      rejectionRate: { numerator: 1, denominator: 5, bps: 2000 },
      returnRate: { numerator: 1, denominator: 2, bps: 5000 },
    });
  });

  it("handles empty store, two-store isolation (RLS and explicit store filter), staff/owner capability, and bad ranges", async () => {
    const a = await makeStore("t167-iso-a");
    const b = await makeStore("t167-iso-b");
    const now = new Date();
    const t = new Date(startOfJakartaDay(now).getTime() + 60_000);

    // Empty store A: zero counts, null rates, null AOV.
    const empty = await sellerAnalytics(a.owner, "today", now);
    expect(empty.totals).toEqual({
      total: 0, orders: 0, cancelled: 0, returned: 0, orderValueIdr: 0, goodsRevenueIdr: 0, shippingCollectedIdr: 0, averageOrderValueIdr: null,
    });
    expect(empty.cod.confirmationRate.bps).toBeNull();
    expect(empty.cod.rejectionRate.bps).toBeNull();
    expect(empty.cod.returnRate.bps).toBeNull();
    expect(empty.products).toEqual([]);
    expect(empty.couriers).toEqual([]);
    expect(empty.areas).toEqual([]);

    // Populate store B.
    const ob = await placeAt(b, t);
    await ship(b, ob);
    await deliver(b.storeId, ob);

    // Store A sees nothing under RLS (`db`) OR under `platform` (explicit storeId filter).
    expect((await sellerAnalytics(a.owner, "30d", now)).totals.total).toBe(0);
    expect((await sellerAnalytics({ ...a.owner, exec: platform }, "30d", now)).totals.total).toBe(0);
    expect((await sellerAnalytics({ ...a.owner, exec: platform }, "30d", now)).products).toEqual([]);
    expect((await sellerAnalytics({ ...a.owner, exec: platform }, "30d", now)).couriers).toEqual([]);
    expect((await sellerAnalytics({ ...a.owner, exec: platform }, "30d", now)).areas).toEqual([]);

    // Staff has `orders.read` (including while billing is read-only).
    const staffId = await makeUser("t167-staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    const staffB = await seller(staffId, b.storeId);
    expect((await sellerAnalytics(staffB, "30d", now)).totals.orders).toBe(1);
    expect((await sellerAnalytics({ ...staffB, billing: { ...staffB.billing, writable: false } }, "30d", now)).totals.orders).toBe(1);

    // Unauthorized role denied before DB.
    expect(await code(sellerAnalytics({ ...b.owner, role: "viewer" as never }, "today", now))).toBe("forbidden");
    // Bad ranges refused.
    expect(await code(sellerAnalytics(b.owner, { from: now, to: now }, now))).toBe("range_invalid");
    await expect(sellerAnalytics(b.owner, "year" as Period as AnalyticsRange, now)).rejects.toThrow(/period/);
  });
});
