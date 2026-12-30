import "./mail.ts"; // registers the durable delivery handler used by each rendered notification
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { dbMailer, type Mail, type Mailer } from "../../platform/accounts.ts";
import { primaryStoreLinks } from "../../platform/custom-host.ts";
import { storeLinks, surfaceOriginsFromEnv } from "../../platform/host.ts";
import type { Executor } from "../../client.ts";
import { bankTransferDeadline } from "../../payments/transfer-deadline.ts";
import { orderPaymentOutcome } from "../../payments/view.ts";
import { supportContact } from "../../platform/support.ts";
import { resolveOrderStore } from "../../platform/resolvers.ts";
import { enqueue, registerHandler } from "./jobs.ts";
import { replacedBy } from "../../seller/commerce/order-replace.ts";
import type { OrderAction } from "../../seller/commerce/orders.ts";
import { withStore } from "../../platform/tenant.ts";
import { membership, NOTIFY_RECIPIENTS, order, ORDER_MAIL_EVENTS, orderBankTransfer, orderLine, orderNotification, orderSellerRefund, paymentProof, store, user, type NotifyRecipient, type OrderMailEvent, type OrderStatus, type SellerRefundMethod } from "../../schema.ts";

// Order e-mail notifications (T-36, PR-21, Q-16: e-mail only). The business write
// enqueues intent in its own transaction (`enqueueOrderNotifications`); the outbox
// worker renders Indonesian text + simple HTML and hands it to the Mailer (dev outbox
// until a provider is chosen). `(kind, key)` on the job plus `order_notification`'s
// unique key give at most one mail per order, event and address, also when a job is
// re-run after a lost lease. Buyers reach a read-only status page through a signed,
// expiring link; sellers (owners) get a link into Seller Admin.

export const ORDER_NOTIFY = "order.notify";

// ── Enqueue (inside the caller's transaction) ──────────────────────────────

type OrderEvent = Exclude<OrderMailEvent, "refunded" | "paid" | "proof_rejected">;
const EVENT_OF_ACTION: Partial<Record<OrderAction, OrderEvent>> = { confirm: "confirmed", ship: "shipped", cancel: "cancelled", reject: "cancelled" };
/** Who is told about each event; `buyer` only when the order carries an e-mail. A refund is told to the buyer only (`enqueueRefundNotification`). */
const RECIPIENTS: Record<OrderEvent, readonly NotifyRecipient[]> = {
  created: ["buyer", "seller"],
  confirmed: ["buyer"],
  shipped: ["buyer"],
  cancelled: ["buyer", "seller"],
};

/**
 * Enqueue the notifications for an order event in the same transaction as the business
 * write. `trigger` is `"created"` (checkout) or the seller action; actions without a
 * notification (`pay`, `process`, `hold`, `complete`) are a no-op. Idempotency key
 * `notify:<orderId>:<event>:<recipient>`. `to`: only these of the event's recipients.
 */
