import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { createProduct, PRODUCT_GAPS, productPage } from "../src/seller/commerce/catalog.ts";
import { inventoryPage, transitionOrder } from "../src/seller/commerce/orders.ts";
import { landingPage, media, ORDER_STATUSES, product } from "../src/schema.ts";
import { feedItems, feedSettings } from "../src/storefront/feeds.ts";
import { createLandingPageFromProduct, duplicateLandingPage, getLandingPage, listLandingPages, publishLandingPage, saveDraft, updateLandingPageMeta } from "../src/storefront/landing.ts";
import { admin, makeStore, platform } from "./helpers.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-189 / T-190, products and content: the product gaps behind the count on Pemasaran, the pieces held by open orders, a copied landing page.

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name);
/** Past the guards of these tables. */
const raw = (query: ReturnType<typeof sql>) => admin.transaction(async (tx) => { await tx.execute(sql`set local session_replication_role = replica`); await tx.execute(query); });
const photo = (storeId: number, productId: number) => platform.insert(media).values({ storeId, productId, position: 0, alt: "", mime: "image/jpeg", width: 800, height: 800, bytes: 1000 });

describe("Perlu dilengkapi", () => {
  it("lists exactly the products the feed settings count: active, physical, without a photo or a category", async () => {
    const s = await makeStore("gap-a");
    const other = await makeStore("gap-b");
    const add = (title: string, status = "active") => createProduct(s.owner, { title, status, variant: { title: "M", price: 50_000, stock: 5, weightGrams: 200 } });
    const [category] = await platform.execute<{ id: number; path: string }>(sql`select id, path from product_taxonomy order by id limit 1`);
    const sort = (id: number) => platform.update(product).set({ googleCategoryId: Number(category!.id), googleCategoryPath: category!.path }).where(eq(product.id, id));
    const [whole, noCategory, noPhoto, draft] = [await add("Lengkap"), await add("Tanpa kategori"), await add("Tanpa foto"), await add("Draf", "draft")];
    await photo(s.storeId, whole); await sort(whole);
    await photo(s.storeId, noCategory);
    await sort(noPhoto);
    const digital = await createProduct(s.owner, { title: "Digital", kind: "digital", status: "draft", variant: { title: "PDF", price: 50_000, stock: 0, trackStock: false } });
    await raw(sql`update product set status = 'active' where id = ${digital}`); // no feed carries it
    const listed = async (gap: "perlu" | "foto") => (await productPage(s.owner, { gap })).products.map((p) => p.id).sort((x, y) => x - y);
    expect(await listed("perlu")).toEqual([s.productId, noCategory, noPhoto]);
    expect(await listed("foto")).toEqual([s.productId, noPhoto]);
    expect((await productPage(s.owner)).products.map((p) => p.id)).toContain(draft);

    const feed = await feedSettings(s.owner);
    expect(feed).toMatchObject({ activeProducts: 4, withoutImage: 2, incomplete: 3 });
    expect((await feedItems(s.sf)).skipped).toBe(feed.withoutImage);
    for (const gap of PRODUCT_GAPS) {
      const page = await productPage(s.owner, { gap });
      expect(page.total).toBe(gap === "foto" ? feed.withoutImage : feed.incomplete);
      expect(page.counts).toMatchObject({ all: page.total, active: page.total, draft: 0 });
    }
    expect((await productPage(other.owner, { gap: "perlu" })).products.map((p) => p.id)).toEqual([other.productId]);
  });
});

