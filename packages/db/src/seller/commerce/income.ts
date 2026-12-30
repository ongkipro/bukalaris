import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { DAY_MS, jakartaDate, JAKARTA_OFFSET_MS } from "../../billing/period.ts";
import { storeMoneyMode } from "../../ledger/boundary.ts";
import { issueCsvCell as csvCell } from "../../ops/console-issues.ts";
import { orderBankTransfer, paymentAttempt } from "../../payments/schema-payments.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderFinancials, orderLine, orderLineCost, orderSellerRefund, refund, shipment, type MoneyMode, type OrderStatus } from "../../schema.ts";
import { COURIER_LABELS } from "../../shipping/mengantar/adapter.ts";
import { PARCEL_STATE_MAP, UNMAPPED_CATEGORIES } from "../../shipping/parcel-state.ts";
import { COD_PAID_OUT } from "./cod-payout.ts";
import { CUSTOM_RANGE_MAX_DAYS, MONEY_STATES, periodRange, type CollectedMethod, type MoneyState, type Period } from "./dashboard.ts";
import { orderMatching, searchText } from "./search.ts";
import { isReplaced } from "./order-replace.ts";

// Per-order seller income read service and CSV export (T-168). Requires `finance.read` (owner only).
//
// Definitions (single source of truth; reconciled against `collectedIn` and `orderMoney` in tests):
//   cohort        = real orders (`not order.test_order`, not replaced by another order: T-222) created in `[range.from, range.to)`; with basis "paid" the ones paid in it, in the store's
//                   own money mode, which is exactly what `collectedIn` counts.
//                   Redacted orders stay as financial records (only buyer contact is `[dihapus]`).
//   buyerPaysIdr  = buyer's bill: `coalesce(f.payable_idr + f.buyer_fee_idr, o.total)`, identical to
//                   `orderMoney().billIdr` and `collectedIn`.
//   goodsIdr      = `coalesce(f.subtotal_idr, o.subtotal)` (gross goods before discount).
//   discountIdr   = `goodsDiscountIdr + shippingDiscountIdr` (total store-funded discount).
//   shippingIdr   = `coalesce(f.shipping_charged_idr, o.shipping_fee)` (buyer-paid shipping).
//   codFeeIdr     = provider COD fee (`f.expected_cod_fee_idr + f.cod_fee_idr + f.cod_fee_vat_idr`).
//   storeFeeIdr   = provider fee the store bears: `(cod_fee_bearer = 'seller' ? expected_cod_fee_idr : 0)`
//                   `+ (payment_fee_bearer = 'seller' ? expected_gateway_fee_idr : 0)`.
//   refundedIdr   = recorded refunds on this order: sum(`order_seller_refund.amount_idr`) plus completed
//                   platform `refund.amount_idr`.
//   netIdr        = what is left for the store (realized, integer IDR):
//                     - `paid_at IS NULL` (unpaid / outstanding / unpaid cancel / unpaid RTS): `0`.
//                     - `paid_at IS NOT NULL` and `status = 'cancelled'` (never delivered):
//                       `payable_idr - storeFeeIdr - refundedIdr`.
//                     - `paid_at IS NOT NULL` and `status <> 'cancelled'`:
//                       `sale_amount_idr - shippingDiscountIdr - storeFeeIdr - refundedIdr`
//                       (which equals `goodsIdr - discountIdr - storeFeeIdr - refundedIdr` on seller-owned orders).
//   expectedNetIdr = the same for an order whose money can still come in (`cod_outstanding`, `prepaid_unpaid`), as if the buyer paid it in full; 0 for
//                   every other order. Never added to `netIdr`: one is money, the other a hope.
//   incomeLines   = from goods to `netIdr`, for any filter (T-190): goods - goods discount + shipping - courier shipping + other - store fee
//                   - refund - expected (open orders) - lost = net. `courierShippingIdr` = shipping plus the store's shipping discount, 0 when
//                   cancelled: `shippingIdr` is what the buyer pays after that discount, the courier takes the full price.
//                   `lostIdr` = what an unpaid cancelled or returned order would have left. `otherIdr` = tax and platform-held commission
//                   inside `sale_amount_idr`; 0 on seller-owned orders.
//   marginIdr     = `netIdr` less `costIdr`, the cost of the goods as it was at the sale (T-191). Both are null unless the order is counted: paid, not
//                   cancelled or returned, and every line has a cost. `marginLines` leads from the net of a filter to its margin.
//   codStage      = where the goods of a `cod_outstanding` order are, null for every other order: `unsent` (not shipped), `trouble` (shipped, and
//                   the parcel is a problem or on its way back by its status or the courier's own category), `road` (every other shipped one).
//   withCourierIdr = the part of `collectedIdr` the courier still holds: COD orders in state `cod_collected` (T-204 S-01). It is inside `netIdr` too: the
//                   buyer paid, so the sale is done, but the cash is not in the store yet.
//   moneyState    = the exact 7-state partition of `dashboard.ts` (`MONEY_STATES`).
//   method        = the exact 5-method classification of `collectedIn` (`CollectedMethod`).

