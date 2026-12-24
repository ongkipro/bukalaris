import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { saveFlashSale, setPromotionStatus } from "../src/promotions/manage.ts";
import { auditLog, order, product, productReview } from "../src/schema.ts";
import { createProduct, getProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { customerNeighbours, listCustomers } from "../src/seller/commerce/customers.ts";
import { getProductAccessContent } from "../src/seller/commerce/digital.ts";
import { sellerIncome, sellerIncomeCsv } from "../src/seller/commerce/income.ts";
import { saveProduct } from "../src/seller/commerce/product-form.ts";
import { getMenus, saveMenus } from "../src/storefront/menus.ts";
import { listReviews } from "../src/storefront/reviews.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";

// T-192, seller lane: neighbours of a customer, search and order of the income list, oldest reviews first, and the two forms saved as one.

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
async function placed(s: Store, buyerName: string, buyerPhone: string, hoursAgo: number) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerName, buyerPhone }));
  await platform.update(order).set({ createdAt: new Date(Date.now() - hoursAgo * 3_600_000) }).where(eq(order.id, orderId));
  await withoutGuard(`"order"`, "order_test_marker_guard", async () => { await admin.execute(sql`update "order" set test_order = false where id = ${orderId}`); });
  return orderId;
}

describe("T-192 customers", () => {
  it("the customers beside one follow the list's own filter and sort, and stay in the store", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const old = await placed(s, "Ani Lama", "081200000001", 30);
    const mid = await placed(s, "Budi", "081200000002", 20);
    const late = await placed(s, "Ani Baru", "081200000003", 10);
    const foreign = await placed(other, "Ani Asing", "081200000004", 15);

    expect((await listCustomers(s.owner)).customers.map((c) => c.id)).toEqual([late, mid, old]);
    expect(await customerNeighbours(s.owner, mid)).toEqual({ previous: late, next: old });
    expect(await customerNeighbours(s.owner, mid, { dir: "asc" })).toEqual({ previous: old, next: late });
    expect(await customerNeighbours(s.owner, late, { q: "ani" })).toEqual({ previous: null, next: old });
    expect(await customerNeighbours(s.owner, mid, { q: "ani" })).toEqual({ previous: null, next: null }); // not in that list
    expect(await customerNeighbours(s.owner, late, { segment: "repeat" })).toEqual({ previous: null, next: null });
    expect(await customerNeighbours(s.owner, foreign)).toEqual({ previous: null, next: null });
  });
});

describe("T-192 income", () => {
  it("search and courier narrow the rows, the totals, the tabs and the CSV alike; oldest first pages forward", async () => {
    const [s, other] = [await makeStore("toko-a", { stock: 50 }), await makeStore("toko-b")];
    const ani = await placed(s, "Ani Wijaya", "081200000001", 3);
    const budi = await placed(s, "Budi", "081200000002", 2);
    await placed(other, "Ani Asing", "081200000003", 2);

    for (const q of ["ani", `#${ani}`, "0812-0000-0001"]) {
      const found = await sellerIncome(s.owner, { range: "7d", q });
      expect(found.rows.map((r) => r.orderId), q).toEqual([ani]);
      expect(found.totals.orders).toBe(1);
      expect(found.totals.buyerPaysIdr).toBe(found.rows[0]!.buyerPaysIdr);
      expect(Object.values(found.states).reduce((a, b) => a + b, 0)).toBe(1);
      expect((await sellerIncomeCsv(s.owner, "7d", new Date(), { q })).rows).toBe(1);
    }
    expect((await sellerIncome(s.owner, { range: "7d", q: "ani", courier: "none" })).totals.orders).toBe(0);
    expect((await sellerIncome(s.owner, { range: "7d", q: "  " })).totals.orders).toBe(2);

    expect((await sellerIncome(s.owner, { range: "7d", sort: "oldest" })).rows.map((r) => r.orderId)).toEqual([ani, budi]);
    expect((await sellerIncome(s.owner, { range: "7d", sort: "oldest", cursor: ani })).rows.map((r) => r.orderId)).toEqual([budi]);
    expect((await sellerIncome(s.owner, { range: "7d", cursor: budi })).rows.map((r) => r.orderId)).toEqual([ani]);
  });
});

