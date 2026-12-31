import { OlderPager } from "@/components/pager";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ConsoleSection, KpiStrip } from "@/components/console-section";
import { MoneyRows } from "@/components/money-rows";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SortMenu } from "@/components/sort-menu";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import type { Tone } from "@/lib/status";
import {
  can,
  incomeLines,
  marginLines,
  INCOME_CSV_MAX_ROWS,
  MONEY_STATES,
  OPEN_MONEY_STATES,
  ORDER_SEARCH_MAX,
  orderCouriers,
  sellerIncome,
  type CodStage,
  type CollectedMethod,
  type IncomeLine,
  type MarginLine,
  type MoneyState,
} from "@bukalaris/db";
import { DownloadIcon, ListChecksIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PeriodPicker, periodWords, resolveReportRange } from "../../_lib/period";
import { courierFilter } from "../../orders/filters";
import { parseId } from "../../orders/status";
import { incomeFilterOf } from "./filter";

export const metadata = { title: "Penghasilan — Bukalaris" };

const MONEY_STATE_LABEL: Record<MoneyState, string> = {
  prepaid_paid: "Dibayar",
  prepaid_unpaid: "Menunggu pembayaran",
  cod_collected: "COD ditagih kurir",
  cod_paid_out: "COD sudah cair",
  cod_outstanding: "COD belum ditagih",
  cancelled: "Dibatalkan",
  returned: "Diretur",
};

const MONEY_STATE_TONE: Record<MoneyState, Tone> = {
  prepaid_paid: "success",
  prepaid_unpaid: "warning",
  cod_collected: "transit",
  cod_paid_out: "success",
  cod_outstanding: "warning",
  cancelled: "destructive",
  returned: "destructive",
};

const METHOD_SHORT: Record<CollectedMethod, string> = {
  cod: "COD",
  qris: "QRIS",
  va: "Virtual account",
  bank: "Transfer bank",
  other: "Lainnya",
};

const STAGE_LABEL: Record<CodStage, string> = { unsent: "COD belum dikirim", road: "COD di jalan", trouble: "COD bermasalah atau balik" };
const LINE_LABEL: Record<IncomeLine["key"], string> = {
  goods: "Nilai barang kotor",
  discount: "Diskon barang",
  shipping: "Ongkir dari pembeli",
  courier: "Ongkir untuk kurir",
  other: "Pajak dan komisi",
  fee: "Biaya toko",
  refund: "Refund dicatat",
  open: "Belum dibayar pembeli",
  lost: "Batal atau retur, tidak dibayar",
};
const MARGIN_LABEL: Record<MarginLine["key"], string> = { cost: "Harga modal", uncounted: "Tidak dihitung", margin: "Margin kotor" };
const signed = (idr: number) => (idr < 0 ? `−${rupiah(-idr)}` : rupiah(idr));

const isOpen = (s: MoneyState) => (OPEN_MONEY_STATES as readonly MoneyState[]).includes(s);
const FootLabel = ({ children }: { children: ReactNode }) => <span className="block text-xs font-normal text-muted-foreground sm:hidden">{children}</span>;
const Less = ({ children }: { children: ReactNode }) => <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{children}</span>;

/**
 * Per-order seller income (T-168): owner only (`finance.read`).
 * Every total and row figure comes straight from `sellerIncome`; nothing is recomputed in the page.
 */
