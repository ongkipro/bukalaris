import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { freeSlug, PAGE_STARTERS } from "../src/storefront/page-starters.ts";
import { maskEmail } from "../src/ops/accounts-governance.ts";
import { addVariant, createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import type { SellerScope, StorefrontScope } from "../src/platform/scoped.ts";
import {
  addProductMedia,
  coverImages,
  createCollection,
  createPage,
  createStoreForOwnerEmail,
  getCollection,
  getPage,
  getPublicMedia,
  getPublishedCollection,
  getPublishedPage,
  getStoreDetail,
  getStorefrontStore,
  listCollections,
  listPages,
  listProductMedia,
  publishedProductImages,
  removeProductMedia,
  listPublishedProductPage,
  PRODUCT_SORTS,
  type ProductSort,
  searchPublishedProducts,
  toProductSort,
  sniffImage,
  updateCollection,
  updateMediaAlt,
  discardPageDraft,
  listPublishedPages,
  unpublishPage,
  updatePage,
  updateStoreSettings,
  validateImage,
} from "../src/storefront/content.ts";
import { NO_CONTENT, THEMES } from "../src/storefront/theme.ts";
import { mediaFileKeys } from "../src/storefront/media-variants.ts";
import { collection, collectionProduct, media, membership, page, product, user } from "../src/schema.ts";
import { admin, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image } from "./images.ts";

// Header-only fixtures: sniffing reads dimensions from the first bytes, never the extension.
const png = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};
const jpeg = (w: number, h: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webp = (w: number, h: number) => {
  const b = new Uint8Array(30);
  b.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  b.set([..."WEBPVP8 "].map((c) => c.charCodeAt(0)), 8);
  b[26] = w & 255; b[27] = w >> 8; b[28] = h & 255; b[29] = h >> 8;
  return b;
};

describe("content: upload validation (SEC-8)", () => {
  it("sniffs jpg/png/webp and reads dimensions from the header", () => {
    expect(sniffImage(png(640, 480))).toEqual({ mime: "image/png", width: 640, height: 480 });
    expect(sniffImage(jpeg(300, 200))).toEqual({ mime: "image/jpeg", width: 300, height: 200 });
    expect(sniffImage(webp(1024, 768))).toEqual({ mime: "image/webp", width: 1024, height: 768 });
  });

  it("rejects non-images, empty, oversized and absurd dimensions regardless of file name", () => {
    expect(sniffImage(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffImage(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(() => validateImage(new Uint8Array(0))).toThrow(expect.objectContaining({ code: "empty_file" }));
    expect(() => validateImage(new TextEncoder().encode("%PDF-1.4 fake.jpg"))).toThrow(expect.objectContaining({ code: "bad_type" }));
    expect(() => validateImage(new Uint8Array(5 * 1024 * 1024 + 1))).toThrow(expect.objectContaining({ code: "too_large" }));
    expect(() => validateImage(png(20_000, 10))).toThrow(expect.objectContaining({ code: "bad_dims" }));
    expect(() => validateImage(png(0, 10))).toThrow(expect.objectContaining({ code: "bad_dims" }));
  });
});

describe("content: store settings and theme (SC-10/11, PR-8)", () => {
  it("owner updates settings; staff is denied; storefront sees the theme", async () => {
    const a = await makeStore("toko-a");
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId);
    await expect(updateStoreSettings(staff, { name: "X", theme: "mobile" })).rejects.toMatchObject({ code: "forbidden" });

    await updateStoreSettings(a.owner, { name: "Toko Ayu", description: "Kaos lokal.", whatsapp: "0812-3456-7890", theme: "mobile" });
    expect(await getStorefrontStore(a.sf)).toEqual({ publicAddress: null, publicCity: null, publicEmail: null, instagram: null, tiktok: null, description: "Kaos lokal.", whatsapp: "6281234567890", theme: "mobile", template: "etalase", look: THEMES.etalase.look, content: NO_CONTENT, accent: "ink", logo: null, closedUntil: null, closedMessage: null });
    await expect(updateStoreSettings(a.owner, { name: "Toko Ayu", whatsapp: "+1 555 0100", theme: "mobile" })).rejects.toThrow(/WhatsApp/);
    await expect(updateStoreSettings(a.owner, { name: "Toko Ayu", theme: "neon" })).rejects.toThrow();
  });

  it("settings of another store are untouched", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    await updateStoreSettings(a.owner, { name: "Renamed A", theme: "mobile" });
    expect(await getStorefrontStore(b.sf)).toMatchObject({ theme: "responsive" });
  });
});

describe("content: collections (SC-05/06, SF-02)", () => {
  it("membership cannot reference a foreign product (service and database)", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    await expect(
      createCollection(a.owner, { title: "Best", slug: "best", status: "published", productIds: [a.productId, b.productId] }),
    ).rejects.toMatchObject({ code: "foreign_product" });
    const id = await createCollection(a.owner, { title: "Best", slug: "best", status: "published", productIds: [a.productId] });
    await expect(
      platform.insert(collectionProduct).values({ collectionId: id, storeId: a.storeId, productId: b.productId, position: 9 }),
    ).rejects.toMatchObject({ cause: { constraint_name: "collection_product_product_fk" } });
    await expect(
      platform.insert(collectionProduct).values({ collectionId: id, storeId: b.storeId, productId: b.productId, position: 9 }),
    ).rejects.toMatchObject({ cause: { constraint_name: "collection_product_collection_fk" } });
  });

  it("cross-store read/write is denied and storefront shows only published, active members in order", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const id = await createCollection(a.owner, { title: "Pilihan", slug: "pilihan", productIds: [a.productId] });
    expect(await getCollection(b.owner, id)).toBeNull();
    expect((await listCollections(b.owner)).length).toBe(0);
    await expect(updateCollection(b.owner, id, { title: "hijack", slug: "pilihan" })).rejects.toMatchObject({ code: "not_found" });
    await expect(createCollection(a.owner, { title: "Dup", slug: "pilihan" })).rejects.toMatchObject({ code: "slug_taken" });

    expect(await getPublishedCollection(a.sf, "pilihan")).toBeNull(); // draft
    await updateCollection(a.owner, id, { title: "Pilihan", slug: "pilihan", status: "published", productIds: [a.productId] });
    expect(await getPublishedCollection(b.sf, "pilihan")).toBeNull(); // other store
    expect(await getPublishedCollection(a.sf, "pilihan")).toMatchObject({ id, title: "Pilihan", slug: "pilihan" });
    const shown = await listPublishedProductPage(a.sf, { collection: "pilihan" }, "default");
    expect(shown.products.map((p) => p.id)).toEqual([a.productId]);
    expect(shown.products[0]?.minPrice).toBe(100_000);
    await updateProduct(a.owner, a.productId, { title: "Kaos toko-a", status: "draft" });
    expect((await listPublishedProductPage(a.sf, { collection: "pilihan" }, "default")).products).toEqual([]);
  });
});

