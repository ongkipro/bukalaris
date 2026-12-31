import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { catalogAudit, order, product, variant } from "../src/schema.ts";
import { addVariant, addVariants, createProduct, getProduct, productPage, replacingDefault, setProductStatus, setProductStatuses, updateProduct, updateVariant, VARIANT_BATCH_MAX } from "../src/seller/commerce/catalog.ts";
import { checkoutTotals, placeOrder } from "../src/seller/commerce/checkout.ts";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, IMPORT_TEMPLATE, importProducts, previewProductImport } from "../src/seller/commerce/product-import.ts";
import { flashSaleItem } from "../src/promotions/schema-promotions.ts";
import { saveFlashSale, saveVoucher } from "../src/promotions/manage.ts";
import { withStore } from "../src/platform/tenant.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const window = () => ({ startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
type S = Awaited<ReturnType<typeof makeStore>>;
const v = (over: Record<string, unknown> = {}) => ({ title: "M", price: 50_000, stock: 5, weightGrams: 200, ...over });
const cart = (s: S, variantId = s.variantId) => setCartLine(s.sf, undefined, { variantId, quantity: 1 }, "add");
const priceOf = async (id: number) => (await platform.select({ price: variant.price }).from(variant).where(eq(variant.id, id)))[0]!.price;
const countProducts = async () => (await platform.select({ id: product.id }).from(product)).length;

describe("C01: nothing on sale costs Rp0", () => {
  it("a draft may hold an empty price; activating it is refused and names the variant, from the editor and from the list", async () => {
    const s = await makeStore("toko-a");
    const id = await createProduct(s.owner, { title: "Topi", variant: v({ price: "" }) });
    await addVariant(s.owner, id, v({ title: "L" }));
    expect(await code(updateProduct(s.owner, id, { title: "Topi", status: "active" }))).toBe("price_required");
    await expect(updateProduct(s.owner, id, { title: "Topi", status: "active" })).rejects.toThrow("“M”");
    expect((await setProductStatuses(s.owner, { ids: [id], status: "active" }))[0]!.refused).toContain("Rp0");
    expect((await getProduct(s.owner, id))!.status).toBe("draft");
    await updateProduct(s.owner, id, { title: "Topi baru", status: "draft" });
    await updateVariant(s.owner, (await getProduct(s.owner, id))!.variants[0]!.id, v());
    expect(await code(updateProduct(s.owner, id, { title: "Topi", status: "active" }))).toBe("ok");
  });

  it("creating an active product at Rp0 is refused and leaves nothing", async () => {
    const s = await makeStore("toko-a");
    const before = await countProducts();
    expect(await code(createProduct(s.owner, { title: "Topi", status: "active", variant: v({ price: 0 }) }))).toBe("price_required");
    expect(await countProducts()).toBe(before);
  });

  it("an active product: a variant is neither saved nor added at Rp0, one at a time or many", async () => {
    const s = await makeStore("toko-a");
    expect(await code(updateVariant(s.owner, s.variantId, v({ price: 0 })))).toBe("price_required");
    expect(await priceOf(s.variantId)).toBe(100_000);
    expect(await code(addVariant(s.owner, s.productId, v({ price: "" })))).toBe("price_required");
    expect(await code(addVariants(s.owner, s.productId, [v({ color: "Merah", price: 0 })]))).toBe("variant_row");
    expect((await getProduct(s.owner, s.productId))!.variants).toHaveLength(1);
  });

  it("an activation and a price edit at the same moment never end as an active product at Rp0", async () => {
    const s = await makeStore("toko-a");
    for (let i = 0; i < 5; i++) {
      const id = await createProduct(s.owner, { title: `P${i}`, variant: v() });
      const variantId = (await getProduct(s.owner, id))!.variants[0]!.id;
      const both = await Promise.all([code(updateProduct(s.owner, id, { title: `P${i}`, status: "active" })), code(updateVariant(s.owner, variantId, v({ price: 0 })))]);
      expect(both.filter((c) => c === "ok")).toHaveLength(1);
      expect(both.filter((c) => c === "price_required")).toHaveLength(1);
    }
  });

  it("a product that is already active at Rp0: checkout refuses it and takes no stock, the seller must price it before saving", async () => {
    const s = await makeStore("toko-a");
    const cartId = await cart(s);
    await admin.update(variant).set({ price: 0 }).where(eq(variant.id, s.variantId));
    expect(await code(placeOrder(db, cartId, buyer()))).toBe("price_missing");
    expect(await platform.select().from(order)).toHaveLength(0);
    expect((await platform.select().from(variant).where(eq(variant.id, s.variantId)))[0]!.stock).toBe(10);
    expect(await code(updateProduct(s.owner, s.productId, { title: "Baru", status: "active" }))).toBe("price_required");
    await updateVariant(s.owner, s.variantId, v());
    expect(await code(placeOrder(db, cartId, buyer()))).toBe("ok");
  });

  it("a flash price of Rp0 is refused at checkout, also when a voucher would have covered the goods anyway", async () => {
    const s = await makeStore("toko-a");
    await saveFlashSale(s.owner, { title: "Kilat", ...window(), items: [{ variantId: s.variantId, salePriceIdr: 1_000, stockCap: null }] });
    await admin.update(flashSaleItem).set({ salePriceIdr: 0 });
    const all = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 10_000, ...window() });
    const cartId = await cart(s);
    expect(await code(placeOrder(db, cartId, buyer()))).toBe("price_missing");
    expect(await code(placeOrder(db, cartId, buyer({ voucherCode: all.code })))).toBe("price_missing");
    const [line] = await withStore(db, s.storeId, (tx) => tx.select({ variantId: variant.id, productId: variant.productId, price: variant.price }).from(variant).where(eq(variant.id, s.variantId)));
    expect(await code(checkoutTotals(s.sf, [{ ...line!, productKind: "digital", quantity: 1 }], []))).toBe("price_missing"); // the page says so before the order is sent
  });

  it("a voucher that covers all goods still works: a priced product, ordered for the postage", async () => {
    const s = await makeStore("toko-a");
    const all = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 10_000, ...window() });
    const { orderId } = await placeOrder(db, await cart(s), buyer({ voucherCode: all.code }));
    const [o] = await platform.select().from(order).where(eq(order.id, orderId));
    expect(o).toMatchObject({ subtotal: 100_000, goodsDiscount: 100_000 });
    expect(o!.total).toBe(o!.shippingFee);
  });
});

