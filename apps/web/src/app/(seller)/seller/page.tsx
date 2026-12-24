import { log } from "@/lib/log";
import { dayShort, full } from "@/components/charts/geometry.mts";
import { ShareBar } from "@/components/charts/share-bar";
import { ShowNumbers, TrendChart, type TrendMetric } from "@/components/charts/trend-chart";
import { BackTo, DateRange } from "@/components/date-range";
import { EmptyState } from "@/components/empty-state";
import { MoneyRows, Total } from "@/components/money-rows";
import { Notice } from "@/components/notice";
import { ConsoleSection, KpiStrip } from "@/components/console-section";
import { HomeBand } from "@/components/home-band";
import { buttonVariants } from "@/components/ui/button";
import { seller } from "@/lib/context";
import { rupiah } from "@/lib/format";
import { buyerChats, can, coverImages, CUSTOM_RANGE_MAX_DAYS, customRange, PERIODS, listReviews, orderStatusCounts, recentOrders, sellerAnalytics, sellerDashboard, sellerFlow, sellerFulfilment, sellerProducts, sellerProductSignals, sellerTraffic, sellerTrend, sellerWork, startOfJakartaDay, sellerSetupChecklist, type Period } from "@bukalaris/db";
import { PlusIcon, ShoppingBagIcon, StoreIcon, TicketPercentIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { FACT, SOURCE_LABEL } from "./analytics/labels";
import { persen } from "./analytics/parts";
import { dayQuery, ordersHref, readBack } from "./analytics/range.mts";
import { angka } from "./_dashboard/kpi";
import { OrderFlow } from "./_dashboard/flow";
import { Goods } from "./_dashboard/goods";
import { collectedRows } from "./_dashboard/collected";
import { NewOrders } from "./_dashboard/new-orders";
import { held, orderMoney, refundRows } from "./_dashboard/order-money";
import { RecentReviews } from "./_dashboard/recent-reviews";
import { SetupChecklistCard } from "./_dashboard/setup-checklist";

export const metadata = { title: "Ringkasan — Bukalaris" };

/** `YYYY-MM-DD` of a WIB midnight instant (the `max` of the date inputs). */
const tanggalIso = (wibMidnight: Date) => new Date(wibMidnight.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const isPeriod = (p: unknown): p is Period => typeof p === "string" && (PERIODS as readonly string[]).includes(p);
const COLUMNS = "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";
/** One day has no visits per hour (they are counted per day), so its chart leaves both figures out; the funnel below has the day's visits. */
const DAY_METRICS = ["value", "orders", "average", "cancelled"] as const satisfies readonly TrendMetric[];
const METRICS = ["value", "orders", "visits", "conversion", "average", "cancelled"] as const satisfies readonly TrendMetric[];
const PERIOD_LABEL: Record<Period, string> = { today: "Hari ini", "7d": "7 hari", "30d": "30 hari" };
const SHIPPING = "/seller/analytics?bagian=pengiriman";
const SAVED: Record<string, string> = { confirm: "dikonfirmasi", process: "mulai diproses" };
function savedText(saved: unknown): string | undefined {
  const [, step, id] = /^([a-z]+)-(\d{1,15})$/.exec(typeof saved === "string" ? saved : "") ?? [];
  return step && step in SAVED ? `Pesanan #${id} ${SAVED[step]}.` : undefined;
}
const More = ({ href, children }: { href: string; children: string }) => <Link href={href} className={buttonVariants({ variant: "link", size: "sm", className: "h-6 px-0" })}>{children}</Link>;
const DAY = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta" });

/** Seller overview (SC-01, T-41): store-scoped performance for a Jakarta-time period. Owner and staff. */
export default async function SellerHome({ searchParams }: PageProps<"/seller">) {
  const { ctx } = await seller();
  if (!ctx.ok) return null; // the layout renders the denial
  const sp = await searchParams;
  const now = new Date();
  // SC-01 custom range (`?from=&to=`, inclusive WIB days); a bad range falls back to today with a visible reason.
  const asked = sp.from !== undefined || sp.to !== undefined;
  const custom = asked ? customRange(sp.from, sp.to, now) : null;
  const period = custom ? "custom" : isPeriod(sp.period) ? sp.period : "today";
  const rangeError = asked && !custom ? "Rentang tanggal tidak valid. Cek lagi tanggalnya: paling lama 366 hari dan tidak lewat hari ini." : undefined;
  const todayWib = tanggalIso(startOfJakartaDay(now));
  const back = custom && sp.from === sp.to ? readBack(sp.dari, now) : undefined;
  const range = custom ?? (period === "custom" ? "today" : period);
  // T-117 (SC-01): only the owner sees the setup checklist (staff see nothing of it); it is fetched only for them.
  // Four lines of reads instead of fourteen at once: each read holds a pooled connection.
  const [[d, traffic], [trend, top], [work, counts, flow, chats, [newest]], [signals, month, sending, checklist, lately, covers]] = await Promise.all([
    (async () => [await sellerDashboard(ctx.scope, range, now), await sellerTraffic(ctx.scope, range, now)] as const)(),
    (async () => {
      const shown = await sellerTrend(ctx.scope, range, now);
      const best = async (of: typeof range) => (await sellerProducts(ctx.scope, of, now)).rows.filter((p) => p.units > 0);
      const own = await best(range);
      // A quiet morning still has a shelf: what sold in the last 30 days.
      return [shown, own.length > 0 || range === "30d" ? { rows: own, fallback: false } : { rows: await best("30d"), fallback: true }] as const;
    })(),
    (async () => {
      const flow = await sellerFlow(ctx.scope, now);
      return [await sellerWork(ctx.scope, now), await orderStatusCounts(ctx.scope), flow, await buyerChats(ctx.scope, Object.values(flow).flat().map((o) => o.id)), await recentOrders(ctx.scope, 1, now)] as const;
    })(),
    // Returns need time to come back and stock lasts days: both look at the last 30 days, whatever the period.
    (async () => {
      const signals = await sellerProductSignals(ctx.scope, now);
      const month = await sellerAnalytics(ctx.scope, "30d", now);
      const sending = await sellerFulfilment(ctx.scope, "30d", now);
      // A checklist failure must not take the whole overview down: the card is then left out and the error logged.
      const checklist = can(ctx.scope, "integrations.manage") && ctx.scope.billing.writable ? await sellerSetupChecklist(ctx.scope).catch((err: unknown) => (void log("error", err, { module: "seller.dashboard", operation: "setup_checklist" }), null)) : null;
      const { reviews } = await listReviews(ctx.scope, { limit: 3 });
      return [signals, month, sending, checklist, reviews, await coverImages(ctx.scope, [...new Set(reviews.map((r) => r.productId))])] as const;
    })(),
  ]);
  const { kpi } = d;
  // `to` is exclusive (tomorrow 00:00 WIB): the last day shown is the day before it.
  const lastDay = new Date(d.range.to.getTime() - 1);
  const days = { period, fromDay: tanggalIso(d.range.from), toDay: tanggalIso(startOfJakartaDay(lastDay)) };
  const income = [...(d.collected && (d.collected.totalIdr > 0 || kpi.total > 0) ? collectedRows(d.collected) : []), ...refundRows(d.money)];
  const money = orderMoney(d.money);
  const waiting = work.confirmCod + work.transferToCheck + work.onHold + work.toProcess + work.toShip;
  const hourly = trend.granularity === "hour";
  const [source] = traffic.sources.filter((s) => s.orders > 0);
  const [ended, returned] = month.couriers.reduce(([all, back], c) => [all + c.returnRate.denominator, back + c.returnRate.numerator], [0, 0]);
  const { cod } = month;
  const query = custom ? `from=${sp.from}&to=${sp.to}${back ? `&dari=${back.value}` : ""}` : period === "today" ? "" : `period=${period}`;
  /** The same days on the analytics page. */
  const analytics = (part?: string) => `/seller/analytics?${part ? `bagian=${part}&` : ""}${query || "period=today"}`;
  const shortcuts = [
    ...(can(ctx.scope, "catalog.write") ? [{ href: "/seller/products/new", label: "Tambah produk", icon: <PlusIcon /> }] : []),
    ...(can(ctx.scope, "promotions.manage") ? [{ href: "/seller/promotions?panel=baru", label: "Buat voucher", icon: <TicketPercentIcon /> }] : []),
    { href: "/seller/orders", label: "Pesanan", icon: <ShoppingBagIcon /> },
    { href: "/seller/theme", label: "Tema toko", icon: <StoreIcon /> },
  ];
  const when = period === "today" ? "hari ini" : period === "custom" ? "di rentang ini" : PERIOD_LABEL[period];
  const facts = [
    trend.totals.visits !== null && trend.totals.visits > 0 && { label: "Kunjungan jadi pesanan", value: persen(trend.totals.conversionBps), note: `${angka(trend.totals.visits)} kunjungan ${when}`, href: analytics("pengunjung"), testId: "fact-visits" },
    source && { label: "Sumber terbesar", value: SOURCE_LABEL[source.source], note: `${angka(source.orders)} pesanan ${when}`, href: analytics("pengunjung"), testId: "fact-source" },
    sending.shipped > 0 && { label: FACT.toShip, value: full(sending.toShipMedianMin, "menit"), note: sending.late > 0 ? <span className="text-destructive">{angka(sending.late)} paket telat</span> : "30 hari terakhir", href: SHIPPING, testId: "fact-speed" },
    cod.total > 0 && { label: FACT.codConfirmed, value: persen(cod.confirmationRate.bps), note: `${angka(cod.confirmationRate.numerator)} dari ${angka(cod.confirmationRate.denominator)}, 30 hari`, href: SHIPPING, testId: "kpi-cod-confirmed" },
    ended > 0 && { label: FACT.returns, value: persen(Math.round((returned * 10_000) / ended)), note: `${angka(returned)} dari ${angka(ended)} paket, 30 hari`, href: SHIPPING, testId: "return-rate" },
  ].filter((f) => !!f);
  /** A store that never had an order has no period to look at yet, unless the address asks for one. */
  const numbers = !!newest || period !== "today";
  const setup = checklist && <SetupChecklistCard checklist={checklist} />;

  return (
    <section className="grid gap-6">
      <HomeBand
        title={`Ringkasan ${ctx.scope.storeName}`}
        note={<>{DAY.format(now)}{waiting > 0 ? <> · <strong className="font-semibold text-foreground">{angka(waiting)} pesanan nunggu diproses</strong></> : newest && " · semua pesanan sudah beres"}</>}
        shortcuts={shortcuts}
      />

      <Notice alert={rangeError} error={sp.error} saved={savedText(sp.saved) && "1"} savedText={savedText(sp.saved)} />

      {/* What needs action comes first (D-55, UI-7); a store without orders starts with its setup. */}
      {!newest && setup}
      <OrderFlow flow={flow} counts={counts} work={work} chats={chats} fulfil={can(ctx.scope, "orders.fulfill")} query={query} />
      {newest && setup}

      {numbers && <>
      {/* Numbers follow, for the chosen period. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <DateRange action="/seller" presets={PERIODS.map((p) => ({ value: p, label: PERIOD_LABEL[p], href: p === "today" ? "/seller" : `/seller?period=${p}` }))} current={period} from={days.fromDay} to={days.toDay} today={todayWib} maxDays={CUSTOM_RANGE_MAX_DAYS} />
        {back && <BackTo href={`/seller?${back.query}`} label={back.label} />}
      </div>

      <div className={cn("grid gap-6", (income.length > 0 || money) && COLUMNS)}>
        {kpi.total === 0 ? (
          <EmptyState pose="chart"
            title={period === "custom" ? "Belum ada pesanan di rentang ini" : `Belum ada pesanan ${period === "today" ? "hari ini" : `dalam ${PERIOD_LABEL[period]} terakhir`}`}
            action={
              period !== "30d" ? (
                <Link href="/seller?period=30d" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Lihat 30 hari
                </Link>
              ) : (
                <Link href="/seller/orders" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Buka daftar pesanan
                </Link>
              )
            }
          />
        ) : (
          <ConsoleSection id="kpi-heading" title="Penjualan" description={`Termasuk yang belum dibayar.${trend.since && !hourly ? ` Kunjungan dihitung sejak ${dayShort(trend.since)}.` : ""}`} className="grid-rows-[auto_1fr]" action={<div className="flex flex-wrap gap-x-4 gap-y-1"><ShowNumbers /><a href={`/seller/analytics/export?${query || "period=today"}`} data-testid="home-export" className={buttonVariants({ variant: "link", size: "sm", className: "h-6 px-0" })}>Unduh CSV</a><More href={analytics()}>Lihat analitik</More></div>}>
            {/* A day opens this page for that day, hour by hour; its orders open from the amounts beside it. */}
            <TrendChart key={trend.granularity} trend={trend} now={now} metrics={hourly ? DAY_METRICS : METRICS} hrefFor={`/seller?${dayQuery(days)}`} />
          </ConsoleSection>
        )}
        {(income.length > 0 || money) && (
          <ConsoleSection id="collected-heading" title="Uang" data-testid="dashboard-collected">
            {/* Two different questions: what came in on these days, and where the money of the orders made on these days is. */}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6" data-testid="money-states">
              {income.length > 0 && <div><h3 className="text-xs text-muted-foreground">Diterima di periode ini</h3><MoneyRows rows={income} /></div>}
              {money && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
                  <Total label="Dari pesanan di periode ini" value={<span data-testid="money-order-value">{rupiah(money.total)}</span>} />
                  <ShareBar label="Uang dari pesanan di periode ini" unit="rupiah" parts={money.parts} />
                  <p className="text-xs text-muted-foreground tabular-nums"><Link href={ordersHref(days)} className="underline underline-offset-4 hover:text-foreground">{angka(money.orders)} pesanan</Link>, termasuk ongkir untuk kurir <span data-testid="kpi-shipping">{rupiah(kpi.shippingCollected)}</span></p>
                  {held(d.money) && <p className="text-sm text-muted-foreground">{held(d.money)}</p>}
                </div>
              )}
            </div>
          </ConsoleSection>
        )}
      </div>
      </>}

      <Goods best={top.rows} period={top.fallback ? "30 hari" : when} signals={signals} analytics={top.fallback ? "/seller/analytics?bagian=produk&period=30d" : analytics("produk")} />

      {lately.length > 0 && (
        <ConsoleSection id="reviews-heading" title="Ulasan terbaru" action={<More href="/seller/customers/reviews">Semua ulasan</More>}>
          <RecentReviews reviews={lately} covers={covers} now={now} />
        </ConsoleSection>
      )}
      {facts.length > 0 && (
        <ConsoleSection id="facts-heading" title="Performa toko" action={<More href={analytics()}>Buka analitik</More>}>
          <KpiStrip label="Performa toko" items={facts} />
        </ConsoleSection>
      )}
      <NewOrders latestId={newest?.id ?? 0} />
    </section>
  );
}