export async function enqueueOrderNotifications(tx: Executor, storeId: number, orderId: number, trigger: "created" | OrderAction, to?: readonly NotifyRecipient[]): Promise<void> {
  const event = trigger === "created" ? "created" : EVENT_OF_ACTION[trigger];
  if (!event) return;
  const [o] = await tx.select({ email: order.buyerEmail }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  for (const recipient of to ?? RECIPIENTS[event]) {
    if (recipient === "buyer" && !o?.email) continue;
    await enqueue(tx, { kind: ORDER_NOTIFY, storeId, key: `notify:${orderId}:${event}:${recipient}`, payload: { orderId, event, recipient } });
  }
}

/**
 * T-138 (decision 26, C-P9): the buyer is told about each refund the seller records, once per refund (the refund id is in the key and in
 * `order_notification`'s unique key), in the seller's transaction; nothing when the order carries no e-mail.
 */
export async function enqueueRefundNotification(tx: Executor, storeId: number, orderId: number, refundId: number): Promise<void> {
  const [o] = await tx.select({ email: order.buyerEmail }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o?.email) return;
  await enqueue(tx, { kind: ORDER_NOTIFY, storeId, key: `notify:${orderId}:refunded:${refundId}:buyer`, payload: { orderId, event: "refunded", recipient: "buyer", refundId } });
}

/** T-205 (N-01): the store decided on a bank transfer. The buyer is told that the money arrived, or once per refused proof what was wrong with it; nothing when the order carries no e-mail. */
export async function enqueueTransferNotification(tx: Executor, storeId: number, orderId: number, rejectedProofId?: string): Promise<void> {
  const [o] = await tx.select({ email: order.buyerEmail }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o?.email) return;
  const about = rejectedProofId ? { event: "proof_rejected", proofId: rejectedProofId } : { event: "paid" };
  await enqueue(tx, { kind: ORDER_NOTIFY, storeId, key: `notify:${orderId}:${about.event}:${rejectedProofId ? `${rejectedProofId}:` : ""}buyer`, payload: { orderId, recipient: "buyer", ...about } });
}

// ── Signed buyer link: /o/<orderId>.<expiry>.<hmac>, with an `s` after the expiry when the store issued it ──

/** Links stay valid long enough to cover a slow COD cycle; every later mail carries a fresh one. */
export const ORDER_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOKEN_RE = /^([0-9]{1,15})\.([0-9]{1,12})(s?)\.([A-Za-z0-9_-]{43})$/;

/** No fallback to another purpose's secret (SEC-22); the worker calls this before claiming anything. */
export function requireOrderLinkSecret(): string {
  const s = process.env.ORDER_LINK_SECRET;
  if (!s) throw new Error("ORDER_LINK_SECRET is not set");
  return s;
}
const signature = (orderId: number, expiresAtSec: number, by: string) => createHmac("sha256", requireOrderLinkSecret()).update(`order-link:${orderId}.${expiresAtSec}${by}`).digest("base64url");

/**
 * Token for the buyer status page of `orderId`, valid for `ORDER_LINK_TTL_MS` from `now`. `byStore`: handed to a store member to pass on, so its
 * holder is not proven to be the buyer (`isStoreIssuedLink`); the mark is signed and cannot be taken off.
 */
export function signOrderLink(orderId: number, now = Date.now(), byStore = false): string {
  const exp = Math.floor((now + ORDER_LINK_TTL_MS) / 1000);
  const by = byStore ? "s" : "";
  return `${orderId}.${exp}${by}.${signature(orderId, exp, by)}`;
}

/** The order id a well-formed, unexpired, untampered token grants; null otherwise (constant-time compare). */
export function verifyOrderLink(token: string, now = Date.now()): number | null {
  const m = TOKEN_RE.exec(token);
  if (!m) return null;
  const orderId = Number(m[1]);
  const exp = Number(m[2]);
  if (exp * 1000 <= now) return null;
  const given = Buffer.from(m[4]!);
  const expected = Buffer.from(signature(orderId, exp, m[3]!));
  return given.length === expected.length && timingSafeEqual(given, expected) ? orderId : null;
}

/** Whether a token (verified by `verifyOrderLink`) went through a store member's hands. Such a link never decides where money goes. */
export const isStoreIssuedLink = (token: string): boolean => TOKEN_RE.exec(token)?.[3] === "s";

/** Status page data for a valid token: that order only, no address beyond the area label, no phone. */
export async function getOrderForLink(exec: Executor, token: string, now = Date.now()) {
  const orderId = verifyOrderLink(token, now);
  if (!orderId) return null;
  // Cross-store resolver (ADR-0005 §4): the signed order id → its store, nothing else; then the store context.
  const storeId = await resolveOrderStore(exec, orderId);
  if (storeId === null) return null;
  return withStore(exec, storeId, async (tx) => {
    const [o] = await tx
      .select({
        id: order.id,
        storeId: order.storeId,
        storeName: store.name,
        // Public (it names the storefront): a store host serves only its own store's link (T-103).
        storeSlug: store.slug,
        status: order.status,
        paymentMethod: order.paymentMethod,
        hasPhysical: order.hasPhysical,
        hasDigital: order.hasDigital,
        courier: order.courier,
        trackingNumber: order.trackingNumber,
        destinationAreaLabel: order.destinationAreaLabel,
        subtotal: order.subtotal,
        shippingFee: order.shippingFee,
        goodsDiscount: order.goodsDiscount,
        shippingDiscount: order.shippingDiscount,
        total: order.total,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        /** T-222: the number of the order that took its place. */
        replacedBy: replacedBy('"order"'),
      })
      .from(order)
      .innerJoin(store, eq(store.id, order.storeId))
      .where(eq(order.id, orderId));
    if (!o) return null;
    const lines = await tx
      .select({ variantId: orderLine.variantId, productTitle: orderLine.productTitle, variantTitle: orderLine.variantTitle, quantity: orderLine.quantity, lineTotal: orderLine.lineTotal })
      .from(orderLine)
      .where(and(eq(orderLine.storeId, o.storeId), eq(orderLine.orderId, o.id)))
      .orderBy(asc(orderLine.variantId));
    const { storeId: _storeId, ...safe } = o;
    return { ...safe, lines, ...(await orderPaymentOutcome(tx, storeId, o.id)) };
  });
}

/** T-107: how the seller refunded, in the buyer's words (buyer screens and mails never name the seller's provider accounts). */
export const BUYER_REFUND_METHOD_LABEL: Record<SellerRefundMethod, string> = { bank_transfer: "Transfer bank", autolaris: "Ke metode pembayaranmu", cash: "Tunai", other: "Cara lain" };

/** Buyer-facing status wording (a held COD order is still "waiting for the seller" to the buyer). */
export const BUYER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_confirmation: "Menunggu konfirmasi penjual",
  on_hold: "Menunggu konfirmasi penjual",
  awaiting_payment: "Menunggu pembayaran",
  placed: "Dikonfirmasi",
  processing: "Sedang disiapkan",
  shipped: "Dikirim",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  returned: "Dikembalikan ke penjual",
};

