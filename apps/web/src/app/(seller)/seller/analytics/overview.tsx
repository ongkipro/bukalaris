import { jakarta } from "@/components/charts/geometry.mts";
import { Heatmap } from "@/components/charts/heatmap";
import { RankBars } from "@/components/charts/rank-bars";
import { ShareBar } from "@/components/charts/share-bar";
import { ShowNumbers, TrendChart } from "@/components/charts/trend-chart";
import { ConsoleSection, Facts, Nothing } from "@/components/console-section";
import { angka, rupiah, tanggalIso } from "@/lib/format";
import { orderStatusHue, orderStatusLabel } from "@/lib/status";
import { can, sellerFulfilment, sellerHeatmap, sellerPromotionMarks, sellerTraffic, sellerTrend, type CollectedMethod } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { METHOD_LABEL, SOURCE_LABEL } from "./labels";
import { Delta, Opens, type PartProps } from "./parts";
import { dayQuery, ordersHref, running, shownQuery } from "./range.mts";

/** The order list knows these methods; QRIS and virtual account are channels of one payment, which it cannot tell apart. */
const LISTED: Partial<Record<CollectedMethod, string>> = { cod: "cod", bank: "bank_transfer" };

export async function Overview({ scope, shown, now }: PartProps) {
  const [trend, heat, orders, traffic, promos] = await Promise.all([sellerTrend(scope, shown.range, now), sellerHeatmap(scope, shown.range, now), sellerFulfilment(scope, shown.range, now), sellerTraffic(scope, shown.range, now), can(scope, "promotions.read") ? sellerPromotionMarks(scope, shown.range, now) : []]);
  const { totals, previous, points } = trend;
  const hourly = trend.granularity === "hour";
  const best = points.reduce((a, b) => (b.value > a.value || (b.value === a.value && b.orders > a.orders) ? b : a));
  const returned = orders.statuses.find((s) => s.status === "returned")?.count ?? 0;
  const sources = traffic.sources.filter((s) => s.orders > 0);
  const day = `/seller/analytics?${dayQuery(shown)}`;
  const marks = promos.map((p) => ({ key: hourly ? jakarta(p.at).hour : jakarta(p.at).day, label: `${p.kind === "voucher" ? "Voucher" : "Flash sale"} ${p.name} ${p.edge === "start" ? "mulai" : "berakhir"}` }));
  const paid = orders.payments.reduce((sum, p) => sum + p.valueIdr, 0);

  const payments = (
    <ConsoleSection id="bayar" title="Cara bayar" data-testid="analytics-payments">
      {orders.payments.length === 0 ? <Nothing>Belum ada pesanan di periode ini.</Nothing> : (
        <RankBars label="Nilai barang per cara bayar" unit="rupiah" total={paid} rows={orders.payments.map((p) => ({ key: p.method, label: METHOD_LABEL[p.method], value: p.valueIdr, note: `${angka(p.orders)} pesanan`, href: LISTED[p.method] && ordersHref(shown, { payment: LISTED[p.method]! }) }))} />
      )}
    </ConsoleSection>
  );

  const sold = sources.length > 0 && (
    <ConsoleSection id="asal" title="Sumber penjualan" action={<Link href={`/seller/analytics${shownQuery(shown, { section: "pengunjung" })}`} className="inline-flex min-h-6 items-center text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11">Semua sumber</Link>} data-testid="analytics-sales-sources">
      <RankBars label="Nilai barang per sumber" unit="rupiah" total={totals.value} rows={sources.slice(0, 5).map((s) => ({ key: s.source, label: SOURCE_LABEL[s.source], value: s.valueIdr, note: `${angka(s.orders)} pesanan`, href: ordersHref(shown, { source: s.source }) }))} />
    </ConsoleSection>
  );

  const statuses = (
    <ConsoleSection id="status" title="Status pesanan" data-testid="analytics-statuses">
      <ShareBar columns={!hourly} max={9} label="Pesanan per status" unit="angka" parts={orders.statuses.map((s) => ({ key: s.status, label: orderStatusLabel[s.status], value: s.count, hue: orderStatusHue[s.status], href: ordersHref(shown, { status: s.status }) }))} />
    </ConsoleSection>
  );

  return (
    <>
      <ConsoleSection id="tren" title="Penjualan" description="Termasuk yang belum dibayar." action={<div className="flex flex-wrap items-center gap-x-4 gap-y-1">{totals.orders > 0 && <Link href={ordersHref(shown)} className="inline-flex min-h-6 items-center text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11" data-testid="trend-orders">{angka(totals.orders)} pesanan</Link>}<ShowNumbers /></div>}>
        <div className="grid min-w-0 gap-6" data-testid="daily-chart">
          <TrendChart
            key={trend.granularity}
            trend={trend}
            now={now}
            marks={marks}
            // Visits are kept per day, so an hour has none.
            metrics={hourly ? ["value", "orders", "average", "cancelled"] : ["value", "orders", "average", "cancelled", "visits", "conversion"]}
            hrefFor={{ value: day, orders: day, average: day, cancelled: day }}
          />
          {totals.orders === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="daily-chart-caption">Belum ada pesanan di periode ini.</p>
          ) : (
            <Facts
              columns={3}
              items={[
                [hourly ? "Jam terbaik" : "Hari terbaik", <span key="b" data-testid="daily-chart-caption" className="tabular-nums">{hourly ? `${best.key}.00` : tanggalIso(best.key)}, {angka(best.orders)} pesanan, {rupiah(best.value)}</span>],
                ["Barang terjual", <span key="u" className="tabular-nums">{angka(totals.units)} {!running(shown) && <Delta now={totals.units} before={previous.units} />}</span>],
                hourly ? ["Kunjungan", <span key="v" className="tabular-nums">{totals.visits === null ? "—" : angka(totals.visits)}</span>] : ["Pesanan diretur", <span key="r" className="tabular-nums"><Opens href={returned > 0 && ordersHref(shown, { status: "returned" })}>{angka(returned)}</Opens></span>],
              ]}
            />
          )}
        </div>
      </ConsoleSection>

      {/* Without a single order the line above says it all. */}
      {orders.statuses.length > 0 && (
        hourly ? (
          // The hours of a single day are the chart above.
          <div className={cn("grid min-w-0 gap-6", sold ? "xl:grid-cols-3" : "lg:grid-cols-2")}>
            {statuses}
            {payments}
            {sold}
          </div>
        ) : (
          <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className={COLUMN}>
              <ConsoleSection id="jam" title="Jam ramai" action={heat.busiest ? <ShowNumbers label="Tabel jam ramai" /> : undefined} data-testid="analytics-hours">
                {heat.busiest ? <Heatmap cells={heat.cells} /> : <Nothing>Belum ada pesanan di periode ini.</Nothing>}
              </ConsoleSection>
              {statuses}
            </div>
            <div className={COLUMN}>
              {payments}
              {sold}
            </div>
          </div>
        )
      )}
    </>
  );
}

/** Panels under each other; the last one takes the height that is left. */
const COLUMN = "grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] gap-6";
