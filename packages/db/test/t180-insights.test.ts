import { sellerWaiting } from "../src/seller/commerce/waiting.ts";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addVariant, createProduct } from "../src/seller/commerce/catalog.ts";
import { sellerAnalytics } from "../src/seller/commerce/analytics.ts";
import { listCustomers } from "../src/seller/commerce/customers.ts";
import { customRange, MONEY_STATES, sellerDashboard } from "../src/seller/commerce/dashboard.ts";
import {
  changePercent, FLOW_MAX, phoneKey, PRODUCT_INSIGHTS_PAGE_SIZE, PULSE_MAX, recentOrders, sellerCollectionsSales, sellerCustomers, sellerFlow, sellerFulfilment, sellerHeatmap, sellerProducts, sellerProductSignals,
  sellerPromotionMarks, sellerPromotionResults, sellerPulse, sellerTraffic, sellerTrend, sellerWork,
} from "../src/seller/commerce/insights.ts";
import { inventoryPage, listOrders } from "../src/seller/commerce/orders.ts";
import { REDACTED } from "../src/seller/commerce/privacy.ts";
import type { OrderStatus } from "../src/schema.ts";
import { admin, DESTINATION, makeStore } from "./helpers.ts";

// T-180: seller home and analytics read service. The rows are written straight into the tables (triggers off), so every moment, status and source is exact.

type Store = Awaited<ReturnType<typeof makeStore>>;
/** Wednesday 2026-12-16, 12.00 WIB. */
const NOW = new Date("2026-12-16T05:00:00Z");
const wib = (day: string, time = "10:00:00") => new Date(`${day}T${time}+07:00`);
const minutesAfter = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const raw = (query: ReturnType<typeof sql>) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    return (await tx.execute(query)) as unknown as Record<string, unknown>[];
  });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

type Line = { variantId: number; quantity?: number; price?: number };
type Over = {
  status?: OrderStatus; method?: "cod" | "manual_transfer" | "bank_transfer"; source?: string | null; lines?: Line[]; phone?: string; name?: string; test?: boolean;
  confirmedAt?: Date; paidAt?: Date; goodsDiscount?: number; shippedAt?: Date; arrivedAt?: Date; digital?: boolean;
};
async function put(s: Store, at: Date, o: Over = {}): Promise<number> {
  const lines = o.lines ?? [{ variantId: s.variantId }];
  const subtotal = add(lines.map((l) => (l.quantity ?? 1) * (l.price ?? 100_000)));
  const [status, method, off] = [o.status ?? "placed", o.method ?? "cod", o.goodsDiscount ?? 0];
  const t = (d?: Date) => sql`${d?.toISOString() ?? null}::timestamptz`;
  const ship = <T,>(v: T) => (o.digital ? null : v);
  const [row] = await raw(sql`
    insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, paid_at, confirmed_at, tracking_number, buyer_name, buyer_phone, buyer_email, has_physical, has_digital,
      shipping_address, shipping_account_id, shipping_account_kind, test_order, source, courier_code, courier, origin_area_id, destination_area_id, destination_area_label, weight_kg, subtotal, goods_discount, total, created_at)
    values (${s.storeId}, ${randomUUID()}, ${randomUUID()}, 'x', ${status}, ${method}, ${t(o.paidAt)}, ${t(o.confirmedAt)}, ${ship(["shipped", "completed", "returned"].includes(status) ? "RESI1" : null)},
      ${o.name ?? "Budi Santoso"}, ${o.phone ?? "081234567890"}, 'a@b.test', ${!o.digital}, ${!!o.digital}, ${ship("Jl. Merdeka 1")}, ${ship(1)}::bigint, ${ship("platform_master")}, ${!!o.test}, ${o.source ?? null},
      ${ship("JNE")}, ${ship("JNE")}, ${ship("a".repeat(24))}, ${ship(DESTINATION.destinationAreaId)}, ${ship(DESTINATION.destinationAreaLabel)}, ${ship(1)}::int, ${subtotal}, ${off}, ${subtotal - off}, ${t(at)}) returning id`);
  const id = Number(row!.id);
  for (const l of lines)
    await raw(sql`insert into order_line (order_id, store_id, variant_id, variant_catalog_id, product_title, variant_title, unit_price, quantity, line_total)
      values (${id}, ${s.storeId}, ${l.variantId}, '10001', 'Judul saat dipesan', 'M', ${l.price ?? 100_000}, ${l.quantity ?? 1}, ${(l.price ?? 100_000) * (l.quantity ?? 1)})`);
  const moves: [Date | undefined, string, string][] = [[o.shippedAt, "processing", "shipped"], [o.arrivedAt, "shipped", "completed"]];
  for (const [when, from, to] of moves)
    if (when) await raw(sql`insert into order_status_history (store_id, order_id, from_status, to_status, actor_user_id, created_at) values (${s.storeId}, ${id}, ${from}, ${to}, 't', ${t(when)})`);
  return id;
}
const proof = (s: Store, orderId: number) => raw(sql`insert into payment_proof (store_id, order_id, files) values (${s.storeId}, ${orderId}, '[{}]'::jsonb)`);
const visits = (s: Store, day: string, source: string, device: string, n: [number, number, number, number]) =>
  raw(sql`insert into store_traffic_daily (store_id, day, source, device, visits, product_visits, cart_visits, checkout_visits) values (${s.storeId}, ${day}, ${source}, ${device}, ${n[0]}, ${n[1]}, ${n[2]}, ${n[3]})`);
