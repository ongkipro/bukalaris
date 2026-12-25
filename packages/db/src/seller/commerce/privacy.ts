import { createHash } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, ne, or, sql, TransactionRollbackError, type SQL, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import type { Executor, Tx } from "../../client.ts";
import { normalizeEmail, phoneLookupKey } from "../../buyer/normalize.ts";
import { phoneKeyEquals } from "../../buyer/normalize-sql.ts";
import { revokeOrderDigitalGrantsInTx } from "./digital.ts";
import {
  auditLog,
  checkoutSession,
  order,
  orderLine,
  orderNote,
  orderNotification,
  orderRedaction,
  orderSignalContext,
  orderStatusHistory,
  productReview,
  shipment,
  signalEvent,
  store,
  type OrderStatus,
  type RedactionSource,
} from "../../schema.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore, withStore } from "../../platform/tenant.ts";
import { isKnownCategory, KNOWN_CATEGORIES } from "../../shipping/parcel-state.ts";

// Buyer data export and redaction (T-43, SEC-19, PRIV-4). Engineering mechanism only: it
// gives the store owner a way to locate, hand over and irreversibly remove one buyer's
// personal data inside their store; whether and when to use it is the privacy owner's
// decision (docs/13-COMPLIANCE-PRIVACY.md). Redaction replaces contact fields with a fixed
// placeholder and removes attribution context and mail bodies; amounts, lines, statuses and
// catalog snapshots stay (financial record). Everything runs in the store's RLS context.

/** Value written over every redacted text field. */
export const REDACTED = "[dihapus]";
/** Statuses an order must have before it is redacted without an explicit override. */
export const CLOSED_STATUSES: readonly OrderStatus[] = ["completed", "cancelled"];
export const RETENTION_ACTOR = "system:retention";

// ── Inventory ──────────────────────────────────────────────────────────────────────────

export type Handling =
  | "redact" // overwritten with REDACTED (or NULL) by redaction
  | "delete" // the row is deleted by redaction
  | "strip" // the personal part of a JSON payload is removed by redaction
  | "expires" // short-lived by an existing sweep; redaction does not touch it
  | "kept" // free text that must not carry buyer data; not touched (documented)
  | "seller" // seller/operator account data, not buyer data (out of scope here)
  | "not_personal" // name matched the scan but the column holds no personal data
  | "global"; // platform-owned global buyer identity (T-57, ADR-0010): never touched by a seller redaction or export, which stay per store

/**
 * Every column whose name looks like buyer personal data, with how redaction treats it.
 * `privacy.test.ts` scans the schema with `PII_COLUMN_RE` and fails when a matching column
 * is missing here or here but missing from docs/13-COMPLIANCE-PRIVACY.md.
 */
export const PII_COLUMN_RE = /(^|_)(phone|email|address|ip|user_agent|fbp|fbc|ttclid|ttp|gclid|gbraid|wbraid|whatsapp|buyer_name)($|_)/;
export const BUYER_DATA_INVENTORY: readonly { table: string; column: string; handling: Handling }[] = [
  { table: "order", column: "buyer_name", handling: "redact" },
  { table: "order", column: "buyer_phone", handling: "redact" },
  { table: "order", column: "buyer_email", handling: "redact" },
  { table: "order", column: "shipping_address", handling: "redact" },
  { table: "order_signal_context", column: "fbp", handling: "delete" },
  { table: "order_signal_context", column: "fbc", handling: "delete" },
  { table: "order_signal_context", column: "ttclid", handling: "delete" },
  { table: "order_signal_context", column: "ttp", handling: "delete" },
  { table: "order_signal_context", column: "gclid", handling: "delete" },
  { table: "order_signal_context", column: "gbraid", handling: "delete" },
  { table: "order_signal_context", column: "wbraid", handling: "delete" },
  { table: "order_signal_context", column: "utm", handling: "delete" },
  { table: "order_signal_context", column: "client_ip", handling: "delete" },
  { table: "order_signal_context", column: "user_agent", handling: "delete" },
  { table: "signal_event", column: "payload", handling: "strip" },
  // T-47: the provider's tracking text (receiver names and address fragments can appear in it). Redaction keeps the status codes, the timestamps and the resi.
  { table: "shipment", column: "tracking_history", handling: "strip" }, // each line's `desc` is replaced by REDACTED; `at` and any other key stay
  { table: "shipment", column: "provider_status", handling: "strip" }, // kept while it is a known provider status code, otherwise replaced by REDACTED
  { table: "shipment", column: "last_error", handling: "redact" }, // sanitized provider/booking message; REDACTED when present
  // T-45: what the buyer typed into hosted checkout before ordering (PR-25). Captured only from fields the buyer typed; purged 30 days after creation by cleanup.ts.
  { table: "checkout_session", column: "buyer_name", handling: "redact" },
  { table: "checkout_session", column: "buyer_phone", handling: "redact" },
  { table: "checkout_session", column: "buyer_email", handling: "redact" },
  { table: "checkout_session", column: "shipping_address", handling: "redact" },
  // T-170: a product review as the product page shows it. The answer is the seller's text but may name the buyer; the rating stays, without a name.
  { table: "product_review", column: "buyer_name", handling: "redact" },
  { table: "product_review", column: "body", handling: "redact" },
  { table: "product_review", column: "reply", handling: "redact" },
  { table: "order_note", column: "body", handling: "delete" }, // T-191: what the store wrote about the order or its buyer
  { table: "order_notification", column: "to_email", handling: "redact" },
  { table: "mail_outbox", column: "to_email", handling: "redact" },
  { table: "mail_outbox", column: "text_body", handling: "redact" },
  { table: "mail_outbox", column: "html_body", handling: "redact" },
  { table: "rate_limit", column: "key", handling: "expires" },
  { table: "discount_buyer_usage", column: "phone_fingerprint", handling: "not_personal" }, // T-46: keyed HMAC of the canonical phone (purpose promotion.buyer_usage); never the number
  { table: "order_status_history", column: "note", handling: "kept" },
  { table: "order_own_waybill_end", column: "reason", handling: "kept" }, // T-193: why the owner ended the order
  { table: "order_cod_payout", column: "courier_ref", handling: "kept" }, // T-204 S-03: the courier's name for a payout
  { table: "order_cod_payout", column: "reason", handling: "kept" }, // why the store took a payout note back
  { table: "stock_adjustment", column: "reason", handling: "kept" },
  { table: "audit_log", column: "reason", handling: "kept" },
  { table: "user", column: "email", handling: "seller" },
  { table: "user", column: "email_verified", handling: "not_personal" },
  { table: "session", column: "ip_address", handling: "seller" },
  { table: "session", column: "user_agent", handling: "seller" },
  { table: "store", column: "whatsapp", handling: "seller" },
  { table: "store", column: "public_address", handling: "seller" }, // T-182: what the store publishes about itself
  { table: "store", column: "public_email", handling: "seller" },
  { table: "store_invitation", column: "email", handling: "seller" },
  { table: "store_pickup_area", column: "address_text", handling: "seller" },
  // T-57 global buyer identity (ADR-0010, PRIV-8). Platform data: a store owner redacts only the store-owned order snapshot above, and no store lookup reads these tables.
  { table: "buyer", column: "display_name", handling: "global" },
  { table: "buyer", column: "primary_phone_identifier_id", handling: "not_personal" }, // a reference to buyer_identifier, no value
  { table: "buyer_identifier", column: "canonical_value", handling: "global" },
  { table: "buyer_address", column: "recipient_name", handling: "global" },
  { table: "buyer_address", column: "phone_canonical", handling: "global" },
  { table: "buyer_address", column: "address_text", handling: "global" },
];

