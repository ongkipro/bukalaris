import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { VOUCHER_REDEEM_LIMITS } from "../src/promotions/checkout.ts";
import { saveFlashSale, saveVoucher, sellerPromotions, setPromotionStatus, voucherDigest } from "../src/promotions/manage.ts";
import { discount, flashSaleItem } from "../src/promotions/schema-promotions.ts";
import { auditLog, membership, order, orderFinancials, stockAdjustment, variant } from "../src/schema.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { checkoutPromotionPreview, placeOrder } from "../src/seller/commerce/checkout.ts";
import { LOW_STOCK_LIMIT } from "../src/seller/commerce/low-stock.ts";
import { INVENTORY_PAGE_SIZE, inventoryPage, listStockAdjustments, saveStockCount, transitionOrder } from "../src/seller/commerce/orders.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { billingTestSetup } from "./t50-fixtures.ts";

// T-181: codes chosen by the seller, what a voucher gave away, the quick switch, the low-stock tab and the shelf count.
billingTestSetup();
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code);
const HOUR = 3_600_000;
const window = () => ({ startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) });
const percent = (over: Record<string, unknown> = {}) => ({ kind: "percent", scope: "all", value: 1_000, ...window(), ...over });
type S = Awaited<ReturnType<typeof makeStore>>;
let seq = 0;
const phone = () => `0817${String(++seq).padStart(8, "0")}`;
const cart = (s: S) => setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
const buy = async (s: S, over: Record<string, unknown> = {}) => (await placeOrder(db, await cart(s), buyer({ buyerPhone: phone(), ...over }))).orderId;
const stockOf = async (id: number) => (await platform.select({ stock: variant.stock }).from(variant).where(eq(variant.id, id)))[0]!.stock;

