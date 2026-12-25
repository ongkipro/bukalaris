import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addVariant as addVariantSvc, createProduct, updateVariant } from "../src/seller/commerce/catalog.ts";
import { feedItems, renderGoogleRss, renderMetaCsv } from "../src/storefront/feeds.ts";
import { catalogAudit, media, product, productTaxonomy, variant } from "../src/schema.ts";
import { parseTaxonomy, TAXONOMY_FILE, taxonomySeedSql } from "../src/seller/commerce/taxonomy-seed.ts";
import { gtinRestricted, gtinValid, searchTaxonomy, suggestGoogleCategory, suggestGoogleCategoryId, SUGGESTER_CATEGORY_IDS, updateProductFeedAttributes } from "../src/seller/commerce/taxonomy.ts";
import { admin, makeStore, platform } from "./helpers.ts";

// T-44 (PR-24, DATA-8, UX-10): Google Product Taxonomy reference table, deterministic Indonesian suggester, product feed attributes.

process.env.BETTER_AUTH_URL = "http://localhost:3280";
delete process.env.STORE_ROOT_DOMAIN;

const fileText = readFileSync(TAXONOMY_FILE, "utf8");
const rowVersions = async () =>
  (await admin.execute<{ id: number; v: string }>(sql`select id, xmin::text as v from product_taxonomy order by id`)).map((r) => `${r.id}:${r.v}`);

describe("taxonomy seed", () => {
  it("migration 0033 carries the seed built from the committed file, and the table holds every row of it", async () => {
    const migration = readFileSync(new URL("../drizzle/0033_t44_product_taxonomy.sql", import.meta.url), "utf8");
    expect(migration.trimEnd().endsWith(taxonomySeedSql(fileText))).toBe(true);
    const { version, rows } = parseTaxonomy(fileText);
    expect(version).toBe("2021-09-21");
    const [{ n }] = (await admin.execute<{ n: number }>(sql`select count(*)::int as n from product_taxonomy`)) as unknown as [{ n: number }];
    expect(n).toBe(rows.length);
    const [dresses] = await admin.select().from(productTaxonomy).where(eq(productTaxonomy.id, 2271));
    expect(dresses).toEqual({ id: 2271, path: "Apparel & Accessories > Clothing > Dresses", name: "Dresses", parentId: 1604, isLeaf: true });
    const [clothing] = await admin.select().from(productTaxonomy).where(eq(productTaxonomy.id, 1604));
    expect(clothing).toMatchObject({ path: "Apparel & Accessories > Clothing", parentId: 166, isLeaf: false });
  });

  it("is idempotent: a second run changes no row; a refresh that renames a category keeps its id and the products that use it", async () => {
    const a = await makeStore("toko-a");
    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: "2271" });
    const before = await rowVersions();
    await admin.execute(sql.raw(taxonomySeedSql(fileText)));
    expect(await rowVersions()).toEqual(before);

    const renamed = fileText.replace("2271 - Apparel & Accessories > Clothing > Dresses", "2271 - Apparel & Accessories > Clothing > Dresses & Gowns");
    try {
      await admin.execute(sql.raw(taxonomySeedSql(renamed)));
      const after = await rowVersions();
      expect(after.filter((v, i) => v !== before[i])).toEqual([after.find((v) => v.startsWith("2271:"))]);
      const [p] = await platform.select({ id: product.googleCategoryId }).from(product).where(eq(product.id, a.productId));
      expect(p!.id).toBe(2271);
    } finally {
      await admin.execute(sql.raw(taxonomySeedSql(fileText)));
    }
    const [restored] = await admin.select({ path: productTaxonomy.path }).from(productTaxonomy).where(eq(productTaxonomy.id, 2271));
    expect(restored!.path).toBe("Apparel & Accessories > Clothing > Dresses");
  });

  it("the app role may read the taxonomy but not write it", async () => {
    const a = await makeStore("toko-a");
    expect((await searchTaxonomy(a.owner, "2271")).map((r) => r.id)).toEqual([2271]);
    await expect(a.owner.exec.execute(sql`update product_taxonomy set name = 'x' where id = 2271`)).rejects.toMatchObject({ cause: { code: "42501" } }); // permission denied
    await expect(a.owner.exec.execute(sql`insert into product_taxonomy (id, path, name, is_leaf) values (999999999, 'x', 'x', true)`)).rejects.toMatchObject({ cause: { code: "42501" } }); // permission denied
  });
});