// ── Lookup key ─────────────────────────────────────────────────────────────────────────

export type BuyerKey = { kind: "phone" | "email"; value: string };

/** Phone (`+62…`/`62…`/`0…`/`0062…`, separators ignored) or e-mail, both through the shared normalization of `buyer/normalize.ts` (T-57); anything else is rejected. */
export function normalizeBuyerKey(raw: unknown): BuyerKey {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.includes("@")) {
    const value = normalizeEmail(s);
    if (value === null) throw new DomainError("invalid_query", "Alamat email tidak valid.");
    return { kind: "email", value };
  }
  const value = phoneLookupKey(s);
  if (value === null) throw new DomainError("invalid_query", "Masukkan nomor HP (8–15 digit) atau alamat email pembeli.");
  return { kind: "phone", value };
}

/** The stored snapshot is compared through the SQL port of the same normalization, so every spelling of one number matches and a redacted one (`[dihapus]`) never does. */
const matchesKey = (key: BuyerKey) => (key.kind === "phone" ? phoneKeyEquals(order.buyerPhone, key.value) : sql`lower(${order.buyerEmail}) = ${key.value}`);
/** The same comparison on the checkout-session snapshot (T-45): what the buyer typed, matched through the same SQL port. */
const sessionMatchesKey = (key: BuyerKey) => (key.kind === "phone" ? phoneKeyEquals(checkoutSession.buyerPhone, key.value) : sql`lower(${checkoutSession.buyerEmail}) = ${key.value}`);
/** Audit rows never carry the raw key: a short SHA-256 prefix is enough to correlate requests. */
const keyDigest = (key: BuyerKey) => `${key.kind}:${createHash("sha256").update(key.value).digest("hex").slice(0, 16)}`;

/** Orders of this buyer in the store, newest first, and the number of checkout sessions (T-45) that still hold this buyer's typed contact. A redacted order or session no longer matches: its contact fields are gone. */
export async function findBuyerOrders(scope: SellerScope, rawKey: unknown) {
  requireCap(scope, "privacy.manage");
  const key = normalizeBuyerKey(rawKey);
  return inStore(scope, async (scope) => {
    const orders = await scope.exec
      .select({
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        buyerName: order.buyerName,
        total: order.total,
        createdAt: order.createdAt,
      })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), matchesKey(key)))
      .orderBy(desc(order.id))
      .limit(200);
    const [sessions] = await scope.exec
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(checkoutSession)
      .where(and(eq(checkoutSession.storeId, scope.storeId), sessionMatchesKey(key)));
    return { key, orders, sessions: sessions?.n ?? 0 };
  });
}

// ── Export ─────────────────────────────────────────────────────────────────────────────


/**
 * Everything this store holds about one buyer, as one JSON document: orders (contact,
 * shipping, payment, amounts), lines, status history, attribution context, signal events'
 * user blocks, notification records, the shipment (status, resi, provider status and tracking lines, T-47), product reviews with their answers (T-170), the store's notes (T-191), the mails the dev outbox
 * sent to the buyer and the checkout sessions (what the buyer typed before ordering, T-45). Only the caller's store (RLS); the lookup is audited (`privacy.export`) with a hashed key.
 */
export async function exportBuyerData(scope: SellerScope, rawKey: unknown) {
  requireCap(scope, "privacy.manage");
  const key = normalizeBuyerKey(rawKey);
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .select()
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), matchesKey(key)))
      .orderBy(asc(order.id));
    const ids = rows.map((o) => o.id);
    const [lines, history, contexts, events, notifications, redactions, shipments, reviews, notes] = ids.length
      ? await Promise.all([
          tx.select().from(orderLine).where(and(eq(orderLine.storeId, scope.storeId), inArray(orderLine.orderId, ids))).orderBy(asc(orderLine.orderId), asc(orderLine.variantId)),
          tx
            .select({ orderId: orderStatusHistory.orderId, fromStatus: orderStatusHistory.fromStatus, toStatus: orderStatusHistory.toStatus, note: orderStatusHistory.note, createdAt: orderStatusHistory.createdAt })
            .from(orderStatusHistory)
            .where(and(eq(orderStatusHistory.storeId, scope.storeId), inArray(orderStatusHistory.orderId, ids)))
            .orderBy(asc(orderStatusHistory.id)),
          tx.select().from(orderSignalContext).where(and(eq(orderSignalContext.storeId, scope.storeId), inArray(orderSignalContext.orderId, ids))),
          tx
            .select({ orderId: signalEvent.orderId, provider: signalEvent.provider, eventName: signalEvent.eventName, eventId: signalEvent.eventId, status: signalEvent.status, user: sql<unknown>`${signalEvent.payload} -> 'user'`, createdAt: signalEvent.createdAt })
            .from(signalEvent)
            .where(and(eq(signalEvent.storeId, scope.storeId), inArray(signalEvent.orderId, ids)))
            .orderBy(asc(signalEvent.id)),
          tx
            .select({ orderId: orderNotification.orderId, event: orderNotification.event, recipient: orderNotification.recipient, toEmail: orderNotification.toEmail, createdAt: orderNotification.createdAt })
            .from(orderNotification)
            .where(and(eq(orderNotification.storeId, scope.storeId), inArray(orderNotification.orderId, ids)))
            .orderBy(asc(orderNotification.id)),
          tx.select().from(orderRedaction).where(and(eq(orderRedaction.storeId, scope.storeId), inArray(orderRedaction.orderId, ids))),
          // The provider's own references (provider order and batch ids) are Bukalaris/provider internals, not the buyer's data.
          tx
            .select({
              orderId: shipment.orderId,
              status: shipment.status,
              courierCode: shipment.courierCode,
              trackingNumber: shipment.trackingNumber,
              codAmount: shipment.codAmount,
              weightKg: shipment.weightKg,
              providerStatus: shipment.providerStatus,
              trackingHistory: shipment.trackingHistory,
              lastError: shipment.lastError,
              paid: shipment.paid,
              bookedAt: shipment.bookedAt,
              deliveredAt: shipment.deliveredAt,
              lastTrackedAt: shipment.lastTrackedAt,
            })
            .from(shipment)
            .where(and(eq(shipment.storeId, scope.storeId), inArray(shipment.orderId, ids))),
          tx.select().from(productReview).where(and(eq(productReview.storeId, scope.storeId), inArray(productReview.orderId, ids))).orderBy(asc(productReview.id)),
          // T-191: which colleague wrote a note is not the buyer's data.
          tx.select({ orderId: orderNote.orderId, subject: orderNote.subject, body: orderNote.body, createdAt: orderNote.createdAt }).from(orderNote).where(and(eq(orderNote.storeId, scope.storeId), inArray(orderNote.orderId, ids))).orderBy(asc(orderNote.id)),
        ])
      : [[], [], [], [], [], [], [], [], []];
    // Only order-linked buyer copies can leave the definer; credential mail is never selectable by app.
    const mails = await tx.execute<{ orderId: number; toEmail: string; subject: string; textBody: string; createdAt: Date }>(
      sql`select order_id::int as "orderId", to_email as "toEmail", subject, text_body as "textBody", created_at as "createdAt" from public.mail_privacy_export(${`{${ids.join(",")}}`}::bigint[])`,
    );
    // T-45: sessions are matched by the typed contact itself (an abandoned checkout may never have become an order). The resume handle and the cart id stay out.
    const sessions = await tx
      .select({
        status: checkoutSession.status,
        buyerName: checkoutSession.buyerName,
        buyerPhone: checkoutSession.buyerPhone,
        buyerEmail: checkoutSession.buyerEmail,
        shippingAddress: checkoutSession.shippingAddress,
        subtotalIdr: checkoutSession.subtotalIdr,
        abandonedAt: checkoutSession.abandonedAt,
        recoveredAt: checkoutSession.recoveredAt,
        waOpenedAt: checkoutSession.waOpenedAt,
        createdAt: checkoutSession.createdAt,
        updatedAt: checkoutSession.updatedAt,
      })
      .from(checkoutSession)
      .where(and(eq(checkoutSession.storeId, scope.storeId), sessionMatchesKey(key)))
      .orderBy(asc(checkoutSession.id));
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: "privacy.export", reason: `${keyDigest(key)} orders:${ids.join(",") || "-"} sessions:${sessions.length}` });
    return {
      format: "bukalaris.buyer-export/1",
      exportedAt: new Date().toISOString(),
      store: { id: scope.storeId, slug: scope.storeSlug, name: scope.storeName },
      query: key,
      // Internal keys and the seller's courier cost/margin are not the buyer's data.
      orders: rows.map(({ requestHash: _h, idempotencyKey: _k, cartId: _c, shippingProviderCost: _pc, shippingMargin: _m, ...o }) => ({
        ...o,
        redaction: redactions.find((r) => r.orderId === o.id) ?? null,
        lines: lines.filter((l) => l.orderId === o.id).map(({ orderId: _o, storeId: _s, ...l }) => l),
        history: history.filter((h) => h.orderId === o.id).map(({ orderId: _o, ...h }) => h),
        signalContext: contexts.find((c) => c.orderId === o.id) ?? null,
        signalEvents: events.filter((e) => e.orderId === o.id).map(({ orderId: _o, ...e }) => e),
        notifications: notifications.filter((n) => n.orderId === o.id).map(({ orderId: _o, ...n }) => n),
        mails: mails.filter((m) => m.orderId === o.id).map(({ orderId: _o, ...m }) => m),
        shipment: shipments.filter((s) => s.orderId === o.id).map(({ orderId: _o, ...s }) => s)[0] ?? null,
        reviews: reviews.filter((r) => r.orderId === o.id).map(({ orderId: _o, storeId: _s, ...r }) => r),
        notes: notes.filter((n) => n.orderId === o.id).map(({ orderId: _o, ...n }) => n),
      })),
      checkoutSessions: sessions,
    };
  });
}
export type BuyerExport = Awaited<ReturnType<typeof exportBuyerData>>;