const views = (s: Store, day: string, productId: number, n: [number, number]) =>
  raw(sql`insert into product_traffic_daily (store_id, product_id, day, views, cart_adds) values (${s.storeId}, ${productId}, ${day}, ${n[0]}, ${n[1]})`);
const newProduct = async (s: Store, title: string, stock: number, price = 100_000) => {
  const productId = await createProduct(s.owner, { title, status: "active", variant: { title: "M", price, stock, weightGrams: 500 } });
  const [v] = await raw(sql`select id from variant where product_id = ${productId}`);
  return { productId, variantId: Number(v!.id) };
};
const week = customRange("2026-12-10", "2026-12-16", NOW)!;

describe("T-180 insights: every breakdown adds up to the dashboard total", () => {
  it("sums over days, hours, weekday hours, sources, payment methods, products and collections equal goods revenue, orders and units", async () => {
    const s = await makeStore("t180-sum");
    const other = await makeStore("t180-other");
    const second = await newProduct(s, "Celana", 50);
    const statuses: OrderStatus[] = ["placed", "completed", "cancelled", "returned", "shipped", "awaiting_confirmation"];
    const sources = ["direct", "meta_ads", "whatsapp", null];
    const days = ["2026-12-03", "2026-12-08", "2026-12-10", "2026-12-12", "2026-12-15", "2026-12-16"];
    for (let i = 0; i < 48; i++) {
      const day = days[i % days.length]!;
      const lines = i % 3 ? [{ variantId: s.variantId, quantity: 1 + (i % 2) }] : [{ variantId: s.variantId }, { variantId: second.variantId, quantity: 2, price: 35_000 + i }];
      await put(s, wib(day, `${String((i * 7) % 24).padStart(2, "0")}:30:00`), { status: statuses[(i * 5 + (i >> 2)) % 6]!, method: "cod", source: sources[i % 4]!, lines, goodsDiscount: i % 5 ? 0 : 10_000 });
    }
    // One order of each other method; prepaid with an attempt is a channel, without one it is "other".
    const paid = { status: "placed", method: "manual_transfer", paidAt: wib("2026-12-15") } as const;
    const [qris, va] = [await put(s, wib("2026-12-15"), paid), await put(s, wib("2026-12-15"), paid)];
    await put(s, wib("2026-12-15"), paid);
    await put(s, wib("2026-12-15"), { ...paid, method: "bank_transfer" });
    for (const [id, channel] of [[qris, "QRIS"], [va, "VABCA"]] as const)
      await raw(sql`insert into payment_attempt (order_id, owner_id, store_id, request_key, reff_id, channel_code, customer, amount_idr, admin_fee_idr, total_idr, expires_at, next_advice_at)
        values (${id}, ${String(id)}, ${s.storeId}, ${randomUUID()}, ${randomUUID()}, ${channel}, '{}', 100000, 0, 100000, now(), now())`);
    // Never counted: a test order and another store's orders.
    await put(s, wib("2026-12-15"), { test: true, source: "direct" });
    await put(other, wib("2026-12-15"), { source: "direct" });
    await visits(other, "2026-12-15", "direct", "phone", [99, 9, 9, 9]);
    const [collectionRow] = await raw(sql`insert into collection (store_id, title, slug) values (${s.storeId}, 'Atasan', 'atasan') returning id`);
    await raw(sql`insert into collection_product (collection_id, store_id, product_id, position) values (${Number(collectionRow!.id)}, ${s.storeId}, ${s.productId}, 1)`);

    for (const range of ["today", "7d", "30d", customRange("2026-12-15", "2026-12-15", NOW)!] as const) {
      const { kpi, money } = await sellerDashboard(s.owner, range, NOW);
      const [trend, heat, traffic, products, ship, collections, promo] = await Promise.all([
        sellerTrend(s.owner, range, NOW), sellerHeatmap(s.owner, range, NOW), sellerTraffic(s.owner, range, NOW), sellerProducts(s.owner, range, NOW), sellerFulfilment(s.owner, range, NOW),
        sellerCollectionsSales(s.owner, range, NOW), sellerPromotionResults(s.owner, range, NOW),
      ]);
      expect(kpi.orders).toBeGreaterThan(0);
      // "Nilai pesanan" and "Penjualan terakhir" of the home page open the counted orders of those days.
      const days = typeof range === "string" ? { today: "2026-12-16..2026-12-16", "7d": "2026-12-10..2026-12-16", "30d": "2026-11-17..2026-12-16" }[range] : "2026-12-15..2026-12-15";
      const listed = (await listOrders(s.owner, { period: days, counted: true, limit: 100 })).orders;
      expect([listed.length, add(listed.map((o) => o.billIdr))]).toEqual([kpi.orders, add(MONEY_STATES.filter((k) => k !== "cancelled").map((k) => money.states[k].amountIdr))]);
      expect(trend.totals).toMatchObject({ value: kpi.goodsRevenue, orders: kpi.orders, cancelled: kpi.cancelled, average: kpi.averageOrderValue });
      expect(add(trend.points.map((p) => p.value))).toBe(kpi.goodsRevenue);
      expect(add(trend.points.map((p) => p.orders))).toBe(kpi.orders);
      expect(add(trend.points.map((p) => p.cancelled))).toBe(kpi.cancelled);
      expect(add(heat.cells.map((c) => c.value))).toBe(kpi.goodsRevenue);
      expect(add(heat.cells.map((c) => c.orders))).toBe(kpi.orders);
      expect(add(traffic.sources.map((x) => x.valueIdr))).toBe(kpi.goodsRevenue);
      expect(add(traffic.sources.map((x) => x.orders))).toBe(kpi.orders);
      expect(add(ship.payments.map((x) => x.valueIdr))).toBe(kpi.goodsRevenue);
      expect(add(ship.payments.map((x) => x.orders))).toBe(kpi.orders);
      expect(add(ship.statuses.map((x) => x.count))).toBe(kpi.total);
      expect(add(products.rows.map((p) => p.valueIdr))).toBe(kpi.goodsRevenue);
      expect(add(products.rows.map((p) => p.units))).toBe(trend.totals.units);
      expect(add(collections.map((c) => c.valueIdr))).toBe(kpi.goodsRevenue); // no product is in two collections here
      expect(promo.share.total).toBe(kpi.orders);
      // The previous figures are what the same call says about the previous period.
      const before = await sellerTrend(s.owner, trend.previousRange, NOW);
      expect(trend.previous).toEqual(before.totals);
      expect(trend.points.map((p) => p.prevValue)).toEqual(before.points.map((p) => p.value));
    }
    const ship = await sellerFulfilment(s.owner, customRange("2026-12-15", "2026-12-15", NOW)!, NOW);
    expect(Object.fromEntries(ship.payments.map((p) => [p.method, p.orders]))).toMatchObject({ qris: 1, va: 1, other: 1, bank: 1 });
    expect((await sellerCollectionsSales(s.owner, "7d", NOW)).map((c) => c.name).sort()).toEqual(["Atasan", "Tanpa koleksi"]);
  });
});