export const INCOME_PAGE_SIZE = 20;
export const INCOME_CSV_MAX_ROWS = 5_000;

export const INCOME_CSV_COLUMNS = [
  "order_id",
  "created_at_wib",
  "paid_at_wib",
  "order_status",
  "money_state",
  "method",
  "money_mode",
  "buyer_name",
  "buyer_pays_idr",
  "goods_idr",
  "goods_discount_idr",
  "shipping_discount_idr",
  "discount_idr",
  "shipping_idr",
  "cod_fee_idr",
  "store_fee_idr",
  "refunded_idr",
  "net_idr",
  "expected_net_idr",
  "cost_idr",
  "margin_idr",
  "with_courier_idr",
  "unique_code_idr",
] as const;

export type IncomeRange = Period | { from: Date; to: Date };

/** Money that can still come in. */
export const OPEN_MONEY_STATES = ["cod_outstanding", "prepaid_unpaid"] as const satisfies readonly MoneyState[];
/** The day an order belongs to: the day it was placed, or the day its money came in. */
export type IncomeBasis = "placed" | "paid";
/** Where the goods of a COD order are whose money is still out. */
export const COD_STAGES = ["unsent", "road", "trouble"] as const;
export type CodStage = (typeof COD_STAGES)[number];
export type IncomeFilter = {
  /** Only COD orders still to be paid, in this stage. */
  stage?: CodStage | undefined;
  /** "open": every state of `OPEN_MONEY_STATES`. */
  state?: MoneyState | "open" | undefined;
  method?: CollectedMethod | undefined;
  /** A courier code; "none" for orders without a courier. */
  courier?: string | undefined;
  basis?: IncomeBasis | undefined;
  /** An order number, a buyer or anything else the order list finds an order by (`orderMatching`). */
  q?: string | undefined;
};
export type SellerIncomeQuery = IncomeFilter & {
  range: IncomeRange;
  /** Keyset cursor: the last order of the page before. */
  cursor?: number | undefined;
  /** Newest first unless "oldest". */
  sort?: "oldest" | undefined;
};

export type SellerIncomeRow = {
  orderId: number;
  orderStatus: OrderStatus;
  moneyState: MoneyState;
  method: CollectedMethod;
  moneyMode: MoneyMode;
  buyerName: string;
  /** Buyer's bill (`payable_idr + buyer_fee_idr`), integer IDR. */
  buyerPaysIdr: number;
  /** Gross goods subtotal before discounts, integer IDR. */
  goodsIdr: number;
  goodsDiscountIdr: number;
  shippingDiscountIdr: number;
  /** Total store-funded discount (`goodsDiscountIdr + shippingDiscountIdr`), integer IDR. */
  discountIdr: number;
  /** Buyer-paid shipping (`shipping_fee`), integer IDR. */
  shippingIdr: number;
  /** Provider COD fee (regardless of bearer), integer IDR. */
  codFeeIdr: number;
  /** Provider fee borne by the store (COD or gateway fee when bearer is `seller`), integer IDR. */
  storeFeeIdr: number;
  /** Recorded refunds on this order (seller-recorded or completed platform refunds), integer IDR. */
  refundedIdr: number;
  /** Realized net left for the store, integer IDR (0 while unpaid). */
  netIdr: number;
  /** What the store would keep once an open order is paid, integer IDR (0 for paid, cancelled and returned orders). */
  expectedNetIdr: number;
  /** What the goods cost at the sale; null when this order has no margin. */
  costIdr: number | null;
  marginIdr: number | null;
  /** What the buyer transfers on top of the bill (T-204 S-04), 0 without a code; never in another figure of this row. */
  uniqueCodeIdr: number;
  /** Lines sold without a known cost. */
  uncostedLines: number;
  createdAt: Date;
  paidAt: Date | null;
  updatedAt: Date;
};

export type SellerIncomeTotals = {
  orders: number;
  /** Orders in this cohort with `paid_at IS NOT NULL`. */
  collectedOrders: number;
  /** Sum of `buyerPaysIdr` across all orders in the cohort. */
  buyerPaysIdr: number;
  /** Sum of `buyerPaysIdr` across paid orders (`paid_at IS NOT NULL`), matching `collectedIn.totalIdr`. */
  collectedIdr: number;
  /** The COD part of `collectedIdr` that the courier took and the store has not received. */
  withCourierOrders: number;
  withCourierIdr: number;
  goodsIdr: number;
  goodsDiscountIdr: number;
  shippingDiscountIdr: number;
  discountIdr: number;
  shippingIdr: number;
  codFeeIdr: number;
  storeFeeIdr: number;
  refundedIdr: number;
  netIdr: number;
  /** Beside `netIdr`, never in it. */
  expectedNetIdr: number;
  /** The full shipping price that goes on to the courier, what the store gave as a shipping discount included. */
  courierShippingIdr: number;
  /** What unpaid cancelled and returned orders would have left. */
  lostIdr: number;
  otherIdr: number;
  /** The unique codes of paid transfer orders: the store keeps them, and no other figure here counts them. */
  uniqueCodeIdr: number;
  /** The orders with a margin, and the sums over exactly those. */
  costedOrders: number;
  costIdr: number;
  marginIdr: number;
};

