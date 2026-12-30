import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { SellerScope, StorefrontScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, order, product, productReview, store } from "../src/schema.ts";
import { addVariant, createProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { applyProviderTransition, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import {
  answerReview,
  buyerReviews,
  listReviews,
  productRatings,
  productReviews,
  REVIEW_LIMITS,
  REVIEW_PAGE_SIZE,
  REVIEW_STALE_EDIT,
  setReviewsAutoShow,
  setReviewStatus,
  shortBuyerName,
  submitReview,
} from "../src/storefront/reviews.ts";
import { latestReviews } from "../src/storefront/home.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, makeStore, platform, withoutCounter } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";

// T-170: product reviews. Every service call runs as bukalaris_app inside the store's RLS context unless a test says otherwise.

type Store = Awaited<ReturnType<typeof makeStore>>;
async function placed(s: Store, variantIds = [s.variantId], over: Record<string, unknown> = {}) {
  let cartId: string | undefined;
  for (const variantId of variantIds) cartId = await setCartLine(s.sf, cartId, { variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId!, buyer(over));
  return { storeId: s.storeId, orderId };
}
async function shipped(s: Store, variantIds?: number[], over?: Record<string, unknown>) {
  const ref = await placed(s, variantIds, over);
  for (const [action, input] of [["confirm", {}], ["process", {}], ["ship", { trackingNumber: "RESI-T170" }]] as const) await transitionOrder(s.owner, ref.orderId, action, input);
  return ref;
}
async function completed(s: Store, variantIds?: number[], over?: Record<string, unknown>) {
  const ref = await shipped(s, variantIds, over);
  await deliver(s.storeId, ref.orderId);
  return ref;
}
const good = (s: Store, over: Record<string, unknown> = {}) => ({ variantId: s.variantId, rating: 5, body: "Bahannya adem.", ...over });
const rows = () => platform.select().from(productReview).orderBy(productReview.id);
const only = async () => {
  const all = await rows();
  expect(all).toHaveLength(1);
  return all[0]!;
};

describe("T-170 name on a public page", () => {
  it.each([
    ["Budi Santoso", "Budi S."],
    ["  siti nur   aisyah ", "Siti A."],
    ["Budi", "Budi"],
    ["M. Rizki", "M. R."],
    ["Nur'aini Zahra-Putri", "Nur'aini Z."],
    ["Élodie Ågren", "Élodie Å."],
    ["Budi 081234567890", "Budi"],
    ["budi@example.com", null],
    ["081234567890", null],
    ["Jl.Merdeka1 Bandung", null],
    ["Namayangpanjangnyatidakmasukakal Sekali", null],
    ["", null],
  ])("%j becomes %j", (name, short) => {
    expect(shortBuyerName(name)).toBe(short);
  });
});

describe("T-170 the buyer's review", () => {
  it("only a completed order takes a review: not before the parcel arrives, not a cancelled, returned or test order", async () => {
    const s = await makeStore("toko-a");
    const refused = async (ref: { storeId: number; orderId: number }, why: RegExp, label: string) => {
      expect(await buyerReviews(db, ref), label).toBeNull();
      await expect(submitReview(db, ref, good(s)), label).rejects.toMatchObject({ code: "not_reviewable", message: expect.stringMatching(why) });
    };
    const ref = await placed(s);
    await refused(ref, /setelah pesanan selesai/, "awaiting confirmation");
    for (const [action, input] of [["confirm", {}], ["process", {}], ["ship", { trackingNumber: "RESI-1" }]] as const) {
      await transitionOrder(s.owner, ref.orderId, action, input);
      await refused(ref, /setelah pesanan selesai/, action);
    }
    const cancelled = await placed(s);
    await transitionOrder(s.owner, cancelled.orderId, "reject", { reason: "stok habis di gudang" });
    await refused(cancelled, /dibatalkan atau dikembalikan/, "cancelled");
    const returned = await shipped(s);
    await withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, returned.orderId, "returned", { source: "provider", note: "uji" }));
    await refused(returned, /dibatalkan atau dikembalikan/, "returned");
    const test = await completed(s);
    await withoutGuard(`"order"`, "order_test_marker_guard", () => admin.update(order).set({ testOrder: true }).where(eq(order.id, test.orderId))); // set once at submit; the guard is under test in T-105
    await refused(test, /Pesanan uji/, "test order");
    expect(await rows()).toEqual([]);

    await deliver(s.storeId, ref.orderId);
    expect(await buyerReviews(db, ref)).toEqual([{ variantId: s.variantId, productTitle: "Kaos toko-a", variantTitle: "M", review: null }]);
    expect(await submitReview(db, ref, good(s))).toBe("waiting");
    expect(await buyerReviews(db, ref)).toMatchObject([{ review: { rating: 5, body: "Bahannya adem.", status: "waiting", reply: null } }]);
    expect(await only()).toMatchObject({ storeId: s.storeId, orderId: ref.orderId, variantId: s.variantId, productId: s.productId, buyerName: "Budi S." });
  });

  it("one review per order line: a repeat changes nothing, an edit replaces it, two sends at once leave one, a second line has its own", async () => {
    const s = await makeStore("toko-a");
    const other = await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 10, weightGrams: 1000 });
    const ref = await completed(s, [s.variantId, other]);
    await Promise.all([submitReview(db, ref, good(s)), submitReview(db, ref, good(s)), submitReview(db, ref, good(s))]);
    const first = await only();
    await submitReview(db, ref, good(s, { rating: "5", body: " Bahannya adem.\r\n" })); // the same content as a form sends it
    expect(await only()).toEqual(first);
    await submitReview(db, ref, good(s, { rating: 3, body: "Menyusut setelah dicuci." }));
    expect(await only()).toMatchObject({ id: first.id, rating: 3, body: "Menyusut setelah dicuci.", createdAt: first.createdAt });
    await submitReview(db, ref, good(s, { variantId: other, rating: 4, body: "" }));
    expect((await buyerReviews(db, ref))!.map((l) => [l.variantTitle, l.review?.rating])).toEqual([["M", 3], ["L", 4]]);
    // The database holds the rule without the service.
    const again = { storeId: s.storeId, orderId: ref.orderId, variantId: s.variantId, productId: s.productId, rating: 1 };
    await expect(admin.insert(productReview).values(again)).rejects.toMatchObject({ cause: { constraint_name: "product_review_line_uq" } });
  });

  it("once the seller answered, the buyer can no longer change the review, but a repeated send of the same words is no error", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s));
    const { id } = await only();
    await answerReview(s.owner, id, "Terima kasih, Kak.");
    const answered = await only();
    await expect(submitReview(db, ref, good(s, { rating: 1 }))).rejects.toMatchObject({ code: "answered" });
    expect(await submitReview(db, ref, good(s))).toBe("waiting");
    expect(await only()).toEqual(answered);
    expect(await buyerReviews(db, ref)).toMatchObject([{ review: { reply: "Terima kasih, Kak." } }]);
  });

  it("rating, text and line are checked: 1 to 5, 1,000 characters, plain text, an item of this order", async () => {
    const s = await makeStore("toko-a");
    const elsewhere = await createProduct(s.owner, { title: "Celana", status: "active", variant: { title: "M", price: 1000, stock: 1, weightGrams: 100 } });
    const [notOrdered] = await platform.execute<{ id: number }>(sql`select id::int as id from variant where product_id = ${elsewhere}`);
    const ref = await completed(s);
    for (const rating of [0, 6, 2.5, "", null, undefined, "lima"]) await expect(submitReview(db, ref, good(s, { rating })), String(rating)).rejects.toThrow(/Pilih nilai 1 sampai 5/);
    await expect(submitReview(db, ref, good(s, { body: "x".repeat(1001) }))).rejects.toThrow(/maksimal 1\.000 karakter/);
    await expect(submitReview(db, ref, good(s, { variantId: notOrdered!.id }))).rejects.toMatchObject({ code: "not_found" });
    await expect(submitReview(db, ref, { ...good(s), status: "shown" }), "the state is not the buyer's to send").rejects.toThrow();
    expect(await rows()).toEqual([]);
    // Line ends count once, as the form's own counter does; control and direction characters never reach the page.
    await submitReview(db, ref, good(s, { body: `${"x\r\n".repeat(499)}xx` }));
    expect((await only()).body).toHaveLength(1000);
    await submitReview(db, ref, good(s, { body: "Bagus\u0000\u202e sekali\r\n\r\n\r\n\r\nMakasih\u0007" }));
    expect((await only()).body).toBe("Bagus sekali\n\nMakasih");
  });

  it("RL-REVIEW: the order and the address each have a limit, and nothing is stored while the counter is unavailable", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await expect(withoutCounter(() => submitReview(db, ref, good(s)))).rejects.toMatchObject({ code: "temporarily_unavailable" });
    expect(await rows()).toEqual([]);
    for (let i = 0; i < REVIEW_LIMITS.order.limit; i++) await submitReview(db, ref, good(s, { rating: 1 + (i % 5) }));
    await expect(submitReview(db, ref, good(s))).rejects.toMatchObject({ code: "rate_limited", message: expect.stringMatching(/Coba lagi dalam \d+ detik/) });
    const clientIp = "203.0.113.9";
    const elsewhere = { storeId: s.storeId, orderId: 999_999 };
    for (let i = 0; i < REVIEW_LIMITS.ip.limit; i++) await submitReview(db, { ...elsewhere, orderId: elsewhere.orderId + i }, good(s), { clientIp }).catch((e: { code?: string }) => expect(e.code).toBe("not_reviewable"));
    const second = await completed(s);
    await expect(submitReview(db, second, good(s), { clientIp })).rejects.toMatchObject({ code: "rate_limited" });
    expect(await submitReview(db, second, good(s), { clientIp: "203.0.113.10" })).toBe("waiting");
  });

  it("a review whose buyer data was erased cannot be written or answered again, and the rating stays without a name", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s));
    const { id } = await only();
    await setReviewStatus(s.owner, id, "shown");
    await redactOrders(s.owner, { orderIds: [ref.orderId] });
    expect(await buyerReviews(db, ref)).toBeNull();
    await expect(submitReview(db, ref, good(s))).rejects.toMatchObject({ code: "not_reviewable" });
    await expect(answerReview(s.owner, id, "Terima kasih, Kak Budi.")).rejects.toMatchObject({ code: "redacted" });
    expect(await productReviews(s.sf, s.productId)).toMatchObject({ average: 5, count: 1, reviews: [{ rating: 5, body: "", buyerName: null, reply: null }] });
  });
});