// ── Redaction ──────────────────────────────────────────────────────────────────────────

export type RedactionCounts = { orders: number; signalContexts: number; signalEvents: number; notifications: number; mails: number; shipments: number; checkoutSessions: number; grants: number; reviews: number; notes: number };
const zero = (): RedactionCounts => ({ orders: 0, signalContexts: 0, signalEvents: 0, notifications: 0, mails: 0, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 0, notes: 0 });
const addCounts = (into: RedactionCounts, c: RedactionCounts) => {
  for (const k of Object.keys(into) as (keyof RedactionCounts)[]) into[k] += c[k];
};

/**
 * The value a provider status keeps where nothing revisits it (the status history, the webhook inbox, a foreign parcel) and on a redacted order
 * (T-47, T-147 / D-71): a category the documentation names, trimmed; anything else, which may be free text naming the receiver in any case,
 * becomes REDACTED; null for nothing.
 */
export function storableCategory(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  return isKnownCategory(v) ? v : REDACTED;
}

/**
 * Strip the provider's free text from the shipments of these orders (T-47): every tracking line keeps its timestamp (`at`) and any other key but its
 * `desc` becomes REDACTED; `last_error` becomes REDACTED when present; `provider_status` stays while it is a documented category (T-147: the list of
 * `isKnownCategory`, spaces trimmed and upper-cased in ASCII only: under the C collation neither the database's locale nor a look-alike letter such as
 * `ı` changes the answer; a value a write of a redacted order kept, trimmed and in ASCII, stays here too).
 * Status, resi, courier, amounts and every timestamp are untouched.
 * A row that is already stripped is not selected, so a second run changes nothing.
 */
async function redactShipments(tx: Executor, storeId: number, ids: number[]): Promise<number> {
  const stripped = sql`coalesce((select jsonb_agg(case when jsonb_typeof(e) = 'object' then e || jsonb_build_object('desc', ${REDACTED}::text) else e end order by n) from jsonb_array_elements(${shipment.trackingHistory}) with ordinality as t(e, n)), '[]'::jsonb)`;
  const known = inArray(sql`upper(btrim(${shipment.providerStatus}) collate "C")`, [...KNOWN_CATEGORIES]);
  const rows = await tx
    .update(shipment)
    .set({
      trackingHistory: stripped,
      lastError: sql`case when ${shipment.lastError} is null then null else ${REDACTED}::text end`,
      providerStatus: sql`case when ${shipment.providerStatus} is null or (${known}) then ${shipment.providerStatus} else ${REDACTED}::text end`,
    })
    .where(
      and(
        eq(shipment.storeId, storeId),
        inArray(shipment.orderId, ids),
        sql`(exists (select 1 from jsonb_array_elements(${shipment.trackingHistory}) e where e ->> 'desc' is distinct from ${REDACTED}::text)
          or (${shipment.lastError} is not null and ${shipment.lastError} <> ${REDACTED}::text)
          or (${shipment.providerStatus} is not null and ${shipment.providerStatus} <> ${REDACTED}::text and not (${known})))`,
      ),
    )
    .returning({ id: shipment.id });
  return rows.length;
}

/** A session that still holds typed contact: a field that is neither NULL nor `[dihapus]`, or any e-mail. Never NULL itself. */
const sessionHoldsData = () =>
  or(
    sql`${checkoutSession.buyerName} is distinct from ${REDACTED}::text and ${checkoutSession.buyerName} is not null`,
    sql`${checkoutSession.buyerPhone} is distinct from ${REDACTED}::text and ${checkoutSession.buyerPhone} is not null`,
    sql`${checkoutSession.shippingAddress} is distinct from ${REDACTED}::text and ${checkoutSession.shippingAddress} is not null`,
    isNotNull(checkoutSession.buyerEmail),
  )!;

/** Overwrite the typed contact of checkout sessions that match `where` (T-45): REDACTED for name, phone and address, NULL for e-mail, like the order snapshot. Already-redacted rows are skipped; returns the ids overwritten. */
async function redactSessions(tx: Executor, storeId: number, matching: SQL | undefined): Promise<number[]> {
  if (!matching) return [];
  const rows = await tx
    .update(checkoutSession)
    .set({
      buyerName: sql`case when ${checkoutSession.buyerName} is null then null else ${REDACTED}::text end`,
      buyerPhone: sql`case when ${checkoutSession.buyerPhone} is null then null else ${REDACTED}::text end`,
      buyerEmail: null,
      shippingAddress: sql`case when ${checkoutSession.shippingAddress} is null then null else ${REDACTED}::text end`,
    })
    .where(and(eq(checkoutSession.storeId, storeId), matching, sessionHoldsData()))
    .returning({ id: checkoutSession.id });
  return rows.map((r) => r.id);
}