export type SellerIncomeResult = {
  period: Period | "custom";
  range: { from: Date; to: Date };
  rows: SellerIncomeRow[];
  nextCursor: number | null;
  /** Totals over the entire range and the whole filter, independent of `cursor`. */
  totals: SellerIncomeTotals;
  /** The same totals per payment method under the filter without `method`, so another method can be chosen. Without a `method` filter they add up to `totals`. */
  byMethod: (SellerIncomeTotals & { method: CollectedMethod })[];
  /** Orders per money state under the filter without `state` and `stage`. */
  states: Record<MoneyState, number>;
  /** `cod_outstanding` cut by stage, buyer's bill, under the filter without `state` and `stage`. */
  codStages: Record<CodStage, MoneyPart>;
};

export type SellerIncomeCsv = {
  /** UTF-8 BOM + CRLF CSV with every cell passed through `issueCsvCell` (formula-injection safe). */
  csv: string;
  rows: number;
  /** True when more than `INCOME_CSV_MAX_ROWS` (5,000) orders matched and the export was cut at the limit. */
  truncated: boolean;
  maxRows: number;
  range: { from: Date; to: Date };
};

const stateSchema = z.enum([...MONEY_STATES, "open"]);
const stageSchema = z.enum(COD_STAGES);
const courierSchema = z.string().trim().min(1).max(40);
const basisSchema = z.enum(["placed", "paid"]);
/** The payment methods in the order the report lists them. */
export const INCOME_METHODS = ["cod", "qris", "va", "bank", "other"] as const satisfies readonly CollectedMethod[];
const methodSchema = z.enum(INCOME_METHODS);

function resolveRange(input: IncomeRange, now: Date): { period: Period | "custom"; range: { from: Date; to: Date } } {
  if (typeof input === "string") return { period: input, range: periodRange(input, now) };
  const fromMs = input.from instanceof Date ? input.from.getTime() : NaN;
  const toMs = input.to instanceof Date ? input.to.getTime() : NaN;
  const span = toMs - fromMs;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || span <= 0 || span > CUSTOM_RANGE_MAX_DAYS * DAY_MS) {
    throw new DomainError("range_invalid", "Rentang tanggal tidak valid.");
  }
  return { period: "custom", range: { from: new Date(fromMs), to: new Date(toMs) } };
}

type RawIncomeRow = {
  order_id: string | number;
  order_status: OrderStatus;
  money_state: MoneyState;
  method: CollectedMethod;
  money_mode: MoneyMode;
  buyer_name: string;
  buyer_pays_idr: string | number;
  goods_idr: string | number;
  goods_discount_idr: string | number;
  shipping_discount_idr: string | number;
  discount_idr: string | number;
  shipping_idr: string | number;
  cod_fee_idr: string | number;
  store_fee_idr: string | number;
  refunded_idr: string | number;
  net_idr: string | number;
  expected_net_idr: string | number;
  cost_idr: string | number | null;
  margin_idr: string | number | null;
  unique_code_idr: string | number;
  uncosted_lines: number;
  created_at: Date | string;
  paid_at: Date | string | null;
  updated_at: Date | string;
};

type RawIncomeTotals = {
  method: CollectedMethod;
  money_state: MoneyState;
  cod_stage: CodStage | null;
  orders: number;
  collected_orders: number;
  buyer_pays_idr: string | number;
  collected_idr: string | number;
  with_courier_orders: number;
  with_courier_idr: string | number;
  goods_idr: string | number;
  goods_discount_idr: string | number;
  shipping_discount_idr: string | number;
  discount_idr: string | number;
  shipping_idr: string | number;
  cod_fee_idr: string | number;
  store_fee_idr: string | number;
  refunded_idr: string | number;
  net_idr: string | number;
  expected_net_idr: string | number;
  courier_shipping_idr: string | number;
  lost_idr: string | number;
  other_idr: string | number;
  unique_code_idr: string | number;
  costed_orders: number;
  cost_idr: string | number;
  margin_idr: string | number;
};

