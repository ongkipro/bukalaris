import { eq } from "drizzle-orm";
import { startOfJakartaDay } from "../src/seller/commerce/dashboard.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { describe, expect, it } from "vitest";
import { addVariant, createProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { listOrders, orderCouriers, orderStatusCounts, transitionOrder } from "../src/seller/commerce/orders.ts";
import { sellerSearch } from "../src/seller/commerce/search.ts";
import { order, product, variant } from "../src/schema.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, platform } from "./helpers.ts";

type Store = Awaited<ReturnType<typeof makeStore>>;
const orderFor = async (s: Store, over: Record<string, unknown>) => (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer(over))).orderId;
const ids = async (s: Store, q: unknown) => (await sellerSearch(s.owner, q)).orders.map((o) => o.id);

describe("console search and order filters (D-88)", () => {
  it("finds an order by number, name, phone in any spelling, and tracking number; wildcards are literal; never another store's", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const rina = await orderFor(a, { buyerName: "Rina Wulandari", buyerPhone: "081234567001" });
    const budi = await orderFor(a, { buyerName: "Budi 100% Santoso", buyerPhone: "081234567002" });
    const other = await orderFor(b, { buyerName: "Rina Wulandari", buyerPhone: "081234567001" });
    await platform.update(order).set({ trackingNumber: "JNE-0099" }).where(eq(order.id, budi));

    expect(await ids(a, "rina")).toEqual([rina]);
    expect(await ids(b, "rina")).toEqual([other]);
    expect(await ids(a, `#${budi}`)).toEqual([budi]);
    expect(await ids(a, String(other))).toEqual([]);
    for (const typed of ["0812-3456-7001", "+62 812 3456 7001", "6281234567001", "34567001"]) expect(await ids(a, typed), typed).toEqual([rina]);
    expect(await ids(a, "jne-0099")).toEqual([budi]);
    expect(await ids(a, "%")).toEqual([budi]);
    expect(await ids(a, "_")).toEqual([]);
    for (const nothing of ["", "   ", undefined, ["rina"], 5]) expect(await sellerSearch(a.owner, nothing)).toEqual({ orders: [], customers: [], products: [] });
  });

  it("finds a product by name, by its own or a variant's ID, and by SKU, in this store only", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const gamis = await createProduct(a.owner, { title: "Gamis Polos", description: "", status: "draft", variant: { title: "S", sku: "GMS-S", price: "150000", weightGrams: "300", trackStock: true, stock: "3" } });
    const extra = await addVariant(a.owner, gamis, { title: "M", sku: "GMS-M", price: "150000", weightGrams: "300", trackStock: true, stock: "3" });
    const [p] = await platform.select().from(product).where(eq(product.id, gamis));
    const [v] = await platform.select().from(variant).where(eq(variant.id, extra));
    for (const q of ["gamis", "gms-m", p!.catalogId, v!.catalogId]) {
      expect((await sellerSearch(a.owner, q)).products.map((r) => r.id), q).toEqual([gamis]);
      expect((await sellerSearch(b.owner, q)).products, q).toEqual([]);
    }
  });

  it("narrows the order list by several statuses, by payment method and by text at once, and shows what was bought and where it goes", async () => {
    const s = await makeStore("toko-a");
    const waiting = await orderFor(s, { buyerName: "Ani", buyerPhone: "081234567011" });
    const placed = await orderFor(s, { buyerName: "Ani", buyerPhone: "081234567012" });
    const cancelled = await orderFor(s, { buyerName: "Cici", buyerPhone: "081234567013" });
    await transitionOrder(s.owner, placed, "confirm");
    await transitionOrder(s.owner, cancelled, "reject", { reason: "Alamat tidak lengkap" });
    const list = async (f: Parameters<typeof listOrders>[1]) => (await listOrders(s.owner, f)).orders.map((o) => o.id);

    expect(await list({ status: ["awaiting_confirmation", "placed"] })).toEqual([placed, waiting]);
    expect(await list({ status: "cancelled" })).toEqual([cancelled]);
    expect(await list({ status: ["awaiting_confirmation", "placed"], q: "ani", payment: "cod" })).toEqual([placed, waiting]);
    expect(await list({ payment: "bank_transfer" })).toEqual([]);
    expect(await list({ q: "cici", status: ["placed"] })).toEqual([]);
    await expect(listOrders(s.owner, { status: ["nope"] })).rejects.toThrow();
    await expect(listOrders(s.owner, { payment: "nope" })).rejects.toThrow();
    const [first] = (await listOrders(s.owner, { q: String(waiting) })).orders;
    expect(first!.firstItem).toMatchObject({ quantity: 1, productId: s.productId });
    expect(first!.destination).toBeTruthy();
    expect(first!.courier).toBeTruthy();
  });

  it("finds orders by a product in them, never through another store's lines", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const own = await orderFor(a, {});
    const other = await orderFor(b, {});
    const titled = async (s: Store, q: string) => (await listOrders(s.owner, { q })).orders.map((o) => o.id);
    expect(await titled(a, "kaos TOKO-a")).toEqual([own]);
    expect(await titled(a, "kaos toko-b")).toEqual([]);
    expect(await titled(b, "kaos")).toEqual([other]);
    // The explicit store filter holds without RLS as well.
    expect((await listOrders({ ...a.owner, exec: platform }, { q: "kaos" })).orders.map((o) => o.id)).toEqual([own]);
    expect((await listOrders({ ...a.owner, exec: platform }, { q: "kaos toko-b" })).orders).toEqual([]);
  });

  it("narrows by courier and by WIB day, and every tab count is the number of rows behind it", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const today = startOfJakartaDay(new Date()).getTime();
    const DAY = 86_400_000;
    const days: [string, number][] = [["now", 0], ["yesterday", -1], ["day7", -6 * DAY], ["day8", -6 * DAY - 1], ["day30", -29 * DAY], ["day31", -29 * DAY - 1]];
    const id: Record<string, number> = {};
    for (const [i, [name, shift]] of days.entries()) {
      id[name] = await orderFor(s, { buyerPhone: `08123456710${i}` });
      await platform.update(order).set({ createdAt: new Date(today + shift) }).where(eq(order.id, id[name]!));
    }
    await platform.update(order).set({ courierCode: "SiCepat", courier: "SiCepat Ekspres" }).where(eq(order.id, id.yesterday!));
    await transitionOrder(s.owner, id.now!, "confirm");
    const list = async (f: Parameters<typeof listOrders>[1]) => (await listOrders(s.owner, f)).orders.map((o) => o.id);

    expect(await list({ period: "today" })).toEqual([id.now]); // 00:00 WIB belongs to today, one millisecond earlier does not
    expect(await list({ period: "7d" })).toEqual([id.day7, id.yesterday, id.now]);
    expect(await list({ period: "30d" })).toEqual([id.day30, id.day8, id.day7, id.yesterday, id.now]);
    const wib = (shift: number) => new Date(today + shift + 7 * 3_600_000).toISOString().slice(0, 10);
    expect(await list({ period: `${wib(-DAY)}..${wib(-DAY)}` })).toEqual([id.yesterday]); // one day: neither its neighbour before nor after
    expect(await list({ period: `${wib(-7 * DAY)}..${wib(-DAY)}` })).toEqual([id.day8, id.day7, id.yesterday]);
    for (const bad of [`${wib(0)}..${wib(-DAY)}`, "2026-02-30..2026-03-01", `${wib(-DAY)}..`, `${wib(0)}..${wib(0)}..${wib(0)}`]) await expect(list({ period: bad }), bad).rejects.toThrow("Rentang tanggal");
    expect(await list({ courier: "SiCepat" })).toEqual([id.yesterday]);
    expect(await list({ courier: "SiCepat", period: "today" })).toEqual([]);
    expect(await orderCouriers(s.owner)).toEqual([{ code: "JNE", label: "JNE Express" }, { code: "SiCepat", label: "SiCepat Ekspres" }]);
    expect(await orderCouriers((await makeStore("toko-b")).owner)).toEqual([]);
    for (const f of [{}, { period: "7d" }, { courier: "JNE" }, { courier: "JNE", period: "30d", q: "budi", payment: "cod" }, { q: "kaos", courier: "SiCepat" }, { payment: "bank_transfer" }]) {
      const counts = await orderStatusCounts(s.owner, f);
      for (const status of ["awaiting_confirmation", "placed", "cancelled"] as const) expect(counts[status], `${JSON.stringify(f)} ${status}`).toBe((await list({ ...f, status })).length);
    }
    await expect(listOrders(s.owner, { period: "1y" })).rejects.toThrow();
    await expect(orderStatusCounts(s.owner, { period: "1y" })).rejects.toThrow();
  });

  it("finds a customer once by name or phone, in this store only, never an erased one, and only for a member who may read orders", async () => {
    const [a, b] = [await makeStore("toko-a", { stock: 50 }), await makeStore("toko-b", { stock: 50 })];
    const first = await orderFor(a, { buyerName: "Rina Wulandari", buyerPhone: "081234567001" });
    await orderFor(a, { buyerName: "Rina Wulandari", buyerPhone: "+6281234567001" });
    const other = await orderFor(b, { buyerName: "Rina Wulandari", buyerPhone: "081234567001" });
    const customers = async (scope: Store["owner"], q: string) => (await sellerSearch(scope, q)).customers.map((c) => [c.id, c.orders]);
    for (const q of ["rina", "0812-3456-7001", "6281234567001"]) {
      expect(await customers(a.owner, q), q).toEqual([[first, 2]]);
      expect(await customers({ ...a.owner, exec: platform }, q), q).toEqual([[first, 2]]);
      expect(await customers(b.owner, q), q).toEqual([[other, 1]]);
    }
    expect(await customers(a.owner, "812")).toEqual([]); // an order number being typed
    expect(await sellerSearch({ ...a.owner, role: "viewer" as never }, "rina")).toEqual({ orders: [], customers: [], products: [] });
    await redactOrders(b.owner, { orderIds: [other], override: true, reason: "permintaan hapus data pembeli" });
    expect(await customers(b.owner, "081234567001")).toEqual([]);
  });
});