export default async function SellerIncomePage({ searchParams }: PageProps<"/seller/finance/income">) {
  const scope = await sellerScope();
  if (!can(scope, "finance.read")) {
    return (
      <section className="grid max-w-3xl gap-6">
        <PageHeader title="Penghasilan" />
        <p role="note" data-testid="income-denied" className="text-sm text-muted-foreground">
          Hanya pemilik toko yang bisa melihat data keuangan.
        </p>
      </section>
    );
  }

  const sp = await searchParams;
  const now = new Date();
  const resolved = resolveReportRange(sp, now, "30d");
  const filter = incomeFilterOf(sp);
  const { state, method, courier, stage, q } = filter;
  const sort = sp.sort === "oldest" ? "oldest" : undefined;
  const paid = filter.basis === "paid";
  const when = periodWords(resolved);
  const basisText = paid ? `dibayar ${when}` : `dari pesanan ${when}`;
  const basisSentence = `${basisText.charAt(0).toUpperCase()}${basisText.slice(1)}.`;
  const stateName = state && (state === "open" ? "Belum dibayar pembeli" : MONEY_STATE_LABEL[state]);
  const cursor = typeof sp.cursor === "string" ? parseId(sp.cursor) : NaN;
  const paged = Number.isSafeInteger(cursor) && cursor > 0;

  const [result, couriers] = await Promise.all([
    sellerIncome(scope, { range: resolved.input, ...filter, sort, cursor: paged ? cursor : undefined }, now),
    orderCouriers(scope),
  ]);
  const { rows, nextCursor, totals, byMethod, states } = result;
  const all = Object.values(states).reduce((a, b) => a + b, 0);

  const periodQuery = resolved.period === "custom"
    ? { from: resolved.customFrom, to: resolved.customTo }
    : resolved.period !== "30d"
      ? { period: resolved.period }
      : {};

  const href = (over: Record<string, string | number | undefined> = {}) => {
    const merged: Record<string, string | number | undefined> = { ...periodQuery, ...filter, sort, ...over };
    const query = new URLSearchParams(Object.entries(merged).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
    return query.size ? `/seller/finance/income?${query}` : "/seller/finance/income";
  };

  const days: Record<string, string> = resolved.period === "custom" ? { from: resolved.fromDay, to: resolved.toDay } : { period: resolved.period };
  const exportParams = new URLSearchParams([...Object.entries(days), ...Object.entries(filter)]);
  const exportHref = `/seller/finance/income/export?${exportParams}`;
  const narrowed = !!(q || state || method || courier || stage || paged);
  const back = `?back=${encodeURIComponent(href({ cursor: paged ? cursor : undefined }))}`;

  return (
    <section className="grid min-w-0 gap-6">
      <PageHeader
        title="Penghasilan"
        back={{ href: `/seller/finance?${new URLSearchParams(days)}`, label: "Keuangan" }}
        more={[{ label: "Unduh CSV", icon: <DownloadIcon />, href: exportHref, external: true, note: totals.orders > INCOME_CSV_MAX_ROWS && `Hanya ${angka(INCOME_CSV_MAX_ROWS)} pesanan terbaru` }]}
      />

      <Notice error={sp.error} alert={resolved.rangeError} />

      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <PeriodPicker action="/seller/finance/income" period={resolved.period} today={resolved.todayWib} range={result.range} keep={{ ...filter, sort }} />
          <FilterTabs<"" | "paid"> label="Tanggal yang dipakai" current={paid ? "paid" : ""} items={[{ value: "", label: "Tanggal pesanan", href: href({ basis: undefined, cursor: undefined }) }, { value: "paid", label: "Tanggal dibayar", href: href({ basis: "paid", cursor: undefined }) }]} />
        </div>

        <FilterTabs<"" | "open" | MoneyState>
          label="Filter status uang pesanan"
          current={state ?? (stage ? "cod_outstanding" : "")}
          items={[
            { value: "", label: "Semua", href: href({ state: undefined, stage: undefined, cursor: undefined }), count: all },
            { value: "open", label: "Belum dibayar pembeli", href: href({ state: "open", stage: undefined, cursor: undefined }), count: OPEN_MONEY_STATES.reduce((n, s) => n + states[s], 0) },
            ...MONEY_STATES.map((s) => ({
              value: s,
              label: MONEY_STATE_LABEL[s],
              href: href({ state: s, stage: undefined, cursor: undefined }),
              count: states[s],
            })),
          ]}
        />
        {(all > 0 || narrowed) && (
          <ListToolbar
            key={`${state}:${stage}:${sort}`}
            action="/seller/finance/income"
            keep={{ ...periodQuery, state, method, basis: filter.basis, sort }}
            search={{ value: q ?? "", label: "Cari pesanan", placeholder: "Cari nomor, pembeli, resi, atau produk", maxLength: ORDER_SEARCH_MAX }}
            found={{ count: totals.orders, noun: "pesanan" }}
            filters={[
              ...courierFilter(courier ?? "", [...couriers, { code: "none", label: "Tanpa kurir" }]),
              // Set by a link of Keuangan; here it can only be taken off again.
              ...(stage ? [{ name: "stage", label: "Tahap", icon: <ListChecksIcon />, value: stage, options: [{ value: stage, label: STAGE_LABEL[stage] }] }] : []),
            ]}
          >
            <SortMenu value={sort ?? ""} options={[{ value: "", label: "Terbaru dulu", href: href({ sort: undefined, cursor: undefined }) }, { value: "oldest", label: "Terlama dulu", href: href({ sort: "oldest", cursor: undefined }) }]} />
          </ListToolbar>
        )}
      </div>

      <KpiStrip
        label="Ringkasan penghasilan periode ini"
        items={[
          { label: "Bersih toko", value: rupiah(totals.netIdr), note: totals.withCourierOrders > 0 ? `${basisText}, termasuk COD di kurir` : basisText },
          { label: "Sudah masuk", value: rupiah(totals.collectedIdr - totals.withCourierIdr), note: paid ? basisText : `${angka(totals.collectedOrders - totals.withCourierOrders)} dari ${angka(totals.orders)} pesanan ${when}`, testId: "income-received" },
          totals.withCourierOrders > 0 && { label: "COD ditagih kurir", value: rupiah(totals.withCourierIdr), note: `${angka(totals.withCourierOrders)} pesanan, ${basisText}, belum masuk ke toko`, testId: "income-with-courier", ...(!state && !stage && { href: href({ state: "cod_collected", cursor: undefined }) }) },
          !paid && { label: "Belum dibayar pembeli", value: rupiah(totals.expectedNetIdr), note: `perkiraan bersih, ${basisText}`, testId: "income-expected", ...(!state && !stage && totals.expectedNetIdr > 0 && { href: href({ state: "open", cursor: undefined }) }) },
          { label: "Refund dicatat", value: rupiah(totals.refundedIdr), note: basisText },
        ].filter((i) => !!i)}
      />

      {rows.length === 0 ? (
        narrowed ? (
          <EmptyState
            filtered
            title={q ? `Tidak ada pesanan yang cocok dengan “${q.length > 60 ? `${q.slice(0, 60)}…` : q}” di periode ini` : method ? `Tidak ada pesanan ${METHOD_SHORT[method]}${stateName ? ` berstatus “${stateName}”` : ""} di periode ini` : stateName ? `Tidak ada pesanan berstatus “${stateName}” di periode ini` : "Tidak ada pesanan lagi di halaman ini"}
            action={
              <Link href={href({ q: undefined, state: undefined, stage: undefined, method: undefined, courier: undefined, cursor: undefined })} className={buttonVariants({ variant: "outline" })}>
                Lihat semua pesanan
              </Link>
            }
          />
        ) : (
          <EmptyState pose="money"
            title="Belum ada pesanan di periode ini"
            action={
              resolved.period !== "90d" ? (
                <Link href="/seller/finance/income?period=90d" className={buttonVariants({ variant: "outline" })}>
                  Lihat 90 hari
                </Link>
              ) : (
                <Link href="/seller/orders" className={buttonVariants({ variant: "outline" })}>
                  Buka daftar pesanan
                </Link>
              )
            }
          />
        )
      ) : (
          <Table cards stickyHeader>
            <caption className="sr-only">Penghasilan per pesanan</caption>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-40">Pesanan</TableHead>
                <TableHead>Status uang</TableHead>
                <TableHead numeric className="sm:max-xl:hidden">Barang</TableHead>
                <TableHead numeric className="sm:max-xl:hidden">Ongkir & biaya</TableHead>
                <TableHead numeric>Tagihan</TableHead>
                <TableHead numeric>Bersih toko</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow
                  key={r.orderId}
                  href={`/seller/orders/${r.orderId}${back}`}
                  data-testid="income-row"
                >
                  <TableCell place="name" className="whitespace-normal">
                    <span className="flex items-baseline gap-x-2 sm:flex-wrap">
                      <Link href={`/seller/orders/${r.orderId}${back}`} className="shrink-0 font-medium text-foreground tabular-nums underline-offset-4 hover:underline">
                        #{r.orderId}
                      </Link>
                      <span className="min-w-0 text-sm font-medium wrap-anywhere max-sm:truncate">{r.buyerName}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
                      <span className="sm:hidden"> · tagihan {rupiah(r.buyerPaysIdr)}{r.refundedIdr > 0 && `, refund ${rupiah(r.refundedIdr)}`}</span>
                    </span>
                  </TableCell>
                  <TableCell place="state" className="whitespace-normal">
                    <StatusBadge label={MONEY_STATE_LABEL[r.moneyState]} tone={MONEY_STATE_TONE[r.moneyState]} />
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {METHOD_SHORT[r.method]} · {r.paidAt ? `${r.method === "cod" ? "Diterima pembeli" : "Dibayar"} ${tanggalSaja(r.paidAt)}` : "Belum dibayar"}
                    </span>
                  </TableCell>
                  <TableCell numeric className="sm:max-xl:hidden">
                    <span>{rupiah(r.goodsIdr)}</span>
                    {r.discountIdr > 0 && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Diskon −{rupiah(r.discountIdr)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell numeric className="sm:max-xl:hidden">
                    <span>{rupiah(r.shippingIdr)}</span>
                    {r.storeFeeIdr > 0 && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Biaya toko −{rupiah(r.storeFeeIdr)}
                      </span>
                    )}
                    {r.codFeeIdr > 0 && r.storeFeeIdr === 0 && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Biaya COD {rupiah(r.codFeeIdr)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell numeric>
                    <span>{rupiah(r.buyerPaysIdr)}</span>
                    {r.refundedIdr > 0 && (
                      <span className="mt-0.5 block text-xs text-destructive">
                        Refund −{rupiah(r.refundedIdr)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell place="amount" numeric>
                    {isOpen(r.moneyState) ? (
                      <span data-testid="income-net"><span className="text-muted-foreground">{rupiah(r.expectedNetIdr)}</span><span className="mt-0.5 block text-xs text-muted-foreground">belum dibayar</span></span>
                    ) : (
                      <span data-testid="income-net"><span className="font-semibold">{rupiah(r.netIdr)}</span><span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">Bersih</span></span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            {/* The service's totals of the whole filter, not the sum of this page. */}
            <TableFooter className="max-sm:block" data-testid="income-foot">
              <TableRow className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-y-2 max-sm:py-3 max-sm:*:px-3 max-sm:*:py-0 max-sm:*:whitespace-normal">
                <TableCell colSpan={2} className="whitespace-normal max-sm:col-span-2">Total {angka(totals.orders)} pesanan<span className="block text-xs font-normal text-muted-foreground">{basisText}</span></TableCell>
                <TableCell numeric className="max-sm:text-left sm:max-xl:hidden"><FootLabel>Barang</FootLabel>{rupiah(totals.goodsIdr)}{totals.discountIdr > 0 && <Less>Diskon −{rupiah(totals.discountIdr)}</Less>}</TableCell>
                <TableCell numeric className="max-sm:text-left sm:max-xl:hidden"><FootLabel>Ongkir & biaya</FootLabel>{rupiah(totals.shippingIdr)}{totals.storeFeeIdr > 0 && <Less>Biaya toko −{rupiah(totals.storeFeeIdr)}</Less>}</TableCell>
                <TableCell numeric className="max-sm:text-left"><FootLabel>Tagihan</FootLabel><span data-testid="income-foot-bill">{rupiah(totals.buyerPaysIdr)}</span>{totals.refundedIdr > 0 && <Less>Refund −{rupiah(totals.refundedIdr)}</Less>}</TableCell>
                <TableCell numeric className="max-sm:text-left"><FootLabel>Bersih toko</FootLabel><span data-testid="income-foot-net">{rupiah(totals.netIdr)}</span>{totals.expectedNetIdr > 0 && <Less>{rupiah(totals.expectedNetIdr)} belum dibayar</Less>}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
      )}

      <OlderPager newest={paged ? href({ cursor: undefined }) : undefined} older={nextCursor ? href({ cursor: nextCursor }) : undefined} noun="pesanan" {...(sort && { labels: ["Kembali ke terlama", "Pesanan lebih baru"] as const })} />

      {/* The orders come first: these two explain the totals, they are not what the page is opened for. */}
      {(byMethod.length > 0 || rows.length > 0) && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          {byMethod.length > 0 && (
            <ConsoleSection
              id="metode"
              title="Per metode bayar"
              description={basisSentence}
              action={method && <Link href={href({ method: undefined, cursor: undefined })} scroll={false} className={buttonVariants({ variant: "ghost", size: "sm" })}>Semua metode</Link>}
            >
              <Table cards data-testid="income-methods">
                <caption className="sr-only">Penghasilan per metode bayar. Pilih metode untuk menyaring pesanan.</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Metode</TableHead>
                    <TableHead numeric>Pesanan</TableHead>
                    <TableHead numeric>Dibayar pembeli</TableHead>
                    <TableHead numeric>Bersih toko</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byMethod.map((m) => {
                    const to = href({ method: m.method === method ? undefined : m.method, cursor: undefined });
                    return (
                      <TableRow key={m.method} href={to} className={m.method === method ? "bg-accent/60" : undefined}>
                        <TableCell place="name">
                          <Link href={to} scroll={false} aria-current={m.method === method ? "true" : undefined} className="font-medium underline-offset-4 hover:underline aria-[current=true]:font-semibold">{METHOD_SHORT[m.method]}</Link>
                        </TableCell>
                        <TableCell place="state" numeric className="max-sm:text-left">{angka(m.orders)}<span className="sm:hidden"> pesanan</span></TableCell>
                        <TableCell numeric>{rupiah(m.collectedIdr)}{m.withCourierIdr > 0 && <Less>{rupiah(m.withCourierIdr)} masih di kurir</Less>}</TableCell>
                        <TableCell place="amount" numeric>{rupiah(m.netIdr)}<span className="block text-xs text-muted-foreground sm:hidden">dari {rupiah(m.collectedIdr)} dibayar</span></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </ConsoleSection>
          )}
          {rows.length > 0 && (
            <ConsoleSection id="rincian" title="Dari nilai barang ke bersih toko" description={basisSentence} data-testid="income-lines">
              <MoneyRows
                rows={[
                    ...incomeLines(totals).map((l) => ({ key: l.key, label: LINE_LABEL[l.key], value: signed(l.idr), testId: `income-line-${l.key}` })),
                    { key: "net", label: <strong className="font-semibold">Bersih toko</strong>, value: <strong className="font-semibold">{signed(totals.netIdr)}</strong>, testId: "income-line-net" },
                    ...marginLines(totals).map((l) => ({ key: l.key, label: MARGIN_LABEL[l.key], count: l.orders ? `${angka(l.orders)} pesanan` : undefined, value: signed(l.idr), testId: `income-line-${l.key}` })),
                    ...(totals.uniqueCodeIdr > 0 ? [{ key: "code", label: "Kode unik transfer, di luar angka lain di halaman ini", value: rupiah(totals.uniqueCodeIdr), testId: "income-unique-code" }] : []),
                ]}
              />
            </ConsoleSection>
          )}
        </div>
      )}
    </section>
  );
}
