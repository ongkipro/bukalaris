import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { DAY_MS } from "../../billing/period.ts";
import { phoneLookupKey } from "../../buyer/normalize.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, orderFinancials, orderLine, orderRedaction, orderSellerRefund, refund, type OrderStatus } from "../../schema.ts";
import { periodRange, startOfJakartaDay } from "./dashboard.ts";
import { REDACTED } from "./privacy.ts";
import { isReplaced, replacedBy } from "./order-replace.ts";

// Store-scoped customer read service (T-166).
//
// Definitions (single source of truth for the page and tests):
//   customer      = all eligible orders of this store sharing the same canonical phone key
//                   (`public.buyer_phone_key(buyer_phone)`, exact SQL port of `phoneLookupKey`).
//                   No new table is created; contact fields (name, phone, email, area) come from
//                   the customer's newest eligible order (`created_at DESC, id DESC`).
//   openIdr       = the buyer's bills still to come in: eligible orders without `paid_at` that are neither cancelled nor returned.
//   customer id   = the id of the customer's first eligible order in this store (`created_at ASC, id ASC`).
//                   URLs and logs carry only this numeric id, never a phone, e-mail, or hash.
//   eligible      = real (not `test_order`), not redacted (`buyer_name <> REDACTED`, `buyer_phone <> REDACTED`,
//                   no `order_redaction` row), with a non-null `buyer_phone_key(buyer_phone)`.
//   paidIdr       = money the store really received across the customer's eligible orders:
//                   for each order with `paid_at IS NOT NULL`, buyer's bill (`payable_idr + buyer_fee_idr`,
//                   same definition as `collectedIn` on the dashboard) minus recorded refunds on that order
//                   (`order_seller_refund` for seller-owned orders, completed `refund` for platform-held).
//   segments      = a customer can match zero, one, or more segments simultaneously:
//                     - new:     1 order in total, placed in the last 30 WIB days (since `periodRange("30d", now).from`).
//                     - repeat:  2 or more completed orders.
//                     - risky:   at least 1 returned order or cancelled COD order, with no completed order after it
//                                (by order chronology `created_at ASC, id ASC`; the schema records no buyer-vs-seller
//                                cancel actor, so any cancelled COD order counts as the COD cancellation signal).
//                     - dormant: last order placed before 00:00 WIB 60 days ago (`startOfJakartaDay(now) - 60 days`).

export const CUSTOMERS_PAGE_SIZE = 25;
export const CUSTOMER_ORDERS_LIMIT = 50;
const DORMANT_DAYS = 60;

export const CUSTOMER_SEGMENTS = ["new", "repeat", "risky", "dormant"] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];

export const CUSTOMER_SEGMENT_INFO: Record<CustomerSegment, { label: string; description: string }> = {
  new: {
    label: "Baru",
    description: "Satu pesanan, dalam 30 hari terakhir.",
  },
  repeat: {
    label: "Langganan",
    description: "Dua pesanan selesai atau lebih.",
  },
  risky: {
    label: "Berisiko COD",
    description: "Pernah retur atau batal COD, dan belum ada pesanan selesai setelahnya.",
  },
  dormant: {
    label: "Tidak aktif",
    description: "Pesanan terakhir lebih dari 60 hari lalu.",
  },
};

export const CUSTOMER_SORTS = ["recent", "orders", "paid", "open"] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

const segmentSchema = z.enum(CUSTOMER_SEGMENTS);
const sortSchema = z.enum(CUSTOMER_SORTS);

export type CustomerListQuery = {
  q?: string | undefined;
  segment?: CustomerSegment | undefined;
  sort?: CustomerSort | undefined;
  /** Largest or newest first unless `asc`. */
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
};

export type CustomerRow = {
  /** Id of the customer's first eligible order in this store (never PII). */
  id: number;
  name: string;
  phone: string;
  email: string | null;
  area: string | null;
  orders: number;
  completed: number;
  returned: number;
  cancelled: number;
  /** Integer IDR: money the store really received across paid orders, minus recorded refunds. */
  paidIdr: number;
  /** The newest order, the one a repeat order starts from. */
  lastOrderId: number;
  /** Integer IDR: the bills of this customer's open orders that are not paid yet. */
  openIdr: number;
  firstOrderAt: Date;
  lastOrderAt: Date;
  segments: CustomerSegment[];
};

