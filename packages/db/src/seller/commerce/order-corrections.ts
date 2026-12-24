import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderRedaction, orderStatusHistory, shipment, type OrderStatus } from "../../schema.ts";
import { bookingUncertain } from "../../shipping/fulfillment.ts";
import { checkoutInput } from "./checkout.ts";
import { courierReports } from "./order-endings.ts";
import { shipInput } from "./orders.ts";

// T-187: what a seller may still correct on an order. The area, the courier and every amount stay as the buyer saw them.

type Booking = Pick<typeof shipment.$inferSelect, "status" | "providerOrderId" | "lastError">;
const OPEN: readonly OrderStatus[] = ["awaiting_confirmation", "on_hold", "awaiting_payment", "placed", "processing"];
/** The courier has, or may have, an order with the present recipient. Only a cancelled booking and a proven refusal leave none behind. */
const booked = (s: Booking | null | undefined) => !!s && s.status !== "cancelled" && (s.status !== "failed" || s.providerOrderId !== null || bookingUncertain(s));
/** Whether the recipient can still be corrected: the order is not on its way or closed, not erased, and no courier holds its data. */
export const recipientOpen = (o: { status: OrderStatus; hasPhysical: boolean; redacted: boolean }, s: Booking | null | undefined): boolean => o.hasPhysical && !o.redacted && OPEN.includes(o.status) && !booked(s);

const recipientInput = z.strictObject({ buyerName: checkoutInput.shape.buyerName, buyerPhone: checkoutInput.shape.buyerPhone, shippingAddress: z.string().trim().min(10, "Alamat terlalu pendek.").max(500) });
const FIELD = { buyerName: "nama", buyerPhone: "nomor HP", shippingAddress: "alamat" } as const;

/** The order locked as `bookShipment` locks it, so a booking and a correction never see half of each other, with its booking and whether it was erased. */
async function locked(tx: Executor, storeId: number, orderId: number) {
  const [o] = await tx
    .select({ status: order.status, hasPhysical: order.hasPhysical, buyerName: order.buyerName, buyerPhone: order.buyerPhone, shippingAddress: order.shippingAddress, trackingNumber: order.trackingNumber })
    .from(order)
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)))
    .for("update");
  if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
  const [s] = await tx.select({ status: shipment.status, providerOrderId: shipment.providerOrderId, lastError: shipment.lastError, trackingNumber: shipment.trackingNumber }).from(shipment).where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId)));
  const [erased] = await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, storeId), eq(orderRedaction.orderId, orderId)));
  return { ...o, redacted: !!erased, booking: s };
}

/** "Ubah data penerima": name, phone and street, by the rules of the checkout. The records name the changed fields, never a value. */
export async function correctRecipient(scope: SellerScope, orderId: number, raw: unknown): Promise<void> {
  requireCap(scope, "orders.fulfill");
  const input = recipientInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    const o = await locked(tx, scope.storeId, orderId);
    if (!recipientOpen(o, o.booking)) throw new DomainError("recipient_closed", booked(o.booking) ? "Paket ini sudah dibooking. Batalkan bookingnya dulu, baru ubah data penerima." : "Data penerima pesanan ini tidak bisa diubah lagi.");
    const changed = (Object.keys(FIELD) as (keyof typeof FIELD)[]).filter((k) => input[k] !== o[k]);
    if (changed.length === 0) return;
    await tx.update(order).set({ ...input, updatedAt: new Date() }).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    const fields = changed.map((k) => FIELD[k]).join(", ");
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: o.status, toStatus: o.status, actorUserId: scope.userId, note: `Data penerima diubah: ${fields}` });
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action: "order.recipient.correct", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: `fields:${changed.join(",")}` });
  });
}

/** "Ubah resi": the waybill the store typed itself. One the courier issued to a booking is the courier's fact and stays; that of an ended booking is no parcel of this order. */
export async function correctWaybill(scope: SellerScope, orderId: number, raw: unknown): Promise<void> {
  requireCap(scope, "orders.fulfill");
  const { trackingNumber } = shipInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    const o = await locked(tx, scope.storeId, orderId);
    if (o.status !== "shipped" || courierReports(o.trackingNumber, o.booking) || o.redacted) throw new DomainError("waybill_closed", "Resi pesanan ini tidak bisa diubah.");
    if (trackingNumber === o.trackingNumber) return;
    if (trackingNumber === o.booking?.trackingNumber) throw new DomainError("validation", "Itu resi booking yang sudah berakhir. Isi resi paket yang benar-benar dikirim.");
    await tx.update(order).set({ trackingNumber, updatedAt: new Date() }).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: o.status, toStatus: o.status, actorUserId: scope.userId, note: `Resi diubah: ${o.trackingNumber} → ${trackingNumber}` });
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action: "order.waybill.correct", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed" });
  });
}
