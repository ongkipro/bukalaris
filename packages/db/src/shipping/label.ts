import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { hit } from "../platform/rate-limit.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { order, orderRedaction, shipment } from "../schema.ts";
import { scrubProviderText } from "./copy.ts";
import { cancelPending, TERMINAL } from "./fulfillment.ts";
import { MengantarError } from "./mengantar/client.ts";
import { sellerAccount } from "./rules.ts";
import { sellerMengantar } from "./seller.ts";

// T-162: the courier's own label (PDF) of a parcel booked on the store's account. The account makes it in the background (official documentation
// 2.4.0, "Print Label PDF"): one request, then reads until it is ready. The address of the finished file shows the buyer's data to anyone for 15
// minutes, so it goes to the browser that asked and nowhere else: not into a row, a log line or an error.

/** The documented layouts for one order that are not limited to J&T and SPX. A courier that cannot use one answers with the reason. */
export const LABEL_FORMATS = ["thermal-10x15", "thermal-10x10", "thermal-8x6", "normal-1"] as const;
export type LabelFormat = (typeof LABEL_FORMATS)[number];
export const LABEL_FORMAT_LABEL: Record<LabelFormat, string> = { "thermal-10x15": "Thermal 10x15", "thermal-10x10": "Thermal 10x10", "thermal-8x6": "Thermal 8x6", "normal-1": "Kertas biasa" };
/** RL-LABEL: the provider's own limit per account. Prints from its panel count there too, so its 429 has the last word. */
export const LABEL_LIMIT = { limit: 8, windowSec: 60 } as const;
/** How long one click waits, and the pause between two reads ("a few seconds apart"). In the provider's sandbox a label took about 25 seconds. */
export const LABEL_WAIT = { totalMs: 30_000, everyMs: 3_000 };

const LABEL_UNKNOWN_MESSAGE = "Label ini tidak dikenal. Klik Cetak label untuk membuat yang baru.";
const labelInput = z.strictObject({
  format: z.enum(LABEL_FORMATS, { error: "Pilih ukuran label." }).default("thermal-10x15"),
  /** A label asked for earlier that was not ready in time: it is read again instead of being asked for again. */
  generationId: z.string().regex(/^[A-Za-z0-9_-]{1,64}\.[a-f0-9]{32}$/, LABEL_UNKNOWN_MESSAGE).optional(),
});
/** The address of the finished file, or the id of a label that needs more time. */
export type PrintedLabel = { url: string } | { generationId: string };

