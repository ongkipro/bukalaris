import { ConsoleSection, Nothing } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Capped } from "@/components/pager";
import { Timeline } from "@/components/timeline";
import { settlementLabel, storeBillingLabel, type BillingState, type SettlementSource } from "@/lib/billing";
import { capabilityLabel } from "@/lib/console-labels";
import { tanggalIso } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { SUBSCRIPTION_HISTORY_SHOWN, type ConsoleStorePanel } from "@bukalaris/db";
import Link from "next/link";

/** One name per event the billing services and triggers write; an event without a name yet shows its stored code. */
const EVENT: Record<string, string> = {
  subscription_created: "Masa coba dimulai",
  status_changed: "Status langganan berubah",
  coverage_applied: "Masa aktif diberikan",
  invoice_created: "Tagihan dibuat",
  invoice_voided: "Tagihan dibatalkan",
  invoice_lapsed: "Periode lewat tanpa pembayaran",
  invoice_marked_paid: "Tagihan dilunasi lewat transfer",
  attempt_created: "Penjual mulai membayar",
  attempt_accepted: "Instruksi pembayaran terbit",
  attempt_failed: "Instruksi pembayaran gagal",
  attempt_expired: "Instruksi pembayaran kedaluwarsa",
  attempt_paid: "Pembayaran terverifikasi lunas",
  payment_on_void_invoice: "Pembayaran masuk untuk tagihan yang sudah dibatalkan",
  transfer_claimed: "Penjual mengabari sudah transfer",
  transfer_not_found: "Transfer belum bisa dicatat",
  transfer_handled: "Kabar transfer dijawab",
  transfer_corrected: "Transfer yang salah dicatat dikoreksi",
  vip_granted: "Menjadi VIP",
  vip_ended: "VIP selesai",
  trial_extended: "Masa coba diperpanjang",
  notice_trial_ending: "Email: masa coba segera berakhir",
  notice_invoice_ready: "Email: tagihan terbit",
  notice_past_due: "Email: langganan belum dibayar",
  notice_grace_ending: "Email: masa tenggang segera berakhir",
  notice_suspended: "Email: langganan habis",
  notice_reminder: "Email: pengingat tagihan",
  payment_on_covered_invoice: "Pembayaran masuk untuk tagihan yang sudah lunas",
};
const state = (s: string) => storeBillingLabel[s as BillingState] ?? s;
/** A stored period end is the first day after the period. */
const lastDay = (end: string) => tanggalIso(new Date(Date.parse(`${end}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));

/** SA-03: what happened to the subscription (T-199). Read only; money and references stay on the invoice. */
export function SubscriptionHistory({ history }: { history: ConsoleStorePanel["billingHistory"] }) {
  return (
    <ConsoleSection id="riwayat-langganan" title="Riwayat langganan" data-testid="subscription-history">
      {history.state === "hidden" ? <Nothing>Riwayat langganan butuh izin {capabilityLabel("billing.read")}.</Nothing>
        : history.state === "error" ? <EmptyState kind="failed" />
          : history.data.length === 0 ? <Nothing>Belum ada riwayat.</Nothing> : (
            <Timeline
              label="Riwayat langganan"
              items={history.data.map((e) => ({
                key: e.key,
                at: e.createdAt,
                text: (
                  <>
                    <span className="font-medium">{EVENT[e.kind] ?? e.kind}</span>
                    {e.kind === "status_changed" && e.fromStatus && e.toStatus && `: ${state(e.fromStatus)} → ${state(e.toStatus)}`}
                    {e.kind === "coverage_applied" && e.periodEnd && ` sampai ${lastDay(e.periodEnd)}`}
                    {e.invoiceId && <> · <Link href={`/admin/billing/invoices/${e.invoiceId}`} className={inlineLinkClass}>{e.invoiceNumber}</Link></>}
                  </>
                ),
                note: <span className="text-xs text-muted-foreground">{e.by === "system" ? "Sistem" : e.by === "seller" ? "Penjual" : (e.staffName ?? "Tim Bukalaris")}{e.recipients !== null && (e.recipients > 0 ? ` · antre kirim ke ${e.recipients} pemilik` : " · tidak ada penerima")}{e.kind === "coverage_applied" && e.source && ` · ${settlementLabel[e.source as SettlementSource] ?? e.source}`}</span>,
              }))}
            />
          )}
      <Capped shown={history.state === "ok" ? history.data.length : 0} cap={SUBSCRIPTION_HISTORY_SHOWN}>tagihan lengkapnya di halaman Tagihan</Capped>
    </ConsoleSection>
  );
}
