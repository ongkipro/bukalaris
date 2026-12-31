import { and, asc, count, desc, eq, getTableColumns, gt, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { enqueueOrderNotifications, enqueueRefundNotification, verifyOrderLink } from "../../ops/jobs/notify.ts";
import { resolveOrderStore } from "../../platform/resolvers.ts";
import { withStore } from "../../platform/tenant.ts";
import { auditLog, discountRedemption, order, orderFinancials, orderLine, orderNote, orderRedaction, orderReturnLine, orderSellerRefund, ORDER_SOURCES, ORDER_STATUS_LABEL, ORDER_STATUSES, orderStatusHistory, product, SELLER_REFUND_METHODS, stockAdjustment, user, variant, variantCost, type OrderStatus } from "../../schema.ts";
import { bookCodSale, settleTerminalOrder } from "../../ledger/ledger.ts";
import { orderMoneyMode } from "../../ledger/boundary.ts";
import { orderPaymentOutcome, orderPaymentView } from "../../payments/view.ts";
import { paymentAttempt, paymentProof } from "../../payments/schema-payments.ts";
import { BUYER_ACTOR } from "../../payments/settings.ts";
import { can, DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { COURIER_LABELS } from "../../shipping/mengantar/adapter.ts";
import { releaseFlash } from "../../promotions/checkout.ts";
import { enqueuePurchase } from "../../storefront/signals.ts";
import { pageAt } from "../../platform/page.ts";
import { inStore } from "../../platform/tenant.ts";
import { customRange, PERIODS, periodRange } from "./dashboard.ts";
import { coverSql, runningLowSql, shelfStatus, soldOutSql, soldSql } from "./low-stock.ts";
import { LATE_HOURS, lateBy, REFUND_OWED, RETURN_TO_CHECK, settledIdr, TRANSFER_TO_CHECK, VERY_LATE_HOURS, WAITING_SINCE, type LateHours } from "./waiting.ts";
import { BILL_IDR, containing, hasBill, orderMatching, searchText, UNIQUE_CODE_IDR } from "./search.ts";
import { isReplaced, replacedBy } from "./order-replace.ts";
import { grantDigitalAccessInTx, revokeOrderDigitalGrantsInTx } from "./digital.ts";
export { ORDER_STATUS_LABEL, ORDER_STATUSES, SELLER_REFUND_METHODS, type OrderStatus } from "../../schema.ts";

// Seller orders (SC-12/SC-13) and inventory (SC-04). Q-10 is still open; the
// defaults taken here are recorded in docs/tracks/orders.md and checkout2.md.
//
// Lifecycle: COD       awaiting_confirmation --(hold)--> on_hold; awaiting_confirmation | on_hold --(confirm)--> placed
//                      awaiting_confirmation | on_hold --(reject)--> cancelled           (T-35, PR-19)
//            transfer  awaiting_payment --(mark paid)--> placed
//            placed --> processing --> shipped --> completed | returned (RTS, in transit only)
//            awaiting_payment | placed | processing --> cancelled   (awaiting_payment also by the expiry sweeps: T-113 bank transfer, T-88 AutoLaris)
// `completed` and `returned` are reached only through `applyProviderTransition` (the courier's DELIVERED / RTS, the four-eyes manual completion, or
// the store owner's record for a parcel no courier account reports on, T-193, `order-endings.ts`): a seller can never complete an order for credit
// (ADR-0006 decision 4), so that record exists only for an order whose money never touches Bukalaris; `claimDelivery` records the seller's claim on
// any other and changes nothing else. `completed`, `cancelled` and `returned` are terminal, and the database refuses every other move too
// (`order_status_guard`, migrations 0013 and 0051). Every cancellation restocks every line exactly once; the goods of a return wait for a check
// (T-194, `order_return_line`). Both settle the ledger in the same transaction (reverses the still-pending sale, opens the buyer refund of a verified gateway payment).
// Every transition locks the order row (`FOR UPDATE`), re-checks the current status and
// writes a history row in the same transaction, so a double cancel or a cancel
// racing another transition is rejected instead of restocking twice.

/** Seller actions and the statuses they are allowed from. */
export const TRANSITIONS = {
  confirm: { from: ["awaiting_confirmation", "on_hold"], to: "placed" },
  hold: { from: ["awaiting_confirmation"], to: "on_hold" },
  reject: { from: ["awaiting_confirmation", "on_hold"], to: "cancelled" },
  pay: { from: ["awaiting_payment"], to: "placed" },
  process: { from: ["placed"], to: "processing" },
  ship: { from: ["processing"], to: "shipped" },
  cancel: { from: ["awaiting_payment", "placed", "processing"], to: "cancelled" },
} as const satisfies Record<string, { from: readonly OrderStatus[]; to: OrderStatus }>;
export type OrderAction = keyof typeof TRANSITIONS;
/** Actions that need a seller-written reason (recorded in the history and, for restocks, the adjustment). */
const REASONED: readonly OrderAction[] = ["hold", "reject", "cancel"];
const RESTOCKING: readonly OrderAction[] = ["reject", "cancel"];

export const orderStatusInput = z.enum(ORDER_STATUSES);
const PAGE = 20;

/**
 * How a list can be narrowed: one status or several, the buyer's payment method, the courier, the day it was placed (`period`: today, 7 or 30
 * days in WIB, today included, or two days `2026-12-01..2026-12-07`, both included), and typed text (`orderMatching`). `source`: where the buyer came from
 * (`unknown` = not stored); `voucher`: the id of the discount it used; `counted`: only what the sales figures count (no test order, none cancelled);
 * `real`: no test order and no order another one replaced (T-222), cancelled ones stay. `kept`: no order another one replaced. `bukti`: an unpaid transfer with a proof that waits to be checked. `retur`: a returned order whose goods nobody looked at yet. `refund`: ended while the buyer's money is still with the store (`REFUND_OWED`). `telat`: waits for the store for at least 48 or 72 hours (T-201). `sameBuyer`: the id of an order; the
 * other orders with its phone number, so the number itself is never part of an address.
 */
export type OrderFilter = { status?: string | readonly string[]; payment?: string; courier?: string; period?: string; q?: string; source?: string; voucher?: number; counted?: boolean; real?: boolean; kept?: boolean; bukti?: boolean; retur?: boolean; refund?: boolean; telat?: LateHours; sameBuyer?: number };
/** By the day the order was made; both read the same cursor (D-91). */
export type OrderSort = "newest" | "oldest";
const sourceInput = z.enum([...ORDER_SOURCES, "unknown"]);
const idInput = z.number().int().positive().safe();
const lateInput = z.union([z.literal(LATE_HOURS), z.literal(VERY_LATE_HOURS)]);
const paymentInput = z.enum(["cod", "manual_transfer", "bank_transfer"]);
/** The time a `period` of `OrderFilter` covers; null when it is not one. */
export function orderDays(period: string): { from: Date; to?: Date } | null {
  const [from, to, more] = period.split("..");
  if (to !== undefined) return more === undefined ? customRange(from, to) : null;
  const named = z.enum(PERIODS).safeParse(period);
  return named.success ? { from: periodRange(named.data).from } : null;
}
const hasProof = (...status: ("sent" | "accepted")[]) => sql<boolean>`exists (select 1 from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${inArray(paymentProof.status, status)})`;
/** A colleague left a note on the order: the one rule for the list, the shipping queue and the packing slips. */
export const HAS_NOTE = sql<boolean>`exists (select 1 from ${orderNote} where ${orderNote.storeId} = ${order.storeId} and ${orderNote.orderId} = ${order.id} and ${orderNote.subject} = 'order')`;
/** "Bukti masuk": a transfer that is not paid yet and whose buyer sent a proof the store has not decided on. */
export const PROOF_WAITING = sql<boolean>`(${TRANSFER_TO_CHECK})`;
/** Everything of the filter but the status: the list and the counts on its tabs use the same conditions, so a count is the number of rows behind it. */
export const narrowedBy = (f: Omit<OrderFilter, "status">) => {
  const days = f.period ? orderDays(f.period) : undefined;
  if (days === null) throw new DomainError("validation", "Rentang tanggal tidak dikenal.");
  return and(
    f.payment ? eq(order.paymentMethod, paymentInput.parse(f.payment)) : undefined,
    f.courier ? eq(order.courierCode, f.courier) : undefined,
    days && gte(order.createdAt, days.from),
    days?.to && lt(order.createdAt, days.to),
    orderMatching(f.q),
    f.source ? (sourceInput.parse(f.source) === "unknown" ? isNull(order.source) : eq(order.source, f.source)) : undefined,
    f.voucher === undefined ? undefined : sql`exists (select 1 from ${discountRedemption} where ${discountRedemption.storeId} = ${order.storeId} and ${discountRedemption.orderId} = ${order.id} and ${discountRedemption.discountId} = ${idInput.parse(f.voucher)})`,
    f.counted ? and(eq(order.testOrder, false), ne(order.status, "cancelled")) : undefined,
    f.real ? and(eq(order.testOrder, false), sql`not ${isReplaced('"order"')}`) : undefined,
    f.kept ? sql`not ${isReplaced('"order"')}` : undefined,
    f.bukti ? PROOF_WAITING : undefined,
    f.retur ? RETURN_TO_CHECK : undefined,
    f.refund ? REFUND_OWED : undefined,
    f.telat === undefined ? undefined : lateBy(lateInput.parse(f.telat)),
    f.sameBuyer === undefined ? undefined : and(ne(order.id, idInput.parse(f.sameBuyer)), sql`public.buyer_phone_key(${order.buyerPhone}) = (select public.buyer_phone_key(me.buyer_phone) from ${order} me where me.store_id = ${order.storeId} and me.id = ${f.sameBuyer})`),
  );
};
const inStatus = (status: OrderFilter["status"]) => {
  const statuses = status ? z.array(orderStatusInput).parse([status].flat()) : [];
  return statuses.length ? inArray(order.status, statuses) : undefined;
};

/** The list of unpaid orders alone starts with the transfers that can be checked now. */
const proofsFirst = (status: OrderFilter["status"]) => [status ?? []].flat().join() === "awaiting_payment";
/** The order of a list, or its reverse. */
const inOrder = (opts: Pick<OrderFilter, "status"> & { sort?: OrderSort }, reverse = false) => {
  const byId = ((opts.sort === "oldest") !== reverse ? asc : desc)(order.id);
  return proofsFirst(opts.status) ? [(reverse ? asc : desc)(PROOF_WAITING), byId] : [byId];
};
/** What stands after one order in that order (or before it). An order that was paid a moment ago keeps the place its proof gave it. */
async function beyond(exec: Executor, storeId: number, id: number, opts: Pick<OrderFilter, "status"> & { sort?: OrderSort }, before = false): Promise<SQL | undefined> {
  const byId = ((opts.sort === "oldest") !== before ? gt : lt)(order.id, id);
  if (!proofsFirst(opts.status)) return byId;
  const proof = (await exec.select({ id: order.id }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, id), eq(order.paymentMethod, "bank_transfer"), hasProof("sent", "accepted")))).length > 0;
  const beside = and(proof ? PROOF_WAITING : sql`not ${PROOF_WAITING}`, byId);
  return proof === before ? beside : or(beside, before ? PROOF_WAITING : sql`not ${PROOF_WAITING}`);
}

