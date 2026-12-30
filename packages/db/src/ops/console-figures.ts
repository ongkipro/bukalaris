import { sql, type SQL } from "drizzle-orm";
import { coveredUntilSql, vipNowSql } from "../billing/access.ts";
import { DAY_MS, jakartaDate, jakartaMidnight } from "../billing/period.ts";
import { storeSubscription } from "../billing/schema-billing.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { isReplaced } from "../seller/commerce/order-replace.ts";

// Figures over all stores for the Owner console (C19, C23). The definitions are those of `seller/commerce/analytics.ts`, so a sum here equals
// the sum of what the sellers read themselves: test orders never count, `orders` leaves cancelled ones out, the order value is the buyer's
// bill of every real order. That value is the sellers' money, never revenue of Bukalaris.

/**
 * The local demo seed's stores (`DEMO_SLUG_PREFIX` in `demo/data.ts`, which a test compares with this) are never part of the orders over all stores.
 * lazy: a seller could claim a `demo-` name and be left out too; reserve the prefix in `platform/host.ts` when that matters.
 */
export const DEMO_STORE_SLUGS = "demo-%";
const realStore = sql`s.slug not like ${DEMO_STORE_SLUGS}`;
/** Stores created since this moment are "new", here and in the store list's `new` group. */
export const newStoresSince = (now = new Date()) => wibWindow(30, now).from;

/** `[from, to)`: the last `days` WIB calendar days including today, the same window as the seller's own periods. */
export function wibWindow(days: number, now = new Date()): { from: Date; to: Date } {
  const today = jakartaMidnight(jakartaDate(now)).getTime();
  return { from: new Date(today - (days - 1) * DAY_MS), to: new Date(today + DAY_MS) };
}
const at = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;

export type OrderDays = 7 | 30;
export type ConsoleOrderDay = { day: string; orders: number; valueIdr: number; delivered: number; cancelled: number; returned: number };
export interface ConsoleOrders {
  days: OrderDays;
  orders: number;
  delivered: number;
  cancelled: number;
  returned: number;
  cod: number;
  valueIdr: number;
  previous: { orders: number; valueIdr: number; delivered: number; cancelled: number; returned: number };
  daily: ConsoleOrderDay[];
  /** The same days of the period before, place by place. */
  before: ConsoleOrderDay[];
  /** Stores with at least one order in the window: the rows of the store list's `selling` group. */
  sellingStores: number;
  /** The stores with the most orders in the window, most first. */
  top: { storeId: number; name: string; orders: number; valueIdr: number }[];
}

