import { FunnelChart } from "@/components/charts/funnel-chart";
import { dayLong } from "@/components/charts/geometry.mts";
import { ShareBar } from "@/components/charts/share-bar";
import { ShowNumbers, TrendChart } from "@/components/charts/trend-chart";
import { ConsoleSection, KpiStrip, Nothing } from "@/components/console-section";
import { MoneyRows } from "@/components/money-rows";
import { SortHead } from "@/components/sort-head";
import { SortMenu } from "@/components/sort-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { angka, rupiah, tanggalIso } from "@/lib/format";
import { sellerTraffic, sellerTrend } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { DEVICE_LABEL, FACT, SOURCE_LABEL, STEP_LABEL, STEP_NOUN } from "./labels";
import { Bar, persen, PHONE_ROW, PhoneLine, STILL, type PartProps } from "./parts";
import { dayQuery, ordersHref, shownQuery } from "./range.mts";

/** A source without an order and with less than this part of the visits is told together with its like. */
const FEW = 0.05;

const SORTS = [
  { value: "visits", label: "Kunjungan terbanyak" },
  { value: "orders", label: "Pesanan terbanyak" },
  { value: "conversionBps", label: "Konversi tertinggi" },
  { value: "valueIdr", label: "Nilai tertinggi" },
] as const;
type SourceSort = (typeof SORTS)[number]["value"];
export const parseSourceSort = (v: unknown): SourceSort => SORTS.find((s) => s.value === v)?.value ?? "visits";