/** Orders per status, every status present. Counts what `listOrders` lists with the same filter, so test orders are included (the dashboard figures leave them out). */
export async function orderStatusCounts(scope: SellerScope, filter: Omit<OrderFilter, "status"> = {}): Promise<Record<OrderStatus, number>> {
  requireCap(scope, "orders.read");
  const rows = await inStore(scope, (scope) => scope.exec.select({ status: order.status, n: count() }).from(order).where(and(eq(order.storeId, scope.storeId), narrowedBy(filter))).groupBy(order.status));
  const by = new Map(rows.map((r) => [r.status, r.n]));
  return Object.fromEntries(ORDER_STATUSES.map((s) => [s, by.get(s) ?? 0])) as Record<OrderStatus, number>;
}

/** The couriers this store's orders go with, the most used first: the choices of the list's courier filter. */
export async function orderCouriers(scope: SellerScope): Promise<{ code: string; label: string }[]> {
  requireCap(scope, "orders.read");
  // lazy: reads every order of the store; keep the couriers of the last months only when a store has many tens of thousands.
  const rows = await inStore(scope, (scope) => scope.exec.select({ code: order.courierCode, name: sql<string | null>`max(${order.courier})` }).from(order).where(and(eq(order.storeId, scope.storeId), isNotNull(order.courierCode))).groupBy(order.courierCode).orderBy(desc(count()), asc(order.courierCode)));
  return rows.map((r) => ({ code: r.code!, label: COURIER_LABELS[r.code!] ?? r.name ?? r.code! }));
}

/** The payment methods this store's orders use, so a filter offers no choice without an order behind it. */
export async function orderPaymentMethods(scope: SellerScope): Promise<("cod" | "manual_transfer" | "bank_transfer")[]> {
  requireCap(scope, "orders.read");
  const rows = await inStore(scope, ({ exec, storeId }) => exec.selectDistinct({ method: order.paymentMethod }).from(order).where(eq(order.storeId, storeId)));
  return rows.map((r) => r.method);
}

/** When the order entered its present status: its last change of status, else the order itself. A note on the same status is no change. */
const STATUS_SINCE = sql`coalesce((select max(${orderStatusHistory.createdAt}) from ${orderStatusHistory} where ${orderStatusHistory.storeId} = ${order.storeId} and ${orderStatusHistory.orderId} = ${order.id} and ${orderStatusHistory.fromStatus} <> ${orderStatusHistory.toStatus}), ${order.createdAt})`.mapWith(order.createdAt);

/**
 * Newest first (or `sort: "oldest"`), keyset pagination on the identity id (monotonic, unique); in the list of unpaid orders those with `proofWaiting` come first. `firstItem` / `lineCount` say what was bought; `destination`,
 * `courier` and `trackingNumber` say where it goes, all from the order's own snapshot. `hasNote`: a colleague wrote on this order (T-191). `billIdr`: what the buyer pays in total, without the `uniqueCode` of a transfer. `waitingSince`: since when it waits for the store, null when it does not (T-201). `replacedBy`: the order that took its place (T-222).
 */
export async function listOrders(scope: SellerScope, opts: OrderFilter & { sort?: OrderSort; cursor?: number; limit?: number } = {}) {
  requireCap(scope, "orders.read");
  const limit = Math.min(Math.max(opts.limit ?? PAGE, 1), 100);
  return inStore(scope, async (scope) => {
    const rows = await scope.exec
      .select({
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        buyerName: order.buyerName,
        total: order.total,
        billIdr: BILL_IDR,
        uniqueCode: UNIQUE_CODE_IDR,
        createdAt: order.createdAt,
        statusSince: STATUS_SINCE,
        waitingSince: WAITING_SINCE,
        testOrder: order.testOrder,
        hasPhysical: order.hasPhysical,
        destination: order.destinationAreaLabel,
        courier: order.courier,
        trackingNumber: order.trackingNumber,
        proofWaiting: PROOF_WAITING,
        refundOwed: REFUND_OWED,
        hasNote: HAS_NOTE,
        replacedBy: replacedBy('"order"'),
      })
      .from(order)
      .leftJoin(orderFinancials, hasBill)
      .where(and(eq(order.storeId, scope.storeId), inStatus(opts.status), narrowedBy(opts), opts.cursor ? await beyond(scope.exec, scope.storeId, opts.cursor, opts) : undefined))
      .orderBy(...inOrder(opts))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const lines = page.length
      ? await scope.exec
          .select({ orderId: orderLine.orderId, title: orderLine.productTitle, variant: orderLine.variantTitle, quantity: orderLine.quantity, productId: variant.productId })
          .from(orderLine)
          .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
          .where(and(eq(orderLine.storeId, scope.storeId), inArray(orderLine.orderId, page.map((o) => o.id))))
          .orderBy(asc(orderLine.orderId), asc(orderLine.variantId))
      : [];
    return {
      orders: page.map((o) => {
        const own = lines.filter((l) => l.orderId === o.id);
        return { ...o, firstItem: own[0] ? { title: own[0].title, variant: own[0].variant, quantity: own[0].quantity, productId: own[0].productId } : null, lineCount: own.length };
      }),
      nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
    };
  });
}

