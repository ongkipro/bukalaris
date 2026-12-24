import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { ConsoleSection, Facts } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SupportContact } from "@/components/support-contact";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { billingStateLabel, billingStateTone, daysUntil, invoiceKindLabel, invoiceStatusLabel, invoiceStatusTone } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal, tanggalIso, tanggalSaja } from "@/lib/format";
import { can, defaultProviders, DomainError, effectivePlan, gatewayEnabled, invoiceAttempts, jakartaMidnight, listInvoices, paymentView, subscriptionChannels, type Invoice } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { Instruction, PayForm } from "./_payment";

export const metadata = { title: "Langganan — Bukalaris" };

const FILTERS = [["", "Semua"], ["pending", "Menunggu pembayaran"], ["paid", "Lunas"], ["void", "Dibatalkan"]] as const;

export default async function BillingPage({ searchParams }: PageProps<"/seller/billing">) {
  const { error, saved, status: rawStatus, page: rawPage } = await searchParams;
  const scope = await sellerScope();
  const b = scope.billing;
  const now = new Date();
  const status = FILTERS.some(([v]) => v && v === rawStatus) ? (rawStatus as Invoice["status"]) : undefined;
  const [plan, all, filtered] = await Promise.all([effectivePlan(scope.exec, now), listInvoices(scope.exec, scope.storeId), listInvoices(scope.exec, scope.storeId, status ? { status } : {})]);
  const open = all.filter((i) => i.kind === "subscription" && i.status === "pending" && jakartaMidnight(i.periodEnd) > now).sort((x, y) => x.periodIndex - y.periodIndex)[0] ?? null;
  const attempt = open ? ((await invoiceAttempts(scope.exec, scope.storeId, open.id)).find((a) => a.requestState !== "failed" && (a.status === "pending" || a.status === "unknown")) ?? null) : null;
  const list = pageOf(filtered, parsePage(rawPage));
  const hasGateway = gatewayEnabled();
  const pay = can(scope, "billing.pay");
  let channels: { code: string }[] = [];
  let channelError: string | undefined;
  if (hasGateway && pay) {
    try {
      channels = await subscriptionChannels(defaultProviders().payment);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      channelError = err.message;
    }
  }
  const covered = b.currentPeriodEnd && b.currentPeriodEnd > now;
  const daysLeft = b.writable ? daysUntil(b.coveredUntil, now.getTime()) : null;
  const counts: Record<string, number> = { "": all.length, pending: 0, paid: 0, void: 0 };
  for (const inv of all) counts[inv.status] = (counts[inv.status] ?? 0) + 1;

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Langganan"
        badge={<StatusBadge label={billingStateLabel[b.state]} tone={billingStateTone[b.state]} data-testid="billing-state" />}
        description="Terpisah dari pesanan pembeli dan dana penjualanmu."
      />
      <Notice error={error} saved={saved} />

      <ConsoleSection id="langganan-status" title={`${rupiah(plan.monthlyDppIdr)} per bulan`} description="Semua fitur, per toko, belum termasuk PPN." data-testid="billing-status">
        <div className="grid gap-1">
          <p className="text-lg text-pretty" data-testid="billing-summary">
            {b.state === "trial" && <>Masa coba sampai <strong>{tanggal(b.trialEndsAt)}</strong></>}
            {b.state === "active" && <>Aktif sampai <strong>{tanggal(b.coveredUntil)}</strong></>}
            {b.state === "past_due" && <>Belum dibayar sejak <strong>{tanggal(b.pastDueAt!)}</strong>; masa tenggang sampai <strong>{tanggal(b.graceEndsAt!)}</strong></>}
            {b.state === "suspended" && <>Masa tenggang berakhir <strong>{tanggal(b.graceEndsAt!)}</strong></>}
            {daysLeft !== null && <span className="text-muted-foreground">, {daysLeft} hari lagi</span>}
          </p>
          <p className="text-sm text-muted-foreground" data-testid={b.writable ? "billing-after" : "billing-readonly-note"}>
            {b.writable
              ? "Kalau belum dibayar setelah itu, Seller Admin hanya bisa dibaca. Toko tetap berjalan."
              : "Seller Admin hanya bisa dibaca. Toko tetap berjalan; tagihan dan unduhan tetap bisa dipakai."}
          </p>
        </div>

        <div className="grid min-w-0 gap-3 text-sm" data-testid="billing-pay">
          {open && (
            <p>
              Tagihan <Link href={`/seller/billing/invoices/${open.id}`} className="font-mono font-medium break-all underline underline-offset-4">{open.number}</Link>, <strong className="tabular-nums">{rupiah(open.totalIdr)}</strong> untuk {tanggalIso(open.periodStart)} sampai {tanggalIso(open.periodEnd)}
            </p>
          )}
          {attempt && <Instruction view={paymentView(attempt)} />}
          {!hasGateway ? (
            <>
              <p data-testid="billing-team-note">Pembayaran langganan diatur langsung bersama tim Bukalaris.</p>
              <SupportContact storeName={scope.storeName} />
            </>
          ) : !open && covered && b.state === "active" ? (
            <p>Periode ini sudah lunas.</p>
          ) : !pay ? (
            <p role="note" className="text-muted-foreground">Hanya pemilik toko yang bisa membayar.</p>
          ) : channelError ? (
            <p role="alert" className="text-destructive">{channelError}</p>
          ) : (
            <>
              <PayForm channels={channels} invoiceId={open?.id} label={attempt ? "Buat instruksi baru" : open ? "Bayar sekarang" : "Buat tagihan dan bayar"} />
              <p className="text-xs text-muted-foreground">Lunas setelah Bukalaris memverifikasi pembayaranmu.</p>
            </>
          )}
        </div>

        <Facts
          columns={2}
          items={[
            covered && b.currentPeriodStart
              ? ["Periode terbayar", <span key="p" data-testid="billing-period">{tanggalSaja(b.currentPeriodStart)} sampai {tanggalSaja(b.currentPeriodEnd!)} (berikutnya mulai {tanggalSaja(b.currentPeriodEnd!)})</span>]
              : null,
            ["PPN", plan.ppnEnabled ? "Dipungut; rinciannya ada di tiap tagihan." : "Belum dipungut (Rp0)."],
          ]}
        />
      </ConsoleSection>

      <ConsoleSection
        id="langganan-riwayat"
        title="Riwayat tagihan"
        action={all.length > 0 && (
          <Link href="/seller/billing/export" className={buttonVariants({ variant: "outline" })}>
            <DownloadIcon data-icon="inline-start" aria-hidden />Unduh CSV
          </Link>
        )}
      >
        {all.length > 0 && (
          <FilterTabs
            label="Filter tagihan"
            current={status ?? ""}
            items={FILTERS.map(([value, label]) => ({
              value,
              label,
              href: value ? `/seller/billing?status=${value}` : "/seller/billing",
              count: counts[value] ?? 0,
            }))}
          />
        )}
        {all.length === 0 ? (
          <EmptyState pose="money" title="Belum ada tagihan">
            Tagihan pertama dibuat menjelang akhir masa percobaan.
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState filtered title="Tidak ada tagihan dengan status ini" action={<Link href="/seller/billing" className={buttonVariants({ variant: "outline" })}>Tampilkan semua</Link>} />
        ) : (
          <Table stickyHeader className="max-md:block" data-testid="billing-invoices">
            <caption className="sr-only">Daftar tagihan</caption>
            <TableHeader className="max-md:sr-only">
              <TableRow>
                <TableHead>Nomor tagihan</TableHead>
                <TableHead>Periode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead numeric>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {list.rows.map((i) => {
                const target = `/seller/billing/invoices/${i.id}${status ? `?status=${status}` : ""}`;
                return (
                  <TableRow key={i.id} href={target} className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1 max-md:py-3 max-md:*:px-3 max-md:*:py-0" data-testid="billing-invoice-row">
                    <TableCell className="whitespace-normal max-md:col-start-1 max-md:row-start-1">
                      <Link href={target} className="font-mono text-xs font-medium break-all underline-offset-4 hover:underline sm:text-sm">{i.number}</Link>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{invoiceKindLabel[i.kind]}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal text-xs text-muted-foreground max-md:col-span-2 max-md:row-start-2 sm:text-sm">
                      {tanggalIso(i.periodStart)} sampai {tanggalIso(i.periodEnd)} (WIB)
                    </TableCell>
                    <TableCell className="max-md:col-span-2 max-md:row-start-3 max-md:mt-1">
                      <StatusBadge label={invoiceStatusLabel[i.status]} tone={invoiceStatusTone[i.status]} />
                    </TableCell>
                    <TableCell numeric className="font-medium max-md:col-start-2 max-md:row-start-1">
                      {rupiah(i.totalIdr)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager page={list.page} pages={list.pages} total={list.total} noun="tagihan" href={(n) => { const query = new URLSearchParams({ ...(status && { status }), ...(n > 1 && { page: String(n) }) }); return `/seller/billing${query.size ? `?${query}` : ""}`; }} />
      </ConsoleSection>
    </section>
  );
}
