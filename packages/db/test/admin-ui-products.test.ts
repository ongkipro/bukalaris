import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addVariant, createProduct, getProduct, listCatalogHistory, productPage, saveVariantPrices, setProductStatus, setProductStatuses, unarchiveProducts, updateProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { adjustStock, listOrders, listStockAdjustments, saveStockCount } from "../src/seller/commerce/orders.ts";
import { savePromoHub, saveVoucher, sellerPromotions, setPromotionStatus } from "../src/promotions/manage.ts";
import { auditLog, catalogAudit, membership, order, variant } from "../src/schema.ts";
import { createCollection, getCollection, listPublishedProductPage, getStoreSettings, listCollections, listProductCollections, restoreToCollection, saveStoreTheme, updateCollection } from "../src/storefront/content.ts";
import { NO_CONTENT, THEMES } from "../src/storefront/theme.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image } from "./images.ts";

// The product, promotion and look services of the redesigned Seller Admin (P-02 to P-17).
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name);
type S = Awaited<ReturnType<typeof makeStore>>;
const add = (s: S, title: string, status = "active", price = 50_000) => createProduct(s.owner, { title, status, variant: { title: "M", price, stock: 5, weightGrams: 200 } });
const statusOf = async (s: S, id: number) => (await getProduct(s.owner, id))!.status;
const window = () => ({ startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });

describe("P-03: prices typed in the list", () => {
  it("saves what the seller saw, refuses zero, and leaves a price that moved meanwhile alone with its present number", async () => {
    const s = await makeStore("toko-a");
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 120_000, stock: 1, weightGrams: 200 });
    const priceOf = async (id: number) => (await platform.select({ price: variant.price }).from(variant).where(eq(variant.id, id)))[0]!.price;
    expect(await saveVariantPrices(s.owner, s.productId, [{ variantId: s.variantId, seen: 100_000, price: 110_000 }])).toEqual({ saved: 1, refused: [] });
    expect(await saveVariantPrices(s.owner, s.productId, [{ variantId: s.variantId, seen: 100_000, price: 90_000 }, { variantId: second, seen: 120_000, price: 125_000 }])).toEqual({ saved: 1, refused: [{ variantId: s.variantId, price: 110_000 }] });
    expect([await priceOf(s.variantId), await priceOf(second)]).toEqual([110_000, 125_000]);
    for (const price of [0, -1, 1.5]) expect(await code(saveVariantPrices(s.owner, s.productId, [{ variantId: s.variantId, seen: 110_000, price }]))).toBe("ZodError");
    const [row] = await listCatalogHistory(s.owner, s.productId, 1);
    expect(row).toMatchObject({ action: "variant.update", variantId: second, before: { price: 120_000 }, after: { price: 125_000 } });
    // Nothing of another store, and no variant of another product.
    const b = await makeStore("toko-b");
    expect(await code(saveVariantPrices(b.owner, s.productId, [{ variantId: s.variantId, seen: 110_000, price: 1 }]))).toBe("not_found");
    expect(await code(saveVariantPrices(s.owner, await add(s, "Lain"), [{ variantId: s.variantId, seen: 110_000, price: 1 }]))).toBe("not_found");
    expect(await priceOf(s.variantId)).toBe(110_000);
  });

  it("the list names the variant to edit only for a product with one", async () => {
    const s = await makeStore("toko-a");
    expect((await productPage(s.owner)).products[0]).toMatchObject({ id: s.productId, variants: 1, onlyVariantId: s.variantId });
    await addVariant(s.owner, s.productId, { title: "L", price: 1_000, stock: 1, weightGrams: 200 });
    expect((await productPage(s.owner)).products[0]).toMatchObject({ variants: 2, onlyVariantId: null });
  });
});

describe("P-04: the product form without a state", () => {
  it("leaves the state as it is, and still applies the rules of a product on sale; the collections are the store's own", async () => {
    const s = await makeStore("toko-a");
    const [live, draft] = [await add(s, "Aktif"), await add(s, "Draf", "draft")];
    await updateProduct(s.owner, live, { title: "Aktif 2" });
    await updateProduct(s.owner, draft, { title: "Draf 2" });
    expect([await statusOf(s, live), await statusOf(s, draft)]).toEqual(["active", "draft"]);
    expect(await code(updateProduct(s.owner, live, { title: "Aktif 2", kind: "digital" }))).toBe("prepaid_not_ready"); // on sale, so the new kind must be sellable
    expect((await getProduct(s.owner, live))!.kind).toBe("physical");

    const id = await createCollection(s.owner, { title: "Pilihan", slug: "pilihan", status: "draft", productIds: [live] });
    expect(await listProductCollections(s.owner, live)).toEqual([{ id, title: "Pilihan" }]);
    expect(await listProductCollections((await makeStore("toko-b")).owner, live)).toEqual([]);
  });
});

