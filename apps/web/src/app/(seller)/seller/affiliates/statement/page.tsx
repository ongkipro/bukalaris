import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { rupiah } from "@/lib/format";
import { sellerAffiliateStatement, type StatementSummary } from "@bukalaris/db";
import Link from "next/link";
import { AffiliateTabs, SellerPaysNote } from "../tabs";

export const metadata = { title: "Tagihan komisi afiliasi — Bukalaris" };

/** SC-36 (T-110, ADR-0015 decisions 4, 6 and 7; D-39 items 7 and 8): what the store owes each affiliate. Both roles read. */
export default async function AffiliateStatementPage() {
  const scope = await sellerScope();
  const { summary } = await sellerAffiliateStatement(scope);
  const owed = summary.reduce((s, r) => s + r.payable.idr, 0);
  const arrears = summary.filter((r) => r.inArrears).length;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Tagihan komisi" description="Komisi per afiliator: menunggu pesanan diterima, siap dibayar, sudah dibayar dan jawaban afiliator. Buka afiliator untuk mencatat pembayaran atau koreksi." />
      <AffiliateTabs current="/seller/affiliates/statement" />
      <SellerPaysNote />
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="grid content-start gap-1 rounded-lg border p-4">
          <dt className="text-sm text-muted-foreground">Siap dibayar (semua afiliator)</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums" data-testid="total-payable">{rupiah(owed)}</dd>
        </div>
        <div className="grid content-start gap-1 rounded-lg border p-4">
          <dt className="text-sm text-muted-foreground">Afiliator dengan tunggakan</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums">{arrears}</dd>
          <dd className="text-xs text-muted-foreground">Komisi siap dibayar lebih dari {summary[0]?.arrearsDays ?? 14} hari. Tunggakan yang dibiarkan dapat membuat Bukalaris membekukan program toko.</dd>
        </div>
      </dl>
      {summary.length === 0 ? (
        <EmptyState title="Belum ada afiliator">Tagihan komisi muncul setelah ada afiliator di toko Anda.</EmptyState>
      ) : (
        <ul className="grid gap-3" aria-label="Tagihan per afiliator">
          {summary.map((r) => <SummaryCard key={r.affiliateId} r={r} />)}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Catatan ini merekam pembayaran yang dicatat toko, bukan dokumen penghasilan atau pajak. Baris komisi tidak memuat data pembeli.</p>
    </section>
  );
}

function SummaryCard({ r }: { r: StatementSummary }) {
  const cells: [string, { count: number; idr: number }][] = [
    ["Menunggu pesanan diterima", r.pending],
    ["Siap dibayar", r.payable],
    ["Dibayar, menunggu konfirmasi", r.paid],
    ["Dikonfirmasi", r.confirmed],
    ["Disanggah", r.disputed],
  ];
  return (
    <li className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`summary-${r.affiliateId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-medium break-words">{r.affiliateName}</span>
          <span className="text-muted-foreground">#{r.affiliateId}</span>
          {r.inArrears && <StatusBadge label="Tunggakan" tone="destructive" data-testid="arrears-badge" />}
          {r.frozen && <StatusBadge label="Program dibekukan" tone="warning" />}
        </div>
        <Link href={`/seller/affiliates/statement/${r.affiliateId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Rincian dan pembayaran
        </Link>
      </div>
      <dl className="grid gap-x-4 gap-y-1">
        {cells.map(([label, v]) => (
          <div key={label} className="flex items-baseline justify-between gap-2 border-b border-dashed py-1 last:border-0">
            <dt className="text-muted-foreground">{label} <span className="tabular-nums">({v.count})</span></dt>
            <dd className="text-right font-medium tabular-nums">{rupiah(v.idr)}</dd>
          </div>
        ))}
        {r.openCorrectionsIdr !== 0 && (
          <div className="flex items-baseline justify-between gap-2 py-1">
            <dt className="text-muted-foreground">Koreksi terbuka</dt>
            <dd className="text-right font-medium tabular-nums">{rupiah(r.openCorrectionsIdr)}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-2 py-1">
          <dt className="font-medium">Sisa yang harus dibayar</dt>
          <dd className="text-right font-semibold tabular-nums" data-testid="net-owed">{rupiah(r.netOwedIdr)}</dd>
        </div>
      </dl>
      {r.oldestPayableAgeDays !== null && (
        <p className={r.inArrears ? "text-destructive" : "text-muted-foreground"}>
          Komisi siap dibayar tertua sudah menunggu {r.oldestPayableAgeDays} hari{r.overdue.count > 0 && <> · {r.overdue.count} komisi ({rupiah(r.overdue.idr)}) lewat {r.arrearsDays} hari</>}.
        </p>
      )}
    </li>
  );
}
