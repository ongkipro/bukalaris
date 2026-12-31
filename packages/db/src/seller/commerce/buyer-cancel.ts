import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { paymentAttempt, paymentProof } from "../../payments/schema-payments.ts";
import type { BuyerOrderRef } from "../../payments/seller.ts";
import { BUYER_ACTOR } from "../../payments/settings.ts";
import { lockOrderFlash, lockOrderVoucher, releaseVoucher } from "../../promotions/checkout.ts";
import { hit, type LimitRule } from "../../platform/rate-limit.ts";
import { DomainError } from "../../platform/scoped.ts";
import { withStore } from "../../platform/tenant.ts";
import { order, orderStatusHistory, shipment, type OrderStatus } from "../../schema.ts";
import { booked, phoneCorrected } from "./order-corrections.ts";
import { applyTransition } from "./orders.ts";

// D-124 (T-231): the buyer ends an order nobody confirmed or paid yet, from the signed one-order page. The caller resolved `ref` from the verified link.

/** Fixed choices and no free text: the seller reads why, and nothing a buyer types reaches a screen or a mail. */
export const BUYER_CANCEL_REASONS = {
  change: "Mau ganti barang, ukuran, atau jumlah",
  address: "Alamat atau nomor HP salah",
  double: "Terpesan dua kali",
  mind: "Tidak jadi beli",
  other: "Alasan lain",
} as const;
/** RL-ORDER-CANCEL (doc 16). */
export const BUYER_CANCEL_LIMIT = { limit: 10, windowSec: 3600 } as const satisfies LimitRule;

const OPEN: readonly OrderStatus[] = ["awaiting_confirmation", "on_hold", "awaiting_payment"];
const PROCESSED = "Pesanan ini sudah diproses penjual, jadi tidak bisa dibatalkan di sini. Hubungi penjualnya.";
const reasonInput = z.enum(Object.keys(BUYER_CANCEL_REASONS) as [keyof typeof BUYER_CANCEL_REASONS], { error: "Pilih alasannya dulu." });

/** Why the buyer cannot end this order; null when it is possible. */
async function refusal(tx: Executor, { storeId, orderId }: BuyerOrderRef, { status, paidAt }: { status: OrderStatus; paidAt: Date | null }): Promise<string | null> {
  if (status === "cancelled") return "Pesanan ini sudah dibatalkan.";
  if (!OPEN.includes(status) || paidAt) return PROCESSED;
  // The statuses above come before any booking; a parcel at the courier must stay the seller's even if that ever changes.
  const [parcel] = await tx.select({ status: shipment.status, providerOrderId: shipment.providerOrderId, lastError: shipment.lastError }).from(shipment).where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId)));
  if (booked(parcel)) return PROCESSED;
  // Money may be on its way: only the seller can see whether it arrived. An upload locks the order row first, so none can slip in under the caller's lock.
  const [proof] = await tx.select({ id: paymentProof.id }).from(paymentProof).where(and(eq(paymentProof.storeId, storeId), eq(paymentProof.orderId, orderId), eq(paymentProof.status, "sent"))).limit(1);
  if (proof) return "Bukti transfermu sedang dicek penjual, jadi pesanan ini tidak bisa dibatalkan di sini. Hubungi penjualnya.";
  // lazy: any online bill, also an expired one, leaves it to the seller; ask the provider first when the gateway comes back (D-79).
  const [bill] = await tx.select({ id: paymentAttempt.id }).from(paymentAttempt).where(and(eq(paymentAttempt.storeId, storeId), eq(paymentAttempt.orderId, orderId))).limit(1);
  return bill ? "Pesanan ini punya tagihan online, jadi tidak bisa dibatalkan di sini. Hubungi penjualnya." : null;
}

/** Whether the page offers the form. `cancelByBuyer` decides again under the order lock. */
export async function buyerCanCancel(exec: Executor, ref: BuyerOrderRef): Promise<boolean> {
  return withStore(exec, ref.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status, paidAt: order.paidAt }).from(order).where(and(eq(order.storeId, ref.storeId), eq(order.id, ref.orderId)));
    return !!o && (await refusal(tx, ref, o)) === null;
  });
}

/** Ends the order through the one status writer: stock, flash sale quota and the voucher use return once and both sides get their mail. The same buyer asking twice gets the same answer. */
export async function cancelByBuyer(exec: Executor, ref: BuyerOrderRef, raw: unknown): Promise<void> {
  const r = await hit(exec, `order-cancel:${ref.storeId}:${ref.orderId}`, BUYER_CANCEL_LIMIT);
  if (r.count > BUYER_CANCEL_LIMIT.limit) throw new DomainError("rate_limited", `Terlalu sering mencoba. Coba lagi dalam ${r.retryAfterSec} detik.`);
  const reason = reasonInput.parse(raw);
  await withStore(exec, ref.storeId, async (tx) => {
    const [o] = await tx.select({ status: order.status, paidAt: order.paidAt, buyerPhone: order.buyerPhone }).from(order).where(and(eq(order.storeId, ref.storeId), eq(order.id, ref.orderId))).for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (o.status === "cancelled") {
      const [mine] = await tx.select({ id: orderStatusHistory.id }).from(orderStatusHistory).where(and(eq(orderStatusHistory.storeId, ref.storeId), eq(orderStatusHistory.orderId, ref.orderId), eq(orderStatusHistory.toStatus, "cancelled"), eq(orderStatusHistory.actorUserId, BUYER_ACTOR))).limit(1);
      if (mine) return;
    }
    const refused = await refusal(tx, ref, o);
    if (refused) throw new DomainError("not_cancellable", refused);
    await lockOrderFlash(tx, ref.storeId, ref.orderId); // before the voucher, as checkout does
    await lockOrderVoucher(tx, ref.storeId, ref.orderId);
    await applyTransition(tx, ref.storeId, ref.orderId, o.status === "awaiting_payment" ? "cancel" : "reject", `Dibatalkan pembeli: ${BUYER_CANCEL_REASONS[reason]}`, BUYER_ACTOR);
    await releaseVoucher(tx, ref.storeId, ref.orderId, (await phoneCorrected(tx, ref.storeId, ref.orderId)) ? null : o.buyerPhone);
  });
}