describe("C07: many colours and sizes at once", () => {
  const grid = (colors: string[], sizes: string[], over: Record<string, unknown> = {}) => colors.flatMap((color) => sizes.map((size) => v({ title: `${color} / ${size}`, color, size, ...over })));
  const four = ["Hitam", "Putih", "Merah", "Biru"];
  const five = ["S", "M", "L", "XL", "XXL"];

  it("4 × 5 gives 20 variants with their history; a second run, in any spelling, gives none", async () => {
    const s = await makeStore("toko-a");
    expect(await addVariants(s.owner, s.productId, grid(four, five))).toEqual({ created: 20, skipped: 0 });
    const { variants } = (await getProduct(s.owner, s.productId))!;
    expect(variants).toHaveLength(21);
    expect(variants.at(-1)).toMatchObject({ title: "Biru / XXL", color: "Biru", size: "XXL", price: 50_000, stock: 5, weightGrams: 200, trackStock: true });
    expect((await platform.select().from(catalogAudit).where(eq(catalogAudit.productId, s.productId))).filter((a) => a.action === "variant.create")).toHaveLength(21);
    expect(await addVariants(s.owner, s.productId, grid(four.map((c) => ` ${c.toUpperCase()} `), five))).toEqual({ created: 0, skipped: 20 });
    expect((await getProduct(s.owner, s.productId))!.variants).toHaveLength(21);
  });

  it("two runs at the same moment create every pair once", async () => {
    const s = await makeStore("toko-a");
    const runs = await Promise.all([addVariants(s.owner, s.productId, grid(four, five)), addVariants(s.owner, s.productId, grid(four, five))]);
    expect(runs.reduce((n, r) => n + r.created, 0)).toBe(20);
    expect((await getProduct(s.owner, s.productId))!.variants).toHaveLength(21);
  });

  it("one bad row saves nothing and is named", async () => {
    const s = await makeStore("toko-a");
    for (const [bad, message] of [[{ price: "abc" }, "Baris 3: "], [{ weightGrams: "" }, "Baris 3: Berat"], [{ color: "", size: "" }, "Baris 3: Isi warna atau ukuran."], [{ title: "" }, "Baris 3: "]] as const) {
      const rows: Record<string, unknown>[] = grid(["Hitam"], five);
      rows[2] = { ...rows[2]!, ...bad };
      await expect(addVariants(s.owner, s.productId, rows)).rejects.toThrow(message);
    }
    expect((await getProduct(s.owner, s.productId))!.variants).toHaveLength(1);
  });

  it("is bounded, for physical products, and only for the store's own", async () => {
    const s = await makeStore("toko-a");
    const other = await makeStore("toko-b");
    await expect(addVariants(s.owner, s.productId, Array.from({ length: VARIANT_BATCH_MAX + 1 }, (_, i) => v({ color: `W${i}` })))).rejects.toThrow("Maksimal");
    const digital = await createProduct(s.owner, { title: "E-book", kind: "digital", variant: { title: "PDF", price: 1000 } });
    expect(await code(addVariants(s.owner, digital, grid(["Hitam"], ["M"])))).toBe("product_kind");
    expect(await code(addVariants(s.owner, other.productId, grid(["Hitam"], ["M"])))).toBe("not_found");
  });
});

