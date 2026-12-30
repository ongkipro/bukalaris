import { and, asc, count, eq, inArray, sql, type SQL } from "drizzle-orm";
import { DAY_MS, jakartaDate, jakartaMidnight } from "../../billing/period.ts";
import type { Executor } from "../../client.ts";
import { pageAt } from "../../platform/page.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { affiliateCommission, collection, collectionProduct, discount, discountRedemption, flashSale, flashSaleItem, flashSaleRedemption, landingTrafficDaily, order, orderFinancials, orderLine, orderRedaction, orderStatusHistory, ORDER_SOURCES, ORDER_STATUSES, product, productTrafficDaily, storeTrafficDaily, TRAFFIC_DEVICES, variant, type OrderSource, type OrderStatus, type TrafficDevice, type TrafficSource } from "../../schema.ts";
import { coverImages, type Cover } from "../../storefront/content.ts";
import { listReviews } from "../../storefront/reviews.ts";
import { getAbandonedCarts } from "./abandoned.ts";
import { resolveRange, type AnalyticsRange } from "./analytics.ts";
import { customerPhoneKeySql } from "./customers.ts";
import { COLLECTED_METHOD, periodRange, type CollectedMethod } from "./dashboard.ts";
import { coverSql, runningLowSql, shelfStatus, soldSql } from "./low-stock.ts";
import { inventoryPage, listOrders, orderStatusCounts } from "./orders.ts";
import { REDACTED } from "./privacy.ts";
import { shipQueue } from "./ship-queue.ts";
import { LATE_HOURS, REFUND_OWED, RETURN_TO_CHECK, TRANSFER_TO_CHECK, TRANSFER_UNPAID } from "./waiting.ts";
import { isReplaced } from "./order-replace.ts";

// Seller home and analytics read service (T-180, D-96). Read-only, store-scoped, one bounded aggregate per figure.
//
// Definitions (single source of truth for the pages and test/t180-insights.test.ts; money follows dashboard.ts):
//   range         = `AnalyticsRange` resolved as in analytics.ts, on whole Asia/Jakarta days. previous = the equally long time just before it.
//   order counted = created in the range, real (not a test order), not cancelled. "orders" means this everywhere unless a field says otherwise.
//   value         = goods revenue: sum(subtotal) of counted orders; per product, collection or flash sale the line totals of the same orders.
//   visits        = `store_traffic_daily`, whole days only: an hourly point has no visits figure (null, never 0).
//   since         = first day with counted traffic when it falls inside the range, else null: the page can say from which day visits are known.
//   conversion    = orders made on days with counted traffic (from `since`) / visits, in basis points. Null without visits, and null when there are more orders
//                   than visits: the counter then missed visits (blocked storage) and a rate would be invented. Orders entered from a chat never count here.

/** A period of the page: a preset or whole Jakarta days (`customRange`). */
export type InsightsRange = AnalyticsRange;
/** Percent; null = nothing to compare with. */
export type Change = number | null;

export type SeriesPoint = {
  /** `YYYY-MM-DD`, or `HH` ("00".."23") when hourly. */
  key: string;
  value: number;
  orders: number;
  cancelled: number;
  /** The part of `orders` entered from a chat: sold, but not from a visit. */
  chatOrders: number;
  /** Null when the point is an hour or the store had no traffic counter yet. */
  visits: number | null;
  prevValue: number;
  prevOrders: number;
  prevChatOrders: number;
  prevVisits: number | null;
};
export type TrendTotals = { value: number; orders: number; average: number | null; cancelled: number; visits: number | null; conversionBps: number | null; units: number };
export type SellerTrend = {
  granularity: "hour" | "day";
  range: { from: Date; to: Date };
  previousRange: { from: Date; to: Date };
  points: SeriesPoint[];
  totals: TrendTotals;
  /** Visits are null unless the counter ran during the whole previous period: a partly counted one is nothing to compare with. */
  previous: TrendTotals;
  since: string | null;
};

/** Weekday 1 = Monday .. 7 = Sunday. All 168 cells, in order. */
export type HeatCell = { weekday: number; hour: number; orders: number; value: number };
export type SellerHeatmap = { cells: HeatCell[]; busiest: { weekday: number; hour: number } | null };

export type FunnelStepName = "visit" | "product" | "cart" | "checkout" | "order";
export type SellerTraffic = {
  /** Null when the store has no traffic row in or before the range. "order" counts orders from `since` on. */
  funnel: { step: FunnelStepName; count: number }[] | null;
  /** Orders by `order.source`; "unknown" = no source stored and "chat" = entered by the seller, so their visits are null. Visits are null for all when nothing was counted. */
  sources: { source: OrderSource | "unknown"; visits: number | null; orders: number; valueIdr: number; conversionBps: number | null }[];
  devices: { device: TrafficDevice; visits: number }[];
  since: string | null;
};

export const PRODUCT_INSIGHT_SORTS = ["value", "units", "views", "conversion", "returned"] as const;
export type ProductInsightSort = (typeof PRODUCT_INSIGHT_SORTS)[number];
export type ProductInsight = {
  productId: number;
  title: string;
  cover: Cover | null;
  units: number;
  valueIdr: number;
  prevValueIdr: number;
  /** Null when the store had no product counter yet in or before the range. */
  views: number | null;
  cartAdds: number | null;
  orders: number;
  /** Orders with this product per view, same rules as `conversion` above; unknown below `VIEWED_NOT_SOLD_MIN` views, too few to say anything. */
  conversionBps: number | null;
  returnedUnits: number;
  /** Sum of the variants; null = at least one variant is unlimited. */
  stock: number | null;
  /** Whole days the stock lasts at the pace of the last 30 days; null without sales or with unlimited stock. */
  daysLeft: number | null;
};
/** `low`: a variant that is "menipis" (low-stock.ts). `unsold`: active, seen at least `VIEWED_NOT_SOLD_MIN` times in the range and sold nothing in it. */
export type ProductInsightOnly = "low" | "unsold";
/** `total` counts the rows of the filter, `counts` each filter. */
export type SellerProducts = { rows: ProductInsight[]; total: number; page: number; pages: number; counts: { all: number } & Record<ProductInsightOnly, number> };

/** One variant that runs low, as on the stock page. */
export type LowStockProduct = { productId: number; variantId: number; title: string; variantTitle: string; cover: Cover | null; stock: number; daysLeft: number | null };
export type ViewedNotSold = { productId: number; title: string; cover: Cover | null; views: number };
/**
 * Work lists over active products, at most 5 rows each; the counts cover all of them. All look at the last 30 days up to now.
 *   low stock       = "menipis" of low-stock.ts: the variants behind that tab of the stock page, the shortest cover first. Sold out has its own tile (`SellerWork.lowStock`).
 *   viewed not sold = at least `VIEWED_NOT_SOLD_MIN` views and no counted order.
 *   no sales        = no counted order, products made within the last 30 days left out.
 */
export const VIEWED_NOT_SOLD_MIN = 20;
export type ProductSignals = {
  lowStock: LowStockProduct[];
  lowStockCount: number;
  viewedNotSold: ViewedNotSold[];
  viewedNotSoldCount: number;
  noSales30d: number;
};