/** The orders right above and below one order in a list with this filter and sort; null at an end. Also for an order that a step just moved out of the filter. */
export async function orderNeighbours(scope: SellerScope, orderId: number, opts: OrderFilter & { sort?: OrderSort } = {}): Promise<{ previous: number | null; next: number | null }> {
  requireCap(scope, "orders.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const nearest = async (before: boolean) => {
      const [r] = await exec.select({ id: order.id }).from(order).where(and(eq(order.storeId, storeId), inStatus(opts.status), narrowedBy(opts), await beyond(exec, storeId, orderId, opts, before))).orderBy(...inOrder(opts, before)).limit(1);
      return r?.id ?? null;
    };
    return { previous: await nearest(true), next: await nearest(false) };
  });
}

/** Number and bill of all orders of a filter, over every page; an order another one replaced is one sale, not two (T-222). A list with a cursor has a sum only inside a period (D-91), so `period` is required. */
export async function orderTotals(scope: SellerScope, filter: OrderFilter & { period: string }): Promise<{ orders: number; billIdr: number }> {
  requireCap(scope, "orders.read");
  if (!filter.period) throw new DomainError("validation", "Pilih rentang tanggal dulu.");
  return inStore(scope, async ({ exec, storeId }) => {
    const [r] = await exec.select({ orders: count(), billIdr: sql<number>`coalesce(sum(${BILL_IDR}), 0)`.mapWith(Number) }).from(order).leftJoin(orderFinancials, hasBill).where(and(eq(order.storeId, storeId), inStatus(filter.status), narrowedBy({ ...filter, kept: true })));
    return r!;
  });
}

export type OrderOutcomeReason = {
  note: string | null;
  at: Date;
};

/**
 * Latest status-history entry that transitioned each order into `cancelled` or `returned`.
 * Ignores non-transition notes written on an already-closed order (such as seller refund notes, where `fromStatus === toStatus`).
 */
export async function orderOutcomeReasons(scope: SellerScope, orderIds: number[]): Promise<Map<number, OrderOutcomeReason>> {
  requireCap(scope, "orders.read");
  const ids = [...new Set(orderIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (ids.length === 0) return new Map();
  const rows = await inStore(scope, ({ exec, storeId }) =>
    exec
      .select({
        orderId: orderStatusHistory.orderId,
        fromStatus: orderStatusHistory.fromStatus,
        toStatus: orderStatusHistory.toStatus,
        note: orderStatusHistory.note,
        createdAt: orderStatusHistory.createdAt,
      })
      .from(orderStatusHistory)
      .where(
        and(
          eq(orderStatusHistory.storeId, storeId),
          inArray(orderStatusHistory.orderId, ids),
          inArray(orderStatusHistory.toStatus, ["cancelled", "returned"]),
        ),
      )
      .orderBy(desc(orderStatusHistory.id)),
  );
  const out = new Map<number, OrderOutcomeReason>();
  for (const r of rows) {
    if (r.fromStatus === r.toStatus) continue;
    if (!out.has(r.orderId)) out.set(r.orderId, { note: r.note, at: r.createdAt });
  }
  return out;
}

export async function getOrder(scope: SellerScope, orderId: number) {
  requireCap(scope, "orders.read");
  return inStore(scope, async (scope) => {
    const [o] = await scope.exec
      .select()
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    if (!o) return null;
    const lines = await scope.exec
      .select({ ...getTableColumns(orderLine), productId: variant.productId, /** T-194: the goods of a returned order; `sellable` null = not looked at yet. */ returned: { quantity: orderReturnLine.quantity, sellable: orderReturnLine.sellable } })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .leftJoin(orderReturnLine, and(eq(orderReturnLine.storeId, orderLine.storeId), eq(orderReturnLine.orderId, orderLine.orderId), eq(orderReturnLine.variantId, orderLine.variantId)))
      .where(and(eq(orderLine.storeId, scope.storeId), eq(orderLine.orderId, orderId)))
      .orderBy(asc(orderLine.variantId));
    const history = await scope.exec
      .select({
        id: orderStatusHistory.id,
        fromStatus: orderStatusHistory.fromStatus,
        toStatus: orderStatusHistory.toStatus,
        note: orderStatusHistory.note,
        actorName: user.name,
        createdAt: orderStatusHistory.createdAt,
      })
      .from(orderStatusHistory)
      .leftJoin(user, eq(user.id, orderStatusHistory.actorUserId))
      .where(and(eq(orderStatusHistory.storeId, scope.storeId), eq(orderStatusHistory.orderId, orderId)))
      .orderBy(asc(orderStatusHistory.id));
    // The checkout row carries no actor, so the history shows transitions only; the
    // order's own created_at is the "placed by buyer" moment.
    const { requestHash: _hash, idempotencyKey: _key, ...safe } = o;
    const risk = o.paymentMethod === "cod" && (o.status === "awaiting_confirmation" || o.status === "on_hold") ? ((await codRisks(scope, [o.id])).get(o.id) ?? []) : [];
    const payment = await orderPaymentView(scope.exec, scope.storeId, orderId);
    // T-106: an order on the store's own AutoLaris account is confirmed on the payments screen (reason and evidence), never by the bare "pay" action.
    // T-113: a bank-transfer order is paid only through the transfer confirmation form (reason, the proof looked at).
    const actions = allowedActions(o.status, o.hasPhysical).filter((a) => a !== "pay" || (!payment?.sellerAccount && o.paymentMethod !== "bank_transfer"));
    const money = await orderMoney(scope.exec, scope.storeId, orderId);
    const redacted = (await scope.exec.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, scope.storeId), eq(orderRedaction.orderId, orderId)))).length > 0;
    // With the join, as in `listOrders`: drizzle drops the table names of a select from one table, and the rule reads three.
    const [turn] = await scope.exec.select({ since: WAITING_SINCE, replacedBy: replacedBy('"order"') }).from(order).leftJoin(orderFinancials, hasBill).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    const statusSince = history.filter((h) => h.fromStatus !== h.toStatus).at(-1)?.createdAt ?? o.createdAt;
    return { ...safe, lines, history, statusSince, waitingSince: turn?.since ?? null, replacedBy: turn?.replacedBy ?? null, payment, actions, risk, redacted, money, billIdr: money?.billIdr ?? o.total, ...(await orderPaymentOutcome(scope.exec, scope.storeId, orderId)) };
  });
}

export type OrderMail = { id: number; subject: string; /** `accepted`: the mail server took it; nothing tells whether it arrived. */ status: "pending" | "accepted" | "failed" | "expired"; createdAt: Date };

/** C50: the buyer's mails of one order, oldest first; empty for another store's order and for an erased buyer. Never the address, the body or a provider error. */
export async function orderMails(scope: SellerScope, orderId: number): Promise<OrderMail[]> {
  requireCap(scope, "orders.read");
  return inStore(scope, async ({ exec }) => {
    const rows = (await exec.execute(sql`select r_mail_id, r_subject, r_status, r_created_at from public.order_mail_status(${orderId}::bigint)`)) as unknown as { r_mail_id: string; r_subject: string; r_status: OrderMail["status"]; r_created_at: string }[];
    return rows.map((r) => ({ id: Number(r.r_mail_id), subject: r.r_subject, status: r.r_status, createdAt: new Date(r.r_created_at) }));
  });
}