describe("P-08: stock", () => {
  it("two savings at the same time lose nothing: both changes count, and a count made meanwhile is refused, not written over them", async () => {
    const s = await makeStore("toko-a", { stock: 10 });
    const after = await Promise.all([adjustStock(s.owner, s.variantId, { delta: "5", reason: "Barang masuk" }), adjustStock(s.owner, s.variantId, { delta: "-3", reason: "Barang rusak" })]);
    expect(Math.max(...after) === 15 || Math.min(...after) === 7).toBe(true);
    expect((await getProduct(s.owner, s.productId))!.variants[0]!.stock).toBe(12);
    expect(await saveStockCount(s.owner, { reason: "Hitung ulang", rows: [{ variantId: s.variantId, seen: 10, counted: 8 }] })).toEqual({ saved: 0, refused: [{ variantId: s.variantId, stock: 12 }] });
    expect((await listStockAdjustments(s.owner)).map((l) => [l.delta, l.reason]).sort()).toEqual([[-3, "Barang rusak"], [5, "Barang masuk"]]);
  });
});

describe("P-17: Urungkan after archiving", () => {
  it("each product goes back to its own state; one that was changed meanwhile is refused and named, also when it is archived again", async () => {
    const s = await makeStore("toko-a");
    const [live, draft, renamed, again, repriced] = [await add(s, "Aktif"), await add(s, "Draf", "draft"), await add(s, "Lama"), await add(s, "Bolak-balik"), await add(s, "Ganti harga")];
    const done = await setProductStatuses(s.owner, { ids: [live, draft, renamed, again, repriced], status: "archived" });
    const changes = done.map((r) => r.change!);
    expect(changes.every((c) => c > 0)).toBe(true);
    await updateProduct(s.owner, renamed, { title: "Baru", status: "archived" });
    const [v] = (await getProduct(s.owner, repriced))!.variants;
    expect(await saveVariantPrices(s.owner, repriced, [{ variantId: v!.id, seen: 50_000, price: 60_000 }])).toEqual({ saved: 1, refused: [] });
    await setProductStatus(s.owner, again, "draft");
    await setProductStatus(s.owner, again, "archived");

    const back = await unarchiveProducts(s.owner, changes);
    expect(back.map((r) => [r.title, r.refused])).toEqual([["Aktif", null], ["Draf", null], ["Baru", "Sudah diubah lagi."], ["Bolak-balik", "Sudah diubah lagi."], ["Ganti harga", "Sudah diubah lagi."]]);
    expect([await statusOf(s, live), await statusOf(s, draft), await statusOf(s, renamed), await statusOf(s, again)]).toEqual(["active", "draft", "archived", "archived"]);
    // Once only, and never with the rows of another store.
    expect((await unarchiveProducts(s.owner, changes.slice(0, 1)))[0]!.refused).toBe("Sudah diubah lagi.");
    const b = await makeStore("toko-b");
    expect(await unarchiveProducts(b.owner, changes)).toEqual([]);
  });

  it("a history row that is no archiving takes nothing back", async () => {
    const s = await makeStore("toko-a");
    const change = await setProductStatus(s.owner, s.productId, "draft");
    expect(await unarchiveProducts(s.owner, [change!])).toEqual([]);
    expect(await platform.select({ id: catalogAudit.id }).from(catalogAudit).where(and(eq(catalogAudit.productId, s.productId), eq(catalogAudit.id, change!)))).toHaveLength(1);
  });
});