/** A product in several collections is counted in each of them, so these rows can add up to more than the total. Null id = products in no collection. */
export type CollectionSales = { collectionId: number | null; name: string; valueIdr: number; units: number };

export type SellerCustomersInsight = {
  /** Customers (one phone number, as on the customers page) with a counted order in the range. Redacted orders have no customer. */
  buyers: number;
  /** Their first real order in this store falls in the range. */
  newBuyers: number;
  returningBuyers: number;
  /** Buyers of the range who have ordered at least twice up to its end (cancelled orders do not count) / buyers. */
  repeatRateBps: number | null;
  ordersPerBuyer: number | null;
  /** Best 10 by value. `customerId` opens the customer's page. */
  top: { customerId: number; name: string; orders: number; valueIdr: number }[];
};

export type SellerFulfilmentInsight = {
  /** Median minutes from confirmed (COD) or paid to handed over, and from handed over to arrived, over the physical orders created in the range. */
  toShipMedianMin: number | null;
  toArriveMedianMin: number | null;
  /** Physical orders created in the range that have been handed over. */
  shipped: number;
  /** Right now, whatever the range: confirmed or paid more than 2 days ago and not handed over. */
  late: number;
  /** All real orders created in the range, cancelled included; only statuses that occur. */
  statuses: { status: OrderStatus; count: number }[];
  /** Null: the reason is stored as free text only, so there is nothing to count. */
  cancelReasons: { reason: string; count: number }[] | null;
  /** Counted orders by the method the buyer chose (same methods as `Collected`). */
  payments: { method: CollectedMethod; orders: number; valueIdr: number }[];
};

export type SellerPromotionResults = {
  vouchers: { id: number; code: string; name: string; orders: number; valueIdr: number; discountIdr: number }[];
  /** Units sold at the sale price; the value is before the discount, like every other value. */
  flashSales: { id: number; name: string; units: number; valueIdr: number; discountIdr: number }[];
  affiliates: { orders: number; valueIdr: number; commissionIdr: number };
  /** Counted orders with any discount paid by the store / all counted orders. */
  share: { withPromo: number; total: number };
};

/** Each count is the length of the list its link opens (all periods, test orders included as those lists do). */
export type SellerWork = {
  /** /seller/orders?status=awaiting_confirmation */
  confirmCod: number;
  /** /seller/orders?status=on_hold */
  onHold: number;
  /** /seller/orders?status=placed */
  toProcess: number;
  /** /seller/orders?status=processing */
  toShip: number;
  /** /seller/orders?tab=belum-bayar&bukti=1 : a proof was sent (`TRANSFER_TO_CHECK`). */
  transferToCheck: number;
  /** The other unpaid bank transfers: they wait for the buyer. */
  transferWaiting: number;
  /** /seller/orders/returns?tab=refund : ended, and the buyer's money is still with the store (`REFUND_OWED`). */
  refundsOpen: number;
  /** /seller/orders/returns?tab=dicek : the goods came back and nobody said yet whether they can be sold (`RETURN_TO_CHECK`). */
  returnsOpen: number;
  /** /seller/orders/ship?state=problem */
  shipProblems: number;
  /** /seller/orders/ship?state=returning, and minutes since the last courier update of the parcel that waits longest. */
  parcelsReturning: number;
  returningOldestMin: number | null;
  /** /seller/orders/ship?state=stuck, the same way. */
  parcelsStuck: number;
  stuckOldestMin: number | null;
  /** /seller/inventory?tab=habis&status=active : variants of active products whose stock is used up. */
  lowStock: number;
  /** /seller/customers/reviews?status=waiting */
  reviewsWaiting: number;
  /** /seller/customers/carts?tab=belum : not contacted yet. */
  abandonedCarts: number;
  /** Minutes since the oldest order in the first four queues was made. */
  oldestWaitingMin: number | null;
  /** Its status: `/seller/orders?status=<this>&sort=oldest` opens with that order. */
  oldestWaitingStatus: OrderStatus | null;
};

/** The way of an order, stage by stage: what waits for the seller (`confirm`, `process`, `ship`), then what is on its way or arrived. */
export const FLOW_STAGES = ["confirm", "process", "ship", "road", "done"] as const;
export type FlowStage = (typeof FLOW_STAGES)[number];
/** Orders shown per stage; the rest is behind the link to its list. */
export const FLOW_MAX = 4;
const FLOW_ITEMS = 3;
export type FlowOrder = {
  id: number;
  /** Null once the buyer's data is redacted. */
  buyerFirstName: string | null;
  /** The area label of the order's own snapshot; null for a digital order and once the buyer's data is redacted. */
  area: string | null;
  /** What the buyer pays in total. */
  billIdr: number;
  method: "cod" | "manual_transfer" | "bank_transfer";
  status: OrderStatus;
  hasPhysical: boolean;
  /** Minutes since it was made; on its way and arrived: since it got there. */
  minutes: number;
  /** Its first products, each once. */
  items: { productId: number; title: string; cover: Cover | null }[];
  /** Products beyond those. */
  more: number;
};

export type RecentOrder = {
  id: number;
  /** Null once the buyer's data is redacted. */
  buyerFirstName: string | null;
  totalIdr: number;
  /** What the buyer pays in total. */
  billIdr: number;
  method: "cod" | "manual_transfer" | "bank_transfer";
  status: OrderStatus;
  hasPhysical: boolean;
  /** Minutes since it was made. */
  minutes: number;
  /** First line of the order, for the thumbnail; `more` = further lines. */
  item: { productId: number; title: string; cover: Cover | null } | null;
  more: number;
};
/** `newOrders` is at most `PULSE_MAX`. Pass the `latestId` drawn on the page back as `sinceId`. */
export type SellerPulse = { newOrders: number; latestId: number };
export const PULSE_MAX = 99;

export const PRODUCT_INSIGHTS_PAGE_SIZE = 20;
/** A parcel to pack that waits longer than this is late. */
export const LATE_DAYS = LATE_HOURS / 24;
const LIST_MAX = 5;
const TOP_BUYERS = 10;

type Window = { from: Date; to: Date };
type Resolved = { range: Window; previousRange: Window; days: number };

/** The analytics resolver, held to whole Jakarta days: visits are counted per day, so a range that cuts a day has no honest visits figure. */
function resolve(input: InsightsRange, now: Date): Resolved {
  const { range, previousRange } = resolveRange(input, now);
  const whole = (d: Date) => jakartaMidnight(jakartaDate(d)).getTime() === d.getTime();
  if (!whole(range.from) || !whole(range.to)) throw new DomainError("range_invalid", "Rentang tanggal tidak valid.");
  return { range, previousRange, days: (range.to.getTime() - range.from.getTime()) / DAY_MS };
}