// ---------------------------------------------------------------------------
// T-107 money record of an order (ADR-0013 sections 5 and 8, decisions 18 and 26, C-P9). For an order paid to the seller's own accounts Bukalaris
// keeps a written record only: the bill, who bore which fee, and the refunds the seller made outside Bukalaris and recorded here.
// ---------------------------------------------------------------------------

export const SELLER_REFUND_METHOD_LABEL: Record<(typeof SELLER_REFUND_METHODS)[number], string> = {
  bank_transfer: "Transfer bank",
  autolaris: "Lewat AutoLaris",
  cash: "Tunai",
  other: "Lainnya",
};
export type OrderMoney = {
  mode: "platform_held" | "seller_owned";
  /** What the buyer is billed: order total plus the fee the buyer bears (gateway on the attempt, or the COD fee the courier collects). */
  billIdr: number;
  buyerFeeIdr: number;
  paymentFeeBearer: "buyer" | "seller" | null;
  codFeeBearer: "buyer" | "seller" | null;
  expectedGatewayFeeIdr: number;
  expectedCodFeeIdr: number;
  refunds: { id: number; amountIdr: number; refundedOn: string; method: (typeof SELLER_REFUND_METHODS)[number]; reference: string | null; reason: string; recordedBy: string | null; createdAt: Date }[];
  refundedIdr: number;
  /** What can still be recorded as refunded: the bill, or everything that came in when the buyer paid more than one bill, less the refunds recorded. */
  refundableIdr: number;
};

/** The order's frozen money record and its recorded seller refunds. Caller carries the store context. */
export async function orderMoney(tx: Executor, storeId: number, orderId: number): Promise<OrderMoney | null> {
  const [row] = await tx.select({ f: orderFinancials, settled: settledIdr(sql`${storeId}`, sql`${orderId}`) }).from(orderFinancials).where(and(eq(orderFinancials.storeId, storeId), eq(orderFinancials.orderId, orderId)));
  if (!row) return null;
  const { f } = row;
  const refunds = await tx
    .select({ id: orderSellerRefund.id, amountIdr: orderSellerRefund.amountIdr, refundedOn: orderSellerRefund.refundedOn, method: orderSellerRefund.method, reference: orderSellerRefund.reference, reason: orderSellerRefund.reason, recordedBy: user.name, createdAt: orderSellerRefund.createdAt })
    .from(orderSellerRefund)
    .leftJoin(user, eq(user.id, orderSellerRefund.recordedByUserId))
    .where(and(eq(orderSellerRefund.storeId, storeId), eq(orderSellerRefund.orderId, orderId)))
    .orderBy(asc(orderSellerRefund.id));
  const billIdr = f.payableIdr + f.buyerFeeIdr, refundedIdr = refunds.reduce((sum, r) => sum + r.amountIdr, 0);
  return {
    mode: f.moneyMode, billIdr, buyerFeeIdr: f.buyerFeeIdr, paymentFeeBearer: f.paymentFeeBearer, codFeeBearer: f.codFeeBearer,
    expectedGatewayFeeIdr: f.expectedGatewayFeeIdr, expectedCodFeeIdr: f.expectedCodFeeIdr, refunds, refundedIdr,
    refundableIdr: Math.max(billIdr, Number(row.settled)) - refundedIdr,
  };
}

/**
 * C-P9 (T-107): what the signed order-status page shows of an order paid to the seller's own accounts: the COD fee the courier collects on top of the
 * total (bearer `buyer`), the amount the courier collects, and the refunds the seller recorded (amount, day, method; never the seller's note or
 * reference). Null for an invalid link or a platform-held order.
 */
export async function buyerOrderMoneyForLink(exec: Executor, token: string, now = Date.now()) {
  const orderId = verifyOrderLink(token, now);
  const storeId = orderId === null ? null : await resolveOrderStore(exec, orderId);
  if (orderId === null || storeId === null) return null;
  return withStore(exec, storeId, async (tx) => {
    const m = await orderMoney(tx, storeId, orderId);
    if (m?.mode !== "seller_owned") return null;
    return { codFeeIdr: m.codFeeBearer === "buyer" ? m.expectedCodFeeIdr : 0, billIdr: m.billIdr, refunds: m.refunds.map((r) => ({ id: r.id, amountIdr: r.amountIdr, refundedOn: r.refundedOn, method: r.method })), refundedIdr: m.refundedIdr };
  });
}

const WIB_MS = 7 * 60 * 60 * 1000;
export const wibDay = (d: Date) => new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);
/** Today as a WIB calendar day (`YYYY-MM-DD`): the latest refund date the form accepts. */
export const wibToday = (): string => wibDay(new Date());
const refundInput = z.strictObject({
  amountIdr: z.coerce.number({ error: "Isi jumlah refund." }).int("Jumlah refund dalam rupiah bulat.").positive("Jumlah refund harus lebih dari 0.").max(1_000_000_000_000),
  refundedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Isi tanggal refund."),
  method: z.enum(SELLER_REFUND_METHODS, { error: "Pilih cara refund." }),
  reference: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(120, "Referensi maksimal 120 karakter.").optional()),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500),
});

/**
 * Decision 26: the seller refunded the buyer outside Bukalaris and records it on the order. A record only (Bukalaris calls no refund endpoint and
 * moves no money). Owner only (the store's finance capability, C-P5). Refused for a platform-held order (its refunds follow BILL-5), an order no
 * payment ever arrived for, a date in the future or before the order, and a total above what the buyer paid; the database enforces the same (`order_seller_refund_guard`).
 */
export async function recordSellerRefund(scope: SellerScope, orderId: number, raw: unknown, now = new Date()): Promise<number> {
  requireCap(scope, "finance.confirm_payment");
  const input = refundInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx.select({ id: order.id, paidAt: order.paidAt, createdAt: order.createdAt, status: order.status }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    const money = await orderMoney(tx, scope.storeId, orderId);
    if (money?.mode !== "seller_owned") throw new DomainError("platform_held_order", "Pesanan ini dibayar lewat Bukalaris; refundnya diproses Bukalaris, bukan dicatat di sini.");
    // T-88: a payment that arrived after the order closed never sets `paid_at`, and is exactly what the seller has to refund.
    if (!o.paidAt && !(await orderPaymentOutcome(tx, scope.storeId, orderId)).paidAfterClose) throw new DomainError("not_paid", "Refund hanya bisa dicatat untuk pesanan yang sudah dibayar pembeli.");
    if (input.refundedOn > wibDay(now) || input.refundedOn < wibDay(o.createdAt)) throw new DomainError("refund_date", "Tanggal refund tidak boleh sebelum pesanan dibuat atau setelah hari ini.");
    const left = money.refundableIdr;
    if (input.amountIdr > left) throw new DomainError("refund_exceeds_bill", `Total refund melebihi uang yang dibayar pembeli. Sisa yang bisa dicatat: Rp ${idr.format(Math.max(left, 0))}.`);
    const [row] = await tx
      .insert(orderSellerRefund)
      .values({ storeId: scope.storeId, orderId, amountIdr: input.amountIdr, refundedOn: input.refundedOn, method: input.method, reference: input.reference ?? null, reason: input.reason, recordedByUserId: scope.userId })
      .returning({ id: orderSellerRefund.id });
    const note = `Refund Rp ${idr.format(input.amountIdr)} dicatat penjual (${SELLER_REFUND_METHOD_LABEL[input.method].toLowerCase()}, ${input.refundedOn}): ${input.reason}`.slice(0, 500);
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: o.status, toStatus: o.status, actorUserId: scope.userId, note });
    await enqueueRefundNotification(tx, scope.storeId, orderId, row!.id); // T-138: the buyer's mail commits with the record
    // T-112 (ADR-0016 decision 18): refunding revokes any active digital grants on the order.
    await revokeOrderDigitalGrantsInTx(tx, scope.storeId, orderId, scope.userId, `Refund: ${input.reason}`.slice(0, 500));
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "finance.confirm_payment", action: "order.seller_refund.record", subjectKind: "order", subjectId: String(orderId), outcome: "allowed", reason: `amount:${input.amountIdr}` });
    return row!.id;
  });
}