const mapTotals = (t: RawIncomeTotals): SellerIncomeTotals => ({
  orders: Number(t.orders),
  collectedOrders: Number(t.collected_orders),
  buyerPaysIdr: Number(t.buyer_pays_idr),
  collectedIdr: Number(t.collected_idr),
  withCourierOrders: Number(t.with_courier_orders),
  withCourierIdr: Number(t.with_courier_idr),
  goodsIdr: Number(t.goods_idr),
  goodsDiscountIdr: Number(t.goods_discount_idr),
  shippingDiscountIdr: Number(t.shipping_discount_idr),
  discountIdr: Number(t.discount_idr),
  shippingIdr: Number(t.shipping_idr),
  codFeeIdr: Number(t.cod_fee_idr),
  storeFeeIdr: Number(t.store_fee_idr),
  refundedIdr: Number(t.refunded_idr),
  netIdr: Number(t.net_idr),
  expectedNetIdr: Number(t.expected_net_idr),
  courierShippingIdr: Number(t.courier_shipping_idr),
  lostIdr: Number(t.lost_idr),
  otherIdr: Number(t.other_idr),
  uniqueCodeIdr: Number(t.unique_code_idr),
  costedOrders: Number(t.costed_orders),
  costIdr: Number(t.cost_idr),
  marginIdr: Number(t.margin_idr),
});
const NO_TOTALS: SellerIncomeTotals = { orders: 0, collectedOrders: 0, buyerPaysIdr: 0, collectedIdr: 0, withCourierOrders: 0, withCourierIdr: 0, goodsIdr: 0, goodsDiscountIdr: 0, shippingDiscountIdr: 0, discountIdr: 0, shippingIdr: 0, codFeeIdr: 0, storeFeeIdr: 0, refundedIdr: 0, netIdr: 0, expectedNetIdr: 0, courierShippingIdr: 0, lostIdr: 0, otherIdr: 0, uniqueCodeIdr: 0, costedOrders: 0, costIdr: 0, marginIdr: 0 };
const addTotals = (a: SellerIncomeTotals, b: SellerIncomeTotals) =>
  Object.fromEntries((Object.keys(NO_TOTALS) as (keyof SellerIncomeTotals)[]).map((k) => [k, a[k] + b[k]])) as SellerIncomeTotals;

export type IncomeLine = { key: "goods" | "discount" | "shipping" | "courier" | "other" | "fee" | "refund" | "open" | "lost"; idr: number };
/** The signed lines that add up to `netIdr`. Goods, goods discount, shipping and refund always, the others when there is something in them. */
export function incomeLines(t: SellerIncomeTotals): IncomeLine[] {
  // `0 - x`, not `-x`: minus zero prints as "-Rp 0".
  const lines: IncomeLine[] = [
    { key: "goods", idr: t.goodsIdr },
    { key: "discount", idr: 0 - t.goodsDiscountIdr },
    { key: "shipping", idr: t.shippingIdr },
    { key: "courier", idr: 0 - t.courierShippingIdr },
    { key: "other", idr: t.otherIdr },
    { key: "fee", idr: 0 - t.storeFeeIdr },
    { key: "refund", idr: 0 - t.refundedIdr },
    { key: "open", idr: 0 - t.expectedNetIdr },
    { key: "lost", idr: 0 - t.lostIdr },
  ];
  return lines.filter((l) => l.idr !== 0 || ["goods", "discount", "shipping", "refund"].includes(l.key));
}

export type MarginLine = { key: "cost" | "uncounted" | "margin"; idr: number; /** Paid orders that are not in the margin. */ orders?: number };
/** From `netIdr` to the margin of the same filter; nothing when no order has a cost. The first ones add up with `netIdr` to the last. */
export function marginLines(t: SellerIncomeTotals): MarginLine[] {
  if (t.costedOrders === 0) return [];
  const orders = t.collectedOrders - t.costedOrders;
  return [{ key: "cost", idr: 0 - t.costIdr }, ...(orders > 0 ? [{ key: "uncounted" as const, idr: t.marginIdr + t.costIdr - t.netIdr, orders }] : []), { key: "margin", idr: t.marginIdr }];
}

/** The courier's own words for a parcel that is a problem or on its way back; its shipment status alone may still say "in transit". */
const TROUBLE_CATEGORIES = [...Object.entries(PARCEL_STATE_MAP).filter(([, row]) => row.parcel === "returning").map(([category]) => category), ...UNMAPPED_CATEGORIES];

const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

function mapIncomeRow(r: RawIncomeRow): SellerIncomeRow {
  return {
    orderId: Number(r.order_id),
    orderStatus: r.order_status,
    moneyState: r.money_state,
    method: r.method,
    moneyMode: r.money_mode,
    buyerName: r.buyer_name,
    buyerPaysIdr: Number(r.buyer_pays_idr),
    goodsIdr: Number(r.goods_idr),
    goodsDiscountIdr: Number(r.goods_discount_idr),
    shippingDiscountIdr: Number(r.shipping_discount_idr),
    discountIdr: Number(r.discount_idr),
    shippingIdr: Number(r.shipping_idr),
    codFeeIdr: Number(r.cod_fee_idr),
    storeFeeIdr: Number(r.store_fee_idr),
    refundedIdr: Number(r.refunded_idr),
    netIdr: Number(r.net_idr),
    expectedNetIdr: Number(r.expected_net_idr),
    costIdr: r.cost_idr === null ? null : Number(r.cost_idr),
    marginIdr: r.margin_idr === null ? null : Number(r.margin_idr),
    uniqueCodeIdr: Number(r.unique_code_idr),
    uncostedLines: r.uncosted_lines,
    createdAt: toDate(r.created_at),
    paidAt: r.paid_at === null ? null : toDate(r.paid_at),
    updatedAt: toDate(r.updated_at),
  };
}

