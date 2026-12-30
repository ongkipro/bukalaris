import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { BUYER_STATUS_LABEL, rupiah, signOrderLink } from "../../ops/jobs/notify.ts";
import { primaryStoreLinks } from "../../platform/custom-host.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderFinancials, orderLine, orderRedaction, shipment } from "../../schema.ts";
import { bankTransferDeadline } from "../../payments/transfer-deadline.ts";
import { orderBankTransfer, paymentProof } from "../../payments/schema-payments.ts";
import { categoryKey, parcelStateOf } from "../../shipping/parcel-state.ts";
import { replacedBy } from "./order-replace.ts";
import { UNIQUE_CODE_IDR } from "./search.ts";
import { recoveryGreeting, recoveryPhoneKey } from "./abandoned.ts";

// WhatsApp from the seller to the buyer of an order. A link only opens the seller's own WhatsApp with a text to check and send: nothing here may say
// that a message was sent.

/** `wa.me` address of a buyer's number (the rule of the abandoned carts: `628…` only), or null when the number is not one. */
export function waUrl(phone: string | null, text?: string): string | null {
  const key = recoveryPhoneKey(phone);
  return key && `https://wa.me/${key}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** Lines named in a message; the rest is counted, so the address stays short. */
const ITEMS_MAX = 5;
const money = (n: number) => rupiah(n).replace(/\s/g, " ");
const wib = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

/** A bank transfer the store can remind of: still unpaid with something to pay, before its deadline, and no proof that waits for the store itself. */
const remindable = (o: { status: string; paymentMethod: string; proofWaiting: boolean; payBy: Date | null; bill: number }, now = new Date()) =>
  o.status === "awaiting_payment" && o.paymentMethod === "bank_transfer" && o.bill > 0 && !o.proofWaiting && o.payBy !== null && o.payBy > now;

/** How to pay an unpaid transfer: the exact amount with its unique code, the accounts the order was placed with and the deadline in force. */
const howToPay = (o: { accounts: { bankCode: string; accountNumber: string; holderName: string }[] | null; uniqueCode: number; bill: number; payBy: Date | null }) =>
  `Mohon transfer ${o.uniqueCode ? `tepat ${money(o.bill + o.uniqueCode)} (sudah dengan kode unik ${o.uniqueCode})` : money(o.bill)} ke ${o.accounts!.map((a) => `${a.bankCode} ${a.accountNumber} a.n. ${a.holderName}`).join(" atau ")} sebelum ${wib.format(o.payBy!)} WIB.`;

/** The orders of this store whose buyer can be reached: not erased, with a usable number. */
async function reachable(scope: SellerScope, ids: number[]) {
  requireCap(scope, "orders.read");
  if (ids.length === 0) return [];
  return inStore(scope, async ({ exec, storeId }) => {
    const rows = await exec
      .select({
        id: order.id, status: order.status, paymentMethod: order.paymentMethod, buyerName: order.buyerName, buyerPhone: order.buyerPhone, courier: order.courier, trackingNumber: order.trackingNumber,
        address: order.shippingAddress, area: order.destinationAreaLabel, hasPhysical: order.hasPhysical,
        replacedBy: replacedBy('"order"'),
        shipmentStatus: shipment.status, providerStatus: shipment.providerStatus,
        /** As frozen when the order was placed: the store may have other accounts by now. */
        accounts: orderBankTransfer.accounts, payBy: bankTransferDeadline(), uniqueCode: UNIQUE_CODE_IDR,
        proofWaiting: sql<boolean>`exists (select 1 from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${paymentProof.status} = 'sent')`,
        bill: sql<number>`coalesce(${orderFinancials.payableIdr} + ${orderFinancials.buyerFeeIdr}, ${order.total})`.mapWith(Number),
      })
      .from(order)
      .leftJoin(orderFinancials, and(eq(orderFinancials.storeId, order.storeId), eq(orderFinancials.orderId, order.id)))
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .leftJoin(orderBankTransfer, and(eq(orderBankTransfer.storeId, order.storeId), eq(orderBankTransfer.orderId, order.id)))
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, storeId), inArray(order.id, ids), isNull(orderRedaction.orderId)));
    return rows.filter((o) => recoveryPhoneKey(o.buyerPhone) !== null);
  });
}

/** What a parcel on its way needs from the buyer: the courier could not deliver it, or carries it back. */
export function parcelTrouble(o: { status: string; shipmentStatus: string | null; providerStatus: string | null }): "undelivered" | "returning" | null {
  if (o.status !== "shipped" || !o.providerStatus) return null;
  if (o.shipmentStatus === "problem" && categoryKey(o.providerStatus) === "UNDELIVERED") return "undelivered";
  return o.shipmentStatus === "in_transit" && parcelStateOf(o.providerStatus) === "returning" ? "returning" : null;
}

/** Per order the WhatsApp link that opens a chat about it: store, order number, items and, while the courier still has to collect it, the COD bill; while it waits for a confirmation also the address, for the buyer to check. A parcel to rescue names courier and waybill and asks when the buyer can receive it; an unpaid bank transfer names the amount, the deadline and the accounts the order was placed with. */
export async function buyerChats(scope: SellerScope, ids: number[]): Promise<Map<number, string>> {
  const orders = await reachable(scope, ids);
  if (orders.length === 0) return new Map();
  const lines = await inStore(scope, ({ exec, storeId }) =>
    exec
      .select({ orderId: orderLine.orderId, title: orderLine.productTitle, variant: orderLine.variantTitle, quantity: orderLine.quantity })
      .from(orderLine)
      .where(and(eq(orderLine.storeId, storeId), inArray(orderLine.orderId, orders.map((o) => o.id))))
      .orderBy(asc(orderLine.orderId), asc(orderLine.variantId)),
  );
  return new Map(orders.map((o) => {
    const own = lines.filter((l) => l.orderId === o.id);
    const items = own.slice(0, ITEMS_MAX).map((l) => `${l.title} · ${l.variant} × ${l.quantity}`).join(", ") + (own.length > ITEMS_MAX ? `, dan ${own.length - ITEMS_MAX} barang lain` : "");
    const waiting = o.status === "awaiting_confirmation" || o.status === "on_hold";
    const cod = o.paymentMethod === "cod" && !["completed", "cancelled", "returned"].includes(o.status) ? ` Total COD ${money(o.bill)}, dibayar ke kurir saat barang tiba.` : "";
    const trouble = parcelTrouble(o);
    if (trouble) {
      const parcel = `kurir${o.courier ? ` ${o.courier}` : ""}${o.trackingNumber ? ` (resi ${o.trackingNumber})` : ""}`;
      const hello = `Halo ${recoveryGreeting(o.buyerName)}, kami dari ${scope.storeName}.`;
      return [o.id, waUrl(o.buyerPhone, trouble === "undelivered"
        ? `${hello} Pesanan #${o.id} belum berhasil diantar ${parcel}: ${items}.${cod} Kapan Anda bisa menerima paketnya?`
        : `${hello} Pesanan #${o.id} sedang dibawa ${parcel} kembali ke toko: ${items}. Apakah Anda masih mau menerimanya? Kalau ya, kapan Anda bisa menerima paketnya?`)!];
    }
    if (o.accounts && remindable(o))
      return [o.id, waUrl(o.buyerPhone, `Halo ${recoveryGreeting(o.buyerName)}, kami dari ${scope.storeName}. Pesanan #${o.id} belum dibayar: ${items}. ${howToPay(o)} Kalau sudah transfer, kirim buktinya sebelum batas waktu, supaya pesanan tidak batal otomatis.`)!];
    // The one check before a COD parcel leaves: the buyer reads the address too. In no other message.
    const to = waiting && o.hasPhysical && o.address ? ` Dikirim ke: ${[o.address, o.area].filter(Boolean).join(", ").replace(/\s+/g, " ").trim()}.` : "";
    const text = `Halo ${recoveryGreeting(o.buyerName)}, kami dari ${scope.storeName}${waiting ? ", mau konfirmasi" : " soal"} pesanan #${o.id}: ${items}.${cod}${to}${waiting ? (to ? " Apakah pesanan dan alamatnya sudah benar?" : " Apakah pesanan ini jadi dikirim?") : ""}`;
    return [o.id, waUrl(o.buyerPhone, text)!];
  }));
}

