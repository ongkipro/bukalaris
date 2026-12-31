import { and, asc, eq, inArray, like, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { DomainError, requireCap, requireRead, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderLine, orderRedaction, orderStatusHistory, shipment, stockAdjustment, variant, type OrderStatus } from "../../schema.ts";
import { bookingUncertain } from "../../shipping/fulfillment.ts";
import { parcelWeightKg } from "../../shipping/shipping.ts";
import { checkoutInput } from "./checkout.ts";
import { courierReports } from "./order-endings.ts";
import { shipInput } from "./orders.ts";
import { unitPriceAt } from "./quantity-price.ts";

// T-187, T-204: what a seller may still correct on an order. The area, the courier and every amount stay as the buyer saw them.

type Booking = Pick<typeof shipment.$inferSelect, "status" | "providerOrderId" | "lastError">;
const OPEN: readonly OrderStatus[] = ["awaiting_confirmation", "on_hold", "awaiting_payment", "placed", "processing"];
/** The courier has, or may have, an order with the present recipient. Only a cancelled booking and a proven refusal leave none behind. */
export const booked = (s: Booking | null | undefined) => !!s && s.status !== "cancelled" && (s.status !== "failed" || s.providerOrderId !== null || bookingUncertain(s));
/** Whether the recipient can still be corrected: the order is not on its way or closed, not erased, and no courier holds its data. */
export const recipientOpen = (o: { status: OrderStatus; hasPhysical: boolean; redacted: boolean }, s: Booking | null | undefined): boolean => !o.redacted && goodsOpen(o, s);
/** Whether the goods can still be changed: no parcel is on its way and none is booked. */
export const goodsOpen = (o: { status: OrderStatus; hasPhysical: boolean }, s: Booking | null | undefined): boolean => o.hasPhysical && OPEN.includes(o.status) && !booked(s);

const recipientInput = z.strictObject({ buyerName: checkoutInput.shape.buyerName, buyerPhone: checkoutInput.shape.buyerPhone, shippingAddress: z.string().trim().min(10, "Alamat terlalu pendek.").max(500) });
const FIELD = { buyerName: "nama", buyerPhone: "nomor HP", shippingAddress: "alamat" } as const;
const CORRECTED = "Data penerima diubah: ";

/** The order locked as `bookShipment` locks it, so a booking and a correction never see half of each other, with its booking and whether it was erased. */
async function locked(tx: Executor, storeId: number, orderId: number) {
  const [o] = await tx
    .select({ status: order.status, hasPhysical: order.hasPhysical, buyerName: order.buyerName, buyerPhone: order.buyerPhone, shippingAddress: order.shippingAddress, trackingNumber: order.trackingNumber, weightKg: order.weightKg })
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
    await tx.insert(orderStatusHistory).values({ storeId: scope.storeId, orderId, fromStatus: o.status, toStatus: o.status, actorUserId: scope.userId, note: `${CORRECTED}${fields}` });
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action: "order.recipient.correct", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: `fields:${changed.join(",")}` });
  });
}

/** Whether the phone of the order is no longer the one it was placed with. */
export async function phoneCorrected(tx: Executor, storeId: number, orderId: number): Promise<boolean> {
  const [row] = await tx.select({ id: orderStatusHistory.id }).from(orderStatusHistory).where(and(eq(orderStatusHistory.storeId, storeId), eq(orderStatusHistory.orderId, orderId), like(orderStatusHistory.note, `${CORRECTED}%${FIELD.buyerPhone}%`))).limit(1);
  return !!row;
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

/** The physical lines of an order beside every variant of their products, in the order the goods are locked. */
async function goods(tx: Executor, storeId: number, orderId: number) {
  const lines = await tx
    .select({ variantId: orderLine.variantId, productTitle: orderLine.productTitle, variantTitle: orderLine.variantTitle, unitPrice: orderLine.unitPrice, quantity: orderLine.quantity, productId: variant.productId, weightGrams: variant.weightGrams })
    .from(orderLine)
    .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
    .where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId), eq(orderLine.productKind, "physical")))
    .orderBy(asc(orderLine.variantId));
  const variants = lines.length === 0 ? [] : await tx
    .select({ id: variant.id, productId: variant.productId, title: variant.title, price: variant.price, bulkMinQuantity: variant.bulkMinQuantity, bulkPrice: variant.bulkPrice, stock: variant.stock, weightGrams: variant.weightGrams, hidden: variant.hidden })
    .from(variant)
    .where(and(eq(variant.storeId, storeId), inArray(variant.productId, lines.map((l) => l.productId))))
    .orderBy(asc(variant.id));
  return { lines, variants };
}
type Goods = Awaited<ReturnType<typeof goods>>;
/** Why `to` cannot take the place of `line`, or null. The buyer keeps the price and the shipping fee, so neither may differ. */
function swapRefusal({ lines }: Goods, line: Goods["lines"][number], to: Goods["variants"][number] | undefined, weightKg: number | null): DomainError | null {
  if (!to || to.productId !== line.productId || to.id === line.variantId) return new DomainError("not_found", "Pilih varian lain dari produk yang sama.");
  if (to.hidden) return new DomainError("variant_hidden", "Varian itu sedang disembunyikan.");
  if (lines.some((l) => l.variantId === to.id)) return new DomainError("variant_present", "Varian itu sudah ada di pesanan ini.");
  if (unitPriceAt(to, line.quantity) !== line.unitPrice) return new DomainError("variant_price", "Harga varian itu berbeda dari harga di pesanan ini.");
  if (to.weightGrams !== line.weightGrams && parcelWeightKg(lines.map((l) => (l === line ? { ...l, weightGrams: to.weightGrams } : l))) !== weightKg) return new DomainError("variant_weight", "Berat varian itu mengubah ongkir pesanan ini.");
  if (to.stock < line.quantity) return new DomainError("out_of_stock", "Stok varian itu tidak cukup.");
  return null;
}

