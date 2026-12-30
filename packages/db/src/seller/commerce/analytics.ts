import { and, eq, gte, lt, sql } from "drizzle-orm";
import { DAY_MS, jakartaDate, jakartaMidnight } from "../../billing/period.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, orderFinancials, orderLine, product, signalDestination, signalEvent, variant } from "../../schema.ts";
import { COURIER_LABELS } from "../../shipping/mengantar/adapter.ts";
import { coverImages, type Cover } from "../../storefront/content.ts";
import { SIGNAL_EVENTS } from "../../storefront/signals.ts";
import { CUSTOM_RANGE_MAX_DAYS, periodRange, type FunnelStep, type Period } from "./dashboard.ts";
import { isReplaced } from "./order-replace.ts";

// Seller analytics read service (T-167).
//
// Definitions (single source of truth for the page and tests; reuses dashboard.ts definitions):
//   real orders   = `not order.test_order` (sandbox orders never enter any analytics figure) and not replaced by another order (T-222).
//   range         = preset `Period` (`today` | `7d` | `30d`) resolved in Asia/Jakarta (WIB) via
//                   `periodRange`, or an explicit `[from, to)` instant range validated like `customRange`.
//   previous      = the equally long `[from - span, from)` window immediately preceding `range`.
//   daily         = one entry per Asia/Jakarta calendar day covered by `range`, including empty days:
//                     - orders:          non-cancelled real orders created that WIB day (matches dashboard `kpi.orders`).
//                     - cancelled:       cancelled real orders created that WIB day (matches dashboard `kpi.cancelled`).
//                     - orderValueIdr:   buyer's bill (`payable_idr + buyer_fee_idr`) of ALL real orders created
//                                        that WIB day (matches dashboard `money.orderValue.amountIdr`).
//                     - goodsRevenueIdr: sum(subtotal) of non-cancelled real orders created that WIB day
//                                        (matches dashboard `kpi.goodsRevenue`).
//   totals        = exact aggregates over `range` (and `previous` over `previousRange`); `averageOrderValueIdr`
//                   is `Math.round(goodsRevenueIdr / orders)` or `null` when `orders === 0`.
//   funnel        = identical to dashboard.ts: `enabled` = any enabled `signal_destination`; steps = distinct
//                   `signal_event.event_id` per `SIGNAL_EVENTS` in `range`.
//   products      = top 20 by `valueIdr` (ties by `units DESC, productId ASC`) across non-cancelled real orders:
//                   `units` = sum(quantity), `valueIdr` = sum(line_total), `returnedUnits` = units on `returned`
//                   orders. `views` / `addToCart` count distinct `ViewContent` / `AddToCart` signal events carrying
//                   the product (`groupIds`, falling back to `contentIds` via variant), or `null` when signal tracking
//                   is not enabled and no product signal events exist in the range.
//   couriers      = real physical orders created in `range` that were shipped (`status in ('shipped','completed','returned')`),
//                   grouped by `courier_code`: `shipped = delivered + returned + inTransit`; the most returned parcels first, then the most sent.
//                   `returnRate` = `returned / (delivered + returned)`; `bps` is null below `RETURN_RATE_MIN_PARCELS` finished parcels.
//   areas         = top 15 by `(city, province)` extracted from `destination_area_label` (same comma-segment convention
//                   as `provinceOfLabel`, postal code stripped) across non-cancelled real physical orders in `range`,
//                   ordered by `returned DESC, valueIdr DESC, orders DESC, province ASC, city ASC`, so a small city with many returns is in it.
//                   `returnRate` as for couriers.
//   cod           = real COD orders created in `range`:
//                     - awaiting:         `status in ('awaiting_confirmation', 'on_hold')`
//                     - confirmed:        `confirmed_at is not null` (matches dashboard)
//                     - rejected:         `status = 'cancelled'` (matches dashboard)
//                     - delivered:        `status = 'completed'`
//                     - returned:         `status = 'returned'`
//                     - confirmationRate: `confirmed / total` (`bps: null` when `total === 0`)
//                     - rejectionRate:    `rejected / total` (`bps: null` when `total === 0`)
//                     - returnRate:       `returned / (delivered + returned)` (`bps: null` when denominator === 0)