// ---------------------------------------------------------------------------
// COD risk signals (T-35, PR-19). Store-scoped only (Q-14 open): nothing here reads
// another store's orders. The provider receiver score is not used (403 for this account).
// ---------------------------------------------------------------------------

export type RiskReason = { code: "repeat_returned" | "repeat_cancelled" | "repeat_unconfirmed" | "address_incomplete" | "high_amount"; message: string; /** Two words for a row of a list. */ short: string };

/** Address needs a house/street number and some length to be deliverable by a courier. */
export const addressIncomplete = (address: string) => {
  const a = address.trim();
  return a.length < 25 || !/[0-9]/.test(a);
};
const HIGH_AMOUNT_MIN_ORDERS = 3;
const HIGH_AMOUNT_FACTOR = 2;
const idr = new Intl.NumberFormat("id-ID");

const RISK_STATUSES = ["awaiting_confirmation", "on_hold"] as const satisfies readonly OrderStatus[];
/**
 * The risk signals of every COD order among `orderIds` that waits for confirmation, in one query for a whole page; other orders are not in the answer.
 * The other waiting orders of the same phone are the list with `sameBuyer` and these two statuses.
 */
export async function codRisks(scope: SellerScope, orderIds: readonly number[]): Promise<Map<number, RiskReason[]>> {
  requireCap(scope, "orders.read");
  if (orderIds.length === 0) return new Map();
  // lazy: reads the phone and the COD totals of every order of the store, like the customer list; see `customersCte` for the way up.
  const rows = await inStore(scope, async ({ exec, storeId }) => (await exec.execute(sql`
    with page as materialized (
      select o.id, o.total, o.shipping_address, public.buyer_phone_key(o.buyer_phone) as phone_key from ${order} o
      where o.store_id = ${storeId} and o.id in (${sql.join(orderIds.map((id) => sql`${id}`), sql`, `)}) and o.payment_method = 'cod' and o.status in (${sql.join(RISK_STATUSES.map((s) => sql`${s}`), sql`, `)})
    ),
    phones as materialized (select o.id, o.status, public.buyer_phone_key(o.buyer_phone) as phone_key from ${order} o where o.store_id = ${storeId} and not ${isReplaced()}),
    seen as (
      select p.id,
        count(*) filter (where o.status = 'returned') as returned,
        count(*) filter (where o.status = 'cancelled') as cancelled,
        count(*) filter (where o.status in (${sql.join(RISK_STATUSES.map((s) => sql`${s}`), sql`, `)})) as unconfirmed
      from page p join phones o on o.phone_key = p.phone_key and o.id <> p.id group by p.id
    ),
    amounts as (
      select p.id, count(*) as n, percentile_cont(0.5) within group (order by o.total) as median
      from page p join ${order} o on o.store_id = ${storeId} and o.payment_method = 'cod' and o.id <> p.id and not ${isReplaced()} group by p.id
    )
    select p.id, p.total, p.shipping_address, coalesce(s.returned, 0) as returned, coalesce(s.cancelled, 0) as cancelled, coalesce(s.unconfirmed, 0) as unconfirmed, coalesce(a.n, 0) as n, coalesce(a.median, 0) as median
    from page p left join seen s on s.id = p.id left join amounts a on a.id = p.id`)) as unknown as (Record<"id" | "total" | "returned" | "cancelled" | "unconfirmed" | "n" | "median", string | number> & { shipping_address: string | null })[]);
  return new Map(rows.map((r) => {
    const [total, returned, cancelled, unconfirmed, median] = [r.total, r.returned, r.cancelled, r.unconfirmed, r.median].map(Number) as [number, number, number, number, number];
    const reasons: RiskReason[] = [];
    if (returned > 0) reasons.push({ code: "repeat_returned", short: "pernah retur", message: `${returned} pesanan sebelumnya dengan nomor HP ini diretur ke toko ini.` });
    if (cancelled > 0) reasons.push({ code: "repeat_cancelled", short: "pernah batal", message: `${cancelled} pesanan sebelumnya dengan nomor HP ini dibatalkan atau ditolak di toko ini.` });
    if (unconfirmed > 0) reasons.push({ code: "repeat_unconfirmed", short: "pesanan ganda", message: `${unconfirmed} pesanan lain dengan nomor HP ini masih menunggu konfirmasi.` });
    if (r.shipping_address && addressIncomplete(r.shipping_address)) reasons.push({ code: "address_incomplete", short: "alamat kurang", message: "Alamat terlalu pendek atau tanpa nomor rumah/jalan." });
    if (Number(r.n) >= HIGH_AMOUNT_MIN_ORDERS && total > HIGH_AMOUNT_FACTOR * median)
      reasons.push({ code: "high_amount", short: "nilai tinggi", message: `Nilai COD Rp ${idr.format(total)} lebih dari ${HIGH_AMOUNT_FACTOR}× median pesanan COD toko ini (Rp ${idr.format(Math.round(median))}).` });
    return [Number(r.id), reasons];
  }));
}

export const allowedActions = (status: OrderStatus, hasPhysical = true): OrderAction[] =>
  (Object.keys(TRANSITIONS) as OrderAction[]).filter(
    (a) => (TRANSITIONS[a].from as readonly OrderStatus[]).includes(status) && (hasPhysical || (a !== "process" && a !== "ship")),
  );

export const shipInput = z.strictObject({ trackingNumber: z.string().trim().min(3, "Nomor resi minimal 3 karakter.").max(80) });
export const reasonInput = z.strictObject({ reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500) });

/** For a caller that did not look at the order. `skipHeld`: refuse one on hold. `unpaidOnly`: refuse one that no longer waits for its payment, or whose buyer sent a transfer proof nobody decided on yet. `replaced`: another order takes its place in this transaction (T-222), so no cancellation is told. `proofUnseen`: the caller may not see proofs, so an unpaid order with one is refused. */
type StepGuards = { skipHeld?: boolean; unpaidOnly?: boolean; proofUnseen?: boolean; replaced?: boolean };

/**
 * Apply one seller action. `raw` carries the action's input (tracking number for
 * `ship`, reason for `hold`/`reject`/`cancel`; ignored otherwise). Invalid transitions
 * throw `invalid_transition`; a foreign or unknown order throws `not_found`. `opts`: see `StepGuards`.
 */
export async function transitionOrder(scope: SellerScope, orderId: number, action: OrderAction, raw: unknown = {}, opts: StepGuards = {}): Promise<OrderStatus> {
  requireCap(scope, "orders.fulfill");
  if (!Object.hasOwn(TRANSITIONS, action)) throw new DomainError("invalid_action", "Aksi tidak dikenal.");
  const note = action === "ship" ? shipInput.parse(raw).trackingNumber : REASONED.includes(action) ? reasonInput.parse(raw).reason : null;
  return inStore(scope, async ({ exec }) => {
    // T-106 (ADR-0013 decision 24, review finding 2): an order paying through the store's own AutoLaris account is confirmed by hand only with
    // a reason and evidence on the payments screen (`confirmPaymentByHand`, one record per attempt); the bare "pay" action is refused (also in the database).
    if (action === "pay" && (await exec.select({ id: paymentAttempt.id }).from(paymentAttempt).where(and(eq(paymentAttempt.storeId, scope.storeId), eq(paymentAttempt.orderId, orderId), isNotNull(paymentAttempt.paymentAccountId))).limit(1)).length > 0)
      throw new DomainError("manual_confirmation_required", "Pembayaran lewat akun pembayaran milik toko dikonfirmasi di menu Transaksi pembayaran dengan alasan dan bukti.");
    // T-113 (decision 38): a bank-transfer order is paid only through `confirmBankTransfer` (reason, the proof looked at, one record); the database refuses it too.
    if (action === "pay" && (await exec.select({ m: order.paymentMethod }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))))[0]?.m === "bank_transfer")
      throw new DomainError("bank_transfer_confirmation_required", "Pembayaran transfer bank dikonfirmasi lewat formulir konfirmasi transfer pada pesanan ini, dengan alasan.");
    // Whoever cannot look at the proof cannot decide that the buyer did not pay.
    const proofUnseen = action === "cancel" && !can(scope, "finance.confirm_payment");
    return applyTransition(exec, scope.storeId, orderId, action, note, scope.userId, { ...opts, proofUnseen });
  });
}