// ── Templates ──────────────────────────────────────────────────────────────

const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
export const rupiah = (n: number) => idr.format(n);
/** HTML-escape every interpolated value (titles, names, labels, tracking numbers come from users). */
export const escapeHtml = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const origins = () => surfaceOriginsFromEnv(process.env);

type OrderForMail = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;
async function loadOrder(exec: Executor, storeId: number, orderId: number) {
  const [o] = await exec
    .select({
      id: order.id,
      storeName: store.name,
      storeSlug: store.slug,
      status: order.status,
      paymentMethod: order.paymentMethod,
      hasPhysical: order.hasPhysical,
      hasDigital: order.hasDigital,
      buyerName: order.buyerName,
      buyerEmail: order.buyerEmail,
      courier: order.courier,
      trackingNumber: order.trackingNumber,
      destinationAreaLabel: order.destinationAreaLabel,
      subtotal: order.subtotal,
      shippingFee: order.shippingFee,
      goodsDiscount: order.goodsDiscount,
      shippingDiscount: order.shippingDiscount,
      total: order.total,
      replacesOrderId: order.replacesOrderId,
      replacedBy: replacedBy('"order"'),
    })
    .from(order)
    .innerJoin(store, eq(store.id, order.storeId))
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o) return null;
  const lines = await exec
    .select({ productTitle: orderLine.productTitle, variantTitle: orderLine.variantTitle, quantity: orderLine.quantity, lineTotal: orderLine.lineTotal })
    .from(orderLine)
    .where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId)))
    .orderBy(asc(orderLine.variantId));
  // T-137 (C-P9): an own-account COD order states the COD fee the buyer bears and the amount the courier collects, through the confirmation
  // page's own `orderBill`. A platform-held order has no bearer and no expected COD fee (`order_financials_money_mode_chk`), so its bill adds
  // nothing. A dynamic import: checkout.ts imports this module.
  const { orderBill } = await import("../../seller/commerce/checkout.ts");
  const bill = o.paymentMethod === "cod" ? await orderBill(exec, storeId, orderId) : null;
  // T-113 (decision 37): a bank-transfer order carries the destination accounts it froze at submit; the mail shows them with the exact total.
  const [bank] = o.paymentMethod === "bank_transfer" ? await exec.select({ accounts: orderBankTransfer.accounts, expiresAt: bankTransferDeadline(), uniqueCode: orderBankTransfer.uniqueCode }).from(orderBankTransfer).where(and(eq(orderBankTransfer.storeId, storeId), eq(orderBankTransfer.orderId, orderId))) : [];
  return { ...o, lines, paymentExpired: (await orderPaymentOutcome(exec, storeId, orderId)).paymentExpired, bank: bank ?? null, cod: bill && bill.codFeeIdr > 0 ? { codFeeIdr: bill.codFeeIdr, billIdr: bill.billIdr } : null };
}
const wib = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const wibDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
/** "16 Des 2026": a stored YYYY-MM-DD day as the order page shows it (`tanggalIso` in apps/web/src/lib/format.ts, which a client bundle imports). */
const wibDay = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? wibDate.format(new Date(`${ymd}T00:00:00+07:00`)) : ymd);

