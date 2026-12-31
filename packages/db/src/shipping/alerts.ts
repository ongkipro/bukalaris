import { and, eq, inArray, notLike, sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { DEMO_STORE_SLUGS } from "../ops/console-figures.ts";
import { enqueue, registerHandler } from "../ops/jobs/jobs.ts";
import { ownerEmails } from "../ops/jobs/notify.ts";
import type { ShipmentAlert } from "../ops/jobs/schema-notify.ts";
import { surfaceOriginsFromEnv } from "../platform/host.ts";
import { dbMailer } from "../platform/accounts.ts";
import { withStore } from "../platform/tenant.ts";
import { job, order, orderNotification, shipment, store } from "../schema.ts";
import { bookingUncertain, cancelPending, RELEASED_MESSAGE } from "./fulfillment.ts";
import { PAID_WAITING_MESSAGE, parcelStateOf, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE } from "./parcel-state.ts";

// T-205 (N-02): the owners hear about a courier booking that did not work and a parcel that is stuck or comes back. A change of state queues one job for ten
// minutes later; the first job that runs tells every waiting order of the store in ONE mail and the others then find nothing left to tell. So a sync that
// moves hundreds of parcels makes one mail, and a store gets at most one per ten minutes. `order_notification` holds what was told: once per order, state and owner.

export const SHIPMENT_ALERT = "shipment.alert";
const ALERT_DELAY_MS = 10 * 60_000;
const NAMED_MAX = 10;

type State = Pick<typeof shipment.$inferSelect, "status" | "lastError" | "providerStatus" | "providerOrderId">;
const COMES_BY_ITSELF: readonly (string | null)[] = [PAID_WAITING_MESSAGE, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE];

/** What the owners should hear about a shipment as it stands, or null: also null for what the store did itself (a released booking, a cancellation in doubt). */
export function shipmentAlertOf(s: State): ShipmentAlert | null {
  switch (s.status) {
    case "failed": return s.lastError?.startsWith(RELEASED_MESSAGE) ? null : bookingUncertain(s) ? "booking_unknown" : "booking_failed";
    case "unknown": return cancelPending(s) ? null : "booking_unknown";
    case "awaiting_balance": return COMES_BY_ITSELF.includes(s.lastError) ? null : "awaiting_balance";
    case "problem": return "parcel_problem";
    case "returned": return "returned";
    case "in_transit": return parcelStateOf(s.providerStatus) === "returning" ? "returning" : null;
    default: return null;
  }
}

/** In the transaction of the change; does nothing unless the shipment came into another state worth a mail. */
export async function queueShipmentAlert(tx: Executor, before: State & { storeId: number; orderId: number }, patch: Partial<State>): Promise<void> {
  const now = shipmentAlertOf({ ...before, ...patch });
  if (!now || now === shipmentAlertOf(before)) return;
  await enqueue(tx, { kind: SHIPMENT_ALERT, storeId: before.storeId, key: `alert:${before.orderId}:${now}:${Date.now()}`, payload: { orderId: before.orderId }, runAt: new Date(Date.now() + ALERT_DELAY_MS) });
}

/** The words for one order, and what the store does next. Never the courier's own text: it can hold the buyer's data. */
const ALERT_TEXT: Record<ShipmentAlert, { title: string; next: string }> = {
  booking_failed: { title: "booking kurir gagal", next: "Belum ada resi. Lihat alasannya, lalu coba lagi." },
  booking_unknown: { title: "hasil booking kurir belum pasti", next: "Jangan booking ulang dulu. Ikuti petunjuk di halaman pesanan supaya resinya tidak terbit dua kali." },
  awaiting_balance: { title: "order kurir belum dibayar", next: "Cek saldo akun kurirmu, lalu klik Coba lagi." },
  parcel_problem: { title: "paket bermasalah", next: "Cek status kurirnya dan hubungi pembeli kalau perlu." },
  returning: { title: "paket sedang kembali ke toko", next: "Hubungi pembeli untuk mencari tahu sebabnya." },
  returned: { title: "paket sudah dikembalikan ke toko", next: "Cek barangnya, lalu catat kondisinya di pesanan." },
};

export function shipmentAlertMail(storeName: string, orders: readonly { orderId: number; alert: ShipmentAlert }[]): { subject: string; text: string } {
  const origin = surfaceOriginsFromEnv(process.env).appOrigin;
  const more = orders.length - NAMED_MAX;
  const [first] = orders;
  return {
    subject: `[${storeName}] ${orders.length === 1 ? `Pesanan #${first!.orderId}: ${ALERT_TEXT[first!.alert].title}` : `${orders.length} pengiriman perlu dicek`}`,
    text: [
      `Ada pengiriman yang perlu dicek di toko ${storeName}.`,
      ...orders.slice(0, NAMED_MAX).flatMap((o) => ["", `Pesanan #${o.orderId}: ${ALERT_TEXT[o.alert].title}. ${ALERT_TEXT[o.alert].next}`, `${origin}/seller/orders/${o.orderId}#shipment`]),
      ...(more > 0 ? ["", `Dan ${more} pesanan lain. Lihat semuanya: ${origin}/seller/orders`] : []),
    ].join("\n"),
  };
}

registerHandler(SHIPMENT_ALERT, async ({ db }, j) => {
  await withStore(db, j.storeId, async (tx) => {
    const [s] = await tx.select({ name: store.name }).from(store).where(and(eq(store.id, j.storeId), notLike(store.slug, DEMO_STORE_SLUGS)));
    if (!s) return;
    const waiting = tx.select({ id: sql<number>`(${job.payload} ->> 'orderId')::bigint` }).from(job).where(and(eq(job.kind, SHIPMENT_ALERT), eq(job.storeId, j.storeId), inArray(job.status, ["pending", "running"])));
    const rows = await tx.select({ orderId: shipment.orderId, orderStatus: order.status, status: shipment.status, lastError: shipment.lastError, providerStatus: shipment.providerStatus, providerOrderId: shipment.providerOrderId })
      .from(shipment).innerJoin(order, and(eq(order.storeId, shipment.storeId), eq(order.id, shipment.orderId)))
      .where(and(eq(shipment.storeId, j.storeId), eq(order.testOrder, false), inArray(shipment.orderId, waiting))).orderBy(shipment.orderId);
    const due = rows.flatMap((r) => {
      const alert = shipmentAlertOf(r); // as it stands now: what was solved in the meantime is not told
      return alert && r.orderStatus !== "cancelled" ? [{ orderId: r.orderId, alert }] : [];
    });
    const owners = await ownerEmails(tx, j.storeId);
    if (due.length === 0 || owners.length === 0) return;
    // The unique key decides what is new; a second worker waits here for the first one's commit. Ordered, so two of them cannot deadlock.
    const fresh = await tx.insert(orderNotification).values(due.flatMap((d) => owners.map((toEmail) => ({ storeId: j.storeId, orderId: d.orderId, event: d.alert, recipient: "seller" as const, toEmail }))))
      .onConflictDoNothing().returning({ orderId: orderNotification.orderId, toEmail: orderNotification.toEmail });
    // Each owner by what is new to them: one who joined later does not make the others read it twice.
    for (const to of new Set(owners)) {
      const told = due.filter((d) => fresh.some((f) => f.orderId === d.orderId && f.toEmail === to));
      if (told.length > 0) await dbMailer(tx).send({ to, ...shipmentAlertMail(s.name, told) });
    }
  });
}, { replaySafe: true });
