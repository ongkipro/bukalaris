import { KeepForm } from "@/components/keep-form";
import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { can, gatewayEnabled, sellerPaymentAttempts, type SellerAttemptView } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { confirmPaymentAction, sellerRecheckAction } from "../actions";
import { Disclosure } from "@/components/disclosure";
import { anomalyLabel, attemptStateLabel, savedLabel } from "../labels";

export const metadata = { title: "Transaksi pembayaran — Bukalaris" };

const STATES = [{ value: "", label: "Semua" }, { value: "waiting", label: "Menunggu pembayaran" }, { value: "paid", label: "Lunas" }, { value: "closed", label: "Tidak dibayar" }] as const;

// SC-33 (T-106, ADR-0013 decisions 21 to 27): the store's AutoLaris attempts on its own account, newest first. The owner asks for a status
// check now (RL-PAY-RECHECK) or confirms a payment by hand with a reason and evidence (one record per attempt, never edited). Anomalies (a
// second settled attempt, a payment after the order closed) are shown with what the seller must do. No provider id, fee or callback is shown.

export default async function PaymentTransactionsPage({ searchParams }: PageProps<"/seller/payments/transactions">) {
  const scope = await sellerScope();
  const { error, saved, page, status } = await searchParams;
  const hasGateway = gatewayEnabled();
  if (!can(scope, "finance.confirm_payment")) {
    if (!hasGateway) notFound();
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Transaksi pembayaran" back={{ href: "/seller/payments", label: "Akun & rekening" }} />
        <EmptyState kind="none" title="Hanya untuk pemilik toko" data-testid="transactions-denied" />
      </section>
    );
  }
  const state = STATES.find((s) => s.value && s.value === status)?.value || undefined;
  const list = await sellerPaymentAttempts(scope, parsePage(page), state);
  const { rows, counts, paid } = list;
  if (!hasGateway && counts.all === 0) notFound();
  const address = (query: Record<string, string>) => { const q = new URLSearchParams(query); return `/seller/payments/transactions${q.size ? `?${q}` : ""}`; };
  const savedKey = typeof saved === "string" ? saved : undefined;
  const now = new Date();
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Transaksi pembayaran"
        back={{ href: "/seller/payments", label: "Akun & rekening" }}
        description="Uang masuk langsung ke akun AutoLaris-mu."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? savedLabel[savedKey] : undefined} />
      {counts.all > 0 && (
        <div className="grid gap-4">
          <FilterTabs label="Filter status transaksi" current={state ?? ""} items={STATES.map((s) => ({ ...s, href: address(s.value ? { status: s.value } : {}), count: counts[s.value || "all"] }))} />
          {(state ?? "paid") === "paid" && (
            <p className="flex flex-wrap items-baseline gap-x-3 text-sm" data-testid="transactions-paid">
              <span className="text-muted-foreground">Lunas</span>
              <strong className="text-xl font-semibold tabular-nums">{rupiah(paid.idr)}</strong>
              <span className="text-muted-foreground tabular-nums">{angka(counts.paid)} transaksi{paid.testIdr > 0 && `, termasuk ${rupiah(paid.testIdr)} dari uji coba`}</span>
            </p>
          )}
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState pose="money" filtered={counts.all > 0} title={counts.all > 0 ? "Tidak ada transaksi dengan status ini" : "Belum ada transaksi"} data-testid="transactions-empty" />
      ) : (
        <Panel>
          <ul className="divide-y" data-testid="transactions">
            {rows.map((a) => (
              <AttemptRow key={a.id} a={a} now={now} hasGateway={hasGateway} />
            ))}
          </ul>
        </Panel>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="transaksi" href={(n) => address({ ...(state && { status: state }), ...(n > 1 && { page: String(n) }) })} />
    </section>
  );
}

