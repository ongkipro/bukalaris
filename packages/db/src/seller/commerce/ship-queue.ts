import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, orderFinancials, orderLine, orderRedaction, shipment, type OrderStatus, type ShipmentStatus } from "../../schema.ts";
import { BATCH_MAX, orderFulfilment, SLIP_STATUSES, type OrderFulfilment } from "../../shipping/batch.ts";
import { ASK_FIRST, BOOKABLE } from "../../shipping/fulfillment.ts";
import { COURIER_LABELS } from "../../shipping/mengantar/adapter.ts";
import { categoryLabel, displayableCategory, RETURNING_CATEGORIES } from "../../shipping/parcel-state.ts";
import { REDACTED } from "./privacy.ts";
import { orderMatching } from "./search.ts";

// Bulk shipping work-queue read service (T-169). Requires `orders.read`.
//
// Definitions (single source of truth for the bulk shipping page and tests):
//   eligible orders = physical orders (`has_physical = true`), not redacted (`buyer_name <> REDACTED` and
//                     no `order_redaction` row). Sandbox test orders stay in the work queue (flagged via
//                     `testOrder: true`, matching ADR-0013 decision 11, `listOrders`, and `packingSlips`).
//   queue states    = mutually exclusive work states for parcels that still need booking, pickup action or rescue:
//                       - needs_booking:   order status in `BOOKABLE` (`placed`, `processing`) and either no
//                                          shipment row yet or a seller-owned booking released (`cancelled`).
//                       - booking:         order status in `SLIP_STATUSES` and `shipment.status in ('queued', 'booking')`.
//                       - awaiting_pickup: order status in `SLIP_STATUSES` and `shipment.status = 'booked'`.
//                       - problem:         order status in `SLIP_STATUSES` and `shipment.status in
//                                          ('failed', 'unknown', 'awaiting_account', 'awaiting_balance', 'problem')`.
//                       - returning:       `shipment.status = 'in_transit'` and the courier reports the way back (`RETURNING_CATEGORIES`).
//                       - stuck:           any other parcel `in_transit` whose last courier update is `STUCK_DAYS` old or older; the time of booking
//                                          stands in when the courier gave no time.
//                     Every other parcel `in_transit`, and orders already `delivered`, `returned`, `completed`, `cancelled`,
//                     shipped with a waybill of the seller's own (no shipment row, or a booking that ended without a parcel), or awaiting payment/COD confirmation are outside the queue.
//   fulfilment info = `selectable`, `ownAccount`, and `shipmentStatus` come directly from `orderFulfilment`
//                     (`shipping/batch.ts`), never duplicated here.
//   label printed   = intentionally omitted: Bukalaris does not record whether a packing slip or courier label
//                     was printed (`apps/web/src/app/(seller)/seller/orders/print/print-button.tsx`).
//   courier problem = for shipment status `problem` only: what the courier reported (`categoryLabel` of `provider_status`, else the code itself
//                     when it may be shown) and since when (`provider_status_at`; null when the courier gave no time). A booking that failed or
//                     waits has its own words (`SHIPMENT_STATUS_LABEL`).
//   order           = FIFO (`created_at ASC, id ASC`) so oldest parcels waiting to ship are handled first; the problem tab by the time of the
//                     courier problem and the two tabs on the way by the last courier update, the oldest first and an unknown time last.
//   page size       = `BATCH_MAX` (20), matching the bulk booking and packing-slip limit.

export const SHIP_QUEUE_PAGE_SIZE = BATCH_MAX;

export const SHIP_QUEUE_STATES = ["needs_booking", "booking", "awaiting_pickup", "problem", "returning", "stuck"] as const;
export type ShipQueueState = (typeof SHIP_QUEUE_STATES)[number];

/** A parcel on its way without a courier update for this many days does not move. */
export const STUCK_DAYS = 3;

export const SHIP_QUEUE_STATE_LABEL: Record<ShipQueueState, string> = {
  needs_booking: "Perlu booking",
  booking: "Sedang dibooking",
  awaiting_pickup: "Menunggu pickup",
  problem: "Perlu perhatian",
  returning: "Balik ke toko",
  stuck: "Tidak bergerak",
};

export type ShipQueueQuery = {
  state?: ShipQueueState | undefined;
  courier?: string | undefined;
  /** Typed text, matched as on the order list (`orderMatching`). */
  q?: string | undefined;
  page?: number | undefined;
};

export type ShipQueueCounts = Record<"all" | ShipQueueState, number>;

export type ShipQueueCourierOption = {
  code: string;
  label: string;
  count: number;
};

