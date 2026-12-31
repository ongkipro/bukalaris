import { OlderPager } from "@/components/pager";
import { AmountRow } from "@/components/amount-row";
import { CsrfField } from "@/lib/auth-csrf-form";
import { daysText, jakarta } from "@/components/charts/geometry.mts";
import { RankBars } from "@/components/charts/rank-bars";
import { ShowNumbers, TrendChart } from "@/components/charts/trend-chart";
import { ConsoleSection, KpiStrip, Nothing, Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BANKS, ledgerStatusLabel, ledgerStatusTone, payoutStatusLabel, payoutStatusTone, refundReasonLabel, refundStatusLabel, refundStatusTone, releaseBasisLabel } from "@/lib/finance";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { can, COLLECTED_METHOD_LABEL, gatewayEnabled, jakartaDate, ledgerStatement, SELLER_KIND_LABEL, sellerCollected, sellerFinance, sellerIncome, sellerMoneyIn, COD_STAGES, type CodStage, type Collected, type SellerScope } from "@bukalaris/db";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { CourierBalance } from "../_lib/courier-balance";
import { PeriodPicker, periodWords, resolveReportRange, type ResolvedReportRange } from "../_lib/period";
import { METHOD_LABEL } from "../analytics/labels";
import { requestPayoutAction, setDestinationAction } from "./actions";

export const metadata = { title: "Keuangan — Bukalaris" };

const SAVED: Record<string, string> = {
  destination: "Rekening baru tersimpan dan ditahan dulu. Pemilik sebelumnya sudah diberi tahu.",
  payout: "Permintaan penarikan tersimpan, menunggu persetujuan tim Bukalaris.",
  replayed: "Penarikan ini sudah tercatat; saldo tidak dipotong dua kali.",
};