describe("T-180 sellerTrend and sellerTraffic", () => {
  it("one day is 24 hours, longer is one point per WIB day, both lined up with the period before", async () => {
    const s = await makeStore("t180-trend");
    await put(s, wib("2026-12-16", "00:00:00"));
    await put(s, wib("2026-12-15", "23:59:59"));
    await put(s, wib("2026-12-15", "00:10:00"), { status: "cancelled" });
    await put(s, wib("2026-12-09", "09:00:00"), { lines: [{ variantId: s.variantId, quantity: 3 }] });

    const today = await sellerTrend(s.owner, "today", NOW);
    expect(today.granularity).toBe("hour");
    expect(today.points.map((p) => p.key)).toEqual(Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")));
    expect(today.points[0]).toMatchObject({ orders: 1, value: 100_000, prevOrders: 0, visits: null, prevVisits: null });
    expect(today.points[23]).toMatchObject({ orders: 0, prevOrders: 1, prevValue: 100_000 });
    expect(today.previous).toMatchObject({ orders: 1, cancelled: 1 });

    const seven = await sellerTrend(s.owner, week, NOW);
    expect(seven.points.map((p) => p.key)).toEqual(["10", "11", "12", "13", "14", "15", "16"].map((d) => `2026-12-${d}`));
    expect(seven.points[5]).toMatchObject({ orders: 1, cancelled: 1 });
    expect(seven.points[6]).toMatchObject({ orders: 1, prevOrders: 1, prevValue: 300_000 });
    expect(seven.previous).toMatchObject({ units: 3, average: 300_000 });
    // No traffic row at all: unknown, not zero.
    expect(seven.totals).toMatchObject({ visits: null, conversionBps: null });
    expect(seven.points.every((p) => p.visits === null && p.prevVisits === null)).toBe(true);
    expect(await sellerTraffic(s.owner, week, NOW)).toMatchObject({ funnel: null, devices: [], since: null, sources: [{ source: "unknown", visits: null, orders: 2 }] });
    expect(await code(sellerTrend(s.owner, { from: wib("2026-12-10", "03:00:00"), to: wib("2026-12-12") }, NOW))).toBe("range_invalid");
  });

  it("visits, conversion, funnel, sources and devices; days before the first counted day stay unknown and out of the rate", async () => {
    const s = await makeStore("t180-visits");
    await visits(s, "2026-12-14", "direct", "phone", [6, 5, 3, 2]);
    await visits(s, "2026-12-14", "meta_ads", "desktop", [10, 8, 4, 3]);
    await visits(s, "2026-12-16", "meta_ads", "phone", [4, 2, 1, 1]);
    await put(s, wib("2026-12-11"), { source: "direct" }); // before the counter started
    await put(s, wib("2026-12-14"), { source: "meta_ads" });
    await put(s, wib("2026-12-16"), { source: "meta_ads" });
    await put(s, wib("2026-12-16"), { source: "meta_ads", status: "cancelled" });

    const trend = await sellerTrend(s.owner, week, NOW);
    expect(trend.since).toBe("2026-12-14");
    expect(trend.points.map((p) => p.visits)).toEqual([null, null, null, null, 16, 0, 4]);
    expect(trend.totals).toMatchObject({ orders: 3, visits: 20, conversionBps: 1000 }); // 2 of 20, not 3
    expect(trend.previous.visits).toBeNull();

    const t = await sellerTraffic(s.owner, week, NOW);
    expect(t.funnel).toEqual([{ step: "visit", count: 20 }, { step: "product", count: 15 }, { step: "cart", count: 8 }, { step: "checkout", count: 6 }, { step: "order", count: 2 }]);
    expect(t.sources).toEqual([
      { source: "meta_ads", visits: 14, orders: 2, valueIdr: 200_000, conversionBps: 1429 },
      { source: "direct", visits: 6, orders: 1, valueIdr: 100_000, conversionBps: 0 },
    ]);
    expect(t.devices).toEqual([{ device: "phone", visits: 10 }, { device: "tablet", visits: 0 }, { device: "desktop", visits: 10 }]);
    // A period the counter ran through completely can be compared with; a day with more orders than visits has no rate.
    const single = await sellerTrend(s.owner, "today", NOW);
    expect(single).toMatchObject({ since: null, totals: { visits: 4, conversionBps: 2500 }, previous: { visits: 0, conversionBps: null } });
    await visits(s, "2026-12-15", "direct", "phone", [1, 1, 1, 1]);
    await put(s, wib("2026-12-15"));
    await put(s, wib("2026-12-15"));
    expect((await sellerTrend(s.owner, customRange("2026-12-15", "2026-12-15", NOW)!, NOW)).totals).toMatchObject({ visits: 1, orders: 2, conversionBps: null });
    expect([changePercent(3, 0), changePercent(3, null), changePercent(null, 3), changePercent(3, 2), changePercent(1, 2)]).toEqual([null, null, null, 50, -50]);
  });

  it("the busiest hour is the one with the most orders, in WIB", async () => {
    const s = await makeStore("t180-heat");
    expect((await sellerHeatmap(s.owner, week, NOW)).busiest).toBeNull();
    await put(s, new Date("2026-12-13T17:30:00Z")); // Monday 00.30 WIB, still Sunday in UTC
    await put(s, new Date("2026-12-13T17:40:00Z"));
    await put(s, wib("2026-12-12", "20:00:00"), { lines: [{ variantId: s.variantId, quantity: 9 }] });
    const heat = await sellerHeatmap(s.owner, week, NOW);
    expect(heat.cells).toHaveLength(168);
    expect(heat.busiest).toEqual({ weekday: 1, hour: 0 });
    expect(heat.cells.find((c) => c.weekday === 6 && c.hour === 20)).toMatchObject({ orders: 1, value: 900_000 });
  });
});

describe("T-180 products", () => {
  it("figures, sorts, pages and work lists", async () => {
    const s = await makeStore("t180-prod", { stock: 7 });
    const seen = await newProduct(s, "Dilihat saja", 5);
    const out = await newProduct(s, "Habis", 0);
    const endless = await newProduct(s, "Tak terbatas", 0);
    await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 3, weightGrams: 500 });
    await raw(sql`update variant set track_stock = false where id = ${endless.variantId}`);
    await raw(sql`update product set created_at = '2026-01-01' where store_id = ${s.storeId} and id <> ${endless.productId}`);
    await raw(sql`update product set created_at = ${wib("2026-12-15").toISOString()} where id = ${endless.productId}`);
    const line = (variantId: number, quantity = 1) => ({ lines: [{ variantId, quantity }] });
    await put(s, wib("2026-12-16"), line(s.variantId, 10));
    await put(s, wib("2026-12-15"), { ...line(s.variantId, 5), status: "returned" });
    await put(s, wib("2026-12-05"), line(s.variantId, 15));
    await put(s, wib("2026-12-15"), { ...line(seen.variantId, 4), status: "cancelled" });
    await views(s, "2026-12-10", s.productId, [40, 6]);
    await views(s, "2026-12-15", seen.productId, [50, 1]);

    const p = await sellerProducts(s.owner, week, NOW);
    expect(p.total).toBe(4);
    // 30 units in 30 days, 10 left.
    expect(p.rows[0]).toEqual({ productId: s.productId, title: "Kaos t180-prod", cover: null, units: 15, valueIdr: 1_500_000, prevValueIdr: 1_500_000, views: 40, cartAdds: 6, orders: 2, conversionBps: 500, returnedUnits: 5, stock: 10, daysLeft: 10 });
    expect(p.rows.find((r) => r.productId === seen.productId)).toMatchObject({ units: 0, views: 50, conversionBps: 0, daysLeft: null, stock: 5 });
    expect(p.rows.find((r) => r.productId === endless.productId)).toMatchObject({ stock: null, daysLeft: null, views: 0, conversionBps: null });
    expect((await sellerProducts(s.owner, week, NOW, { sort: "views" })).rows[0]!.productId).toBe(seen.productId);
    expect((await sellerProducts(s.owner, week, NOW, { sort: "conversion" })).rows.map((r) => r.conversionBps)).toEqual([500, 0, null, null]);
    expect((await sellerProducts(s.owner, customRange("2026-11-01", "2026-11-07", NOW)!, NOW)).rows[0]).toMatchObject({ views: null, cartAdds: null, conversionBps: null });

    expect(await sellerProductSignals(s.owner, NOW)).toMatchObject({
      // Variants, as on the stock page: 7 left at one a day, then the few that do not sell. Sold out and unlimited are never "menipis".
      lowStock: [{ variantId: s.variantId, stock: 7, daysLeft: 7 }, { productId: s.productId, variantTitle: "L", stock: 3, daysLeft: null }, { productId: seen.productId, stock: 5, daysLeft: null }], lowStockCount: 3,
      viewedNotSold: [{ productId: seen.productId, views: 50 }], viewedNotSoldCount: 1, noSales30d: 2,
    });

    expect((await inventoryPage(s.owner, { level: "low" }, NOW)).total).toBe(3);
    expect((await inventoryPage(s.owner, { level: "out" }, NOW)).rows.map((r) => r.productId)).toEqual([out.productId]);

    await raw(sql`insert into product (store_id, title, status, catalog_id) select ${s.storeId}, 'Produk ' || g, 'active', 900000 + g from generate_series(1, 25) g`);
    const last = await sellerProducts(s.owner, week, NOW, { page: 99 });
    expect(last).toMatchObject({ total: 29, page: 2, pages: 2 });
    expect(last.rows).toHaveLength(29 - PRODUCT_INSIGHTS_PAGE_SIZE);
  });
});