/**
 * T-45: the checkout sessions an order redaction overwrites, found by the orders' own cart and contact; read it BEFORE the order snapshot is overwritten.
 * Retention takes only the order's own cart: a newer session of the same buyer is not stale (review P3); a buyer's erasure request takes every session
 * with that contact. Shared by the redaction and the restore replay's plan (D-52), so both match the same sessions.
 */
async function orderSessions(tx: Executor, storeId: number, ids: number[], source: RedactionSource): Promise<SQL | undefined> {
  if (ids.length === 0) return undefined;
  const contacts = await tx.select({ cartId: order.cartId, phone: order.buyerPhone, email: order.buyerEmail }).from(order).where(and(eq(order.storeId, storeId), inArray(order.id, ids)));
  const byContact = source !== "retention";
  return or(
    ...contacts.map((c) => (c.cartId ? eq(checkoutSession.cartId, c.cartId) : undefined)),
    ...(byContact ? [...new Set(contacts.map((c) => phoneLookupKey(c.phone)))].map((k) => (k ? phoneKeyEquals(checkoutSession.buyerPhone, k) : undefined)) : []),
    ...(byContact ? [...new Set(contacts.map((c) => normalizeEmail(c.email)))].map((e) => (e ? sql`lower(${checkoutSession.buyerEmail}) = ${e}` : undefined)) : []),
  );
}

type RedactionMeta = { actorUserId: string; source: RedactionSource; override: boolean; reason: string | null };

/**
 * The overwrite of a redaction, for orders already verified to belong to `storeId`: every buyer-data column, row and copy above plus the
 * order's digital grants. Runs inside a store-context transaction. Each statement touches only rows that still hold data, so a second run
 * on the same orders counts zero: the restore replay re-applies records with it and verifies them with a rolled-back second run (SEC-23, D-52).
 */
async function scrubOrders(tx: Executor, storeId: number, ids: number[], meta: Pick<RedactionMeta, "actorUserId" | "source">): Promise<RedactionCounts> {
  const counts = zero();
  if (ids.length === 0) return counts;
  // T-141 review: the orders first, in id order, as the seller path locks them. A writer that holds an order (the worker's mail, a tracking read) finishes
  // before anything of it is overwritten here, and one that takes the order before its shipment (`applyTracking`) waits instead of deadlocking.
  await tx.select({ id: order.id }).from(order).where(and(eq(order.storeId, storeId), inArray(order.id, ids))).orderBy(asc(order.id)).for("update");
  counts.checkoutSessions = (await redactSessions(tx, storeId, await orderSessions(tx, storeId, ids, meta.source))).length;
  counts.shipments = await redactShipments(tx, storeId, ids);
  counts.orders = (
    await tx
      .update(order)
      .set({ buyerName: REDACTED, buyerPhone: REDACTED, buyerEmail: null, shippingAddress: sql`case when ${order.shippingAddress} is null then null else ${REDACTED}::text end`, updatedAt: new Date() })
      .where(
        and(
          eq(order.storeId, storeId),
          inArray(order.id, ids),
          or(ne(order.buyerName, REDACTED), ne(order.buyerPhone, REDACTED), isNotNull(order.buyerEmail), and(isNotNull(order.shippingAddress), ne(order.shippingAddress, REDACTED))),
        ),
      )
      .returning({ id: order.id })
  ).length;
  // T-112 (ADR-0016 C-G3): a redacted order has its active digital grants revoked in the same transaction.
  for (const id of ids) counts.grants += await revokeOrderDigitalGrantsInTx(tx, storeId, id, meta.actorUserId, "Data pesanan dihapus (redaksi privasi)");
  counts.signalContexts = (
    await tx.delete(orderSignalContext).where(and(eq(orderSignalContext.storeId, storeId), inArray(orderSignalContext.orderId, ids))).returning({ id: orderSignalContext.orderId })
  ).length;
  counts.signalEvents = (
    await tx
      .update(signalEvent)
      .set({ payload: sql`${signalEvent.payload} - 'user'` })
      .where(and(eq(signalEvent.storeId, storeId), inArray(signalEvent.orderId, ids), sql`${signalEvent.payload} ? 'user'`))
      .returning({ id: signalEvent.id })
  ).length;

  // T-170: the name, the words and the answer go; the rating keeps counting on the product page, without a name.
  counts.reviews = (
    await tx
      .update(productReview)
      .set({ buyerName: null, body: "", reply: null, repliedAt: null, updatedAt: new Date() })
      .where(and(eq(productReview.storeId, storeId), inArray(productReview.orderId, ids), or(isNotNull(productReview.buyerName), ne(productReview.body, ""), isNotNull(productReview.reply))))
      .returning({ id: productReview.id })
  ).length;

  // T-191: the store's notes, about the order and about its buyer; a new one is refused once the order is recorded as erased (`notes.ts`).
  counts.notes = (await tx.delete(orderNote).where(and(eq(orderNote.storeId, storeId), inArray(orderNote.orderId, ids))).returning({ id: orderNote.id })).length;

  // Owner-side function binds order ids to app_store_id() and strips every buyer and seller copy.
  const [mailCounts] = await tx.execute<{ n: number }>(sql`select public.mail_privacy_redact(${`{${ids.join(",")}}`}::bigint[])::int as n`);
  counts.mails = mailCounts?.n ?? 0;
  counts.notifications = (
    await tx
      .update(orderNotification)
      .set({ toEmail: REDACTED })
      .where(and(eq(orderNotification.storeId, storeId), inArray(orderNotification.orderId, ids), eq(orderNotification.recipient, "buyer"), ne(orderNotification.toEmail, REDACTED)))
      .returning({ id: orderNotification.id })
  ).length;
  return counts;
}

/**
 * The redaction itself, for orders already verified to belong to `storeId`, to be locked
 * and not yet redacted. Runs inside a store-context transaction; writes the per-order
 * `order_redaction` rows and one `privacy.redact` audit row with the counts.
 */
async function redactRows(tx: Executor, storeId: number, ids: number[], meta: RedactionMeta): Promise<RedactionCounts> {
  const counts = await scrubOrders(tx, storeId, ids, meta);
  if (ids.length === 0) return counts;
  // T-141 review: retention reads its list before any lock, so a seller redaction may have recorded one of these orders meanwhile (the scrub above then
  // changed nothing of it). That order keeps the seller's record, and the run goes on with the rest and the next stores instead of failing on the key.
  const recorded = new Set(
    (
      await tx
        .insert(orderRedaction)
        .values(ids.map((orderId) => ({ storeId, orderId, actorUserId: meta.actorUserId, source: meta.source, override: meta.override, reason: meta.reason })))
        .onConflictDoNothing()
        .returning({ id: orderRedaction.orderId })
    ).map((r) => r.id),
  );
  if (recorded.size === 0) return counts;
  await tx.insert(auditLog).values({
    actorUserId: meta.actorUserId,
    storeId,
    action: "privacy.redact",
    reason: JSON.stringify({ source: meta.source, orderIds: ids.filter((id) => recorded.has(id)), counts, override: meta.override, reason: meta.reason }),
  });
  return counts;
}

const redactInput = z
  .strictObject({
    orderIds: z.array(z.coerce.number().int().positive()).min(1, "Pilih minimal satu pesanan.").max(100, "Maksimal 100 pesanan sekali proses."),
    override: z.boolean().default(false),
    reason: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500).optional()),
  })
  .refine((v) => !v.override || v.reason, { message: "Isi alasan untuk menghapus data pesanan yang masih berjalan.", path: ["reason"] });