/** Orders of all stores (`tenants.read`): no buyer, no address, no city. */
export async function consoleOrders(op: OperatorScope, days: OrderDays = 7, now = new Date()): Promise<ConsoleOrders> {
  await requirePlatformCap(op, "tenants.read");
  const { from, to } = wibWindow(days, now);
  const before = new Date(from.getTime() - days * DAY_MS);
  // lazy: scans the orders of up to 60 days over every store; add an index on created_at or a daily roll-up when this read gets slow.
  const rows = (await op.exec.execute(sql`
    with o as (
      select o.store_id, s.name, o.status, o.payment_method, o.created_at >= ${at(from)} as current,
        to_char(o.created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day,
        coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as bill
      from "order" o
      join store s on s.id = o.store_id
      left join order_financials f on f.store_id = o.store_id and f.order_id = o.id
      where not o.test_order and not ${isReplaced()} and ${realStore} and o.created_at >= ${at(before)} and o.created_at < ${at(to)}
    )
    select current, day, store_id, name,
      count(*) filter (where status <> 'cancelled')::int as orders,
      count(*) filter (where status = 'completed')::int as delivered,
      count(*) filter (where status = 'cancelled')::int as cancelled,
      count(*) filter (where status = 'returned')::int as returned,
      count(*) filter (where status <> 'cancelled' and payment_method = 'cod')::int as cod,
      coalesce(sum(bill), 0)::text as value
    from o
    group by grouping sets ((current), (current, day), (current, store_id, name))
    having current or store_id is null
  `)) as unknown as { current: boolean; day: string | null; store_id: string | null; name: string | null; orders: number; delivered: number; cancelled: number; returned: number; cod: number; value: string }[];
  const total = (current: boolean) => rows.find((r) => r.current === current && r.day === null && r.store_id === null);
  const [mine, previous] = [total(true), total(false)];
  const perDay = new Map(rows.filter((r) => r.day !== null).map((r) => [r.day, r]));
  const daysFrom = (start: Date): ConsoleOrderDay[] =>
    Array.from({ length: days }, (_, i) => {
      const day = jakartaDate(new Date(start.getTime() + i * DAY_MS));
      const r = perDay.get(day);
      return { day, orders: r?.orders ?? 0, valueIdr: Number(r?.value ?? 0), delivered: r?.delivered ?? 0, cancelled: r?.cancelled ?? 0, returned: r?.returned ?? 0 };
    });
  const selling = rows.filter((r) => r.store_id !== null && r.orders > 0);
  return {
    days,
    orders: mine?.orders ?? 0,
    delivered: mine?.delivered ?? 0,
    cancelled: mine?.cancelled ?? 0,
    returned: mine?.returned ?? 0,
    cod: mine?.cod ?? 0,
    valueIdr: Number(mine?.value ?? 0),
    previous: { orders: previous?.orders ?? 0, valueIdr: Number(previous?.value ?? 0), delivered: previous?.delivered ?? 0, cancelled: previous?.cancelled ?? 0, returned: previous?.returned ?? 0 },
    daily: daysFrom(from),
    before: daysFrom(before),
    sellingStores: selling.length,
    top: selling
      .map((r) => ({ storeId: Number(r.store_id), name: r.name!, orders: r.orders, valueIdr: Number(r.value) }))
      .sort((a, b) => b.orders - a.orders || b.valueIdr - a.valueIdr || a.storeId - b.storeId)
      .slice(0, 5),
  };
}

export interface ConsoleNewStores {
  /** Stores created in the last 30 WIB days. */
  count: number;
  latest: { id: number; name: string; createdAt: Date }[];
}
export async function consoleNewStores(op: OperatorScope, now = new Date()): Promise<ConsoleNewStores> {
  await requirePlatformCap(op, "tenants.read");
  const rows = (await op.exec.execute(sql`
    select s.id, s.name, s.created_at, count(*) over ()::int as count
    from store s where s.created_at >= ${at(newStoresSince(now))}
    order by s.created_at desc, s.id desc limit 5`)) as unknown as { id: string; name: string; created_at: Date | string; count: number }[];
  return { count: rows[0]?.count ?? 0, latest: rows.map((r) => ({ id: Number(r.id), name: r.name, createdAt: new Date(r.created_at) })) };
}