export type ShipQueueRow = {
  orderId: number;
  orderStatus: OrderStatus;
  queueState: ShipQueueState;
  shipmentStatus: ShipmentStatus | null;
  selectable: boolean;
  ownAccount: boolean;
  testOrder: boolean;
  buyerName: string;
  buyerPhone: string;
  area: string | null;
  courierCode: string | null;
  courier: string | null;
  /** Total physical item units on the order. */
  itemCount: number;
  /** Total parcel weight in whole kilograms. */
  weightKg: number | null;
  /** Integer IDR the courier collects at the door (0 for prepaid). */
  codAmountIdr: number;
  trackingNumber: string | null;
  lastError: string | null;
  /** What the courier reported on a parcel in trouble; null for every other row and for a report that cannot be shown. */
  courierProblem: string | null;
  courierProblemAt: Date | null;
  /** The courier's last update of a parcel that comes back or does not move; null for every other row and when the courier gave no time (`bookedAt` counts then). */
  lastUpdateAt: Date | null;
  /** From `orderFulfilment`: why a booking waits or ended, and the courier whose hand-over still has to be chosen. */
  reason: OrderFulfilment["reason"];
  handOverCourier: OrderFulfilment["handOverCourier"];
  hasNote: boolean;
  bookedAt: Date | null;
  createdAt: Date;
};