describe("figures open their rows (A-02, A-04, A-06, A-07, A-09, A-10)", () => {
  const period = "2026-12-10..2026-12-16";
  const inWeek = async (s: Store, filter: Parameters<typeof listOrders>[1]) => (await listOrders(s.owner, { ...filter, period, limit: 50 })).orders.length;

  it("sources, statuses, couriers and COD count exactly what the order list shows with the filter of their link", async () => {
    const s = await makeStore("links");
    const at = wib("2026-12-12");
    for (const test of [false, true]) {
      await put(s, at, { source: "whatsapp", test });
      await put(s, at, { source: null, status: "completed", test });
      await put(s, at, { source: "whatsapp", status: "cancelled", test });
      await put(s, at, { source: "chat", status: "returned", test });
      await put(s, at, { source: "chat", status: "shipped", method: "bank_transfer", test });
    }
    const traffic = await sellerTraffic(s.owner, week, NOW);
    expect(traffic.sources.map((x) => x.source).sort()).toEqual(["chat", "unknown", "whatsapp"]);
    for (const x of traffic.sources) expect(await inWeek(s, { source: x.source, counted: true }), x.source).toBe(x.orders);
    for (const x of (await sellerFulfilment(s.owner, week, NOW)).statuses) expect(await inWeek(s, { status: x.status, real: true }), x.status).toBe(x.count);
    const a = await sellerAnalytics(s.owner, week, NOW);
    const [jne] = a.couriers;
    expect([await inWeek(s, { courier: "JNE", status: "shipped", counted: true }), await inWeek(s, { courier: "JNE", status: "completed", counted: true }), await inWeek(s, { courier: "JNE", status: "returned", counted: true })]).toEqual([jne!.inTransit, jne!.delivered, jne!.returned]);
    expect([a.cod.rejected, a.cod.returned]).toEqual([1, 1]);
    expect([await inWeek(s, { payment: "cod", status: "cancelled", real: true }), await inWeek(s, { payment: "cod", status: "returned", counted: true })]).toEqual([1, 1]);
  });

  it("couriers come by returned parcels, then by parcels sent", async () => {
    const s = await makeStore("courier-rate");
    const send = async (courier: string, status: OrderStatus) => { const id = await put(s, wib("2026-12-12"), { status }); await raw(sql`update "order" set courier_code = ${courier}, courier = ${courier} where id = ${id}`); };
    for (const st of ["completed", "completed", "completed", "returned"] as const) await send("JNE", st);
    for (const st of ["completed", "returned"] as const) await send("SiCepat", st);
    for (let i = 0; i < 6; i++) await send("SAP", "shipped");
    expect((await sellerAnalytics(s.owner, week, NOW)).couriers.map((c) => [c.courierCode, c.returned])).toEqual([["JNE", 1], ["SiCepat", 1], ["SAP", 0]]);
  });

  it("no conversion below 20 views; the filters of the table count their own rows", async () => {
    const s = await makeStore("twenty");
    const few = await newProduct(s, "Sembilan belas", 50), enough = await newProduct(s, "Dua puluh", 50), short = await newProduct(s, "Hampir habis", 3);
    await views(s, "2026-12-12", few.productId, [19, 0]);
    await views(s, "2026-12-12", enough.productId, [20, 0]);
    await put(s, wib("2026-12-12"), { lines: [{ variantId: few.variantId }] });
    const all = await sellerProducts(s.owner, week, NOW, { sort: "conversion" });
    const of = (id: number) => all.rows.find((r) => r.productId === id)!;
    expect([of(few.productId).conversionBps, of(enough.productId).conversionBps]).toEqual([null, 0]);
    expect(all.rows[0]!.productId).toBe(enough.productId); // an unknown rate never leads
    const unsold = await sellerProducts(s.owner, week, NOW, { only: "unsold" }), low = await sellerProducts(s.owner, week, NOW, { only: "low" });
    expect([unsold.rows.map((r) => r.productId), unsold.total, all.counts.unsold]).toEqual([[enough.productId], 1, 1]);
    expect([low.rows.map((r) => r.productId), low.total, all.counts.low]).toEqual([[short.productId], 1, 1]);
    expect(all.counts.all).toBe(all.total);
    const none = await sellerProducts((await makeStore("twenty-other")).owner, week, NOW, { only: "unsold" });
    expect([none.rows, none.total]).toEqual([[], 0]);
  });

  it("promotion marks: starts and ends inside the days up to now, of this store, not of one that was switched off", async () => {
    const s = await makeStore("marks"), other = await makeStore("marks-other");
    const sale = (o: Store, title: string, from: Date, to: Date, status = "active") => raw(sql`insert into flash_sale (store_id, title, starts_at, ends_at, status) values (${o.storeId}, ${title}, ${from.toISOString()}::timestamptz, ${to.toISOString()}::timestamptz, ${status})`);
    await sale(s, "Gajian", wib("2026-12-11"), wib("2026-12-13"));
    await sale(s, "Lama", wib("2026-12-01"), wib("2026-12-10", "09:00:00"));
    await sale(s, "Nanti", wib("2026-12-16", "11:00:00"), wib("2026-12-16", "20:00:00"));
    await sale(s, "Mati", wib("2026-12-12"), wib("2026-12-13"), "disabled");
    await sale(other, "Toko lain", wib("2026-12-12"), wib("2026-12-13"));
    expect((await sellerPromotionMarks(s.owner, week, NOW)).map((m) => [m.name, m.edge])).toEqual([["Lama", "end"], ["Gajian", "start"], ["Gajian", "end"], ["Nanti", "start"]]);
    expect(await sellerPromotionMarks(s.owner, customRange("2026-11-01", "2026-11-07", NOW)!, NOW)).toEqual([]);
  });
});

