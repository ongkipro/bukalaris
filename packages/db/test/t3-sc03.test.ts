import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addVariant, duplicateProduct, getProduct, listCatalogHistory, updateProduct } from "../src/seller/commerce/catalog.ts";
import { updateProductFeedAttributes } from "../src/seller/commerce/taxonomy.ts";
import { addProductMedia } from "../src/storefront/content.ts";
import { mediaFileKeys } from "../src/storefront/media-variants.ts";
import { media, product, variant } from "../src/schema.ts";
import { makeStore, platform } from "./helpers.ts";
import { image } from "./images.ts";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));

describe("T-3 SC-03 duplicate product", () => {
  it("copies the product as a draft with its variants and images; never the slug, GTIN, MPN, SKU or stock", async () => {
    const s = await makeStore("dup-a", { stock: 7 });
    await updateProduct(s.owner, s.productId, { title: "Kaos Polos", description: "Katun", status: "active", slug: "kaos-polos" });
    await platform.update(variant).set({ sku: "KP-M", color: "Hitam", size: "M" }).where(eq(variant.id, s.variantId));
    await addVariant(s.owner, s.productId, { title: "L", price: 120_000, stock: 3, weightGrams: 1100, sku: "KP-L" });
    await updateProductFeedAttributes(s.owner, s.productId, { brand: "Merek", gtin: "4006381333931", mpn: "MPN-1", gender: "unisex", ageGroup: "adult" });
    await addProductMedia(s.owner, s.productId, await image(10, 10), "depan");
    await addProductMedia(s.owner, s.productId, await image(20, 20), "belakang");
    const copies: [string, string][] = [];
    const id = await duplicateProduct(s.owner, s.productId, async (from, to) => void copies.push([from, to]));

    const dup = (await getProduct(s.owner, id))!;
    const src = (await getProduct(s.owner, s.productId))!;
    expect(dup).toMatchObject({ title: "Kaos Polos (salinan)", description: "Katun", kind: "physical", status: "draft", slug: null, brand: "Merek", gtin: null, mpn: null, gender: "unisex", ageGroup: "adult" });
    expect(dup.catalogId).not.toBe(src.catalogId);
    expect(dup.variants.map((v) => [v.title, v.price, v.stock, v.sku, v.weightGrams, v.color, v.size])).toEqual([
      ["M", 100_000, 0, null, 1000, "Hitam", "M"],
      ["L", 120_000, 0, null, 1100, null, null],
    ]);
    const imgs = await platform.select().from(media).where(eq(media.productId, id)).orderBy(media.position);
    expect(imgs.map((m) => [m.position, m.alt, m.width])).toEqual([[0, "depan", 10], [1, "belakang", 20]]);
    // Every stored width of every image is copied to the new row's keys (D-54).
    const srcImgs = await platform.select().from(media).where(eq(media.productId, s.productId)).orderBy(media.position);
    expect(copies).toEqual(srcImgs.flatMap((m, i) => mediaFileKeys(m).map((from, k) => [from, mediaFileKeys(imgs[i]!)[k]!])));
    expect(copies.map(([, to]) => to)).toEqual(imgs.flatMap((m) => [`${s.storeId}/${m.id}-${m.width}.webp`, `${s.storeId}/${m.id}-${m.width}.jpg`]));
    // The source is untouched, and the copy has its own creation history.
    expect(src).toMatchObject({ status: "active", slug: "kaos-polos", gtin: "4006381333931" });
    expect((await listCatalogHistory(s.owner, id)).map((h) => h.action).sort()).toEqual(["product.create", "variant.create", "variant.create"]);
  });

  it("a failed image copy rolls the whole duplicate back", async () => {
    const s = await makeStore("dup-b");
    await addProductMedia(s.owner, s.productId, await image(10, 10), "x");
    const before = (await platform.select().from(product).where(eq(product.storeId, s.storeId))).length;
    await expect(duplicateProduct(s.owner, s.productId, async () => { throw new Error("disk full"); })).rejects.toThrow("disk full");
    expect((await platform.select().from(product).where(eq(product.storeId, s.storeId))).length).toBe(before);
  });

  it("another store's product id is not found", async () => {
    const a = await makeStore("dup-c");
    const b = await makeStore("dup-d");
    expect(await code(duplicateProduct(a.owner, b.productId))).toBe("not_found");
  });
});

describe("T-3 SC-03 revision conflict", () => {
  it("a save rendered before another change is refused; the current version saves; no expectation keeps the old behaviour", async () => {
    const s = await makeStore("rev-a");
    const seen = (await getProduct(s.owner, s.productId))!.updatedAt.toISOString();
    await updateProduct(s.owner, s.productId, { title: "Tab dua", status: "active" }, { expectedUpdatedAt: seen });
    expect(await code(updateProduct(s.owner, s.productId, { title: "Tab satu", status: "active" }, { expectedUpdatedAt: seen }))).toBe("stale_edit");
    expect((await getProduct(s.owner, s.productId))!.title).toBe("Tab dua");
    const now = (await getProduct(s.owner, s.productId))!.updatedAt.toISOString();
    await updateProduct(s.owner, s.productId, { title: "Tab satu", status: "active" }, { expectedUpdatedAt: now });
    expect(await code(updateProduct(s.owner, s.productId, { title: "x", status: "active" }, { expectedUpdatedAt: "bukan-tanggal" }))).toBe("stale_edit");
    await updateProduct(s.owner, s.productId, { title: "Tanpa cek", status: "active" });
    expect((await platform.select({ t: product.title }).from(product).where(and(eq(product.id, s.productId), eq(product.storeId, s.storeId))))[0]!.t).toBe("Tanpa cek");
  });
});