describe("content: an address from the title (SELLUI-10)", () => {
  it("is made when left empty, avoids a taken and a reserved one, and a typed one is kept as typed", async () => {
    const a = await makeStore("toko-a");
    const slugs = async (id: number, of: typeof page | typeof collection) => (await platform.select({ slug: of.slug }).from(of).where(eq(of.id, id)))[0]!.slug;
    const coll = async (title: string, slug = "") => slugs(await createCollection(a.owner, { title, slug }), collection);
    const pg = async (title: string, slug = "") => slugs(await createPage(a.owner, { title, slug, body: "x" }), page);
    expect([await coll("Kaos Pria"), await coll("Kaos Pria"), await coll("Lain", "pilihan"), await coll("👕")]).toEqual(["kaos-pria", "kaos-pria-2", "pilihan", "koleksi"]);
    expect([await pg("Cara Pesan"), await pg("Cara Pesan"), await pg("👕")]).toEqual(["cara-pesan", "cara-pesan-2", "halaman"]);
    expect(await pg("Cart")).toBe("cart-2");
    await expect(createCollection(a.owner, { title: "", slug: "" })).rejects.toThrow(ZodError);
    await expect(createCollection(a.owner, { title: "Kaos", slug: "kaos baru" })).rejects.toThrow("Alamat link hanya huruf kecil"); // the words of the field, not "slug"
    await expect(updateProduct(a.owner, a.productId, { title: "Kaos", slug: "123" })).rejects.toThrow("Alamat link tidak boleh angka saja");
  });
});