/** `of`: the orders of a range by `at`, or one order by its number. `mode`: only orders whose money goes there. */
function incomeCte(storeId: number, of: { from: Date; to: Date; at: "created_at" | "paid_at"; mode?: MoneyMode } | { orderId: number }): SQL {
  const cohort = "orderId" in of ? sql`o.id = ${of.orderId}` : sql`${of.at === "created_at" ? sql`not ${isReplaced()} and` : sql``} o.${sql.raw(of.at)} >= ${of.from.toISOString()}::timestamptz and o.${sql.raw(of.at)} < ${of.to.toISOString()}::timestamptz
    ${of.mode ? sql`and coalesce(f.money_mode, 'platform_held') = ${of.mode}` : sql``}`;
  return sql`
    with base as (
      select
        o.id as order_id,
        o.status as order_status,
        case
          when o.status = 'cancelled' then 'cancelled'
          when o.status = 'returned' then 'returned'
          when o.payment_method = 'cod' then
            case when o.paid_at is null then 'cod_outstanding' when ${COD_PAID_OUT} then 'cod_paid_out' else 'cod_collected' end
          when o.paid_at is not null then 'prepaid_paid'
          else 'prepaid_unpaid'
        end as money_state,
        case
          when o.payment_method = 'cod' then 'cod'
          when o.payment_method = 'bank_transfer' then 'bank'
          else coalesce((
            select case
              when a.channel_code = 'QRIS' then 'qris'
              when a.channel_code like 'VA%' then 'va'
              else 'other'
            end
            from ${paymentAttempt} a
            where a.store_id = o.store_id and a.order_id = o.id
            order by (a.status = 'paid') desc, a.attempt_no desc
            limit 1
          ), 'other')
        end as method,
        coalesce(f.money_mode, 'platform_held') as money_mode,
        case when o.payment_method = 'cod' and o.paid_at is null and o.status not in ('cancelled', 'returned') then
          case
            when o.status not in ('shipped', 'completed') then 'unsent'
            when s.status in ('problem', 'returned') or upper(btrim(s.provider_status)) in (${sql.join(TROUBLE_CATEGORIES.map((c) => sql`${c}`), sql`, `)}) then 'trouble'
            else 'road'
          end
        end as cod_stage,
        o.courier_code,
        o.courier,
        o.buyer_name,
        coalesce(f.payable_idr, o.total) as payable_idr,
        coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as buyer_pays_idr,
        coalesce(f.subtotal_idr, o.subtotal) as goods_idr,
        coalesce(f.goods_discount_idr, o.goods_discount) as goods_discount_idr,
        coalesce(f.shipping_discount_idr, o.shipping_discount) as shipping_discount_idr,
        coalesce(f.shipping_charged_idr, o.shipping_fee) as shipping_idr,
        coalesce(f.expected_cod_fee_idr, 0) + coalesce(f.cod_fee_idr, 0) + coalesce(f.cod_fee_vat_idr, 0) as cod_fee_idr,
        (case when f.cod_fee_bearer = 'seller' then coalesce(f.expected_cod_fee_idr, 0) else 0 end)
          + (case when f.payment_fee_bearer = 'seller' then coalesce(f.expected_gateway_fee_idr, 0) else 0 end) as store_fee_idr,
        coalesce(f.sale_amount_idr, o.subtotal - o.goods_discount) as sale_amount_idr,
        coalesce(sr.amount_idr, 0) + coalesce(pr.amount_idr, 0) as refunded_idr,
        coalesce(t.unique_code, 0) as unique_code_idr,
        k.cost_idr as line_cost_idr,
        k.uncosted_lines,
        o.created_at,
        o.paid_at,
        o.updated_at
      from ${order} o
      left join ${orderFinancials} f
        on f.store_id = o.store_id and f.order_id = o.id
      left join ${orderBankTransfer} t
        on t.store_id = o.store_id and t.order_id = o.id
      left join ${shipment} s
        on s.store_id = o.store_id and s.order_id = o.id
      left join (
        select order_id, sum(amount_idr)::bigint as amount_idr
        from ${orderSellerRefund}
        where store_id = ${storeId}
        group by order_id
      ) sr on sr.order_id = o.id
      left join (
        select order_id, sum(amount_idr)::bigint as amount_idr
        from ${refund}
        where store_id = ${storeId} and status = 'completed'
        group by order_id
      ) pr on pr.order_id = o.id
      left join lateral (
        select sum(l.quantity * c.unit_cost_idr)::bigint as cost_idr, count(*) filter (where c.unit_cost_idr is null)::int as uncosted_lines
        from ${orderLine} l
        left join ${orderLineCost} c on c.store_id = l.store_id and c.order_id = l.order_id and c.variant_id = l.variant_id
        where l.store_id = o.store_id and l.order_id = o.id
      ) k on true
      where o.store_id = ${storeId}
        and not o.test_order
        and ${cohort}
    ),
    kept as (
      select base.*,
        case when order_status = 'cancelled' then 0 else shipping_idr + shipping_discount_idr end as courier_shipping_idr,
        case when order_status = 'cancelled' then payable_idr else sale_amount_idr - shipping_discount_idr end as kept_idr,
        case when paid_at is not null and order_status not in ('cancelled', 'returned') and uncosted_lines = 0 then line_cost_idr end as cost_idr
      from base
    ),
    computed as (
      select
        b.order_id,
        b.order_status,
        b.money_state,
        b.method,
        b.cod_stage,
        b.money_mode,
        b.courier_code,
        b.courier,
        b.buyer_name,
        b.buyer_pays_idr,
        b.goods_idr,
        b.goods_discount_idr,
        b.shipping_discount_idr,
        (b.goods_discount_idr + b.shipping_discount_idr)::bigint as discount_idr,
        b.shipping_idr,
        b.cod_fee_idr,
        b.store_fee_idr,
        b.refunded_idr,
        case when b.paid_at is null then 0::bigint else (b.kept_idr - b.store_fee_idr - b.refunded_idr)::bigint end as net_idr,
        case when b.paid_at is null and b.money_state in ('cancelled', 'returned') then (b.kept_idr - b.store_fee_idr - b.refunded_idr)::bigint else 0::bigint end as lost_idr,
        b.courier_shipping_idr,
        (b.kept_idr - (b.goods_idr - b.goods_discount_idr + b.shipping_idr - b.courier_shipping_idr))::bigint as other_idr,
        case when b.money_state in ('cod_outstanding', 'prepaid_unpaid') then (b.kept_idr - b.store_fee_idr)::bigint else 0::bigint end as expected_net_idr,
        b.cost_idr,
        (b.kept_idr - b.store_fee_idr - b.refunded_idr - b.cost_idr)::bigint as margin_idr,
        b.unique_code_idr,
        b.uncosted_lines,
        b.created_at,
        b.paid_at,
        b.updated_at
      from kept b
    )`;
}