export default async function FinancePage({ searchParams }: PageProps<"/seller/finance">) {
  const scope = await sellerScope();
  const { error, saved, cursor: rawCursor } = await searchParams;
  if (!can(scope, "finance.read"))
    return (
      <section className="grid max-w-3xl gap-6">
        <PageHeader title="Keuangan" />
        <p role="note" data-testid="finance-denied" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa melihat data keuangan.</p>
      </section>
    );
  // T-107 (ADR-0013 section 8): a store on its own accounts has no balance, payout or ledger screen; it sees what its own accounts received.
  const own = await sellerCollected(scope);
  if (own) return <OwnAccounts scope={scope} own={own} sp={await searchParams} />;
  const cursor = typeof rawCursor === "string" && /^[0-9]{1,15}$/.test(rawCursor) ? Number(rawCursor) : undefined;
  const [fin, stmt] = await Promise.all([sellerFinance(scope), ledgerStatement(scope, { ...(cursor ? { cursor } : {}) })]);
  const owner = can(scope, "finance.payout");
  // A held destination whose hold elapsed is usable: the payout request promotes it inside its own locked transaction.
  const held = fin.destinations.find((d) => d.status === "held" && d.held);
  const active = fin.destinations.find((d) => d.status === "active") ?? fin.destinations.find((d) => d.status === "held" && !d.held);
  const requestKey = randomUUID();
  const savedKey = typeof saved === "string" ? saved : undefined;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Keuangan" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED[savedKey] : undefined} />
      {fin.payoutsFrozen && (
        <p role="note" data-testid="payouts-frozen" className="rounded-lg bg-warning-soft px-4 py-3 text-sm">
          <strong>Penarikan dana dibekukan sementara</strong> untuk pemulihan data, sampai dibuka tim Bukalaris. Saldomu aman.
        </p>
      )}

      <dl data-kpis className="grid gap-6 sm:flex sm:gap-0 sm:divide-x" data-testid="finance-balances">
        <div className="grid min-w-0 content-start gap-1 sm:flex-1 sm:px-6 sm:first:pl-0 sm:last:pr-0">
          <dt className="text-sm text-muted-foreground">Saldo Tersedia</dt>
          <dd className="text-2xl font-semibold tabular-nums" data-testid="balance-available">{rupiah(fin.balance.availableIdr)}</dd>
          <dd className="text-xs text-muted-foreground">Bisa ditarik ke rekening aktif.</dd>
        </div>
        <div className="grid min-w-0 content-start gap-1 sm:flex-1 sm:px-6 sm:first:pl-0 sm:last:pr-0">
          <dt className="text-sm text-muted-foreground">Dana dalam Proses</dt>
          <dd className="text-2xl font-semibold tabular-nums" data-testid="balance-pending">{rupiah(fin.balance.pendingIdr)}</dd>
          <dd className="text-xs text-muted-foreground">Belum diterima pembeli atau belum direkonsiliasi.</dd>
        </div>
        <div className="grid min-w-0 content-start gap-1 sm:flex-1 sm:px-6 sm:first:pl-0 sm:last:pr-0">
          <dt className="text-sm text-muted-foreground">Penarikan diproses</dt>
          <dd className="text-2xl font-semibold tabular-nums" data-testid="balance-processing">{rupiah(fin.processingIdr)}</dd>
          <dd className="text-xs text-muted-foreground">Menunggu persetujuan dan transfer.</dd>
        </div>
      </dl>

      <ConsoleSection id="rekening" title="Rekening tujuan" split data-testid="finance-destination">
        {fin.destinations.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada rekening tujuan.</p>
        ) : (
          <ul className="divide-y">
            {fin.destinations.map((d) => (
              <li key={d.id} className="grid gap-1 py-3 text-sm first:pt-0 [overflow-wrap:anywhere]" data-testid={`destination-${d.status}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{d.bankCode} ••••{d.last4}</span>
                  <span className="text-muted-foreground">a.n. {d.holder}</span>
                  {d.status === "held" && d.held ? <StatusBadge label="Tujuan baru ditahan" tone="warning" data-testid="destination-held-badge" /> : <StatusBadge label="Aktif" tone="success" />}
                  {d.check === "mismatch" && <StatusBadge label="Nama berbeda dari nama pemilik akun" tone="destructive" />}
                </div>
                {d.status === "held" && d.held && d.holdUntil && <p className="text-muted-foreground" data-testid="hold-until">Ditahan sampai <time dateTime={d.holdUntil.toISOString()}>{tanggal(d.holdUntil)}</time>; sementara itu dipakai rekening aktif sebelumnya, kalau ada.</p>}
              </li>
            ))}
          </ul>
        )}
        {owner && (
          <form action={setDestinationAction} className="grid gap-4 sm:grid-cols-2" aria-label="Ganti rekening tujuan">
            <CsrfField />
            <div className="grid content-start gap-2">
              <Label htmlFor="bankCode">Bank</Label>
              <NativeSelect id="bankCode" name="bankCode" defaultValue="BCA">{BANKS.map((b) => <option key={b} value={b}>{b}</option>)}</NativeSelect>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="accountNumber">Nomor rekening</Label>
              <Input id="accountNumber" name="accountNumber" inputMode="numeric" pattern="[0-9]{5,24}" required autoComplete="off" />
            </div>
            <div className="grid content-start gap-2 sm:col-span-2">
              <Label htmlFor="accountHolderName">Nama pemilik rekening</Label>
              <Input id="accountHolderName" name="accountHolderName" required minLength={2} maxLength={120} autoComplete="off" aria-describedby="holder-help" />
              <p id="holder-help" className="text-xs text-muted-foreground">Nama yang beda dari pemilik akun toko ditandai untuk diperiksa.</p>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="dest-code">Kode verifikasi dua langkah (6 angka)</Label>
              <Input id="dest-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required aria-describedby="dest-help" />
            </div>
            <div className="flex sm:items-end">
              <SubmitButton variant="outline" pendingText="Menyimpan…">{active || held ? "Ganti rekening" : "Simpan rekening"}</SubmitButton>
            </div>
            <p id="dest-help" className="text-xs text-muted-foreground sm:col-span-2">Rekening baru ditahan {fin.holdHours} jam; pemilik sebelumnya diberi tahu lewat email.</p>
          </form>
        )}
      </ConsoleSection>

      <ConsoleSection id="tarik" title="Tarik dana" split data-testid="finance-payout">
        {!owner ? (
          <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa menarik dana.</p>
        ) : !scope.billing.writable ? (
          <p role="note" className="text-sm text-muted-foreground">Penarikan dana dijeda selama langganan belum dibayar. <Link href="/seller/billing" className={inlineLinkClass}>Lihat tagihan</Link></p>
        ) : !active ? (
          <p role="note" className="text-sm text-muted-foreground" data-testid="no-active-destination">{held ? "Rekening baru masih ditahan" : "Simpan rekening tujuan dulu"}; penarikan bisa diminta setelah masa tahan selesai.</p>
        ) : (
          <form action={requestPayoutAction} className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" aria-label="Minta penarikan dana">
            <CsrfField />
            <input type="hidden" name="requestKey" value={requestKey} />
            <div className="grid content-start gap-2">
              <Label htmlFor="amountIdr">Jumlah (Rp)</Label>
              <Input id="amountIdr" name="amountIdr" inputMode="numeric" pattern="[0-9.]+" required autoComplete="off" aria-describedby="amount-help" />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="payout-code">Kode verifikasi dua langkah (6 angka)</Label>
              <Input id="payout-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required aria-describedby="amount-help" />
            </div>
            <SubmitButton pendingText="Meminta…" disabled={fin.payoutsFrozen}>Minta penarikan</SubmitButton>
            <p id="amount-help" className="text-xs text-muted-foreground sm:col-span-3">Minimal {rupiah(fin.minPayoutIdr)}, maksimal Saldo Tersedia. Ditransfer ke {active.bankCode} ••••{active.last4}.</p>
          </form>
        )}
      </ConsoleSection>

      <ConsoleSection id="riwayat" title="Riwayat penarikan" data-testid="finance-payouts">
        {fin.payouts.length === 0 ? (
          <EmptyState pose="money" title="Belum ada penarikan" />
        ) : (
          <ul className="divide-y" aria-label="Daftar penarikan">
            {fin.payouts.map((p) => (
              <AmountRow
                key={p.id}
                data-testid={`payout-${p.id}`}
                title={`Penarikan #${p.id}`}
                amount={rupiah(p.amountIdr)}
                badge={<StatusBadge label={payoutStatusLabel[p.status] ?? p.status} tone={payoutStatusTone[p.status] ?? "secondary"} />}
              >
                <p>{p.bankCode} ••••{p.last4} · <time dateTime={p.createdAt.toISOString()}>{tanggal(p.createdAt)}</time></p>
                {p.rejectionReason && <p>Alasan penolakan: {p.rejectionReason}</p>}
                {p.processedAt && <p>Diselesaikan <time dateTime={p.processedAt.toISOString()}>{tanggal(p.processedAt)}</time></p>}
              </AmountRow>
            ))}
          </ul>
        )}
      </ConsoleSection>

      {fin.refunds.length > 0 && (
        <ConsoleSection id="refund" title="Refund pembeli" description="Dibayar penuh dari dana Bukalaris, tidak memotong saldomu." data-testid="finance-refunds">
          <ul className="divide-y">
            {fin.refunds.map((r) => (
              <AmountRow
                key={r.id}
                title={<Link href={`/seller/orders/${r.orderId}`} className={inlineLinkClass}>Pesanan #{r.orderId}</Link>}
                amount={rupiah(r.amountIdr)}
                badge={<StatusBadge label={refundStatusLabel[r.status] ?? r.status} tone={refundStatusTone[r.status] ?? "secondary"} />}
              >
                <p>{refundReasonLabel[r.reason] ?? r.reason}</p>
                <p className="tabular-nums">Barang {rupiah(r.goodsRefundIdr)} + ongkir {rupiah(r.shippingRefundIdr)} + biaya admin {rupiah(r.feeRefundIdr)}</p>
              </AmountRow>
            ))}
          </ul>
        </ConsoleSection>
      )}

      <ConsoleSection id="mutasi" title="Mutasi saldo" data-testid="finance-statement">
        {stmt.rows.length === 0 ? (
          <EmptyState pose="money" title="Belum ada mutasi" />
        ) : (
          <ul className="divide-y" aria-label="Mutasi saldo">
            {stmt.rows.map((e) => (
              <AmountRow
                key={e.id}
                data-testid={`entry-${e.kind}`}
                title={SELLER_KIND_LABEL[e.kind]}
                amount={<span className={e.amountIdr < 0 ? "text-destructive" : undefined}>{rupiah(e.amountIdr)}</span>}
                badge={<StatusBadge label={ledgerStatusLabel[e.status] ?? e.status} tone={ledgerStatusTone[e.status] ?? "secondary"} />}
              >
                <p>
                  <time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time>
                  {e.orderId && <> · <Link href={`/seller/orders/${e.orderId}`} className={inlineLinkClass}>pesanan #{e.orderId}</Link></>}
                  {e.payoutId && <> · penarikan #{e.payoutId}</>}
                </p>
                {e.releaseBasis && e.releaseBasis !== "direct" && <p>{releaseBasisLabel[e.releaseBasis]}</p>}
                {e.note && <p>{e.note}</p>}
              </AmountRow>
            ))}
          </ul>
        )}
        <OlderPager newest={cursor ? "/seller/finance" : undefined} older={stmt.next ? `/seller/finance?cursor=${stmt.next}` : undefined} noun="mutasi" />
      </ConsoleSection>
    </section>
  );
}

const COD_STAGE_LABEL: Record<CodStage, string> = { unsent: "Belum dikirim", road: "Di jalan", trouble: "Bermasalah atau balik" };
const inlineMore = "inline-flex min-h-6 items-center text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11";

type Own = { last30: Collected; allTime: Collected };
/** What came in and what is still to come (M-01). Every figure, day and row opens the orders it is the total of, on the income page. */
function OwnAccounts({ scope, own, sp }: { scope: SellerScope; own: Own; sp: Record<string, string | string[] | undefined> }) {
  const now = new Date();
  const period = resolveReportRange(sp, now, "30d");
  const dayMs = 86_400_000;
  const spanDays = Math.max(1, Math.round((period.range.to.getTime() - period.range.from.getTime()) / dayMs));
  const prevFrom = jakartaDate(new Date(period.range.from.getTime() - spanDays * dayMs));
  const prevTo = jakartaDate(new Date(period.range.from.getTime() - dayMs));
  const minute = String(now.getUTCMinutes()).padStart(2, "0");
  const basisText = [
    `Dibanding ${daysText(prevFrom, prevTo, period.todayWib)}`,
    ...(period.toDay === period.todayWib ? [`Sampai pukul ${jakarta(now).hour}.${minute} WIB`] : []),
  ].join(" · ");
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6" data-testid="finance-own-accounts">
      <PageHeader title="Keuangan" action={<Link href={incomeOf(period)()} className={buttonVariants({ variant: "outline" })}>Penghasilan per pesanan</Link>} />
      <Notice error={sp.error} alert={period.rangeError} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PeriodPicker action="/seller/finance" period={period.period} today={period.todayWib} range={period.range} />
        <p className="text-sm text-muted-foreground tabular-nums sm:ml-auto" data-testid="finance-basis">{basisText}</p>
      </div>
      <CourierBalance scope={scope} />
      <Streamed shape="dashboard">{moneyIn(scope, own, period, now)}</Streamed>
    </section>
  );
}

/** The income page for the same period. */
function incomeOf(period: ResolvedReportRange) {
  const days: Record<string, string> = period.period === "custom" ? { from: period.fromDay, to: period.toDay } : { period: period.period };
  return (filter: Record<string, string> = {}) => `/seller/finance/income?${new URLSearchParams({ ...days, ...filter })}`;
}

async function moneyIn(scope: SellerScope, own: Own, period: ResolvedReportRange, now: Date) {
  const [money, open] = await Promise.all([sellerMoneyIn(scope, period.input, now), sellerIncome(scope, { range: period.input, state: "open" }, now)]);
  const income = incomeOf(period);
  const waiting = (cod: boolean) => open.byMethod.filter((m) => (m.method === "cod") === cod).reduce((a, m) => ({ orders: a.orders + m.orders, idr: a.idr + m.buyerPaysIdr }), { orders: 0, idr: 0 });
  const [cod, unpaid] = [waiting(true), waiting(false)];
  const when = periodWords(period);
  const { total, previous, withCourier } = money;
  const nothing = total.orders + previous.orders === 0;
  return (
    <>
      <ConsoleSection
        id="uang-masuk"
        title="Uang masuk"
        description={<span data-testid="finance-no-balance">Dibayar {when}, langsung ke akunmu. Tidak ada Saldo Bukalaris, dan refund kamu bayar sendiri.</span>}
        action={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {gatewayEnabled() && <Link href="/seller/payments/transactions" className={inlineMore}>Transaksi pembayaran</Link>}
            {own.allTime.byMethod.some((m) => m.method === "cod") && <Link href="/seller/finance/cod" className={inlineMore} data-testid="finance-cod-payout">COD di kurir{own.allTime.withCourier.orders > 0 && ` (${angka(own.allTime.withCourier.orders)})`}</Link>}
            {total.orders > 0 && <Link href={income({ basis: "paid" })} className={inlineMore}>Lihat pesanan dibayar</Link>}
            {!nothing && <ShowNumbers />}
          </div>
        }
      >
        {nothing ? <Nothing>Belum ada uang masuk di periode ini.</Nothing> : (
          <TrendChart
            now={now}
            hrefFor="/seller/finance/income?basis=paid&from={day}&to={day}"
            opens="Lihat pesanannya"
            series={{
              granularity: "day",
              keys: money.days.map((d) => d.day),
              previousDay: jakartaDate(new Date(2 * period.range.from.getTime() - period.range.to.getTime())),
              series: [
                { key: "in", label: "Sudah masuk", unit: "rupiah", total: total.amountIdr - withCourier.amountIdr, values: money.days.map((d) => d.amountIdr - d.withCourierIdr), previous: previous.amountIdr - money.previousWithCourier.amountIdr, before: money.days.map((d) => d.previousAmountIdr - d.previousWithCourierIdr), testId: "finance-in" },
                ...(withCourier.orders + money.previousWithCourier.orders > 0 ? [{ key: "courier", label: "COD ditagih kurir", unit: "rupiah" as const, total: withCourier.amountIdr, values: money.days.map((d) => d.withCourierIdr), previous: money.previousWithCourier.amountIdr, before: money.days.map((d) => d.previousWithCourierIdr), testId: "finance-courier" }] : []),
                { key: "orders", label: "Pesanan dibayar", unit: "angka", total: total.orders, values: money.days.map((d) => d.orders), previous: previous.orders, before: money.days.map((d) => d.previousOrders) },
              ],
            }}
          />
        )}
        <div className={nothing ? "mt-2" : "mt-5 border-t pt-4"}>
          <KpiStrip
            label="Uang belum masuk"
            items={[
              { label: "COD belum ditagih", value: rupiah(cod.idr), note: `${angka(cod.orders)} dari pesanan ${when}`, testId: "finance-cod-open", ...(cod.orders > 0 && { href: income({ state: "cod_outstanding" }) }) },
              { label: "Belum dibayar", value: rupiah(unpaid.idr), note: `${angka(unpaid.orders)} dari pesanan ${when}`, testId: "finance-unpaid", ...(unpaid.orders > 0 && { href: income({ state: "prepaid_unpaid" }) }) },
            ]}
          />
        </div>
      </ConsoleSection>
      {cod.orders > 0 && (
        <ConsoleSection id="posisi-cod" title="Posisi COD belum ditagih" description={`Dari pesanan ${when}.`} data-testid="finance-cod-stages">
          <RankBars label="COD belum ditagih per posisi paket" unit="rupiah" total={cod.idr} rows={COD_STAGES.map((stage) => ({ key: stage, label: COD_STAGE_LABEL[stage], value: open.codStages[stage].amountIdr, note: `${angka(open.codStages[stage].orders)} pesanan`, ...(open.codStages[stage].orders > 0 && { href: income({ state: "cod_outstanding", stage }) }) }))} />
        </ConsoleSection>
      )}
      {total.orders > 0 && (
        <div className="grid min-w-0 gap-6 lg:grid-cols-2">
          <ConsoleSection id="cara-bayar" title="Cara bayar pembeli" description={`Dibayar ${when}.`} data-testid="finance-methods">
            <RankBars label="Dibayar pembeli per cara bayar" unit="rupiah" total={total.amountIdr} rows={money.methods.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method], value: m.amountIdr, note: `${angka(m.orders)} pesanan${m.method === "cod" && withCourier.orders > 0 ? `, ${rupiah(withCourier.amountIdr)} masih di kurir` : ""}`, href: income({ basis: "paid", method: m.method }) }))} />
          </ConsoleSection>
          <ConsoleSection id="per-kurir" title="Kurir" description={`Dibayar ${when}.`} data-testid="finance-couriers">
            <RankBars label="Dibayar pembeli per kurir" unit="rupiah" total={total.amountIdr} rows={money.couriers.map((c) => ({ key: c.code ?? "none", label: c.courier ?? "Tanpa kurir", value: c.amountIdr, note: `${angka(c.orders)} pesanan`, href: income({ basis: "paid", courier: c.code ?? "none" }) }))} />
          </ConsoleSection>
        </div>
      )}
      {(own.allTime.orders > 0 || own.allTime.refunds > 0) && (
        <Panel>
          <Disclosure title="Sejak awal" meta={<span className="tabular-nums">{rupiah(own.allTime.totalIdr - own.allTime.withCourier.amountIdr)}</span>}><CollectedTable all={own.allTime} recent={own.last30} /></Disclosure>
        </Panel>
      )}
    </>
  );
}