describe("content: CMS pages (SC-07/08, SF-05)", () => {
  it("rejects reserved and invalid slugs", async () => {
    const a = await makeStore("toko-a");
    for (const s of ["products", "cart", "checkout", "search", "collections", "admin", "Produk Baru"]) {
      await expect(createPage(a.owner, { title: "x", slug: s })).rejects.toThrow();
    }
  });

  it("unpublished pages are hidden and other stores cannot read or edit", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const id = await createPage(a.owner, { title: "Tentang", slug: "tentang", body: "# Halo\n\nKami **lokal**." });
    expect(await getPublishedPage(a.sf, "tentang")).toBeNull();
    expect(await getPage(b.owner, id)).toBeNull();
    expect(await listPages(b.owner)).toEqual([]);
    await expect(updatePage(b.owner, id, { title: "hijack", slug: "tentang" })).rejects.toMatchObject({ code: "not_found" });
    await updatePage(a.owner, id, { title: "Tentang", slug: "tentang", body: "Isi", intent: "publish" });
    expect(await getPublishedPage(a.sf, "tentang")).toMatchObject({ title: "Tentang", body: "Isi" });
    expect(await getPublishedPage(b.sf, "tentang")).toBeNull();
    await expect(discardPageDraft(b.owner, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(unpublishPage(b.owner, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(createPage(a.owner, { title: "Dup", slug: "tentang" })).rejects.toMatchObject({ code: "slug_taken" });
  });

  it("keeps the live page while a draft is edited, publishes, discards and unpublishes it, and refuses a stale save (D-48)", async () => {
    const a = await makeStore("toko-a");
    const id = await createPage(a.owner, { title: "Cara pesan", slug: "cara-pesan", body: "Versi 1", status: "published" });
    const live = async () => (await getPublishedPage(a.sf, "cara-pesan"))?.body ?? null;
    const nav = async () => (await listPublishedPages(a.sf)).map((p) => p.title);
    expect(await live()).toBe("Versi 1");
    expect((await getPage(a.owner, id))?.draftAhead).toBe(false);

    // A draft save changes nothing the buyer sees (title in the navigation included).
    const opened = (await getPage(a.owner, id))!.updatedAt.toISOString();
    await updatePage(a.owner, id, { title: "Cara pesan baru", slug: "cara-pesan", body: "Versi 2 (draf)" }, { expectedUpdatedAt: opened });
    expect(await live()).toBe("Versi 1");
    expect(await nav()).toEqual(["Cara pesan"]);
    expect(await getPage(a.owner, id)).toMatchObject({ title: "Cara pesan baru", body: "Versi 2 (draf)", status: "published", draftAhead: true });
    expect((await listPages(a.owner))[0]).toMatchObject({ id, draftAhead: true });

    // The tab opened before that save is stale: refused, nothing changes.
    await expect(updatePage(a.owner, id, { title: "Lama", slug: "cara-pesan", body: "Timpa", intent: "publish" }, { expectedUpdatedAt: opened })).rejects.toMatchObject({ code: "stale_edit" });
    await expect(updatePage(a.owner, id, { title: "Lama", slug: "cara-pesan", body: "Timpa" }, { expectedUpdatedAt: "bukan-tanggal" })).rejects.toMatchObject({ code: "stale_edit" });
    expect(await live()).toBe("Versi 1");
    expect((await getPage(a.owner, id))?.body).toBe("Versi 2 (draf)");

    // Discard: the draft returns to the live snapshot.
    await discardPageDraft(a.owner, id);
    expect(await getPage(a.owner, id)).toMatchObject({ title: "Cara pesan", body: "Versi 1", draftAhead: false });

    // Publish: the draft becomes live.
    await updatePage(a.owner, id, { title: "Cara pesan", slug: "cara-pesan", body: "Versi 3", intent: "publish" });
    expect(await live()).toBe("Versi 3");
    expect((await getPage(a.owner, id))?.draftAhead).toBe(false);

    // Unpublish while a half-written draft is ahead: off the storefront and the navigation, but the last published version is
    // kept (review P2), so the seller can still throw the draft away and publish the old text again.
    await updatePage(a.owner, id, { title: "Cara pesan", slug: "cara-pesan", body: "Versi 4 (setengah jadi)" });
    await unpublishPage(a.owner, id);
    expect(await live()).toBeNull();
    expect(await nav()).toEqual([]);
    expect(await getPage(a.owner, id)).toMatchObject({ status: "draft", body: "Versi 4 (setengah jadi)", publishedBody: "Versi 3", draftAhead: true });
    await discardPageDraft(a.owner, id);
    expect(await getPage(a.owner, id)).toMatchObject({ status: "draft", body: "Versi 3", draftAhead: false });
    expect(await live()).toBeNull(); // discarding never republishes
    await updatePage(a.owner, id, { title: "Cara pesan", slug: "cara-pesan", body: "Versi 3", intent: "publish" });
    expect(await live()).toBe("Versi 3");

    // A page that was never published has nothing to return to; the database refuses a published row without a snapshot;
    // the old `status` edit field is gone.
    const fresh = await createPage(a.owner, { title: "Baru", slug: "baru", body: "x" });
    await expect(discardPageDraft(a.owner, fresh)).rejects.toMatchObject({ code: "not_published" });
    await expect(platform.update(page).set({ status: "published" }).where(eq(page.id, fresh))).rejects.toMatchObject({ cause: { constraint_name: "page_published_snapshot_chk" } });
    await expect(updatePage(a.owner, id, { title: "x", slug: "cara-pesan", status: "published" })).rejects.toBeInstanceOf(ZodError);
  });
});

describe("content: product media", () => {
  it("validates bytes, orders images, scopes reads and denies foreign access", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    await expect(addProductMedia(a.owner, a.productId, new TextEncoder().encode("nope"), "")).rejects.toMatchObject({ code: "bad_type" });
    await expect(addProductMedia(a.owner, b.productId, png(10, 10), "")).rejects.toMatchObject({ code: "not_found" });
    await expect(
      platform.insert(media).values({ storeId: a.storeId, productId: b.productId, position: 0, mime: "image/png", width: 1, height: 1, bytes: 1 }),
    ).rejects.toMatchObject({ cause: { constraint_name: "media_product_fk" } });

    const first = await addProductMedia(a.owner, a.productId, await image(800, 600, "png"), "Tampak depan");
    const second = await addProductMedia(a.owner, a.productId, await image(640, 640, "jpeg"), "");
    expect(first.keys).toEqual([320, 640, 800].map((w) => `${a.storeId}/${first.id}-${w}.webp`).concat(`${a.storeId}/${first.id}-800.jpg`));
    expect((await listProductMedia(a.owner, a.productId)).map((m) => m.id)).toEqual([first.id, second.id]);
    expect((await coverImages(a.sf, [a.productId])).get(a.productId)?.alt).toBe("Tampak depan");
    expect((await publishedProductImages(a.sf, a.productId)).length).toBe(2);

    expect(await listProductMedia(b.owner, a.productId)).toEqual([]);
    await expect(updateMediaAlt(b.owner, first.id, "hijack")).rejects.toMatchObject({ code: "not_found" });
    await expect(removeProductMedia(b.owner, first.id)).rejects.toMatchObject({ code: "not_found" });
    expect(await getPublicMedia(b.sf, first.id)).toBeNull();
    expect(await getPublicMedia(a.sf, first.id)).toEqual({ id: first.id, storeId: a.storeId, width: 800, productStatus: "active" });

    await updateMediaAlt(a.owner, first.id, "Depan");
    // Every stored width goes with the row, and a pre-D-54 original under the old key if one is left.
    expect(await removeProductMedia(a.owner, second.id)).toEqual([...mediaFileKeys({ storeId: a.storeId, id: second.id, width: 640 }), `${a.storeId}/${second.id}.jpg`]);
    expect(await listProductMedia(a.owner, a.productId)).toMatchObject([{ id: first.id, alt: "Depan" }]);
  });
});

describe("content: storefront search (SF-03)", () => {
  it("finds only this store's active products, escaping wildcards", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    expect((await searchPublishedProducts(a.sf, "kaos")).products.map((p) => p.id)).toEqual([a.productId]);
    expect((await searchPublishedProducts(b.sf, "toko-a")).products).toEqual([]);
    expect((await searchPublishedProducts(a.sf, "%")).products).toEqual([]);
    expect((await searchPublishedProducts(a.sf, "")).products).toEqual([]);
    await updateProduct(a.owner, a.productId, { title: "Kaos toko-a", status: "archived" });
    expect((await searchPublishedProducts(a.sf, "kaos")).products).toEqual([]);
  });
});

describe("content: sold out on a listing", () => {
  it("is true only when every variant tracks stock and has none left, in every list", async () => {
    const a = await makeStore("toko-a");
    const mk = (title: string, stock: number) => createProduct(a.owner, { title, status: "active", variant: { title: "S", price: 50_000, stock, weightGrams: 100 } });
    const gone = await mk("Kaos habis", 0);
    await addVariant(a.owner, gone, { title: "M", price: 60_000, stock: 0, weightGrams: 100 });
    const partly = await mk("Kaos sisa satu ukuran", 0);
    await addVariant(a.owner, partly, { title: "M", price: 60_000, stock: 1, weightGrams: 100 });
    // Digital: untracked stock is stored as 0 and is never sold out; a tracked quota of 0 is. Activated in the table: payment and delivery setup is not under test.
    const digital = (title: string, trackStock: boolean) => createProduct(a.owner, { title, kind: "digital", status: "draft", variant: { title: "PDF", price: 20_000, stock: 0, trackStock } });
    const file = await digital("Pola kaos", false);
    const quota = await digital("Kelas kaos", true);
    await admin.update(product).set({ status: "active" }).where(eq(product.storeId, a.storeId));

    const expected = new Map([[a.productId, false], [gone, true], [partly, false], [file, false], [quota, true]]);
    await createCollection(a.owner, { title: "Semua", slug: "semua", status: "published", productIds: [...expected.keys()] });
    const lists = {
      home: (await listPublishedProductPage(a.sf, {}, "newest")).products,
      collection: (await listPublishedProductPage(a.sf, { collection: "semua" }, "price_asc")).products,
      search: (await searchPublishedProducts(a.sf, "kaos")).products,
    };
    for (const [name, products] of Object.entries(lists)) expect(new Map(products.map((p) => [p.id, p.soldOut])), name).toEqual(expected);
  });
});

describe("content: storefront sort (SF-03/SF-04)", () => {
  it("sorts a collection and a search by price or age, keeps the collection order by default, and ignores an unknown sort", async () => {
    const a = await makeStore("toko-a");
    const mk = (title: string, price: number) => createProduct(a.owner, { title, status: "active", variant: { title: "U", price, stock: 5, weightGrams: 100 } });
    const cheap = await mk("Kaos murah", 50_000);
    const dear = await mk("Kaos mahal", 300_000);
    // a.productId ("Kaos toko-a") costs 100 000 and is the oldest.
    await createCollection(a.owner, { title: "Semua", slug: "semua", status: "published", productIds: [dear, a.productId, cheap] });
    const ids = async (sort?: string) => (await listPublishedProductPage(a.sf, { collection: "semua" }, toProductSort(sort))).products.map((p) => p.id);
    expect(await ids()).toEqual([dear, a.productId, cheap]);
    expect(await ids("price_asc")).toEqual([cheap, a.productId, dear]);
    expect(await ids("price_desc")).toEqual([dear, a.productId, cheap]);
    expect(await ids("newest")).toEqual([dear, cheap, a.productId]);
    expect(await ids("'; drop table product; --")).toEqual([dear, a.productId, cheap]);
    const found = async (sort: string) => (await searchPublishedProducts(a.sf, "kaos", toProductSort(sort))).products.map((p) => p.id);
    expect(await found("default")).toEqual([dear, cheap, a.productId]); // A–Z: mahal, murah, toko-a
    expect(await found("price_asc")).toEqual([cheap, a.productId, dear]);
  });
});

describe("content: Storefront API product page (T-16)", () => {
  it("pages by product id with a cursor that survives an archive, narrows by q and collection, and stays inside its store", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const variant = { title: "U", price: 75_000, stock: 5, weightGrams: 100 };
    const mk = (title: string, status: "active" | "draft" = "active") => createProduct(a.owner, { title, status, variant });
    const shirt = await mk("Kemeja biru");
    const tee = await mk("Kaos merah");
    const cap = await mk("Topi diskon 50%_off");
    await mk("Kaos draft", "draft");
    const ids = async (q: Record<string, string | number>, sf = a.sf) => (await listPublishedProductPage(sf, q)).products.map((p) => p.id);

    const first = await listPublishedProductPage(a.sf, { limit: "2" });
    expect(first.products.map((p) => p.id)).toEqual([a.productId, shirt]);
    expect(first.nextCursor).toBe(String(shirt));
    const second = await listPublishedProductPage(a.sf, { limit: 2, cursor: first.nextCursor! });
    expect(second.products.map((p) => p.id)).toEqual([tee, cap]);
    expect(second.nextCursor).toBeNull(); // exactly one full last page: no empty page after it
    expect(await ids({})).toEqual([a.productId, shirt, tee, cap]); // default limit 25, draft never listed

    // q is the SF-03 search match; LIKE wildcards in it are literal.
    expect(await ids({ q: "  KAOS " })).toEqual([a.productId, tee]);
    expect(await ids({ q: "50%_" })).toEqual([cap]);
    expect(await ids({ q: "%" })).toEqual([cap]);

    // Collection: membership only, still id order; unknown or draft collection is not_found.
    await createCollection(a.owner, { title: "Pilihan", slug: "pilihan", status: "published", productIds: [cap, shirt] });
    await createCollection(a.owner, { title: "Rahasia", slug: "rahasia", status: "draft", productIds: [tee] });
    expect(await ids({ collection: "pilihan" })).toEqual([shirt, cap]);
    expect(await ids({ collection: "pilihan", q: "topi" })).toEqual([cap]);
    await expect(listPublishedProductPage(a.sf, { collection: "rahasia" })).rejects.toMatchObject({ code: "not_found" });
    await expect(listPublishedProductPage(a.sf, { collection: "tidak-ada" })).rejects.toMatchObject({ code: "not_found" });

    // A cursor keeps working after the product it names is archived.
    await updateProduct(a.owner, shirt, { title: "Kemeja biru", status: "archived" });
    expect(await ids({ limit: 1, cursor: String(shirt) })).toEqual([tee]);

    // Another store sees neither the products nor the collection; a cursor from store A only skips ids in store B.
    expect(await ids({}, b.sf)).toEqual([b.productId]);
    await expect(listPublishedProductPage(b.sf, { collection: "pilihan" })).rejects.toMatchObject({ code: "not_found" });

    for (const bad of [{ limit: 0 }, { limit: 101 }, { limit: "abc" }, { limit: 2.5 }, { cursor: "0" }, { cursor: "-1" }, { cursor: "1e3" }, { cursor: "9".repeat(16) }, { q: "x".repeat(101) }, { collection: "Bad Slug!" }])
      await expect(listPublishedProductPage(a.sf, bad)).rejects.toBeInstanceOf(ZodError);
  });
});