const inStates = (state: MoneyState | "open" | undefined, of: MoneyState) => !state || (state === "open" ? (OPEN_MONEY_STATES as readonly MoneyState[]).includes(of) : of === state);
/** The filter as the list, its totals and its CSV read it. */
async function narrowed(exec: SellerScope["exec"], storeId: number, range: { from: Date; to: Date }, filter: IncomeFilter) {
  const state = stateSchema.optional().parse(filter.state);
  const method = methodSchema.optional().parse(filter.method);
  const courier = courierSchema.optional().parse(filter.courier);
  const stage = stageSchema.optional().parse(filter.stage);
  const paid = basisSchema.optional().parse(filter.basis) === "paid";
  const matching = orderMatching(filter.q);
  const byCourier = courier === undefined ? sql`` : courier === "none" ? sql`and courier_code is null` : sql`and courier_code = ${courier}`;
  const base = matching ? sql`${byCourier} and order_id in (select ${order.id} from ${order} where ${order.storeId} = ${storeId} and ${matching})` : byCourier;
  return {
    state, method, stage,
    cte: incomeCte(storeId, { ...range, at: paid ? "paid_at" : "created_at", ...(paid && { mode: await storeMoneyMode(exec, storeId) }) }),
    /** Everything but the method, the state and the COD stage, which the totals keep apart. */
    base,
    rows: sql`${base} ${method ? sql`and method = ${method}` : sql``} ${state === "open" ? sql`and money_state in ('cod_outstanding', 'prepaid_unpaid')` : state ? sql`and money_state = ${state}` : sql``} ${stage ? sql`and cod_stage = ${stage}` : sql``}`,
  };
}