function AttemptRow({ a, now, hasGateway }: { a: SellerAttemptView; now: Date; hasGateway: boolean }) {
  const state = attemptStateLabel(a, now);
  const open = a.status !== "paid" && !a.manual;
  const checkable = hasGateway && open && a.requestState === "accepted" && a.expiresAt.getTime() > now.getTime() - 24 * 3_600_000;
  return (
    <li className="grid min-w-0 gap-3 py-5 text-sm first:pt-0 last:pb-0" data-testid={`attempt-${a.orderId}-${a.attemptNo}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          <Link href={`/seller/orders/${a.orderId}`} className="underline underline-offset-4">Pesanan #{a.orderId}</Link>
          <span className="text-muted-foreground"> · tagihan ke-{a.attemptNo} · <span className="font-mono">{a.channelCode}</span></span>
        </p>
        <span className="flex flex-wrap gap-1.5">
          {a.environment === "sandbox" && <StatusBadge label="Uji (sandbox)" tone="outline" data-testid="attempt-sandbox" />}
          <StatusBadge label={state.label} tone={state.tone} data-testid="attempt-state" />
        </span>
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 tabular-nums">
        <dt className="text-muted-foreground">Total pesanan</dt><dd className="text-right">{rupiah(a.amountIdr)}</dd>
        <dt className="text-muted-foreground">Biaya layanan ditagih ke pembeli</dt><dd className="text-right">{rupiah(a.adminFeeIdr)}</dd>
        <dt className="font-medium">Total tagihan</dt><dd className="text-right font-medium" data-testid="attempt-total">{rupiah(a.totalIdr)}</dd>
        {a.feeBearer === "seller" && a.expectedFeeIdr !== null && (
          <><dt className="text-muted-foreground">Perkiraan biaya AutoLaris (ditanggung toko)</dt><dd className="text-right">{rupiah(a.expectedFeeIdr)}</dd></>
        )}
      </dl>
      <p className="text-xs text-muted-foreground">
        Dibuat {tanggal(a.createdAt)} · berlaku sampai {tanggal(a.expiresAt)}{a.paidAt ? ` · lunas ${tanggal(a.paidAt)}` : ""}
      </p>
      {a.anomalies.map((k) => (
        <p key={k} role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-destructive" data-testid={`anomaly-${k}`}>{anomalyLabel[k]}</p>
      ))}
      {a.manual && (
        <div className="grid gap-1 text-sm" data-testid="manual-record">
          <p className="font-medium">Dikonfirmasi manual {tanggal(a.manual.at)}</p>
          <p className="break-words">Alasan: {a.manual.reason}</p>
          <p className="break-words">Bukti: {a.manual.evidence}</p>
        </div>
      )}
      {checkable && (
        <form action={sellerRecheckAction} aria-label={`Cek status pesanan ${a.orderId}`}>
          <CsrfField />
          <input type="hidden" name="orderId" value={a.orderId} />
          <SubmitButton variant="outline" pendingText="Menjadwalkan…">Cek status sekarang</SubmitButton>
        </form>
      )}
      {open && (
        <Disclosure title="Konfirmasi pembayaran manual">
          <KeepForm action={confirmPaymentAction} className="grid gap-3" aria-label={`Konfirmasi manual tagihan ${a.attemptNo} pesanan ${a.orderId}`}>
            <input type="hidden" name="attemptId" value={a.id} />
            <p className="text-xs text-muted-foreground">Pakai hanya kalau uangnya sudah terlihat di akun AutoLaris atau rekeningmu.</p>
            <div className="grid gap-2">
              <Label htmlFor={`reason-${a.id}`}>Alasan</Label>
              <Textarea id={`reason-${a.id}`} name="reason" rows={2} required minLength={5} maxLength={500} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`evidence-${a.id}`}>Bukti (nomor referensi mutasi atau transaksi)</Label>
              <Input id={`evidence-${a.id}`} name="evidence" required minLength={3} maxLength={500} autoComplete="off" />
            </div>
            <ConfirmSubmit className="justify-self-start" message={`Konfirmasi pembayaran pesanan #${a.orderId} secara manual? Catatan ini tidak bisa diubah.`}>Konfirmasi lunas</ConfirmSubmit>
          </KeepForm>
        </Disclosure>
      )}
    </li>
  );
}