/**
 * Owner redacts selected orders. Orders already redacted are skipped (idempotent: a second
 * call changes nothing and writes no audit row). Orders that are not completed/cancelled are
 * refused unless `override` is set with a reason; that choice is recorded on each row.
 */
export async function redactOrders(scope: SellerScope, raw: unknown): Promise<RedactionCounts & { skipped: number }> {
  requireCap(scope, "privacy.manage");
  const input = redactInput.parse(raw);
  const ids = [...new Set(input.orderIds)].sort((a, b) => a - b);
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .select({ id: order.id, status: order.status })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), inArray(order.id, ids)))
      .orderBy(asc(order.id))
      .for("update");
    if (rows.length !== ids.length) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    const done = new Set((await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, scope.storeId), inArray(orderRedaction.orderId, ids)))).map((r) => r.id));
    const todo = rows.filter((r) => !done.has(r.id));
    const open = todo.filter((r) => !CLOSED_STATUSES.includes(r.status));
    if (open.length > 0 && !input.override) {
      throw new DomainError("order_open", `Pesanan #${open.map((o) => o.id).join(", #")} belum selesai/dibatalkan. Centang "tetap hapus" dan isi alasan untuk melanjutkan.`);
    }
    const counts = await redactRows(
      tx,
      scope.storeId,
      todo.map((r) => r.id),
      { actorUserId: scope.userId, source: "seller", override: open.length > 0, reason: input.reason ?? null },
    );
    return { ...counts, skipped: done.size };
  });
}

/**
 * Owner redacts the checkout sessions that still hold one buyer's typed contact (T-45), for a buyer who abandoned checkout and never ordered (no order id to
 * select on the page above). Same overwrite as the order redaction; idempotent; audited as `privacy.redact_sessions` with the count and a hashed key.
 */
export async function redactCheckoutSessions(scope: SellerScope, rawKey: unknown): Promise<{ checkoutSessions: number }> {
  requireCap(scope, "privacy.manage");
  const key = normalizeBuyerKey(rawKey);
  return inStore(scope, async ({ exec: tx }) => {
    const n = (await redactSessions(tx, scope.storeId, sessionMatchesKey(key))).length;
    if (n > 0) await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: "privacy.redact_sessions", reason: `${keyDigest(key)} sessions:${n}` });
    return { checkoutSessions: n };
  });
}

// ── Retention job (cleanup.ts) ─────────────────────────────────────────────────────────

/** `BUYER_DATA_RETENTION_DAYS`: unset/empty → null (job disabled, the default); otherwise an integer >= 1. */
export function retentionDays(env: Record<string, string | undefined> = process.env): number | null {
  const raw = env.BUYER_DATA_RETENTION_DAYS?.trim();
  if (!raw) return null;
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1) throw new Error(`BUYER_DATA_RETENTION_DAYS must be an integer >= 1 (got "${raw}")`);
  return days;
}

/**
 * Redact every completed/cancelled order whose last change is older than `days`, across
 * stores (platform pool), one store-context transaction per store so the same `redactRows`
 * path and audit apply. Open orders are never touched by retention. Returns per-store counts.
 */
export async function redactStaleOrders(exec: Executor, opts: { days: number; limit?: number }): Promise<{ stores: number; orders: number; counts: RedactionCounts }> {
  if (!Number.isInteger(opts.days) || opts.days < 1) throw new DomainError("days", "days must be an integer >= 1");
  const stale = await exec
    .select({ storeId: order.storeId, id: order.id })
    .from(order)
    .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
    .where(and(inArray(order.status, [...CLOSED_STATUSES]), lt(order.updatedAt, sql`now() - ${opts.days} * interval '1 day'`), isNull(orderRedaction.orderId)))
    .orderBy(asc(order.storeId), asc(order.id))
    .limit(opts.limit ?? 1000);
  const byStore = new Map<number, number[]>();
  for (const r of stale) byStore.set(r.storeId, [...(byStore.get(r.storeId) ?? []), r.id]);
  const total = zero();
  for (const [storeId, ids] of byStore) {
    const c = await withStore(exec, storeId, (tx) => redactRows(tx, storeId, ids, { actorUserId: RETENTION_ACTOR, source: "retention", override: false, reason: null }));
    addCounts(total, c);
  }
  return { stores: byStore.size, orders: stale.length, counts: total };
}

// ── Restore replay (SEC-23, PRIV-4; 14-SLA-DISASTER-RECOVERY restore rules 2 and 4; D-52) ──────────────
//
// A restored copy must not hold buyer data that the source database had erased. `readErasures` reads what one database knows about erasures;
// `planReplay` matches the source's to the restored copy and lists every mismatch (a record about another store, order or session here), so that
// nothing is written unless all of them match; `applyReplay` re-applies them through the redaction's own code; `verifyReplay` runs the same overwrite
// again on every planned order and session in a transaction that is always rolled back and reports whatever it would still change.