describe("T-192 reviews", () => {
  it("oldest first starts at the first review and pages forward", async () => {
    const s = await makeStore("toko-a");
    const ids: number[] = [];
    for (const n of [1, 2, 3]) {
      const orderId = await placed(s, `Pembeli ${n}`, `08120000000${n}`, 1);
      const [r] = await admin.insert(productReview).values({ storeId: s.storeId, orderId, variantId: s.variantId, productId: s.productId, rating: 5, body: "Bagus" }).returning({ id: productReview.id });
      ids.push(r!.id);
    }
    const first = await listReviews(s.owner, { oldest: true, limit: 2 });
    expect(first.reviews.map((r) => r.id)).toEqual(ids.slice(0, 2));
    expect((await listReviews(s.owner, { oldest: true, limit: 2, before: first.nextCursor! })).reviews.map((r) => r.id)).toEqual(ids.slice(2));
    expect((await listReviews(s.owner, { limit: 2 })).reviews.map((r) => r.id)).toEqual([ids[2], ids[1]]);
  });
});

describe("T-192 one form, one save", () => {
  const fields = (title: string, kind: string) => ({ title, description: "Isi", kind, slug: "" });
  const none = { googleCategoryId: "", brand: "", gtin: "", mpn: "", gender: "", ageGroup: "" };

  it("the product and its catalog attributes are saved together or not at all, and a stale form is refused", async () => {
    const s = await makeStore("toko-a");
    const row = async () => (await platform.select().from(product).where(eq(product.id, s.productId)))[0]!;
    const before = await row();
    const drawn = before.updatedAt.toISOString();
    await expect(saveProduct(s.owner, s.productId, { product: fields("Judul baru", "physical"), attributes: { ...none, gtin: "4006381333932" } }, { expectedUpdatedAt: drawn })).rejects.toThrow();
    expect(await row()).toEqual(before);

    await saveProduct(s.owner, s.productId, { product: fields("Judul baru", "physical"), attributes: { ...none, brand: "Merek" } }, { expectedUpdatedAt: drawn });
    expect(await row()).toMatchObject({ title: "Judul baru", brand: "Merek" });
    expect(await code(saveProduct(s.owner, s.productId, { product: fields("Lama", "physical"), attributes: none }, { expectedUpdatedAt: drawn }))).toBe("stale_edit");
    expect(await row()).toMatchObject({ title: "Judul baru", brand: "Merek" });

    const other = await makeStore("toko-b");
    expect(await code(saveProduct(other.owner, s.productId, { product: fields("Curi", "physical") }))).toBe("not_found");
  });

  it("the access note goes along for a digital product, is written only when it changed, and is left out after a change to physical", async () => {
    const s = await makeStore("toko-a");
    const id = await createProduct(s.owner, { title: "E-Book", kind: "digital", status: "draft", variant: { title: "PDF", price: 50_000, stock: 0 } });
    const notes = async () => (await platform.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.action, "digital.access_note.save"))).length;
    await saveProduct(s.owner, id, { product: fields("E-Book", "digital"), note: "Baris satu\r\nBaris dua" });
    expect((await getProductAccessContent(s.owner, id))!.note).toMatch(/^Baris satu\r?\nBaris dua$/);
    await saveProduct(s.owner, id, { product: fields("E-Book 2", "digital"), note: "Baris satu\r\nBaris dua" });
    expect(await notes()).toBe(1);
    await saveProduct(s.owner, id, { product: { ...fields("Buku", "physical"), defaultWeightGrams: 200 }, note: "Tidak terpakai" });
    expect((await getProduct(s.owner, id))!.kind).toBe("physical");
    expect(await notes()).toBe(1);
  });

  it("both menus are saved or none, and a menu that was not sent stays automatic", async () => {
    const s = await makeStore("toko-a");
    const home = [{ label: "Beranda", target: "home" }];
    expect(await code(saveMenus(s.owner, { header: { items: home, expectedUpdatedAt: "" }, footer: { items: [{ label: "Web", target: "url", url: "http://salah" }], expectedUpdatedAt: "" } }))).toBe("invalid_url");
    expect((await getMenus(s.owner)).header.custom).toBe(false);
    await saveMenus(s.owner, { footer: { items: home, expectedUpdatedAt: "" } });
    expect(await getMenus(s.owner)).toMatchObject({ header: { custom: false }, footer: { custom: true, items: [{ label: "Beranda" }] } });
  });
});

describe("T-192 flash sale", () => {
  it("a stop is taken back only while the sale is still stopped", async () => {
    const s = await makeStore("toko-a");
    const sale = await saveFlashSale(s.owner, { title: "Kilat", startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000), items: [{ variantId: s.variantId, salePriceIdr: 80_000, stockCap: null }] });
    await setPromotionStatus(s.owner, "flash", sale.id, "disabled", "active");
    await setPromotionStatus(s.owner, "flash", sale.id, "active", "disabled");
    expect(await code(setPromotionStatus(s.owner, "flash", sale.id, "active", "disabled"))).toBe("conflict");
  });
});
