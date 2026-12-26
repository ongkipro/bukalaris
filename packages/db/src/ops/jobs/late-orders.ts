import { and, eq, notLike, sql } from "drizzle-orm";
import { z } from "zod";
import { billingAccess } from "../../billing/access.ts";
import type { Db } from "../../client.ts";
import { surfaceOriginsFromEnv } from "../../platform/host.ts";
import { withStore } from "../../platform/tenant.ts";
import { job, order, orderFinancials, store } from "../../schema.ts";
import { hasBill } from "../../seller/commerce/search.ts";
import { LATE_HOURS, lateBy, VERY_LATE_HOURS, WAITING_SINCE, type LateHours } from "../../seller/commerce/waiting.ts";
import { DEMO_STORE_SLUGS } from "../console-figures.ts";
import { enqueue, markDispatched, registerHandler, registerPlatformHandler } from "./jobs.ts";
import { registerReconciler } from "./manage.ts";
import { notifyOwners } from "./notify.ts";
import { periodKey, registerSchedule } from "./scheduler.ts";

// T-201: one mail to the store owners when orders have waited 48 hours for the store, and a more urgent one at 72 (`lateBy`). The hourly sweep queues one
// job per store and level, and none while an earlier one waits or was sent that day, so a store gets at most one mail per level a day. A job that ended without a mail is followed by another at the next hour. The job names the orders that caused it and, once its mail
// went out, no later job of the level is caused by them again: these rows are the only record, there is no table. The mail itself counts every order late at that moment.

export const ORDER_LATE_SWEEP = "order.late_sweep";
export const ORDER_LATE = "order.late";
/**
 * An order causes a mail only this long after it passed the level: the first run on a store with old orders stays quiet about them, and so does the sweep
 * after a long stop. A `job` retention period shorter than this would let one order cause a second mail (`retentionMinimum` refuses it).
 */
export const WINDOW_HOURS = 72;
/** Keeps the payload under its 4096 bytes; the rest cause the mail of the next day. */
const ORDERS_MAX = 200;
const NAMED_MAX = 10;

/** Stores whose owners get mails from the platform: not suspended, not a demo. */
export const alertable = and(eq(store.status, "active"), notLike(store.slug, DEMO_STORE_SLUGS))!;

/** Queue the mails that are due. `now` names the day; how long an order waits is read by the database's clock. */
export async function sweepLateOrders(db: Db, now: Date = new Date()): Promise<number> {
  let queued = 0;
  const day = periodKey("day", now);
  for (const level of [LATE_HOURS, VERY_LATE_HOURS] as const) {
    const due = (await db.execute(sql`
      select ${order.storeId} as store_id, array_agg(${order.id} order by ${order.id}) as orders
        from ${order} join ${store} on ${store.id} = ${order.storeId}
       where ${alertable} and ${order.status} in ('awaiting_payment', 'awaiting_confirmation', 'on_hold', 'placed', 'processing')
         and ${lateBy(level)} and ${WAITING_SINCE} > now() - ${level + WINDOW_HOURS}::int * interval '1 hour'
         ${level === LATE_HOURS ? sql`and not ${lateBy(VERY_LATE_HOURS)}` : sql``}
         and (${order.storeId}, ${order.id}) not in (
           select j.store_id, e.id::bigint from ${job} j, jsonb_array_elements_text(j.payload -> 'orders') e(id) where j.kind = ${ORDER_LATE} and j.payload ->> 'level' = ${String(level)}
              and (j.status in ('pending', 'running') or j.dispatched_at is not null))
         and ${order.storeId} not in (
           select j.store_id from ${job} j where j.kind = ${ORDER_LATE} and j.payload ->> 'level' = ${String(level)}
              and (j.status in ('pending', 'running') or to_char(j.dispatched_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') = ${day}))
       group by ${order.storeId} order by ${order.storeId}`)) as unknown as { store_id: string; orders: (string | number)[] }[];
    for (const d of due) {
      const storeId = Number(d.store_id);
      const { created } = await enqueue(db, { kind: ORDER_LATE, storeId, key: `late:${storeId}:${level}:${periodKey("hour", now)}`, payload: { level, orders: d.orders.slice(0, ORDERS_MAX).map(Number) } });
      if (created) queued++;
    }
  }
  return queued;
}

