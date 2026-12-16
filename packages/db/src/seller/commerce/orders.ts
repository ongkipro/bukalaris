import { and, asc, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { enqueueOrderNotifications, enqueueRefundNotification, verifyOrderLink } from "../../ops/jobs/notify.ts";
import { resolveOrderStore } from "../../platform/resolvers.ts";
import { withStore } from "../../platform/tenant.ts";
import { auditLog, order, orderFinancials, orderLine, orderSellerRefund, ORDER_STATUS_LABEL, ORDER_STATUSES, orderStatusHistory, product, SELLER_REFUND_METHODS, stockAdjustment, user, variant, type OrderStatus } from "../../schema.ts";
import { bookCodSale, settleTerminalOrder } from "../../ledger/ledger.ts";
import { phoneMatches } from "../../buyer/normalize-sql.ts";
import { orderPaymentView } from "../../payments/view.ts";
import { paymentAttempt } from "../../payments/schema-payments.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { enqueuePurchase } from "../../storefront/signals.ts";
import { inStore } from "../../platform/tenant.ts";
import { grantDigitalAccessInTx, revokeOrderDigitalGrantsInTx } from "./digital.ts";
export { ORDER_STATUS_LABEL, ORDER_STATUSES, SELLER_REFUND_METHODS, type OrderStatus } from "../../schema.ts";

// Seller orders (SC-12/SC-13) and inventory (SC-04). Q-10 is still open; the
// defaults taken here are recorded in docs/tracks/orders.md and checkout2.md.
//
// Lifecycle: COD       awaiting_confirmation --(hold)--> on_hold; awaiting_confirmation | on_hold --(confirm)--> placed
//                      awaiting_confirmation | on_hold --(reject)--> cancelled           (T-35, PR-19)
//            transfer  awaiting_payment --(mark paid)--> placed
//            placed --> processing --> shipped --> completed | returned (RTS, in transit only)
//            awaiting_payment | placed | processing --> cancelled
// `completed` and `returned` are reached only through `applyProviderTransition` (the courier's DELIVERED / RTS, or the four-eyes
// manual completion): a seller can never complete an order for credit (ADR-0006 decision 4), so there is no seller `complete` action;
// `claimDelivery` records the seller's claim and changes nothing else. `completed`, `cancelled` and `returned` are terminal, and the database
// refuses every other move too (`order_status_guard`, migration 0013). Every cancellation or return restocks every line exactly once and
// settles the ledger in the same transaction (reverses the still-pending sale, opens the buyer refund of a verified gateway payment).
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

/** Newest first, optional status filter, keyset pagination on the identity id (monotonic, unique). */
export async function listOrders(scope: SellerScope, opts: { status?: string; cursor?: number; limit?: number } = {}) {
  requireCap(scope, "orders.read");
  const status = opts.status ? orderStatusInput.parse(opts.status) : undefined;
  const limit = Math.min(Math.max(opts.limit ?? PAGE, 1), 100);
  const rows = await inStore(scope, (scope) =>
    scope.exec
      .select({
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        buyerName: order.buyerName,
        total: order.total,
        createdAt: order.createdAt,
      })
      .from(order)
      .where(
        and(
          eq(order.storeId, scope.storeId),
          status ? eq(order.status, status) : undefined,
          opts.cursor ? lt(order.id, opts.cursor) : undefined,
        ),
      )
      .orderBy(desc(order.id))
      .limit(limit + 1),
  );
  const page = rows.slice(0, limit);
  return { orders: page, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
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
      .select()
      .from(orderLine)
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
    const risk = o.paymentMethod === "cod" && (o.status === "awaiting_confirmation" || o.status === "on_hold") ? await codRiskReasons(scope, o) : [];
    const payment = await orderPaymentView(scope.exec, scope.storeId, orderId);
    // T-106: an order on the store's own AutoLaris account is confirmed on the payments screen (reason and evidence), never by the bare "pay" action.
    // T-113: a bank-transfer order is paid only through the transfer confirmation form (reason, the proof looked at).
    const actions = allowedActions(o.status, o.hasPhysical).filter((a) => a !== "pay" || (!payment?.sellerAccount && o.paymentMethod !== "bank_transfer"));
    return { ...safe, lines, history, payment, actions, risk, money: await orderMoney(scope.exec, scope.storeId, orderId) };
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
};

/** The order's frozen money record and its recorded seller refunds. Caller carries the store context. */
export async function orderMoney(tx: Executor, storeId: number, orderId: number): Promise<OrderMoney | null> {
  const [f] = await tx.select().from(orderFinancials).where(and(eq(orderFinancials.storeId, storeId), eq(orderFinancials.orderId, orderId)));
  if (!f) return null;
  const refunds = await tx
    .select({ id: orderSellerRefund.id, amountIdr: orderSellerRefund.amountIdr, refundedOn: orderSellerRefund.refundedOn, method: orderSellerRefund.method, reference: orderSellerRefund.reference, reason: orderSellerRefund.reason, recordedBy: user.name, createdAt: orderSellerRefund.createdAt })
    .from(orderSellerRefund)
    .leftJoin(user, eq(user.id, orderSellerRefund.recordedByUserId))
    .where(and(eq(orderSellerRefund.storeId, storeId), eq(orderSellerRefund.orderId, orderId)))
    .orderBy(asc(orderSellerRefund.id));
  return {
    mode: f.moneyMode, billIdr: f.payableIdr + f.buyerFeeIdr, buyerFeeIdr: f.buyerFeeIdr, paymentFeeBearer: f.paymentFeeBearer, codFeeBearer: f.codFeeBearer,
    expectedGatewayFeeIdr: f.expectedGatewayFeeIdr, expectedCodFeeIdr: f.expectedCodFeeIdr, refunds, refundedIdr: refunds.reduce((sum, r) => sum + r.amountIdr, 0),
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
const wibDay = (d: Date) => new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);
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
 * moves no money). Owner only (the store's finance capability, C-P5). Refused for a platform-held order (its refunds follow BILL-5), an order that was
 * never paid, a date in the future or before the order, and a total above the buyer's bill; the database enforces the same (`order_seller_refund_guard`).
 */
export async function recordSellerRefund(scope: SellerScope, orderId: number, raw: unknown, now = new Date()): Promise<number> {
  requireCap(scope, "finance.confirm_payment");
  const input = refundInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx.select({ id: order.id, paidAt: order.paidAt, createdAt: order.createdAt, status: order.status }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    const money = await orderMoney(tx, scope.storeId, orderId);
    if (money?.mode !== "seller_owned") throw new DomainError("platform_held_order", "Pesanan ini dibayar lewat Bukalaris; refundnya diproses Bukalaris, bukan dicatat di sini.");
    if (!o.paidAt) throw new DomainError("not_paid", "Refund hanya bisa dicatat untuk pesanan yang sudah dibayar pembeli.");
    if (input.refundedOn > wibDay(now) || input.refundedOn < wibDay(o.createdAt)) throw new DomainError("refund_date", "Tanggal refund tidak boleh sebelum pesanan dibuat atau setelah hari ini.");
    const left = money.billIdr - money.refundedIdr;
    if (input.amountIdr > left) throw new DomainError("refund_exceeds_bill", `Total refund melebihi tagihan pembeli. Sisa yang bisa dicatat: Rp ${idr.format(Math.max(left, 0))}.`);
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

export type RiskReason = { code: "repeat_cancelled" | "repeat_unconfirmed" | "address_incomplete" | "high_amount"; message: string };

/** Address needs a house/street number and some length to be deliverable by a courier. */
export const addressIncomplete = (address: string) => {
  const a = address.trim();
  return a.length < 25 || !/[0-9]/.test(a);
};
const HIGH_AMOUNT_MIN_ORDERS = 3;
const HIGH_AMOUNT_FACTOR = 2;
const idr = new Intl.NumberFormat("id-ID");

export async function codRiskReasons(
  scope: SellerScope,
  o: { id: number; buyerPhone: string; shippingAddress: string | null; total: number },
): Promise<RiskReason[]> {
  const samePhone = and(eq(order.storeId, scope.storeId), sql`${order.id} <> ${o.id}`, phoneMatches(order.buyerPhone, o.buyerPhone));
  const [[phone], [amount]] = await inStore(scope, (scope) => Promise.all([
    scope.exec
      .select({
        cancelled: sql<number>`count(*) filter (where ${order.status} = 'cancelled')`.mapWith(Number),
        unconfirmed: sql<number>`count(*) filter (where ${order.status} in ('awaiting_confirmation', 'on_hold'))`.mapWith(Number),
      })
      .from(order)
      .where(samePhone),
    scope.exec
      .select({
        n: sql<number>`count(*)`.mapWith(Number),
        median: sql<number>`coalesce(percentile_cont(0.5) within group (order by ${order.total}), 0)`.mapWith(Number),
      })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), eq(order.paymentMethod, "cod"), sql`${order.id} <> ${o.id}`)),
  ]));
  const reasons: RiskReason[] = [];
  if (phone!.cancelled > 0)
    reasons.push({ code: "repeat_cancelled", message: `${phone!.cancelled} pesanan sebelumnya dengan nomor HP ini dibatalkan atau ditolak di toko ini.` });
  if (phone!.unconfirmed > 0)
    reasons.push({ code: "repeat_unconfirmed", message: `${phone!.unconfirmed} pesanan lain dengan nomor HP ini masih menunggu konfirmasi.` });
  if (o.shippingAddress && addressIncomplete(o.shippingAddress))
    reasons.push({ code: "address_incomplete", message: "Alamat terlalu pendek atau tanpa nomor rumah/jalan; pastikan lewat telepon sebelum dikirim." });
  if (amount!.n >= HIGH_AMOUNT_MIN_ORDERS && o.total > HIGH_AMOUNT_FACTOR * amount!.median)
    reasons.push({
      code: "high_amount",
      message: `Nilai COD Rp ${idr.format(o.total)} lebih dari ${HIGH_AMOUNT_FACTOR}× median pesanan COD toko ini (Rp ${idr.format(Math.round(amount!.median))}).`,
    });
  return reasons;
}

export const allowedActions = (status: OrderStatus, hasPhysical = true): OrderAction[] =>
  (Object.keys(TRANSITIONS) as OrderAction[]).filter(
    (a) => (TRANSITIONS[a].from as readonly OrderStatus[]).includes(status) && (hasPhysical || (a !== "process" && a !== "ship")),
  );

const shipInput = z.strictObject({ trackingNumber: z.string().trim().min(3, "Nomor resi minimal 3 karakter.").max(80) });
const reasonInput = z.strictObject({ reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500) });

/**
 * Apply one seller action. `raw` carries the action's input (tracking number for
 * `ship`, reason for `hold`/`reject`/`cancel`; ignored otherwise). Invalid transitions
 * throw `invalid_transition`; a foreign or unknown order throws `not_found`.
 */
export async function transitionOrder(scope: SellerScope, orderId: number, action: OrderAction, raw: unknown = {}): Promise<OrderStatus> {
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
    return applyTransition(exec, scope.storeId, orderId, action, note, scope.userId);
  });
}