describe("P-10: vouchers", () => {
  it("uses are the orders its filter opens; sales leave out what was cancelled; a stop is taken back only while it stands", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const v = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, ...window() });
    const buy = async (n: number) => (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ buyerPhone: `08130000000${n}`, voucherCode: v.code }))).orderId;
    const [kept, dropped] = [await buy(1), await buy(2)];
    await platform.update(order).set({ status: "cancelled" }).where(eq(order.id, dropped));
    const [row] = (await sellerPromotions(s.owner)).vouchers;
    expect((await listOrders(s.owner, { voucher: v.id })).orders).toHaveLength(row!.orders);
    const [o] = await platform.select({ subtotal: order.subtotal }).from(order).where(eq(order.id, kept));
    expect(row).toMatchObject({ orders: 2, salesIdr: o!.subtotal, discountGivenIdr: 10_000 });

    await setPromotionStatus(s.owner, "voucher", v.id, "disabled");
    await setPromotionStatus(s.owner, "voucher", v.id, "active", "disabled");
    expect(await code(setPromotionStatus(s.owner, "voucher", v.id, "active", "disabled"))).toBe("conflict");
    expect((await sellerPromotions(s.owner)).vouchers[0]!.status).toBe("active");
  });

  it("the button of the promo page may lead to a page of the store, never to another site", async () => {
    const s = await makeStore("toko-a");
    const hub = (bannerCtaHref: string) => savePromoHub(s.owner, { enabled: true, title: "Promo", subtitle: "", bannerMediaId: null, bannerCtaLabel: "Lihat", bannerCtaHref, freeShipEnabled: false, freeShipThresholdIdr: 0 });
    for (const ok of ["/cara-pesan", "/produk/10001", "/kategori/baru"]) expect(await code(hub(ok))).toBe("ok");
    for (const bad of ["https://evil.example/halaman/a", "//evil.example", "/keranjang", "/tentang/../keranjang"]) expect(await code(hub(bad))).toBe("ZodError");
  });
});

describe("P-09: the order of a collection", () => {
  it("the storefront shows the saved order; products taken out go back to their place among what is there now", async () => {
    const s = await makeStore("toko-a");
    const [a, b, c, d] = [await add(s, "A"), await add(s, "B"), await add(s, "C"), await add(s, "D")];
    const input = { title: "Pilihan", slug: "pilihan", status: "published" };
    const id = await createCollection(s.owner, { ...input, productIds: [c, a, b] });
    const shown = async () => (await listPublishedProductPage(s.sf, { collection: "pilihan" }, "default")).products.map((p) => p.title);
    expect(await shown()).toEqual(["C", "A", "B"]);
    expect((await listCollections(s.owner))[0]).toMatchObject({ products: 3, firstProductId: c });
    await updateCollection(s.owner, id, { ...input, productIds: [b] });
    await updateCollection(s.owner, id, { ...input, productIds: [b, d] });
    await restoreToCollection(s.owner, id, [[a, 1], [c, 0]]);
    expect(await shown()).toEqual(["C", "A", "B", "D"]);
    await restoreToCollection(s.owner, id, [[a, 0]]); // already there
    expect((await getCollection(s.owner, id))!.productIds).toEqual([c, a, b, d]);
    const other = await makeStore("toko-b");
    expect(await code(restoreToCollection(other.owner, id, [[a, 0]]))).toBe("not_found");
    expect(await code(restoreToCollection(s.owner, id, [[other.productId, 0]]))).toBe("foreign_product");
  });
});

describe("P-16: the look of the store in one save", () => {
  it("writes theme, layout, accent and logo with one audit row; staff may not, and a refused logo changes nothing", async () => {
    const s = await makeStore("toko-a");
    const shown = { template: "minimalis", theme: "mobile", accent: "teal" };
    const { offers, look: own } = THEMES.minimalis;
    const look = { ...shown, look: Object.fromEntries([...Object.keys(offers), "parts"].map((k) => [k, own[k as keyof typeof own]])), content: NO_CONTENT };
    const actions = async () => (await platform.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.storeId, s.storeId))).map((r) => r.action).filter((x) => x.startsWith("store."));
    const before = await actions();
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await code(saveStoreTheme(await seller(staffId), look, null))).toBe("forbidden");
    expect(await code(saveStoreTheme(s.owner, look, new TextEncoder().encode("<svg/>")))).toBe("bad_type");
    expect(await getStoreSettings(s.owner)).toMatchObject({ template: "etalase", theme: "responsive", accent: "ink", logo: null });
    expect(await actions()).toEqual(before);

    expect((await saveStoreTheme(s.owner, look, await image(300, 100))).stale).toEqual([]);
    expect(await getStoreSettings(s.owner)).toMatchObject({ ...shown, logo: { version: 1 } });
    expect((await actions()).slice(before.length)).toEqual(["store.theme:minimalis/mobile/teal/logo"]);
    await saveStoreTheme(s.owner, { ...look, accent: "ink" }, null);
    expect(await getStoreSettings(s.owner)).toMatchObject({ accent: "ink", logo: { version: 1 } }); // the logo stays when none is sent
    expect((await saveStoreTheme(s.owner, look, "remove")).stale).toHaveLength(2);
    expect((await getStoreSettings(s.owner)).logo).toBeNull();
    expect((await saveStoreTheme(s.owner, look, await image(300, 100))).stale).toEqual([]);
    expect((await getStoreSettings(s.owner)).logo).toMatchObject({ version: 2 });
    expect(await code(saveStoreTheme(s.owner, shown, null))).toBe("ZodError");
  });
});