describe("T-180 customers", () => {
  it("one phone number is one customer; new, returning, repeat and best buyers", async () => {
    const s = await makeStore("t180-cust");
    const first = await put(s, wib("2026-11-01"), { phone: "0811-1111-1111", name: "Ani Lama" });
    await put(s, wib("2026-12-11"), { phone: "+62 811 1111 1111", name: "Ani Baru" });
    const second = await put(s, wib("2026-12-12"), { phone: "081222222222", name: "Beni", lines: [{ variantId: s.variantId, quantity: 5 }] });
    await put(s, wib("2026-12-13"), { phone: "081222222222", name: "Beni" });
    await put(s, wib("2026-12-13"), { phone: "081333333333", name: "Cici", status: "cancelled" }); // bought nothing
    await put(s, wib("2026-12-13"), { phone: "081444444444", name: "Uji", test: true });
    await put(s, wib("2026-12-13"), { phone: REDACTED, name: REDACTED });
    const c = await sellerCustomers(s.owner, week, NOW);
    expect(c).toEqual({
      buyers: 2, newBuyers: 1, returningBuyers: 1, repeatRateBps: 10_000, ordersPerBuyer: 1.5,
      top: [{ customerId: second, name: "Beni", orders: 2, valueIdr: 600_000 }, { customerId: first, name: "Ani Baru", orders: 1, valueIdr: 100_000 }],
    });
    // An earlier order that was cancelled does not make someone a returning buyer.
    const other = await makeStore("t180-cust-c");
    await put(other, wib("2026-11-01"), { phone: "081555555555", name: "Dodi", status: "cancelled" });
    await put(other, wib("2026-12-12"), { phone: "081555555555", name: "Dodi" });
    expect(await sellerCustomers(other.owner, week, NOW)).toMatchObject({ buyers: 1, newBuyers: 1, returningBuyers: 0, repeatRateBps: 0 });
    // The ids and names are those of the customers page.
    const page = new Map((await listCustomers(s.owner, {}, NOW)).customers.map((x) => [x.id, x.name]));
    expect(c.top.map((t) => page.get(t.customerId))).toEqual(c.top.map((t) => t.name));
    for (const phone of ["081234567890", "0812345678", "08123456789012", "081234567890123", "6281234567890", "62812345678", "+6281234567890", "620812345678", "0812-3456", "00628123456789", "0212345678", "12", "x"]) {
      const [k] = (await admin.execute(sql`select ${phoneKey(sql`${phone}::text`)} as fast, public.buyer_phone_key(${phone}::text) as real`)) as unknown as { fast: string | null; real: string | null }[];
      expect(k!.fast, phone).toBe(k!.real);
    }
    expect(await sellerCustomers(s.owner, "today", NOW)).toEqual({ buyers: 0, newBuyers: 0, returningBuyers: 0, repeatRateBps: null, ordersPerBuyer: null, top: [] });
  });
});

