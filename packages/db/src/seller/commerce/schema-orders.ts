// M2 orders track tables (see AGENTS.md "Parallel tracks"). Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";
import { order, orderLine, variant, type OrderStatus } from "../../schema.ts";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** One row per order status transition, written in the same transaction as the transition (IAM-5). */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    /** Tracking number, cancellation reason or payment note; free text shown to the seller. */
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "order_status_history_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    index("order_status_history_order_idx").on(t.storeId, t.orderId),
  ],
);

/** Every manual stock movement (seller adjustment, cancellation restock, checked return), with actor and reason. */
export const stockAdjustment = pgTable(
  "stock_adjustment",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    /** Set when the movement is a cancellation restock or the sellable goods of a return. */
    orderId: bigint("order_id", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "stock_adjustment_variant_fk", columns: [t.storeId, t.variantId], foreignColumns: [variant.storeId, variant.id] }),
    foreignKey({ name: "stock_adjustment_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    index("stock_adjustment_variant_idx").on(t.storeId, t.variantId),
    check("stock_adjustment_delta_chk", sql`${t.delta} <> 0`),
  ],
);

/** T-107: how the seller paid a refund back (labels in Seller Admin). */
export const SELLER_REFUND_METHODS = ["bank_transfer", "autolaris", "cash", "other"] as const;
export type SellerRefundMethod = (typeof SELLER_REFUND_METHODS)[number];

/**
 * T-107 (ADR-0013 decision 26, C-P9): a refund the SELLER made outside Bukalaris, recorded on an order of a store on its own accounts. A record
 * only: Bukalaris moves no money and calls no refund endpoint. Append-only; the database refuses a record for a platform-held order, for an order
 * no payment ever arrived for, and above what the buyer paid (`order_seller_refund_guard`, migrations 0022 and 0043).
 */
export const orderSellerRefund = pgTable(
  "order_seller_refund",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    amountIdr: bigint("amount_idr", { mode: "number" }).notNull(),
    /** The day the seller paid the refund (WIB calendar day, typed by the seller). */
    refundedOn: date("refunded_on").notNull(),
    method: text("method", { enum: SELLER_REFUND_METHODS }).notNull(),
    /** The seller's own transfer reference, optional. */
    reference: text("reference"),
    reason: text("reason").notNull(),
    recordedByUserId: text("recorded_by_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "order_seller_refund_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    // T-138 review: the key a refund mail's notification names (store, order and refund together); it also serves the per-order reads.
    unique("order_seller_refund_order_uq").on(t.storeId, t.orderId, t.id),
    check(
      "order_seller_refund_chk",
      sql`${t.amountIdr} > 0 and ${t.method} in ('bank_transfer', 'autolaris', 'cash', 'other') and length(${t.reason}) between 5 and 500 and (${t.reference} is null or length(${t.reference}) between 1 and 120)`,
    ),
  ],
);

/** How a store owner ends an order they shipped with a waybill of their own (T-193). */
export const OWN_WAYBILL_OUTCOMES = ["completed", "returned"] as const satisfies readonly OrderStatus[];

/**
 * T-193: the owner's word on a parcel no courier account reports on. Append-only, one per order, and the only way the seller login moves an order from
 * `shipped` to `completed` or `returned`: `order_status_guard` asks for the record of this transaction, and `order_own_waybill_end_guard` checks who
 * may write it, for which order and which day (migration 0051).
 */
export const orderOwnWaybillEnd = pgTable(
  "order_own_waybill_end",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    outcome: text("outcome", { enum: OWN_WAYBILL_OUTCOMES }).notNull(),
    /** The WIB day the parcel arrived or came back, typed by the owner. For reading only: money, waiting times and reports use the time of the record. */
    happenedOn: date("happened_on").notNull(),
    reason: text("reason").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "order_own_waybill_end_pk", columns: [t.storeId, t.orderId] }),
    foreignKey({ name: "order_own_waybill_end_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    check("order_own_waybill_end_chk", sql`${t.outcome} in ('completed', 'returned') and length(btrim(${t.reason})) between 5 and 500`),
  ],
);

/**
 * T-204 (S-03): the store's own note that the courier paid out a delivered COD order. Append-only and per order: an odd `seq` says the money arrived
 * (`received_on`, the day typed by the store), an even one takes that back with a reason, so the last row is the state. `order_cod_payout_guard`
 * checks order, day, writer and sequence. It moves no money, no status, no commission and no ledger entry (D-27, D-32).
 */
export const orderCodPayout = pgTable(
  "order_cod_payout",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    seq: integer("seq").notNull(),
    receivedOn: date("received_on"),
    /** What the courier calls the payout, for finding it again in the courier account. */
    courierRef: text("courier_ref"),
    reason: text("reason"),
    actorUserId: text("actor_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "order_cod_payout_pk", columns: [t.storeId, t.orderId, t.seq] }),
    foreignKey({ name: "order_cod_payout_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    check("order_cod_payout_chk", sql`${t.seq} > 0 and (${t.seq} % 2 = 1) = (${t.receivedOn} is not null) and (${t.seq} % 2 = 0) = (${t.reason} is not null)
      and (${t.reason} is null or length(btrim(${t.reason})) between 5 and 300)
      and (${t.courierRef} is null or (${t.receivedOn} is not null and length(btrim(${t.courierRef})) between 1 and 100))`),
  ],
);

/**
 * T-194: the goods of a returned order, one row per stock-tracked line, written by the trigger `order_return_lines` when the order becomes `returned`.
 * `sellable` is null until a person looked at them; the units that can be sold then go back to stock, the rest is damaged. Decided once
 * (`order_return_line_guard`). An order returned before migration 0051 has no rows: its goods went back to stock at once.
 */
export const orderReturnLine = pgTable(
  "order_return_line",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    sellable: integer("sellable"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "order_return_line_pk", columns: [t.orderId, t.variantId] }),
    foreignKey({ name: "order_return_line_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    foreignKey({ name: "order_return_line_line_fk", columns: [t.orderId, t.variantId], foreignColumns: [orderLine.orderId, orderLine.variantId] }),
    index("order_return_line_open_idx").on(t.storeId, t.orderId).where(sql`${t.sellable} is null`),
    check("order_return_line_chk", sql`${t.quantity} > 0 and (${t.sellable} is null or ${t.sellable} between 0 and ${t.quantity}) and (${t.sellable} is null) = (${t.decidedBy} is null) and (${t.sellable} is null) = (${t.decidedAt} is null)`),
  ],
);