/** What a refund mail says of the refund: amount, day and method. The seller's note and reference are never read here (as on the order page). */
type RefundForMail = { amountIdr: number; refundedOn: string; method: SellerRefundMethod };
async function loadRefund(exec: Executor, storeId: number, orderId: number, refundId: number): Promise<RefundForMail | null> {
  const [r] = await exec
    .select({ amountIdr: orderSellerRefund.amountIdr, refundedOn: orderSellerRefund.refundedOn, method: orderSellerRefund.method })
    .from(orderSellerRefund)
    .where(and(eq(orderSellerRefund.storeId, storeId), eq(orderSellerRefund.orderId, orderId), eq(orderSellerRefund.id, refundId)));
  return r ?? null;
}
/** What the buyer transfers: the order total plus the unique code (T-204). */
const transferIdr = (bank: { uniqueCode: number | null }, total: number) => total + (bank.uniqueCode ?? 0);
/** The transfer instruction of a bank-transfer order: the exact amount, its unique code when the order has one, and every frozen destination account. */
function bankLines(o: OrderForMail): string[] {
  if (!o.bank) return [];
  if (o.total === 0) return ["Voucher menutup seluruh tagihan, jadi tidak ada yang perlu ditransfer."];
  const code = o.bank.uniqueCode ?? 0;
  return [
    `Transfer tepat ${rupiah(o.total + code)}${code ? ` (total pesanan ${rupiah(o.total)} + kode unik ${rupiah(code)})` : ""} ke salah satu rekening ${o.storeName} berikut sebelum ${wib.format(o.bank.expiresAt)} WIB:`,
    ...o.bank.accounts.map((a) => `- ${a.bankCode} ${a.accountNumber} a.n. ${a.holderName}`),
    "Setelah transfer, kirim foto bukti transfer di halaman status pesanan. Pesanan diproses setelah penjual mengonfirmasi dana masuk.",
  ];
}

