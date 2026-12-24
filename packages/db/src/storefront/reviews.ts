import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import type { BuyerOrderRef } from "../payments/seller.ts";
import { hit, type LimitRule } from "../platform/rate-limit.ts";
import { DomainError, requireCap, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { inStore, withStore } from "../platform/tenant.ts";
import { auditLog, order, orderLine, productReview, store, variant, type OrderStatus } from "../schema.ts";
import { lockProduct } from "../seller/commerce/catalog.ts";
import { REDACTED } from "../seller/commerce/privacy.ts";
import { reviewMatching } from "../seller/commerce/search.ts";
import { STORE_BUSY } from "./content.ts";
import type { ReviewStatus } from "./schema-reviews.ts";

export { REVIEW_STATUSES, type ReviewStatus } from "./schema-reviews.ts";

// T-170: product reviews. The buyer writes one review per line of a completed order through the signed order link; the seller shows or hides it and
// may answer, and no function here lets a seller touch the rating or the words. The order row is the lock of all its reviews: the buyer's write, the
// seller's decision and a redaction take it first, so none of them works on words the other is replacing.

export const REVIEW_TEXT_MAX = 1000;
export const REVIEW_PAGE_SIZE = 5;
/** RL-REVIEW (doc 16): an order has at most `CART_MAX_LINES` (30) lines to review. */
export const REVIEW_LIMITS = { order: { limit: 30, windowSec: 3600 }, ip: { limit: 60, windowSec: 3600 } } as const;
export const REVIEW_STALE_EDIT = "Ulasan ini sudah berubah setelah kamu membukanya. Halaman ini sekarang menampilkan versi terbaru; baca lagi sebelum melanjutkan.";

/** Plain text for a public page: no control or direction-override characters, and never more than one blank line in a row. */
const plain = (v: unknown) =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\n{3,}/g, "\n\n").trim() : v;

