import { sql, type SQL } from "drizzle-orm";
import type { OrderStatus } from "../../schema.ts";

// T-222 "Ubah pesanan": the seller changes an order nobody confirmed, paid or booked yet. The old one is ended and a new one takes its place in one transaction
// (`placeOrder`), and `order.replaces_order_id` of the new one names the old one. A replaced order is `cancelled`, but no sale was lost and no buyer backed out:
// every figure that counts orders or cancellations leaves it out with the rule below.

/** The statuses an order can still be replaced from; a transfer also has no proof that waits to be checked. */
export const REPLACEABLE: readonly OrderStatus[] = ["awaiting_confirmation", "on_hold", "awaiting_payment"];

/** `o`: the name the order has in the query. Written out, because drizzle drops the table name in a select from one table. */
const link = (o: "o" | '"order"') => `public."order" rep where rep.store_id = ${o}.store_id and rep.replaces_order_id = ${o}.id`;
/** Whether another order took the place of this one. */
export const isReplaced = (o: "o" | '"order"' = "o"): SQL<boolean> => sql.raw(`exists (select 1 from ${link(o)})`) as SQL<boolean>;
/** The number of the order that took its place, or null. */
export const replacedBy = (o: "o" | '"order"' = "o"): SQL<number | null> => sql.raw(`(select rep.id from ${link(o)})`).mapWith((v: string | number | null) => (v === null ? null : Number(v))) as SQL<number | null>;