describe("content: storefront product pages (SF-01/SF-02, D-51)", () => {
  /** Every page of one list, following the next cursors (at most 20 pages, so a cursor that loops fails instead of hanging). */
  const walk = async (sf: StorefrontScope, query: Record<string, string | number>, sort?: ProductSort) => {
    const pages: Awaited<ReturnType<typeof listPublishedProductPage>>[] = [];
    let cursor: string | null = null;
    do pages.push(await listPublishedProductPage(sf, cursor ? { ...query, cursor } : query, sort));
    while ((cursor = pages.at(-1)!.nextCursor) && pages.length < 20);
    return pages;
  };
  const token = (payload: string) => Buffer.from(payload).toString("base64url");
  const decoded = (cursor: string | null) => Buffer.from(cursor!, "base64url").toString();
  const mkActive = (owner: SellerScope, title: string, price: number) => createProduct(owner, { title, status: "active", variant: { title: "U", price, stock: 5, weightGrams: 100 } });

  it("pages a collection and the store in every sort without duplicates or gaps, breaks ties on the catalog id, ends with no next cursor and puts no database id in a cursor", async () => {
    const a = await makeStore("toko-a"); // a.productId: 100 000, one variant
    const base = Date.UTC(2026, 11, 1, 10) * 1000; // microseconds; every created_at below falls inside one millisecond
    // [lowest variant price, created_at offset in µs, collection position]: price ties, a created_at tie, rows whose µs order is
    // the reverse of their creation order, and position ties.
    const fixture = [[50_000, 5, 2], [100_000, 2, 0], [50_000, 1, 1], [300_000, 5, 0], [100_000, 7, 2], [50_000, 3, 1], [20_000, 5, 0]] as const;
    type Row = { id: number; cat: string; price: number; us: number; pos: number };
    const rows: Omit<Row, "cat">[] = [{ id: a.productId, price: 100_000, us: base, pos: 3 }];
    for (const [i, [price, offset, pos]] of fixture.entries()) {
      const id = await mkActive(a.owner, `Kaos ${i}`, price + 1_000);
      await addVariant(a.owner, id, { title: "Hemat", price, stock: 5, weightGrams: 100 });
      rows.push({ id, price, us: base + offset, pos });
    }
    await createCollection(a.owner, { title: "Semua", slug: "semua", status: "published", productIds: rows.map((r) => r.id) });
    for (const r of rows) {
      const createdAt = new Date(Math.floor(r.us / 1000)).toISOString().replace("Z", `${String(r.us % 1000).padStart(3, "0")}Z`);
      await admin.execute(sql`update product set created_at = ${createdAt}::timestamptz where id = ${r.id}`);
      await admin.execute(sql`update collection_product set position = ${r.pos} where product_id = ${r.id}`);
    }
    const cat = new Map((await listPublishedProductPage(a.sf, { limit: 100 })).products.map((p) => [p.id, p.catalogId]));
    const all: Row[] = rows.map((r) => ({ ...r, cat: cat.get(r.id)! }));
    const byCat = (x: Row, y: Row) => Number(x.cat) - Number(y.cat);
    const order = (f: (x: Row, y: Row) => number) => [...all].sort(f).map((r) => r.id);
    const expected: Record<ProductSort, number[]> = {
      default: order((x, y) => x.pos - y.pos || byCat(x, y)),
      price_asc: order((x, y) => x.price - y.price || byCat(x, y)),
      price_desc: order((x, y) => y.price - x.price || byCat(x, y)),
      newest: order((x, y) => y.us - x.us || byCat(y, x)),
    };
    const keyOf = (sort: ProductSort, r: Row) => ({ default: r.pos, price_asc: r.price, price_desc: r.price, newest: r.us })[sort];
    const row = (id: number) => all.find((r) => r.id === id)!;
    for (const sort of PRODUCT_SORTS)
      for (const limit of [2, 3]) {
        const pages = await walk(a.sf, { collection: "semua", limit }, sort);
        expect(pages.flatMap((p) => p.products.map((x) => x.id)), `${sort}, ${limit} per page`).toEqual(expected[sort]);
        expect(pages.map((p) => p.products.length), `${sort}, ${limit} per page`).toEqual(limit === 2 ? [2, 2, 2, 2] : [3, 3, 2]);
        expect(pages.at(-1)!.nextCursor).toBeNull(); // also when the last page is exactly full
        // D-8: the cursor names the collection by its slug and the last product by its public catalog id, never a database id.
        const last = row(pages[0]!.products.at(-1)!.id);
        expect(decoded(pages[0]!.nextCursor), `${sort} cursor`).toBe(`${sort}.semua.${keyOf(sort, last)}.${last.cat}`);
      }
    // The store home: newest first over the whole store, the same cursor without a collection slug.
    const home = await walk(a.sf, { limit: 3 }, "newest");
    expect(home.flatMap((p) => p.products.map((x) => x.id))).toEqual(expected.newest);
    const homeLast = row(home[0]!.products.at(-1)!.id);
    expect(decoded(home[0]!.nextCursor)).toBe(`newest..${homeLast.us}.${homeLast.cat}`);
    // The Storefront API keeps the D-47 id order and its bare id cursor.
    const api = await walk(a.sf, { limit: 3 });
    expect(api.flatMap((p) => p.products.map((x) => x.id))).toEqual(rows.map((r) => r.id).sort((x, y) => x - y));
    expect(api[0]!.nextCursor).toBe(String(api[0]!.products.at(-1)!.id));
  });

  it("a sorted cursor resumes after the product it ends on is archived", async () => {
    const a = await makeStore("toko-a"); // a.productId: 100 000, the oldest
    const ids = [a.productId, await mkActive(a.owner, "Kaos 2", 20_000), await mkActive(a.owner, "Kaos 3", 30_000), await mkActive(a.owner, "Kaos 4", 40_000), await mkActive(a.owner, "Kaos 5", 50_000)];
    await createCollection(a.owner, { title: "Semua", slug: "semua", status: "published", productIds: ids });
    const p1 = await listPublishedProductPage(a.sf, { collection: "semua", limit: 2 }, "price_asc");
    expect(p1.products.map((p) => p.id)).toEqual([ids[1], ids[2]]);
    await updateProduct(a.owner, ids[2]!, { title: "Kaos 3", status: "archived" });
    expect((await listPublishedProductPage(a.sf, { collection: "semua", limit: 2, cursor: p1.nextCursor! }, "price_asc")).products.map((p) => p.id)).toEqual([ids[3], ids[4]]);

    const h1 = await listPublishedProductPage(a.sf, { limit: 2 }, "newest"); // the store home
    expect(h1.products.map((p) => p.id)).toEqual([ids[4], ids[3]]);
    await updateProduct(a.owner, ids[3]!, { title: "Kaos 4", status: "archived" });
    expect((await listPublishedProductPage(a.sf, { limit: 2, cursor: h1.nextCursor! }, "newest")).products.map((p) => p.id)).toEqual([ids[1], ids[0]]);
  });

  it("refuses a cursor of another sort or collection and a tampered one; a forged sort key never errors or leaves the list", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const members = [a.productId, await mkActive(a.owner, "Kaos dua", 60_000), await mkActive(a.owner, "Kaos tiga", 150_000)];
    await createCollection(a.owner, { title: "Semua", slug: "semua", status: "published", productIds: members });
    await createCollection(a.owner, { title: "Lain", slug: "lain", status: "published", productIds: members });
    await createCollection(b.owner, { title: "Semua", slug: "semua", status: "published", productIds: [b.productId] });
    const first = await listPublishedProductPage(a.sf, { collection: "semua", limit: 1 }, "price_asc");
    const cursor = first.nextCursor!;
    const cat = first.products[0]!.catalogId;
    expect((await listPublishedProductPage(a.sf, { collection: "semua", limit: 1, cursor }, "price_asc")).products.map((p) => p.id)).toEqual([a.productId]);

    const refused = (sf: StorefrontScope, query: Record<string, string>, sort?: ProductSort) => expect(listPublishedProductPage(sf, query, sort)).rejects.toBeInstanceOf(ZodError);
    await refused(a.sf, { collection: "semua", cursor }, "newest"); // another sort
    await refused(a.sf, { collection: "lain", cursor }, "price_asc"); // another collection
    await refused(a.sf, { cursor }, "price_asc"); // the store-wide list
    await refused(a.sf, { collection: "semua", cursor }); // the id-ordered list (Storefront API)
    await refused(a.sf, { collection: "semua", cursor: String(members[1]) }, "price_asc"); // a bare id where a sorted cursor is due
    await refused(a.sf, { collection: "semua", cursor: (await listPublishedProductPage(a.sf, { limit: 1 }, "newest")).nextCursor! }, "newest"); // the home's cursor
    for (const bad of ["!!!", "x".repeat(201), token(`price_asc.semua.1e3.${cat}`), token(`price_asc.semua.${"9".repeat(19)}.${cat}`), token(`price_asc.semua.60000.0`), token(`price_asc.semua.60000.9999`), token(`price_asc.semua.60000.${"9".repeat(19)}`), token(`price_asc.semua.60000`), token(`price_asc.Semua.60000.${cat}`), token(`bogus.semua.60000.${cat}`)])
      await refused(a.sf, { collection: "semua", cursor: bad }, "price_asc");

    // The same slug in another store: the cursor is only a starting point there, the page holds that store's products.
    expect((await listPublishedProductPage(b.sf, { collection: "semua", cursor }, "price_asc")).products.map((p) => p.id)).toEqual([b.productId]);
    // A well-formed forged key only moves the starting point inside this collection: beyond the integer position column is an
    // empty page, not a database error; a key before everything is the whole collection in order.
    expect((await listPublishedProductPage(a.sf, { collection: "semua", cursor: token("default.semua.99999999999.10000") }, "default")).products).toEqual([]);
    expect((await listPublishedProductPage(a.sf, { collection: "semua", cursor: token("price_desc.semua.9007199254740991.10000") }, "price_desc")).products.map((p) => p.id)).toEqual([members[2], a.productId, members[1]]);
    // Keys and catalog ids up to 18 digits stay inside bigint on the store-wide list too: everything, then nothing.
    expect((await listPublishedProductPage(a.sf, { cursor: token("newest..999999999999999999.10000") }, "newest")).products).toHaveLength(3);
    expect((await listPublishedProductPage(a.sf, { cursor: token("newest..1.999999999999999999") }, "newest")).products).toEqual([]);
    // On the id-ordered API list another store's product id is only a position: the page holds this store's products.
    const after = await listPublishedProductPage(a.sf, { cursor: String(b.productId) });
    expect(after.products.length).toBeGreaterThan(0);
    expect(after.products.every((p) => members.includes(p.id))).toBe(true);
  });
});