/** Actor of the replay's own writes (its audit rows and any digital grant it revokes); a copied `order_redaction` row keeps the original actor. */
export const RESTORE_ACTOR = "system:restore";
/** Ids per statement: postgres.js refuses a statement with more than 65,534 parameters, so every id list goes out in slices of this size. */
const ID_CHUNK = 1000;
const chunked = <T>(xs: readonly T[]): T[][] => Array.from({ length: Math.ceil(xs.length / ID_CHUNK) }, (_, i) => xs.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));
const groupBy = <T, K>(xs: readonly T[], key: (x: T) => K): Map<K, T[]> => {
  const m = new Map<K, T[]>();
  for (const x of xs) {
    const k = key(x);
    const g = m.get(k);
    if (g) g.push(x);
    else m.set(k, [x]);
  }
  return m;
};
/** Timestamps cross databases as UTC text with microseconds: a JS Date drops them, and `::text` follows each connection's TimeZone. */
const utc = (c: SQLWrapper) => sql<string>`to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** What identifies an order across databases: its cart (a random uuid), creation time and request hash. */
export type OrderIdentity = { cartId: string; createdAt: string; requestHash: string };
/** One `order_redaction` row with the identity of its order in the same database. */
export type RedactionRecord = Omit<typeof orderRedaction.$inferSelect, "createdAt"> & { createdAt: string; order: OrderIdentity };
/** One seller session erasure (`redactCheckoutSessions`, SC-24) as its `privacy.redact_sessions` audit row holds it: `<phone|email>:<key digest> sessions:<n>`. */
export type SessionErasure = { storeId: number; actorUserId: string; createdAt: string; reason: string };
/**
 * A checkout session that holds no typed contact and was not completed by an order, with its identity: erased (a redaction leaves `[dihapus]`
 * or NULL, so an e-mail-only session ends all NULL) or emptied by the buyer. Either way the source holds nothing there, so neither may the copy.
 */
export type EmptySession = { storeId: number; id: number; cartId: string; publicId: string; createdAt: string };
/**
 * How far a database has got: its newest order and its newest audit row other than the replay's own `privacy.redact_replay` rows (UTC text; neither is ever
 * deleted), and the last checkout session id it handed out (the cleanup purges sessions after 30 days; the identity sequence keeps counting, and pg_dump
 * restores it). A restored copy is older than its source and the replay writes none of these, so a copy past its source is a swapped run or a copy
 * written to after the restore.
 */
export type NewestRows = { order: string | null; sessionId: number | null; audit: string | null };
/** What one database knows about erasures (D-52). */
export type Erasures = { stores: { id: number; createdAt: string }[]; records: RedactionRecord[]; sessionErasures: SessionErasure[]; emptySessions: EmptySession[]; newest: NewestRows };
/** The reason `redactCheckoutSessions` writes (`keyDigest` above plus the count). */
const SESSION_ERASURE_RE = /^(phone|email):([0-9a-f]{16}) sessions:[0-9]+$/;

/** A replay's own row for a session erasure names the erasure, so a later replay into this database sees it as applied (rows of `RESTORE_ACTOR` only). */
function replayedErasure(storeId: number, reason: string | null): SessionErasure[] {
  try {
    const r = JSON.parse(reason ?? "") as { kind?: unknown; erasure?: { actorUserId?: unknown; createdAt?: unknown; reason?: unknown } };
    const e = r.erasure;
    return r.kind === "sessions" && typeof e?.actorUserId === "string" && typeof e.createdAt === "string" && typeof e.reason === "string"
      ? [{ storeId, actorUserId: e.actorUserId, createdAt: e.createdAt, reason: e.reason }]
      : [];
  } catch {
    return [];
  }
}

/**
 * Everything one database knows about erasures (platform pool; reads only): its stores, order-redaction records, session erasures, empty sessions
 * and newest rows. One snapshot: a pool is read in one repeatable-read, read-only transaction; a caller's transaction is its own snapshot.
 */
// lazy: whole tables in memory, fine to a few hundred thousand records (D-52 item 7); past that, page through them and compare only those newer than the copy's newest.
export async function readErasures(exec: Executor): Promise<Erasures> {
  if (!("rollback" in exec)) return exec.transaction((tx) => readErasures(tx), { isolationLevel: "repeatable read", accessMode: "read only" });
  const stores = await exec.select({ id: store.id, createdAt: utc(store.createdAt) }).from(store).orderBy(asc(store.id));
  const records = (
    await exec
      .select({ ...getTableColumns(orderRedaction), createdAt: utc(orderRedaction.createdAt), cartId: order.cartId, orderCreatedAt: utc(order.createdAt), requestHash: order.requestHash })
      .from(orderRedaction)
      .innerJoin(order, and(eq(order.storeId, orderRedaction.storeId), eq(order.id, orderRedaction.orderId)))
      .orderBy(asc(orderRedaction.createdAt), asc(orderRedaction.storeId), asc(orderRedaction.orderId))
  ).map(({ cartId, orderCreatedAt, requestHash, ...r }) => ({ ...r, order: { cartId, createdAt: orderCreatedAt, requestHash } }));
  const audits = await exec
    .select({ storeId: auditLog.storeId, actorUserId: auditLog.actorUserId, action: auditLog.action, createdAt: utc(auditLog.createdAt), reason: auditLog.reason })
    .from(auditLog)
    .where(
      and(
        isNotNull(auditLog.storeId),
        or(eq(auditLog.action, "privacy.redact_sessions"), and(eq(auditLog.action, "privacy.redact_replay"), eq(auditLog.actorUserId, RESTORE_ACTOR))),
      ),
    )
    .orderBy(asc(auditLog.createdAt), asc(auditLog.id));
  const sessionErasures = audits.flatMap((a) =>
    a.action === "privacy.redact_sessions" ? [{ storeId: a.storeId!, actorUserId: a.actorUserId, createdAt: a.createdAt, reason: a.reason ?? "" }] : replayedErasure(a.storeId!, a.reason),
  );
  const emptySessions = await exec
    .select({ storeId: checkoutSession.storeId, id: checkoutSession.id, cartId: checkoutSession.cartId, publicId: checkoutSession.publicId, createdAt: utc(checkoutSession.createdAt) })
    .from(checkoutSession)
    .where(and(ne(checkoutSession.status, "recovered"), sql`not (${sessionHoldsData()})`))
    .orderBy(asc(checkoutSession.storeId), asc(checkoutSession.id));
  const [newest] = await exec.execute<NewestRows>(sql`select
    (select ${utc(sql`max(${order.createdAt})`)} from ${order}) as "order",
    pg_catalog.pg_sequence_last_value(pg_catalog.pg_get_serial_sequence('public.checkout_session', 'id')::regclass)::float8 as "sessionId",
    (select ${utc(sql`max(${auditLog.createdAt})`)} from ${auditLog} where not (${auditLog.action} = 'privacy.redact_replay' and ${auditLog.actorUserId} = ${RESTORE_ACTOR})) as "audit"`);
  return { stores, records, sessionErasures, emptySessions, newest: newest! };
}

/** One original redaction batch (one `redactRows` call: one store, time, actor, source, override and reason). */
export type ReplayBatch = {
  storeId: number;
  createdAt: string;
  actorUserId: string;
  source: RedactionSource;
  override: boolean;
  reason: string | null;
  /** Records whose order is in this database: overwritten again and copied when missing. */
  records: RedactionRecord[];
  /** Records of orders placed after the dump: nothing here but the session typed on their cart. */
  absent: RedactionRecord[];
  /** Sessions the batch leaves without data: those its present orders match (cart and contact, read before any write) and those on its absent orders' carts. */
  sessions: number[];
};
export type ReplayPlan = {
  /** Why a record is not about the same store, order or session here; non-empty means nothing may be written. */
  mismatches: string[];
  batches: ReplayBatch[];
  /** Session erasures this database lacks, with the sessions here that hold their key. */
  erasures: { erasure: SessionErasure; sessions: number[] }[];
  /** Per store: sessions that hold no contact in the source but still do here and that no record above reaches (another session of the buyer of an order placed after the dump, matched by contact). */
  emptySessions: Map<number, number[]>;
  /** Source records whose order is not in this database. */
  absent: number;
};

const recordKey = (r: { storeId: number; orderId: number }) => `${r.storeId}/${r.orderId}`;
const sameOrder = (a: OrderIdentity, b: OrderIdentity) => a.cartId === b.cartId && a.createdAt === b.createdAt && a.requestHash === b.requestHash;
const sameRecord = (a: RedactionRecord, b: RedactionRecord) =>
  a.actorUserId === b.actorUserId && a.source === b.source && a.override === b.override && a.reason === b.reason && a.createdAt === b.createdAt && sameOrder(a.order, b.order);

/**
 * Match the source's erasures to this database (platform pool; reads only). `source` null: the source database is lost and only this database's own
 * records are planned. A mismatch is any record that names a store, order or session here that is not the same one (another creation time, cart, request
 * hash or session handle), a record or session erasure of this database the source lacks or holds differently, a session erasure whose record cannot be
 * read, or a newest row here that is newer than the source's (a swapped run: the old database named as the restored copy).
 */
export async function planReplay(exec: Executor, source: Erasures | null): Promise<ReplayPlan> {
  const own = await readErasures(exec);
  const src: Erasures = source ?? { stores: [], records: [], sessionErasures: [], emptySessions: [], newest: { order: null, sessionId: null, audit: null } };
  const mismatches: string[] = [];
  const srcStores = new Map(src.stores.map((s) => [s.id, s.createdAt]));
  const here = new Set(own.stores.map((s) => s.id));
  if (source) {
    for (const s of own.stores) if (srcStores.has(s.id) && srcStores.get(s.id) !== s.createdAt) mismatches.push(`store ${s.id} was created at another time in the source`);
    if (own.stores.length > 0 && !own.stores.some((s) => srcStores.has(s.id))) mismatches.push("the source holds none of the stores of this database");
    // The copy is the older of the two. The replay writes no order, session or audit row other than its own replay rows, so a rerun still passes.
    const past = "swapped databases, or a copy written to after the restore";
    for (const [k, label] of [["order", "order"], ["audit", "audit row"]] as const) {
      const [mineAt, theirsAt] = [own.newest[k], src.newest[k]];
      if (mineAt !== null && (theirsAt === null || mineAt > theirsAt)) mismatches.push(`this database holds a newer ${label} (${mineAt}) than the source (${theirsAt ?? "none"}): ${past}`);
    }
    const [mineId, theirsId] = [own.newest.sessionId, src.newest.sessionId];
    if (mineId !== null && (theirsId === null || mineId > theirsId)) mismatches.push(`this database handed out checkout session id ${mineId}, past the source's last (${theirsId ?? "none"}): ${past}`);
  }

  // Records. The dump's own have their order here (foreign key); the source must hold each of them unchanged.
  const mine = new Map(own.records.map((r) => [recordKey(r), r]));
  const theirs = new Map(src.records.map((r) => [recordKey(r), r]));
  for (const [k, r] of mine) {
    const t = theirs.get(k);
    if (t && !sameRecord(r, t)) mismatches.push(`order ${k}: its redaction record differs in the source`);
    if (!t && source && srcStores.has(r.storeId)) mismatches.push(`order ${k}: redacted here but not in the source`);
  }
  const present: RedactionRecord[] = [...mine.values()];
  const absent: RedactionRecord[] = [];
  const sourceOnly = src.records.filter((r) => !mine.has(recordKey(r)));
  for (const [storeId, rs] of groupBy(sourceOnly, (r) => r.storeId)) {
    if (!here.has(storeId)) {
      absent.push(...rs);
      continue;
    }
    for (const part of chunked(rs)) {
      const found = new Map(
        (
          await exec
            .select({ id: order.id, cartId: order.cartId, createdAt: utc(order.createdAt), requestHash: order.requestHash })
            .from(order)
            .where(and(eq(order.storeId, storeId), inArray(order.id, part.map((r) => r.orderId))))
        ).map((o) => [o.id, o]),
      );
      const cartsHere = new Map(
        (await exec.select({ id: order.id, cartId: order.cartId }).from(order).where(and(eq(order.storeId, storeId), inArray(order.cartId, part.map((r) => r.order.cartId))))).map((o) => [o.cartId, o.id]),
      );
      for (const r of part) {
        const o = found.get(r.orderId);
        if (o && !sameOrder(o, r.order)) mismatches.push(`order ${recordKey(r)} is another order here (cart, creation time or request differ)`);
        else if (o) present.push(r);
        else if (cartsHere.has(r.order.cartId)) mismatches.push(`order ${recordKey(r)}: its cart belongs to order ${storeId}/${cartsHere.get(r.order.cartId)} here`);
        else absent.push(r);
      }
    }
  }

  // Batches, oldest first, with the sessions each must leave empty.
  const batchMap = new Map<string, ReplayBatch>();
  const batchOf = (r: RedactionRecord) => {
    const k = JSON.stringify([r.storeId, r.createdAt, r.actorUserId, r.source, r.override, r.reason]);
    let b = batchMap.get(k);
    if (!b) batchMap.set(k, (b = { storeId: r.storeId, createdAt: r.createdAt, actorUserId: r.actorUserId, source: r.source, override: r.override, reason: r.reason, records: [], absent: [], sessions: [] }));
    return b;
  };
  for (const r of present) batchOf(r).records.push(r);
  for (const r of absent) batchOf(r).absent.push(r);
  const batches = [...batchMap.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.storeId - b.storeId));
  for (const b of batches) {
    if (!here.has(b.storeId)) continue;
    const ids = new Set<number>();
    for (const part of chunked(b.records.map((r) => r.orderId))) {
      const matching = await orderSessions(exec, b.storeId, part, b.source);
      if (matching) for (const s of await exec.select({ id: checkoutSession.id }).from(checkoutSession).where(and(eq(checkoutSession.storeId, b.storeId), matching))) ids.add(s.id);
    }
    for (const part of chunked(b.absent.map((r) => r.order.cartId))) {
      for (const s of await exec.select({ id: checkoutSession.id }).from(checkoutSession).where(and(eq(checkoutSession.storeId, b.storeId), inArray(checkoutSession.cartId, part)))) ids.add(s.id);
    }
    b.sessions = [...ids].sort((x, y) => x - y);
  }

  // Session erasures this database lacks (made after the dump): the same key match, through the digest the audit row kept. One that this database
  // holds and the source lacks is the other direction, as for the records above: the source is not this copy's (or the two are swapped).
  const erasureKey = (e: SessionErasure) => JSON.stringify([e.storeId, e.actorUserId, e.createdAt, e.reason]);
  const applied = new Set(own.sessionErasures.map(erasureKey));
  const known = new Set(src.sessionErasures.map(erasureKey));
  if (source) {
    for (const e of own.sessionErasures) if (srcStores.has(e.storeId) && !known.has(erasureKey(e))) mismatches.push(`session erasure of store ${e.storeId} at ${e.createdAt}: made here but not in the source`);
  }
  const erasures: ReplayPlan["erasures"] = [];
  for (const e of src.sessionErasures) {
    if (applied.has(erasureKey(e)) || !here.has(e.storeId)) continue;
    applied.add(erasureKey(e));
    const m = SESSION_ERASURE_RE.exec(e.reason);
    if (!m) {
      mismatches.push(`session erasure of store ${e.storeId} at ${e.createdAt}: its record cannot be read`);
      continue;
    }
    const key = m[1] === "phone" ? sql`public.buyer_phone_key(${checkoutSession.buyerPhone})` : sql`lower(${checkoutSession.buyerEmail})`;
    const rows = await exec
      .select({ id: checkoutSession.id })
      .from(checkoutSession)
      .where(and(eq(checkoutSession.storeId, e.storeId), sql`left(encode(sha256(convert_to(${key}, 'UTF8')), 'hex'), 16) = ${m[2]}`))
      .orderBy(asc(checkoutSession.id));
    erasures.push({ erasure: e, sessions: rows.map((r) => r.id) });
  }

  // Sessions empty in the source, matched by identity: whatever still holds data here and no record above reaches.
  const planned = new Set([...batches.flatMap((b) => b.sessions), ...erasures.flatMap((e) => e.sessions)]);
  const emptySessions = new Map<number, number[]>();
  for (const [storeId, ss] of groupBy(src.emptySessions.filter((s) => here.has(s.storeId)), (s) => s.storeId)) {
    for (const part of chunked(ss)) {
      const rows = await exec
        .select({ id: checkoutSession.id, cartId: checkoutSession.cartId, publicId: checkoutSession.publicId, createdAt: utc(checkoutSession.createdAt), holds: sql<boolean>`${sessionHoldsData()}` })
        .from(checkoutSession)
        .where(and(eq(checkoutSession.storeId, storeId), inArray(checkoutSession.id, part.map((s) => s.id))));
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const s of part) {
        const r = byId.get(s.id);
        if (!r) continue; // created after the dump
        if (r.cartId !== s.cartId || r.publicId !== s.publicId || r.createdAt !== s.createdAt) mismatches.push(`checkout session ${storeId}/${s.id} is another session here`);
        else if (r.holds && !planned.has(s.id)) {
          const list = emptySessions.get(storeId) ?? [];
          list.push(s.id);
          emptySessions.set(storeId, list);
        }
      }
    }
  }
  return { mismatches, batches, erasures, emptySessions, absent: absent.length };
}