/** Subject + lead paragraph per event and recipient; the order summary and link are appended by `renderMail`. */
function copy(event: OrderMailEvent, recipient: NotifyRecipient, o: OrderForMail, refund?: RefundForMail, rejectReason?: string): { subject: string; lead: string[] } {
  const n = `#${o.id}`;
  if (recipient === "buyer") {
    switch (event) {
      case "refunded": {
        if (!refund) throw new Error("a refund mail needs its refund");
        // The refunded day is a WIB calendar day typed by the seller: read at WIB midnight, as the order page does.
        const day = wibDay(refund.refundedOn);
        return {
          subject: `Refund pesanan ${n} dari ${o.storeName}`,
          lead: [
            `Halo ${o.buyerName}, ${o.storeName} mencatat refund untuk pesananmu.`,
            `Refund ${rupiah(refund.amountIdr)} · ${day} · ${BUYER_REFUND_METHOD_LABEL[refund.method]}`,
            `Dibayar langsung oleh ${o.storeName} dan dicatat pada pesanan ini. Hubungi penjual bila belum kamu terima.`,
          ],
        };
      }
      case "paid":
        return {
          subject: `Pembayaran pesanan ${n} sudah diterima ${o.storeName}`,
          lead: [
            `Halo ${o.buyerName}, ${o.storeName} sudah mengonfirmasi transfermu${o.bank ? ` sebesar ${rupiah(transferIdr(o.bank, o.total))}` : ""} untuk pesanan ${n}.`,
            ...(o.hasPhysical ? ["Pesananmu akan segera disiapkan."] : []),
            ...(o.hasDigital ? ["Produk digitalnya bisa dibuka di halaman status pesanan, bagian Akses produk digital."] : []),
          ],
        };
      case "proof_rejected": {
        if (!rejectReason || !o.bank) throw new Error("a rejected proof mail needs its reason and its transfer");
        const open = o.bank.expiresAt.getTime() > Date.now();
        return {
          subject: `Bukti transfer pesanan ${n} belum bisa diterima`,
          lead: [
            `Halo ${o.buyerName}, ${o.storeName} sudah mengecek bukti transfermu dan belum bisa menerimanya.`,
            `Alasan dari penjual: ${rejectReason}`,
            ...(open
              ? [`Kirim bukti yang baru di halaman status pesanan sebelum ${wib.format(o.bank.expiresAt)} WIB. Jumlah transfernya tepat ${rupiah(transferIdr(o.bank, o.total))}. Bila kamu sudah mentransfer, jangan transfer lagi, cukup kirim bukti yang benar.`]
              : ["Batas waktu bayar pesanan ini sudah lewat, jadi bukti baru tidak bisa dikirim. Hubungi penjual bila kamu sudah mentransfer."]),
          ],
        };
      }
      case "created":
        return {
          // T-222: the one message about a changed order; the old one sends no cancellation.
          subject: o.replacesOrderId ? `Pesanan #${o.replacesOrderId} di ${o.storeName} diubah menjadi ${n}` : `Pesanan ${n} di ${o.storeName} diterima`,
          lead: [
            o.replacesOrderId
              ? `Halo ${o.buyerName}, ${o.storeName} mengubah pesananmu. Pesanan ${n} di bawah ini menggantikan pesanan #${o.replacesOrderId}, yang tidak berlaku lagi.`
              : `Halo ${o.buyerName}, pesananmu di ${o.storeName} sudah kami terima.`,
            ...(o.paymentMethod === "cod"
              ? ["Bayar di tempat (COD) saat barang tiba. Penjual akan menghubungi nomor HP kamu untuk konfirmasi sebelum pesanan dikirim."]
              : o.bank
                ? bankLines(o)
                : ["Selesaikan pembayaran transfer sesuai instruksi di halaman konfirmasi; pesanan diproses setelah pembayaran dikonfirmasi penjual."]),
          ],
        };
      case "confirmed":
        return { subject: `Pesanan ${n} dikonfirmasi oleh ${o.storeName}`, lead: [`Halo ${o.buyerName}, pesananmu sudah dikonfirmasi penjual dan akan segera disiapkan.`] };
      case "shipped":
        return {
          subject: `Pesanan ${n} dikirim · resi ${o.trackingNumber ?? "-"}`,
          lead: [`Halo ${o.buyerName}, pesananmu sudah dikirim dengan ${o.courier}.`, `Nomor resi: ${o.trackingNumber ?? "-"}`],
        };
      case "cancelled":
        return { subject: `Pesanan ${n} dibatalkan`, lead: [`Halo ${o.buyerName}, pesananmu di ${o.storeName} dibatalkan${o.paymentExpired ? " otomatis karena pembayaran belum diterima sampai batas waktu. Bila kamu sudah membayar, hubungi penjual" : ". Hubungi penjual bila ada pertanyaan"}.`] };
    }
  }
  switch (event) {
    case "created":
      if (o.replacesOrderId)
        return { subject: `[${o.storeName}] Pesanan #${o.replacesOrderId} diubah menjadi ${n}`, lead: [`Pesanan ${n} dari ${o.buyerName} menggantikan pesanan #${o.replacesOrderId}, yang sudah ditutup. Kirim hanya pesanan ${n}.`] };
      return o.paymentMethod === "cod"
        ? {
            subject: `[${o.storeName}] Pesanan COD ${n} menunggu konfirmasi`,
            lead: [`Pesanan COD baru dari ${o.buyerName}.`, "Hubungi pembeli untuk konfirmasi, lalu tandai pesanan sebagai dikonfirmasi di Seller Admin sebelum diproses."],
          }
        : o.bank && o.total === 0
          ? { subject: `[${o.storeName}] Pesanan baru ${n} sudah lunas`, lead: [`Pesanan baru dari ${o.buyerName}. Voucher menutup seluruh tagihan, jadi tidak ada transfer yang perlu dicek.`] }
        : o.bank
          ? { subject: `[${o.storeName}] Pesanan transfer bank ${n} menunggu pembayaran`, lead: [`Pesanan transfer bank baru dari ${o.buyerName}, ${o.bank.uniqueCode ? `jumlah transfer ${rupiah(o.total + o.bank.uniqueCode)} (termasuk kode unik ${rupiah(o.bank.uniqueCode)})` : `total ${rupiah(o.total)}`}.`, "Cek mutasi rekeningmu; setelah dana masuk, konfirmasi transfer pada pesanan di Seller Admin (dengan alasan). Bukti dari pembeli saja tidak mengubah status pesanan."] }
          : { subject: `[${o.storeName}] Pesanan baru ${n} menunggu pembayaran`, lead: [`Pesanan transfer baru dari ${o.buyerName}.`, "Tandai sudah dibayar di Seller Admin setelah pembayaran masuk."] };
    case "cancelled":
      return { subject: `[${o.storeName}] Pesanan ${n} dibatalkan`, lead: [`Pesanan ${n} dari ${o.buyerName} dibatalkan${o.paymentExpired ? " otomatis karena pembayaran belum diterima sampai batas waktu" : ""}; stok sudah dikembalikan.`] };
    default:
      return { subject: `[${o.storeName}] Pesanan ${n}: ${BUYER_STATUS_LABEL[o.status]}`, lead: [`Status pesanan ${n} dari ${o.buyerName} sekarang: ${BUYER_STATUS_LABEL[o.status]}.`] };
  }
}

