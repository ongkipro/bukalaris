import { Code } from "@/components/console-section";
import { capabilityLabel } from "@/lib/console-labels";
import { angka, rupiah, tanggal, tanggalIso } from "@/lib/format";
import type { AuditNames, InboxItem } from "@bukalaris/db";
import type { ReactNode } from "react";

/** The fields of an approval payload in words. A field without a name here is shown under its stored name, never left out. */
const FIELD: Record<string, string> = {
  accountRequestsOpen: "Toko bisa minta dibuatkan akun",
  amountIdr: "Jumlah", bank: "Bank", bankAccountHolder: "Atas nama", bankAccountNumber: "Nomor rekening", bankCode: "Bank", batchId: "Batch", businessRef: "Referensi", capabilities: "Izin", capability: "Izin", caseNumber: "Kasus", coverageEnd: "Masa aktif sampai sebelum", coverageStart: "Masa aktif mulai",
  destination: "Rekening tujuan", destinationAccount: "Nomor rekening", destinationBank: "Bank", destinationHolder: "Atas nama", discountBps: "Diskon persen", discountIdr: "Diskon tetap", dpp3mIdr: "Harga 3 bulan", dpp6mIdr: "Harga 6 bulan", dpp12mIdr: "Harga 1 tahun", durationSeconds: "Lama akses", enabled: "Produksi menyala", endsOn: "Hari VIP terakhir",
  evidence: "Bukti", evidenceRef: "Nomor bukti", expiresAt: "Izin berakhir", fixedIdr: "Margin tetap", holder: "Atas nama", holderMatchesRecipient: "Nama rekening sama dengan penerima", holderNameCheck: "Cek nama rekening", invoiceId: "Tagihan", itemCount: "Jumlah baris",
  kind: "Jenis", monthlyDppIdr: "Harga 1 bulan", noTransferEvidenceNorm: "Nomor bukti yang dicocokkan", noTransferEvidenceRef: "Bukti tidak ada transfer", orderId: "Pesanan", payloadSha256: "Sidik isi batch", payoutId: "Pencairan", percentBps: "Margin persen",
  periodIndex: "Urutan periode", preferPartner: "Pakai akun mitra toko", provider: "Penyedia", reason: "Alasan", refundId: "Refund", requestKey: "Kunci permintaan", replacesStart: "Menggantikan harga terjadwal", revision: "Revisi", roundTo: "Dibulatkan ke", sandboxPassAt: "Lulus uji sandbox", shippingAccountId: "Akun pengiriman", startsOn: "Mulai berlaku", storeId: "Toko", transferDate: "Tanggal transfer", userId: "Akun",
};
const EMPTY = "Tidak diisi";

function value(key: string, v: unknown, names: AuditNames): ReactNode {
  if (v === null && key === "startsOn") return "Langsung setelah dijalankan";
  if (v === null && key === "replacesStart") return "Tidak ada";
  if (v === null || v === "") return key === "expiresAt" || key === "endsOn" ? "Tanpa batas" : EMPTY;
  if (typeof v === "boolean") return v ? "Ya" : "Tidak";
  if (typeof v === "number") {
    if (key.endsWith("Idr") || key === "roundTo") return rupiah(v);
    if (key.endsWith("Bps")) return `${(v / 100).toLocaleString("id-ID")}%`;
    if (key === "durationSeconds") return `${angka(Math.round(v / 60))} menit`;
    return key === "storeId" && names.stores[String(v)] ? `${names.stores[String(v)]} (ID ${v})` : String(v);
  }
  if (Array.isArray(v)) return v.map((x, i) => <span key={i} className="block">{typeof x === "string" ? (key === "capabilities" ? capabilityLabel(x) : x) : JSON.stringify(x)}</span>);
  if (typeof v === "string") {
    if (key === "capability") return <>{capabilityLabel(v)} <Code>{v}</Code></>;
    if (key === "userId") return names.people[v] ? <>{names.people[v]} <Code>{v}</Code></> : <Code>{v}</Code>;
    return /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? tanggal(new Date(v)) : tanggalIso(v);
  }
  return JSON.stringify(v);
}