export type ShipQueueResult = {
  rows: ShipQueueRow[];
  counts: ShipQueueCounts;
  /** Since when the longest waiting parcel of each of the two tabs on the way is without a courier update; the first row of that tab. */
  oldest: Record<"returning" | "stuck", Date | null>;
  /** Couriers present in the store's active queue (for the filter dropdown). */
  couriers: ShipQueueCourierOption[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const stateSchema = z.enum(SHIP_QUEUE_STATES);
const sqlStringList = (values: readonly string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);

function queueCte(storeId: number, now: Date, q?: string): SQL {
  const match = orderMatching(q);
  const slipList = sqlStringList(SLIP_STATUSES);
  const bookableList = sqlStringList(BOOKABLE);
  return sql`
    with classified as (
      select
        o.id as order_id,
        o.status as order_status,
        case
          when s.status in ('queued', 'booking') then 'booking'
          when s.status = 'booked' then 'awaiting_pickup'
          when o.status = 'shipped' and s.tracking_number is distinct from o.tracking_number
               and ((s.status = 'failed' and coalesce(s.last_error, '') not ilike ${`%${ASK_FIRST}%`}) or (s.status = 'awaiting_account' and s.provider_order_id is null))
            then null
          when s.status in ('failed', 'unknown', 'awaiting_account', 'awaiting_balance', 'problem') then 'problem'
          when s.status = 'in_transit' and upper(btrim(s.provider_status)) in (${sqlStringList(RETURNING_CATEGORIES)}) then 'returning'
          when s.status = 'in_transit' and coalesce(s.provider_status_at, s.booked_at) <= ${now.toISOString()}::timestamptz - ${STUCK_DAYS}::int * interval '1 day' then 'stuck'
          when o.status in (${bookableList})
               and (s.id is null or (o.shipping_account_kind = 'seller_owned' and s.status = 'cancelled'))
            then 'needs_booking'
          else null
        end as queue_state,
        o.test_order,
        o.buyer_name,
        o.buyer_phone,
        o.destination_area_label as area,
        o.courier_code,
        o.courier,
        coalesce(s.weight_kg, o.weight_kg) as weight_kg,
        case
          when o.payment_method <> 'cod' then 0::bigint
          when s.cod_amount is not null then s.cod_amount
          else o.total + (case when o.shipping_account_kind = 'seller_owned' and f.cod_fee_bearer = 'buyer' then coalesce(f.expected_cod_fee_idr, 0) else 0 end)
        end as cod_amount_idr,
        s.last_error,
        case when s.status = 'problem' then s.provider_status end as problem_status,
        case when s.status = 'problem' then s.provider_status_at end as problem_at,
        s.provider_status_at as update_at,
        coalesce(s.provider_status_at, s.booked_at) as moved_at,
        s.booked_at,
        o.created_at
      from ${order} o
      left join ${shipment} s
        on s.store_id = o.store_id and s.order_id = o.id
      left join ${orderFinancials} f
        on f.store_id = o.store_id and f.order_id = o.id
      where o.store_id = ${storeId}
        and o.has_physical
        and o.status in (${slipList})
        ${match ? sql`and exists (select 1 from ${order} where ${order.storeId} = o.store_id and ${order.id} = o.id and ${match})` : sql``}
        and o.buyer_name <> ${REDACTED}
        and not exists (
          select 1 from ${orderRedaction} r
          where r.store_id = o.store_id and r.order_id = o.id
        )
    ),
    queue as (
      select * from classified where queue_state is not null
    )`;
}

type RawQueueRow = {
  order_id: string | number;
  order_status: OrderStatus;
  queue_state: ShipQueueState;
  test_order: boolean;
  buyer_name: string;
  buyer_phone: string;
  area: string | null;
  courier_code: string | null;
  courier: string | null;
  weight_kg: number | null;
  cod_amount_idr: string | number;
  last_error: string | null;
  problem_status: string | null;
  problem_at: Date | string | null;
  update_at: Date | string | null;
  booked_at: Date | string | null;
  created_at: Date | string;
};

const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

/** What a row of the queue is ordered by: the tab's own time first, an unknown one last, then the day of the order. */
const queueKey = (state: ShipQueueState | undefined) =>
  sql.raw(state === "problem" ? "coalesce(problem_at, 'infinity'), created_at, order_id" : state === "returning" || state === "stuck" ? "coalesce(moved_at, 'infinity'), created_at, order_id" : "created_at, order_id");

/** Where one parcel stands in the queue; null when nothing waits for it there. */
export async function shipQueueStateOf(scope: SellerScope, orderId: number, now: Date = new Date()): Promise<ShipQueueState | null> {
  requireCap(scope, "orders.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const [r] = (await exec.execute(sql`${queueCte(storeId, now)} select queue_state from queue where order_id = ${orderId}`)) as unknown as { queue_state: ShipQueueState }[];
    return r?.queue_state ?? null;
  });
}

/**
 * The orders right before and after one order in the queue with this filter; null at an end. Also for an order that a step just moved out of the tab, so the
 * next parcel is offered after a booking.
 */
export async function shipQueueNeighbours(scope: SellerScope, orderId: number, opts: Omit<ShipQueueQuery, "page"> = {}, now: Date = new Date()): Promise<{ previous: number | null; next: number | null }> {
  requireCap(scope, "orders.read");
  const state = opts.state !== undefined ? stateSchema.parse(opts.state) : undefined;
  const key = queueKey(state);
  return inStore(scope, async ({ exec, storeId }) => {
    const [r] = (await exec.execute(sql`
      ${queueCte(storeId, now, opts.q)},
      shown as (
        select * from queue where true ${opts.courier ? sql`and courier_code = ${opts.courier}` : sql``} ${state ? sql`and queue_state = ${state}` : sql``}
      ),
      me as (
        select o.id as order_id, o.created_at, case when s.status = 'problem' then s.provider_status_at end as problem_at, coalesce(s.provider_status_at, s.booked_at) as moved_at
        from ${order} o left join ${shipment} s on s.store_id = o.store_id and s.order_id = o.id
        where o.store_id = ${storeId} and o.id = ${orderId}
      )
      select
        (select order_id from shown where (${key}) < (select ${key} from me) order by row(${key}) desc limit 1) as previous,
        (select order_id from shown where (${key}) > (select ${key} from me) order by row(${key}) asc limit 1) as next
    `)) as unknown as { previous: string | number | null; next: string | number | null }[];
    const id = (v: string | number | null | undefined) => (v == null ? null : Number(v));
    return { previous: id(r?.previous), next: id(r?.next) };
  });
}

export async function shipQueue(
  scope: SellerScope,
  opts: ShipQueueQuery = {},
  now: Date = new Date(),
): Promise<ShipQueueResult> {
  requireCap(scope, "orders.read");
  const state = opts.state !== undefined ? stateSchema.parse(opts.state) : undefined;
  const courier = typeof opts.courier === "string" && opts.courier.trim() ? opts.courier.trim().slice(0, 40) : undefined;
  const page = typeof opts.page === "number" && Number.isInteger(opts.page) && opts.page >= 1 ? opts.page : 1;
  const offset = (page - 1) * SHIP_QUEUE_PAGE_SIZE;

  const courierWhere = courier ? sql`where courier_code = ${courier}` : sql``;
  const rowFilters: SQL[] = [sql`true`];
  if (courier) rowFilters.push(sql`courier_code = ${courier}`);
  if (state) rowFilters.push(sql`queue_state = ${state}`);
  const rowsWhere = sql.join(rowFilters, sql` and `);

  return inStore(scope, async (scoped) => {
    const { exec, storeId } = scoped;
    const [countRows, courierRows, pageRows] = await Promise.all([
      exec.execute(sql`
        ${queueCte(storeId, now, opts.q)}
        select
          count(*)::int as all,
          count(*) filter (where queue_state = 'needs_booking')::int as needs_booking,
          count(*) filter (where queue_state = 'booking')::int as booking,
          count(*) filter (where queue_state = 'awaiting_pickup')::int as awaiting_pickup,
          count(*) filter (where queue_state = 'problem')::int as problem,
          count(*) filter (where queue_state = 'returning')::int as "returning",
          count(*) filter (where queue_state = 'stuck')::int as stuck,
          min(moved_at) filter (where queue_state = 'returning') as returning_since,
          min(moved_at) filter (where queue_state = 'stuck') as stuck_since
        from queue
        ${courierWhere}
      `) as unknown as Promise<(ShipQueueCounts & Record<"returning_since" | "stuck_since", Date | string | null>)[]>,
      exec.execute(sql`
        ${queueCte(storeId, now)}
        select
          courier_code as code,
          max(courier) as courier,
          count(*)::int as count
        from queue
        where courier_code is not null
        group by courier_code
        order by count(*) desc, courier_code asc
      `) as unknown as Promise<{ code: string; courier: string | null; count: number }[]>,
      exec.execute(sql`
        ${queueCte(storeId, now, opts.q)}
        select * from queue
        where ${rowsWhere}
        order by ${state === "problem" ? sql`problem_at asc nulls last, ` : state === "returning" || state === "stuck" ? sql`moved_at asc nulls last, ` : sql``}created_at asc, order_id asc
        limit ${SHIP_QUEUE_PAGE_SIZE} offset ${offset}
      `) as unknown as Promise<RawQueueRow[]>,
    ]);

    const rawCounts = countRows[0];
    const counts: ShipQueueCounts = {
      all: Number(rawCounts?.all ?? 0),
      needs_booking: Number(rawCounts?.needs_booking ?? 0),
      booking: Number(rawCounts?.booking ?? 0),
      awaiting_pickup: Number(rawCounts?.awaiting_pickup ?? 0),
      problem: Number(rawCounts?.problem ?? 0),
      returning: Number(rawCounts?.returning ?? 0),
      stuck: Number(rawCounts?.stuck ?? 0),
    };
    const since = (v: Date | string | null | undefined) => (v ? toDate(v) : null);
    const total = state ? counts[state] : counts.all;

    const pageIds = pageRows.map((r) => Number(r.order_id));
    const [fulfilmentMap, itemCountRows] = pageIds.length > 0
      ? await Promise.all([
          // Reuse orderFulfilment directly inside the same store transaction; never duplicate its rules.
          orderFulfilment(scoped, pageIds),
          exec
            .select({
              orderId: orderLine.orderId,
              itemCount: sql<number>`coalesce(sum(${orderLine.quantity}), 0)::int`.mapWith(Number),
            })
            .from(orderLine)
            .where(and(eq(orderLine.storeId, storeId), eq(orderLine.productKind, "physical"), inArray(orderLine.orderId, pageIds)))
            .groupBy(orderLine.orderId),
        ])
      : [new Map(), []];

    const itemsByOrder = new Map(itemCountRows.map((r) => [r.orderId, r.itemCount]));

    return {
      rows: pageRows.map((r) => {
        const orderId = Number(r.order_id);
        const f = fulfilmentMap.get(orderId);
        return {
          orderId,
          orderStatus: r.order_status,
          queueState: r.queue_state,
          shipmentStatus: f?.shipmentStatus ?? null,
          selectable: f?.selectable ?? false,
          ownAccount: f?.ownAccount ?? false,
          testOrder: r.test_order,
          buyerName: r.buyer_name,
          buyerPhone: r.buyer_phone,
          area: r.area,
          courierCode: r.courier_code,
          courier: r.courier_code ? (COURIER_LABELS[r.courier_code] ?? r.courier ?? r.courier_code) : r.courier,
          itemCount: itemsByOrder.get(orderId) ?? 0,
          weightKg: r.weight_kg === null ? null : Number(r.weight_kg),
          codAmountIdr: Number(r.cod_amount_idr),
          trackingNumber: f?.trackingNumber ?? null,
          lastError: r.last_error,
          courierProblem: categoryLabel(r.problem_status) ?? displayableCategory(r.problem_status),
          courierProblemAt: r.problem_at === null ? null : toDate(r.problem_at),
          lastUpdateAt: r.queue_state === "returning" || r.queue_state === "stuck" ? since(r.update_at) : null,
          reason: f?.reason ?? null,
          handOverCourier: f?.handOverCourier ?? null,
          hasNote: f?.hasNote ?? false,
          bookedAt: r.booked_at === null ? null : toDate(r.booked_at),
          createdAt: toDate(r.created_at),
        };
      }),
      counts,
      oldest: { returning: since(rawCounts?.returning_since), stuck: since(rawCounts?.stuck_since) },
      couriers: courierRows.map((c) => ({
        code: c.code,
        label: COURIER_LABELS[c.code] ?? c.courier ?? c.code,
        count: Number(c.count),
      })),
      total,
      page,
      pageSize: SHIP_QUEUE_PAGE_SIZE,
      totalPages: Math.ceil(total / SHIP_QUEUE_PAGE_SIZE),
    };
  });
}