describe("Dipesan", () => {
  const shelf = async (s: Own) => { const row = (await inventoryPage(s.owner)).rows.find((r) => r.variantId === s.variantId)!; return { stock: row.stock, reserved: row.reserved }; };

  it("stock and reserved move together: an order takes its pieces, a rejection gives them back, sending empties the shelf", async () => {
    const s = await ownStore("held-a"), other = await ownStore("held-b");
    const before = await shelf(s);
    expect(before.reserved).toBe(0);
    const [first, second] = [await codOrder(s), await codOrder(s)];
    const taken = before.stock - (await shelf(s)).stock;
    expect(taken).toBeGreaterThan(0);
    expect((await shelf(s)).reserved).toBe(taken);
    await transitionOrder(s.owner, first, "reject", { reason: "Salah pesan" });
    const now = await shelf(s);
    expect(now.stock + now.reserved).toBe(before.stock);
    expect(now.reserved).toBeGreaterThan(0);
    await transitionOrder(s.owner, second, "confirm");
    await transitionOrder(s.owner, second, "process");
    expect(await shelf(s)).toEqual(now);

    const held: string[] = [];
    for (const status of ORDER_STATUSES) {
      await raw(sql`update "order" set status = ${status}, payment_method = ${status === "awaiting_payment" ? "manual_transfer" : "cod"}, tracking_number = 'RESI-1' where id = ${second}`);
      if ((await shelf(s)).reserved) held.push(status);
    }
    expect(held.sort()).toEqual(["awaiting_confirmation", "awaiting_payment", "on_hold", "placed", "processing"]);
    expect((await shelf(other)).reserved).toBe(0);
  });

  it("a line that took no stock is not counted", async () => {
    const s = await ownStore("held-c");
    const id = await codOrder(s);
    await raw(sql`update order_line set product_kind = 'digital', track_stock = false where order_id = ${id}`);
    expect((await shelf(s)).reserved).toBe(0);
  });
});

describe("Duplikat landing page", () => {
  it("copies the draft into a draft of its own and leaves the published original alone", async () => {
    const s = await makeStore("lp-copy");
    await photo(s.storeId, s.productId);
    const id = await createLandingPageFromProduct(s.owner, s.productId);
    const first = (await getLandingPage(s.owner, id))!;
    await publishLandingPage(s.owner, id, first.draft.id);
    await saveDraft(s.owner, id, first.draft.id, { ...first.draft.document, design: { accent: "teal", fontScale: "large" } });
    const original = (await getLandingPage(s.owner, id))!;

    const copy = (await getLandingPage(s.owner, await duplicateLandingPage(s.owner, id)))!;
    expect(copy).toMatchObject({ title: `${original.title} (salinan)`, status: "draft", published: null });
    expect(copy.slug).toBe(`${original.slug}-2`);
    expect(copy.draft).toMatchObject({ revisionNumber: 1, document: original.draft.document });
    expect(await getLandingPage(s.owner, id)).toEqual(original);

    await saveDraft(s.owner, copy.id, copy.draft.id, { ...copy.draft.document, blocks: [] });
    expect((await getLandingPage(s.owner, id))!.draft.document.blocks.length).toBeGreaterThan(0);
    const third = (await getLandingPage(s.owner, await duplicateLandingPage(s.owner, id)))!;
    expect(new Set([original.slug, copy.slug, third.slug]).size).toBe(3);
  });

  it("fits the longest title and address", async () => {
    const s = await makeStore("lp-long");
    const id = await createLandingPageFromProduct(s.owner, s.productId);
    await updateLandingPageMeta(s.owner, id, { title: "J".repeat(200), slug: "s".repeat(80) });
    const copy = (await getLandingPage(s.owner, await duplicateLandingPage(s.owner, id)))!;
    expect([copy.title.length, copy.slug.length <= 80]).toEqual([200, true]);
    expect(await code(duplicateLandingPage(s.owner, id))).toBe("ok");
  });

  it("needs the right to write the catalogue and a page of this store", async () => {
    const s = await makeStore("lp-mine"), other = await makeStore("lp-other");
    const id = await createLandingPageFromProduct(s.owner, s.productId);
    expect(await code(duplicateLandingPage(other.owner, id))).toBe("not_found");
    expect(await code(duplicateLandingPage({ ...s.owner, billing: { ...s.owner.billing, writable: false } }, id))).not.toBe("ok");
    expect(await listLandingPages(s.owner)).toHaveLength(1);
    expect(await platform.select({ id: landingPage.id }).from(landingPage).where(eq(landingPage.storeId, other.storeId))).toEqual([]);
  });
});