/** "budi santoso" → "Budi S.": all a public page may show. Null when the first word is not a plain name (an e-mail, a number, one very long word). */
export function shortBuyerName(name: string): string | null {
  const words = name.normalize("NFC").trim().split(/\s+/);
  const first = words[0]!;
  if (!/^\p{L}[\p{L}\p{M}.'’-]{0,19}$/u.test(first)) return null;
  const initial = words.length > 1 ? /^\p{L}/u.exec(words.at(-1)!)?.[0] : undefined;
  return first[0]!.toUpperCase() + first.slice(1) + (initial ? ` ${initial.toUpperCase()}.` : "");
}

// ── Buyer: the signed order link ───────────────────────────────────────────────────────

/** Why this order takes no review; null when it does. */
function refusal(o: { status: OrderStatus; testOrder: boolean; buyerName: string }): string | null {
  if (o.testOrder) return "Pesanan uji tidak bisa diulas.";
  if (o.status === "cancelled" || o.status === "returned") return "Pesanan yang dibatalkan atau dikembalikan tidak bisa diulas.";
  if (o.status !== "completed") return "Ulasan bisa ditulis setelah pesanan selesai.";
  return o.buyerName === REDACTED ? "Data pembeli pesanan ini sudah dihapus, jadi ulasan tidak bisa ditulis lagi." : null;
}
const orderFacts = { status: order.status, testOrder: order.testOrder, buyerName: order.buyerName };
const isOrder = (ref: BuyerOrderRef) => and(eq(order.storeId, ref.storeId), eq(order.id, ref.orderId));

export type BuyerReviewLine = { variantId: number; productTitle: string; variantTitle: string; review: { rating: number; body: string; status: ReviewStatus; reply: string | null } | null };

/** The lines of an order its buyer may review, each with the review written so far; null for an order that takes none. */
export async function buyerReviews(exec: Executor, ref: BuyerOrderRef): Promise<BuyerReviewLine[] | null> {
  return withStore(exec, ref.storeId, async (tx) => {
    const [o] = await tx.select(orderFacts).from(order).where(isOrder(ref));
    if (!o || refusal(o)) return null;
    return tx
      .select({
        variantId: orderLine.variantId,
        productTitle: orderLine.productTitle,
        variantTitle: orderLine.variantTitle,
        review: { rating: productReview.rating, body: productReview.body, status: productReview.status, reply: productReview.reply },
      })
      .from(orderLine)
      .leftJoin(productReview, and(eq(productReview.orderId, orderLine.orderId), eq(productReview.variantId, orderLine.variantId)))
      .where(and(eq(orderLine.storeId, ref.storeId), eq(orderLine.orderId, ref.orderId)))
      .orderBy(asc(orderLine.variantId));
  });
}

async function limitReviews(exec: Executor, orderId: number, clientIp: string | undefined) {
  const hits: { key: string; rule: LimitRule }[] = [{ key: `review:order:${orderId}`, rule: REVIEW_LIMITS.order }, ...(clientIp ? [{ key: `review:ip:${clientIp}`, rule: REVIEW_LIMITS.ip }] : [])];
  const results = await Promise.all(hits.map((h) => hit(exec, h.key, h.rule)));
  const over = results.filter((r, i) => r.count > hits[i]!.rule.limit);
  if (over.length) throw new DomainError("rate_limited", `Terlalu sering mengirim ulasan. Coba lagi dalam ${Math.max(...over.map((r) => r.retryAfterSec))} detik.`);
}

const RATE = "Pilih nilai 1 sampai 5.";
const reviewInput = z.strictObject({
  variantId: z.coerce.number().int().positive(),
  rating: z.coerce.number(RATE).int(RATE).min(1, RATE).max(5, RATE),
  body: z.preprocess(plain, z.string().max(REVIEW_TEXT_MAX, "Ulasan maksimal 1.000 karakter.")),
});

/**
 * Write or replace the review of one order line (RL-REVIEW first). The same content sent twice changes nothing, so a repeated submit is safe even after
 * the seller answered; any other change is refused by then. Words the seller has not seen wait for approval unless the store shows reviews at once, and a
 * hidden review never returns to the page without the seller. Returns the resulting state.
 */
export async function submitReview(exec: Executor, ref: BuyerOrderRef, raw: unknown, ctx: { clientIp?: string | undefined } = {}): Promise<ReviewStatus> {
  await limitReviews(exec, ref.orderId, ctx.clientIp);
  const { variantId, rating, body } = reviewInput.parse(raw);
  return withStore(exec, ref.storeId, async (tx) => {
    const [o] = await tx.select(orderFacts).from(order).where(isOrder(ref)).for("update");
    const refused = o ? refusal(o) : "Pesanan tidak ditemukan.";
    if (refused) throw new DomainError("not_reviewable", refused);
    const [line] = await tx
      .select({ productId: variant.productId, autoShow: store.reviewsAutoShow })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .innerJoin(store, eq(store.id, orderLine.storeId))
      .where(and(eq(orderLine.storeId, ref.storeId), eq(orderLine.orderId, ref.orderId), eq(orderLine.variantId, variantId)));
    if (!line) throw new DomainError("not_found", "Barang ini tidak ada di pesanan Anda.");
    const [before] = await tx.select().from(productReview).where(and(eq(productReview.storeId, ref.storeId), eq(productReview.orderId, ref.orderId), eq(productReview.variantId, variantId)));
    if (before?.rating === rating && before.body === body) return before.status;
    if (before?.reply) throw new DomainError("answered", "Penjual sudah membalas ulasan ini, jadi ulasannya tidak bisa diubah lagi.");
    const status: ReviewStatus = line.autoShow && before?.status !== "hidden" ? "shown" : "waiting";
    const written = { rating, body, buyerName: shortBuyerName(o!.buyerName), status, updatedAt: new Date() };
    await tx
      .insert(productReview)
      .values({ storeId: ref.storeId, orderId: ref.orderId, variantId, productId: line.productId, ...written })
      .onConflictDoUpdate({ target: [productReview.orderId, productReview.variantId], set: written });
    return status;
  });
}

// ── Storefront: the product page ───────────────────────────────────────────────────────

export type ProductReviews = {
  /** One decimal, as the page and its structured data show it. */
  average: number;
  count: number;
  /** From 5 down to 1. */
  distribution: { rating: number; count: number }[];
  reviews: { rating: number; body: string; buyerName: string | null; reply: string | null; createdAt: Date }[];
  page: number;
  pages: number;
};

/** The shown reviews of one product, newest first, a page at a time; null when none is shown, so no page can draw a rating nobody gave. */
export async function productReviews(scope: StorefrontScope, productId: number, page = 1): Promise<ProductReviews | null> {
  return inStore(scope, async ({ exec: tx }) => {
    const shown = and(eq(productReview.storeId, scope.storeId), eq(productReview.productId, productId), eq(productReview.status, "shown"));
    const totals = new Map(
      (await tx.select({ rating: productReview.rating, n: sql<number>`count(*)`.mapWith(Number) }).from(productReview).where(shown).groupBy(productReview.rating)).map((r) => [r.rating, r.n]),
    );
    const distribution = [5, 4, 3, 2, 1].map((rating) => ({ rating, count: totals.get(rating) ?? 0 }));
    const count = distribution.reduce((n, d) => n + d.count, 0);
    if (count === 0) return null;
    const pages = Math.ceil(count / REVIEW_PAGE_SIZE);
    const at = Math.min(Math.max(Math.trunc(page) || 1, 1), pages);
    const reviews = await tx
      .select({ rating: productReview.rating, body: productReview.body, buyerName: productReview.buyerName, reply: productReview.reply, createdAt: productReview.createdAt })
      .from(productReview)
      .where(shown)
      .orderBy(desc(productReview.createdAt), desc(productReview.id))
      .limit(REVIEW_PAGE_SIZE)
      .offset((at - 1) * REVIEW_PAGE_SIZE); // lazy: page numbers, no id in the URL (D-8); past some thousand reviews of one product use a keyset cursor (D-51)
    return { average: Math.round((distribution.reduce((n, d) => n + d.rating * d.count, 0) / count) * 10) / 10, count, distribution, reviews, page: at, pages };
  });
}

/** Average and number of the shown reviews of the given products, for product cards; a product without a shown review is absent. */
export async function productRatings(scope: StorefrontScope, productIds: readonly number[]): Promise<Map<number, { average: number; count: number }>> {
  if (productIds.length === 0) return new Map();
  const rows = await inStore(scope, ({ exec: tx }) =>
    tx
      .select({ productId: productReview.productId, sum: sql<number>`sum(${productReview.rating})`.mapWith(Number), count: sql<number>`count(*)`.mapWith(Number) })
      .from(productReview)
      .where(and(eq(productReview.storeId, scope.storeId), inArray(productReview.productId, [...productIds]), eq(productReview.status, "shown")))
      .groupBy(productReview.productId),
  );
  return new Map(rows.map((r) => [r.productId, { average: Math.round((r.sum / r.count) * 10) / 10, count: r.count }]));
}

// ── Seller: decide and answer ──────────────────────────────────────────────────────────

/** The store's reviews, newest first unless `oldest`, hidden ones included. `counts` stand on the tabs, so they follow the search and the stars; `average` and `found` cover every page of the list. */
export async function listReviews(scope: SellerScope, { status, before, q, rating, oldest = false, limit = 20 }: { status?: ReviewStatus | undefined; /** The last review of the page before. */ before?: number | undefined; oldest?: boolean | undefined; /** Words, product, shown name or order number. */ q?: string | undefined; rating?: number | undefined; limit?: number } = {}) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async ({ exec: tx }) => {
    const own = and(eq(productReview.storeId, scope.storeId), rating ? eq(productReview.rating, rating) : undefined, reviewMatching(q));
    const line = and(eq(orderLine.storeId, productReview.storeId), eq(orderLine.orderId, productReview.orderId), eq(orderLine.variantId, productReview.variantId));
    const rows = await tx
      .select({
        id: productReview.id,
        status: productReview.status,
        rating: productReview.rating,
        body: productReview.body,
        buyerName: productReview.buyerName,
        reply: productReview.reply,
        createdAt: productReview.createdAt,
        updatedAt: productReview.updatedAt,
        orderId: productReview.orderId,
        productId: productReview.productId,
        productTitle: orderLine.productTitle,
        variantTitle: orderLine.variantTitle,
      })
      .from(productReview)
      .innerJoin(orderLine, line)
      .where(and(own, status ? eq(productReview.status, status) : undefined, before ? (oldest ? gt : lt)(productReview.id, before) : undefined))
      .orderBy((oldest ? asc : desc)(productReview.id))
      .limit(limit + 1);
    const totals = await tx.select({ status: productReview.status, n: sql<number>`count(*)`.mapWith(Number), stars: sql<number>`sum(${productReview.rating})`.mapWith(Number) }).from(productReview).innerJoin(orderLine, line).where(own).groupBy(productReview.status);
    const [s] = await tx.select({ autoShow: store.reviewsAutoShow }).from(store).where(eq(store.id, scope.storeId));
    const reviews = rows.slice(0, limit);
    const listed = totals.filter((t) => !status || t.status === status);
    const found = listed.reduce((n, t) => n + t.n, 0);
    return {
      reviews,
      found,
      average: found ? Math.round((listed.reduce((n, t) => n + t.stars, 0) / found) * 10) / 10 : null,
      nextCursor: rows.length > limit ? reviews.at(-1)!.id : null,
      counts: { waiting: 0, shown: 0, hidden: 0, ...Object.fromEntries(totals.map((t) => [t.status, t.n])) } as Record<ReviewStatus, number>,
      autoShow: s!.autoShow,
    };
  });
}