/** Numbers and times only, never a word about the buyer. `writable` false: the subscription lapsed, so nothing can be handled before it is extended (as the bar in Seller Admin says). */
export function lateMail(level: LateHours, storeName: string, orders: readonly { id: number; hours: number }[], writable: boolean): { subject: string; text: string } {
  const urgent = level === VERY_LATE_HOURS;
  const waits = `${orders.length} pesanan menunggu lebih dari ${level / 24} hari`;
  const more = orders.length - NAMED_MAX;
  const origin = surfaceOriginsFromEnv(process.env).appOrigin;
  const ask = !writable ? "Langganan tokomu sudah berakhir. Perpanjang dulu supaya pesanan ini bisa diproses." : urgent ? "Proses sekarang, pembelimu sudah lama menunggu." : "Yuk diproses hari ini.";
  return {
    subject: `[${storeName}] ${urgent ? "PENTING: " : ""}${waits}`,
    text: [
      `${waits} di toko ${storeName}. ${ask}`,
      "",
      ...orders.slice(0, NAMED_MAX).map((o) => `- #${o.id}, ${Math.floor(o.hours / 24)} hari`),
      ...(more > 0 ? [`- dan ${more} pesanan lain`] : []),
      "",
      ...(writable ? [] : [`Perpanjang langganan: ${origin}/seller/billing`]),
      `Lihat pesanannya: ${origin}/seller/orders?telat=${level}&sort=oldest`,
      ...(urgent ? ["", "Memproses pesanan adalah tanggung jawab toko."] : []),
    ].join("\n"),
  };
}

const latePayload = z.object({ level: z.union([z.literal(LATE_HOURS), z.literal(VERY_LATE_HOURS)]), orders: z.array(z.number().int().positive()) });
registerHandler(ORDER_LATE, async ({ db }, j) => {
  const { level, orders: cause } = latePayload.parse(j.payload);
  await withStore(db, j.storeId, async (tx) => {
    const [s] = await tx.select({ name: store.name }).from(store).where(and(eq(store.id, j.storeId), alertable));
    if (!s) return; // suspended since
    const since = sql<number>`extract(epoch from now() - ${WAITING_SINCE}) / 3600`.mapWith(Number);
    // The join keeps the table names in the rule (see `getOrder`).
    const late = await tx.select({ id: order.id, hours: since }).from(order).leftJoin(orderFinancials, hasBill).where(and(eq(order.storeId, j.storeId), lateBy(level))).orderBy(WAITING_SINCE, order.id);
    // Handled in the meantime, or old enough for the stronger mail, which then tells it.
    if (!late.some((o) => cause.includes(o.id) && (level === VERY_LATE_HOURS || o.hours < VERY_LATE_HOURS))) return;
    // Committed with the mails: from here a crash leaves the job `unknown`, never queued again, and a worker that lost the job stops here.
    await markDispatched(tx, j);
    const { subject, text } = lateMail(level, s.name, late, (await billingAccess({ exec: tx, storeId: j.storeId })).writable);
    await notifyOwners(tx, j.storeId, subject, text);
  });
});
/** `unknown` means the transaction with the mails committed and only the end of the job was lost. */
registerReconciler(ORDER_LATE, async () => "done");

registerPlatformHandler(ORDER_LATE_SWEEP, async ({ db }) => { await sweepLateOrders(db); }, { replaySafe: true });
registerSchedule({ kind: ORDER_LATE_SWEEP, period: "hour", catchUp: 0 });