const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const day = (d: Date) => sql`${jakartaDate(d)}::date`;
const within = (w: Window) => sql`o.created_at >= ${ts(w.from)} and o.created_at < ${ts(w.to)}`;
const COUNTED = sql`not o.test_order and o.status <> 'cancelled'`;
/** C49: an order the seller entered from a chat had no visit, so no conversion counts it. */
const VISITED = sql`o.source is distinct from 'chat'`;
/** Rows of a raw aggregate; every number arrives as text or number and is converted by the caller. */
const rows = async <T>(exec: Executor, query: SQL) => (await exec.execute(query)) as unknown as T[];
type Num = string | number;

/** Percent against the period before, rounded. Nothing grows from zero and an unknown figure has no change. */
export const changePercent = (now: number | null, before: number | null): Change => (now === null || before === null || before <= 0 ? null : Math.round(((now - before) / before) * 100));

const conversion = (orders: number, visits: number | null) => (visits === null || visits === 0 || orders > visits ? null : Math.round((orders * 10_000) / visits));

/** First day with counted traffic of the store (`YYYY-MM-DD`), or null. */
async function firstDay(exec: Executor, storeId: number, table: typeof storeTrafficDaily | typeof productTrafficDaily): Promise<string | null> {
  const [r] = await rows<{ day: string | null }>(exec, sql`select min(t.day)::text as day from ${table} t where t.store_id = ${storeId}`);
  return r?.day ?? null;
}
/** `counted`: traffic is known for at least a part of the range; `since` names the first known day when it is not all of it. */
function coverage(first: string | null, w: Window) {
  const counted = first !== null && first < jakartaDate(w.to);
  const since = counted && first > jakartaDate(w.from) ? first : null;
  return { counted, since, start: since ? jakartaMidnight(since) : w.from };
}

export async function sellerTrend(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerTrend> {
  requireCap(scope, "orders.read");
  const { range, previousRange, days } = resolve(input, now);
  const hourly = days === 1;
  const size = hourly ? 24 : days;
  const step = hourly ? 3600 : DAY_MS / 1000;
  const both = { from: previousRange.from, to: range.to };
  return inStore(scope, async ({ exec, storeId }) => {
    const [buckets, unitRows, visitRows, first] = await Promise.all([
      // Bucket 0 starts the previous period and bucket `size` the range, so both line up by index. Jakarta has no daylight saving: every day is 24 hours.
      rows<{ i: number; orders: number; chat: number; cancelled: number; value: Num }>(exec, sql`
        select floor(extract(epoch from (o.created_at - ${ts(both.from)})) / ${step}::int)::int as i,
               count(*) filter (where o.status <> 'cancelled')::int as orders, count(*) filter (where o.status <> 'cancelled' and o.source = 'chat')::int as chat, count(*) filter (where o.status = 'cancelled')::int as cancelled,
               coalesce(sum(o.subtotal) filter (where o.status <> 'cancelled'), 0)::bigint as value
          from ${order} o where o.store_id = ${storeId} and not o.test_order and not ${isReplaced()} and ${within(both)} group by 1`),
      rows<{ units: Num; prev: Num }>(exec, sql`
        select coalesce(sum(l.quantity) filter (where o.created_at >= ${ts(range.from)}), 0) as units, coalesce(sum(l.quantity) filter (where o.created_at < ${ts(range.from)}), 0) as prev
          from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id
         where o.store_id = ${storeId} and ${COUNTED} and ${within(both)}`),
      rows<{ day: string; visits: Num }>(exec, sql`
        select t.day::text as day, sum(t.visits) as visits from ${storeTrafficDaily} t
         where t.store_id = ${storeId} and t.day >= ${day(both.from)} and t.day < ${day(both.to)} group by t.day`),
      firstDay(exec, storeId, storeTrafficDaily),
    ]);
    const at = new Map(buckets.map((b) => [b.i, { value: Number(b.value), orders: b.orders, chatOrders: b.chat, cancelled: b.cancelled }]));
    const bucket = (i: number) => at.get(i) ?? { value: 0, orders: 0, chatOrders: 0, cancelled: 0 };
    const visitsOn = new Map(visitRows.map((v) => [v.day, Number(v.visits)]));
    const dayAt = (from: Date, i: number) => jakartaDate(new Date(from.getTime() + i * DAY_MS));
    const cover = coverage(first, range);
    const comparable = first !== null && first <= jakartaDate(previousRange.from);
    const visitsAt = (d: string) => (first !== null && d >= first ? (visitsOn.get(d) ?? 0) : null);

    const totals = (w: Window, offset: number, units: Num, known: boolean, start: Date): TrendTotals => {
      const list = Array.from({ length: size }, (_, i) => bucket(offset + i));
      const sum = (key: "value" | "orders" | "chatOrders" | "cancelled", from = 0) => list.slice(from).reduce((a, b) => a + b[key], 0);
      const visits = known ? Array.from({ length: days }, (_, i) => visitsOn.get(dayAt(w.from, i)) ?? 0).reduce((a, b) => a + b, 0) : null;
      const orders = sum("orders");
      const countedFrom = (start.getTime() - w.from.getTime()) / DAY_MS;
      return {
        value: sum("value"), orders, average: orders ? Math.round(sum("value") / orders) : null, cancelled: sum("cancelled"), visits, units: Number(units),
        conversionBps: conversion(sum("orders", countedFrom) - sum("chatOrders", countedFrom), visits),
      };
    };
    return {
      granularity: hourly ? "hour" : "day",
      range,
      previousRange,
      points: Array.from({ length: size }, (_, i) => {
        const [current, before] = [bucket(size + i), bucket(i)];
        const key = hourly ? String(i).padStart(2, "0") : dayAt(range.from, i);
        return { key, ...current, visits: hourly ? null : visitsAt(key), prevValue: before.value, prevOrders: before.orders, prevChatOrders: before.chatOrders, prevVisits: hourly || !comparable ? null : visitsAt(dayAt(previousRange.from, i)) };
      }),
      totals: totals(range, size, unitRows[0]!.units, cover.counted, cover.start),
      previous: totals(previousRange, 0, unitRows[0]!.prev, comparable, previousRange.from),
      since: cover.since,
    };
  });
}

export async function sellerHeatmap(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerHeatmap> {
  requireCap(scope, "orders.read");
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const found = await rows<{ weekday: number; hour: number; orders: number; value: Num }>(exec, sql`
      select extract(isodow from o.created_at at time zone 'Asia/Jakarta')::int as weekday, extract(hour from o.created_at at time zone 'Asia/Jakarta')::int as hour,
             count(*)::int as orders, sum(o.subtotal)::bigint as value
        from ${order} o where o.store_id = ${storeId} and ${COUNTED} and ${within(range)} group by 1, 2`);
    const at = new Map(found.map((r) => [(r.weekday - 1) * 24 + r.hour, r]));
    const cells = Array.from({ length: 168 }, (_, i): HeatCell => ({ weekday: Math.floor(i / 24) + 1, hour: i % 24, orders: at.get(i)?.orders ?? 0, value: Number(at.get(i)?.value ?? 0) }));
    // Ties go to the higher value, then to the earlier hour of the week.
    const best = cells.reduce((a, b) => (b.orders > a.orders || (b.orders === a.orders && b.value > a.value) ? b : a));
    return { cells, busiest: best.orders > 0 ? { weekday: best.weekday, hour: best.hour } : null };
  });
}

