// M2 `notify` track (T-36, PR-21). Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { order, orderSellerRefund, paymentProof, store } from "../../schema.ts";

/** Mails about one order that `order.notify` renders. */
export const ORDER_MAIL_EVENTS = ["created", "confirmed", "shipped", "cancelled", "refunded", "paid", "proof_rejected"] as const;
export type OrderMailEvent = (typeof ORDER_MAIL_EVENTS)[number];
/** T-205 (N-02): parcel states the owners are told about, several orders in one mail (`shipping/alerts.ts`). */
export const SHIPMENT_ALERTS = ["booking_failed", "booking_unknown", "awaiting_balance", "parcel_problem", "returning", "returned"] as const;
export type ShipmentAlert = (typeof SHIPMENT_ALERTS)[number];
export const NOTIFY_EVENTS = [...ORDER_MAIL_EVENTS, ...SHIPMENT_ALERTS] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];
export const NOTIFY_RECIPIENTS = ["buyer", "seller"] as const;
export type NotifyRecipient = (typeof NOTIFY_RECIPIENTS)[number];

/**
 * One row per e-mail actually handed to the Mailer, written in the same transaction
 * as the mail. The unique key makes a re-run of the job (lost lease, retry after a
 * partial failure) skip addresses that were already notified: at most one mail per
 * order, event and address, for `refunded` per refund (T-138) and for `proof_rejected` per proof.
 */
export const orderNotification = pgTable(
  "order_notification",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    event: text("event", { enum: NOTIFY_EVENTS }).notNull(),
    recipient: text("recipient", { enum: NOTIFY_RECIPIENTS }).notNull(),
    toEmail: text("to_email").notNull(),
    /**
     * T-138 (decision 26): the refund a `refunded` mail is about; null for every other event. The key below ties it to the same store and order.
     * It cascades: refunds are append-only (`payment_evidence_guard`), so only the demo reset (`reset_demo_payments`) ever deletes one.
     */
    refundId: bigint("refund_id", { mode: "number" }),
    /** T-205 (N-01): the transfer proof a `proof_rejected` mail is about; null for every other event. It cascades for the demo reset, as the refund does. */
    proofId: uuid("proof_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "order_notification_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    foreignKey({ name: "order_notification_refund_fk", columns: [t.storeId, t.orderId, t.refundId], foreignColumns: [orderSellerRefund.storeId, orderSellerRefund.orderId, orderSellerRefund.id] }).onDelete("cascade"),
    foreignKey({ name: "order_notification_proof_fk", columns: [t.storeId, t.proofId], foreignColumns: [paymentProof.storeId, paymentProof.id] }).onDelete("cascade"),
    unique("order_notification_uq").on(t.orderId, t.event, t.recipient, t.toEmail, t.refundId, t.proofId).nullsNotDistinct(),
    check("order_notification_event_chk", sql`${t.event} in ('created', 'confirmed', 'shipped', 'cancelled', 'refunded', 'paid', 'proof_rejected', 'booking_failed', 'booking_unknown', 'awaiting_balance', 'parcel_problem', 'returning', 'returned')`),
    check("order_notification_refund_chk", sql`(${t.event} = 'refunded') = (${t.refundId} is not null) and (${t.event} <> 'refunded' or ${t.recipient} = 'buyer')`),
    check("order_notification_proof_chk", sql`(${t.event} = 'proof_rejected') = (${t.proofId} is not null) and (${t.event} not in ('paid', 'proof_rejected') or ${t.recipient} = 'buyer')`),
    check("order_notification_recipient_chk", sql`${t.recipient} in ('buyer', 'seller')`),
  ],
);