export interface SubscriptionFigures {
  /** What the subscriptions bring in a month: per store one month's share of the DPP of its paid invoice that runs now, or else of the next one, paid ahead (in the trial). */
  recurringIdr: number;
  paying: number;
  comped: number;
  /** T-198: stores that are free of charge now. In none of the other store figures here, and never in a money figure. */
  vip: number;
  /** Stores still covered whose cover (trial or period) ends within seven days. */
  endingSoon: number;
  /** Stores whose trial is over, and how many of them ever paid an invoice. */
  trialEnded: number;
  trialPaid: number;
  /** Every open invoice with its total, as the invoice list shows them. */
  pending: { count: number; totalIdr: number };
  /** Every subscription invoice ever paid, DPP. */
  received: { count: number; dppIdr: number };
  /** DPP of subscription invoices paid per WIB month: the last six, oldest first, this month included. */
  months: { month: string; paidIdr: number }[];
}
/** `billing.read`. Comp and VIP never enter a money figure; an invoice paid before a VIP counts as received, not as running. */
export async function subscriptionFigures(op: OperatorScope): Promise<SubscriptionFigures> {
  await requirePlatformCap(op, "billing.read");
  const [[r], months] = await Promise.all([
    op.exec.execute<{ recurring: string; paying: number; comped: number; vip: number; ending: number; ended: number; paid: number; pending: number; pending_total: string; received: number; received_dpp: string }>(sql`
      with free as (
        select store_id from ${storeSubscription} where ${vipNowSql}
      ), cover as (
        select store_id, kind, period_start, dpp_idr, term_months from subscription_invoice
        where store_id not in (select store_id from free) and status = 'paid' and (kind = 'subscription' or period_start <= (now() at time zone 'Asia/Jakarta')::date) and period_end > (now() at time zone 'Asia/Jakarta')::date
      ), sub as (
        select ss.store_id, ss.trial_ends_at, ss.until from (select store_id, trial_ends_at, ${coveredUntilSql} as until from ${storeSubscription}) ss
        where ss.store_id not in (select store_id from free)
      )
      select
        (select coalesce(round(sum(dpp_idr::numeric / term_months)), 0)::text from (select distinct on (store_id) dpp_idr, term_months from cover where kind = 'subscription' order by store_id, period_start) one) as recurring,
        (select count(distinct store_id)::int from cover where kind = 'subscription') as paying,
        (select count(distinct store_id)::int from cover where kind = 'comp') as comped,
        (select count(*)::int from free) as vip,
        (select count(*)::int from sub where until > now() and until <= now() + interval '7 days') as ending,
        (select count(*)::int from sub where trial_ends_at <= now()) as ended,
        (select count(*)::int from sub where trial_ends_at <= now() and exists (select 1 from subscription_invoice i where i.store_id = sub.store_id and i.kind = 'subscription' and i.status = 'paid')) as paid,
        bills.*
      from (
        select count(*) filter (where status = 'pending')::int as pending, coalesce(sum(total_idr) filter (where status = 'pending'), 0)::text as pending_total,
          count(*) filter (where status = 'paid')::int as received, coalesce(sum(dpp_idr) filter (where status = 'paid'), 0)::text as received_dpp
        from subscription_invoice where kind = 'subscription'
      ) bills`),
    op.exec.execute<{ month: string; paid: string }>(sql`
      select to_char(m.month, 'YYYY-MM') as month, coalesce(sum(i.dpp_idr), 0)::text as paid
      from generate_series(date_trunc('month', now() at time zone 'Asia/Jakarta') - interval '5 months', date_trunc('month', now() at time zone 'Asia/Jakarta'), interval '1 month') as m(month)
      left join subscription_invoice i on i.kind = 'subscription' and i.status = 'paid'
        and i.paid_at >= m.month at time zone 'Asia/Jakarta' and i.paid_at < (m.month + interval '1 month') at time zone 'Asia/Jakarta'
      group by m.month order by m.month`),
  ]);
  return {
    recurringIdr: Number(r!.recurring),
    paying: r!.paying,
    comped: r!.comped,
    vip: r!.vip,
    endingSoon: r!.ending,
    trialEnded: r!.ended,
    trialPaid: r!.paid,
    pending: { count: r!.pending, totalIdr: Number(r!.pending_total) },
    received: { count: r!.received, dppIdr: Number(r!.received_dpp) },
    months: months.map((m) => ({ month: m.month, paidIdr: Number(m.paid) })),
  };
}

/** What one store sold in the last 30 WIB days (`tenants.read`), with the definitions of `consoleOrders`; `orders` is the column of the store list and leaves cancelled ones out, `valueIdr` counts them. */
export async function storeOrders(op: OperatorScope, storeId: number, now = new Date()): Promise<{ orders: number; valueIdr: number; cancelled: number; returned: number }> {
  await requirePlatformCap(op, "tenants.read");
  const { from, to } = wibWindow(30, now);
  const [r] = await op.exec.execute<{ orders: number; cancelled: number; returned: number; value: string }>(sql`
    select count(*) filter (where o.status <> 'cancelled')::int as orders, count(*) filter (where o.status = 'cancelled')::int as cancelled,
      count(*) filter (where o.status = 'returned')::int as returned, coalesce(sum(coalesce(f.payable_idr + f.buyer_fee_idr, o.total)), 0)::text as value
    from "order" o left join order_financials f on f.store_id = o.store_id and f.order_id = o.id
    where o.store_id = ${storeId} and not o.test_order and not ${isReplaced()} and o.created_at >= ${at(from)} and o.created_at < ${at(to)}`);
  return { orders: r!.orders, valueIdr: Number(r!.value), cancelled: r!.cancelled, returned: r!.returned };
}
