import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { orderMoneyMode } from "../../ledger/boundary.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderOwnWaybillEnd, orderReturnLine, orderStatusHistory, OWN_WAYBILL_OUTCOMES, shipment, stockAdjustment, variant } from "../../schema.ts";
import { applyProviderTransition, wibDay } from "./orders.ts";

// T-193: the owner ends an order shipped with an own waybill. T-194: the goods of a returned order are looked at before they are sold again.

type Booking = Pick<typeof shipment.$inferSelect, "status" | "providerOrderId" | "trackingNumber">;
/**
 * Whether a booking on the courier account gives this parcel its status. One that ended, or that never reached the courier, does not, unless the order
 * still carries its waybill. `order_own_waybill_end_guard` asks the same question in the database.
 */
export const courierReports = (waybill: string | null, s: Booking | null | undefined): boolean =>
  !!s && (s.trackingNumber === waybill || !(s.status === "cancelled" || s.status === "failed" || (s.status === "awaiting_account" && s.providerOrderId === null)));

const day = (iso: string) => iso.split("-").reverse().join("-");
const endInput = z.strictObject({
  outcome: z.enum(OWN_WAYBILL_OUTCOMES, { error: "Pilih hasil pengirimannya." }),
  happenedOn: z.iso.date({ error: "Isi tanggalnya." }),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Alasan maksimal 300 karakter."),
});

/**
 * The owner says how a parcel ended that no courier account reports on: `completed` (a COD order becomes paid, the affiliate's waiting time starts) or
 * `returned`. Only for an order whose money never touches Bukalaris; every other order keeps the courier's word or the four-eyes manual completion.
 * The day is a note of the owner: `paid_at` and the reports use now, so a past period never changes. A repeated submit of the same outcome changes nothing.
 */
export async function endOwnWaybill(scope: SellerScope, orderId: number, raw: unknown, now = new Date()): Promise<void> {
  requireCap(scope, "finance.confirm_payment"); // the owner's own capability; the database asks for an owner too
  const input = endInput.parse(raw);
  await inStore(scope, async ({ exec: tx, storeId }) => {
    const [o] = await tx.select({ status: order.status, hasPhysical: order.hasPhysical, trackingNumber: order.trackingNumber, createdAt: order.createdAt }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    const [ended] = await tx.select({ outcome: orderOwnWaybillEnd.outcome }).from(orderOwnWaybillEnd).where(and(eq(orderOwnWaybillEnd.storeId, storeId), eq(orderOwnWaybillEnd.orderId, orderId)));
    if (ended && ended.outcome === input.outcome) return;
    if (o.status !== "shipped" || !o.hasPhysical) throw new DomainError("invalid_transition", "Hanya pesanan yang sedang dikirim yang bisa diselesaikan.");
    if ((await orderMoneyMode(tx, storeId, orderId)) !== "seller_owned") throw new DomainError("platform_held_order", "Uang pesanan ini lewat Bukalaris, jadi diselesaikan dari status kurir atau oleh Bukalaris.");
    const [s] = await tx.select({ status: shipment.status, providerOrderId: shipment.providerOrderId, trackingNumber: shipment.trackingNumber }).from(shipment).where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId)));
    if (courierReports(o.trackingNumber, s)) throw new DomainError("courier_decides", "Paket ini dibooking di akun kurir toko, jadi statusnya mengikuti kurir.");
    const [sent] = await tx.select({ at: orderStatusHistory.createdAt }).from(orderStatusHistory)
      .where(and(eq(orderStatusHistory.storeId, storeId), eq(orderStatusHistory.orderId, orderId), eq(orderStatusHistory.toStatus, "shipped"), ne(orderStatusHistory.fromStatus, "shipped"))).orderBy(desc(orderStatusHistory.createdAt)).limit(1);
    if (input.happenedOn > wibDay(now) || input.happenedOn < wibDay(sent?.at ?? o.createdAt)) throw new DomainError("end_date", "Tanggalnya tidak boleh sebelum pesanan dikirim atau setelah hari ini.");
    await tx.insert(orderOwnWaybillEnd).values({ storeId, orderId, outcome: input.outcome, happenedOn: input.happenedOn, reason: input.reason, actorUserId: scope.userId });
    const what = `${input.outcome === "completed" ? "Diterima pembeli" : "Kembali ke toko"} ${day(input.happenedOn)}`;
    const r = await applyProviderTransition(tx, storeId, orderId, input.outcome, { source: "own_waybill", note: `${what}: ${input.reason}`, actorUserId: scope.userId });
    if (r.outcome !== "applied") throw new DomainError("invalid_transition", "Pesanan ini tidak bisa diselesaikan dari status sekarang."); // takes the record back
    await tx.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "finance.confirm_payment", action: "order.own_waybill.end", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: `${input.outcome} on:${input.happenedOn}` }); // the typed text may name the buyer
  });
}