export async function sellerTraffic(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerTraffic> {
  requireCap(scope, "orders.read");
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const { counted, since, start } = coverage(await firstDay(exec, storeId, storeTrafficDaily), range);
    const [visitRows, orderRows] = await Promise.all([
      rows<{ source: TrafficSource; device: TrafficDevice; visit: Num; product: Num; cart: Num; checkout: Num }>(exec, sql`
        select t.source, t.device, sum(t.visits) as visit, sum(t.product_visits) as product, sum(t.cart_visits) as cart, sum(t.checkout_visits) as checkout
          from ${storeTrafficDaily} t where t.store_id = ${storeId} and t.day >= ${day(range.from)} and t.day < ${day(range.to)} group by t.source, t.device`),
      rows<{ source: OrderSource | "unknown"; orders: number; known: number; value: Num }>(exec, sql`
        select coalesce(o.source, 'unknown') as source, count(*)::int as orders, count(*) filter (where o.created_at >= ${ts(start)})::int as known, sum(o.subtotal)::bigint as value
          from ${order} o where o.store_id = ${storeId} and ${COUNTED} and ${within(range)} group by 1`),
    ]);
    const visits = (key: "visit" | "product" | "cart" | "checkout", keep: (r: (typeof visitRows)[number]) => boolean = () => true) => visitRows.filter(keep).reduce((a, r) => a + Number(r[key]), 0);
    return {
      funnel: counted ? [
        ...(["visit", "product", "cart", "checkout"] as const).map((step) => ({ step, count: visits(step) })),
        { step: "order" as const, count: orderRows.reduce((a, r) => (r.source === "chat" ? a : a + r.known), 0) },
      ] : null,
      sources: ([...ORDER_SOURCES, "unknown"] as const)
        .map((source) => {
          const sold = orderRows.find((r) => r.source === source);
          const seen = counted && source !== "unknown" && source !== "chat" ? visits("visit", (r) => r.source === source) : null;
          return { source, visits: seen, orders: sold?.orders ?? 0, valueIdr: Number(sold?.value ?? 0), conversionBps: conversion(sold?.known ?? 0, seen) };
        })
        .filter((s) => s.orders > 0 || (s.visits ?? 0) > 0)
        .sort((a, b) => b.valueIdr - a.valueIdr || b.orders - a.orders || (b.visits ?? 0) - (a.visits ?? 0)),
      devices: counted ? TRAFFIC_DEVICES.map((device) => ({ device, visits: visits("visit", (r) => r.device === device) })) : [],
      since,
    };
  });
}

/** One landing page in the range; figures as defined above, `visits` = visits that opened the page. */
export type LandingResult = { orders: number; valueIdr: number; visits: number; conversionBps: number | null };
export type SellerLandingResults = {
  /** False: nothing was counted in or before the range, so there is no figure at all, not even 0. */
  counted: boolean;
  /** First day with figures when it falls inside the range. */
  since: string | null;
  /** By landing page id; a page that is not here had no visit and no order. */
  pages: Map<number, LandingResult>;
};
/** Results per landing page (T-204 S-09). Orders and visits began to be kept per page together, so the store's first day with either is the first known day of both. */
export async function sellerLandingResults(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerLandingResults> {
  requireCap(scope, "orders.read");
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const [[first], list] = await Promise.all([
      rows<{ day: string | null }>(exec, sql`
        select least((select min(t.day) from ${landingTrafficDaily} t where t.store_id = ${storeId}),
                     (select min((o.created_at at time zone 'Asia/Jakarta')::date) from ${order} o where o.store_id = ${storeId} and o.landing_page_id is not null))::text as day`),
      rows<{ id: Num; orders: number; value: Num; visits: Num }>(exec, sql`
        select id, sum(orders)::int as orders, sum(value)::bigint as value, sum(visits)::bigint as visits from (
          select o.landing_page_id as id, count(*) as orders, sum(o.subtotal) as value, 0 as visits from ${order} o
           where o.store_id = ${storeId} and o.landing_page_id is not null and ${COUNTED} and ${within(range)} group by 1
          union all
          select t.landing_page_id, 0, 0, sum(t.visits) from ${landingTrafficDaily} t
           where t.store_id = ${storeId} and t.day >= ${day(range.from)} and t.day < ${day(range.to)} group by 1) x group by id`),
    ]);
    const { counted, since } = coverage(first?.day ?? null, range);
    return { counted, since, pages: new Map(list.map((r) => [Number(r.id), { orders: r.orders, valueIdr: Number(r.value), visits: Number(r.visits), conversionBps: conversion(r.orders, Number(r.visits)) }])) };
  });
}

/** Stock per product (null = a variant is unlimited) and units of counted orders in the last 30 days; `only` narrows both to some products. */
const stockSql = (storeId: number, only: SQL = sql``) => sql`select v.product_id, case when bool_or(not v.track_stock) then null else sum(v.stock)::int end as stock from ${variant} v where v.store_id = ${storeId} ${only} group by v.product_id`;
const paceSql = (storeId: number, last30: Window, only: SQL = sql``) => sql`
  select v.product_id, sum(l.quantity)::int as units from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id join ${variant} v on v.store_id = l.store_id and v.id = l.variant_id
   where o.store_id = ${storeId} and ${COUNTED} and ${within(last30)} ${only} group by v.product_id`;
const DAYS_LEFT = sql`floor(s.stock * 30.0 / nullif(p30.units, 0))::int`;
const idList = (ids: number[]) => sql.join(ids.map((id) => sql`${id}`), sql`, `);

type RawProduct = { product_id: Num; title: string; units: Num; value: Num; prev_value: Num; orders: number; known_orders: number; returned: Num; views: Num; cart_adds: Num; n_all: number; n_low: number; n_unsold: number };

