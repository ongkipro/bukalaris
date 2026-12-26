import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { order, orderLine } from "../../schema.ts";
import { periodRange } from "./dashboard.ts";

// The one rule for "habis" and the one for "menipis" (C30, F-14): the product list, the stock page and the seller home all read these.

/** "Menipis" starts at this many pieces, however slowly they sell. */
export const LOW_STOCK_LIMIT = 5;
/** ... or when the stock lasts at most this many days at the pace of the last 30 days. */
export const LOW_STOCK_DAYS = 14;

/** What the rules look at: one variant, or a product with its variants added up (tracked = none of them is unlimited). */
type Shelf = { tracked: SQLWrapper; stock: SQLWrapper; status: SQLWrapper };
/** A hidden variant is not for sale, so it is never "habis" or "menipis": hiding it is what a seller does with a size that is not made any more. */
export const shelfStatus = (status: SQLWrapper, hidden: SQLWrapper): SQL => sql`(case when ${hidden} then 'hidden' else ${status} end)`;
/** Habis: tracked stock of an active product that is used up. */
export const soldOutSql = (s: Shelf): SQL => sql`(${s.tracked} and ${s.stock} = 0 and ${s.status} = 'active')`;
/** Menipis: tracked stock of an active product that is nearly used up; sold out is not "menipis". */
export const runningLowSql = (s: Shelf & { cover: SQLWrapper }): SQL => sql`(${s.tracked} and ${s.stock} > 0 and ${s.status} = 'active' and (${s.stock} <= ${LOW_STOCK_LIMIT} or ${s.cover} <= ${LOW_STOCK_DAYS}))`;

/** Pieces per variant (`variant_id`, `units`) in counted orders (no test order, none cancelled) of the last 30 days. */
export function soldSql(storeId: number, now: Date): SQL {
  const { from, to } = periodRange("30d", now);
  return sql`(select l.variant_id, sum(l.quantity)::int as units from ${order} o join ${orderLine} l on l.store_id = o.store_id and l.order_id = o.id
    where o.store_id = ${storeId} and not o.test_order and o.status <> 'cancelled' and o.created_at >= ${from.toISOString()}::timestamptz and o.created_at < ${to.toISOString()}::timestamptz group by l.variant_id)`;
}
/** Whole days the stock lasts at that pace; null without sales or with unlimited stock. */
export const coverSql = (s: Pick<Shelf, "tracked" | "stock">, units: SQLWrapper): SQL => sql`(case when ${s.tracked} then floor(${s.stock} * 30.0 / nullif(${units}, 0)) end)`;