/** Plain text + simple inline-styled HTML (no external assets); every value is escaped in the HTML. `buyerOrigin`: the store's primary address (T-15). */
export function renderMail(event: OrderMailEvent, recipient: NotifyRecipient, o: OrderForMail, to: string, refund?: RefundForMail, buyerOrigin = storeLinks(o.storeSlug).origin, rejectReason?: string): Mail {
  const { subject, lead } = copy(event, recipient, o, refund, rejectReason);
  // A cancelled order is not collected, so its mails leave out what the courier would have collected (T-137).
  const cod = event === "cancelled" ? null : o.cod;
  // The buyer's signed status page lives on the store's own host (ADR-0014 decisions 5 and 7, T-103); the seller's link on Seller Admin.
  const link = recipient === "buyer" ? `${buyerOrigin}/o/${signOrderLink(o.id)}` : `${origins().appOrigin}/seller/orders/${o.id}`;
  const linkLabel = recipient === "buyer" ? "Lihat status pesanan" : "Buka pesanan di Seller Admin";
  const route = o.hasPhysical && o.courier && o.destinationAreaLabel ? `${o.courier} ke ${o.destinationAreaLabel}` : null;
  const text = [
    ...lead,
    "",
    `Pesanan #${o.id} · ${o.storeName}`,
    ...o.lines.map((l) => `- ${l.productTitle} · ${l.variantTitle} × ${l.quantity} = ${rupiah(l.lineTotal)}`),
    `Subtotal ${rupiah(o.subtotal)}`,
    ...(o.goodsDiscount > 0 ? [`Diskon barang -${rupiah(o.goodsDiscount)}`] : []),
    ...(o.hasPhysical ? [`Ongkir ${rupiah(o.shippingFee)}${o.shippingDiscount > 0 ? ` (sudah dipotong diskon ongkir ${rupiah(o.shippingDiscount)})` : ""}`] : []),
    `Total ${rupiah(o.total)}`,
    ...(cod ? [`Biaya COD ${rupiah(cod.codFeeIdr)}`, `Dibayar ke kurir ${rupiah(cod.billIdr)}`] : []),
    ...(route ? [`Pengiriman: ${route}${o.trackingNumber ? ` · resi ${o.trackingNumber}` : ""}`] : []),
    "",
    `${linkLabel}: ${link}`,
    "",
    "Email ini dikirim otomatis oleh Bukalaris. Jangan membalas email ini.",
  ].join("\n");
  const html = [
    '<!doctype html><html lang="id"><body style="margin:0;padding:16px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;background:#fff">',
    '<div style="max-width:560px;margin:0 auto">',
    ...lead.map((p) => `<p style="margin:0 0 12px">${escapeHtml(p)}</p>`),
    `<h2 style="font-size:16px;margin:20px 0 8px">Pesanan #${escapeHtml(o.id)} · ${escapeHtml(o.storeName)}</h2>`,
    '<table style="width:100%;border-collapse:collapse;font-size:14px">',
    ...o.lines.map(
      (l) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${escapeHtml(l.productTitle)} · ${escapeHtml(l.variantTitle)} × ${escapeHtml(l.quantity)}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${escapeHtml(rupiah(l.lineTotal))}</td></tr>`,
    ),
    `<tr><td style="padding:6px 0">Subtotal</td><td style="padding:6px 0;text-align:right">${escapeHtml(rupiah(o.subtotal))}</td></tr>`,
    ...(o.goodsDiscount > 0 ? [`<tr><td style="padding:6px 0">Diskon barang</td><td style="padding:6px 0;text-align:right">-${escapeHtml(rupiah(o.goodsDiscount))}</td></tr>`] : []),
    ...(o.hasPhysical ? [`<tr><td style="padding:6px 0">Ongkir${o.shippingDiscount > 0 ? ` (diskon ongkir ${escapeHtml(rupiah(o.shippingDiscount))})` : ""}</td><td style="padding:6px 0;text-align:right">${escapeHtml(rupiah(o.shippingFee))}</td></tr>`] : []),
    `<tr><td style="padding:6px 0;font-weight:600">Total</td><td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(rupiah(o.total))}</td></tr>`,
    ...(cod
      ? [
          `<tr><td style="padding:6px 0">Biaya COD</td><td style="padding:6px 0;text-align:right">${escapeHtml(rupiah(cod.codFeeIdr))}</td></tr>`,
          `<tr><td style="padding:6px 0;font-weight:600">Dibayar ke kurir</td><td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(rupiah(cod.billIdr))}</td></tr>`,
        ]
      : []),
    "</table>",
    ...(route ? [`<p style="margin:12px 0;font-size:14px">Pengiriman: ${escapeHtml(route)}${o.trackingNumber ? ` · resi <strong>${escapeHtml(o.trackingNumber)}</strong>` : ""}</p>`] : []),
    `<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;text-decoration:none;border-radius:6px">${linkLabel}</a></p>`,
    `<p style="margin:0;font-size:12px;color:#666">Email ini dikirim otomatis oleh Bukalaris. Jangan membalas email ini.</p>`,
    "</div></body></html>",
  ].join("");
  return { to, subject, text, html, order: { id: o.id, recipient } };
}