export const ANALYTICS_TOP_PRODUCTS = 20;
export const ANALYTICS_TOP_AREAS = 15;
/** Finished parcels (delivered plus returned) from which a courier or a city has a return rate; below it one parcel moves the rate too much. */
export const RETURN_RATE_MIN_PARCELS = 10;

export type AnalyticsRange = Period | { from: Date; to: Date };

export type AnalyticsRate = {
  numerator: number;
  denominator: number;
  /** Basis points (10000 = 100.00%), or `null` when `denominator` is 0 or too small for a rate. */
  bps: number | null;
};

export type AnalyticsDay = {
  /** Asia/Jakarta calendar day (`YYYY-MM-DD`). */
  day: string;
  orders: number;
  cancelled: number;
  /** Gross order value (`payable_idr + buyer_fee_idr`) of all real orders created on this WIB day. */
  orderValueIdr: number;
  /** Goods subtotal of non-cancelled real orders created on this WIB day. */
  goodsRevenueIdr: number;
};

export type AnalyticsTotals = {
  /** All real orders created in the period, cancelled included. */
  total: number;
  /** Non-cancelled real orders created in the period. */
  orders: number;
  cancelled: number;
  returned: number;
  /** Gross order value (`payable_idr + buyer_fee_idr`) of all real orders in the period. */
  orderValueIdr: number;
  /** Goods subtotal of non-cancelled real orders. */
  goodsRevenueIdr: number;
  /** Shipping charged on non-cancelled real orders. */
  shippingCollectedIdr: number;
  /** Rounded integer IDR (`goodsRevenueIdr / orders`), or `null` when `orders === 0`. */
  averageOrderValueIdr: number | null;
};

export type AnalyticsProduct = {
  productId: number;
  title: string;
  cover: Cover | null;
  units: number;
  valueIdr: number;
  returnedUnits: number;
  /** Distinct `ViewContent` signal events carrying this product, or `null` when untracked. */
  views: number | null;
  /** Distinct `AddToCart` signal events carrying this product, or `null` when untracked. */
  addToCart: number | null;
};

export type AnalyticsCourier = {
  courierCode: string;
  courier: string;
  shipped: number;
  delivered: number;
  returned: number;
  inTransit: number;
  /** `returned / (delivered + returned)`; `bps` is `null` below `RETURN_RATE_MIN_PARCELS`. */
  returnRate: AnalyticsRate;
};

export type AnalyticsArea = {
  city: string;
  province: string;
  orders: number;
  valueIdr: number;
  delivered: number;
  returned: number;
  /** As for a courier. */
  returnRate: AnalyticsRate;
};

export type AnalyticsCod = {
  total: number;
  awaiting: number;
  confirmed: number;
  rejected: number;
  delivered: number;
  returned: number;
  /** `confirmed / total` (matches dashboard COD confirmation rate). */
  confirmationRate: AnalyticsRate;
  /** `rejected / total` (matches dashboard COD rejected/cancelled rate). */
  rejectionRate: AnalyticsRate;
  /** `returned / (delivered + returned)` (finalized COD delivery return rate). */
  returnRate: AnalyticsRate;
};

export type SellerAnalytics = {
  period: Period | "custom";
  range: { from: Date; to: Date };
  previousRange: { from: Date; to: Date };
  daily: AnalyticsDay[];
  totals: AnalyticsTotals;
  previous: AnalyticsTotals;
  funnel: { enabled: boolean; steps: FunnelStep[] };
  products: AnalyticsProduct[];
  couriers: AnalyticsCourier[];
  areas: AnalyticsArea[];
  cod: AnalyticsCod;
};

const n = (expr: ReturnType<typeof sql>) => sql<number>`coalesce(${expr}, 0)`.mapWith(Number);

const makeRate = (numerator: number, denominator: number, min = 1): AnalyticsRate => ({
  numerator,
  denominator,
  bps: denominator < min ? null : Math.round((numerator * 10_000) / denominator),
});

