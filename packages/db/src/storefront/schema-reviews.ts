// T-170: product reviews. One row per order line, written by the buyer through the signed order link; the seller only decides whether it is shown and may
// answer. The name, the words and the answer are buyer data (BUYER_DATA_INVENTORY): a redaction clears them and keeps the rating. Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { order, orderLine, product } from "../schema.ts";

export const REVIEW_STATUSES = ["waiting", "shown", "hidden"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const productReview = pgTable(
  "product_review",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    /** The variant's product, frozen here for the product page's reads. */
    productId: bigint("product_id", { mode: "number" }).notNull(),
    rating: integer("rating").notNull(),
    body: text("body").notNull().default(""),
    /** Already shortened to what the page shows ("Budi S."); null after a redaction or when the order's name cannot be shortened safely. */
    buyerName: text("buyer_name"),
    status: text("status", { enum: REVIEW_STATUSES }).notNull().default("waiting"),
    reply: text("reply"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Moves with every change by the buyer or the seller: the seller never approves words that changed after the list was drawn. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("product_review_line_uq").on(t.orderId, t.variantId),
    // The order names the store and the line names the order, so both together keep a review inside its own store.
    foreignKey({ name: "product_review_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    foreignKey({ name: "product_review_line_fk", columns: [t.orderId, t.variantId], foreignColumns: [orderLine.orderId, orderLine.variantId] }),
    foreignKey({ name: "product_review_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }),
    index("product_review_product_idx").on(t.storeId, t.productId, t.status, t.createdAt),
    check("product_review_rating_chk", sql`${t.rating} between 1 and 5`),
    check("product_review_status_chk", sql`${t.status} in ('waiting', 'shown', 'hidden')`),
    check(
      "product_review_text_chk",
      sql`length(${t.body}) <= 1000 and (${t.reply} is null) = (${t.repliedAt} is null) and (${t.reply} is null or length(btrim(${t.reply})) between 1 and 1000)`,
    ),
  ],
);