/**
 * The one place an order changes status (used by `transitionOrder` and by the fulfillment
 * worker, T-39). `tx` must already carry the store context (`inStore`/`withStore`): it locks the
 * order row, re-checks the status, writes the history row and enqueues the notification.
 */
export async function applyTransition(tx: Executor, storeId: number, orderId: number, action: OrderAction, note: string | null, actorUserId: string, opts: StepGuards = {}): Promise<OrderStatus> {
  const t = TRANSITIONS[action];
  const [o] = await tx
    .select({ id: order.id, status: order.status, paymentMethod: order.paymentMethod, hasPhysical: order.hasPhysical })
    .from(order)
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)))
    .for("update");
  if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
  if (opts.skipHeld && o.status === "on_hold") throw new DomainError("invalid_transition", "Pesanan sedang ditahan. Buka pesanannya dulu.");
  if (opts.unpaidOnly && o.status !== "awaiting_payment")
    throw new DomainError("invalid_transition", `Pesanan berstatus "${ORDER_STATUS_LABEL[o.status]}", bukan menunggu pembayaran.`);
  if ((opts.unpaidOnly || opts.proofUnseen) && o.status === "awaiting_payment") {
    // An upload locks the order row first (`uploadPaymentProof`), so no proof can arrive between this look and the cancellation.
    const [sent] = await tx.select({ id: paymentProof.id }).from(paymentProof).where(and(eq(paymentProof.storeId, storeId), eq(paymentProof.orderId, orderId), eq(paymentProof.status, "sent"))).limit(1);
    if (sent) throw new DomainError("proof_waiting", `Pembeli sudah kirim bukti transfer. ${opts.proofUnseen ? "Pemilik toko yang mengeceknya." : "Buka pesanannya dan cek dulu."}`);
  }
  if (!o.hasPhysical && (action === "process" || action === "ship")) {
    throw new DomainError("invalid_transition", "Pesanan digital tidak memiliki proses pengiriman fisik.");
  }
  if (!(t.from as readonly OrderStatus[]).includes(o.status)) {
    throw new DomainError("invalid_transition", `Pesanan berstatus "${ORDER_STATUS_LABEL[o.status]}" tidak bisa diproses dengan aksi ini.`);
  }
  // T-111 (ADR-0016 section 5): a digital-only order completes immediately when paid; a mixed or physical order moves to `placed`.
  const nextStatus: OrderStatus = action === "pay" && !o.hasPhysical ? "completed" : t.to;

  await tx
    .update(order)
    .set({
      status: nextStatus,
      updatedAt: new Date(),
      ...(action === "pay" ? { paidAt: new Date() } : {}),
      ...(action === "confirm" ? { confirmedAt: new Date() } : {}),
      ...(action === "ship" ? { trackingNumber: note } : {}),
    })
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));

  if (RESTOCKING.includes(action)) {
    if (!opts.replaced) await releaseFlash(tx, storeId, orderId); // before the stock, as checkout takes them (D-133)
    await restockOrder(tx, storeId, orderId, opts.replaced ? "Pesanan diubah" : action === "reject" && actorUserId !== BUYER_ACTOR ? "Penolakan pesanan COD" : "Pembatalan pesanan", note, actorUserId);
    // T-112 (ADR-0016 decision 18): cancelling revokes any active digital grants on the order.
    await revokeOrderDigitalGrantsInTx(tx, storeId, orderId, actorUserId, note?.trim() || "Pesanan dibatalkan");
    await settleTerminalOrder(tx, storeId, orderId, "order_cancelled");
  }

  // Prepaid settlement triggers (in the same settlement transaction): digital grants (T-112, ADR-0016 decision 12) + Purchase signal (T-38).
  if (action === "pay") {
    await grantDigitalAccessInTx(tx, storeId, orderId);
    await enqueuePurchase(tx, storeId, orderId);
  }

  await tx.insert(orderStatusHistory).values({
    storeId,
    orderId,
    fromStatus: o.status,
    toStatus: nextStatus,
    actorUserId,
    note: action === "pay" ? (note ?? "Pembayaran transfer dikonfirmasi manual oleh penjual") : action === "confirm" ? "Pesanan COD dikonfirmasi oleh penjual" : note,
  });
  if (!opts.replaced) await enqueueOrderNotifications(tx, storeId, orderId, action); // T-36: no-op for actions without a notification
  return nextStatus;
}

/** Return every stock-tracked line to stock exactly once (the order row lock held by the caller makes the block run at most once per order). */
async function restockOrder(tx: Executor, storeId: number, orderId: number, label: string, note: string | null, actorUserId: string): Promise<void> {
  const lines = await tx
    .select({ variantId: orderLine.variantId, quantity: orderLine.quantity, trackStock: orderLine.trackStock })
    .from(orderLine)
    .where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId)))
    .orderBy(asc(orderLine.variantId)); // same lock order as checkout and adjustStock
  const tracked = lines.filter((l) => l.trackStock);
  for (const l of tracked) {
    await tx
      .update(variant)
      .set({ stock: sql`${variant.stock} + ${l.quantity}` })
      .where(and(eq(variant.storeId, storeId), eq(variant.id, l.variantId)));
  }
  if (tracked.length > 0) {
    await tx.insert(stockAdjustment).values(tracked.map((l) => ({ storeId, variantId: l.variantId, delta: l.quantity, reason: `${label} #${orderId}: ${note}`, actorUserId, orderId })));
  }
}

/**
 * `released` (T-115, ADR-0013 decision 44): a parcel cancelled in the store's OWN courier account releases its booking. A shipped order goes back
 * to `processing` with its resi cleared; an order not shipped yet (no resi, e.g. an unpaid booking) keeps its status (`noop`). Either way the
 * seller may book again.
 */
export type ProviderTransition = "completed" | "returned" | "cancelled" | "released";
export type ProviderTransitionOutcome = { outcome: "applied" | "noop" | "rejected"; status: OrderStatus; reason?: string };
export const PROVIDER_ACTOR = "system:provider-status";

/**
 * The single writer of courier-driven moves (CRMON-02, ADR-0006 decisions 4 and 8). Tracking polls and webhooks may skip steps, so a forward
 * jump (`placed`/`processing` -> `completed`) is accepted; the same status is a no-op; every other move the legal table forbids
 * (`completed -> cancelled`, `completed -> returned`, any move out of a terminal state, `returned` from anywhere but `shipped`) is REJECTED:
 * recorded in the audit log and returned to the caller, never dropped and never thrown into a half-written transaction.
 * Effects, all in the caller's transaction (the order row is locked first):
 *  - `completed`: a COD order books its `sale` as pending (the courier's DELIVERED is the only COD credit, or `source = manual_approved` after the
 *    four-eyes `cod.manual_complete`); a prepaid order's sale already exists and is released by `ledger.release`.
 *  - `cancelled` (before delivery): stock and flash sale quota return once. `returned`: the goods wait for a check (T-194; the database trigger `order_return_lines`
 *    writes the lines). Both: a still-pending prepaid sale is reversed pending-against-pending, the buyer refund of a verified gateway payment is opened.
 * `source = own_waybill` (T-193) is `endOwnWaybill`, which wrote the owner's record first; without it the database refuses the seller login.
 */