/** Shared with insights.ts (T-180). */
export function resolveRange(input: AnalyticsRange, now: Date): { period: Period | "custom"; range: { from: Date; to: Date }; previousRange: { from: Date; to: Date } } {
  if (typeof input === "string") {
    const range = periodRange(input, now);
    const span = range.to.getTime() - range.from.getTime();
    return { period: input, range, previousRange: { from: new Date(range.from.getTime() - span), to: range.from } };
  }
  const fromMs = input.from instanceof Date ? input.from.getTime() : NaN;
  const toMs = input.to instanceof Date ? input.to.getTime() : NaN;
  const span = toMs - fromMs;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || span <= 0 || span > CUSTOM_RANGE_MAX_DAYS * DAY_MS) {
    throw new DomainError("range_invalid", "Rentang tanggal tidak valid.");
  }
  const range = { from: new Date(fromMs), to: new Date(toMs) };
  return { period: "custom", range, previousRange: { from: new Date(fromMs - span), to: range.from } };
}

/** Every Asia/Jakarta calendar day covered by `[from, to)`, inclusive of empty days. */
function wibDaysInRange(from: Date, to: Date): string[] {
  const days: string[] = [];
  let cur = jakartaDate(from);
  const last = jakartaDate(new Date(to.getTime() - 1));
  while (cur <= last) {
    days.push(cur);
    cur = jakartaDate(new Date(jakartaMidnight(cur).getTime() + DAY_MS));
  }
  return days;
}

type RawTotalsRow = {
  total: number;
  orders: number;
  cancelled: number;
  returned: number;
  order_value_idr: string | number;
  goods_revenue_idr: string | number;
  shipping_collected_idr: string | number;
  cod_total: number;
  cod_awaiting: number;
  cod_confirmed: number;
  cod_rejected: number;
  cod_delivered: number;
  cod_returned: number;
  prev_total: number;
  prev_orders: number;
  prev_cancelled: number;
  prev_returned: number;
  prev_order_value_idr: string | number;
  prev_goods_revenue_idr: string | number;
  prev_shipping_collected_idr: string | number;
};

function toTotals(t: {
  total: number;
  orders: number;
  cancelled: number;
  returned: number;
  orderValueIdr: number;
  goodsRevenueIdr: number;
  shippingCollectedIdr: number;
}): AnalyticsTotals {
  return {
    ...t,
    averageOrderValueIdr: t.orders > 0 ? Math.round(t.goodsRevenueIdr / t.orders) : null,
  };
}