/**
 * Re-apply a plan (platform pool; refused while it has a mismatch). Each original batch in its own store-context transaction: the redaction's own
 * overwrite (`scrubOrders`) on its present orders, the sessions it planned, the records this database lacks copied verbatim, and one
 * `privacy.redact_replay` audit row when anything changed, so a source whose only later writes were erasures compares row for row with the copy. Each
 * session erasure gets its overwrite and one replay row (always: it marks the erasure applied); sessions reached only as empty in the source get one per store.
 */
export async function applyReplay(exec: Executor, plan: ReplayPlan): Promise<{ written: number }> {
  if (plan.mismatches.length > 0) throw new DomainError("replay_mismatch", "The source does not match this database: nothing is replayed.");
  let written = 0;
  for (const b of plan.batches) {
    if (b.records.length === 0 && b.sessions.length === 0) continue;
    written += await withStore(exec, b.storeId, async (tx) => {
      const ids = b.records.map((r) => r.orderId);
      const counts = zero();
      for (const part of chunked(ids)) addCounts(counts, await scrubOrders(tx, b.storeId, part, { actorUserId: RESTORE_ACTOR, source: b.source }));
      for (const part of chunked(b.sessions)) counts.checkoutSessions += (await redactSessions(tx, b.storeId, inArray(checkoutSession.id, part))).length;
      let copied = 0;
      for (const part of chunked(b.records)) {
        const rows = part.map(({ order: _o, createdAt, ...r }) => ({ ...r, createdAt: sql`${createdAt}::timestamptz` }));
        copied += (await tx.insert(orderRedaction).values(rows).onConflictDoNothing().returning({ orderId: orderRedaction.orderId })).length;
      }
      if (copied > 0 || Object.values(counts).some((n) => n > 0)) {
        const reason = JSON.stringify({ source: b.source, orderIds: ids, absentOrderIds: b.absent.map((r) => r.orderId), counts, copied, override: b.override, reason: b.reason, recordedAt: b.createdAt });
        await tx.insert(auditLog).values({ actorUserId: RESTORE_ACTOR, storeId: b.storeId, action: "privacy.redact_replay", reason });
      }
      return copied;
    });
  }
  for (const { erasure: e, sessions } of plan.erasures) {
    await withStore(exec, e.storeId, async (tx) => {
      let n = 0;
      for (const part of chunked(sessions)) n += (await redactSessions(tx, e.storeId, inArray(checkoutSession.id, part))).length;
      const reason = JSON.stringify({ kind: "sessions", erasure: { actorUserId: e.actorUserId, createdAt: e.createdAt, reason: e.reason }, checkoutSessions: n });
      await tx.insert(auditLog).values({ actorUserId: RESTORE_ACTOR, storeId: e.storeId, action: "privacy.redact_replay", reason });
    });
  }
  for (const [storeId, ids] of plan.emptySessions) {
    await withStore(exec, storeId, async (tx) => {
      const done: number[] = [];
      for (const part of chunked(ids)) done.push(...(await redactSessions(tx, storeId, inArray(checkoutSession.id, part))));
      if (done.length > 0) await tx.insert(auditLog).values({ actorUserId: RESTORE_ACTOR, storeId, action: "privacy.redact_replay", reason: JSON.stringify({ kind: "sessions", emptyInSource: done, checkoutSessions: done.length }) });
    });
  }
  return { written };
}