/**
 * The one place an order changes status (used by `transitionOrder` and by the fulfillment
 * worker, T-39). `tx` must already carry the store context (`inStore`/`withStore`): it locks the
 * order row, re-checks the status, writes the history row and enqueues the notification.
 */
export async function applyTransition(tx: Executor, storeId: number, orderId: number, action: OrderAction, note: string | null, actorUserId: string): Promise<OrderStatus> {
  const t = TRANSITIONS[action];
  const [o] = await tx
    .select({ id: order.id, status: order.status, paymentMethod: order.paymentMethod, hasPhysical: order.hasPhysical })
    .from(order)
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)))
    .for("update");
  if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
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
    await restockOrder(tx, storeId, orderId, action === "reject" ? "Penolakan pesanan COD" : "Pembatalan pesanan", note, actorUserId);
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
  await enqueueOrderNotifications(tx, storeId, orderId, action); // T-36: no-op for actions without a notification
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
 *  - `returned` / `cancelled` (before delivery): stock returns once, a still-pending prepaid sale is reversed pending-against-pending, the buyer
 *    refund of a verified gateway payment is opened.
 */
export async function applyProviderTransition(
  tx: Executor,
  storeId: number,
  orderId: number,
  target: ProviderTransition,
  ctx: { source: "provider" | "manual_approved"; note?: string; actorUserId?: string },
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
    await restockOrder(tx, storeId, orderId, target === "returned" ? "Pesanan dikembalikan (RTS)" : "Pembatalan oleh kurir", ctx.note ?? null, actor);
    await settleTerminalOrder(tx, storeId, orderId, target === "returned" ? "order_returned" : "order_cancelled");
  }
  const label = ctx.source === "manual_approved" ? "disetujui dua orang (manual)" : "status kurir";
  await tx.insert(orderStatusHistory).values({ storeId, orderId, fromStatus: o.status, toStatus: target, actorUserId: actor, note: `${ctx.note ?? ORDER_STATUS_LABEL[target]} (${label})`.slice(0, 500) });
  if (target === "cancelled") await enqueueOrderNotifications(tx, storeId, orderId, "cancel");
  return { outcome: "applied", status: target };
}