describe("T-180 fulfilment and promotions", () => {
  it("medians start at confirmation (COD) or payment, the last hand-over counts, late looks at now", async () => {
    const s = await makeStore("t180-ship");
    const at = wib("2026-12-11");
    const cod = (toShip: number, arrive?: number) => {
      const confirmedAt = minutesAfter(at, 30);
      const shippedAt = minutesAfter(confirmedAt, toShip);
      const arrivedAt = arrive === undefined ? undefined : minutesAfter(shippedAt, arrive);
      return { confirmedAt, shippedAt, ...(arrivedAt ? { arrivedAt, paidAt: arrivedAt } : {}), status: arrivedAt ? "completed" : "shipped" } as Over;
    };
    await put(s, at, cod(60, 1000));
    await put(s, at, cod(120, 3000));
    const again = await put(s, at, cod(70));
    await raw(sql`insert into order_status_history (store_id, order_id, from_status, to_status, actor_user_id, created_at) values (${s.storeId}, ${again}, 'processing', 'shipped', 't', ${minutesAfter(at, 30 + 100).toISOString()}), (${s.storeId}, ${again}, 'shipped', 'shipped', 't', ${minutesAfter(at, 9000).toISOString()})`);
    await put(s, at, { status: "processing", confirmedAt: at }); // late
    await put(s, wib("2026-10-01"), { status: "placed", method: "manual_transfer", paidAt: wib("2026-10-01") }); // late, outside the range
    await put(s, wib("2026-12-15"), { status: "placed", confirmedAt: wib("2026-12-15") }); // not yet
    await put(s, at, { status: "completed", method: "manual_transfer", digital: true, paidAt: at });
    expect(await sellerFulfilment(s.owner, week, NOW)).toMatchObject({
      toShipMedianMin: 100, toArriveMedianMin: 2000, shipped: 3, late: 2, cancelReasons: null,
      statuses: [{ status: "placed", count: 1 }, { status: "processing", count: 1 }, { status: "shipped", count: 1 }, { status: "completed", count: 3 }],
    });
    const empty = await makeStore("t180-ship0");
    expect(await sellerFulfilment(empty.owner, week, NOW)).toEqual({ toShipMedianMin: null, toArriveMedianMin: null, shipped: 0, late: 0, statuses: [], cancelReasons: null, payments: [] });
  });

  it("vouchers, flash sales and affiliates count counted orders only", async () => {
    const s = await makeStore("t180-promo");
    const [good, bad, plain] = [await put(s, wib("2026-12-12"), { goodsDiscount: 10_000, lines: [{ variantId: s.variantId, quantity: 3 }] }), await put(s, wib("2026-12-12"), { goodsDiscount: 10_000, status: "cancelled" }), await put(s, wib("2026-12-12"))];
    const [v] = await raw(sql`insert into discount (store_id, code, code_sha256, kind, scope, value, starts_at, ends_at) values (${s.storeId}, ${"A".repeat(24)}, ${"a".repeat(64)}, 'percent', 'all', 1050, '2026-01-01', '2027-01-01') returning id`);
    const [f] = await raw(sql`insert into flash_sale (store_id, title, starts_at, ends_at) values (${s.storeId}, 'Gajian', '2026-01-01', '2027-01-01') returning id`);
    const [i] = await raw(sql`insert into flash_sale_item (store_id, flash_sale_id, product_id, variant_id, sale_price_idr) values (${s.storeId}, ${Number(f!.id)}, ${s.productId}, ${s.variantId}, 95000) returning id`);
    for (const id of [good, bad]) {
      await raw(sql`insert into discount_redemption (store_id, order_id, discount_id, goods_discount_idr, shipping_discount_idr) values (${s.storeId}, ${id}, ${Number(v!.id)}, 4000, 1000)`);
      await raw(sql`insert into flash_sale_redemption (store_id, order_id, item_id, quantity, goods_discount_idr) values (${s.storeId}, ${id}, ${Number(i!.id)}, 2, 10000)`);
    }
    for (const id of [bad, plain]) await raw(sql`insert into affiliate_commission (store_id, order_id, affiliate_id, commission_base_idr, commission_idr, hold_days) values (${s.storeId}, ${id}, 1, 100000, 7000, 7)`);
    expect(await sellerPromotionResults(s.owner, week, NOW)).toEqual({
      vouchers: [{ id: Number(v!.id), code: "A".repeat(24), name: "Potongan 10,5%", orders: 1, valueIdr: 300_000, discountIdr: 5000 }],
      flashSales: [{ id: Number(f!.id), name: "Gajian", units: 2, valueIdr: 200_000, discountIdr: 10_000 }],
      affiliates: { orders: 1, valueIdr: 100_000, commissionIdr: 7000 },
      share: { withPromo: 1, total: 2 },
    });
  });
});