describe("T-170 the product page", () => {
  it("shows only what the seller shows: a waiting or hidden review counts nowhere, and without a shown one there is no rating at all", async () => {
    const s = await makeStore("toko-a");
    expect(await productReviews(s.sf, s.productId)).toBeNull();
    const refs = [await completed(s), await completed(s, undefined, { buyerName: "Siti Aisyah" }), await completed(s, undefined, { buyerName: "081234567890" })];
    for (const [i, ref] of refs.entries()) await submitReview(db, ref, good(s, { rating: 5 - i * 2, body: `Ulasan ${i}` })); // 5, 3, 1
    expect(await productReviews(s.sf, s.productId), "all waiting").toBeNull();
    const [five, three, one] = (await rows()).map((r) => r.id);
    await setReviewStatus(s.owner, five!, "shown");
    await setReviewStatus(s.owner, three!, "shown");
    await answerReview(s.owner, three!, "Terima kasih, Kak.");
    expect(await productReviews(s.sf, s.productId)).toMatchObject({
      average: 4,
      count: 2,
      distribution: [{ rating: 5, count: 1 }, { rating: 4, count: 0 }, { rating: 3, count: 1 }, { rating: 2, count: 0 }, { rating: 1, count: 0 }],
      reviews: [{ rating: 3, body: "Ulasan 1", buyerName: "Siti A.", reply: "Terima kasih, Kak." }, { rating: 5, body: "Ulasan 0", buyerName: "Budi S.", reply: null }],
      page: 1,
      pages: 1,
    });
    await setReviewStatus(s.owner, one!, "shown");
    expect((await productReviews(s.sf, s.productId))!.reviews[0]!.buyerName, "a phone number typed as a name never reaches the page").toBeNull();
    for (const id of [five!, three!, one!]) await setReviewStatus(s.owner, id, "hidden");
    expect(await productReviews(s.sf, s.productId), "all hidden").toBeNull();
    const list = await listReviews(s.owner, { status: "hidden" });
    expect(list.counts).toEqual({ waiting: 0, shown: 0, hidden: 3 });
    expect(list.reviews.map((r) => [r.rating, r.body, r.status]), "the seller still sees every word of a hidden review").toEqual([[1, "Ulasan 2", "hidden"], [3, "Ulasan 1", "hidden"], [5, "Ulasan 0", "hidden"]]);
  });

  it("pages newest first, a number outside the range lands on a real page, and the average has one decimal", async () => {
    const s = await makeStore("toko-a");
    const variantIds = [s.variantId];
    for (let i = 1; i < 12; i++) variantIds.push(await addVariant(s.owner, s.productId, { title: `V${i}`, price: 100_000, stock: 5, weightGrams: 100 }));
    const ref = await completed(s, variantIds);
    await setReviewsAutoShow(s.owner, true);
    for (const [i, variantId] of variantIds.entries()) await submitReview(db, ref, { variantId, rating: i === 0 ? 1 : 5, body: `Ulasan ${i}` });
    const page = async (n?: number) => (await productReviews(s.sf, s.productId, n))!;
    expect(await page()).toMatchObject({ count: 12, average: 4.7, page: 1, pages: 3 }); // 56 / 12 = 4.666…
    expect((await page()).reviews.map((r) => r.body)).toEqual([11, 10, 9, 8, 7].map((i) => `Ulasan ${i}`));
    expect((await page(3)).reviews.map((r) => r.body)).toEqual(["Ulasan 1", "Ulasan 0"]);
    expect(REVIEW_PAGE_SIZE).toBe(5);
    for (const [asked, got] of [[0, 1], [-4, 1], [99, 3], [Number.NaN, 1], [2.9, 2], [1e300, 3]] as const) expect((await page(asked)).page, String(asked)).toBe(got);
  });
});