describe("content: Super Admin store detail and creation (SA-03)", () => {
  it("creates a store for an existing owner email and reports counts", async () => {
    const a = await makeStore("toko-a");
    const ownerId = await makeUser("new-owner");
    const [{ email }] = await platform.select({ email: user.email }).from(user).where(eq(user.id, ownerId));
    await expect(createStoreForOwnerEmail(a.op, { slug: "toko-c", name: "Toko C", ownerEmail: "nobody@test.local" })).rejects.toMatchObject({ code: "owner_not_found" });
    await expect(createStoreForOwnerEmail(a.op, { slug: "toko-a", name: "Dup", ownerEmail: email })).rejects.toMatchObject({ code: "slug_taken" });
    const id = await createStoreForOwnerEmail(a.op, { slug: "toko-c", name: "Toko C", ownerEmail: email.toUpperCase() });
    const detail = await getStoreDetail(a.op, id);
    expect(detail).toMatchObject({ slug: "toko-c", status: "active", theme: "responsive", counts: { products: 0, members: 1, orders: 0 } });
    expect(detail?.members).toMatchObject([{ email: maskEmail(email), role: "owner" }]); // T-63: the team summary is masked in the data layer
    expect(detail?.audit?.[0]).toMatchObject({ action: "store.create" });
    expect((await getStoreDetail(a.op, a.storeId))?.counts.products).toBe(1);
    expect(await getStoreDetail(a.op, 999_999)).toBeNull();
  });
});