/** Every field of the approved text; where a live value would be replaced, that value stands in front of the new one. */
export function approvalFacts({ payloadCanonical, before, invoiceNumber }: Pick<InboxItem, "payloadCanonical" | "before" | "invoiceNumber">, names: AuditNames): (readonly [ReactNode, ReactNode])[] {
  const payload: unknown = JSON.parse(payloadCanonical);
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return [["Isi", payloadCanonical]];
  return Object.entries(payload).map(([k, v]) => {
    const now = before && k in before ? before[k] : undefined;
    return [
      FIELD[k] ?? k,
      k === "invoiceId" && invoiceNumber ? <>{invoiceNumber} <Code>{String(v)}</Code></> : now === undefined ? value(k, v, names) : now === v ? <>{value(k, v, names)} <span className="text-muted-foreground">(tetap)</span></> : <><span className="text-muted-foreground"><span className="sr-only">Sebelumnya </span>{value(k, now, names)}</span> <span aria-hidden>→</span><span className="sr-only"> menjadi</span> <strong className="font-semibold">{value(k, v, names)}</strong></>,
    ] as const;
  });
}

/** Where a request without a page of its own leads. */
export const APPROVAL_INBOX = "/admin/approvals?tab=ready";
/** The page whose `ApprovalStep` or form runs an approved request; it also shows whoever decides what the request is about. */
export function approvalPage({ actionKey, targetKind, targetId, affiliateId }: Pick<InboxItem, "actionKey" | "targetKind" | "targetId" | "affiliateId">): string {
  const id = encodeURIComponent(targetId);
  if (/^(payout|refund|affiliate_payout)\./.test(actionKey)) return `/admin/payouts/${targetKind}/${id}`;
  switch (actionKey) {
    case "shipping.margin": return `/admin/shipping?tab=tarif#${targetKind === "shipping_policy" ? "kebijakan" : "margin"}`;
    case "providers.production_on": return targetId === "mengantar" ? "/admin/shipping?tab=akses#produksi" : "/admin/settings/providers";
    case "providers.account_requests_on": return "/admin/shipping?tab=akses#akun-toko";
    case "billing.comp": return `/admin/billing?panel=comp&toko=${id}`; // the store page also needs tenants.read
    case "billing.vip": return `/admin/stores/${id}#kesiapan`;
    case "billing.mark_paid": return `/admin/billing/invoices/${id}#aksi`;
    case "billing.correct_transfer": return `/admin/billing/invoices/${id}#koreksi`;
    case "billing.plan_price": return "/admin/billing?tab=paket#harga";
    case "billing.transfer_account": return "/admin/billing?tab=paket#rekening";
    case "cod.reconcile_release": return `/admin/money/cod-reconciliation/${id}`;
    case "cod.manual_complete": return "/admin/money/cod-reconciliation#manual";
    case "ledger.adjust": return "/admin/money#perlu";
    case "grant.sensitive": return `/admin/staff/${id}#permintaan`;
    case "staff.mfa_reset": return `/admin/staff/${id}#status`;
    case "breakglass.approve": return "/admin/staff/break-glass#permintaan";
    case "mfa.reset": return `${affiliateId ? `/admin/affiliates/${affiliateId}` : `/admin/accounts/seller/${id}`}#menunggu`;
    default: return APPROVAL_INBOX;
  }
}

/** How long a request still lives: "Sisa 3 jam". */
export function timeLeft(until: Date, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((until.getTime() - now) / 60_000));
  return minutes === 0 ? "Hampir habis" : minutes < 60 ? `Sisa ${minutes} menit` : minutes < 48 * 60 ? `Sisa ${Math.floor(minutes / 60)} jam` : `Sisa ${Math.floor(minutes / 1440)} hari`;
}