/** Lock a review through its order and refuse a decision on words that changed after the seller's page was drawn (as SC-03, D-44). */
async function lockReview(tx: Executor, storeId: number, id: number, expected: string | undefined) {
  const ofReview = sql`(select ${productReview.orderId} from ${productReview} where ${productReview.storeId} = ${storeId} and ${productReview.id} = ${id})`;
  const [o] = await tx.select({ buyerName: order.buyerName }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, ofReview))).for("update");
  const [r] = await tx.select().from(productReview).where(and(eq(productReview.storeId, storeId), eq(productReview.id, id)));
  if (!o || !r) throw new DomainError("not_found", "Ulasan tidak ditemukan.");
  if (expected !== undefined && expected !== r.updatedAt.toISOString()) throw new DomainError("stale_edit", REVIEW_STALE_EDIT);
  return { ...r, redacted: o.buyerName === REDACTED };
}

/** Show or hide one review on the product page and return where it stood. `from`: change it only while it still stands there, which is how "Urungkan" puts it back (also to `waiting`). */
export async function setReviewStatus(scope: SellerScope, id: number, status: ReviewStatus, opts: { expectedUpdatedAt?: string; from?: ReviewStatus } = {}): Promise<ReviewStatus> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async ({ exec: tx }) => {
    const r = await lockReview(tx, scope.storeId, id, opts.expectedUpdatedAt);
    if (opts.from && r.status !== opts.from) throw new DomainError("conflict", "Status ulasan ini sudah diubah lagi. Ubah langsung di daftarnya.");
    if (r.status === status) return r.status;
    await tx.update(productReview).set({ status, updatedAt: new Date() }).where(and(eq(productReview.storeId, scope.storeId), eq(productReview.id, id)));
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `review.${status}:${id}` });
    return r.status;
  });
}