/**
 * A fresh signed order-status link for the buyer (the same page as in the order mails), and the WhatsApp link that carries it with the order number,
 * the status and the waybill; for a transfer that still has to be paid, how to pay it in the same message (N-13). The link opens the buyer's page to whoever holds it, so it is made on request only, marked as issued by the store
 * (`isStoreIssuedLink`) and recorded with its member. Null for an unknown or another store's order, an erased buyer and a number WhatsApp cannot open.
 */
export async function buyerStatusLink(scope: SellerScope, orderId: number): Promise<{ url: string; chat: string } | null> {
  const [o] = await reachable(scope, [orderId]);
  if (!o) return null;
  await inStore(scope, ({ exec, storeId }) =>
    exec.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "orders.read", action: "order.status_link.issue", subjectKind: "order", subjectId: String(o.id), accessLevel: "full", outcome: "allowed" }),
  );
  const url = `${(await primaryStoreLinks(scope.exec, scope.storeSlug)).origin}/o/${signOrderLink(o.id, Date.now(), true)}`;
  if (o.accounts && remindable(o)) return { url, chat: waUrl(o.buyerPhone, `Halo ${recoveryGreeting(o.buyerName)}, pesanan #${o.id} di ${scope.storeName} sudah dicatat. ${howToPay(o)} Kirim bukti transfer dan cek pesanannya di sini: ${url}`)! };
  const waybill = o.trackingNumber ? ` Resi${o.courier ? ` ${o.courier}` : ""}: ${o.trackingNumber}.` : "";
  return { url, chat: waUrl(o.buyerPhone, `Halo ${recoveryGreeting(o.buyerName)}, status pesanan #${o.id} di ${scope.storeName}: ${o.replacedBy ? `Diganti pesanan #${o.replacedBy}` : BUYER_STATUS_LABEL[o.status]}.${waybill} Cek pesanannya di sini: ${url}`)! };
}
