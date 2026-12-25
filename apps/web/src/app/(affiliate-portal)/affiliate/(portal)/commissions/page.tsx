import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { OlderPager } from "@/components/pager";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { portalCommissionLabel, commissionStatusTone, ledgerFilter, ledgerHref } from "@/lib/affiliate";
import { affiliateSession, toAffiliateLogin } from "@/lib/context";
import { angka, bulanTahun, rupiah, tanggalSaja } from "@/lib/format";
import { db, ownCommissionLedger, sumCommissions } from "@bukalaris/db";
import { CalendarIcon, DownloadIcon, StoreIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { ANSWERED, CommissionAmount, CommissionPanel } from "../_commission";

export const metadata = { title: "Komisi — Portal Afiliasi" };

/** Every commission of the affiliate, one line each (AF-12). No buyer data or order number (PRIV-7). */
export default async function AffiliateCommissionsPage({ searchParams }: PageProps<"/affiliate/commissions">) {
  const s = await affiliateSession();
  if (!s) return toAffiliateLogin();
  if (!s.ctx.ok) return null; // the layout renders the denial notice
  const sp = await searchParams;
  const filter = ledgerFilter((k) => sp[k]);
  const answered = sp.saved === "payment_confirmed" || sp.saved === "payment_disputed" ? ANSWERED[sp.saved] : undefined;
  const before = typeof sp.sebelum === "string" && /^[1-9][0-9]{0,14}$/.test(sp.sebelum) ? Number(sp.sebelum) : undefined;

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Komisi"
        action={(
          <a href={ledgerHref(filter, {}, "/affiliate/commissions/export")} className={buttonVariants({ variant: "outline" })} data-testid="commissions-export">
            <DownloadIcon data-icon="inline-start" aria-hidden />
            Unduh CSV
          </a>
        )}
      />
      <Notice error={sp.error} saved={answered && "1"} savedText={answered} />
      <Streamed shape="list">{ledger(s.ctx.affiliate.id, filter, before, sp.panel)}</Streamed>
    </section>
  );
}

async function ledger(affiliateId: number, filter: ReturnType<typeof ledgerFilter>, before?: number, panel?: unknown) {
  const { rows, older, figures } = await ownCommissionLedger(db(), affiliateId, filter, { before });

  // Tabs, counts and totals describe the same store and month as the rows.
  const scope = { storeId: filter.storeId, month: filter.month };
  const shown = sumCommissions(figures, filter);
  const voided = filter.status ? { count: 0, idr: 0 } : sumCommissions(figures, { ...scope, status: "void" });
  const stores = [...new Map(figures.map((f) => [f.storeId, f.storeName]))].sort((a, b) => a[1].localeCompare(b[1], "id"));
  const months = [...new Set(figures.map((f) => f.month))];
  const STATUS_ORDER: readonly NonNullable<typeof filter.status>[] = ["payable", "paid", "pending", "confirmed", "disputed", "void"];
  const statuses = STATUS_ORDER.map((k) => [k, portalCommissionLabel[k] ?? k] as [NonNullable<typeof filter.status>, string]);

  return (
    <>
      {figures.length === 0 ? (
        <EmptyState pose="money" title="Belum ada komisi" action={<Link href="/affiliate/links" className={buttonVariants({ variant: "outline" })}>Buat tautan promosi</Link>}>
          Muncul setelah ada pesanan lewat tautan atau kodemu.
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-4">
            <FilterTabs
              label="Filter status komisi"
              current={filter.status ?? ""}
              items={[
                { value: "", label: "Semua", href: ledgerHref(scope), count: sumCommissions(figures, scope).count },
                ...statuses.map(([value, label]) => ({ value, label, href: ledgerHref({ ...scope, status: value }), count: sumCommissions(figures, { ...scope, status: value }).count })),
              ]}
            />
            <ListToolbar
              action="/affiliate/commissions"
              keep={{ status: filter.status }}
              filters={[
                { name: "toko", label: "Toko", icon: <StoreIcon />, value: filter.storeId ? String(filter.storeId) : "", options: stores.map(([id, name]) => ({ value: String(id), label: name })) },
                { name: "bulan", label: "Bulan", icon: <CalendarIcon />, value: filter.month ?? "", options: months.map((m) => ({ value: m, label: bulanTahun(m) })) },
              ]}
            />
          </div>

          {rows.length === 0 ? (
            <EmptyState filtered title="Tidak ada komisi dengan filter ini" action={<Link href="/affiliate/commissions" className={buttonVariants({ variant: "outline" })}>Lihat semua komisi</Link>} />
          ) : (
            <div className="grid gap-3">
              <Table cards aria-label="Rincian komisi">
                <TableHeader>
                  <TableRow>
                    <TableHead>Komisi</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead numeric>Dasar</TableHead>
                    <TableHead numeric>Komisi (IDR)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((l) => {
                    const href = ledgerHref(filter, { ...(before && { sebelum: String(before) }), panel: `komisi-${l.commissionId}` });
                    return (
                      <TableRow key={l.commissionId} data-testid={`commission-${l.commissionId}`} href={href} current={panel === `komisi-${l.commissionId}`} className={cn(l.status === "void" && "text-muted-foreground")}>
                        <TableCell place="name" className="whitespace-normal">
                          <Link href={href} scroll={false} className="font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">{l.storeName}</Link>
                          <span className="block text-xs text-muted-foreground max-sm:truncate">
                            #{l.commissionId} · {tanggalSaja(l.createdAt)}
                            {l.paymentId !== null ? ` · pembayaran #${l.paymentId}` : l.payableAt && l.status !== "void" ? ` · siap dibayar ${tanggalSaja(l.payableAt)}` : ""}
                          </span>
                        </TableCell>
                        <TableCell place="state" className="whitespace-normal">
                          <span className="flex flex-wrap gap-1.5">
                            <StatusBadge label={portalCommissionLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} />
                            {l.overdue && <StatusBadge label="Menunggak" tone="destructive" />}
                          </span>
                        </TableCell>
                        <TableCell numeric className="text-muted-foreground">{rupiah(l.commissionBaseIdr)}</TableCell>
                        <TableCell place="amount" numeric><CommissionAmount line={l} /></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter className="bg-transparent max-sm:block" data-testid="commissions-total">
                  <TableRow className="hover:bg-transparent max-sm:flex max-sm:items-baseline max-sm:justify-between">
                    <TableCell colSpan={3} className="whitespace-normal">
                      Total {angka(filter.status === "void" ? shown.count : shown.count - voided.count)} komisi{filter.status === "void" && " batal"}
                      {voided.count > 0 && <span className="block text-xs font-normal text-muted-foreground">Tanpa {angka(voided.count)} yang batal, {rupiah(voided.idr)}</span>}
                    </TableCell>
                    <TableCell numeric className="font-semibold">{filter.status === "void" ? <CommissionAmount line={{ status: "void", commissionIdr: shown.idr }} /> : rupiah(shown.idr - voided.idr)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
              <OlderPager newest={before ? ledgerHref(filter) : undefined} older={older ? ledgerHref(filter, { sebelum: String(older) }) : undefined} noun="komisi" />
            </div>
          )}
        </>
      )}
      <CommissionPanel affiliateId={affiliateId} panel={panel} rows={rows} back={ledgerHref(filter, before ? { sebelum: String(before) } : {})} />
    </>
  );
}