describe("suggester", () => {
  // Committed fixture: Indonesian titles and the exact Google id expected (null = no confident match, never a guess).
  const FIXTURES: ReadonlyArray<readonly [string, number | null]> = [
    ["Kaos Polos Cotton Combed 30s Hitam", 212],
    ["Kemeja Batik Pria Lengan Panjang", 212],
    ["Kaos Kaki Sport Anti Bau (3 pasang)", 209],
    ["Celana Pendek Pantai Pria", 207],
    ["Celana Jeans Slim Fit", 204],
    ["Gamis Syari Wanita Busui", 2271],
    ["Rok Plisket Premium", 1581],
    ["Jaket Bomber Waterproof", 5598],
    ["Sepatu Sneakers Anak Lampu LED", 187],
    ["Sandal Jepit Karet", 187],
    ["Tas Ransel Laptop 15 inch", 100],
    ["Tas Selempang Kulit Wanita", 3032],
    ["Dompet Kartu Minimalis", 2668],
    ["Jam Tangan Digital Anti Air", 201],
    ["Jam Dinding Minimalis 30cm", 3890],
    ["Kalung Titanium Liontin Huruf", 196],
    ["Case HP Samsung A54 Bening", 2353],
    ["Charger Fast Charging 33W Type-C", 505295],
    ["Earphone Bluetooth TWS Bass", 505771],
    ["Mouse Wireless Silent Click", 304],
    ["Serum Wajah Niacinamide 10%", 567],
    ["Sabun Muka Untuk Kulit Berminyak", 2526],
    ["Sunscreen SPF 50 PA++++", 2844],
    ["Masker Wajah Clay Organik", 6262],
    ["Parfum Pria Tahan Lama 50ml", 479],
    ["Kopi Arabika Gayo 250 gr", 1868],
    ["Mug Kopi Keramik Custom Nama", 2169],
    ["Teh Hijau Celup Isi 25", 2073],
    ["Keripik Singkong Pedas Daun Jeruk", 2392],
    ["Sambal Bawang Botol 150 ml", 4614],
    ["Madu Hutan Asli 500 gr", 4947],
    ["Kue Kering Nastar Lebaran", 2229],
    ["Beras Pandan Wangi 5 kg", 4682],
    ["Tumbler Stainless 500ml", 3809],
    ["Wajan Anti Lengket 24 cm", 662],
    ["Sarung Bantal Motif Bunga", 2927],
    ["Bantal Tidur Dacron", 2700],
    ["Lampu Meja Belajar LED", 4636],
    ["Meja Lipat Laptop Kayu", 6392],
    ["Boneka Beruang Jumbo", 1257],
    ["Buku Tulis Isi 58 Lembar", 961],
    ["Novel Fiksi Remaja", 784],
    ["Makanan Kucing Dry Food 1 kg", 3367],
    ["Gitar Akustik Pemula", 80],
    ["Ünïcödé KAOS—Oversize!!", 212],
    // No confident match: ambiguous words and unknown goods return nothing.
    ["Tas Kanvas Serbaguna", null],
    ["Sabun Herbal Sereh", null],
    ["Masker Kain 3 Ply", null],
    ["HP Pavilion 14", null],
    ["Lampu Bohlam 12 Watt", null],
    ["Hijab Segi Empat Voal", null],
    ["Paket Hampers Lebaran", null],
    ["", null],
  ];

  it.each(FIXTURES)("%s → %s", (title, expected) => {
    expect(suggestGoogleCategoryId(title)).toBe(expected);
  });

  it("every category the suggester can return exists in the seeded taxonomy", async () => {
    const ids = (await admin.select({ id: productTaxonomy.id }).from(productTaxonomy)).map((r) => r.id);
    const have = new Set(ids);
    expect(SUGGESTER_CATEGORY_IDS.filter((id) => !have.has(id))).toEqual([]);
  });

  it("returns the path with the id", async () => {
    const a = await makeStore("toko-a");
    expect(await suggestGoogleCategory(a.owner, "Gamis Syari")).toEqual({ id: 2271, path: "Apparel & Accessories > Clothing > Dresses", isLeaf: true });
    expect(await suggestGoogleCategory(a.owner, "Paket Hampers")).toBeNull();
  });
});