describe("C28: sort and change the status of many", () => {
  it("sorts by name, lowest price and least stock, with unlimited stock last, over the pages", async () => {
    const s = await makeStore("toko-a", { price: 30_000, stock: 9 }); // "Kaos toko-a"
    await createProduct(s.owner, { title: "apel", variant: v({ price: 90_000, stock: 1 }) });
    await createProduct(s.owner, { title: "Zebra", variant: v({ price: 10_000, stock: 3 }) });
    await createProduct(s.owner, { title: "E-book", kind: "digital", variant: { title: "PDF", price: 20_000 } });
    const titles = async (sort: "newest" | "name" | "price" | "stock") => (await productPage(s.owner, { sort })).products.map((p) => p.title);
    expect(await titles("newest")).toEqual(["E-book", "Zebra", "apel", "Kaos toko-a"]);
    expect(await titles("name")).toEqual(["apel", "E-book", "Kaos toko-a", "Zebra"]);
    expect(await titles("price")).toEqual(["Zebra", "E-book", "Kaos toko-a", "apel"]);
    expect(await titles("stock")).toEqual(["apel", "Zebra", "Kaos toko-a", "E-book"]);
  });

  it("a product that may not go on sale keeps its reason, the others change; another store's product is untouched", async () => {
    const s = await makeStore("toko-a");
    const other = await makeStore("toko-b");
    const good = await createProduct(s.owner, { title: "Topi", variant: v() });
    const free = await createProduct(s.owner, { title: "Tanpa harga", variant: v({ price: 0 }) });
    const digital = await createProduct(s.owner, { title: "E-book", kind: "digital", variant: { title: "PDF", price: 1000 } });
    const results = await setProductStatuses(s.owner, { ids: [String(good), String(free), digital, other.productId], status: "active" });
    expect(results.map((r) => [r.title, r.refused === null])).toEqual([["Topi", true], ["Tanpa harga", false], ["E-book", false], [`Produk ${other.productId}`, false]]);
    expect((await getProduct(s.owner, good))!.status).toBe("active");
    expect((await getProduct(s.owner, free))!.status).toBe("draft");
    expect((await setProductStatuses(s.owner, { ids: [other.productId], status: "archived" }))[0]!.refused).toBe("Produk tidak ditemukan.");
    expect((await getProduct(other.owner, other.productId))!.status).toBe("active");
    // Taking back an archive: refused once the product has another status than the archive left.
    await setProductStatus(s.owner, good, "draft");
    expect(await code(setProductStatus(s.owner, good, "active", "archived"))).toBe("conflict");
    await setProductStatus(s.owner, good, "archived");
    expect(await code(setProductStatus(s.owner, good, "active", "archived"))).toBe("ok");
    await expect(setProductStatuses(s.owner, { ids: [], status: "draft" })).rejects.toThrow();
    await expect(setProductStatuses(s.owner, { ids: Array.from({ length: 26 }, (_, i) => i + 1), status: "draft" })).rejects.toThrow();
  });
});

describe("C28: database ids from 10000 on", () => {
  it("changes the ticked product, not the one whose catalog id is the same number", async () => {
    const s = await makeStore("toko-a");
    const old = await createProduct(s.owner, { title: "Lama", variant: v() });
    const row = async (id: number) => (await platform.select({ catalogId: product.catalogId, status: product.status }).from(product).where(eq(product.id, id)))[0]!;
    const { catalogId } = await row(old);
    await admin.execute(sql`select setval(pg_get_serial_sequence('product', 'id'), ${catalogId}::bigint, false)`); // every test starts from 1 again
    const id = await createProduct(s.owner, { title: "Baru", variant: v() });
    expect(String(id)).toBe(String(catalogId));
    expect(await setProductStatuses(s.owner, { ids: [id], status: "active" })).toEqual([{ id, title: "Baru", refused: null, change: expect.any(Number) }]);
    expect([(await row(id)).status, (await row(old)).status]).toEqual(["active", "draft"]);
    const next = await createProduct(s.owner, { title: "Tanpa kembaran", variant: v() }); // this number is a variant's catalog id, no product's
    expect((await setProductStatuses(s.owner, { ids: [next], status: "archived" }))[0]!.refused).toBeNull();
    expect((await row(next)).status).toBe("archived");
  });
});