/** A waiting label's id as the browser gets it: bound to its order with the store's own key, so it cannot fetch the label of another order. */
const boundId = (key: string, orderId: number, id: string) => `${id}.${createHmac("sha256", key).update(`bukalaris:label\0${orderId}\0${id}`).digest("hex").slice(0, 32)}`;
function openBoundId(key: string, orderId: number, bound: string): string {
  const id = bound.slice(0, bound.lastIndexOf("."));
  if (!timingSafeEqual(Buffer.from(boundId(key, orderId, id)), Buffer.from(bound))) throw new DomainError("label_unknown", LABEL_UNKNOWN_MESSAGE);
  return id;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** An error that says nothing about the label itself: no answer, a busy server, or too many calls. */
const unanswered = (err: unknown) => err instanceof MengantarError && (err.code === "network" || err.code === "timeout" || err.status === 429 || err.status >= 500);
/** The seller's sentence for a refused request or read. The provider's error is not attached: its body could carry the address of the file. */
function labelRefusal(err: unknown): unknown {
  if (!(err instanceof MengantarError)) return err;
  const said = scrubProviderText(err.message.replace(/^Mengantar: /, ""));
  if (err.status === 429) return new DomainError("rate_limited", "Batas cetak label akun kurir sudah tercapai: 8 label per menit, termasuk yang dicetak dari akun kurir. Tunggu satu menit, lalu coba lagi.");
  if (unanswered(err)) return new DomainError("label_unanswered", "Akun kurir belum menjawab permintaan label. Coba lagi sebentar lagi.");
  if (err.status === 404 || /not belong/i.test(err.message)) return new DomainError("label_order_unknown", "Akun kurir toko tidak menemukan order atau label ini. Bila kunci toko sudah diganti ke akun lain, cetak labelnya dari akun kurir tempat order ini dibuat.");
  if (err.status === 401 || err.status === 403) return new DomainError("label_key_refused", "Akun kurir menolak kunci toko ini, jadi label belum bisa dibuat. Biasanya karena kunci sudah tidak aktif atau alamat IP server Bukalaris belum diizinkan. Pemilik toko perlu memeriksanya di akun kurir dan di halaman Akun & rekening.");
  if (err.code === "invalid_shape") return new DomainError("label_unreadable", "Jawaban akun kurir tentang label ini tidak terbaca. Cetak labelnya dari akun kurir.");
  return new DomainError("label_refused", `Akun kurir menolak membuat label. Alasan dari penyedia: "${said}".`);
}

/**
 * The courier's label of one parcel of this store: the same access as the packing slip (`orders.read`, store scope), and only for a parcel booked
 * on the store's own account that has a waybill and is still on its way. Waits a bounded time; a label that takes longer keeps its id for the
 * next click.
 */
export async function printCourierLabel(scope: SellerScope, orderId: number, raw: unknown = {}, wait: typeof LABEL_WAIT = LABEL_WAIT): Promise<PrintedLabel> {
  requireCap(scope, "orders.read");
  const input = labelInput.parse(raw);
  const parcel = await inStore(scope, async ({ exec: tx }) => {
    const [row] = await tx
      .select({ kind: order.shippingAccountKind, redacted: orderRedaction.orderId, status: shipment.status, providerOrderId: shipment.providerOrderId, waybill: shipment.trackingNumber, courierCode: shipment.courierCode })
      .from(order)
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    if (!row) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (row.redacted !== null) throw new DomainError("redacted", "Data pembeli pesanan ini sudah dihapus.");
    const { providerOrderId, waybill, courierCode, status } = row;
    if (row.kind !== "seller_owned" || !providerOrderId || !waybill || !courierCode || !status || TERMINAL.includes(status)) throw new DomainError("no_label", "Label resmi hanya ada untuk paket yang dibooking di akun kurir toko, sudah punya resi, dan belum selesai.");
    if (cancelPending({ status, providerOrderId })) throw new DomainError("cancel_pending", "Booking paket ini sedang dibatalkan, jadi labelnya tidak dicetak.");
    const own = await sellerAccount(tx, scope.storeId);
    if (own?.status !== "active") throw new DomainError("awaiting_account", "Kunci akun kurir toko belum terhubung.");
    if (!input.generationId) {
      const { count, retryAfterSec } = await hit(tx, `label:store:${scope.storeId}`, LABEL_LIMIT);
      if (count > LABEL_LIMIT.limit) throw new DomainError("rate_limited", `Akun kurir membatasi cetak label: ${LABEL_LIMIT.limit} per menit. Coba lagi dalam ${retryAfterSec} detik.`);
    }
    return { providerOrderId, courierCode, environment: own.environment };
  });
  const { openProviderKey } = await import("../payments/provider-accounts.ts"); // loaded on use, as in rules.ts
  const key = await openProviderKey(scope, "mengantar");
  let id = input.generationId && openBoundId(key, orderId, input.generationId);
  const client = await sellerMengantar(scope.exec, key, parcel.environment);
  const until = Date.now() + wait.totalMs;
  try {
    if (!id) {
      id = await client.requestLabel({ ...parcel, format: input.format });
      await pause(wait.everyMs);
    }
    for (;;) {
      const label = await client.label(id).catch((err: unknown) => {
        if (unanswered(err)) return { state: "waiting" as const };
        throw err;
      });
      if (label.state === "ready") return { url: label.url };
      if (label.state === "failed") throw new DomainError("label_failed", `Akun kurir gagal membuat label ini. Alasan dari penyedia: "${scrubProviderText(label.reason) || "tidak disebutkan"}". Coba lagi, atau cetak labelnya dari akun kurir.`);
      if (Date.now() + wait.everyMs > until) return { generationId: boundId(key, orderId, id) };
      await pause(wait.everyMs);
    }
  } catch (err) {
    throw labelRefusal(err);
  }
}

/** One label of a run over several parcels. `later`: the account's limit per minute is used up, ask again after `retryAfterSec`. */
export type LabelStep =
  | { orderId: number; outcome: "ready"; url: string }
  | { orderId: number; outcome: "waiting"; generationId: string }
  | { orderId: number; outcome: "later"; retryAfterSec: number }
  | { orderId: number; outcome: "failed"; message: string };
/**
 * The next step for one parcel of a run ("Label kurir" in the shipping queue). The browser asks parcel by parcel, so a label that cannot be made is a line
 * of its own and the others go on; each step waits only for one read. Nothing remembers which labels were made (D-87 item 6).
 */
export async function labelStep(scope: SellerScope, orderId: number, raw: unknown = {}, everyMs: number = LABEL_WAIT.everyMs): Promise<LabelStep> {
  try {
    const label = await printCourierLabel(scope, orderId, raw, { totalMs: everyMs, everyMs });
    return "url" in label ? { orderId, outcome: "ready", url: label.url } : { orderId, outcome: "waiting", generationId: label.generationId };
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    return err.code === "rate_limited" ? { orderId, outcome: "later", retryAfterSec: 15 } : { orderId, outcome: "failed", message: err.message };
  }
}