export async function applyProviderTransition(
  tx: Executor,
  storeId: number,
  orderId: number,
  target: ProviderTransition,
  ctx: { source: "provider" | "manual_approved" | "own_waybill"; note?: string; actorUserId?: string },
): Promise<ProviderTransitionOutcome> {
  const actor = ctx.actorUserId ?? PROVIDER_ACTOR;
  const [o] = await tx
    .select({ status: order.status, paymentMethod: order.paymentMethod, trackingNumber: order.trackingNumber, accountKind: order.shippingAccountKind })
    .from(order)
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)))
    .for("update");
  if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
  if (o.status === target) return { outcome: "noop", status: o.status };
  const legal: Record<ProviderTransition, readonly OrderStatus[]> = {
    completed: ["placed", "processing", "shipped"],
    returned: ["shipped"],
    cancelled: ["awaiting_confirmation", "on_hold", "awaiting_payment", "placed", "processing", "shipped"],
    released: ["shipped"],
  };
  const reject = async (reason: string): Promise<ProviderTransitionOutcome> => {
    await tx.insert(auditLog).values({ storeId, actorUserId: actor, action: "order.transition_rejected", subjectKind: "order", subjectId: String(orderId), reason: `${o.status} -> ${target}: ${reason}`.slice(0, 400), outcome: "denied" });
    return { outcome: "rejected", status: o.status, reason };
  };
  if (target === "released") {
    // T-115: nothing left the seller (the parcel was cancelled before pickup), so nothing is restocked or settled; the resi of the cancelled parcel is cleared.
    if (o.status === "placed" || o.status === "processing") return { outcome: "noop", status: o.status }; // no resi was issued: the booking alone is released
    if (o.accountKind !== "seller_owned") return reject("not_own_account");
    if (!legal.released.includes(o.status)) return reject("illegal_transition");
    await tx.update(order).set({ status: "processing", trackingNumber: null, updatedAt: new Date() }).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    await tx.insert(orderStatusHistory).values({ storeId, orderId, fromStatus: o.status, toStatus: "processing", actorUserId: actor, note: `${ctx.note ?? "Paket dibatalkan di akun kurir"}; booking dilepas, pesanan bisa dibooking lagi (status kurir)`.slice(0, 500) });
    return { outcome: "applied", status: "processing" };
  }
  if (!legal[target].includes(o.status)) return reject("illegal_transition");
  if (target === "completed" && !o.trackingNumber) return reject("missing_tracking_number");
  const now = new Date();
  await tx
    .update(order)
    .set({ status: target, updatedAt: now, ...(target === "completed" && o.paymentMethod === "cod" ? { paidAt: now } : {}) })
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  // T-115 review major 4 and T-107 review M3 (ADR-0013 section 8): one rule decides what reaches the platform books, the order's frozen
  // `money_mode`; `bookSale` and `settleTerminalOrder` skip a `seller_owned` order (`ledger/boundary.ts`).
  if (target === "completed" && o.paymentMethod === "cod") await bookCodSale(tx, storeId, orderId);
  if (target === "returned" || target === "cancelled") {
    if (target === "cancelled") await releaseFlash(tx, storeId, orderId); // D-133; not for a return
    if (target === "cancelled") await restockOrder(tx, storeId, orderId, "Pembatalan oleh kurir", ctx.note ?? null, actor);
    await settleTerminalOrder(tx, storeId, orderId, target === "returned" ? "order_returned" : "order_cancelled");
  }
  const label = { provider: "status kurir", manual_approved: "disetujui dua orang (manual)", own_waybill: "resi sendiri" }[ctx.source];
  await tx.insert(orderStatusHistory).values({ storeId, orderId, fromStatus: o.status, toStatus: target, actorUserId: actor, note: `${ctx.note ?? ORDER_STATUS_LABEL[target]} (${label})`.slice(0, 500) });
  if (target === "cancelled") await enqueueOrderNotifications(tx, storeId, orderId, "cancel");
  return { outcome: "applied", status: target };
}

/**
 * "Laporkan sudah diterima" (seller). Records the claim in the status history and changes nothing else: no status move, no credit.
 * Delivery is the courier's fact (or a four-eyes manual completion in the Owner console); a seller can never complete for credit. Bukalaris completes
 * only orders whose money it holds, so for any other a claim would wait for nobody and is refused: the courier or the store's owner ends it (T-193).
 */
export async function claimDelivery(scope: SellerScope, orderId: number): Promise<void> {
  requireCap(scope, "orders.fulfill");
  await inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (o.status !== "shipped") throw new DomainError("invalid_transition", "Klaim diterima hanya untuk pesanan yang sedang dikirim.");
    if ((await orderMoneyMode(tx, scope.storeId, orderId)) === "seller_owned") throw new DomainError("seller_owned_order", "Pesanan ini selesai dari status kurir, atau oleh pemilik toko kalau dikirim dengan resi sendiri.");
    const [prior] = await tx.select({ id: orderStatusHistory.id }).from(orderStatusHistory).where(and(eq(orderStatusHistory.storeId, scope.storeId), eq(orderStatusHistory.orderId, orderId), eq(orderStatusHistory.note, CLAIM_NOTE)));
    if (prior) return;
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: "shipped", toStatus: "shipped", actorUserId: scope.userId, note: CLAIM_NOTE });
  });
}
export const CLAIM_NOTE = "Penjual melaporkan paket sudah diterima (menunggu status kurir atau persetujuan Bukalaris)";

// ---------------------------------------------------------------------------
// Inventory (SC-04)
// ---------------------------------------------------------------------------

export const INVENTORY_PAGE_SIZE = 25;
export const INVENTORY_SORTS = ["name", "price", "stock", "sold", "cover"] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];
export type SortDir = "asc" | "desc";
/** An order holds its stock from the moment it is made; these are not sent yet. Sending takes it off the shelf, cancelling puts it back into `stock`. */
const UNSENT = ["awaiting_payment", "awaiting_confirmation", "on_hold", "placed", "processing"] as const satisfies readonly OrderStatus[];
export type InventoryFilter = { q?: string; status?: "draft" | "active" | "archived" | undefined; level?: "out" | "low" | undefined; sort?: InventorySort | undefined; dir?: SortDir | undefined };
/** The stock list of a store as the page and its CSV read it: `level` is habis or menipis, by the rules of low-stock.ts. */
export function stockList(scope: SellerScope, { q = "", status, level, sort = level === "low" ? "cover" : "name", dir = sort === "sold" ? "desc" : "asc" }: InventoryFilter, now: Date) {
  const text = searchText(q);
  const pattern = containing(text);
  const base = and(
    eq(variant.storeId, scope.storeId),
    status && eq(product.status, status),
    text ? or(ilike(product.title, pattern), ilike(variant.title, pattern), ilike(variant.sku, pattern)) : undefined,
  );
  const shelf = { tracked: variant.trackStock, stock: variant.stock, status: shelfStatus(product.status, variant.hidden) };
  const units = sql`coalesce(sold.units, 0)`;
  const cover = coverSql(shelf, units);
  const empty = soldOutSql(shelf), low = runningLowSql({ ...shelf, cover });
  const joined = and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId));
  const sold = sql`${soldSql(scope.storeId, now)} sold`, soldJoin = sql`sold.variant_id = ${variant.id}`;
  const held = sql`(select l.variant_id, sum(l.quantity)::int as units from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id
    where o.store_id = ${scope.storeId} and o.status in ${UNSENT} and l.track_stock group by l.variant_id) held`;
  const back = sql`(select r.variant_id, sum(r.quantity)::int as units from ${orderReturnLine} r where r.store_id = ${scope.storeId} and r.sellable is null group by r.variant_id) back`;
  const by: Record<InventorySort, SQL> = { name: sql`${product.title}`, price: sql`${variant.price}`, stock: sql`(case when ${variant.trackStock} then ${variant.stock} end)`, sold: units, cover };
  const only = and(base, level === "out" ? empty : level === "low" ? low : undefined);
  const rows = (exec: Executor, limit: number, offset = 0) =>
    exec
      .select({
        variantId: variant.id,
        productId: product.id,
        productTitle: product.title,
        productStatus: product.status,
        variantTitle: variant.title,
        hidden: variant.hidden,
        sku: variant.sku,
        price: variant.price,
        stock: variant.stock,
        trackStock: variant.trackStock,
        sold30: sql<number>`${units}::int`,
        coverDays: sql<number | null>`${cover}::int`,
        reserved: sql<number>`coalesce(held.units, 0)::int`,
        unchecked: sql<number>`coalesce(back.units, 0)::int`,
      })
      .from(variant)
      .innerJoin(product, joined)
      .leftJoin(sold, soldJoin)
      .leftJoin(held, sql`held.variant_id = ${variant.id}`)
      .leftJoin(back, sql`back.variant_id = ${variant.id}`)
      .where(only)
      .orderBy(sql`${by[sort]} ${sql.raw(dir === "desc" ? "desc" : "asc")} nulls last`, ...(sort === "cover" ? [asc(variant.stock)] : []), asc(product.title), asc(product.id), asc(variant.id))
      .limit(limit)
      .offset(offset);
  return { base, only, joined, sold, soldJoin, empty, low, rows };
}