const checkInput = z.strictObject({
  lines: z.array(z.strictObject({ variantId: z.number().int().positive().safe(), sellable: z.number({ error: "Isi jumlah yang layak jual." }).int("Jumlah harus bilangan bulat.").min(0, "Jumlah tidak boleh kurang dari 0.") })).min(1)
    .refine((lines) => new Set(lines.map((l) => l.variantId)).size === lines.length, "Varian tidak boleh berulang."),
});

/**
 * "Layak jual" or "Rusak" for every line of a returned order at once: the sellable units go back to stock with a history row each, the rest is
 * recorded as damaged and never enters it. Once per order: a second submit waits for the row locks and then finds the lines decided.
 */
export async function checkReturn(scope: SellerScope, orderId: number, raw: unknown): Promise<{ sellable: number; damaged: number }> {
  requireCap(scope, "inventory.write");
  const { lines } = checkInput.parse(raw);
  return inStore(scope, async ({ exec: tx, storeId }) => {
    const mine = and(eq(orderReturnLine.storeId, storeId), eq(orderReturnLine.orderId, orderId));
    const open = await tx.select({ variantId: orderReturnLine.variantId, quantity: orderReturnLine.quantity }).from(orderReturnLine).where(and(mine, isNull(orderReturnLine.sellable))).orderBy(asc(orderReturnLine.variantId)).for("update"); // the variant order of checkout
    if (open.length === 0) throw new DomainError("nothing_to_check", "Barang retur pesanan ini sudah dicek.");
    const given = new Map(lines.map((l) => [l.variantId, l.sellable]));
    if (lines.length !== open.length || open.some((l) => !given.has(l.variantId))) throw new DomainError("validation", "Isi semua barang retur pesanan ini.");
    if (open.some((l) => given.get(l.variantId)! > l.quantity)) throw new DomainError("validation", "Jumlah layak jual melebihi jumlah barangnya.");
    let sellable = 0, damaged = 0;
    for (const l of open) {
      const back = given.get(l.variantId)!;
      sellable += back;
      damaged += l.quantity - back;
      await tx.update(orderReturnLine).set({ sellable: back, decidedBy: scope.userId, decidedAt: new Date() }).where(and(mine, eq(orderReturnLine.variantId, l.variantId)));
      if (back === 0) continue;
      await tx.update(variant).set({ stock: sql`${variant.stock} + ${back}` }).where(and(eq(variant.storeId, storeId), eq(variant.id, l.variantId)));
      await tx.insert(stockAdjustment).values({ storeId, variantId: l.variantId, delta: back, reason: `Retur pesanan #${orderId}: layak jual`, actorUserId: scope.userId, orderId });
    }
    const note = `Barang retur dicek: ${sellable} layak jual, ${damaged} rusak`;
    await tx.insert(orderStatusHistory).values({ storeId, orderId, fromStatus: "returned", toStatus: "returned", actorUserId: scope.userId, note });
    await tx.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "inventory.write", action: "order.return.check", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: `sellable:${sellable} damaged:${damaged}` });
    return { sellable, damaged };
  });
}
