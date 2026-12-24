import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { discount, discountRedemption, order, orderFinancials, ORDER_STATUSES } from "../src/schema.ts";
import { addVariant, createProduct, productPage } from "../src/seller/commerce/catalog.ts";
import { sellerDashboard } from "../src/seller/commerce/dashboard.ts";
import { sellerProductSignals } from "../src/seller/commerce/insights.ts";
import { getOrder, inventoryPage, listOrders, orderNeighbours, orderPaymentMethods, orderStatusCounts, orderTotals, transitionOrder, type OrderFilter } from "../src/seller/commerce/orders.ts";
import { sellerSearch } from "../src/seller/commerce/search.ts";
import { admin, makeStore, platform } from "./helpers.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// F-14: what the lists of the seller admin read, without a migration.

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string }) => e.code ?? e.name);
/** The guards of these tables keep a stored order as it was; a test sets the moment, the source and the marker directly. */
const raw = (query: ReturnType<typeof sql>) => admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(query); });
const patch = (id: number, set: ReturnType<typeof sql>) => raw(sql`update "order" set ${set} where id = ${id}`);
const real = (ids: number[]) => raw(sql`update "order" set test_order = false where id in ${ids}`);
const idsOf = async (s: Own, f: OrderFilter & { sort?: "newest" | "oldest" } = {}) => (await listOrders(s.owner, { ...f, limit: 50 })).orders.map((o) => o.id);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