export async function sellerIncome(
  scope: SellerScope,
  opts: SellerIncomeQuery,
  now: Date = new Date(),
): Promise<SellerIncomeResult> {
  requireCap(scope, "finance.read");
  const { period, range } = resolveRange(opts.range, now);
  if (opts.cursor !== undefined && (!Number.isSafeInteger(opts.cursor) || opts.cursor <= 0)) {
    throw new DomainError("invalid_cursor", "Halaman daftar tidak valid. Muat ulang halaman.");
  }
  const oldest = opts.sort === "oldest";

  return inStore(scope, async ({ exec, storeId }) => {
    const { cte, base, rows, state, method, stage } = await narrowed(exec, storeId, range, opts);
    const [pageRows, totalsRows] = await Promise.all([
      exec.execute(sql`
        ${cte}
        select * from computed
        where true ${rows}
          ${opts.cursor !== undefined ? sql`and order_id ${oldest ? sql`>` : sql`<`} ${opts.cursor}` : sql``}
        order by order_id ${oldest ? sql`asc` : sql`desc`}
        limit ${INCOME_PAGE_SIZE + 1}
      `) as unknown as Promise<RawIncomeRow[]>,
      exec.execute(sql`
        ${cte}
        select
          method,
          money_state,
          cod_stage,
          count(*)::int as orders,
          count(*) filter (where paid_at is not null)::int as collected_orders,
          coalesce(sum(buyer_pays_idr), 0)::bigint as buyer_pays_idr,
          coalesce(sum(buyer_pays_idr) filter (where paid_at is not null), 0)::bigint as collected_idr,
          count(*) filter (where money_state = 'cod_collected')::int as with_courier_orders,
          coalesce(sum(buyer_pays_idr) filter (where money_state = 'cod_collected'), 0)::bigint as with_courier_idr,
          coalesce(sum(goods_idr), 0)::bigint as goods_idr,
          coalesce(sum(goods_discount_idr), 0)::bigint as goods_discount_idr,
          coalesce(sum(shipping_discount_idr), 0)::bigint as shipping_discount_idr,
          coalesce(sum(discount_idr), 0)::bigint as discount_idr,
          coalesce(sum(shipping_idr), 0)::bigint as shipping_idr,
          coalesce(sum(cod_fee_idr), 0)::bigint as cod_fee_idr,
          coalesce(sum(store_fee_idr), 0)::bigint as store_fee_idr,
          coalesce(sum(refunded_idr), 0)::bigint as refunded_idr,
          coalesce(sum(net_idr), 0)::bigint as net_idr,
          coalesce(sum(expected_net_idr), 0)::bigint as expected_net_idr,
          coalesce(sum(courier_shipping_idr), 0)::bigint as courier_shipping_idr,
          coalesce(sum(lost_idr), 0)::bigint as lost_idr,
          coalesce(sum(other_idr), 0)::bigint as other_idr,
          coalesce(sum(unique_code_idr) filter (where paid_at is not null), 0)::bigint as unique_code_idr,
          count(margin_idr)::int as costed_orders,
          coalesce(sum(cost_idr), 0)::bigint as cost_idr,
          coalesce(sum(margin_idr), 0)::bigint as margin_idr
        from computed
        where true ${base}
        group by method, money_state, cod_stage
      `) as unknown as Promise<RawIncomeTotals[]>,
    ]);

    const slice = pageRows.slice(0, INCOME_PAGE_SIZE).map(mapIncomeRow);
    const nextCursor = pageRows.length > INCOME_PAGE_SIZE ? slice[slice.length - 1]!.orderId : null;
    const parts = totalsRows.filter((t) => inStates(state, t.money_state) && (!stage || t.cod_stage === stage));
    const byMethod = INCOME_METHODS.filter((m) => parts.some((t) => t.method === m)).map((m) => ({ method: m, ...parts.filter((t) => t.method === m).map(mapTotals).reduce(addTotals, NO_TOTALS) }));
    const counts = totalsRows.filter((t) => !method || t.method === method);
    return {
      period,
      range,
      rows: slice,
      nextCursor,
      totals: byMethod.filter((m) => !method || m.method === method).reduce(addTotals, NO_TOTALS),
      byMethod,
      states: Object.fromEntries(MONEY_STATES.map((s) => [s, counts.filter((t) => t.money_state === s).reduce((n, t) => n + Number(t.orders), 0)])) as Record<MoneyState, number>,
      codStages: Object.fromEntries(COD_STAGES.map((s) => {
        const list = counts.filter((t) => t.cod_stage === s);
        return [s, { orders: list.reduce((n, t) => n + Number(t.orders), 0), amountIdr: list.reduce((n, t) => n + Number(t.buyer_pays_idr), 0) }];
      })) as Record<CodStage, MoneyPart>,
    };
  });
}

type MoneyPart = { orders: number; amountIdr: number };
/** What buyers paid a store on its own accounts (M-01), and in `withCourier` the COD part of it that the courier still holds (T-204 S-01). `total` = `days` = `methods` = `couriers`: the same payments cut three ways, each the list of `sellerIncome` with basis "paid". */
export type SellerMoneyIn = {
  total: MoneyPart;
  previous: MoneyPart;
  withCourier: MoneyPart;
  previousWithCourier: MoneyPart;
  /** Every WIB day of the range; the same place of the period before in `previousAmountIdr`. */
  days: (MoneyPart & { day: string; previousAmountIdr: number; previousOrders: number; withCourierIdr: number; previousWithCourierIdr: number })[];
  methods: (MoneyPart & { method: CollectedMethod })[];
  /** Null = without a courier. */
  couriers: (MoneyPart & { code: string | null; courier: string | null })[];
};