/**
 * One page of the stock list (SC-04), with the counts of the tabs under the same search (D-91); all of them count variants.
 * `sold30` / `coverDays`: pieces sold in 30 days and how long the stock lasts at that pace (null = no sales or unlimited).
 * `reserved`: pieces of orders not sent yet, test orders too: already off `stock`, still on the shelf.
 * `unchecked`: pieces of returned orders that wait for the check: on the shelf, not in `stock` until `checkReturn` puts the sellable ones there.
 * `value`: what the counted stock of the whole filter cost, for the owner only; `missing` = variants in stock without a cost.
 * Sorted by product name, "menipis" by the smallest cover; a variant without the figure stands last in either direction.
 */
export async function inventoryPage(scope: SellerScope, { page = 1, ...filter }: InventoryFilter & { page?: number } = {}, now: Date = new Date()) {
  requireCap(scope, "catalog.read");
  const { base, only, joined, sold, soldJoin, empty, low, rows } = stockList(scope, filter, now);
  return inStore(scope, async ({ exec }) => {
    const [n] = await exec.select({ all: sql<number>`count(*)::int`, soldOut: sql<number>`count(*) filter (where ${empty})::int`, low: sql<number>`count(*) filter (where ${low})::int` }).from(variant).innerJoin(product, joined).leftJoin(sold, soldJoin).where(base);
    const total = filter.level === "out" ? n!.soldOut : filter.level === "low" ? n!.low : n!.all;
    const at = pageAt(total, page, INVENTORY_PAGE_SIZE);
    const inStock = sql`${variant.trackStock} and ${variant.stock} > 0`;
    const [value] = can(scope, "finance.read")
      ? await exec
          .select({
            idr: sql<number>`coalesce(sum(${variant.stock} * ${variantCost.costIdr}) filter (where ${inStock}), 0)::bigint`.mapWith(Number),
            known: sql<number>`count(*) filter (where ${inStock} and ${variantCost.costIdr} is not null)::int`,
            missing: sql<number>`count(*) filter (where ${inStock} and ${variantCost.costIdr} is null)::int`,
          })
          .from(variant)
          .innerJoin(product, joined)
          .leftJoin(sold, soldJoin)
          .leftJoin(variantCost, and(eq(variantCost.storeId, variant.storeId), eq(variantCost.variantId, variant.id)))
          .where(only)
      : [];
    return { rows: await rows(exec, INVENTORY_PAGE_SIZE, at.offset), counts: n!, total, page: at.page, pages: at.pages, ...(value && { value }) };
  });
}

export async function listStockAdjustments(scope: SellerScope, limit = 20) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) =>
    scope.exec
      .select({
        id: stockAdjustment.id,
        variantId: stockAdjustment.variantId,
        productTitle: product.title,
        variantTitle: variant.title,
        delta: stockAdjustment.delta,
        reason: stockAdjustment.reason,
        orderId: stockAdjustment.orderId,
        actorName: user.name,
        createdAt: stockAdjustment.createdAt,
      })
      .from(stockAdjustment)
      .innerJoin(variant, and(eq(variant.storeId, stockAdjustment.storeId), eq(variant.id, stockAdjustment.variantId)))
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .leftJoin(user, eq(user.id, stockAdjustment.actorUserId))
      .where(eq(stockAdjustment.storeId, scope.storeId))
      .orderBy(desc(stockAdjustment.id))
      .limit(limit),
  );
}

const stockReason = z.string().trim().min(3, "Alasan wajib diisi (minimal 3 karakter).").max(300);
const adjustInput = z.strictObject({
  delta: z.coerce.number().int("Perubahan harus bilangan bulat.").min(-100_000).max(100_000).refine((d) => d !== 0, "Perubahan tidak boleh 0."),
  reason: stockReason,
});

/** Signed stock adjustment; atomic and never negative (`stock + delta >= 0` in the UPDATE itself). Returns the new stock. */
export async function adjustStock(scope: SellerScope, variantId: number, raw: unknown): Promise<number> {
  requireCap(scope, "inventory.write");
  const { delta, reason } = adjustInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const [row] = await tx
      .update(variant)
      .set({ stock: sql`${variant.stock} + ${delta}` })
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId), sql`${variant.stock} + ${delta} >= 0`))
      .returning({ stock: variant.stock });
    if (!row) {
      const [exists] = await tx
        .select({ stock: variant.stock })
        .from(variant)
        .where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId)));
      if (!exists) throw new DomainError("not_found", "Varian tidak ditemukan.");
      throw new DomainError("insufficient_stock", `Stok tidak cukup: stok saat ini ${exists.stock}, tidak bisa dikurangi ${-delta}.`);
    }
    await tx.insert(stockAdjustment).values({ storeId: scope.storeId, variantId, delta, reason, actorUserId: scope.userId });
    return row.stock;
  });
}

const stockNumber = z.number().int().min(0).max(1_000_000); // the bound of `variantInput.stock`
const countInput = z.strictObject({
  reason: stockReason,
  rows: z.array(z.strictObject({ variantId: z.number().int().positive().safe(), /** The stock the seller was looking at while counting. */ seen: stockNumber, counted: stockNumber }))
    .min(1, "Isi hasil hitung minimal satu varian.").max(INVENTORY_PAGE_SIZE)
    .refine((rows) => new Set(rows.map((r) => r.variantId)).size === rows.length, "Varian tidak boleh berulang."),
});

/**
 * Save the counted stock of many variants in one transaction (C31). Every difference is a normal adjustment with its own history row. A row whose stock
 * is no longer the one the seller saw (an order came in) is left alone and returned in `refused` with its present stock; the others are saved.
 */
export async function saveStockCount(scope: SellerScope, raw: unknown): Promise<{ saved: number; refused: { variantId: number; stock: number }[] }> {
  requireCap(scope, "inventory.write");
  const { reason, rows } = countInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const mine = and(eq(variant.storeId, scope.storeId), inArray(variant.id, rows.map((r) => r.variantId)));
    const now = new Map((await tx.select({ id: variant.id, stock: variant.stock }).from(variant).where(mine).orderBy(asc(variant.id)).for("update")).map((v) => [v.id, v.stock])); // the lock order of checkout
    if (now.size !== rows.length) throw new DomainError("not_found", "Varian tidak ditemukan.");
    const refused = rows.filter((r) => now.get(r.variantId) !== r.seen).map((r) => ({ variantId: r.variantId, stock: now.get(r.variantId)! }));
    const changes = rows.filter((r) => now.get(r.variantId) === r.seen && r.counted !== r.seen);
    for (const r of changes) await tx.update(variant).set({ stock: r.counted }).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, r.variantId)));
    if (changes.length) await tx.insert(stockAdjustment).values(changes.map((r) => ({ storeId: scope.storeId, variantId: r.variantId, delta: r.counted - r.seen, reason, actorUserId: scope.userId })));
    return { saved: changes.length, refused };
  });
}