export async function sellerProducts(scope: SellerScope, input: InsightsRange, now: Date = new Date(), opts: { sort?: ProductInsightSort | undefined; only?: ProductInsightOnly | undefined; page?: number | undefined; size?: number } = {}): Promise<SellerProducts> {
  requireCap(scope, "orders.read");
  const { range, previousRange } = resolve(input, now);
  const sort = opts.sort !== undefined && PRODUCT_INSIGHT_SORTS.includes(opts.sort) ? opts.sort : "value";
  const wanted = Number.isSafeInteger(opts.page) && opts.page! >= 1 ? opts.page! : 1;
  const size = opts.size ?? PRODUCT_INSIGHTS_PAGE_SIZE;
  const SORT: Record<ProductInsightSort, SQL> = {
    value: sql`value desc`,
    units: sql`units desc`,
    views: sql`views desc`,
    conversion: sql`case when views >= ${VIEWED_NOT_SOLD_MIN} and known_orders <= views then known_orders::numeric / views end desc nulls last`,
    returned: sql`returned desc`,
  };
  const shelf = { tracked: sql`v.track_stock`, stock: sql`v.stock`, status: shelfStatus(sql`p.status`, sql`v.hidden`) };
  return inStore(scope, async (scoped) => {
    const { exec, storeId } = scoped;
    const { counted, start } = coverage(await firstDay(exec, storeId, productTrafficDaily), range);
    // Every active product, and any other that sold or was seen in the range.
    const pageOf = (page: number) => rows<RawProduct>(exec, sql`
      with sold as (
        select v.product_id, sum(l.quantity) filter (where ${within(range)}) as units, sum(l.line_total) filter (where ${within(range)}) as value,
               sum(l.line_total) filter (where ${within(previousRange)}) as prev_value,
               count(distinct o.id) filter (where ${within(range)}) as orders, count(distinct o.id) filter (where o.created_at >= ${ts(start)} and ${VISITED}) as known_orders,
               sum(l.quantity) filter (where ${within(range)} and o.status = 'returned') as returned
          from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id join ${variant} v on v.store_id = l.store_id and v.id = l.variant_id
         where o.store_id = ${storeId} and ${COUNTED} and ${within({ from: previousRange.from, to: range.to })} group by v.product_id
      ), seen as (
        select t.product_id, sum(t.views) as views, sum(t.cart_adds) as cart_adds from ${productTrafficDaily} t
         where t.store_id = ${storeId} and t.day >= ${day(range.from)} and t.day < ${day(range.to)} group by t.product_id
      ), short as (
        select distinct v.product_id from ${variant} v join ${product} p on p.store_id = v.store_id and p.id = v.product_id left join ${soldSql(storeId, now)} pace on pace.variant_id = v.id
         where v.store_id = ${storeId} and ${runningLowSql({ ...shelf, cover: coverSql(shelf, sql`coalesce(pace.units, 0)`) })}
      ), listed as materialized (
        select p.id as product_id, p.title, coalesce(sold.units, 0)::bigint as units, coalesce(sold.value, 0)::bigint as value, coalesce(sold.prev_value, 0)::bigint as prev_value,
               coalesce(sold.orders, 0)::int as orders, coalesce(sold.known_orders, 0)::int as known_orders, coalesce(sold.returned, 0)::bigint as returned,
               coalesce(seen.views, 0)::bigint as views, coalesce(seen.cart_adds, 0)::bigint as cart_adds,
               exists (select 1 from short where short.product_id = p.id) as low, p.status = 'active' and coalesce(sold.units, 0) = 0 and coalesce(seen.views, 0) >= ${VIEWED_NOT_SOLD_MIN} as unsold
          from ${product} p left join sold on sold.product_id = p.id left join seen on seen.product_id = p.id
         where p.store_id = ${storeId} and (p.status = 'active' or sold.units > 0 or seen.views > 0)
      )
      select l.*, n.* from (select count(*)::int as n_all, count(*) filter (where low)::int as n_low, count(*) filter (where unsold)::int as n_unsold from listed) n
        left join listed l on ${opts.only === "low" ? sql`l.low` : opts.only === "unsold" ? sql`l.unsold` : sql`true`} order by ${SORT[sort]}, value desc, units desc, product_id limit ${size} offset ${(page - 1) * size}`);
    let found = await pageOf(wanted);
    if (found.length === 0 && wanted > 1) found = await pageOf(1); // past the end: read the length, then the last page
    const n = found[0]!;
    const counts = { all: n.n_all, low: n.n_low, unsold: n.n_unsold };
    const total = counts[opts.only ?? "all"];
    const at = pageAt(total, wanted, size);
    if (at.page !== wanted && at.page > 1) found = await pageOf(at.page);
    if (total === 0) return { rows: [], total, page: at.page, pages: at.pages, counts };

    const ids = found.map((r) => Number(r.product_id));
    const only = sql`and v.product_id in (${idList(ids)})`;
    const [covers, stockRows] = await Promise.all([
      coverImages(scoped, ids),
      rows<{ product_id: Num; stock: number | null; days_left: number | null }>(exec, sql`
        select s.product_id, s.stock, ${DAYS_LEFT} as days_left from (${stockSql(storeId, only)}) s left join (${paceSql(storeId, periodRange("30d", now), only)}) p30 on p30.product_id = s.product_id`),
    ]);
    const stocks = new Map(stockRows.map((r) => [Number(r.product_id), r]));
    return {
      rows: found.map((r, i) => {
        const views = counted ? Number(r.views) : null;
        return {
          productId: ids[i]!, title: r.title, cover: covers.get(ids[i]!) ?? null, units: Number(r.units), valueIdr: Number(r.value), prevValueIdr: Number(r.prev_value),
          views, cartAdds: counted ? Number(r.cart_adds) : null, orders: r.orders, conversionBps: (views ?? 0) < VIEWED_NOT_SOLD_MIN ? null : conversion(r.known_orders, views), returnedUnits: Number(r.returned),
          stock: stocks.get(ids[i]!)?.stock ?? null, daysLeft: stocks.get(ids[i]!)?.days_left ?? null,
        };
      }),
      total, page: at.page, pages: at.pages, counts,
    };
  });
}

export async function sellerProductSignals(scope: SellerScope, now: Date = new Date()): Promise<ProductSignals> {
  requireCap(scope, "orders.read");
  const last30 = periodRange("30d", now);
  return inStore(scope, async (scoped) => {
    const { exec, storeId } = scoped;
    const found = await rows<{ list: "seen" | "idle"; product_id: Num | null; title: string | null; views: Num | null; n: number }>(exec, sql`
      with p as materialized (
        select p.id as product_id, p.title, p.created_at, coalesce(p30.units, 0) as units, coalesce(t.views, 0) as views
          from ${product} p left join (${paceSql(storeId, last30)}) p30 on p30.product_id = p.id
          left join (select t.product_id, sum(t.views) as views from ${productTrafficDaily} t where t.store_id = ${storeId} and t.day >= ${day(last30.from)} and t.day < ${day(last30.to)} group by t.product_id) t on t.product_id = p.id
         where p.store_id = ${storeId} and p.status = 'active'
      )
      (select 'seen' as list, product_id, title, views, count(*) over ()::int as n from p where units = 0 and views >= ${VIEWED_NOT_SOLD_MIN} order by views desc, product_id limit ${LIST_MAX})
      union all
      (select 'idle', null, null, null, count(*)::int from p where units = 0 and created_at < ${ts(last30.from)})`);
    const low = await inventoryPage(scoped, { level: "low" }, now);
    const lowStock = low.rows.slice(0, LIST_MAX);
    const of = (list: string) => found.filter((r) => r.list === list);
    const covers = await coverImages(scoped, [...new Set([...found.flatMap((r) => (r.product_id === null ? [] : [Number(r.product_id)])), ...lowStock.map((v) => v.productId)])]);
    const head = (r: (typeof found)[number]) => ({ productId: Number(r.product_id), title: r.title!, cover: covers.get(Number(r.product_id)) ?? null });
    return {
      lowStock: lowStock.map((v) => ({ productId: v.productId, variantId: v.variantId, title: v.productTitle, variantTitle: v.variantTitle, cover: covers.get(v.productId) ?? null, stock: v.stock, daysLeft: v.coverDays })),
      lowStockCount: low.total,
      viewedNotSold: of("seen").map((r) => ({ ...head(r), views: Number(r.views) })),
      viewedNotSoldCount: of("seen")[0]?.n ?? 0,
      noSales30d: of("idle")[0]?.n ?? 0,
    };
  });
}