export async function sellerMoneyIn(scope: SellerScope, rangeInput: IncomeRange, now: Date = new Date()): Promise<SellerMoneyIn> {
  requireCap(scope, "finance.read");
  const { range } = resolveRange(rangeInput, now);
  const span = range.to.getTime() - range.from.getTime();
  const start = new Date(range.from.getTime() - span);
  return inStore(scope, async ({ exec, storeId }) => {
    const { cte } = await narrowed(exec, storeId, { from: start, to: range.to }, { basis: "paid" });
    const found = (await exec.execute(sql`
      ${cte}
      select (paid_at at time zone 'Asia/Jakarta')::date::text as day, method, courier_code, money_state = 'cod_collected' as with_courier, max(courier) as courier, count(*)::int as orders, sum(buyer_pays_idr)::bigint as amount
        from computed group by 1, 2, 3, 4`)) as unknown as { day: string; method: CollectedMethod; with_courier: boolean; courier_code: string | null; courier: string | null; orders: number; amount: string | number }[];
    const sum = (list: typeof found): MoneyPart => ({ orders: list.reduce((n, r) => n + r.orders, 0), amountIdr: list.reduce((n, r) => n + Number(r.amount), 0) });
    const held = (list: typeof found) => sum(list.filter((r) => r.with_courier));
    const first = jakartaDate(range.from);
    const [current, past] = [found.filter((r) => r.day >= first), found.filter((r) => r.day < first)];
    const dayAt = (from: Date, i: number) => jakartaDate(new Date(from.getTime() + i * DAY_MS));
    const most = (a: MoneyPart, b: MoneyPart) => b.amountIdr - a.amountIdr || b.orders - a.orders;
    return {
      total: sum(current),
      previous: sum(past),
      withCourier: held(current),
      previousWithCourier: held(past),
      days: Array.from({ length: Math.round(span / DAY_MS) }, (_, i) => {
        const day = dayAt(range.from, i), here = current.filter((r) => r.day === day), then = past.filter((r) => r.day === dayAt(start, i)), before = sum(then);
        return { day, ...sum(here), previousAmountIdr: before.amountIdr, previousOrders: before.orders, withCourierIdr: held(here).amountIdr, previousWithCourierIdr: held(then).amountIdr };
      }),
      methods: INCOME_METHODS.map((method) => ({ method, ...sum(current.filter((r) => r.method === method)) })).filter((m) => m.orders > 0).sort(most),
      couriers: [...new Set(current.map((r) => r.courier_code))].map((code) => {
        const list = current.filter((r) => r.courier_code === code);
        return { code, courier: code && (COURIER_LABELS[code] ?? list.find((r) => r.courier)?.courier ?? code), ...sum(list) };
      }).sort(most),
    };
  });
}

/** The income row of one order, the same rule as the report. Null for a test order and for an order of another store. */
export async function orderIncome(scope: SellerScope, orderId: number): Promise<SellerIncomeRow | null> {
  requireCap(scope, "finance.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const [row] = (await exec.execute(sql`${incomeCte(storeId, { orderId })} select * from computed`)) as unknown as RawIncomeRow[];
    return row ? mapIncomeRow(row) : null;
  });
}

/** A moment as WIB text for a CSV cell. */
export const wibTimestamp = (at: Date | null) =>
  at ? `${new Date(at.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 19)}+07:00` : "";

export async function sellerIncomeCsv(
  scope: SellerScope,
  rangeInput: IncomeRange,
  now: Date = new Date(),
  filter: IncomeFilter = {},
): Promise<SellerIncomeCsv> {
  requireCap(scope, "finance.read");
  const { range } = resolveRange(rangeInput, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const { cte, rows: only } = await narrowed(exec, storeId, range, filter);
    const raw = (await exec.execute(sql`
      ${cte}
      select * from computed
      where true ${only}
      order by order_id desc
      limit ${INCOME_CSV_MAX_ROWS + 1}
    `)) as unknown as RawIncomeRow[];
    const truncated = raw.length > INCOME_CSV_MAX_ROWS;
    const rows = raw.slice(0, INCOME_CSV_MAX_ROWS).map(mapIncomeRow);
    const lines = rows.map((r) =>
      [
        r.orderId,
        wibTimestamp(r.createdAt),
        wibTimestamp(r.paidAt),
        r.orderStatus,
        r.moneyState,
        r.method,
        r.moneyMode,
        r.buyerName,
        r.buyerPaysIdr,
        r.goodsIdr,
        r.goodsDiscountIdr,
        r.shippingDiscountIdr,
        r.discountIdr,
        r.shippingIdr,
        r.codFeeIdr,
        r.storeFeeIdr,
        r.refundedIdr,
        r.netIdr,
        r.expectedNetIdr,
        r.costIdr,
        r.marginIdr,
        r.moneyState === "cod_collected" ? r.buyerPaysIdr : 0,
        r.uniqueCodeIdr,
      ]
        .map(csvCell)
        .join(","),
    );
    // The rows carry buyers' names, so the download is logged like the order export; typed search text may be a name and is kept as a digest only.
    const q = searchText(filter.q);
    const used = { from: range.from.toISOString(), to: range.to.toISOString(), state: filter.state, method: filter.method, courier: filter.courier, basis: filter.basis, stage: filter.stage, q: q && `sha256-${createHash("sha256").update(q).digest("hex").slice(0, 16)}` };
    const said = Object.entries(used).flatMap(([k, v]) => (v ? [`${k}:${v}`] : [])).join(" ");
    await exec.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "finance.read", action: "income.export", subjectKind: "order", accessLevel: "export", outcome: "allowed", reason: `rows:${rows.length} ${said}`.slice(0, 400) });
    return {
      // UTF-8 BOM makes Excel read Indonesian characters and em-dashes as UTF-8, matching billing/export.ts.
      csv: "\uFEFF" + [INCOME_CSV_COLUMNS.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n",
      rows: rows.length,
      truncated,
      maxRows: INCOME_CSV_MAX_ROWS,
      range,
    };
  });
}