/** What buyers paid, by method, and how much of it the courier still holds (T-204 S-01): all time, and beside it the last 30 days unless that is the same money. */
function CollectedTable({ all, recent }: { all: Collected; recent: Collected }) {
  const both = recent.totalIdr !== all.totalIdr || recent.orders !== all.orders || recent.refunds !== all.refunds;
  const lately = (method: string) => recent.byMethod.find((m) => m.method === method)?.amountIdr ?? 0;
  return (
    <Table>
      <caption className="sr-only">Dibayar pembeli per metode bayar</caption>
      <TableHeader>
        <TableRow>
          <TableHead>Metode</TableHead>
          <TableHead numeric className="max-sm:hidden">Pesanan</TableHead>
          {both && <TableHead numeric>30 hari terakhir</TableHead>}
          <TableHead numeric>Sejak awal</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="[&_tr:last-child]:after:block">
        {all.byMethod.map((m) => (
          <TableRow key={m.method} data-testid={`collected-all-${m.method}`}>
            <TableCell className="whitespace-normal">{COLLECTED_METHOD_LABEL[m.method]}<span className="block text-xs text-muted-foreground sm:hidden">{angka(m.orders)} pesanan</span></TableCell>
            <TableCell numeric className="max-sm:hidden">{angka(m.orders)}</TableCell>
            {both && <TableCell numeric>{rupiah(lately(m.method))}</TableCell>}
            <TableCell numeric>{rupiah(m.amountIdr)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="border-0 bg-transparent">
        <TableRow className="font-semibold">
          <TableCell>Dibayar pembeli</TableCell>
          <TableCell numeric className="max-sm:hidden">{angka(all.orders)}</TableCell>
          {both && <TableCell numeric data-testid="collected-30d-total">{rupiah(recent.totalIdr)}</TableCell>}
          <TableCell numeric data-testid="collected-all-total">{rupiah(all.totalIdr)}</TableCell>
        </TableRow>
        {all.withCourier.orders > 0 && (
          <>
            <TableRow className="font-normal text-muted-foreground">
              <TableCell className="whitespace-normal">COD ditagih kurir</TableCell>
              <TableCell numeric className="max-sm:hidden">{angka(all.withCourier.orders)}</TableCell>
              {both && <TableCell numeric>−{rupiah(recent.withCourier.amountIdr)}</TableCell>}
              <TableCell numeric data-testid="collected-all-courier">−{rupiah(all.withCourier.amountIdr)}</TableCell>
            </TableRow>
            <TableRow className="font-semibold">
              <TableCell>Sudah masuk</TableCell>
              <TableCell numeric className="max-sm:hidden">{angka(all.orders - all.withCourier.orders)}</TableCell>
              {both && <TableCell numeric>{rupiah(recent.totalIdr - recent.withCourier.amountIdr)}</TableCell>}
              <TableCell numeric data-testid="collected-all-received">{rupiah(all.totalIdr - all.withCourier.amountIdr)}</TableCell>
            </TableRow>
          </>
        )}
        {all.refunds > 0 && (
          <TableRow className="font-normal text-muted-foreground">
            <TableCell>Refund dicatat</TableCell>
            <TableCell numeric className="max-sm:hidden">{angka(all.refunds)}</TableCell>
            {both && <TableCell numeric data-testid="collected-30d-refunded">−{rupiah(recent.refundedIdr)}</TableCell>}
            <TableCell numeric data-testid="collected-all-refunded">−{rupiah(all.refundedIdr)}</TableCell>
          </TableRow>
        )}
      </TableFooter>
    </Table>
  );
}