export async function sellerCollectionsSales(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<CollectionSales[]> {
  requireCap(scope, "orders.read");
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const found = await rows<{ id: Num | null; name: string | null; value: Num; units: Num }>(exec, sql`
      with sold as (
        select v.product_id, sum(l.line_total) as value, sum(l.quantity) as units
          from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id join ${variant} v on v.store_id = l.store_id and v.id = l.variant_id
         where o.store_id = ${storeId} and ${COUNTED} and ${within(range)} group by v.product_id
      )
      select c.id, c.title as name, sum(sold.value)::bigint as value, sum(sold.units)::bigint as units
        from sold left join ${collectionProduct} cp on cp.store_id = ${storeId} and cp.product_id = sold.product_id left join ${collection} c on c.store_id = ${storeId} and c.id = cp.collection_id
       group by c.id, c.title order by value desc, units desc, c.id nulls last`);
    return found.map((r) => ({ collectionId: r.id === null ? null : Number(r.id), name: r.name ?? "Tanpa koleksi", valueIdr: Number(r.value), units: Number(r.units) }));
  });
}

/**
 * `buyer_phone_key` costs about 0.2 ms a call (a function with its own search_path is never inlined), seconds for a store with many buyers. The two spellings
 * nearly every buyer types (08…, 628…) are mapped in place with the same result; anything else goes through the function. Compared in t180-insights.test.ts.
 */
export const phoneKey = (phone: SQL) => sql`case when ${phone} ~ '^08[0-9]{8,12}$' then '62' || substr(${phone}, 2) when ${phone} ~ '^628[0-9]{7,12}$' then ${phone} else ${customerPhoneKeySql(phone)} end`;

export async function sellerCustomers(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerCustomersInsight> {
  requireCap(scope, "orders.read"); // the capability of `listCustomers`
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    // Order `o` belongs to a customer: the eligibility rule of customers.ts.
    const eligible = sql`o.store_id = ${storeId} and not o.test_order and o.buyer_phone <> ${REDACTED} and o.buyer_name <> ${REDACTED}
      and not exists (select 1 from ${orderRedaction} r where r.store_id = o.store_id and r.order_id = o.id)`;
    const found = await rows<{ id: Num; name: string; orders: number; value: Num; buyers: number; fresh: number; repeat: number; all_orders: Num }>(exec, sql`
      with spelled as materialized (
        select x.*, ${phoneKey(sql`x.buyer_phone`)} as phone_key from (
          select o.buyer_phone, min(o.created_at) filter (where o.status <> 'cancelled') as first_at,
                 count(*) filter (where o.status <> 'cancelled' and o.created_at < ${ts(range.to)}) as ever,
                 count(*) filter (where o.status <> 'cancelled' and ${within(range)}) as orders,
                 coalesce(sum(o.subtotal) filter (where o.status <> 'cancelled' and ${within(range)}), 0) as value
            from ${order} o where ${eligible} group by o.buyer_phone) x
      ), buyers as materialized (
        select phone_key, min(first_at) as first_at, sum(ever) as ever, sum(orders)::int as orders, sum(value)::bigint as value
          from spelled where phone_key is not null group by phone_key having sum(orders) > 0
      ), best as (
        select b.phone_key, b.orders, b.value, (array_agg(o.id order by o.created_at, o.id))[1] as id, (array_agg(o.buyer_name order by o.created_at desc, o.id desc))[1] as name
          from (select * from buyers order by value desc, orders desc, first_at, phone_key limit ${TOP_BUYERS}) b
          join spelled p on p.phone_key = b.phone_key join ${order} o on o.buyer_phone = p.buyer_phone and ${eligible} group by b.phone_key, b.orders, b.value, b.first_at
      )
      select b.id, b.name, b.orders, b.value, t.* from (select count(*)::int as buyers, count(*) filter (where first_at >= ${ts(range.from)})::int as fresh,
             count(*) filter (where ever >= 2)::int as repeat, coalesce(sum(orders), 0)::bigint as all_orders from buyers) t left join best b on true order by b.value desc, b.orders desc, b.id`);
    const t = found[0]!;
    return {
      buyers: t.buyers, newBuyers: t.fresh, returningBuyers: t.buyers - t.fresh,
      repeatRateBps: t.buyers ? Math.round((t.repeat * 10_000) / t.buyers) : null,
      ordersPerBuyer: t.buyers ? Math.round((Number(t.all_orders) / t.buyers) * 100) / 100 : null,
      top: t.buyers ? found.map((r) => ({ customerId: Number(r.id), name: r.name, orders: r.orders, valueIdr: Number(r.value) })) : [],
    };
  });
}

/** When an order became the seller's to pack: a COD order at its confirmation (`paid_at` is the delivery), any other at its payment. */
const READY_AT = sql`case when o.payment_method = 'cod' then o.confirmed_at else o.paid_at end`;