describe("search", () => {
  it("matches every word of the path, shortest first; LIKE wildcards are literal; an id finds its row", async () => {
    const a = await makeStore("toko-a");
    const hits = await searchTaxonomy(a.owner, "clothing dresses");
    expect(hits[0]).toEqual({ id: 2271, path: "Apparel & Accessories > Clothing > Dresses", isLeaf: true });
    expect(hits.every((h) => /clothing/i.test(h.path) && /dresses/i.test(h.path))).toBe(true);
    expect(await searchTaxonomy(a.owner, "%")).toEqual([]);
    expect(await searchTaxonomy(a.owner, "_")).toEqual([]);
    expect(await searchTaxonomy(a.owner, "   ")).toEqual([]);
    expect((await searchTaxonomy(a.owner, "shoes", 500)).length).toBeLessThanOrEqual(50);
  });
});

describe("product feed attributes", () => {
  it("GTIN check digit (GS1) over 8, 12, 13 and 14 digits", () => {
    expect(["96385074", "036000291452", "4006381333931", "10614141000415"].map(gtinValid)).toEqual([true, true, true, true]);
    expect(["96385075", "036000291453", "4006381333932", "10614141000416", "1234567", "12345678901", "abcdefgh"].map(gtinValid)).toEqual([false, false, false, false, false, false, false]);
    // Google's restricted (02, 04, 2) and coupon (05, 98, 99) ranges, read in the GTIN-13 form; every fixture has a valid check digit.
    const restricted = ["2001234567893", "200123456788", "400123456782", "500123456789", "9812345678902", "9901234567899", "12001234567890", "20012342", "04123453"];
    expect(restricted.every(gtinValid)).toBe(true);
    expect(restricted.map(gtinRestricted)).toEqual(restricted.map(() => true));
    // A real UPC whose digits start with 02 is GS1 prefix 002 (US), not a restricted number.
    expect(["96385074", "036000291452", "4006381333931", "10614141000415", "020000000015", "899123456784"].map(gtinRestricted)).toEqual([false, false, false, false, false, false]);
  });

  it("stores the category with the path read from the taxonomy, normalises the GTIN, audits the change and clears with blanks", async () => {
    const a = await makeStore("toko-a");
    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: "212", brand: " Merek A ", gtin: "4006-3813 33931", mpn: "KA-01", gender: "unisex", ageGroup: "adult" });
    const [p] = await platform.select().from(product).where(eq(product.id, a.productId));
    expect(p).toMatchObject({ googleCategoryId: 212, googleCategoryPath: "Apparel & Accessories > Clothing > Shirts & Tops", brand: "Merek A", gtin: "4006381333931", mpn: "KA-01", gender: "unisex", ageGroup: "adult" });
    const audits = await platform.select().from(catalogAudit).where(and(eq(catalogAudit.productId, a.productId), eq(catalogAudit.action, "product.update")));
    expect(audits.at(-1)!.after).toMatchObject({ googleCategoryId: 212, gtin: "4006381333931" });

    // Saving the same values again writes no audit row.
    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: 212, brand: "Merek A", gtin: "4006381333931", mpn: "KA-01", gender: "unisex", ageGroup: "adult" });
    expect(await platform.select().from(catalogAudit).where(and(eq(catalogAudit.productId, a.productId), eq(catalogAudit.action, "product.update")))).toHaveLength(audits.length);

    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: "", brand: "", gtin: "", mpn: "", gender: "", ageGroup: "" });
    const [cleared] = await platform.select().from(product).where(eq(product.id, a.productId));
    expect(cleared).toMatchObject({ googleCategoryId: null, googleCategoryPath: null, brand: null, gtin: null, mpn: null, gender: null, ageGroup: null });
  });

  it("refuses an unknown category, a bad GTIN, an unknown gender and another store's product", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const base = { googleCategoryId: "", brand: "", gtin: "", mpn: "", gender: "", ageGroup: "" };
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, googleCategoryId: "999999999" })).rejects.toMatchObject({ code: "unknown_category" });
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, gtin: "4006381333932" })).rejects.toThrow(/digit pemeriksa/);
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, gtin: "200-123456788" })).rejects.toThrow(/rentang pemakaian internal toko atau kupon/);
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, gender: "pria" })).rejects.toThrow();
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, googleCategoryId: "1e3" })).rejects.toThrow(/Kategori Google tidak valid/);
    await expect(updateProductFeedAttributes(a.owner, b.productId, { ...base, brand: "X" })).rejects.toMatchObject({ code: "not_found" });
    // The path is never taken from the caller.
    await expect(updateProductFeedAttributes(a.owner, a.productId, { ...base, googleCategoryPath: "Fake > Path" })).rejects.toThrow();
  });

  it("variant colour and size: saved, blank clears, omitted keeps", async () => {
    const a = await makeStore("toko-a");
    const vid = await addVariantSvc(a.owner, a.productId, { title: "Merah L", price: 1000, stock: 1, weightGrams: 100, color: "Merah", size: "L" });
    await updateVariant(a.owner, vid, { title: "Merah L", price: 1000, weightGrams: 100 });
    let [v] = await platform.select().from(variant).where(eq(variant.id, vid));
    expect(v).toMatchObject({ color: "Merah", size: "L" });
    await updateVariant(a.owner, vid, { title: "Merah L", price: 1000, weightGrams: 100, color: " ", size: "XL" });
    [v] = await platform.select().from(variant).where(eq(variant.id, vid));
    expect(v).toMatchObject({ color: null, size: "XL" });

    // A digital product's variants never keep a colour or size (feeds never list them).
    const digital = await createProduct(a.owner, { title: "E-book", kind: "digital", variant: { title: "PDF", price: 1000, color: "Merah", size: "L" } });
    const [dv] = await platform.select().from(variant).where(eq(variant.productId, digital));
    expect(dv).toMatchObject({ color: null, size: null });
    await updateVariant(a.owner, dv!.id, { title: "PDF", price: 1000, color: "Biru" });
    expect((await platform.select().from(variant).where(eq(variant.id, dv!.id)))[0]).toMatchObject({ color: null });
  });

  it("feeds: google_product_category, GTIN/MPN, colour/size, gender/age group, own brand; identifier_exists = no only without GTIN and MPN", async () => {
    const a = await makeStore("toko-a");
    await platform.insert(media).values({ storeId: a.storeId, productId: a.productId, position: 0, alt: "", mime: "image/jpeg", width: 800, height: 800, bytes: 1000 });
    await platform.update(product).set({ status: "active" }).where(eq(product.id, a.productId));
    await platform.update(variant).set({ color: "Merah/Hitam", size: "L" }).where(eq(variant.productId, a.productId));

    let [i] = (await feedItems(a.sf)).items;
    expect(i).toMatchObject({ googleCategoryId: null, gtin: null, mpn: null, identifierExists: false, brand: "Toko toko-a" });
    let xml = renderGoogleRss([i!], { storeName: "A", link: "https://toko-a.example" });
    expect(xml).toContain("<g:identifier_exists>no</g:identifier_exists>");
    expect(xml).toContain("<g:color>Merah/Hitam</g:color>");
    expect(xml).toContain("<g:size>L</g:size>");
    expect(xml).not.toContain("<g:google_product_category>");
    expect(xml).not.toContain("<g:gtin>");

    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: "212", brand: "Merek A", gtin: "", mpn: "KA-01", gender: "female", ageGroup: "kids" });
    [i] = (await feedItems(a.sf)).items;
    expect(i).toMatchObject({ googleCategoryId: 212, mpn: "KA-01", identifierExists: true, brand: "Merek A", gender: "female", ageGroup: "kids" });
    xml = renderGoogleRss([i!], { storeName: "A", link: "https://toko-a.example" });
    expect(xml).toContain("<g:google_product_category>212</g:google_product_category>");
    expect(xml).toContain("<g:mpn>KA-01</g:mpn>");
    expect(xml).toContain("<g:brand>Merek A</g:brand>");
    expect(xml).toContain("<g:gender>female</g:gender>");
    expect(xml).toContain("<g:age_group>kids</g:age_group>");
    expect(xml).not.toContain("<g:identifier_exists>");
    const csv = renderMetaCsv([i!]);
    expect(csv.split("\r\n")[1]).toContain(`"Merek A","212","","KA-01","","Merah/Hitam","L","female","kids"`);

    await updateProductFeedAttributes(a.owner, a.productId, { googleCategoryId: "212", brand: "", gtin: "4006381333931", mpn: "", gender: "", ageGroup: "" });
    [i] = (await feedItems(a.sf)).items;
    expect(i).toMatchObject({ gtin: "4006381333931", identifierExists: true, brand: "Toko toko-a" });
    expect(renderGoogleRss([i!], { storeName: "A", link: "https://toko-a.example" })).toContain("<g:gtin>4006381333931</g:gtin>");
  });
});