// ── Job handler ────────────────────────────────────────────────────────────

const notifyPayload = z
  .object({ orderId: z.number().int().positive(), event: z.enum(ORDER_MAIL_EVENTS), recipient: z.enum(NOTIFY_RECIPIENTS), refundId: z.number().int().positive().optional(), proofId: z.uuid().optional() })
  .refine((p) => (p.event === "refunded") === (p.refundId !== undefined), "a refund mail names its refund, and only a refund mail does")
  .refine((p) => p.event !== "refunded" || p.recipient === "buyer", "a refund mail goes to the buyer")
  .refine((p) => (p.event === "proof_rejected") === (p.proofId !== undefined), "a rejected proof mail names its proof, and only that mail does");

/** Intent and order_notification commit together; the mail.deliver worker performs external I/O after commit. */
let mailerFor: (exec: Executor) => Mailer = dbMailer;
export function setNotifyMailer(factory: (exec: Executor) => Mailer): void {
  mailerFor = factory;
}

/** Owners of the store receive seller mail (seller notification preferences are out of scope, T-36). */
export const ownerEmails = (exec: Executor, storeId: number): Promise<string[]> => memberEmails(exec, storeId, ["owner"]);
async function memberEmails(exec: Executor, storeId: number, roles: ("owner" | "staff")[]): Promise<string[]> {
  const rows = await exec
    .select({ email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.storeId, storeId), inArray(membership.role, roles)))
    .orderBy(asc(user.email));
  return rows.map((r) => r.email.toLowerCase());
}
/** A plain mail to every owner of the store, committed with the caller's transaction (a proof to check, a payment to refund). */
export async function notifyOwners(tx: Executor, storeId: number, subject: string, text: string): Promise<void> {
  for (const to of new Set(await ownerEmails(tx, storeId))) await dbMailer(tx).send({ to, subject, text });
}

/**
 * ROLE-3: who owns a store changed. Call it in the transaction of the change and BEFORE its write, so an owner who is demoted or removed is still told; the
 * way to Bukalaris stands in it because that person can no longer open the store.
 */