export async function sellerAnalytics(
  scope: SellerScope,
  rangeInput: AnalyticsRange,
  now: Date = new Date(),
): Promise<SellerAnalytics> {
  requireCap(scope, "orders.read");
  const { period, range, previousRange } = resolveRange(rangeInput, now);
  const fromIso = range.from.toISOString();
  const toIso = range.to.toISOString();
  const prevFromIso = previousRange.from.toISOString();

  return inStore(scope, async (scoped) => {
    const { exec, storeId } = scoped;
    const [dailyRows, totalsRows, funnelRows, dests, productRows, courierRows, areaRows] = await Promise.all([
      exec.execute(sql`
        select
          to_char(o.created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day,
          count(*) filter (where o.status <> 'cancelled')::int as orders,
          count(*) filter (where o.status = 'cancelled')::int as cancelled,
          coalesce(sum(coalesce(f.payable_idr + f.buyer_fee_idr, o.total)), 0)::bigint as order_value_idr,
          coalesce(sum(o.subtotal) filter (where o.status <> 'cancelled'), 0)::bigint as goods_revenue_idr
        from ${order} o
        left join ${orderFinancials} f
          on f.store_id = o.store_id and f.order_id = o.id
        where o.store_id = ${storeId}
          and not o.test_order
          and not ${isReplaced()}
          and o.created_at >= ${fromIso}::timestamptz
          and o.created_at < ${toIso}::timestamptz
        group by 1
        order by 1 asc
      `) as unknown as Promise<{
        day: string;
        orders: number;
        cancelled: number;
        order_value_idr: string | number;
        goods_revenue_idr: string | number;
      }[]>,
      exec.execute(sql`
        select
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz)::int as total,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.status <> 'cancelled')::int as orders,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.status = 'cancelled')::int as cancelled,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.status = 'returned')::int as returned,
          coalesce(sum(coalesce(f.payable_idr + f.buyer_fee_idr, o.total)) filter (where o.created_at >= ${fromIso}::timestamptz), 0)::bigint as order_value_idr,
          coalesce(sum(o.subtotal) filter (where o.created_at >= ${fromIso}::timestamptz and o.status <> 'cancelled'), 0)::bigint as goods_revenue_idr,
          coalesce(sum(o.shipping_fee) filter (where o.created_at >= ${fromIso}::timestamptz and o.status <> 'cancelled'), 0)::bigint as shipping_collected_idr,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod')::int as cod_total,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod' and o.status in ('awaiting_confirmation', 'on_hold'))::int as cod_awaiting,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod' and o.confirmed_at is not null)::int as cod_confirmed,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod' and o.status = 'cancelled')::int as cod_rejected,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod' and o.status = 'completed')::int as cod_delivered,
          count(*) filter (where o.created_at >= ${fromIso}::timestamptz and o.payment_method = 'cod' and o.status = 'returned')::int as cod_returned,
          count(*) filter (where o.created_at < ${fromIso}::timestamptz)::int as prev_total,
          count(*) filter (where o.created_at < ${fromIso}::timestamptz and o.status <> 'cancelled')::int as prev_orders,
          count(*) filter (where o.created_at < ${fromIso}::timestamptz and o.status = 'cancelled')::int as prev_cancelled,
          count(*) filter (where o.created_at < ${fromIso}::timestamptz and o.status = 'returned')::int as prev_returned,
          coalesce(sum(coalesce(f.payable_idr + f.buyer_fee_idr, o.total)) filter (where o.created_at < ${fromIso}::timestamptz), 0)::bigint as prev_order_value_idr,
          coalesce(sum(o.subtotal) filter (where o.created_at < ${fromIso}::timestamptz and o.status <> 'cancelled'), 0)::bigint as prev_goods_revenue_idr,
          coalesce(sum(o.shipping_fee) filter (where o.created_at < ${fromIso}::timestamptz and o.status <> 'cancelled'), 0)::bigint as prev_shipping_collected_idr
        from ${order} o
        left join ${orderFinancials} f
          on f.store_id = o.store_id and f.order_id = o.id
        where o.store_id = ${storeId}
          and not o.test_order
          and not ${isReplaced()}
          and o.created_at >= ${prevFromIso}::timestamptz
          and o.created_at < ${toIso}::timestamptz
      `) as unknown as Promise<RawTotalsRow[]>,
      exec
        .select({ event: signalEvent.eventName, count: n(sql`count(distinct ${signalEvent.eventId})`) })
        .from(signalEvent)
        .where(and(eq(signalEvent.storeId, storeId), gte(signalEvent.createdAt, range.from), lt(signalEvent.createdAt, range.to)))
        .groupBy(signalEvent.eventName),
      exec
        .select({ id: signalDestination.id })
        .from(signalDestination)
        .where(and(eq(signalDestination.storeId, storeId), eq(signalDestination.enabled, true)))
        .limit(1),
      exec.execute(sql`
        select
          v.product_id,
          max(l.product_title) as title,
          coalesce(sum(l.quantity), 0)::int as units,
          coalesce(sum(l.line_total), 0)::bigint as value_idr,
          coalesce(sum(l.quantity) filter (where o.status = 'returned'), 0)::int as returned_units
        from ${orderLine} l
        join ${order} o
          on o.store_id = l.store_id and o.id = l.order_id
        join ${variant} v
          on v.store_id = l.store_id and v.id = l.variant_id
        where l.store_id = ${storeId}
          and o.store_id = ${storeId}
          and not o.test_order
          and o.status <> 'cancelled'
          and o.created_at >= ${fromIso}::timestamptz
          and o.created_at < ${toIso}::timestamptz
        group by v.product_id
        order by sum(l.line_total) desc, sum(l.quantity) desc, v.product_id asc
        limit ${ANALYTICS_TOP_PRODUCTS}
      `) as unknown as Promise<{
        product_id: string | number;
        title: string;
        units: number;
        value_idr: string | number;
        returned_units: number;
      }[]>,
      exec.execute(sql`
        select
          o.courier_code,
          max(o.courier) as courier,
          count(*)::int as shipped,
          count(*) filter (where o.status = 'completed')::int as delivered,
          count(*) filter (where o.status = 'returned')::int as returned,
          count(*) filter (where o.status = 'shipped')::int as in_transit
        from ${order} o
        where o.store_id = ${storeId}
          and not o.test_order
          and o.has_physical
          and o.courier_code is not null
          and o.status in ('shipped', 'completed', 'returned')
          and o.created_at >= ${fromIso}::timestamptz
          and o.created_at < ${toIso}::timestamptz
        group by o.courier_code
        order by count(*) desc, o.courier_code asc
      `) as unknown as Promise<{
        courier_code: string;
        courier: string | null;
        shipped: number;
        delivered: number;
        returned: number;
        in_transit: number;
      }[]>,
      exec.execute(sql`
        with parsed as (
          select
            o.status,
            coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as bill_idr,
            string_to_array(o.destination_area_label, ',') as parts,
            o.destination_area_label as raw_label
          from ${order} o
          left join ${orderFinancials} f
            on f.store_id = o.store_id and f.order_id = o.id
          where o.store_id = ${storeId}
            and not o.test_order
            and o.has_physical
            and o.status <> 'cancelled'
            and o.destination_area_label is not null
            and o.created_at >= ${fromIso}::timestamptz
            and o.created_at < ${toIso}::timestamptz
        ),
        normalized as (
          select
            status,
            bill_idr,
            case
              when array_length(parts, 1) >= 2 then btrim(parts[array_length(parts, 1) - 1])
              else btrim(regexp_replace(raw_label, '\\s*[0-9]{5}$', ''))
            end as city,
            case
              when array_length(parts, 1) >= 2 then btrim(regexp_replace(parts[array_length(parts, 1)], '\\s*[0-9]{5}$', ''))
              else ''
            end as province
          from parsed
        )
        select
          city,
          province,
          count(*)::int as orders,
          coalesce(sum(bill_idr), 0)::bigint as value_idr,
          count(*) filter (where status = 'completed')::int as delivered,
          count(*) filter (where status = 'returned')::int as returned
        from normalized
        group by city, province
        order by count(*) filter (where status = 'returned') desc, sum(bill_idr) desc, count(*) desc, province asc, city asc
        limit ${ANALYTICS_TOP_AREAS}
      `) as unknown as Promise<{
        city: string;
        province: string;
        orders: number;
        value_idr: string | number;
        delivered: number;
        returned: number;
      }[]>,
    ]);

    const byEvent = new Map(funnelRows.map((r) => [r.event, r.count]));
    const funnelEnabled = dests.length > 0;
    const productSignalsTracked = funnelEnabled || (byEvent.get("ViewContent") ?? 0) > 0 || (byEvent.get("AddToCart") ?? 0) > 0;

    const topIds = productRows.map((p) => Number(p.product_id));
    const [covers, signalByProduct] = topIds.length > 0
      ? await Promise.all([
          coverImages(scoped, topIds),
          productSignalsTracked
            ? (exec.execute(sql`
                with ev as (
                  select
                    e.event_name,
                    e.event_id,
                    coalesce(e.payload -> 'groupIds', '[]'::jsonb) as gids,
                    coalesce(e.payload -> 'contentIds', '[]'::jsonb) as cids
                  from ${signalEvent} e
                  where e.store_id = ${storeId}
                    and e.event_name in ('ViewContent', 'AddToCart')
                    and e.created_at >= ${fromIso}::timestamptz
                    and e.created_at < ${toIso}::timestamptz
                ),
                matched as (
                  select ev.event_name, ev.event_id, p.id as product_id
                  from ev
                  join ${product} p
                    on p.store_id = ${storeId}
                   and p.id in (${sql.join(topIds.map((id) => sql`${id}`), sql`, `)})
                  where (ev.gids ? p.catalog_id::text)
                     or (
                       jsonb_array_length(ev.gids) = 0
                       and exists (
                         select 1 from ${variant} v
                         where v.store_id = ${storeId}
                           and v.product_id = p.id
                           and (ev.cids ? v.catalog_id::text)
                       )
                     )
                )
                select
                  product_id,
                  count(distinct event_id) filter (where event_name = 'ViewContent')::int as views,
                  count(distinct event_id) filter (where event_name = 'AddToCart')::int as add_to_cart
                from matched
                group by product_id
              `) as unknown as Promise<{ product_id: string | number; views: number; add_to_cart: number }[]>)
            : Promise.resolve([]),
        ])
      : [new Map<number, Cover>(), []];

    const sigMap = new Map(signalByProduct.map((r) => [Number(r.product_id), { views: Number(r.views), addToCart: Number(r.add_to_cart) }]));
    const dayMap = new Map(dailyRows.map((r) => [r.day, r]));
    const daily: AnalyticsDay[] = wibDaysInRange(range.from, range.to).map((day) => {
      const r = dayMap.get(day);
      return {
        day,
        orders: Number(r?.orders ?? 0),
        cancelled: Number(r?.cancelled ?? 0),
        orderValueIdr: Number(r?.order_value_idr ?? 0),
        goodsRevenueIdr: Number(r?.goods_revenue_idr ?? 0),
      };
    });

    const t = totalsRows[0]!;
    const totals = toTotals({
      total: Number(t.total),
      orders: Number(t.orders),
      cancelled: Number(t.cancelled),
      returned: Number(t.returned),
      orderValueIdr: Number(t.order_value_idr),
      goodsRevenueIdr: Number(t.goods_revenue_idr),
      shippingCollectedIdr: Number(t.shipping_collected_idr),
    });
    const previous = toTotals({
      total: Number(t.prev_total),
      orders: Number(t.prev_orders),
      cancelled: Number(t.prev_cancelled),
      returned: Number(t.prev_returned),
      orderValueIdr: Number(t.prev_order_value_idr),
      goodsRevenueIdr: Number(t.prev_goods_revenue_idr),
      shippingCollectedIdr: Number(t.prev_shipping_collected_idr),
    });

    const codTotal = Number(t.cod_total);
    const codConfirmed = Number(t.cod_confirmed);
    const codRejected = Number(t.cod_rejected);
    const codDelivered = Number(t.cod_delivered);
    const codReturned = Number(t.cod_returned);

    return {
      period,
      range,
      previousRange,
      daily,
      totals,
      previous,
      funnel: {
        enabled: funnelEnabled,
        steps: SIGNAL_EVENTS.map((event) => ({ event, count: byEvent.get(event) ?? 0 })),
      },
      products: productRows.map((p) => {
        const productId = Number(p.product_id);
        const sig = sigMap.get(productId);
        return {
          productId,
          title: p.title,
          cover: covers.get(productId) ?? null,
          units: Number(p.units),
          valueIdr: Number(p.value_idr),
          returnedUnits: Number(p.returned_units),
          views: productSignalsTracked ? (sig?.views ?? 0) : null,
          addToCart: productSignalsTracked ? (sig?.addToCart ?? 0) : null,
        };
      }),
      couriers: courierRows.map((c) => {
        const delivered = Number(c.delivered);
        const returned = Number(c.returned);
        return {
          courierCode: c.courier_code,
          courier: COURIER_LABELS[c.courier_code] ?? c.courier ?? c.courier_code,
          shipped: Number(c.shipped),
          delivered,
          returned,
          inTransit: Number(c.in_transit),
          returnRate: makeRate(returned, delivered + returned, RETURN_RATE_MIN_PARCELS),
        };
      }).sort((a, b) => b.returned - a.returned), // equal counts keep the most parcels first
      areas: areaRows.map((a) => ({
        city: a.city,
        province: a.province,
        orders: Number(a.orders),
        valueIdr: Number(a.value_idr),
        delivered: Number(a.delivered),
        returned: Number(a.returned),
        returnRate: makeRate(Number(a.returned), Number(a.delivered) + Number(a.returned), RETURN_RATE_MIN_PARCELS),
      })),
      cod: {
        total: codTotal,
        awaiting: Number(t.cod_awaiting),
        confirmed: codConfirmed,
        rejected: codRejected,
        delivered: codDelivered,
        returned: codReturned,
        confirmationRate: makeRate(codConfirmed, codTotal),
        rejectionRate: makeRate(codRejected, codTotal),
        returnRate: makeRate(codReturned, codDelivered + codReturned),
      },
    };
  });
}