/**
 * "Laporkan sudah diterima" (seller). Records the claim in the status history and changes nothing else: no status move, no credit.
 * Delivery is the courier's fact (or a four-eyes manual completion in the Owner console); a seller can never complete for credit.
 */
export async function claimDelivery(scope: SellerScope, orderId: number): Promise<void> {
  requireCap(scope, "orders.fulfill");
  await inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (o.status !== "shipped") throw new DomainError("invalid_transition", "Klaim diterima hanya untuk pesanan yang sedang dikirim.");
    const [prior] = await tx.select({ id: orderStatusHistory.id }).from(orderStatusHistory).where(and(eq(orderStatusHistory.storeId, scope.storeId), eq(orderStatusHistory.orderId, orderId), eq(orderStatusHistory.note, CLAIM_NOTE)));
    if (prior) return;
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: "shipped", toStatus: "shipped", actorUserId: scope.userId, note: CLAIM_NOTE });
  });
}
export const CLAIM_NOTE = "Penjual melaporkan paket sudah diterima (menunggu status kurir atau persetujuan Bukalaris)";

// ---------------------------------------------------------------------------
// Inventory (SC-04)
// ---------------------------------------------------------------------------

export async function listInventory(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) =>
    scope.exec
      .select({
        variantId: variant.id,
        productId: product.id,
        productTitle: product.title,
        productStatus: product.status,
        variantTitle: variant.title,
        sku: variant.sku,
        stock: variant.stock,
      })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(eq(variant.storeId, scope.storeId))
      .orderBy(asc(product.title), asc(product.id), asc(variant.id)),
  );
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

const adjustInput = z.strictObject({
  delta: z.coerce.number().int("Perubahan harus bilangan bulat.").min(-100_000).max(100_000).refine((d) => d !== 0, "Perubahan tidak boleh 0."),
  reason: z.string().trim().min(3, "Alasan wajib diisi (minimal 3 karakter).").max(300),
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