describe("T-170 the seller's decision", () => {
  it("new reviews wait by default; with the store setting on they are shown at once; waiting ones keep waiting; a changed or hidden one needs the seller again", async () => {
    const s = await makeStore("toko-a");
    const [first, second] = [await completed(s), await completed(s)];
    expect((await listReviews(s.owner)).autoShow).toBe(false);
    expect(await submitReview(db, first, good(s))).toBe("waiting");
    const { id } = await only();
    await setReviewStatus(s.owner, id, "shown");
    expect(await submitReview(db, first, good(s, { body: "Kata yang belum dibaca penjual." })), "new words wait again").toBe("waiting");
    expect(await productReviews(s.sf, s.productId)).toBeNull();

    await setReviewsAutoShow(s.owner, true);
    expect((await listReviews(s.owner)).autoShow).toBe(true);
    expect((await only()).status, "the switch shows nothing by itself").toBe("waiting");
    expect(await submitReview(db, second, good(s))).toBe("shown");
    const other = (await rows())[1]!.id;
    await setReviewStatus(s.owner, other, "hidden");
    expect(await submitReview(db, second, good(s, { body: "Coba lagi." })), "a buyer cannot undo a hidden review").toBe("waiting");
    const actions = (await platform.select({ action: auditLog.action }).from(auditLog).where(sql`${auditLog.action} like 'review.%'`).orderBy(auditLog.id)).map((a) => a.action);
    expect(actions).toEqual([`review.shown:${id}`, "review.auto:on", `review.hidden:${other}`]);
  });

  it("the seller answers once and edits the answer; neither that nor a decision touches the buyer's rating and words", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s, { rating: 2, body: "Jahitannya lepas." }));
    const before = await only();
    await expect(answerReview(s.owner, before.id, "  ")).rejects.toThrow(/Isi balasan/);
    await expect(answerReview(s.owner, before.id, "x".repeat(1001))).rejects.toThrow(/maksimal 1\.000/);
    await answerReview(s.owner, before.id, "Maaf, Kak.");
    const answered = await only();
    await answerReview(s.owner, before.id, "Maaf, Kak. Kami kirim penggantinya.");
    await setReviewStatus(s.owner, before.id, "shown");
    expect(await only()).toMatchObject({ rating: 2, body: "Jahitannya lepas.", buyerName: "Budi S.", status: "shown", reply: "Maaf, Kak. Kami kirim penggantinya.", repliedAt: answered.repliedAt, createdAt: before.createdAt });
  });

  it("a decision or answer on words that changed after the list was drawn is refused", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s));
    const [drawn] = (await listReviews(s.owner)).reviews;
    const expectedUpdatedAt = drawn!.updatedAt.toISOString();
    await submitReview(db, ref, good(s, { rating: 1, body: "Berubah pikiran." }));
    const stale = { code: "stale_edit", message: REVIEW_STALE_EDIT };
    await expect(setReviewStatus(s.owner, drawn!.id, "shown", { expectedUpdatedAt })).rejects.toMatchObject(stale);
    await expect(answerReview(s.owner, drawn!.id, "Terima kasih!", { expectedUpdatedAt })).rejects.toMatchObject(stale);
    expect(await only()).toMatchObject({ status: "waiting", reply: null });
    await setReviewStatus(s.owner, drawn!.id, "shown", { expectedUpdatedAt: (await listReviews(s.owner)).reviews[0]!.updatedAt.toISOString() });
    expect((await only()).status).toBe("shown");
  });

  it("lists newest first in pages, with counts of the whole store", async () => {
    const s = await makeStore("toko-a");
    const other = await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 10, weightGrams: 1000 });
    const ref = await completed(s, [s.variantId, other]);
    await submitReview(db, ref, good(s));
    await submitReview(db, ref, good(s, { variantId: other, rating: 4 }));
    const page = await listReviews(s.owner, { limit: 1 });
    expect(page).toMatchObject({ counts: { waiting: 2, shown: 0, hidden: 0 }, reviews: [{ rating: 4, productTitle: "Kaos toko-a", variantTitle: "L", orderId: ref.orderId, productId: s.productId, buyerName: "Budi S." }] });
    const rest = await listReviews(s.owner, { limit: 1, before: page.nextCursor! });
    expect(rest).toMatchObject({ nextCursor: null, counts: { waiting: 2 }, reviews: [{ rating: 5, variantTitle: "M" }] });
  });

  it("a decision tells where the review stood, and is taken back only while it still stands", async () => {
    const [s, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await submitReview(db, await completed(s), good(s));
    const { id } = (await listReviews(s.owner)).reviews[0]!;
    expect(await setReviewStatus(s.owner, id, "hidden")).toBe("waiting");
    await expect(setReviewStatus(b.owner, id, "waiting", { from: "hidden" })).rejects.toMatchObject({ code: "not_found" });
    expect(await setReviewStatus(s.owner, id, "waiting", { from: "hidden" })).toBe("hidden");
    await setReviewStatus(s.owner, id, "shown");
    await expect(setReviewStatus(s.owner, id, "waiting", { from: "hidden" })).rejects.toMatchObject({ code: "conflict" });
    expect((await listReviews(s.owner)).reviews[0]!.status).toBe("shown");
  });

  it("the average, the count and the tabs follow the stars and the search, over every page", async () => {
    const [s, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const other = await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 10, weightGrams: 1000 });
    const ref = await completed(s, [s.variantId, other]);
    await submitReview(db, ref, good(s));
    await submitReview(db, ref, good(s, { variantId: other, rating: 2, body: "Warnanya pudar" }));
    await submitReview(db, await completed(b), good(b, { rating: 1 }));
    expect(await listReviews(s.owner, { limit: 1 })).toMatchObject({ found: 2, average: 3.5, counts: { waiting: 2 } });
    expect(await listReviews(s.owner, { rating: 2 })).toMatchObject({ found: 1, average: 2, counts: { waiting: 1 }, reviews: [{ rating: 2 }] });
    expect(await listReviews(s.owner, { q: "pudar" })).toMatchObject({ found: 1, average: 2, counts: { waiting: 1 } });
    expect(await listReviews(s.owner, { status: "shown" })).toMatchObject({ found: 0, average: null, counts: { waiting: 2 }, reviews: [] });
  });

  it("finds by words, product, shown name or order number, inside the chosen state, and reads % as a character", async () => {
    const s = await makeStore("toko-a");
    const [first, second] = [await completed(s), await completed(s, undefined, { buyerName: "Siti Aisyah" })];
    await submitReview(db, first, good(s, { body: "Diskon 50% beneran" }));
    await submitReview(db, second, good(s, { body: "Warnanya pudar" }));
    const found = async (q: string, status?: "waiting" | "shown") => (await listReviews(s.owner, { q, status })).reviews.map((r) => r.orderId);
    expect(await found("PUDAR")).toEqual([second.orderId]);
    expect(await found("siti")).toEqual([second.orderId]);
    expect(await found(`#${first.orderId}`)).toEqual([first.orderId]);
    expect(await found("kaos toko-a")).toEqual([second.orderId, first.orderId]);
    expect(await found("%")).toEqual([first.orderId]);
    expect(await found("pudar", "shown")).toEqual([]);
  });

  it("an unpaid subscription reads the reviews and decides nothing", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s));
    const { id } = await only();
    const unpaid: SellerScope = { ...s.owner, billing: { ...s.owner.billing, writable: false } };
    for (const act of [() => setReviewStatus(unpaid, id, "shown"), () => answerReview(unpaid, id, "Halo"), () => setReviewsAutoShow(unpaid, true)]) await expect(act()).rejects.toMatchObject({ code: "billing_read_only" });
    expect((await listReviews(unpaid)).reviews).toHaveLength(1);
  });
});

