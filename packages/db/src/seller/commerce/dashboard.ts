import { and, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { order, orderFinancials, orderLine, orderSellerRefund, refund, signalDestination, signalEvent, variant } from "../../schema.ts";
import { paymentAttempt } from "../../payments/schema-payments.ts";
import { storeMoneyMode } from "../../ledger/boundary.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { SIGNAL_EVENTS, type SignalEventName } from "../../storefront/signals.ts";
import { inStore } from "../../platform/tenant.ts";
import { COD_PAID_OUT } from "./cod-payout.ts";
import { isReplaced } from "./order-replace.ts";

// Seller performance dashboard (T-41, PR-22, SC-01). Read-only aggregates over this
// store's orders and signal events for a period in Asia/Jakarta. Every number here is
// reconciled against raw order rows in test/dashboard.test.ts.
//
// Definitions (kept in one place so the page and the tests agree):
//   order counted      = created in the period and not cancelled (reject = cancelled)
//   goods revenue      = sum(subtotal) of counted orders — integer IDR
//   shipping collected = sum(shipping_fee) of counted orders: buyer-paid ongkir passed
//                        on to the courier/platform, never the seller's revenue (Q-12)
//   COD confirmation   = COD orders with confirmed_at / COD orders created in the period
//   COD rejected       = cancelled COD orders / COD orders created in the period
//                        (a confirmed order that is cancelled later is in both rates)
//   awaiting           = all COD orders in awaiting_confirmation/on_hold, any period:
//                        a work-queue count, so an old unanswered order never hides
//   test orders        = (T-107, ADR-0013 decision 11) created under a sandbox account: never in any
//                        sales figure above or below; they stay in the work queue only
//   collected (T-107)  = a store on its own accounts: orders PAID in the period (`paid_at`: a verified
//                        or hand-confirmed prepaid payment, or a delivered COD parcel), grouped by method
//                        (COD, QRIS, virtual account, other), each at the buyer's bill (order total plus
//                        the fee the buyer bore). Paid straight into the seller's AutoLaris and Mengantar
//                        accounts: a record, not a balance. Refunds the seller recorded in the period are
//                        shown beside it, never netted silently. Bank transfer to the store's own
//                        bank account is its own method (T-113), never shown as AutoLaris money.
//   with courier       = (T-204 S-01) the part of `collected` that is COD: `paid_at` of a COD order is the moment the courier took the cash, not the
//                        moment the store got it. An order leaves this part when the store marks it paid out; its day stays the one of `paid_at`. Every seller screen shows it apart; `collected` less this part is what reached the store.
//
// Money state of the orders created in the period (T-89, `orderMoney`). Every real (not test) order is in exactly ONE state, first match
// wins, so the seven states always add up to the gross order value. The amount is the buyer's bill: order total plus the fee the buyer bore
// (for platform-held money the channel's admin fee is not part of it).
//   order value        = every order created in the period, whatever happened to it
//   cancelled          = status cancelled (rejected COD and expired or cancelled prepaid), also when the buyer had already paid
//   returned           = status returned (parcel sent back), also when the buyer had already paid
//   COD collected      = COD with paid_at (the courier delivered the parcel and took the cash) that the store has not marked as paid out
//   COD paid out       = the same after the store noted that the courier's payout arrived (`cod-payout.ts`, T-204 S-03)
//   COD outstanding    = COD without paid_at: awaiting confirmation, being packed or on its way
//   paid prepaid       = not COD, with paid_at (verified or hand-confirmed payment)
//   unpaid prepaid     = not COD, without paid_at
// Time basis: the day the ORDER was created. `collected` above counts by the day the MONEY came in, so the two differ by design.
//   refunded           = refunds paid back in the period, by the day of the refund whatever the day of the order: those the seller recorded
//                        (`refunded_on`) and those Bukalaris completed for money it held. Never netted against another figure.

export const PERIODS = ["today", "7d", "30d"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_DAYS: Record<Period, number> = { today: 1, "7d": 7, "30d": 30 };

/** WIB is UTC+7 without daylight saving, so a fixed offset is exact. */
const WIB_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The Asia/Jakarta calendar day (`YYYY-MM-DD`) of an instant. */
const wibDate = (d: Date) => new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);

/** Start of the current Asia/Jakarta calendar day, as an instant. */
export function startOfJakartaDay(now: Date): Date {
  const shifted = new Date(now.getTime() + WIB_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - WIB_MS);
}

/** `[from, to)`: the last N Jakarta calendar days including today; `to` is tomorrow 00:00 WIB. */
export function periodRange(period: Period, now = new Date()): { from: Date; to: Date } {
  if (!(period in PERIOD_DAYS)) throw new Error(`unknown period: ${String(period)}`);
  const today = startOfJakartaDay(now);
  return { from: new Date(today.getTime() - (PERIOD_DAYS[period] - 1) * DAY_MS), to: new Date(today.getTime() + DAY_MS) };
}

/** SC-01 custom range: inclusive Jakarta calendar days, at most this many. */
export const CUSTOM_RANGE_MAX_DAYS = 366;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `[from, to)` for the inclusive Jakarta days `fromDay`..`toDay` (`YYYY-MM-DD`), or null when a day is malformed or not a real
 * date, the range is reversed, ends after today (WIB), or spans more than `CUSTOM_RANGE_MAX_DAYS`.
 */
export function customRange(fromDay: unknown, toDay: unknown, now = new Date()): { from: Date; to: Date } | null {
  const day = (v: unknown) => {
    if (typeof v !== "string" || !ISO_DAY.test(v)) return null;
    const t = Date.parse(`${v}T00:00:00+07:00`);
    return Number.isNaN(t) || wibDate(new Date(t)) !== v ? null : t; // 2026-02-30 parses to March: refused
  };
  const from = day(fromDay);
  const to = day(toDay);
  if (from === null || to === null || from > to || to > startOfJakartaDay(now).getTime()) return null;
  if ((to - from) / DAY_MS + 1 > CUSTOM_RANGE_MAX_DAYS) return null;
  return { from: new Date(from), to: new Date(to + DAY_MS) };
}

export type DashboardKpi = {
  /** Every order created in the period, cancelled ones included (drives the empty state). */
  total: number;
  orders: number;
  cancelled: number;
  goodsRevenue: number;
  shippingCollected: number;
  /** Rounded integer IDR; null when there is no counted order. */
  averageOrderValue: number | null;
  cod: { total: number; confirmed: number; cancelled: number };
};
export type FunnelStep = { event: SignalEventName; count: number };
export type TopProduct = { productId: number; title: string; units: number; revenue: number };
export const MONEY_STATES = ["prepaid_paid", "prepaid_unpaid", "cod_collected", "cod_paid_out", "cod_outstanding", "cancelled", "returned"] as const;
export type MoneyState = (typeof MONEY_STATES)[number];
export type MoneyTotal = { orders: number; amountIdr: number };
export type OrderMoneyStates = {
  /** The gross value: the sum of the seven states. */
  orderValue: MoneyTotal;
  states: Record<MoneyState, MoneyTotal>;
  refunded: { refunds: number; amountIdr: number };
  /** Orders among them whose money Bukalaris holds; 0 = everything is paid straight to the seller's own accounts. */
  platformHeldOrders: number;
};
export type CollectedMethod = "cod" | "qris" | "va" | "bank" | "other";
export const COLLECTED_METHOD_LABEL: Record<CollectedMethod, string> = { cod: "COD (lewat Mengantar)", qris: "QRIS (lewat AutoLaris)", va: "Virtual account (lewat AutoLaris)", bank: "Transfer bank (rekening toko)", other: "Lainnya (lewat AutoLaris)" };
export type Collected = { byMethod: { method: CollectedMethod; orders: number; amountIdr: number }[]; orders: number; totalIdr: number; /** COD the courier took from the buyer and that has not reached the store; inside `totalIdr`. */ withCourier: MoneyTotal; refundedIdr: number; refunds: number };
export type Dashboard = {
  period: Period | "custom";
  range: { from: Date; to: Date };
  kpi: DashboardKpi;
  awaiting: number;
  /** `enabled` = at least one ad destination is switched on; without one no event is recorded. */
  funnel: { enabled: boolean; steps: FunnelStep[] };
  /** Top 5 by goods revenue; ties by units. */
  topProducts: TopProduct[];
  /** T-107: money paid straight to the store's own accounts in the period; null for a store whose money the platform holds. */
  collected: Collected | null;
  /** T-89: value and payment state of the orders created in the period, and the refunds paid in it. */
  money: OrderMoneyStates;
};

const n = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)`.mapWith(Number);
const CANCELLED = sql`${order.status} = 'cancelled'`;
const REAL = sql`not ${order.testOrder}`;

/** `period` is a preset or a range already validated by `customRange`. */
export async function sellerDashboard(scope: SellerScope, period: Period | { from: Date; to: Date }, now = new Date()): Promise<Dashboard> {
  requireCap(scope, "orders.read");
  const range = typeof period === "string" ? periodRange(period, now) : period;
  const inPeriod = (col: typeof order.createdAt | typeof signalEvent.createdAt) => and(gte(col, range.from), lt(col, range.to));
  return inStore(scope, async (scope) => {
    const mine = eq(order.storeId, scope.storeId);
    // Each aggregate is one round trip, no per-row work (NFR-1): the planner uses
    // order_store_status_idx for the store + period scan on seeded volumes (docs/tracks/dashboard.md).
    const [[kpi], [queue], funnelRows, dests, top] = await Promise.all([
      scope.exec
        .select({
          total: n(sql`count(*)`),
          orders: n(sql`count(*) filter (where not ${CANCELLED})`),
          cancelled: n(sql`count(*) filter (where ${CANCELLED})`),
          goodsRevenue: n(sql`sum(${order.subtotal}) filter (where not ${CANCELLED})`),
          shippingCollected: n(sql`sum(${order.shippingFee}) filter (where not ${CANCELLED})`),
          codTotal: n(sql`count(*) filter (where ${order.paymentMethod} = 'cod')`),
          codConfirmed: n(sql`count(*) filter (where ${order.paymentMethod} = 'cod' and ${order.confirmedAt} is not null)`),
          codCancelled: n(sql`count(*) filter (where ${order.paymentMethod} = 'cod' and ${CANCELLED})`),
        })
        .from(order)
        .where(and(mine, inPeriod(order.createdAt), REAL, sql`not ${isReplaced('"order"')}`)),
      scope.exec
        .select({ awaiting: n(sql`count(*)`) })
        .from(order)
        .where(and(mine, sql`${order.status} in ('awaiting_confirmation', 'on_hold')`)),
      // One row per destination per event: distinct event ids = events the buyer actually triggered.
      scope.exec
        .select({ event: signalEvent.eventName, count: n(sql`count(distinct ${signalEvent.eventId})`) })
        .from(signalEvent)
        .where(and(eq(signalEvent.storeId, scope.storeId), inPeriod(signalEvent.createdAt)))
        .groupBy(signalEvent.eventName),
      scope.exec
        .select({ id: signalDestination.id })
        .from(signalDestination)
        .where(and(eq(signalDestination.storeId, scope.storeId), eq(signalDestination.enabled, true)))
        .limit(1),
      scope.exec
        .select({
          productId: variant.productId,
          title: sql<string>`max(${orderLine.productTitle})`,
          units: n(sql`sum(${orderLine.quantity})`),
          revenue: n(sql`sum(${orderLine.lineTotal})`),
        })
        .from(orderLine)
        .innerJoin(order, and(eq(order.storeId, orderLine.storeId), eq(order.id, orderLine.orderId)))
        .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
        .where(and(eq(orderLine.storeId, scope.storeId), mine, inPeriod(order.createdAt), sql`not ${CANCELLED}`, REAL))
        .groupBy(variant.productId)
        .orderBy(sql`sum(${orderLine.lineTotal}) desc, sum(${orderLine.quantity}) desc, ${variant.productId}`)
        .limit(5),
    ]);
    const k = kpi!;
    const byEvent = new Map(funnelRows.map((r) => [r.event, r.count]));
    return {
      period: typeof period === "string" ? period : "custom",
      range,
      kpi: {
        total: k.total,
        orders: k.orders,
        cancelled: k.cancelled,
        goodsRevenue: k.goodsRevenue,
        shippingCollected: k.shippingCollected,
        averageOrderValue: k.orders ? Math.round(k.goodsRevenue / k.orders) : null,
        cod: { total: k.codTotal, confirmed: k.codConfirmed, cancelled: k.codCancelled },
      },
      awaiting: queue!.awaiting,
      funnel: { enabled: dests.length > 0, steps: SIGNAL_EVENTS.map((event) => ({ event, count: byEvent.get(event) ?? 0 })) },
      topProducts: top,
      money: await orderMoney(scope.exec, scope.storeId, range),
      collected: (await storeMoneyMode(scope.exec, scope.storeId)) === "seller_owned" ? await collectedIn(scope.exec, scope.storeId, range) : null,
    };
  });
}

/** The one money state of an order (definitions at the top of this file); `o` is the order. */
const MONEY_STATE = sql`case when o.status = 'cancelled' then 'cancelled' when o.status = 'returned' then 'returned'
  when o.payment_method = 'cod' then case when o.paid_at is null then 'cod_outstanding' when ${COD_PAID_OUT} then 'cod_paid_out' else 'cod_collected' end
  when o.paid_at is not null then 'prepaid_paid' else 'prepaid_unpaid' end`;

/** T-89: order value by money state for orders created in `[from, to)` and the refunds paid in it; caller carries the store context (`inStore`). */
async function orderMoney(exec: SellerScope["exec"], storeId: number, range: { from: Date; to: Date }): Promise<OrderMoneyStates> {
  const [from, to] = [range.from.toISOString(), range.to.toISOString()];
  const [rows, [refunds]] = await Promise.all([
    exec.execute<{ state: MoneyState; orders: number; amount: string; held: number }>(sql`
      select x.state, count(*)::int as orders, sum(x.bill)::bigint as amount, count(*) filter (where x.mode = 'platform_held')::int as held from (
        select ${MONEY_STATE} as state, coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as bill, coalesce(f.money_mode, 'platform_held') as mode
          from ${order} o left join ${orderFinancials} f on f.store_id = o.store_id and f.order_id = o.id
         where o.store_id = ${storeId} and not o.test_order and not ${isReplaced()} and o.created_at >= ${from}::timestamptz and o.created_at < ${to}::timestamptz
      ) x group by x.state`),
    // A completed platform refund never changes again (`refund_guard`), so its `updated_at` is the moment it was completed.
    exec.execute<{ refunds: number; amount: string }>(sql`
      select count(*)::int as refunds, coalesce(sum(x.amount_idr), 0)::bigint as amount from (
        select r.order_id, r.amount_idr from ${orderSellerRefund} r where r.store_id = ${storeId} and r.refunded_on >= ${wibDate(range.from)}::date and r.refunded_on < ${wibDate(range.to)}::date
        union all
        select r.order_id, r.amount_idr from ${refund} r where r.store_id = ${storeId} and r.status = 'completed' and r.updated_at >= ${from}::timestamptz and r.updated_at < ${to}::timestamptz
      ) x join ${order} o on o.store_id = ${storeId} and o.id = x.order_id and not o.test_order`),
  ]);
  const states = Object.fromEntries(MONEY_STATES.map((s) => {
    const r = rows.find((x) => x.state === s);
    return [s, { orders: r?.orders ?? 0, amountIdr: Number(r?.amount ?? 0) }];
  })) as Record<MoneyState, MoneyTotal>;
  const all = Object.values(states);
  return {
    orderValue: { orders: all.reduce((a, s) => a + s.orders, 0), amountIdr: all.reduce((a, s) => a + s.amountIdr, 0) },
    states,
    refunded: { refunds: refunds!.refunds, amountIdr: Number(refunds!.amount) },
    platformHeldOrders: rows.reduce((a, r) => a + r.held, 0),
  };
}

/** The `CollectedMethod` of an order `o`. */
export const COLLECTED_METHOD = sql`case when o.payment_method = 'cod' then 'cod' when o.payment_method = 'bank_transfer' then 'bank'
  else coalesce((select case when a.channel_code = 'QRIS' then 'qris' when a.channel_code like 'VA%' then 'va' else 'other' end
                   from ${paymentAttempt} a where a.store_id = o.store_id and a.order_id = o.id order by (a.status = 'paid') desc, a.attempt_no desc limit 1), 'other') end`;

/**
 * T-107: collected amounts by method for `[from, to)`; caller carries the store context (`inStore`). Seller-owned orders only, test orders never. The
 * method of a prepaid order is the channel of its paid (else latest) attempt; a bank transfer to the store's own bank account is "bank".
 */
export async function collectedIn(exec: SellerScope["exec"], storeId: number, range: { from: Date; to: Date }): Promise<Collected> {
  const rows = (await exec.execute(sql`
    select x.method, count(*)::int as orders, coalesce(sum(x.bill), 0)::bigint as amount,
           count(*) filter (where x.state = 'cod_collected')::int as courier_orders, coalesce(sum(x.bill) filter (where x.state = 'cod_collected'), 0)::bigint as courier_amount from (
      select ${COLLECTED_METHOD} as method, ${MONEY_STATE} as state,
             f.payable_idr + f.buyer_fee_idr as bill
        from ${order} o join ${orderFinancials} f on f.store_id = o.store_id and f.order_id = o.id
       where o.store_id = ${storeId} and f.money_mode = 'seller_owned' and not o.test_order
         and o.paid_at >= ${range.from.toISOString()}::timestamptz and o.paid_at < ${range.to.toISOString()}::timestamptz
    ) x group by x.method`)) as unknown as { method: CollectedMethod; orders: number; amount: string; courier_orders: number; courier_amount: string }[];
  const [refunds] = await exec
    .select({ n: n(sql`count(*)`), amountIdr: n(sql`sum(${orderSellerRefund.amountIdr})`) })
    .from(orderSellerRefund)
    .innerJoin(order, and(eq(order.storeId, orderSellerRefund.storeId), eq(order.id, orderSellerRefund.orderId)))
    // Review nit: a refund belongs to the WIB day the seller paid it (`refunded_on`), not the day it was typed in. A payment that came after the order was
    // closed (T-88) is not in the total above, so its refund is not set against it either.
    .where(and(eq(orderSellerRefund.storeId, storeId), REAL, isNotNull(order.paidAt), gte(orderSellerRefund.refundedOn, wibDate(range.from)), lt(orderSellerRefund.refundedOn, wibDate(range.to))));
  const order_: CollectedMethod[] = ["cod", "qris", "va", "bank", "other"];
  const byMethod = order_.map((method) => {
    const r = rows.find((x) => x.method === method);
    return { method, orders: Number(r?.orders ?? 0), amountIdr: Number(r?.amount ?? 0) };
  }).filter((r) => r.orders > 0);
  return { byMethod, orders: byMethod.reduce((a, r) => a + r.orders, 0), totalIdr: byMethod.reduce((a, r) => a + r.amountIdr, 0),
    withCourier: { orders: rows.reduce((a, r) => a + r.courier_orders, 0), amountIdr: rows.reduce((a, r) => a + Number(r.courier_amount), 0) }, refundedIdr: refunds!.amountIdr, refunds: refunds!.n };
}

/** T-107: the finance screen of a store on its own accounts (SC-25 replaced): collected by method over the last 30 days and all time. */
export async function sellerCollected(scope: SellerScope, now = new Date()): Promise<{ last30: Collected; allTime: Collected } | null> {
  requireCap(scope, "finance.read");
  return inStore(scope, async (scope) => {
    if ((await storeMoneyMode(scope.exec, scope.storeId)) !== "seller_owned") return null;
    const last30 = periodRange("30d", now);
    return { last30: await collectedIn(scope.exec, scope.storeId, last30), allTime: await collectedIn(scope.exec, scope.storeId, { from: new Date(0), to: last30.to }) };
  });
}