describe("a voucher code chosen by the seller (C57)", () => {
  it("is stored in capitals and works in any letter case; without one the code is still generated", async () => {
    const s = await makeStore("toko-a", { stock: 20 });
    const own = await saveVoucher(s.owner, percent({ code: " hemat10 " }));
    expect(own.code).toBe("HEMAT10");
    for (const typed of ["HEMAT10", "hemat10", " HeMaT10 "]) await buy(s, { voucherCode: typed });
    const random = await saveVoucher(s.owner, percent());
    expect(random.code).toMatch(/^[A-F0-9]{24}$/);
    await buy(s, { voucherCode: random.code.toLowerCase() });
    expect((await platform.select().from(discount)).map((d) => [d.code, d.usedCount]).sort()).toEqual([[random.code, 1], ["HEMAT10", 3]].sort());
  });

  it("is unique per store whatever the letter case, also under concurrency; another store may use the same code", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const results = await Promise.all(["LIVE1212", "live1212", "Live1212"].map((c) => code(saveVoucher(a.owner, percent({ code: c })))));
    expect(results.sort()).toEqual(["ok", "voucher_code_taken", "voucher_code_taken"]);
    expect(await code(saveVoucher(b.owner, percent({ code: "live1212" })))).toBe("ok");
    // The database holds the rule without the service.
    const raw = (c: string) => withStore(db, a.storeId, (tx) => tx.insert(discount).values({ storeId: a.storeId, code: c, codeSha256: voucherDigest(c), kind: "percent", scope: "all", value: 100, ...window() }));
    expect(await code(raw("LIVE1212"))).toBe("23505");
    for (const c of ["live1212", "ABC", "A".repeat(21), "Z".repeat(24), "HEMAT 10", "HÉMAT"]) expect(await code(raw(c)), c).toBe("23514");
  });

  it("refuses what is not 4 to 20 letters and digits, and never changes a code after creation", async () => {
    const s = await makeStore("toko-a");
    for (const c of ["ABC", "A".repeat(21), "HEMAT 10", "HEMAT-10", "ＨＥＭＡＴ", ""]) await expect(saveVoucher(s.owner, percent({ code: c })), c).rejects.toMatchObject({ name: "ZodError" });
    for (const c of ["ABCD", "9".repeat(20)]) expect((await saveVoucher(s.owner, percent({ code: c }))).code).toBe(c);
    const v = await saveVoucher(s.owner, percent({ code: "AWAL2027" }));
    expect(await code(saveVoucher(s.owner, percent({ code: "BARU2027" }), v.id))).toBe("voucher_code_fixed");
    expect((await saveVoucher(s.owner, percent({ value: 500 }), v.id)).code).toBe("AWAL2027");
    expect(await code(withStore(db, s.storeId, (tx) => tx.update(discount).set({ code: "BARU2027" }).where(eq(discount.id, v.id))))).toBe("23514");
  });

  const guess = async (cartId: string, voucherCode: string, clientIp?: string) =>
    code(checkoutPromotionPreview(db, cartId, { buyerPhone: phone(), voucherCode, ...DESTINATION, courier: "JNE", paymentMethod: "cod" }, { clientIp }));

  it.each([
    ["one IPv4 address, plain or mapped", (i: number) => (i % 2 ? "::ffff:203.0.113.7" : "203.0.113.7"), "203.0.113.8"],
    ["one IPv6 /64, a new address per guess", (i: number) => `2001:db8:1:2::${(i + 1).toString(16)}`, "2001:db8:1:3::1"],
  ])("guesses at a short code stop at the limit of the network: %s, with a new phone and a new cart per guess, also when the last guess is right", async (_name, ip, elsewhere) => {
    const s = await makeStore("toko-a", { stock: 50 });
    await saveVoucher(s.owner, percent({ code: "HEMAT10" }));
    const { limit } = VOUCHER_REDEEM_LIMITS.ip;
    for (let i = 0; i < limit; i++) expect(await guess(await cart(s), `HEMAT${i + 11}`, ip(i))).toBe("voucher_unavailable");
    expect(await guess(await cart(s), "HEMAT10", ip(limit))).toBe("rate_limited");
    expect(await code(placeOrder(db, await cart(s), buyer({ buyerPhone: phone(), voucherCode: "HEMAT10" }), undefined, { clientIp: ip(limit + 1) }))).toBe("rate_limited"); // the submit shares the budget
    expect(await guess(await cart(s), "HEMAT10", elsewhere)).toBe("ok");
  });

  it("guesses from one cart stop at the limit of the cart, whatever the network, the phone and the spelling of the cart id, also without a trusted address", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    await saveVoucher(s.owner, percent({ code: "HEMAT10" }));
    const cartId = await cart(s);
    const { limit } = VOUCHER_REDEEM_LIMITS.cart;
    for (let i = 0; i < limit; i++) expect(await guess(i % 2 ? cartId.toUpperCase() : cartId, `HEMAT${i + 11}`, i % 3 ? `2001:db8:${i + 1}::1` : undefined)).toBe("voucher_unavailable");
    expect(await guess(cartId, "HEMAT10", "198.51.100.9")).toBe("rate_limited");
    expect(await guess(cartId, "HEMAT10")).toBe("rate_limited");
    expect(await guess(await cart(s), "HEMAT10")).toBe("ok");
  });
});