describe("orders", () => {
  it("billIdr is what checkout charged, in the list, the detail, the search and the sum of a period", async () => {
    const s = await ownStore("f14-bill");
    const id = await codOrder(s, { buyerName: "Rina Tagihan" });
    const [o] = await platform.select().from(order).where(eq(order.id, id));
    const [m] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id));
    const bill = m!.payableIdr + m!.buyerFeeIdr;
    expect(m!.buyerFeeIdr).toBeGreaterThan(0);
    expect(bill).toBe(o!.total + m!.buyerFeeIdr);
    expect((await listOrders(s.owner)).orders[0]).toMatchObject({ id, billIdr: bill, total: o!.total });
    expect((await getOrder(s.owner, id))!.billIdr).toBe(bill);
    expect((await sellerSearch(s.owner, "Rina Tagihan")).orders[0]).toMatchObject({ id, billIdr: bill });
    const second = await codOrder(s);
    expect(await orderTotals(s.owner, { period: "today" })).toEqual({ orders: 2, billIdr: (await listOrders(s.owner)).orders.reduce((a, r) => a + r.billIdr, 0) });
    await patch(second, sql`created_at = ${daysAgo(20).toISOString()}`);
    expect(await orderTotals(s.owner, { period: "7d" })).toEqual({ orders: 1, billIdr: bill });
    expect(await orderTotals(s.owner, { period: "7d", status: ["returned"] })).toEqual({ orders: 0, billIdr: 0 });
    expect(await code(orderTotals(s.owner, { period: "" }))).toBe("validation");
  });

  it("a phone number typed at checkout with spaces or dashes is found however it is searched", async () => {
    const s = await ownStore("o18-phone");
    const id = await codOrder(s);
    await patch(id, sql`buyer_phone = '+62 812-3456 (7890)'`);
    for (const q of ["0812 3456 7890", "81234567890", "+62812-3456-7890"]) expect(await idsOf(s, { q }), q).toEqual([id]);
    expect(await idsOf(s, { q: "081234567891" })).toEqual([]);
  });

  it("the payment filter offers only the methods this store's orders use", async () => {
    const [s, other] = [await ownStore("o18-pay"), await ownStore("o18-pay-b")];
    expect(await orderPaymentMethods(s.owner)).toEqual([]);
    await codOrder(s);
    await patch(await codOrder(other), sql`payment_method = 'manual_transfer', status = 'awaiting_payment'`);
    expect(await orderPaymentMethods(s.owner)).toEqual(["cod"]);
    expect(await orderPaymentMethods(other.owner)).toEqual(["manual_transfer"]);
  });

  it("the count of every tab equals its rows, also under a filter", async () => {
    const s = await ownStore("f14-tabs");
    const ids = [await codOrder(s), await codOrder(s), await codOrder(s), await codOrder(s)];
    await transitionOrder(s.owner, ids[1]!, "confirm");
    await transitionOrder(s.owner, ids[2]!, "reject", { reason: "Stok habis" });
    await patch(ids[1]!, sql`source = 'whatsapp'`);
    for (const f of [{}, { source: "whatsapp" }, { source: "unknown" }, { counted: true }] satisfies OrderFilter[]) {
      const counts = await orderStatusCounts(s.owner, f);
      let sum = 0;
      for (const status of ORDER_STATUSES) {
        const rows = await idsOf(s, { ...f, status });
        expect(rows.length, `${JSON.stringify(f)} ${status}`).toBe((counts as Record<string, number | undefined>)[status] ?? 0);
        sum += rows.length;
      }
      expect((await idsOf(s, f)).length).toBe(sum);
    }
    expect(await idsOf(s, { source: "whatsapp" })).toEqual([ids[1]]);
    expect(await code(listOrders(s.owner, { source: "x' or 1=1" }))).not.toBe("ok");
  });

  it("the age follows the last change of status, not the order date and not a note", async () => {
    const s = await ownStore("f14-age");
    const id = await codOrder(s);
    const [made, moved] = [daysAgo(9), daysAgo(2)];
    await patch(id, sql`created_at = ${made.toISOString()}`);
    const since = async () => [(await listOrders(s.owner)).orders[0]!.statusSince, (await getOrder(s.owner, id))!.statusSince];
    expect(await since()).toEqual([made, made]);
    await transitionOrder(s.owner, id, "confirm");
    await raw(sql`update order_status_history set created_at = ${moved.toISOString()} where order_id = ${id}`);
    expect(await since()).toEqual([moved, moved]);
    await raw(sql`insert into order_status_history (store_id, order_id, from_status, to_status, note, actor_user_id) values (${s.storeId}, ${id}, 'placed', 'placed', 'catatan', ${s.ownerId})`);
    expect(await since()).toEqual([moved, moved]);
  });

  it("'dihitung' counts what the dashboard counts for the same days", async () => {
    const s = await ownStore("f14-counted");
    const ids = [await codOrder(s), await codOrder(s), await codOrder(s), await codOrder(s)];
    await real(ids.slice(0, 3)); // the fourth stays a test order
    await transitionOrder(s.owner, ids[1]!, "reject", { reason: "Stok habis" });
    await patch(ids[2]!, sql`created_at = ${daysAgo(12).toISOString()}`);
    for (const [period, n] of [["7d", 1], ["30d", 2]] as const) {
      const figure = (await sellerDashboard(s.owner, period)).kpi.orders;
      expect(figure).toBe(n);
      expect((await idsOf(s, { counted: true, period })).length).toBe(figure);
      expect((await orderTotals(s.owner, { counted: true, period })).orders).toBe(figure);
    }
    expect((await idsOf(s)).length).toBe(4);
  });

  it("a voucher opens the orders that used it", async () => {
    const s = await ownStore("f14-voucher");
    const [used] = [await codOrder(s), await codOrder(s)];
    await raw(sql`insert into ${discount} (store_id, code, code_sha256, kind, scope, value, starts_at, ends_at) values (${s.storeId}, 'HEMAT', repeat('a', 64), 'fixed', 'all', 1000, now(), now() + interval '1 day')`);
    const [d] = await platform.select({ id: discount.id }).from(discount).where(eq(discount.storeId, s.storeId));
    await raw(sql`insert into ${discountRedemption} (store_id, order_id, discount_id, goods_discount_idr, shipping_discount_idr) values (${s.storeId}, ${used}, ${d!.id}, 1000, 0)`);
    expect(await idsOf(s, { voucher: d!.id })).toEqual([used]);
    expect(await idsOf(s, { voucher: d!.id + 1 })).toEqual([]);
  });

  it("oldest first pages without a gap, and the neighbours follow the filter and the order of the list", async () => {
    const s = await ownStore("f14-next");
    const other = await ownStore("f14-next-b");
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) { ids.push(await codOrder(s)); await codOrder(other); }
    await transitionOrder(s.owner, ids[2]!, "reject", { reason: "Stok habis" });
    const status = ORDER_STATUSES.filter((x) => x !== "cancelled");
    for (const [sort, want] of [["oldest", ids], ["newest", [...ids].reverse()]] as const) {
      const seen: number[] = [];
      for (let cursor: number | undefined; ; ) {
        const page = await listOrders(s.owner, { sort, limit: 2, ...(cursor ? { cursor } : {}) });
        seen.push(...page.orders.map((o) => o.id));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(seen, sort).toEqual(want);
      const listed = want.filter((id) => id !== ids[2]);
      for (const [i, id] of listed.entries()) expect(await orderNeighbours(s.owner, id, { sort, status })).toEqual({ previous: listed[i - 1] ?? null, next: listed[i + 1] ?? null });
    }
    // The order that just left the filter keeps its place.
    expect(await orderNeighbours(s.owner, ids[2]!, { sort: "oldest", status })).toEqual({ previous: ids[1], next: ids[3] });
  });

  it("another store's orders never appear", async () => {
    const [a, b] = [await ownStore("f14-iso-a"), await ownStore("f14-iso-b")];
    const id = await codOrder(a);
    await patch(id, sql`source = 'direct', test_order = false`);
    for (const f of [{}, { source: "direct" }, { counted: true }, { period: "7d" }] satisfies OrderFilter[]) {
      expect(await idsOf(a, f)).toEqual([id]);
      expect(await idsOf(b, f)).toEqual([]);
      expect(await orderTotals(b.owner, { period: "7d", ...f })).toEqual({ orders: 0, billIdr: 0 });
    }
    expect(await orderNeighbours(b.owner, id + 1)).toEqual({ previous: null, next: null });
    expect((await inventoryPage(b.owner, { sort: "sold" })).rows.every((r) => r.sold30 === 0)).toBe(true);
    expect((await productPage(b.owner, { sort: "sold" })).products.every((p) => p.sold30 === 0)).toBe(true);
  });
});