describe("T-170 two stores", () => {
  /** The same scope on the platform pool, which row-level security does not bind: only the service's own store filter is left. */
  const bare = <T extends SellerScope | StorefrontScope>(scope: T): T => ({ ...scope, exec: platform });

  it("card ratings count the store's own shown reviews only, with row-level security and by the service's own filter alone", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    // Store A: 5 and 4 are shown, one 1 is hidden, one 1 still waits. Store B: one shown 2.
    for (const rating of [5, 4, 1, 1]) await submitReview(db, await completed(a), good(a, { rating }));
    const [five, four, hidden] = await rows();
    await setReviewStatus(a.owner, five!.id, "shown");
    await setReviewStatus(a.owner, four!.id, "shown");
    await setReviewStatus(a.owner, hidden!.id, "hidden");
    await submitReview(db, await completed(b), good(b, { rating: 2 }));
    await setReviewStatus(b.owner, (await rows()).at(-1)!.id, "shown");
    const both = [a.productId, b.productId];
    for (const [label, sfA, sfB] of [["app role", a.sf, b.sf], ["platform role", bare(a.sf), bare(b.sf)]] as const) {
      expect(await productRatings(sfA, both), label).toEqual(new Map([[a.productId, { average: 4.5, count: 2 }]]));
      expect(await productRatings(sfB, both), label).toEqual(new Map([[b.productId, { average: 2, count: 1 }]]));
      expect(await productRatings(sfA, []), label).toEqual(new Map());
    }
    await setReviewStatus(b.owner, (await rows()).at(-1)!.id, "hidden");
    expect(await productRatings(b.sf, both), "no shown review, no entry").toEqual(new Map());
  });

  it("neither store reads, decides or answers the other's reviews, with row-level security and by the service's own filter alone", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const [refA, refB] = [await completed(a), await completed(b)];
    await submitReview(db, refA, good(a, { body: "Milik A" }));
    await submitReview(db, refB, good(b, { body: "Milik B" }));
    const [rowA, rowB] = await rows();
    await setReviewStatus(a.owner, rowA!.id, "shown");
    await setReviewStatus(b.owner, rowB!.id, "shown");
    for (const [label, owner, sf] of [["app role", a.owner, a.sf], ["platform role", bare(a.owner), bare(a.sf)]] as const) {
      const list = await listReviews(owner);
      expect(list.reviews.map((r) => r.body), label).toEqual(["Milik A"]);
      expect(list.counts, label).toEqual({ waiting: 0, shown: 1, hidden: 0 });
      expect(await productReviews(sf, b.productId), label).toBeNull();
      await expect(setReviewStatus(owner, rowB!.id, "hidden"), label).rejects.toMatchObject({ code: "not_found" });
      await expect(answerReview(owner, rowB!.id, "Halo"), label).rejects.toMatchObject({ code: "not_found" });
    }
    // A link's order belongs to one store; the same number under another store is no order at all.
    for (const [label, exec] of [["app role", db], ["platform role", platform]] as const) {
      const mixed = { storeId: a.storeId, orderId: refB.orderId };
      expect(await buyerReviews(exec, mixed), label).toBeNull();
      await expect(submitReview(exec, mixed, good(b)), label).rejects.toMatchObject({ code: "not_reviewable" });
    }
    await setReviewsAutoShow(a.owner, true);
    expect(await platform.select({ id: store.id, auto: store.reviewsAutoShow }).from(store).orderBy(store.id)).toEqual([{ id: a.storeId, auto: true }, { id: b.storeId, auto: false }]);
    expect((await rows())[1]).toMatchObject({ body: "Milik B", status: "shown", reply: null });
    // Row-level security alone, with no store filter in the statement.
    expect(await withStore(db, a.storeId, (tx) => tx.select({ body: productReview.body }).from(productReview))).toEqual([{ body: "Milik A" }]);
    // The database refuses a review that mixes two stores, for any role.
    const line = { orderId: refB.orderId, variantId: b.variantId, rating: 5 };
    await admin.delete(productReview);
    await expect(admin.insert(productReview).values({ ...line, storeId: a.storeId, productId: a.productId })).rejects.toMatchObject({ cause: { constraint_name: "product_review_order_fk" } });
    await expect(admin.insert(productReview).values({ ...line, storeId: b.storeId, productId: a.productId })).rejects.toMatchObject({ cause: { constraint_name: "product_review_product_fk" } });
  });

  it("the app role cannot move a review to another order, product or date, nor delete one", async () => {
    const s = await makeStore("toko-a");
    const ref = await completed(s);
    await submitReview(db, ref, good(s));
    const denied = { cause: { code: "42501" } };
    for (const set of [{ orderId: 1 }, { productId: 1 }, { variantId: 1 }, { createdAt: new Date() }]) await expect(withStore(db, s.storeId, (tx) => tx.update(productReview).set(set)), Object.keys(set)[0]).rejects.toMatchObject(denied);
    await expect(withStore(db, s.storeId, (tx) => tx.delete(productReview))).rejects.toMatchObject(denied);
  });
});

