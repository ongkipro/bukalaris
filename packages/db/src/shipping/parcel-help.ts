import { and, eq } from "drizzle-orm";
import { hit } from "../platform/rate-limit.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { order, orderRedaction, shipment } from "../schema.ts";
import { MengantarError } from "./mengantar/client.ts";
import type { ProviderTicket } from "./mengantar/schemas.ts";
import { sellerAccount } from "./rules.ts";
import { sellerMengantar } from "./seller.ts";

// The tickets and the proof of delivery of one parcel, read from the store's own courier account when a member asks for them. Both can show the receiver
// (photos, an address in a message), so they go to the browser that asked and are kept nowhere: no row, no log line.

/** Per store. One look costs up to seven reads at the provider. */
export const PARCEL_HELP_LIMIT = { limit: 6, windowSec: 60 } as const;
/** The tickets shown, the last updated first. */
export const TICKETS_SHOWN = 5;
const TEXT_MAX = 1_000;

const TICKET_TYPE: Record<string, string> = { order: "Kendala pengiriman", rts: "Klaim retur", damaged: "Klaim rusak atau hilang" };
const CATEGORY: Record<string, string> = {
  StuckProgress: "Tidak ada pembaruan", RequestRedelivery: "Minta kirim ulang", RequestUpdateStatus: "Minta status diperbaiki", RequestTakeself: "Mau diambil sendiri",
  CancelShipment: "Minta paket dikembalikan", RequestHold: "Minta paket ditahan", Others: "Lainnya",
};
const TICKET_STATUS: Record<string, string> = { Open: "Menunggu balasan", Replied: "Perlu kamu balas", Pending: "Sedang diproses", Closed: "Ditutup" };
const CLAIM: Record<string, string> = { Pending: "Belum diperiksa", Checking: "Sedang diperiksa", Waiting: "Menunggu", Appeal: "Banding", Approved: "Disetujui", Disapproved: "Ditolak" };
const SENDER: Record<string, string> = { SELLER: "Toko", MENGANTAR: "Mengantar", EXPEDITION: "Kurir", SYSTEM: "Sistem" };

export type ParcelTicket = {
  id: string; subject: string; status: string; claim: string | null; claimAmountIdr: number | null; updatedAt: Date | null;
  messages: { from: string; text: string; at: Date | null; files: string[] }[];
};
export type ParcelProof = { url: string; video: boolean; at: Date | null };
/** Null: that part could not be read, which is never the same as nothing being there. */
export type ParcelHelp = { tickets: ParcelTicket[] | null; proofs: ParcelProof[] | null; problem: string | null };

const clean = (v: string | null | undefined, max = TEXT_MAX) => {
  const t = (v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const instant = (v: string | null | undefined) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
/** Only a plain https address becomes a link. */
const link = (v: unknown): string | null => { try { const u = new URL(String(v)); return u.protocol === "https:" ? u.href : null; } catch { return null; } };
const known = (map: Record<string, string>, v: string | null | undefined) => (v ? (Object.hasOwn(map, v) ? map[v]! : clean(v, 40)) : null);

const ticketView = (t: ProviderTicket): ParcelTicket => ({
  id: clean(t.ticketId, 64),
  subject: known(CATEGORY, t.type === "order" ? t.category : null) ?? known(TICKET_TYPE, t.type) ?? "Tiket",
  status: known(TICKET_STATUS, t.status) ?? "Status tidak terbaca",
  claim: known(CLAIM, t.claimResult),
  claimAmountIdr: Number.isSafeInteger(t.claimAmount) ? t.claimAmount! : null,
  updatedAt: instant(t.updatedAt),
  messages: t.messages.map((m) => ({ from: known(SENDER, m.from) ?? "Pengirim tidak disebut", text: clean(m.message), at: instant(m.createdAt), files: (m.attachments ?? []).flatMap((a) => link(a) ?? []) })),
});

/** What the store's own courier account says about one of its parcels. Reads only: nothing is created, answered or stored. */
export async function parcelHelp(scope: SellerScope, orderId: number): Promise<ParcelHelp> {
  requireCap(scope, "orders.fulfill");
  const parcel = await inStore(scope, async ({ exec: tx }) => {
    const [row] = await tx
      .select({ kind: order.shippingAccountKind, redacted: orderRedaction.orderId, providerOrderId: shipment.providerOrderId, trackingNumber: shipment.trackingNumber, courierCode: shipment.courierCode })
      .from(order)
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    if (!row) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (row.redacted !== null) throw new DomainError("redacted", "Data pembeli pesanan ini sudah dihapus.");
    const { kind, providerOrderId, trackingNumber, courierCode } = row;
    if (kind !== "seller_owned" || !providerOrderId || !trackingNumber || !courierCode) throw new DomainError("no_parcel", "Tiket dan bukti antar hanya ada untuk paket yang dibooking di akun kurir toko dan sudah punya resi.");
    const own = await sellerAccount(tx, scope.storeId);
    if (own?.status !== "active") throw new DomainError("awaiting_account", "Kunci akun kurir toko belum terhubung.");
    const { count, retryAfterSec } = await hit(tx, `parcel-help:store:${scope.storeId}`, PARCEL_HELP_LIMIT);
    if (count > PARCEL_HELP_LIMIT.limit) throw new DomainError("rate_limited", `Terlalu sering dibaca. Coba lagi dalam ${retryAfterSec} detik.`);
    return { providerOrderId, trackingNumber, courierCode, environment: own.environment };
  });
  const { openProviderKey } = await import("../payments/provider-accounts.ts"); // loaded on use, as in rules.ts
  const client = await sellerMengantar(scope.exec, await openProviderKey(scope, "mengantar"), parcel.environment);
  const [tickets, proofs] = await Promise.allSettled([client.tickets({ ...parcel, size: TICKETS_SHOWN }), client.proof(parcel.providerOrderId)]);
  // Only the provider's failures read as "not readable now"; a bug of ours surfaces as one.
  const failures = [tickets, proofs].flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
  const ours = failures.find((e) => !(e instanceof MengantarError));
  if (ours) throw ours;
  const refused = failures.some((e) => e instanceof MengantarError && (e.status === 401 || e.status === 403));
  return {
    tickets: tickets.status === "fulfilled" ? tickets.value.map(ticketView) : null,
    proofs: proofs.status === "fulfilled" ? proofs.value.flatMap((p) => { const url = link(p.url); return url ? [{ url, video: p.video, at: instant(p.at) }] : []; }) : null,
    problem: failures.length === 0 ? null : refused ? "Akun kurir menolak kunci toko ini. Pemilik toko perlu memeriksa kunci dan izinnya di akun kurir." : "Akun kurir belum menjawab dengan jelas. Coba lagi sebentar lagi.",
  };
}