export type CustomerListResult = {
  customers: CustomerRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type CustomerCounts = {
  all: number;
  new: number;
  repeat: number;
  risky: number;
  dormant: number;
};

export type CustomerOrderRow = {
  /** The order that took its place (T-222); such an order counts nowhere in the figures. */
  replacedBy: number | null;
  id: number;
  status: OrderStatus;
  paymentMethod: "cod" | "manual_transfer" | "bank_transfer";
  /** Order total (`order.total`), integer IDR. */
  totalIdr: number;
  /** Buyer's bill (`payable_idr + buyer_fee_idr`), integer IDR. */
  billIdr: number;
  area: string | null;
  createdAt: Date;
  paidAt: Date | null;
  /** What was bought: the first line, and how many more there are. */
  item: string | null;
  moreItems: number;
};

export type CustomerDetail = {
  customer: CustomerRow;
  /** Newest first, at most `CUSTOMER_ORDERS_LIMIT` (50) orders. */
  orders: CustomerOrderRow[];
  /** Distinct non-null delivery area labels across this customer's orders, newest use first. */
  areas: string[];
};

/**
 * Single SQL expression matching `phoneLookupKey` semantics (`public.buyer_phone_key`, migration 0013).
 * Verified against `phoneLookupKey` across accepted spellings in `test/t166-customers.test.ts`.
 */
export const customerPhoneKeySql = (column: SQLWrapper): SQL<string | null> =>
  sql<string | null>`public.buyer_phone_key(${column})`;

type RawCustomerRow = {
  id: string | number;
  last_id: string | number;
  name: string;
  phone: string;
  email: string | null;
  area: string | null;
  orders: number;
  completed: number;
  returned: number;
  cancelled: number;
  paid_idr: string | number;
  open_idr: string | number;
  first_order_at: Date | string;
  last_order_at: Date | string;
  is_new: boolean;
  is_repeat: boolean;
  is_risky: boolean;
  is_dormant: boolean;
};

function mapCustomerRow(r: RawCustomerRow): CustomerRow {
  const segments: CustomerSegment[] = [];
  if (r.is_new) segments.push("new");
  if (r.is_repeat) segments.push("repeat");
  if (r.is_risky) segments.push("risky");
  if (r.is_dormant) segments.push("dormant");
  return {
    id: Number(r.id),
    lastOrderId: Number(r.last_id),
    name: r.name,
    phone: r.phone,
    email: r.email,
    area: r.area,
    orders: Number(r.orders),
    completed: Number(r.completed),
    returned: Number(r.returned),
    cancelled: Number(r.cancelled),
    paidIdr: Number(r.paid_idr),
    openIdr: Number(r.open_idr),
    firstOrderAt: r.first_order_at instanceof Date ? r.first_order_at : new Date(r.first_order_at),
    lastOrderAt: r.last_order_at instanceof Date ? r.last_order_at : new Date(r.last_order_at),
    segments,
  };
}

function segmentThresholds(now: Date): { newSinceIso: string; dormantBeforeIso: string } {
  const newSince = periodRange("30d", now).from;
  const dormantBefore = new Date(startOfJakartaDay(now).getTime() - DORMANT_DAYS * DAY_MS);
  return { newSinceIso: newSince.toISOString(), dormantBeforeIso: dormantBefore.toISOString() };
}

/**
 * Shared CTE that groups eligible orders of `storeId` by `buyer_phone_key(buyer_phone)`.
 * Optional `phoneKeyFilter` narrows the scan to a single customer in `getCustomer`.
 */
// lazy: grouping scans all eligible orders of the store on the fly; fine up to ~10k orders per store.
// Upgrade path: add an expression index on `(store_id, public.buyer_phone_key(buyer_phone))` or maintain a
// store-scoped customer projection updated on order, refund, and redaction transitions.
function customersCte(storeId: number, now: Date, phoneKeyFilter?: string): SQL {
  const { newSinceIso, dormantBeforeIso } = segmentThresholds(now);
  const phoneScope = phoneKeyFilter === undefined ? sql`` : sql`and ${customerPhoneKeySql(sql`o.buyer_phone`)} = ${phoneKeyFilter}`;
  return sql`
    with eligible as (
      select
        o.id,
        ${customerPhoneKeySql(sql`o.buyer_phone`)} as phone_key,
        o.buyer_name,
        o.buyer_phone,
        o.buyer_email,
        o.destination_area_label,
        o.status,
        o.payment_method,
        o.created_at,
        o.paid_at,
        ${isReplaced()} as replaced,
        coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as bill_idr,
        coalesce(sr.amount_idr, 0) + coalesce(pr.amount_idr, 0) as refunded_idr
      from ${order} o
      left join ${orderFinancials} f
        on f.store_id = o.store_id and f.order_id = o.id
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
      where o.store_id = ${storeId}
        and not o.test_order
        and o.buyer_phone <> ${REDACTED}
        and o.buyer_name <> ${REDACTED}
        and ${customerPhoneKeySql(sql`o.buyer_phone`)} is not null
        and not exists (
          select 1 from ${orderRedaction} r
          where r.store_id = o.store_id and r.order_id = o.id
        )
        ${phoneScope}
    ),
    ranked as (
      select
        e.*,
        row_number() over (partition by e.phone_key order by e.created_at asc, e.id asc) as seq_asc,
        row_number() over (partition by e.phone_key order by e.created_at desc, e.id desc) as seq_desc
      from eligible e
    ),
    customers as (
      select
        max(id) filter (where seq_asc = 1)::bigint as id,
        max(id) filter (where seq_desc = 1)::bigint as last_id,
        phone_key,
        max(buyer_name) filter (where seq_desc = 1) as name,
        max(buyer_phone) filter (where seq_desc = 1) as phone,
        max(buyer_email) filter (where seq_desc = 1) as email,
        max(destination_area_label) filter (where seq_desc = 1) as area,
        count(*) filter (where not replaced)::int as orders,
        count(*) filter (where status = 'completed')::int as completed,
        count(*) filter (where status = 'returned')::int as returned,
        count(*) filter (where status = 'cancelled' and not replaced)::int as cancelled,
        coalesce(sum(case when paid_at is not null then bill_idr - refunded_idr else 0 end), 0)::bigint as paid_idr,
        coalesce(sum(bill_idr) filter (where paid_at is null and status not in ('cancelled', 'returned')), 0)::bigint as open_idr,
        min(created_at) as first_order_at,
        max(created_at) as last_order_at,
        (count(*) filter (where not replaced) = 1 and min(created_at) >= ${newSinceIso}::timestamptz) as is_new,
        (count(*) filter (where status = 'completed') >= 2) as is_repeat,
        (
          max(seq_asc) filter (where status = 'returned' or (payment_method = 'cod' and status = 'cancelled' and not replaced)) is not null
          and coalesce(max(seq_asc) filter (where status = 'completed'), 0)
            < max(seq_asc) filter (where status = 'returned' or (payment_method = 'cod' and status = 'cancelled' and not replaced))
        ) as is_risky,
        (max(created_at) < ${dormantBeforeIso}::timestamptz) as is_dormant
      from ranked
      group by phone_key
      having count(*) filter (where not replaced) > 0
    )`;
}

function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Normalize a partial phone search (at least 3 digits) to match against `phone_key` regardless of prefix or separators. */
function partialPhonePattern(raw: string): string | null {
  if (!/^[+0-9 \t().-]+$/.test(raw)) return null;
  const trimmed = raw.replace(/^[ \t]+|[ \t]+$/g, "");
  const plus = trimmed.startsWith("+");
  const body = plus ? trimmed.slice(1) : trimmed;
  if (body.includes("+")) return null;
  const digits = body.replace(/[ \t().-]/g, "");
  if (digits.length < 3 || !/^[0-9]+$/.test(digits)) return null;
  let norm = digits;
  if (plus) norm = digits;
  else if (digits.startsWith("00")) norm = digits.slice(2);
  else if (digits.startsWith("0")) norm = `62${digits.slice(1)}`;
  if (norm.startsWith("620")) norm = `62${norm.slice(3)}`;
  return norm.length >= 3 ? `%${norm}%` : null;
}

function searchFilter(rawQ: string): SQL {
  const pattern = `%${escapeLike(rawQ)}%`;
  const exactKey = phoneLookupKey(rawQ);
  const phonePattern = exactKey !== null ? `%${exactKey}%` : partialPhonePattern(rawQ);
  const phoneCond = phonePattern !== null
    ? sql`c.phone_key like ${phonePattern} escape '\\'`
    : sql`false`;
  return sql`(c.name ilike ${pattern} escape '\\' or coalesce(c.email, '') ilike ${pattern} escape '\\' or c.phone ilike ${pattern} escape '\\' or ${phoneCond})`;
}

function segmentFilter(segment: CustomerSegment): SQL {
  if (segment === "new") return sql`c.is_new`;
  if (segment === "repeat") return sql`c.is_repeat`;
  if (segment === "risky") return sql`c.is_risky`;
  return sql`c.is_dormant`;
}

const SORT_COLUMN: Record<CustomerSort, string> = { recent: "last_order_at", orders: "orders", paid: "paid_idr", open: "open_idr" };
const orderByClause = (sort: CustomerSort, dir: "asc" | "desc"): SQL => sql.raw(`filtered.${SORT_COLUMN[sort]} ${dir === "asc" ? "asc" : "desc"}, filtered.last_order_at desc, filtered.id desc`);

function listFilter(rawQ: string | undefined, segment: CustomerSegment | undefined): SQL {
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  return sql.join([sql`true`, ...(q ? [searchFilter(q)] : []), ...(segment ? [segmentFilter(segment)] : [])], sql` and `);
}

export async function listCustomers(
  scope: SellerScope,
  opts: CustomerListQuery = {},
  now: Date = new Date(),
): Promise<CustomerListResult> {
  requireCap(scope, "orders.read");
  const segment = opts.segment !== undefined ? segmentSchema.parse(opts.segment) : undefined;
  const sort = opts.sort !== undefined ? sortSchema.parse(opts.sort) : "recent";
  const page = typeof opts.page === "number" && Number.isInteger(opts.page) && opts.page >= 1 ? opts.page : 1;
  const offset = (page - 1) * CUSTOMERS_PAGE_SIZE;
  const whereClause = listFilter(opts.q, segment);

  return inStore(scope, async ({ exec, storeId }) => {
    const rows = (await exec.execute(sql`
      ${customersCte(storeId, now)},
      filtered as (
        select * from customers c where ${whereClause}
      ),
      paged as (
        select *, row_number() over (order by ${orderByClause(sort, opts.dir ?? "desc")}) as rn
        from filtered
        order by ${orderByClause(sort, opts.dir ?? "desc")}
        limit ${CUSTOMERS_PAGE_SIZE} offset ${offset}
      )
      select
        (select count(*)::int from filtered) as total,
        p.id, p.last_id, p.name, p.phone, p.email, p.area,
        p.orders, p.completed, p.returned, p.cancelled,
        p.paid_idr, p.open_idr, p.first_order_at, p.last_order_at,
        p.is_new, p.is_repeat, p.is_risky, p.is_dormant
      from (select 1) _
      left join paged p on true
      order by p.rn asc nulls last
    `)) as unknown as (Partial<RawCustomerRow> & { total: number })[];

    const total = Number(rows[0]?.total ?? 0);
    const customers = rows
      .filter((r): r is RawCustomerRow & { total: number } => r.id !== null && r.id !== undefined)
      .map(mapCustomerRow);
    return {
      customers,
      total,
      page,
      pageSize: CUSTOMERS_PAGE_SIZE,
      totalPages: Math.ceil(total / CUSTOMERS_PAGE_SIZE),
    };
  });
}

/** The first `limit` customers of the list `opts` describes (its page plays no part), in its order. For `customersCsv`, which asks for the second factor and writes the audit entry. */
export async function firstCustomers(scope: SellerScope, opts: Omit<CustomerListQuery, "page">, limit: number, now: Date = new Date()): Promise<CustomerRow[]> {
  requireCap(scope, "orders.read");
  const where = listFilter(opts.q, segmentSchema.optional().parse(opts.segment));
  const by = orderByClause(sortSchema.optional().parse(opts.sort) ?? "recent", opts.dir ?? "desc");
  return inStore(scope, async ({ exec, storeId }) => {
    const rows = (await exec.execute(sql`
      ${customersCte(storeId, now)},
      filtered as (
        select * from customers c where ${where}
      )
      select * from filtered order by ${by} limit ${limit}
    `)) as unknown as RawCustomerRow[];
    return rows.map(mapCustomerRow);
  });
}

/** The customers before and after this one in the list `opts` describes (its page plays no part); both null for a customer that list does not hold. */
export async function customerNeighbours(scope: SellerScope, id: number, opts: Omit<CustomerListQuery, "page"> = {}, now: Date = new Date()): Promise<{ previous: number | null; next: number | null }> {
  requireCap(scope, "orders.read");
  const where = listFilter(opts.q, segmentSchema.optional().parse(opts.segment));
  const by = orderByClause(sortSchema.optional().parse(opts.sort) ?? "recent", opts.dir ?? "desc");
  return inStore(scope, async ({ exec, storeId }) => {
    const [row] = (await exec.execute(sql`
      ${customersCte(storeId, now)},
      filtered as (
        select * from customers c where ${where}
      ),
      placed as (
        select id, lag(id) over (order by ${by}) as previous, lead(id) over (order by ${by}) as next from filtered
      )
      select previous, next from placed where id = ${id}
    `)) as unknown as [{ previous: string | number | null; next: string | number | null } | undefined];
    return { previous: row?.previous ? Number(row.previous) : null, next: row?.next ? Number(row.next) : null };
  });
}

export async function customerCounts(scope: SellerScope, now: Date = new Date()): Promise<CustomerCounts> {
  requireCap(scope, "orders.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const [row] = (await exec.execute(sql`
      ${customersCte(storeId, now)}
      select
        count(*)::int as all,
        count(*) filter (where is_new)::int as new,
        count(*) filter (where is_repeat)::int as repeat,
        count(*) filter (where is_risky)::int as risky,
        count(*) filter (where is_dormant)::int as dormant
      from customers
    `)) as unknown as [CustomerCounts | undefined];
    return {
      all: Number(row?.all ?? 0),
      new: Number(row?.new ?? 0),
      repeat: Number(row?.repeat ?? 0),
      risky: Number(row?.risky ?? 0),
      dormant: Number(row?.dormant ?? 0),
    };
  });
}

/** The canonical phone key of one eligible order, or null (unknown, another store's, a test order, or erased). */
async function orderPhoneKey(exec: Executor, storeId: number, orderId: number): Promise<string | null> {
  const [seed] = (await exec.execute(sql`
    select ${customerPhoneKeySql(sql`o.buyer_phone`)} as phone_key
    from ${order} o
    where o.store_id = ${storeId}
      and o.id = ${orderId}
      and not o.test_order
      and o.buyer_phone <> ${REDACTED}
      and o.buyer_name <> ${REDACTED}
      and not exists (
        select 1 from ${orderRedaction} r
        where r.store_id = o.store_id and r.order_id = o.id
      )
  `)) as unknown as [{ phone_key: string | null } | undefined];
  return seed?.phone_key ?? null;
}

/** The customer an order belongs to (the id `getCustomer` takes), or null when the order counts for none. */
export async function customerIdOfOrder(scope: SellerScope, orderId: number): Promise<number | null> {
  requireCap(scope, "orders.read");
  return inStore(scope, async ({ exec, storeId }) => {
    const phoneKey = await orderPhoneKey(exec, storeId, orderId);
    if (!phoneKey) return null;
    const [row] = (await exec.execute(sql`${customersCte(storeId, new Date(), phoneKey)} select id from customers`)) as unknown as [{ id: string | number } | undefined];
    return row ? Number(row.id) : null;
  });
}

export async function getCustomer(
  scope: SellerScope,
  id: number,
  now: Date = new Date(),
): Promise<CustomerDetail | null> {
  requireCap(scope, "orders.read");
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return inStore(scope, async ({ exec, storeId }) => {
    const phoneKey = await orderPhoneKey(exec, storeId, id);
    if (!phoneKey) return null;

    const [summaryRows, orderRows, areaRows] = await Promise.all([
      exec.execute(sql`
        ${customersCte(storeId, now, phoneKey)}
        select
          id, last_id, name, phone, email, area,
          orders, completed, returned, cancelled,
          paid_idr, open_idr, first_order_at, last_order_at,
          is_new, is_repeat, is_risky, is_dormant
        from customers
      `) as unknown as Promise<RawCustomerRow[]>,
      exec.execute(sql`
        select
          o.id,
          o.status,
          o.payment_method,
          o.total as total_idr,
          coalesce(f.payable_idr + f.buyer_fee_idr, o.total) as bill_idr,
          o.destination_area_label as area,
          o.created_at,
          o.paid_at,
          ${replacedBy()} as replaced_by,
          l.titles
        from ${order} o
        left join ${orderFinancials} f
          on f.store_id = o.store_id and f.order_id = o.id
        left join lateral (
          select array_agg(ol.product_title order by ol.variant_id) as titles from ${orderLine} ol where ol.store_id = o.store_id and ol.order_id = o.id
        ) l on true
        where o.store_id = ${storeId}
          and not o.test_order
          and o.buyer_phone <> ${REDACTED}
          and o.buyer_name <> ${REDACTED}
          and ${customerPhoneKeySql(sql`o.buyer_phone`)} = ${phoneKey}
          and not exists (
            select 1 from ${orderRedaction} r
            where r.store_id = o.store_id and r.order_id = o.id
          )
        order by o.created_at desc, o.id desc
        limit ${CUSTOMER_ORDERS_LIMIT}
      `) as unknown as Promise<{
        id: string | number;
        status: OrderStatus;
        payment_method: "cod" | "manual_transfer" | "bank_transfer";
        total_idr: string | number;
        bill_idr: string | number;
        area: string | null;
        created_at: Date | string;
        paid_at: Date | string | null;
        replaced_by: string | number | null;
        titles: string[] | null;
      }[]>,
      exec.execute(sql`
        select o.destination_area_label as area
        from ${order} o
        where o.store_id = ${storeId}
          and not o.test_order
          and o.buyer_phone <> ${REDACTED}
          and o.buyer_name <> ${REDACTED}
          and ${customerPhoneKeySql(sql`o.buyer_phone`)} = ${phoneKey}
          and o.destination_area_label is not null
          and not exists (
            select 1 from ${orderRedaction} r
            where r.store_id = o.store_id and r.order_id = o.id
          )
        group by o.destination_area_label
        order by max(o.created_at) desc, max(o.id) desc
      `) as unknown as Promise<{ area: string }[]>,
    ]);

    const summary = summaryRows[0];
    if (!summary || Number(summary.id) !== id) return null;

    return {
      customer: mapCustomerRow(summary),
      orders: orderRows.map((r) => ({
        id: Number(r.id),
        status: r.status,
        replacedBy: r.replaced_by === null ? null : Number(r.replaced_by),
        paymentMethod: r.payment_method,
        totalIdr: Number(r.total_idr),
        billIdr: Number(r.bill_idr),
        area: r.area,
        createdAt: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
        paidAt: r.paid_at === null ? null : r.paid_at instanceof Date ? r.paid_at : new Date(r.paid_at),
        item: r.titles?.[0] ?? null,
        moreItems: Math.max((r.titles?.length ?? 0) - 1, 0),
      })),
      areas: areaRows.map((a) => a.area),
    };
  });
}