describe("T-180 work, recent orders and pulse", () => {
  it("each work count is the length of the list it opens", async () => {
    const s = await makeStore("t180-work");
    const other = await makeStore("t180-work2");
    await newProduct(s, "Habis", 0);
    const draft = await newProduct(s, "Habis, draf", 0);
    await raw(sql`update product set status = 'draft' where id = ${draft.productId}`);
    const statuses: OrderStatus[] = ["awaiting_confirmation", "awaiting_confirmation", "on_hold", "placed", "placed", "placed", "processing", "completed"];
    for (const [i, status] of statuses.entries()) await put(s, wib("2026-12-14", `0${i}:00:00`), { status, test: i === 1 });
    await proof(s, await put(s, wib("2026-12-01"), { status: "awaiting_payment", method: "bank_transfer" }));
    await put(s, wib("2026-12-01"), { status: "awaiting_payment", method: "bank_transfer" }); // the buyer has not paid yet
    await put(s, wib("2026-12-01"), { status: "awaiting_payment", method: "manual_transfer" });
    await put(other, wib("2026-01-01"), { status: "placed" });
    const done = await put(s, wib("2026-12-02"), { status: "completed" });
    await raw(sql`insert into product_review (store_id, order_id, variant_id, product_id, rating) values (${s.storeId}, ${done}, ${s.variantId}, ${s.productId}, 5)`);
    for (const wa of [null, NOW.toISOString()])
      await raw(sql`insert into checkout_session (store_id, cart_id, status, abandoned_at, wa_opened_at) values (${s.storeId}, ${randomUUID()}, 'abandoned', now(), ${wa}::timestamptz)`);
    const [parcel] = (await listOrders(s.owner, { status: "processing" })).orders;
    await raw(sql`insert into shipment (store_id, order_id, requested_by, status, courier_code, origin_area_id, destination_area_id, weight_kg) values (${s.storeId}, ${parcel!.id}, 't', 'failed', 'JNE', 'a', 'b', 1)`);

    const w = await sellerWork(s.owner, NOW);
    expect(w).toEqual({ confirmCod: 2, onHold: 1, toProcess: 3, toShip: 1, transferToCheck: 1, transferWaiting: 1, returnsOpen: 0, refundsOpen: 0, shipProblems: 1, parcelsReturning: 0, returningOldestMin: null, parcelsStuck: 0, stuckOldestMin: null, lowStock: 1, reviewsWaiting: 1, abandonedCarts: 1, oldestWaitingMin: 60 * 60, oldestWaitingStatus: "awaiting_confirmation" });
    const [first] = (await listOrders(s.owner, { status: w.oldestWaitingStatus!, sort: "oldest", limit: 1 })).orders;
    expect(first!.createdAt).toEqual(wib("2026-12-14", "00:00:00")); // the list behind the line opens with the order it names
    expect((await sellerWaiting(s.owner)).orders).toBe(w.confirmCod + w.onHold + w.toProcess + w.toShip + w.transferToCheck); // the badge is the sum of the order tiles
    const length = async (status: string, payment?: string) => (await listOrders(s.owner, { status, ...(payment ? { payment } : {}), limit: 100 })).orders.length;
    expect([w.confirmCod, w.onHold, w.toProcess, w.toShip, w.transferToCheck + w.transferWaiting]).toEqual([await length("awaiting_confirmation"), await length("on_hold"), await length("placed"), await length("processing"), await length("awaiting_payment", "bank_transfer")]);
    expect(w.lowStock).toBe((await inventoryPage(s.owner, { status: "active", level: "out" })).rows.length);
    const empty = await makeStore("t180-work0");
    expect(await sellerWork(empty.owner, NOW)).toMatchObject({ confirmCod: 0, transferToCheck: 0, lowStock: 0, oldestWaitingMin: null });
  });

  it("the flow shows the first orders of each stage, each one in the list its stage opens", async () => {
    const s = await makeStore("t180-flow");
    const other = await makeStore("t180-flow2");
    const more = [await newProduct(s, "Celana", 5), await newProduct(s, "Topi", 5), await newProduct(s, "Tas", 5)];
    await put(other, wib("2026-01-01"), { status: "awaiting_confirmation" });
    await put(s, wib("2026-12-13"), { status: "awaiting_payment", method: "manual_transfer" }); // nothing to check yet
    const transfer = await put(s, wib("2026-12-14"), { status: "awaiting_payment", method: "bank_transfer", name: "Hendra" });
    await proof(s, transfer);
    await put(s, wib("2026-12-13"), { status: "awaiting_payment", method: "bank_transfer" }); // no proof: waits for the buyer
    const held = await put(s, wib("2026-12-15"), { status: "on_hold", name: REDACTED });
    const cod: number[] = [];
    for (let i = 0; i < FLOW_MAX; i++) cod.push(await put(s, wib("2026-12-16", `0${i}:00:00`), { status: "awaiting_confirmation", name: " Sari Dewi" }));
    const big = await put(s, wib("2026-12-16", "11:00:00"), { status: "placed", lines: [{ variantId: s.variantId }, ...more.map((p) => ({ variantId: p.variantId }))] });
    const file = await put(s, wib("2026-12-16", "11:30:00"), { status: "placed", digital: true, method: "manual_transfer" });
    const road = await put(s, wib("2026-12-10"), { status: "shipped", shippedAt: minutesAfter(NOW, -90) });
    const done = [await put(s, wib("2026-12-01"), { status: "completed" }), await put(s, wib("2026-12-02"), { status: "completed" })];
    await put(s, wib("2026-12-03"), { status: "cancelled" });

    const f = await sellerFlow(s.owner, NOW);
    expect(Object.fromEntries(Object.entries(f).map(([stage, list]) => [stage, list.map((o) => o.id)]))).toEqual({ confirm: [transfer, held, ...cod.slice(0, FLOW_MAX - 2)], process: [big, file], ship: [], road: [road], done: [done[1], done[0]] });
    expect(f.confirm[1]).toMatchObject({ buyerFirstName: null, area: null });
    expect(f.confirm[2]).toMatchObject({ buyerFirstName: "Sari", area: DESTINATION.destinationAreaLabel, billIdr: 100_000, method: "cod", status: "awaiting_confirmation", minutes: 12 * 60 });
    expect([f.process[0]!.items.length, f.process[0]!.more, f.process[0]!.items[0]!.productId]).toEqual([3, 1, s.productId]);
    expect(f.process[1]).toMatchObject({ area: null, hasPhysical: false });
    expect(f.road[0]!.minutes).toBe(90); // since it was sent, not since it was ordered
    expect(Object.values(await sellerFlow((await makeStore("t180-flow0")).owner, NOW)).flat()).toEqual([]);
  });

  it("recent orders are the newest real ones and the pulse counts what came after", async () => {
    const s = await makeStore("t180-recent");
    const other = await makeStore("t180-recent2");
    expect(await sellerPulse(s.owner, 0)).toEqual({ newOrders: 0, latestId: 0 });
    const second = await newProduct(s, "Celana", 5);
    const a = await put(s, wib("2026-12-16", "11:00:00"), { name: REDACTED });
    const b = await put(s, wib("2026-12-16", "11:30:00"), { name: "  Sari Dewi ", lines: [{ variantId: s.variantId }, { variantId: second.variantId }] });
    await put(s, wib("2026-12-16", "11:40:00"), { test: true });
    await put(other, wib("2026-12-16", "11:50:00"));
    expect(await recentOrders(s.owner, 5, NOW)).toEqual([
      { id: b, buyerFirstName: "Sari", totalIdr: 200_000, billIdr: 200_000, method: "cod", status: "placed", hasPhysical: true, minutes: 30, item: { productId: s.productId, title: "Judul saat dipesan", cover: null }, more: 1 },
      { id: a, buyerFirstName: null, totalIdr: 100_000, billIdr: 100_000, method: "cod", status: "placed", hasPhysical: true, minutes: 60, item: { productId: s.productId, title: "Judul saat dipesan", cover: null }, more: 0 },
    ]);
    expect(await recentOrders(s.owner, 1, NOW)).toHaveLength(1);
    expect(await sellerPulse(s.owner, a)).toEqual({ newOrders: 1, latestId: b });
    expect(await sellerPulse(s.owner, b)).toEqual({ newOrders: 0, latestId: b });
    expect(await code(sellerPulse(s.owner, -1))).toBe("invalid_input");
    expect(PULSE_MAX).toBe(99);
  });
});