export async function mailOwnerChange(tx: Executor, storeId: number, storeName: string, what: string): Promise<void> {
  const { whatsapp, email } = supportContact();
  const support = [email, whatsapp && `https://wa.me/${whatsapp}`].filter(Boolean).join(" atau ");
  await notifyOwners(tx, storeId, `Pemilik toko ${storeName} berubah`, [
    `${what} pada ${wib.format(new Date())} WIB.`,
    "",
    "Kalau kamu tahu soal ini, tidak perlu melakukan apa-apa.",
    `Bukan kamu? Segera ganti kata sandi akunmu: ${surfaceOriginsFromEnv(process.env).appOrigin}/account/security`,
    `Tidak bisa membuka toko lagi? Hubungi Bukalaris${support ? `: ${support}` : "."}`,
  ].join("\n"));
}

/** Going back from this order over the ones it replaced: the last whose mail left, or the first of all. */
async function lastTold(tx: Executor, storeId: number, orderId: number): Promise<number> {
  const [o] = await tx.select({ before: order.replacesOrderId }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o?.before) return orderId;
  const [told] = await tx.select({ id: orderNotification.id }).from(orderNotification).where(and(eq(orderNotification.storeId, storeId), eq(orderNotification.orderId, orderId), eq(orderNotification.recipient, "buyer"), eq(orderNotification.event, "created")));
  return told ? orderId : lastTold(tx, storeId, o.before);
}

registerHandler(ORDER_NOTIFY, async ({ db }, j) => {
  const { orderId, event, recipient, refundId, proofId } = notifyPayload.parse(j.payload);
  await db.transaction(async (tx) => {
    // T-141: read the order in the transaction that records the notification, under a share lock. A redaction locks the order before it overwrites anything
    // (`scrubOrders`), so it either commits first (this reads no buyer address) or waits for this commit (its overwrite then finds this row). Share, not
    // key share: key share would not wait for a plain update of the order, the only lock retention and the restore replay took before the T-141 review.
    const [held] = await tx.select({ id: order.id }).from(order).where(and(eq(order.storeId, j.storeId), eq(order.id, orderId))).for("share");
    if (!held) return;
    const o = await loadOrder(tx, j.storeId, orderId);
    if (!o) return;
    const refund = refundId === undefined ? undefined : await loadRefund(tx, j.storeId, orderId, refundId);
    if (refund === null) return;
    // The order may have been paid or cancelled since: then asking for a new proof would be wrong.
    if (event === "proof_rejected" && o.status !== "awaiting_payment") return;
    // T-222: changed again before the mail of the change left: the buyer knows the order whose mail did leave, or else the first one.
    if (event === "created" && recipient === "buyer" && o.replacesOrderId) o.replacesOrderId = await lastTold(tx, j.storeId, o.replacesOrderId);
    // T-222: changed before this left; the mail of the new order says so, and nobody pays for this one.
    if (event === "created" && o.replacedBy) return;
    const [proof] = proofId === undefined ? [] : await tx.select({ reason: paymentProof.rejectReason }).from(paymentProof).where(and(eq(paymentProof.storeId, j.storeId), eq(paymentProof.orderId, orderId), eq(paymentProof.id, proofId)));
    if (proofId !== undefined && !proof?.reason) return;
    const addresses = recipient === "buyer" ? (o.buyerEmail ? [o.buyerEmail] : []) : await memberEmails(tx, j.storeId, event === "created" ? ["owner", "staff"] : ["owner"]); // a helper handles new orders; everything else is the owner's
    const mailer = mailerFor(tx);
    for (const to of addresses) {
      const [fresh] = await tx
        .insert(orderNotification)
        .values({ storeId: j.storeId, orderId, event, recipient, toEmail: to, refundId: refundId ?? null, proofId: proofId ?? null })
        .onConflictDoNothing()
        .returning({ id: orderNotification.id });
      if (!fresh) continue; // already notified (re-run after a lost lease)
      // Durable mail intent commits with the unique notification. No external I/O in this transaction.
      await mailer.send(renderMail(event, recipient, o, to, refund, (await primaryStoreLinks(tx, o.storeSlug)).origin, proof?.reason ?? undefined));
    }
  });
});
