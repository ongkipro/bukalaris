import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { BUYER_STATUS_LABEL, rupiah, signOrderLink } from "../../ops/jobs/notify.ts";
import { primaryStoreLinks } from "../../platform/custom-host.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, order, orderFinancials, orderLine, orderRedaction, shipment } from "../../schema.ts";
import { categoryKey, parcelStateOf } from "../../shipping/parcel-state.ts";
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

/** The orders of this store whose buyer can be reached: not erased, with a usable number. */
async function reachable(scope: SellerScope, ids: number[]) {
  requireCap(scope, "orders.read");
  if (ids.length === 0) return [];
  return inStore(scope, async ({ exec, storeId }) => {
    const rows = await exec
      .select({
        id: order.id, status: order.status, paymentMethod: order.paymentMethod, buyerName: order.buyerName, buyerPhone: order.buyerPhone, courier: order.courier, trackingNumber: order.trackingNumber,
        shipmentStatus: shipment.status, providerStatus: shipment.providerStatus,
        bill: sql<number>`coalesce(${orderFinancials.payableIdr} + ${orderFinancials.buyerFeeIdr}, ${order.total})`.mapWith(Number),
      })
      .from(order)
      .leftJoin(orderFinancials, and(eq(orderFinancials.storeId, order.storeId), eq(orderFinancials.orderId, order.id)))
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, storeId), inArray(order.id, ids), isNull(orderRedaction.orderId)));
    return rows.filter((o) => recoveryPhoneKey(o.buyerPhone) !== null);
  });
}

/** What a parcel on its way needs from the buyer: the courier could not deliver it, or carries it back. */
function rescue(o: { status: string; shipmentStatus: string | null; providerStatus: string | null }): "undelivered" | "returning" | null {
  if (o.status !== "shipped" || !o.providerStatus) return null;
  if (o.shipmentStatus === "problem" && categoryKey(o.providerStatus) === "UNDELIVERED") return "undelivered";
  return o.shipmentStatus === "in_transit" && parcelStateOf(o.providerStatus) === "returning" ? "returning" : null;
}

/** Per order the WhatsApp link that opens a chat about it: store, order number, items and, while the courier still has to collect it, the COD bill. A parcel to rescue names courier and waybill and asks when the buyer can receive it. */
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
    const trouble = rescue(o);
    if (trouble) {
      const parcel = `kurir${o.courier ? ` ${o.courier}` : ""}${o.trackingNumber ? ` (resi ${o.trackingNumber})` : ""}`;
      const hello = `Halo ${recoveryGreeting(o.buyerName)}, kami dari ${scope.storeName}.`;
      return [o.id, waUrl(o.buyerPhone, trouble === "undelivered"
        ? `${hello} Pesanan #${o.id} belum berhasil diantar ${parcel}: ${items}.${cod} Kapan Anda bisa menerima paketnya?`
        : `${hello} Pesanan #${o.id} sedang dibawa ${parcel} kembali ke toko: ${items}. Apakah Anda masih mau menerimanya? Kalau ya, kapan Anda bisa menerima paketnya?`)!];
    }
    const text = `Halo ${recoveryGreeting(o.buyerName)}, kami dari ${scope.storeName}${waiting ? ", mau konfirmasi" : " soal"} pesanan #${o.id}: ${items}.${cod}${waiting ? " Apakah pesanan ini jadi dikirim?" : ""}`;
    return [o.id, waUrl(o.buyerPhone, text)!];
  }));
}

/**
 * A fresh signed order-status link for the buyer (the same page as in the order mails), and the WhatsApp link that carries it with the order number,
 * the status and the waybill. The link opens the buyer's page to whoever holds it, so it is made on request only, marked as issued by the store
 * (`isStoreIssuedLink`) and recorded with its member. Null for an unknown or another store's order, an erased buyer and a number WhatsApp cannot open.
 */
export async function buyerStatusLink(scope: SellerScope, orderId: number): Promise<{ url: string; chat: string } | null> {
  const [o] = await reachable(scope, [orderId]);
  if (!o) return null;
  await inStore(scope, ({ exec, storeId }) =>
    exec.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "orders.read", action: "order.status_link.issue", subjectKind: "order", subjectId: String(o.id), accessLevel: "full", outcome: "allowed" }),
  );
  const url = `${(await primaryStoreLinks(scope.exec, scope.storeSlug)).origin}/o/${signOrderLink(o.id, Date.now(), true)}`;
  const waybill = o.trackingNumber ? ` Resi${o.courier ? ` ${o.courier}` : ""}: ${o.trackingNumber}.` : "";
  return { url, chat: waUrl(o.buyerPhone, `Halo ${recoveryGreeting(o.buyerName)}, status pesanan #${o.id} di ${scope.storeName}: ${BUYER_STATUS_LABEL[o.status]}.${waybill} Cek pesanannya di sini: ${url}`)! };
}