describe("products and stock", () => {
  it("one rule for habis and one for menipis; sold and cover are of counted orders in 30 days; every sort keeps the empty ones last", async () => {
    const s = await ownStore("f14-stock"); // 200 pieces
    const product = async (title: string, status: "active" | "draft", stock: number) =>
      createProduct(s.owner, { title, status, variant: { title: "M", price: 50_000 + stock, stock, weightGrams: 500 } });
    await product("Sedikit", "active", 3);
    const gone = await product("Kosong", "active", 0);
    await product("Kosong draf", "draft", 0);
    await product("Sedikit draf", "draft", 2);
    const endless = await product("Tanpa batas", "active", 0);
    await raw(sql`update variant set track_stock = false where product_id = ${endless}`);
    await addVariant(s.owner, gone, { title: "L", price: 60_000, stock: 50, weightGrams: 500 }); // the product still sells, its M is sold out

    // 200 - 4 pieces left; 3 counted orders of 150 pieces each in the last 30 days, one cancelled, one too old.
    const ids = [await codOrder(s), await codOrder(s), await codOrder(s), await codOrder(s)];
    await real(ids);
    await raw(sql`update order_line set quantity = 150, line_total = unit_price * 150 where order_id in ${ids}`);
    await transitionOrder(s.owner, ids[2]!, "reject", { reason: "Salah pesan" });
    await patch(ids[3]!, sql`created_at = ${daysAgo(40).toISOString()}`);
    await raw(sql`update variant set stock = 100 where id = ${s.variantId}`);

    const all = await inventoryPage(s.owner);
    expect(all.rows.find((r) => r.variantId === s.variantId)).toMatchObject({ stock: 100, sold30: 300, coverDays: 10 });
    expect(all.rows.find((r) => r.productTitle === "Sedikit")).toMatchObject({ sold30: 0, coverDays: null });
    expect(all.rows.find((r) => r.productId === endless)!.coverDays).toBeNull();

    const out = await inventoryPage(s.owner, { level: "out" });
    expect(out.rows.map((r) => [r.productTitle, r.variantTitle])).toEqual([["Kosong", "M"]]);
    const low = await inventoryPage(s.owner, { level: "low" });
    expect(low.rows.map((r) => r.productTitle)).toEqual(["Kaos f14-stock", "Sedikit"]); // the smallest cover first
    expect(all.counts).toEqual({ all: all.total, soldOut: out.total, low: low.total });
    const home = await sellerProductSignals(s.owner);
    expect(home.lowStockCount).toBe(low.total);
    expect(home.lowStock.map((v) => v.variantId)).toEqual(low.rows.map((r) => r.variantId));

    const shop = await productPage(s.owner, { sort: "cover" });
    expect(shop.counts.habis).toBe(0); // "Kosong" still has its L
    expect(shop.products[0]).toMatchObject({ id: s.productId, sold30: 300, coverDays: 10 });
    expect(shop.products.slice(1).every((p) => p.coverDays === null)).toBe(true);
    const nulls = { price: "minPrice", sold: "sold30" } as const;
    for (const sort of ["price", "sold"] as const)
      for (const dir of ["asc", "desc"] as const) {
        const got = (await productPage(s.owner, { sort, dir })).products.map((p) => Number(p[nulls[sort]]));
        expect(got, `${sort} ${dir}`).toEqual([...got].sort((x, y) => (dir === "asc" ? x - y : y - x)));
        const shelf = (await inventoryPage(s.owner, { sort, dir })).rows.map((r) => (sort === "price" ? r.price : r.sold30));
        expect(shelf, `stock ${sort} ${dir}`).toEqual([...shelf].sort((x, y) => (dir === "asc" ? x - y : y - x)));
      }
    for (const dir of ["asc", "desc"] as const) {
      expect((await inventoryPage(s.owner, { sort: "stock", dir })).rows.at(-1)!.productId).toBe(endless);
      expect((await productPage(s.owner, { sort: "stock", dir })).products.at(-1)!.id).toBe(endless);
    }
  });

  it("a store without this feature's data reads empty, not wrong", async () => {
    const s = await makeStore("f14-new");
    expect(await sellerProductSignals(s.owner)).toMatchObject({ lowStockCount: 0, lowStock: [] });
  });
});