export async function sellerFulfilment(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerFulfilmentInsight> {
  requireCap(scope, "orders.read");
  const { range } = resolve(input, now);
  const lateBefore = new Date(now.getTime() - LATE_DAYS * DAY_MS);
  return inStore(scope, async ({ exec, storeId }) => {
    const [[time], [late], statusRows, paymentRows] = await Promise.all([
      // The last hand-over counts: a parcel cancelled before pickup goes back to `processing` and is sent again.
      rows<{ to_ship: Num | null; to_arrive: Num | null }>(exec, sql`
        select percentile_cont(0.5) within group (order by extract(epoch from (x.shipped_at - x.ready_at)) / 60) as to_ship,
               percentile_cont(0.5) within group (order by extract(epoch from (x.arrived_at - x.shipped_at)) / 60) as to_arrive
          from (select ${READY_AT} as ready_at, max(h.created_at) filter (where h.to_status = 'shipped') as shipped_at, max(h.created_at) filter (where h.to_status = 'completed') as arrived_at
                  from ${order} o join ${orderStatusHistory} h on h.store_id = o.store_id and h.order_id = o.id and h.to_status in ('shipped', 'completed') and h.from_status <> h.to_status
                 where o.store_id = ${storeId} and ${COUNTED} and o.has_physical and ${within(range)} group by o.id) x`),
      rows<{ n: number }>(exec, sql`select count(*)::int as n from ${order} o where o.store_id = ${storeId} and not o.test_order and o.has_physical and o.status in ('placed', 'processing') and ${READY_AT} < ${ts(lateBefore)}`),
      rows<{ status: OrderStatus; n: number; sent: number }>(exec, sql`
        select o.status, count(*)::int as n, count(*) filter (where o.has_physical and o.status in ('shipped', 'completed', 'returned'))::int as sent
          from ${order} o where o.store_id = ${storeId} and not o.test_order and not ${isReplaced()} and ${within(range)} group by o.status`),
      rows<{ method: CollectedMethod; orders: number; value: Num }>(exec, sql`
        select x.method, count(*)::int as orders, sum(x.subtotal)::bigint as value from (select ${COLLECTED_METHOD} as method, o.subtotal from ${order} o where o.store_id = ${storeId} and ${COUNTED} and ${within(range)}) x
         group by x.method order by value desc, orders desc, x.method`),
    ]);
    const minutes = (v: Num | null) => (v === null ? null : Math.round(Number(v)));
    return {
      toShipMedianMin: minutes(time!.to_ship),
      toArriveMedianMin: minutes(time!.to_arrive),
      shipped: statusRows.reduce((a, r) => a + r.sent, 0),
      late: late!.n,
      statuses: ORDER_STATUSES.flatMap((status) => statusRows.filter((r) => r.status === status).map((r) => ({ status, count: r.n }))),
      cancelReasons: null,
      payments: paymentRows.map((r) => ({ method: r.method, orders: r.orders, valueIdr: Number(r.value) })),
    };
  });
}

const rupiah = new Intl.NumberFormat("id-ID");
/** A voucher has no name of its own, only a random code: say what it gives. */
const voucherName = (kind: "percent" | "fixed" | "free_shipping", value: number) =>
  kind === "free_shipping" ? "Gratis ongkir" : kind === "percent" ? `Potongan ${rupiah.format(value / 100)}%` : `Potongan Rp ${rupiah.format(value)}`;

export async function sellerPromotionResults(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<SellerPromotionResults> {
  requireCap(scope, "orders.read");
  requireCap(scope, "promotions.read");
  requireCap(scope, "affiliate.read");
  const { range } = resolve(input, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const mine = sql`o.store_id = ${storeId} and ${COUNTED} and ${within(range)}`;
    const [vouchers, sales, [affiliates], [share]] = await Promise.all([
      rows<{ id: Num; code: string; kind: "percent" | "fixed" | "free_shipping"; amount: Num; orders: number; value: Num; discount: Num }>(exec, sql`
        select d.id, d.code, d.kind, d.value as amount, count(*)::int as orders, sum(o.subtotal)::bigint as value, sum(r.goods_discount_idr + r.shipping_discount_idr)::bigint as discount
          from ${discountRedemption} r join ${order} o on o.store_id = r.store_id and o.id = r.order_id join ${discount} d on d.store_id = r.store_id and d.id = r.discount_id
         where r.store_id = ${storeId} and ${mine} group by d.id order by sum(o.subtotal) desc, d.id`),
      rows<{ id: Num; name: string; units: Num; value: Num; discount: Num }>(exec, sql`
        select s.id, s.title as name, sum(r.quantity) as units, sum(l.unit_price * r.quantity)::bigint as value, sum(r.goods_discount_idr)::bigint as discount
          from ${flashSaleRedemption} r join ${order} o on o.store_id = r.store_id and o.id = r.order_id
          join ${flashSaleItem} i on i.store_id = r.store_id and i.id = r.item_id join ${flashSale} s on s.store_id = i.store_id and s.id = i.flash_sale_id
          join ${orderLine} l on l.store_id = r.store_id and l.order_id = r.order_id and l.variant_id = i.variant_id
         where r.store_id = ${storeId} and ${mine} group by s.id order by value desc, s.id`),
      rows<{ orders: number; value: Num; commission: Num }>(exec, sql`
        select count(*)::int as orders, coalesce(sum(o.subtotal), 0)::bigint as value, coalesce(sum(c.commission_idr), 0)::bigint as commission
          from ${affiliateCommission} c join ${order} o on o.store_id = c.store_id and o.id = c.order_id where c.store_id = ${storeId} and c.status <> 'void' and ${mine}`),
      rows<{ total: number; promo: number }>(exec, sql`select count(*)::int as total, count(*) filter (where o.goods_discount + o.shipping_discount > 0)::int as promo from ${order} o where ${mine}`),
    ]);
    return {
      vouchers: vouchers.map((v) => ({ id: Number(v.id), code: v.code, name: voucherName(v.kind, Number(v.amount)), orders: v.orders, valueIdr: Number(v.value), discountIdr: Number(v.discount) })),
      flashSales: sales.map((s) => ({ id: Number(s.id), name: s.name, units: Number(s.units), valueIdr: Number(s.value), discountIdr: Number(s.discount) })),
      affiliates: { orders: affiliates!.orders, valueIdr: Number(affiliates!.value), commissionIdr: Number(affiliates!.commission) },
      share: { withPromo: share!.promo, total: share!.total },
    };
  });
}

/** When the store's vouchers and flash sales started and ended inside the range, up to now; one that was switched off is left out. */
export async function sellerPromotionMarks(scope: SellerScope, input: InsightsRange, now: Date = new Date()): Promise<{ at: Date; name: string; kind: "voucher" | "flash_sale"; edge: "start" | "end" }[]> {
  requireCap(scope, "promotions.read");
  const { range } = resolve(input, now);
  const until = range.to < now ? range.to : now;
  return inStore(scope, async ({ exec, storeId }) => {
    const found = await rows<{ at: string; name: string; kind: "voucher" | "flash_sale"; edge: "start" | "end" }>(exec, sql`
      with promo as (
        select 'voucher' as kind, d.code as name, d.starts_at, d.ends_at from ${discount} d where d.store_id = ${storeId} and d.status = 'active'
        union all select 'flash_sale', f.title, f.starts_at, f.ends_at from ${flashSale} f where f.store_id = ${storeId} and f.status = 'active'
      ), edges as (select kind, name, 'start' as edge, starts_at as at from promo union all select kind, name, 'end', ends_at from promo)
      select at, name, kind, edge from edges where at >= ${ts(range.from)} and at < ${ts(until)} order by at, kind, name, edge`);
    return found.map((r) => ({ ...r, at: new Date(r.at) }));
  });
}

/** The counts come from the services of the pages they link to, so a tile never disagrees with its list. */
export async function sellerWork(scope: SellerScope, now: Date = new Date()): Promise<SellerWork> {
  requireCap(scope, "orders.read");
  return inStore(scope, async (scoped) => {
    const [counts, [more], [unpaid], [proven], [returns], [refunds], stock, reviews, carts, parcels] = await Promise.all([
      orderStatusCounts(scoped),
      rows<{ oldest: Num | null; oldest_status: OrderStatus | null }>(scoped.exec, sql`
        select extract(epoch from (${ts(now)} - w.created_at)) / 60 as oldest, w.status as oldest_status
          from (select 1) one left join lateral (select o.created_at, o.status from ${order} o
           where o.store_id = ${scoped.storeId} and o.status in ('awaiting_confirmation', 'on_hold', 'placed', 'processing') order by o.id limit 1) w on true`),
      scoped.exec.select({ n: count() }).from(order).where(and(eq(order.storeId, scoped.storeId), TRANSFER_UNPAID)),
      scoped.exec.select({ n: count() }).from(order).where(and(eq(order.storeId, scoped.storeId), TRANSFER_TO_CHECK)),
      scoped.exec.select({ n: count() }).from(order).where(and(eq(order.storeId, scoped.storeId), RETURN_TO_CHECK)),
      scoped.exec.select({ n: count() }).from(order).where(and(eq(order.storeId, scoped.storeId), REFUND_OWED)),
      inventoryPage(scoped, { status: "active", level: "out" }),
      listReviews(scoped, { status: "waiting", limit: 1 }),
      getAbandonedCarts(scoped, now),
      shipQueue(scoped, { state: "problem" }, now),
    ]);
    const minutes = (since: Date | null) => since && Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
    return {
      confirmCod: counts.awaiting_confirmation, onHold: counts.on_hold, toProcess: counts.placed, toShip: counts.processing,
      transferToCheck: proven!.n, transferWaiting: Math.max(0, unpaid!.n - proven!.n), returnsOpen: returns!.n, refundsOpen: refunds!.n, shipProblems: parcels.counts.problem,
      parcelsReturning: parcels.counts.returning, returningOldestMin: minutes(parcels.oldest.returning), parcelsStuck: parcels.counts.stuck, stuckOldestMin: minutes(parcels.oldest.stuck), lowStock: stock.counts.soldOut, reviewsWaiting: reviews.counts.waiting,
      abandonedCarts: carts.queue.filter((c) => !c.waOpenedAt).length,
      oldestWaitingStatus: more!.oldest_status,
      oldestWaitingMin: more!.oldest === null ? null : Math.max(0, Math.floor(Number(more!.oldest))),
    };
  });
}

/** The first orders of every stage, read by the order list itself, so a stage never shows an order its list does not have. The oldest first; arrived ones the newest first. */
export async function sellerFlow(scope: SellerScope, now: Date = new Date()): Promise<Record<FlowStage, FlowOrder[]>> {
  requireCap(scope, "orders.read");
  return inStore(scope, async (scoped) => {
    const list = async (status: OrderStatus | OrderStatus[], more: { sort?: "newest"; bukti?: true } = {}) => (await listOrders(scoped, { status, sort: "oldest", limit: FLOW_MAX, ...more })).orders;
    const [confirm, transfer, process, ship, road, done] = [
      await list(["awaiting_confirmation", "on_hold"]), await list("awaiting_payment", { bukti: true }), await list("placed"), await list("processing"), await list("shipped"), await list("completed", { sort: "newest" }),
    ];
    const stages = { confirm: [...confirm, ...transfer].sort((a, b) => a.id - b.id).slice(0, FLOW_MAX), process, ship, road, done };
    const ids = Object.values(stages).flat().map((o) => o.id);
    const lines = ids.length
      ? await scoped.exec.selectDistinctOn([orderLine.orderId, variant.productId], { orderId: orderLine.orderId, productId: variant.productId, title: orderLine.productTitle }).from(orderLine)
          .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
          .where(and(eq(orderLine.storeId, scoped.storeId), inArray(orderLine.orderId, ids))).orderBy(asc(orderLine.orderId), asc(variant.productId), asc(orderLine.variantId))
      : [];
    const covers = await coverImages(scoped, [...new Set(lines.map((l) => l.productId))]);
    return Object.fromEntries(FLOW_STAGES.map((stage) => [stage, stages[stage].map((o): FlowOrder => {
      const own = lines.filter((l) => l.orderId === o.id);
      const erased = o.buyerName === REDACTED;
      return {
        id: o.id, buyerFirstName: erased ? null : (o.buyerName.trim().split(/\s+/)[0] || null), area: erased ? null : o.destination,
        billIdr: o.billIdr, method: o.paymentMethod, status: o.status, hasPhysical: o.hasPhysical,
        minutes: Math.max(0, Math.floor((now.getTime() - (stage === "road" || stage === "done" ? new Date(o.statusSince) : o.createdAt).getTime()) / 60_000)),
        items: own.slice(0, FLOW_ITEMS).map((l) => ({ productId: l.productId, title: l.title, cover: covers.get(l.productId) ?? null })),
        more: Math.max(0, own.length - FLOW_ITEMS),
      };
    })])) as Record<FlowStage, FlowOrder[]>;
  });
}

export async function recentOrders(scope: SellerScope, limit = 6, now: Date = new Date()): Promise<RecentOrder[]> {
  requireCap(scope, "orders.read");
  const size = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 20) : 6;
  return inStore(scope, async (scoped) => {
    const { exec, storeId } = scoped;
    const found = await rows<{ id: Num; buyer_name: string; total: Num; bill: Num; method: RecentOrder["method"]; status: OrderStatus; has_physical: boolean; age: Num; product_id: Num | null; title: string | null; lines: number | null }>(exec, sql`
      select o.id, o.buyer_name, o.total, coalesce(m.payable_idr + m.buyer_fee_idr, o.total) as bill, o.payment_method as method, o.status, o.has_physical, extract(epoch from (${ts(now)} - o.created_at)) / 60 as age, f.product_id, f.title, f.lines
        from ${order} o left join ${orderFinancials} m on m.store_id = o.store_id and m.order_id = o.id left join lateral (
          select v.product_id, l.product_title as title, count(*) over ()::int as lines from ${orderLine} l join ${variant} v on v.store_id = l.store_id and v.id = l.variant_id
           where l.store_id = o.store_id and l.order_id = o.id order by l.variant_id limit 1) f on true
       where o.store_id = ${storeId} and not o.test_order and not ${isReplaced()} order by o.id desc limit ${size}`);
    const covers = await coverImages(scoped, [...new Set(found.flatMap((r) => (r.product_id === null ? [] : [Number(r.product_id)])))]);
    return found.map((r) => ({
      id: Number(r.id),
      buyerFirstName: r.buyer_name === REDACTED ? null : (r.buyer_name.trim().split(/\s+/)[0] || null),
      totalIdr: Number(r.total), billIdr: Number(r.bill), method: r.method, status: r.status, hasPhysical: r.has_physical, minutes: Math.max(0, Math.floor(Number(r.age))),
      item: r.product_id === null ? null : { productId: Number(r.product_id), title: r.title!, cover: covers.get(Number(r.product_id)) ?? null },
      more: Math.max(0, (r.lines ?? 0) - 1),
    }));
  });
}

export async function sellerPulse(scope: SellerScope, sinceId: number): Promise<SellerPulse> {
  requireCap(scope, "orders.read");
  if (!Number.isSafeInteger(sinceId) || sinceId < 0) throw new DomainError("invalid_input", "Permintaan tidak valid.");
  return inStore(scope, async ({ exec, storeId }) => {
    // Only orders after `sinceId` are read, so a poll stays as cheap as the news it brings. The pair keeps it on the (store_id, id) index: with
    // `o.id >` alone the planner may walk the newer orders of every other store.
    const [r] = await rows<{ fresh: number; latest: Num | null }>(exec, sql`select count(*)::int as fresh, max(o.id) as latest from ${order} o where o.store_id = ${storeId} and not o.test_order and (o.store_id, o.id) > (${storeId}, ${sinceId})`);
    return { newOrders: Math.min(r!.fresh, PULSE_MAX), latestId: Number(r!.latest ?? sinceId) };
  });
}