export async function Visitors({ scope, shown, now, sort }: PartProps & { sort: SourceSort }) {
  const [trend, traffic] = await Promise.all([sellerTrend(scope, shown.range, now), sellerTraffic(scope, shown.range, now)]);
  const { totals } = trend;
  const devices = traffic.devices.filter((d) => d.visits > 0);
  const seen = (totals.visits ?? 0) > 0;
  const day = `/seller/analytics?bagian=pengunjung&${dayQuery(shown)}`;
  const visits = traffic.sources.reduce((sum, s) => sum + (s.visits ?? 0), 0);
  const few = traffic.sources.filter((s) => s.orders === 0 && (s.visits ?? 0) < visits * FEW);
  const fold = few.length > 1;
  const sources = [
    ...traffic.sources.filter((s) => !fold || !few.includes(s)).map((s) => ({ ...s, label: SOURCE_LABEL[s.source] })),
    ...(fold ? [{ source: "few", label: "Lainnya", visits: few.reduce((sum, s) => sum + (s.visits ?? 0), 0), orders: 0, valueIdr: 0, conversionBps: 0 }] : []),
  ].sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1));
  const most = Math.max(1, ...sources.map((s) => s[sort] ?? 0));
  const href = (by: SourceSort) => `/seller/analytics${shownQuery(shown, {}, { urut: by === "visits" ? undefined : by })}`;
  const head = (by: SourceSort) => ({ numeric: true, href: href(by), active: sort === by && ("descending" as const) });
  // Whole days only: today is still running.
  const counted = trend.points.filter((p) => p.visits !== null && p.key !== shown.today);
  const busiest = trend.granularity === "day" && counted.length > 1 && counted.reduce((a, b) => (b.visits! > a.visits! ? b : a));
  const none = <Nothing>Belum ada kunjungan tercatat di periode ini.</Nothing>;

  return (
    <>
      <ConsoleSection id="kunjungan" title="Kunjungan toko" description={traffic.since && `Tercatat sejak ${tanggalIso(traffic.since)}.`} data-testid="analytics-visits" action={seen && trend.granularity !== "hour" && <ShowNumbers />}>
        {!seen ? none : trend.granularity === "hour" ? (
          <KpiStrip
            label="Kunjungan hari itu"
            items={[
              { label: "Kunjungan", value: angka(totals.visits!) },
              { label: "Pesanan", value: angka(totals.orders), href: totals.orders > 0 ? ordersHref(shown) : undefined },
              { label: "Konversi", value: persen(totals.conversionBps), note: "pesanan per kunjungan" },
            ]}
          />
        ) : <TrendChart trend={trend} now={now} metrics={["visits", "orders", "conversion"]} hrefFor={{ visits: day, orders: day, conversion: day }} />}
      </ConsoleSection>

      {(seen || traffic.sources.length > 0) && (
        <>
          <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <ConsoleSection id="corong" title={FACT.funnel} className="grid-rows-[auto_1fr]" data-testid="analytics-funnel">
              {!seen || !traffic.funnel ? none : <FunnelChart steps={traffic.funnel.map((s) => ({ key: s.step, label: STEP_LABEL[s.step], noun: STEP_NOUN[s.step], count: s.count, href: s.step === "product" ? `/seller/analytics${shownQuery(shown, { section: "produk" }, { urut: "views" })}` : s.step === "order" && s.count > 0 ? ordersHref(shown) : undefined }))} />}
            </ConsoleSection>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] gap-6">
              <ConsoleSection id="perangkat" title="Perangkat" data-testid="analytics-devices">
                {devices.length === 0 ? none : <ShareBar label="Kunjungan per perangkat" unit="angka" parts={traffic.devices.map((d, i) => ({ key: d.device, label: DEVICE_LABEL[d.device], value: d.visits, tone: ([1, 2, 3] as const)[i] }))} />}
              </ConsoleSection>
              {busiest && (
                <ConsoleSection id="per-hari" title="Kunjungan per hari" className="gap-2">
                  <MoneyRows rows={[
                    { key: "average", label: "Rata-rata", value: angka(Math.round(counted.reduce((sum, p) => sum + p.visits!, 0) / counted.length)) },
                    { key: "busiest", label: "Paling ramai", count: dayLong(busiest.key), value: angka(busiest.visits!) },
                  ]} />
                </ConsoleSection>
              )}
            </div>
          </div>

          <ConsoleSection id="sumber" title="Asal kunjungan" data-testid="analytics-sources" action={sources.length > 1 && <div className="md:hidden"><SortMenu value={sort} options={SORTS.map((s) => ({ ...s, href: href(s.value) }))} /></div>}>
            {traffic.sources.length === 0 ? none : (
              <Table className="max-md:block">
                <caption className="sr-only">Kunjungan dan pesanan per asal</caption>
                <TableHeader className="max-md:sr-only">
                  <TableRow>
                    <TableHead>Asal</TableHead>
                    <SortHead {...head("visits")}>Kunjungan</SortHead>
                    <SortHead {...head("orders")}>Pesanan</SortHead>
                    <SortHead {...head("conversionBps")} title="Pesanan per kunjungan">Konversi</SortHead>
                    <SortHead {...head("valueIdr")}>Nilai barang</SortHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block">
                  {sources.map((s) => (
                    <TableRow key={s.source} href={s.orders > 0 ? ordersHref(shown, { source: s.source }) : undefined} className={cn(PHONE_ROW, s.orders === 0 && STILL)}>
                      <TableCell className="w-full whitespace-normal max-md:pr-0!">
                        {s.orders > 0 ? <Link href={ordersHref(shown, { source: s.source })} className="font-medium underline-offset-4 hover:underline">{s.label}</Link> : <span className="font-medium">{s.label}</span>}
                        {s[sort] !== null && <Bar value={s[sort]} max={most} />}
                        <PhoneLine parts={[[s.visits, "kunjungan"], [s.orders, "pesanan"]]} />
                      </TableCell>
                      <TableCell numeric className="max-md:hidden">{s.visits === null ? "—" : angka(s.visits)}</TableCell>
                      <TableCell numeric className="max-md:hidden">{angka(s.orders)}</TableCell>
                      <TableCell numeric className="max-md:hidden">{persen(s.conversionBps)}</TableCell>
                      <TableCell numeric>
                        <span className="block font-medium">{rupiah(s.valueIdr)}</span>
                        {s.conversionBps !== null && <span className="block text-xs text-muted-foreground md:hidden">konversi {persen(s.conversionBps)}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </ConsoleSection>
        </>
      )}
    </>
  );
}