/** `fn` in a savepoint of `tx` that is always rolled back. */
async function rolledBack<T>(tx: Tx, fn: (sp: Tx) => Promise<T>): Promise<T> {
  let out: { value: T } | undefined;
  await tx
    .transaction(async (sp) => {
      out = { value: await fn(sp) };
      sp.rollback();
    })
    .catch((err: unknown) => {
      if (!(err instanceof TransactionRollbackError)) throw err;
    });
  return out!.value;
}

export type ReplayFailure =
  | { kind: "order"; storeId: number; orderId: number; recordedAt: string; recorded: boolean; holding: (keyof RedactionCounts)[] }
  | { kind: "session"; storeId: number; sessionId: number };

/**
 * Check a replay (SEC-23): every planned order must be recorded here and the redaction's own overwrite run once more on it must change nothing
 * (contact, shipment, grants, click context, signal user block, mails, notifications, reviews, notes, its cart's session); every planned session must hold no
 * data. One store-context transaction per store, always rolled back, so the check covers exactly what the overwrite writes and cannot drift from it.
 */
export async function verifyReplay(exec: Executor, plan: ReplayPlan): Promise<{ orders: number; sessions: number; failures: ReplayFailure[] }> {
  const byStore = new Map<number, { records: RedactionRecord[]; sessions: Set<number> }>();
  const of = (storeId: number) => byStore.get(storeId) ?? byStore.set(storeId, { records: [], sessions: new Set() }).get(storeId)!;
  for (const b of plan.batches) {
    of(b.storeId).records.push(...b.records);
    for (const s of b.sessions) of(b.storeId).sessions.add(s);
  }
  for (const e of plan.erasures) for (const s of e.sessions) of(e.erasure.storeId).sessions.add(s);
  for (const [storeId, ids] of plan.emptySessions) for (const s of ids) of(storeId).sessions.add(s);
  let orders = 0;
  let sessions = 0;
  const failures: ReplayFailure[] = [];
  for (const [storeId, { records, sessions: ids }] of byStore) {
    if (records.length === 0 && ids.size === 0) continue;
    orders += records.length;
    sessions += ids.size;
    await withStore(exec, storeId, async (tx) => {
      // Sessions first: an order's second run below overwrites its cart's session and would hide it.
      for (const part of chunked([...ids].sort((a, b) => a - b))) {
        for (const id of await redactSessions(tx, storeId, inArray(checkoutSession.id, part))) failures.push({ kind: "session", storeId, sessionId: id });
      }
      const recorded = new Set<number>();
      for (const part of chunked(records.map((r) => r.orderId))) {
        for (const r of await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, storeId), inArray(orderRedaction.orderId, part)))) recorded.add(r.id);
      }
      for (const [source, rs] of groupBy(records, (r) => r.source)) {
        for (const part of chunked(rs)) {
          // One run over the slice first, in a savepoint that is rolled back: when it changes nothing, no order of the slice holds data;
          // otherwise every order of it runs once more on its own, so each failure names its order and what it still holds.
          const clean = await rolledBack(tx, async (sp) => Object.values(await scrubOrders(sp, storeId, part.map((r) => r.orderId), { actorUserId: RESTORE_ACTOR, source })).every((n) => n === 0));
          for (const r of part) {
            const counts = clean ? zero() : await scrubOrders(tx, storeId, [r.orderId], { actorUserId: RESTORE_ACTOR, source });
            const holding = (Object.keys(counts) as (keyof RedactionCounts)[]).filter((k) => counts[k] > 0);
            if (!recorded.has(r.orderId) || holding.length > 0) failures.push({ kind: "order", storeId, orderId: r.orderId, recordedAt: r.createdAt, recorded: recorded.has(r.orderId), holding });
          }
        }
      }
      tx.rollback();
    }).catch((err: unknown) => {
      if (!(err instanceof TransactionRollbackError)) throw err;
    });
  }
  return { orders, sessions, failures };
}
