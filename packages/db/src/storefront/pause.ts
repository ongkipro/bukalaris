import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { jakartaDate } from "../billing/period.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { auditLog, store } from "../schema.ts";
import { lockProduct } from "../seller/commerce/catalog.ts";
import { STORE_BUSY } from "./content.ts";

// R-05: the holiday pause. The store stays readable and existing orders go on; buyers cannot place a new order (`placeOrder`). No job opens the store
// again: whether it is closed is asked of the database clock on every read, so it opens at 00.00 WIB after the last closed day.

export const PAUSE_MAX_DAYS = 90;
export const PAUSE_MESSAGE_MAX = 160;

/** `closedUntil`: the last closed WIB day (`YYYY-MM-DD`) while the store is paused, else null. The message only ever comes with it. */
const paused = sql`${store.closedUntil} >= (clock_timestamp() at time zone 'Asia/Jakarta')::date`;
export const pauseColumns = {
  closedUntil: sql<string | null>`case when ${paused} then ${store.closedUntil}::text end`,
  closedMessage: sql<string | null>`case when ${paused} then ${store.closedMessage} end`,
};

const nextDay = (day: string, days = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The first day a paused store takes orders again. */
export const reopensOn = (closedUntil: string) => nextDay(closedUntil);
const longDay = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" });
/** The buyer's refusal. The seller's message stays out of it: the text is sealed into `?error=`, which is not bound to its page (D-53). */
export const storeClosed = (closedUntil: string) =>
  new DomainError("store_closed", `Toko sedang tutup sampai ${longDay.format(new Date(closedUntil))}. Kamu bisa pesan lagi mulai ${longDay.format(new Date(reopensOn(closedUntil)))}.`);

const pauseInput = z.strictObject({
  until: z.iso.date("Isi tanggal terakhir toko tutup."),
  message: z.string().transform((s) => s.trim().replace(/\s+/g, " ")).refine((s) => s.length <= PAUSE_MESSAGE_MAX, `Pesan maksimal ${PAUSE_MESSAGE_MAX} karakter.`).transform((s) => s || null),
});

/** Close the store through the day `until`, or change a pause that runs. */
export async function pauseStore(scope: SellerScope, raw: unknown, now = new Date()): Promise<void> {
  requireCap(scope, "settings.manage");
  const { until, message } = pauseInput.parse(raw);
  const today = jakartaDate(now);
  if (until < today || until > nextDay(today, PAUSE_MAX_DAYS)) throw new DomainError("pause_window", `Pilih tanggal dari hari ini sampai ${PAUSE_MAX_DAYS} hari ke depan.`);
  await save(scope, { closedUntil: until, closedMessage: message });
}
export async function reopenStore(scope: SellerScope): Promise<void> {
  requireCap(scope, "settings.manage");
  await save(scope, { closedUntil: null, closedMessage: null });
}
/** An order holds the store row shared until it commits, so a pause and an order are decided one after the other; the wait is bounded (`STORE_BUSY`). */
const save = (scope: SellerScope, set: { closedUntil: string | null; closedMessage: string | null }) =>
  inStore(scope, async ({ exec: tx }) => {
    await lockProduct(tx, () => tx.update(store).set(set).where(eq(store.id, scope.storeId)), STORE_BUSY);
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: set.closedUntil ? `store.pause:${set.closedUntil}` : "store.reopen" });
  });

/** The last closed day while the store is paused, for the line on every page of Seller Admin. */
export const pausedUntil = (scope: SellerScope): Promise<string | null> =>
  inStore(scope, async ({ exec }) => (await exec.select({ until: pauseColumns.closedUntil }).from(store).where(eq(store.id, scope.storeId)))[0]?.until ?? null);