const replyInput = z.preprocess(plain, z.string("Isi balasanmu.").min(1, "Isi balasanmu.").max(REVIEW_TEXT_MAX, "Balasan maksimal 1.000 karakter."));
/** Answer one review, or edit the answer; from then on the buyer can no longer change it. Refused once the buyer's data is erased: nothing may name the buyer again. */
export async function answerReview(scope: SellerScope, id: number, raw: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  const reply = replyInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    const r = await lockReview(tx, scope.storeId, id, opts.expectedUpdatedAt);
    if (r.redacted) throw new DomainError("redacted", "Data pembeli ulasan ini sudah dihapus, jadi ulasannya tidak bisa dibalas.");
    if (r.reply === reply) return;
    const now = new Date();
    await tx.update(productReview).set({ reply, repliedAt: r.repliedAt ?? now, updatedAt: now }).where(and(eq(productReview.storeId, scope.storeId), eq(productReview.id, id)));
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `review.reply:${id}` });
  });
}

/** Whether new reviews are shown at once (true) or wait for the seller (false, the default). Reviews that already wait keep waiting. */
export async function setReviewsAutoShow(scope: SellerScope, autoShow: boolean): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    await lockProduct(tx, () => tx.update(store).set({ reviewsAutoShow: autoShow }).where(eq(store.id, scope.storeId)), STORE_BUSY);
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `review.auto:${autoShow ? "on" : "off"}` });
  });
}