describe("C29: products from a CSV file", () => {
  const head = "nama,deskripsi,varian,sku,harga,stok,berat_gram,warna,ukuran";
  const errorsOf = async (s: S, ...rows: string[]) => (await previewProductImport(s.owner, [head, ...rows].join("\n"))).rows.map((r) => r.errors);

  it("the example file imports as it is: drafts only, rows with one name are one product, nothing on sale", async () => {
    const s = await makeStore("toko-a");
    const preview = await previewProductImport(s.owner, IMPORT_TEMPLATE);
    expect(preview).toMatchObject({ error: null, products: 2, existing: [] });
    expect(preview.rows.map((r) => [r.line, r.title, r.variant, r.price, r.stock, r.errors])).toEqual([
      [2, "Kaos Polos", "Hitam / M", 75_000, 10, []],
      [3, "Kaos Polos", "Hitam / L", 80_000, 8, []],
      [4, "Gelas Keramik", "Default", 45_000, 20, []],
    ]);
    expect(await countProducts()).toBe(1); // a preview writes nothing
    expect(await importProducts(s.owner, IMPORT_TEMPLATE)).toEqual({ products: 2 });
    const { products } = await productPage(s.owner, { tab: "draft" });
    expect(products.map((p) => [p.title, p.variants, p.status])).toEqual([["Gelas Keramik", 1, "draft"], ["Kaos Polos", 2, "draft"]]);
    const shirt = (await getProduct(s.owner, products[1]!.id))!;
    expect(shirt).toMatchObject({ description: "Katun 24s", kind: "physical", slug: "kaos-polos" });
    expect(shirt.variants[1]).toMatchObject({ title: "Hitam / L", sku: "KP-HTM-L", price: 80_000, stock: 8, weightGrams: 220, color: "Hitam", size: "L" });
    expect(await platform.select().from(catalogAudit).where(eq(catalogAudit.productId, shirt.id))).toHaveLength(3);
  });

  it("never changes a product that exists: the same name is told and becomes a new draft", async () => {
    const s = await makeStore("toko-a");
    const before = await getProduct(s.owner, s.productId);
    const file = `${head}\nKAOS toko-a,Baru,M,,1,99,100,,`;
    expect((await previewProductImport(s.owner, file)).existing).toEqual(["Kaos toko-a"]);
    await importProducts(s.owner, file);
    expect(await getProduct(s.owner, s.productId)).toEqual(before);
    expect(await countProducts()).toBe(2);
  });

  it("one bad row creates nothing and is named as the spreadsheet counts it", async () => {
    const s = await makeStore("toko-a");
    const file = `${head}\n"Topi\nbaru",,,,5000,1,100,,\n\nTas,,,,,1,100,,`;
    const { rows } = await previewProductImport(s.owner, file);
    expect(rows.map((r) => [r.line, r.errors])).toEqual([[2, []], [4, ["Harga wajib diisi."]]]);
    await expect(importProducts(s.owner, file)).rejects.toThrow("Baris 4: Harga wajib diisi.");
    expect(await countProducts()).toBe(1);
  });

  it("a price is read as an Indonesian seller writes it, or refused; never a thousand times too low", async () => {
    const s = await makeStore("toko-a");
    const priced = async (typed: string) => (await previewProductImport(s.owner, `nama;harga;berat_gram\nTas;${typed};1.500`)).rows[0]!;
    for (const typed of ["75000", "75.000", "Rp75.000", "Rp 75.000"]) expect(await priced(typed), typed).toMatchObject({ price: 75_000, errors: [] });
    for (const typed of ["75,000", "75.5", "75.0000", "0.500", "-5", "7e4", "75rb"]) expect(await priced(typed), typed).toMatchObject({ price: null, errors: [expect.stringContaining(`“${typed}”`)] });
    await importProducts(s.owner, "nama;harga;berat_gram\nTas;75.000;1.500");
    const [bag] = (await productPage(s.owner, { q: "Tas" })).products;
    expect((await getProduct(s.owner, bag!.id))!.variants[0]).toMatchObject({ price: 75_000, weightGrams: 1_500 });
  });

  it("each kind of mistake has its own sentence", async () => {
    const s = await makeStore("toko-a");
    expect(await errorsOf(s, ",,,,5000,1,100,,")).toEqual([["Judul wajib diisi."]]);
    expect(await errorsOf(s, "Tas,,,,5000,1,,,")).toEqual([["Berat wajib diisi (gram) untuk produk fisik."]]);
    expect(await errorsOf(s, "Tas,Kulit, asli,,1001,5000,75,100,,")).toEqual([[expect.stringContaining("melebihi jumlah kolom")]]); // the SKU 1001 would become the price
    expect(await errorsOf(s, "Tas,,,,5000,1,100,,", "tas,,,,6000,1,100,,")).toEqual([[], [expect.stringContaining("Sama dengan baris 2")]]);
    expect(await errorsOf(s, `Tas,,,${"X".repeat(65)},5000,1,100,,`)).toEqual([["SKU: Maksimal 64 karakter."]]);
  });

  it("the file itself is bounded and must be readable", async () => {
    const s = await makeStore("toko-a");
    const row = "Tas,,V,,5000,1,100,,";
    const refusal = async (text: string) => {
      const { error } = await previewProductImport(s.owner, text);
      expect(await code(importProducts(s.owner, text))).toBe("import_file");
      return error;
    };
    expect(await refusal("")).toContain("Kolom");
    expect(await refusal(head)).toContain("Belum ada produk");
    expect(await refusal(`nama,harga\nTas,1`)).toContain("berat_gram");
    expect(await refusal(`${head},gambar\n${row},x`)).toContain("gambar");
    expect(await refusal(`${head}\n"Tas,,,,5000`)).toContain("tanda kutip");
    expect(await refusal(`${head}\nTas\u0000${row}`)).toContain("UTF-8");
    expect(await refusal([head, ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `Tas ${i},,,,5000,1,100,,`)].join("\n"))).toContain("Maksimal 200 baris");
    expect(await refusal(`${head}\n${"x".repeat(IMPORT_MAX_BYTES)}`)).toContain("KB");
    expect(await countProducts()).toBe(1);
    expect(await importProducts(s.owner, [head, ...Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `Tas ${i},,,,5000,1,100,,`)].join("\n"))).toEqual({ products: IMPORT_MAX_ROWS });
  });

  it("a store whose subscription lapsed can only read: none of these writes runs", async () => {
    const s = await makeStore("toko-a");
    const reader = { ...s.owner, billing: { ...s.owner.billing, writable: false } };
    for (const p of [addVariants(reader, s.productId, [v({ color: "Merah" })]), setProductStatuses(reader, { ids: [s.productId], status: "draft" }), previewProductImport(reader, IMPORT_TEMPLATE), importProducts(reader, IMPORT_TEMPLATE)]) expect(await code(p)).toBe("billing_read_only");
    expect(await countProducts()).toBe(1);
  });
});

