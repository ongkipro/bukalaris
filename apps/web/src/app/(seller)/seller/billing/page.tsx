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
import { billingStateLabel, billingStateTone, daysUntil, invoiceKindLabel, invoiceStatusLabel, invoiceStatusTone, periode, termLabel } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal, tanggalIso, tanggalSaja } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { can, defaultProviders, DomainError, effectivePlan, gatewayEnabled, invoiceAttempts, jakartaDate, jakartaMidnight, listInvoices, nextInvoice, paymentView, planPrice, scheduledPrice, SUBSCRIPTION_TERMS, subscriptionChannels, transferAccount, transferClaims, type Invoice } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { Instruction, PayForm } from "./_payment";
import { ClaimRefused, TransferClaimBox } from "./_claim";
import { TaxData } from "./_tax-data";
import { TermForm, TransferSteps } from "./_terms";

export const metadata = { title: "Langganan — Bukalaris" };

const FILTERS = [["", "Semua"], ["pending", "Menunggu pembayaran"], ["paid", "Lunas"], ["void", "Dibatalkan"]] as const;

export default async function BillingPage({ searchParams }: PageProps<"/seller/billing">) {
  const { error, saved, status: rawStatus, page: rawPage } = await searchParams;
  const scope = await sellerScope();
  const b = scope.billing;
  const now = new Date();
  const status = FILTERS.some(([v]) => v && v === rawStatus) ? (rawStatus as Invoice["status"]) : undefined;
  const hasGateway = gatewayEnabled();
  const [plan, coming, next, account, all, filtered] = await Promise.all([effectivePlan(scope.exec, now), b.vip ? null : scheduledPrice(scope.exec), nextInvoice(scope.exec, scope.storeId, now), hasGateway ? null : transferAccount(scope.exec), listInvoices(scope.exec, scope.storeId), listInvoices(scope.exec, scope.storeId, status ? { status } : {})]);
  const open = next.kind === "open" ? next.pending : null;
  const attempt = open ? ((await invoiceAttempts(scope.exec, scope.storeId, open.id)).find((a) => a.requestState !== "failed" && (a.status === "pending" || a.status === "unknown")) ?? null) : null;
  const list = pageOf(filtered, parsePage(rawPage));
  const pay = can(scope, "billing.pay");
  const claims = pay ? await transferClaims(scope) : [];
  const claim = claims.find((c) => c.invoiceId === open?.id) ?? null;
  /** The invoice may be closed by now (its period passed): the claim about it stays in sight until the team answers. */
  const elsewhere = claims.filter((c) => c.status === "open" && c.invoiceId !== open?.id);
  let channels: { code: string }[] = [];
  let channelError: string | undefined;
  if (hasGateway && pay && next.kind === "open") {
    try {
      channels = await subscriptionChannels(defaultProviders().payment);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      channelError = err.message;
    }
  }
  /** The start day is fixed (D-20), so an invoice made late buys fewer days than its term says. */
  const started = (start: string) => start < jakartaDate(now) && `Periode ini sudah berjalan sejak ${tanggalIso(start)}.`;
  const daysOf = (end: string) => daysUntil(jakartaMidnight(end), now.getTime());
  const month = next.kind === "open" ? next.offers.find((o) => o.termMonths === 1) : undefined;
  const late = next.kind === "open" && month && started(next.start);
  const covered = b.currentPeriodEnd && b.currentPeriodEnd > now;
  const until = b.vip ? b.vip.until : b.graceEndsAt ?? b.coveredUntil;
  const daysLeft = b.writable && until ? daysUntil(until, now.getTime()) : null;
  // The transfer steps and the "no offers" line below carry the team's contact themselves; it stands on the page once.
  const teamShown = next.kind === "open" && ((open && !hasGateway) || (pay && next.offers.length === 0));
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
      {elsewhere.map((c) => (
        <p key={c.id} className="rounded-lg bg-muted px-4 py-3 text-sm" data-testid="claim-elsewhere">Transfermu {tanggalIso(c.transferDate)} sedang dicek tim. <Link href={`/seller/billing/invoices/${c.invoiceId}`} className={inlineLinkClass}>Lihat tagihannya</Link></p>
      ))}

      <ConsoleSection id="langganan-status" title={b.vip ? "VIP, gratis" : `${rupiah(plan.monthlyDppIdr)} per bulan`} description={b.vip ? "Semua fitur, tanpa biaya langganan." : plan.ppnEnabled ? "Semua fitur, per toko. Belum termasuk PPN." : "Semua fitur, per toko."} data-testid="billing-status">
        <div className="grid gap-1">
          <p className="text-lg text-pretty" data-testid="billing-summary">
            {b.vip && (b.vip.until ? <>VIP sampai <strong>{tanggal(b.vip.until)}</strong></> : "Tanpa batas waktu")}
            {b.state === "trial" && <>Masa coba sampai <strong>{tanggal(b.trialEndsAt)}</strong></>}
            {b.state === "active" && <>Aktif sampai <strong>{tanggal(b.coveredUntil)}</strong></>}
            {b.state === "past_due" && <>Belum dibayar sejak <strong>{tanggal(b.pastDueAt!)}</strong>; masa tenggang sampai <strong>{tanggal(b.graceEndsAt!)}</strong></>}
            {b.state === "suspended" && <>Masa tenggang berakhir <strong>{tanggal(b.graceEndsAt!)}</strong></>}
            {daysLeft !== null && <span className="text-muted-foreground">, {daysLeft} hari lagi</span>}
          </p>
          {b.afterVip && <p className="text-sm" data-testid="billing-after-vip">Masa VIP tokomu sudah selesai dan tidak ditagih. Langganan biasa mulai {tanggal(b.coveredUntil)}.</p>}
          <p className="text-sm text-muted-foreground" data-testid={b.writable ? "billing-after" : "billing-readonly-note"}>
            {b.vip
              ? b.vip.until ? "Setelah itu kamu masih punya waktu sebelum tagihan pertama. Masa VIP tidak ditagih." : "Tidak ada tagihan selama tokomu VIP."
              : b.writable
                ? b.state === "past_due" ? "Kamu masih bisa mengubah data sampai masa tenggang habis. Setelah itu Seller Admin hanya bisa dibaca. Toko tetap berjalan." : `Setelah itu ada masa tenggang ${plan.graceDays} hari. Kalau belum dibayar juga, Seller Admin hanya bisa dibaca. Toko tetap berjalan.`
                : "Seller Admin hanya bisa dibaca. Toko tetap berjalan; tagihan dan unduhan tetap bisa dipakai."}
          </p>
          {next.kind === "covered" && (
            <p className="text-sm text-muted-foreground" data-testid="billing-next">Tagihan berikutnya, untuk {termLabel(next.term)}, dibuat otomatis mulai {tanggalSaja(next.opensAt)}. Lamanya bisa kamu ganti saat itu.</p>
          )}
          {!teamShown && <SupportContact storeName={scope.storeName} />}
        </div>

        {coming && (
          <div className="grid gap-1 border-t pt-4 text-sm" data-testid="billing-coming-price">
            <p className="font-medium">Harga berubah mulai {tanggalSaja(coming.startsAt)}</p>
            <ul className="tabular-nums">
              {SUBSCRIPTION_TERMS.map((t) => {
                const nowPrice = planPrice(plan, t);
                const nextPrice = planPrice(coming, t);
                return <li key={t}>{termLabel(t)}: {nowPrice === nextPrice ? <>tetap <strong className="font-semibold">{rupiah(nowPrice)}</strong></> : <>{rupiah(nowPrice)} menjadi <strong className="font-semibold">{rupiah(nextPrice)}</strong></>}</li>;
              })}
            </ul>
            <p className="text-muted-foreground">Untuk tagihan yang dibuat mulai tanggal itu{plan.ppnEnabled ? ", belum termasuk PPN" : ""}. Tagihan yang sudah ada tidak berubah.</p>
          </div>
        )}

        {covered && b.currentPeriodStart && !b.vip && !b.afterVip && (
          <Facts items={[["Periode terbayar", <span key="p" data-testid="billing-period">{tanggalSaja(b.currentPeriodStart)} sampai {tanggalSaja(new Date(b.currentPeriodEnd!.getTime() - 1))} (berikutnya mulai {tanggalSaja(b.currentPeriodEnd!)})</span>]]} />
        )}
      </ConsoleSection>

      {next.kind === "open" && open && (
        <ConsoleSection id="langganan-bayar" title="Tagihan yang menunggu" data-testid="billing-pay">
          <p className="text-sm">
            <Link href={`/seller/billing/invoices/${open.id}`} className="font-mono font-medium break-all underline underline-offset-4">{open.number}</Link>, <strong className="tabular-nums">{rupiah(open.totalIdr)}</strong> untuk {termLabel(open.termMonths)}, {tanggalIso(open.periodStart)} sampai sebelum {tanggalIso(open.periodEnd)}
          </p>
          {started(open.periodStart) && <p className="text-sm text-muted-foreground" data-testid="billing-late">{started(open.periodStart)} Tagihan ini tinggal berlaku {daysOf(open.periodEnd)} hari lagi.</p>}
          <ClaimRefused claim={claim} />
          {attempt && <Instruction view={paymentView(attempt)} />}
          {claim?.status === "open" && <TransferClaimBox invoiceId={open.id} claim={claim} payable on="list" />}
          {!hasGateway ? claim?.status !== "open" && <TransferSteps invoice={open} account={account} storeName={scope.storeName} pay={pay} /> : !pay ? null : channelError ? (
            <p role="alert" className="text-sm text-destructive">{channelError}</p>
          ) : (
            <div className="grid gap-3 text-sm">
              <PayForm channels={channels} invoiceId={open.id} label={attempt ? "Buat instruksi baru" : "Bayar sekarang"} />
              <p className="text-xs text-muted-foreground">Lunas setelah Bukalaris memverifikasi pembayaranmu.</p>
            </div>
          )}
          {pay && claim?.status !== "open" && (claim || account) && <TransferClaimBox invoiceId={open.id} claim={claim} payable on="list" secondary={hasGateway} />}
        </ConsoleSection>
      )}

      {next.kind === "open" && (
        <ConsoleSection
          id="langganan-lama"
          title={open ? "Ganti lama langganan" : "Pilih lama langganan"}
          description={open ? "Tagihan yang menunggu diganti dengan pilihan barumu." : `${late ? `${late} Pilihan 1 bulan tinggal berlaku ${daysOf(month.end)} hari lagi.` : `Mulai ${tanggalIso(next.start)}.`} Setelah tagihan dibuat, kamu dapat cara bayarnya.`}
          data-testid="billing-terms"
        >
          {!pay ? (
            <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa memilih dan membayar.</p>
          ) : claim?.status === "open" ? (
            <p className="text-sm text-muted-foreground" data-testid="terms-held">Bisa diganti setelah transfermu selesai dicek.</p>
          ) : next.offers.length === 0 ? (
            <div className="grid gap-1 text-sm"><p>Tagihan belum bisa dibuat. Hubungi tim Bukalaris.</p><SupportContact storeName={scope.storeName} /></div>
          ) : (
            <>
              <TermForm next={next} />
              <p className="text-sm text-muted-foreground" data-testid="billing-renewal">Tagihan berikutnya dibuat otomatis dengan lama yang terakhir kamu bayar.</p>
            </>
          )}
        </ConsoleSection>
      )}

      {pay && <TaxData scope={scope} />}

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
            {b.vip ? "Tokomu VIP, jadi tidak ditagih." : b.state === "trial" ? "Tagihan pertama untuk 1 bulan dibuat menjelang akhir masa coba, kecuali kamu memilih lama lain lebih dulu." : "Tagihan langgananmu nanti muncul di sini."}
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState filtered title="Tidak ada tagihan dengan status ini" action={<Link href="/seller/billing" className={buttonVariants({ variant: "outline" })}>Tampilkan semua</Link>} />
        ) : (
          <Table cards stickyHeader data-testid="billing-invoices">
            <caption className="sr-only">Daftar tagihan</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Nomor tagihan</TableHead>
                <TableHead>Periode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead numeric>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((i) => {
                const target = `/seller/billing/invoices/${i.id}${status ? `?status=${status}` : ""}`;
                return (
                  <TableRow key={i.id} href={target} data-testid="billing-invoice-row">
                    <TableCell place="name" className="whitespace-normal">
                      <Link href={target} className="inline-flex min-h-6 items-center font-mono text-xs font-medium break-all underline-offset-4 hover:underline sm:text-sm">{i.number}</Link>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{invoiceKindLabel[i.kind]}{i.kind === "subscription" && ` ${termLabel(i.termMonths)}`}</span>
                    </TableCell>
                    <TableCell place="fact" className="whitespace-normal text-xs text-muted-foreground sm:text-sm">
                      {periode({ start: i.periodStart, end: i.periodEnd })} (WIB)
                    </TableCell>
                    <TableCell place="state">
                      <StatusBadge label={invoiceStatusLabel[i.status]} tone={invoiceStatusTone[i.status]} />
                    </TableCell>
                    <TableCell place="amount" numeric className="font-medium">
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