describe("what a voucher gave away, and the quick switch (C40)", () => {
  it("sums goods and shipping discounts of the orders that stand; a cancelled order keeps its use but costs nothing; test orders and other stores stay out", async () => {
    const s = await makeStore("toko-a", { stock: 30 });
    const other = await makeStore("toko-b", { stock: 30 });
    const off = await saveVoucher(s.owner, percent({ code: "POTONG10" }));
    const ship = await saveVoucher(s.owner, { kind: "free_shipping", scope: "all", value: 0, code: "ONGKIR", ...window() });
    const unused = await saveVoucher(s.owner, percent());
    await saveVoucher(other.owner, percent({ code: "POTONG10" }));
    const kept = [await buy(s, { voucherCode: "POTONG10" }), await buy(s, { voucherCode: "POTONG10" })];
    const cancelled = await buy(s, { voucherCode: "POTONG10" });
    const free = await buy(s, { voucherCode: "ONGKIR" });
    const foreign = await buy(other, { voucherCode: "POTONG10" });
    const totals = async () => Object.fromEntries((await sellerPromotions(s.owner)).vouchers.map((v) => [v.id, [v.usedCount, v.discountGivenIdr]]));
    const markTest = (ids: number[], to: boolean) => withoutGuard(`"order"`, "order_test_marker_guard", async () => { for (const id of ids) await admin.execute(sql`update "order" set test_order = ${to} where id = ${id}`); });
    await markTest([...kept, cancelled, free, foreign], false);
    const fin = async (id: number) => { const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id)); return f!.goodsDiscountIdr + f!.shippingDiscountIdr; };
    const one = await fin(kept[0]!);
    expect(one).toBeGreaterThan(0);
    expect(await totals()).toEqual({ [off.id]: [3, one * 3], [ship.id]: [1, await fin(free)], [unused.id]: [0, 0] });
    await transitionOrder(s.owner, cancelled, "reject", { reason: "Pembeli batal" });
    expect((await totals())[off.id]).toEqual([3, one * 2]);
    await markTest([free], true);
    expect((await totals())[ship.id]).toEqual([1, 0]);
  });

  it("a stopped voucher or flash sale is refused at checkout until it is switched on again; audited; owner only; bound to the store", async () => {
    const s = await makeStore("toko-a", { stock: 30, price: 100_000 });
    const b = await makeStore("toko-b");
    const v = await saveVoucher(s.owner, percent({ code: "STOPAKU" }));
    await setPromotionStatus(s.owner, "voucher", v.id, "disabled");
    expect(await code(buy(s, { voucherCode: "STOPAKU" }))).toBe("voucher_unavailable");
    await setPromotionStatus(s.owner, "voucher", v.id, "active");
    await buy(s, { voucherCode: "STOPAKU" });

    const sale = await saveFlashSale(s.owner, { title: "Kilat", ...window(), items: [{ variantId: s.variantId, salePriceIdr: 80_000, stockCap: null }] });
    await setPromotionStatus(s.owner, "flash", sale.id, "disabled");
    const full = await buy(s);
    await setPromotionStatus(s.owner, "flash", sale.id, "active");
    const cut = await buy(s);
    const goods = async (id: number) => (await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id)))[0]!.goodsDiscountIdr;
    expect([await goods(full), await goods(cut)]).toEqual([0, 20_000]);

    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId);
    for (const kind of ["voucher", "flash"] as const) {
      const id = kind === "voucher" ? v.id : sale.id;
      expect(await code(setPromotionStatus(staff, kind, id, "disabled"))).toBe("forbidden");
      expect(await code(setPromotionStatus(b.owner, kind, id, "disabled"))).toBe("not_found");
    }
    const audited = (await platform.select().from(auditLog).where(eq(auditLog.storeId, s.storeId))).map((a) => a.action);
    expect(audited.filter((a) => /able$/.test(a))).toEqual(["promotion.voucher.disable", "promotion.voucher.enable", "promotion.flash.disable", "promotion.flash.enable"]);
  });

  it("a saved flash sale accepts one more variant and still refuses losing one (C41)", async () => {
    const s = await makeStore("toko-a", { price: 100_000 });
    const productId = await createProduct(s.owner, { title: "Topi", status: "active", variant: { title: "All", price: 50_000, stock: 5, weightGrams: 100 } });
    const [topi] = await platform.select().from(variant).where(eq(variant.productId, productId));
    const base = { title: "Kilat", ...window() };
    const first = { variantId: s.variantId, salePriceIdr: 80_000, stockCap: null };
    const sale = await saveFlashSale(s.owner, { ...base, items: [first] });
    await saveFlashSale(s.owner, { ...base, items: [first, { variantId: topi!.id, salePriceIdr: 40_000, stockCap: 2 }] }, sale.id);
    expect((await platform.select().from(flashSaleItem)).map((i) => i.salePriceIdr)).toEqual([80_000, 40_000]);
    expect(await code(saveFlashSale(s.owner, { ...base, items: [first] }, sale.id))).toBe("promotion_items");
  });
});

async function shelf(s: S, title: string, stock: number, over: Record<string, unknown> = {}) {
  const productId = await createProduct(s.owner, { title, status: "active", variant: { title: "All", price: 50_000, stock, weightGrams: 100 }, ...over });
  return { productId, variantId: (await platform.select().from(variant).where(eq(variant.productId, productId)))[0]!.id };
}

describe("low stock (C30)", () => {
  it("lists tracked variants of active products from 1 to the limit; the count equals the rows", async () => {
    const s = await makeStore("toko-a", { stock: LOW_STOCK_LIMIT + 1 });
    await shelf(s, "Kosong", 0);
    const one = await shelf(s, "Satu", 1);
    const edge = await shelf(s, "Tepat batas", LOW_STOCK_LIMIT);
    await shelf(s, "Draf", 2, { status: "draft" });
    const gone = await shelf(s, "Arsip", 2);
    await admin.execute(sql`update product set status = 'archived' where id = ${gone.productId}`);
    await createProduct(s.owner, { title: "Tanpa batas", status: "draft", kind: "digital", variant: { title: "PDF", price: 50_000, trackStock: false } });
    await admin.execute(sql`update product set status = 'active' where title = 'Tanpa batas'`);
    const low = await inventoryPage(s.owner, { level: "low" });
    expect(low.rows.map((r) => r.variantId)).toEqual([one.variantId, edge.variantId]);
    expect(low).toMatchObject({ total: 2, counts: { all: 7, soldOut: 1, low: 2 } });
    expect((await inventoryPage(s.owner, { level: "low", status: "draft" })).total).toBe(0);
  });
});