describe("SELLUI-2: the first colours and sizes replace the variant a new product starts with", () => {
  const plain = (s: S, title: string) => createProduct(s.owner, { title: "Kaos", status: "active", variant: v({ title }) });
  const add = (s: S, id: number) => async () => (await addVariants(s.owner, id, [v({ title: "Hitam / M", color: "Hitam", size: "M" })])).created > 0;
  const shown = async (s: S, id: number) => (await getProduct(s.owner, id))!.variants.filter((x) => !x.hidden).map((x) => x.title);

  it("hides an unused Default once a variant was really made, and leaves a renamed one", async () => {
    const s = await makeStore("toko-a");
    const id = await plain(s, "Default");
    expect(await replacingDefault(s.owner, id, async () => false)).toBeNull();
    expect(await shown(s, id)).toEqual(["Default"]);
    expect(await replacingDefault(s.owner, id, add(s, id))).toBe("hidden");
    expect(await shown(s, id)).toEqual(["Hitam / M"]);
    const named = await plain(s, "Isi 3");
    expect(await replacingDefault(s.owner, named, add(s, named))).toBeNull();
    expect(await shown(s, named)).toEqual(["Isi 3", "Hitam / M"]);
  });

  it("keeps a Default that a running flash sale sells, and says so; another store's product is not read", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const id = await plain(s, "Default");
    await saveFlashSale(s.owner, { title: "Kilat", ...window(), items: [{ variantId: (await getProduct(s.owner, id))!.variants[0]!.id, salePriceIdr: 1_000, stockCap: null }] });
    expect(await replacingDefault(other.owner, id, async () => true)).toBeNull();
    expect(await replacingDefault(s.owner, id, add(s, id))).toBe("in_flash_sale");
    expect(await shown(s, id)).toEqual(["Default", "Hitam / M"]);
  });
});