describe("D-116 the reviews on a home page", () => {
  it("are the newest shown ones with words of products on sale, a low rating included, of this store only", async () => {
    const [s, other] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await setReviewsAutoShow(s.owner, true);
    await setReviewsAutoShow(other.owner, true);
    const topi = await createProduct(s.owner, { title: "Topi", status: "active", variant: { title: "M", price: 50_000, stock: 5, weightGrams: 200 } });
    const topiVariant = (await platform.query.variant.findFirst({ where: (v, { eq }) => eq(v.productId, topi) }))!.id;
    for (const [rating, body, variantId] of [[5, "Bahannya adem.", s.variantId], [2, "Ukurannya kekecilan.", topiVariant], [4, "", s.variantId]] as const) await submitReview(db, await completed(s, [variantId]), { variantId, rating, body });
    await submitReview(db, await completed(other), good(other));
    expect((await latestReviews(s.sf)).map((r) => [r.rating, r.body, r.buyerName, r.productTitle])).toEqual([[2, "Ukurannya kekecilan.", "Budi S.", "Topi"], [5, "Bahannya adem.", "Budi S.", "Kaos toko-a"]]);
    expect(await latestReviews(s.sf, 1)).toHaveLength(1);
    await platform.update(product).set({ status: "draft" }).where(eq(product.id, topi));
    expect((await latestReviews(s.sf)).map((r) => r.productTitle)).toEqual(["Kaos toko-a"]);
    await platform.update(productReview).set({ status: "hidden" }).where(eq(productReview.storeId, s.storeId));
    expect(await latestReviews(s.sf)).toEqual([]);
  });
});
