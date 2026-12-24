// T-191 (D-107, PR-15): the store's own notes and what its goods cost. Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { order, orderLine, variant } from "../../schema.ts";

export const NOTE_SUBJECTS = ["order", "customer"] as const;
export type NoteSubject = (typeof NOTE_SUBJECTS)[number];
export const NOTE_MAX = 1000;

/**
 * A note a colleague left on an order or on a customer. Free text about a buyer, so it is buyer data: never shown to the buyer, never copied to the audit
 * log, and deleted with the order it hangs on (`scrubOrders`). A customer is no row of its own (T-166), so a customer's note hangs on the newest order the
 * customer had when it was written. No UPDATE: a note is written or deleted.
 */
export const orderNote = pgTable(
  "order_note",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    subject: text("subject", { enum: NOTE_SUBJECTS }).notNull(),
    body: text("body").notNull(),
    authorUserId: text("author_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "order_note_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    index("order_note_order_idx").on(t.storeId, t.orderId, t.id),
    check("order_note_subject_chk", sql`${t.subject} in ('order', 'customer')`),
    check("order_note_body_chk", sql`length(btrim(${t.body})) >= 1 and char_length(${t.body}) <= 1000`),
  ],
);

/**
 * What one unit of a variant costs the store. A table of its own, not a column of `variant`: staff and the storefront read whole variant rows, and only the
 * owner may see a cost (`finance.read`). No row = not filled in, which is not the same as Rp 0.
 */
export const variantCost = pgTable(
  "variant_cost",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    costIdr: bigint("cost_idr", { mode: "number" }).notNull(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.variantId] }),
    foreignKey({ name: "variant_cost_variant_fk", columns: [t.storeId, t.variantId], foreignColumns: [variant.storeId, variant.id] }),
    check("variant_cost_idr_chk", sql`${t.costIdr} between 0 and 1000000000000`),
  ],
);

/** The cost of one unit when the line was sold, copied by the trigger `order_line_cost_copy` for every way an order is made. No row = the cost was not known then. */
export const orderLineCost = pgTable(
  "order_line_cost",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    unitCostIdr: bigint("unit_cost_idr", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.variantId] }),
    foreignKey({ name: "order_line_cost_line_fk", columns: [t.orderId, t.variantId], foreignColumns: [orderLine.orderId, orderLine.variantId] }),
    foreignKey({ name: "order_line_cost_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    index("order_line_cost_store_idx").on(t.storeId, t.orderId),
    check("order_line_cost_idr_chk", sql`${t.unitCostIdr} between 0 and 1000000000000`),
  ],
);