describe("counted stock (C31)", () => {
  it("saves every difference with one history row each and leaves an equal count alone", async () => {
    const s = await makeStore("toko-a", { stock: 10 });
    const b = await shelf(s, "Topi", 4), c = await shelf(s, "Tas", 7);
    const r = await saveStockCount(s.owner, { reason: "Hitung rak", rows: [{ variantId: c.variantId, seen: 7, counted: 7 }, { variantId: b.variantId, seen: 4, counted: 0 }, { variantId: s.variantId, seen: 10, counted: 13 }] });
    expect(r).toEqual({ saved: 2, refused: [] });
    expect(await Promise.all([s.variantId, b.variantId, c.variantId].map(stockOf))).toEqual([13, 0, 7]);
    expect((await listStockAdjustments(s.owner)).map((l) => [l.variantId, l.delta, l.reason, l.actorName]).sort()).toEqual([[b.variantId, -4, "Hitung rak", "toko-a-owner"], [s.variantId, 3, "Hitung rak", "toko-a-owner"]].sort());
  });

  it("an order placed after the page was shown is not overwritten: that row is refused with its present stock, the others are saved", async () => {
    const s = await makeStore("toko-a", { stock: 10 });
    const b = await shelf(s, "Topi", 4);
    await buy(s);
    const rows = [{ variantId: s.variantId, seen: 10, counted: 12 }, { variantId: b.variantId, seen: 4, counted: 6 }];
    expect(await saveStockCount(s.owner, { reason: "Hitung rak", rows })).toEqual({ saved: 1, refused: [{ variantId: s.variantId, stock: 9 }] });
    expect([await stockOf(s.variantId), await stockOf(b.variantId)]).toEqual([9, 6]);
    expect(await platform.select().from(stockAdjustment)).toHaveLength(1);
    // Two people save the same count at once: one row is written, once.
    const twice = await Promise.all([1, 2].map(() => saveStockCount(s.owner, { reason: "Hitung rak", rows: [{ variantId: s.variantId, seen: 9, counted: 11 }] })));
    expect(twice.map((t) => t.saved).sort()).toEqual([0, 1]);
    expect(await stockOf(s.variantId)).toBe(11);
  });

  it("another store's variant refuses the whole save; bad input is refused; staff may count, a stranger may not", async () => {
    const a = await makeStore("toko-a", { stock: 5 });
    const b = await makeStore("toko-b", { stock: 3 });
    const mine = { variantId: a.variantId, seen: 5, counted: 8 };
    expect(await code(saveStockCount(a.owner, { reason: "Hitung rak", rows: [mine, { variantId: b.variantId, seen: 3, counted: 0 }] }))).toBe("not_found");
    expect([await stockOf(a.variantId), await stockOf(b.variantId)]).toEqual([5, 3]);
    for (const bad of [{ reason: "x", rows: [mine] }, { reason: "Hitung rak", rows: [] }, { reason: "Hitung rak", rows: [mine, mine] }, { reason: "Hitung rak", rows: [{ ...mine, counted: -1 }] }, { reason: "Hitung rak", rows: [{ ...mine, counted: 1.5 }] }, { reason: "Hitung rak", rows: Array.from({ length: INVENTORY_PAGE_SIZE + 1 }, (_, i) => ({ ...mine, variantId: i + 1 })) }])
      await expect(saveStockCount(a.owner, bad)).rejects.toMatchObject({ name: "ZodError" });
    const staff = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staff, role: "staff" });
    expect(await saveStockCount(await seller(staff), { reason: "Hitung rak", rows: [mine] })).toEqual({ saved: 1, refused: [] });
    expect((await platform.select().from(stockAdjustment).where(and(eq(stockAdjustment.storeId, a.storeId), eq(stockAdjustment.variantId, a.variantId))))[0]).toMatchObject({ delta: 3, actorUserId: staff });
  });
});