describe("starter pages (C08)", () => {
  it.each(Object.entries(PAGE_STARTERS))("%s: saved as a draft, refused at publishing while one blank is left, published once all are answered", async (_key, starter) => {
    const a = await makeStore("toko-a");
    const raw = { title: starter.label, slug: starter.slug, body: starter.body("Toko A") };
    await expect(createPage(a.owner, { ...raw, status: "published" })).rejects.toMatchObject({ code: "page_blank" });
    const id = await createPage(a.owner, raw);
    expect(await getPage(a.owner, id)).toMatchObject({ status: "draft", publishedBody: null });

    const blanks = raw.body.match(/\[ISI: [^\]]+\]/g)!;
    expect(blanks.length).toBeGreaterThan(1);
    expect(raw.body.replace(/\[ISI: [^\]]+\]/g, ""), "no period, cost or promise of ours").not.toMatch(/[0-9]|gratis|garansi|pasti/i);
    const almost = blanks.slice(1).reduce((body, b) => body.replace(b, "sudah diisi"), raw.body);
    await expect(updatePage(a.owner, id, { ...raw, body: almost, intent: "publish" })).rejects.toThrow(blanks[0]!);
    await expect(updatePage(a.owner, id, { ...raw, body: "Balas dalam [ ISI : jam", intent: "publish" }), "a blank half removed").rejects.toMatchObject({ code: "page_blank" });
    expect(await getPage(a.owner, id)).toMatchObject({ status: "draft", publishedBody: null });
    await updatePage(a.owner, id, { ...raw, body: almost, intent: "save" });
    await updatePage(a.owner, id, { ...raw, body: almost.replace(blanks[0]!, "sudah diisi"), intent: "publish" });
    expect((await getPublishedPage(a.sf, starter.slug))?.body).toContain("sudah diisi");
  });

  it("publishes a seller's own text about the contents of a package", async () => {
    const a = await makeStore("toko-a");
    const body = "Paket hemat [isi: 3 pcs] Rp 50.000\n\n[Isi: 250 ml](https://contoh.id)";
    const id = await createPage(a.owner, { title: "Paket", slug: "paket", body, status: "published" });
    await updatePage(a.owner, id, { title: "Paket hemat", slug: "paket", body, intent: "publish" });
    expect(await getPublishedPage(a.sf, "paket")).toMatchObject({ title: "Paket hemat", body });
  });

  it("suggests an address the store does not use yet", () => {
    expect(freeSlug("kontak", ["tentang-kami"])).toBe("kontak");
    expect(freeSlug("kontak", ["kontak", "kontak-2"])).toBe("kontak-3");
    expect(freeSlug("a".repeat(80), ["a".repeat(80)])).toBe(`${"a".repeat(74)}-2`);
  });
});