/** Per line of the order, the variants it can still be changed to. Only what the member may use: nothing once the goods are closed. */
export async function variantChoices(scope: SellerScope, orderId: number): Promise<Map<number, { id: number; title: string; stock: number }[]>> {
  requireRead(scope, "orders.fulfill");
  return inStore(scope, async ({ exec: tx, storeId }) => {
    const [o] = await tx.select({ status: order.status, hasPhysical: order.hasPhysical, weightKg: order.weightKg }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    const [s] = await tx.select({ status: shipment.status, providerOrderId: shipment.providerOrderId, lastError: shipment.lastError }).from(shipment).where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId)));
    if (!o || !goodsOpen(o, s)) return new Map();
    const g = await goods(tx, storeId, orderId);
    return new Map(g.lines.map((l) => [l.variantId, g.variants.filter((v) => !swapRefusal(g, l, v, o.weightKg)).map(({ id, title, stock }) => ({ id, title, stock }))]));
  });
}

const variantInput = z.strictObject({ from: z.coerce.number().int().positive().safe(), to: z.coerce.number("Pilih varian penggantinya.").int().positive("Pilih varian penggantinya.").safe() });
/**
 * "Ganti varian" (S-07): another size or colour of the same product at the same price, before the parcel is booked. The whole line changes; every amount,
 * the commission and the promotion of the order stay. The stock moves both ways here, and the cost of the line becomes that of the new variant.
 */
export async function correctVariant(scope: SellerScope, orderId: number, raw: unknown): Promise<void> {
  requireCap(scope, "orders.fulfill");
  const { from, to } = variantInput.parse(raw);
  await inStore(scope, async ({ exec: tx, storeId }) => {
    const o = await locked(tx, storeId, orderId);
    if (!goodsOpen(o, o.booking)) throw new DomainError("goods_closed", booked(o.booking) ? "Paket ini sudah dibooking. Batalkan bookingnya dulu, baru ganti varian." : "Barang pesanan ini tidak bisa diganti lagi.");
    await tx.select({ id: variant.id }).from(variant).where(and(eq(variant.storeId, storeId), inArray(variant.id, [from, to]))).orderBy(asc(variant.id)).for("update"); // the lock order of checkout; price, weight and stock hold from here
    const g = await goods(tx, storeId, orderId);
    const line = g.lines.find((l) => l.variantId === from);
    if (!line) throw new DomainError("not_found", "Barang ini tidak ada lagi di pesanan. Muat ulang halaman.");
    const target = g.variants.find((v) => v.id === to);
    const refusal = swapRefusal(g, line, target, o.weightKg);
    if (refusal || !target) throw refusal;
    await tx.execute(sql`select public.order_line_change_variant(${orderId}::bigint, ${from}::bigint, ${to}::bigint)`);
    const move = async (variantId: number, delta: number) => {
      await tx.update(variant).set({ stock: sql`${variant.stock} + ${delta}` }).where(and(eq(variant.storeId, storeId), eq(variant.id, variantId)));
      await tx.insert(stockAdjustment).values({ storeId, variantId, delta, reason: `Ganti varian pesanan #${orderId}`, actorUserId: scope.userId, orderId });
    };
    await move(from, line.quantity);
    await move(to, -line.quantity);
    await tx.update(order).set({ updatedAt: new Date() }).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
    await tx.insert(orderStatusHistory).values({ storeId, orderId, fromStatus: o.status, toStatus: o.status, actorUserId: scope.userId, note: `Varian diganti: ${line.productTitle}, ${line.variantTitle} → ${target.title}` });
    await tx.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action: "order.variant.correct", subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: `variant:${from}->${to}` });
  });
}
