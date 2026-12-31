"use client";

import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { addDays, areaPath, axisTop, bandAt, bandCenter, change, compact, dayLong, dayShort, fillDay, full, hours, jakarta, linePath, monthLong, monthShort, xTicks, type Unit } from "./geometry.mts";

export type TrendMetric = "value" | "orders" | "average" | "cancelled" | "visits" | "conversion";
type Point = { key: string; value: number; orders: number; chatOrders: number; cancelled: number; visits: number | null; prevValue: number; prevOrders: number; prevChatOrders: number; prevVisits: number | null };
type Totals = { value: number; orders: number; average: number | null; cancelled: number | null; visits: number | null; conversionBps: number | null };
/** One figure over time. `before` holds the same places of the period before, `previous` its total; `down`: less is better. */
export type TrendSeries = { key: string; label: string; unit: Unit; values: readonly (number | null)[]; total: number | null; before?: readonly (number | null)[] | undefined; previous?: number | null | undefined; bars?: boolean | undefined; down?: boolean | undefined; testId?: string | undefined; /** Places with nothing below them, so no link; else every place where all series are zero. */ closed?: readonly boolean[] | undefined };
/** Any figures over the same time: `keys` are "YYYY-MM-DD", "YYYY-MM" or the hours "00" to "23" of `day`; `previousDay` is the first day of the period before. */
export type SeriesTrend = { granularity: "hour" | "day" | "month"; keys: readonly string[]; day?: string | undefined; previousDay?: string | undefined; series: readonly TrendSeries[] };
/** What `sellerTrend` returns. */
export type TrendData = { granularity: "hour" | "day"; range: { from: Date }; previousRange: { from: Date }; points: readonly Point[]; totals: Totals; previous: Totals };

const ratio = (a: number, b: number | null) => (b ? a / b : null);
// More orders than visits: the counter missed visits, so a rate would be invented.
const bps = (orders: number, visits: number | null) => (visits && orders <= visits ? Math.round((orders / visits) * 10_000) : null);
type Def = { label: string; testId: string; unit: Unit; at: (p: Point) => number | null; before: ((p: Point) => number | null) | null; total: (t: Totals) => number | null; bars: boolean; down?: boolean };
const METRICS: Record<TrendMetric, Def> = {
  value: { label: "Nilai barang", testId: "kpi-goods", unit: "rupiah", at: (p) => p.value, before: (p) => p.prevValue, total: (t) => t.value, bars: true },
  orders: { label: "Pesanan", testId: "kpi-orders", unit: "angka", at: (p) => p.orders, before: (p) => p.prevOrders, total: (t) => t.orders, bars: true },
  average: { label: "Rata-rata", testId: "kpi-average", unit: "rupiah", at: (p) => { const r = ratio(p.value, p.orders); return r === null ? null : Math.round(r); }, before: (p) => { const r = ratio(p.prevValue, p.prevOrders); return r === null ? null : Math.round(r); }, total: (t) => t.average, bars: false },
  cancelled: { label: "Batal", testId: "kpi-cancelled", unit: "angka", at: (p) => p.cancelled, before: null, total: (t) => t.cancelled, bars: true, down: true },
  visits: { label: "Kunjungan", testId: "kpi-visits", unit: "angka", at: (p) => p.visits, before: (p) => p.prevVisits, total: (t) => t.visits, bars: true },
  conversion: { label: "Konversi", testId: "kpi-conversion", unit: "persen", at: (p) => bps(p.orders - p.chatOrders, p.visits), before: (p) => bps(p.prevOrders - p.prevChatOrders, p.prevVisits), total: (t) => t.conversionBps, bars: false },
};
/** The time before, summed over some of its hours; what the points do not carry stays unknown. */
function upTo(points: readonly Point[]): Totals {
  const value = points.reduce((sum, p) => sum + p.prevValue, 0);
  const orders = points.reduce((sum, p) => sum + p.prevOrders, 0);
  return { value, orders, average: orders ? Math.round(value / orders) : null, cancelled: null, visits: null, conversionBps: null };
}
/** The seller's figures as series; half a day against a whole one is always a loss, so today is held against yesterday up to the same hour. */
function sellerSeries(trend: TrendData, metrics: readonly TrendMetric[], now?: Date): SeriesTrend {
  const { points, totals, granularity } = trend;
  const day = jakarta(trend.range.from).day;
  const clock = now && jakarta(now);
  const hour = granularity === "hour" && clock && clock.day === day ? points.findIndex((p) => p.key === clock.hour) : -1;
  const previous = hour >= 0 ? upTo(points.slice(0, hour + 1)) : trend.previous;
  return {
    granularity, day, previousDay: jakarta(trend.previousRange.from).day, keys: points.map((p) => p.key),
    series: metrics.map((key) => {
      const m = METRICS[key];
      const counts = key === "visits" || key === "conversion";
      return {
        key, label: m.label, unit: m.unit, bars: m.bars, down: m.down, testId: m.testId, total: m.total(totals), previous: m.total(previous),
        values: points.map(m.at), before: m.before ? points.map(m.before) : undefined,
        closed: points.map((p) => p.orders + p.cancelled === 0 && !(counts && p.visits)),
      };
    }),
  };
}
const COLUMNS: Record<number, string> = { 1: "", 2: "grid-cols-2", 3: "grid-cols-2 @md:grid-cols-3", 4: "grid-cols-2 @lg:grid-cols-4", 5: "grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-5", 6: "grid-cols-2 @md:grid-cols-3 @3xl:grid-cols-6" };
/** Up to a day of hours or two weeks reads best as bars; more points as a line. */
const MAX_BARS = 24;
/** CSS width of a bar: 60 % of its band and never a slab. Whole class names, because the CSP refuses `style=`. */
const barWidth = (n: number) => (n <= 7 ? "w-[min(8.5%,24px)]" : n <= 14 ? "w-[min(4.4%,24px)]" : "w-[min(2.7%,24px)]");

/** A change against the time before, in words for a screen reader. A rate changes by points, not by percent of a percent. */
function Delta({ now, before, unit, down, className }: { now: number | null; before: number | null; unit: Unit; down?: boolean | undefined; className?: string }) {
  const percent = change(now, before);
  if (percent === null) return null;
  const by = unit === "persen" ? Math.round((now! - before!) / 10) / 10 : percent;
  const text = `${full(Math.abs(by), "angka")}`;
  if (by === 0) return <span className={cn("text-muted-foreground", className)}>tetap</span>;
  return (
    <span className={cn("whitespace-nowrap", (down ? by < 0 : by > 0) ? "text-success" : "text-destructive", className)}>
      <span aria-hidden>{by > 0 ? "▲" : "▼"} </span>
      <span className="sr-only">{by > 0 ? "naik " : "turun "}</span>
      {unit === "persen" ? `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(Math.abs(by))} poin` : `${text}%`}
    </span>
  );
}

/** Something that happened in one place of the time line: "Voucher HEMAT10 mulai". */
export type TrendMark = { key: string; label: string };
type Common = { now?: Date | undefined; hrefFor?: string | Partial<Record<string, string>> | undefined; /** What `hrefFor` opens, when it is not that day by the hour (or that month). */ opens?: string | undefined; compare?: boolean; marks?: readonly TrendMark[] | undefined; className?: string };

/** "Lihat angka" for the `action` of the section a TrendChart stands in: it shows the chart's table, by keyboard and without JavaScript (globals.css). */
export const ShowNumbers = ({ label = "Lihat angka" }: { label?: string }) => (
  <details data-chart-numbers className="group/nums">
    <summary className="flex min-h-6 cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11 [&::-webkit-details-marker]:hidden">
      {label}
      <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 transition-transform group-open/nums:rotate-180 motion-reduce:transition-none" />
    </summary>
  </details>
);

/**
 * Figures over time (D-96). Each figure is a button that draws its own series; the mouse, a finger or the arrow keys read one day (hour, month), and a
 * click or Enter opens `hrefFor` of that day, hour by hour, unless nothing happened on it ("{day}" becomes the key; one link for all, or one per series).
 * Seller Admin: pass the whole answer of `sellerTrend` as `trend`. Any other surface: `series`. With the `now` it was asked with the running day is drawn
 * open and later hours are left out, they are not zero. `compare={false}` hides every comparison. Geometry is in attributes and classes: the production
 * CSP refuses `style=` in server HTML.
 */
export function TrendChart(props: Common & ({ trend: TrendData; metrics?: readonly TrendMetric[] } | { series: SeriesTrend })) {
  if ("series" in props) return <SeriesChart {...props} />;
  const { trend, metrics = ["value", "orders", "average", "cancelled"], hrefFor, ...rest } = props;
  // The page of one day shows orders; visits have a page of their own, so one link for all does not include them.
  const links = typeof hrefFor === "string" ? Object.fromEntries(metrics.filter((m) => m !== "visits" && m !== "conversion").map((m) => [m, hrefFor])) : hrefFor;
  return <SeriesChart {...rest} hrefFor={links} series={sellerSeries(trend, metrics, props.now)} />;
}

const WORD = { hour: "jam", day: "hari", month: "bulan" } as const;
function SeriesChart({ series: { granularity, keys: places, day: firstDay = "", previousDay, series }, now, hrefFor, opens: opensWhat, compare = true, marks = [], className }: Common & { series: SeriesTrend }) {
  const router = useRouter();
  const n = places.length;
  const hourly = granularity === "hour";
  const monthly = granularity === "month";
  const [metric, setMetric] = useState(series[0]?.key);
  const [at, setAt] = useState<{ i: number; by: "mouse" | "touch" | "key" } | null>(null);
  const [comparing, setComparing] = useState(true);
  const plot = useRef<HTMLDivElement>(null);
  const shown = series.find((m) => m.key === metric) ?? series[0]!;

  const clock = now ? jakarta(now) : null;
  const running = clock ? places.findIndex((key) => (hourly ? clock.day === firstDay && key === clock.hour : key === (monthly ? clock.day.slice(0, 7) : clock.day))) : -1;
  const last = running < 0 ? n - 1 : running;
  const values = shown.values.map((v, i) => (i > last ? null : v));
  const before = compare && shown.before ? shown.before : null;
  const hasBefore = before?.some((v) => (v ?? 0) > 0) ?? false;
  const past = hasBefore && comparing ? before : null;
  const max = Math.max(0, ...values.map((v) => v ?? 0), ...(past ?? []).map((v) => v ?? 0));
  const top = axisTop(max, shown.unit !== "persen");
  const bars = shown.bars !== false && n <= MAX_BARS;

  const i = at ? Math.min(at.i, last) : null;
  const short = (k: number) => (hourly ? `${places[k]!}.00` : monthly ? monthShort(places[k]!) : dayShort(places[k]!));
  const title = (k: number) => (hourly ? `${dayShort(firstDay)}, ${hours(Number(places[k]!))}` : monthly ? monthLong(places[k]!) : dayLong(places[k]!));
  const beforeDay = (k: number) => (!previousDay || monthly ? "sebelumnya" : dayShort(hourly ? previousDay : addDays(previousDay, k)));
  const template = hourly ? undefined : typeof hrefFor === "string" ? hrefFor : hrefFor?.[shown.key];
  const linkOf = (k: number) => (template && k <= last && !(shown.closed ? shown.closed[k] : series.every((m) => !m.values[k])) ? fillDay(template, places[k]!) : undefined);
  const href = i === null ? undefined : linkOf(i);
  const opens = opensWhat ?? (monthly ? "Buka bulan ini" : "Lihat per jam");
  const marked = (k: number) => marks.filter((m) => m.key === places[k]).map((m) => m.label);

  // A finger leaves the reading open; touching anywhere else closes it.
  const held = at?.by === "touch";
  useEffect(() => {
    if (!held) return;
    const close = (e: globalThis.PointerEvent) => { if (!plot.current?.contains(e.target as Node)) setAt(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [held]);

  if (n === 0) return null;
  const read = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt({ i: Math.min(last, bandAt((e.clientX - box.left) / box.width, n)), by: e.pointerType === "mouse" ? "mouse" : "touch" });
  };
  const keys = (e: KeyboardEvent) => {
    const from = i ?? last;
    const to = { ArrowLeft: i === null ? last : from - 1, ArrowRight: i === null ? last : from + 1, Home: 0, End: last }[e.key];
    if (to !== undefined) setAt({ i: Math.max(0, Math.min(last, to)), by: "key" });
    else if (e.key === "Enter" && href) router.push(href);
    else if (e.key === "Escape" && at) setAt(null);
    else return;
    e.preventDefault();
  };
  const value = i === null ? null : values[i]!;
  const was = i === null || !past ? null : past[i]!;
  const open = i !== null && i === running;
  const x = i === null ? 0 : bandCenter(i, n);
  const dotAt = (list: readonly (number | null)[], k: number) => `M${bandCenter(k, n)} ${100 - (list[k]! / top) * 100}h0`;
  const solid = running > 0 && values[running] !== null && values[running - 1] !== null ? running - 1 : last;
  const ticks = (count: number, name: string) => (
    <g className={name}>
      {xTicks(n, count, hourly).map((t) => <text key={t.i} x={`${t.x}%`} y="12" textAnchor={t.anchor}>{short(t.i)}</text>)}
    </g>
  );

  return (
    <figure className={cn("@container grid min-w-0 grid-rows-[auto_1fr] gap-5", className)} data-slot="trend-chart">
      <div role="group" aria-label="Angka di grafik" className={cn("grid gap-x-6", COLUMNS[series.length])}>
        {series.map((m) => {
          const figure = i === null ? m.total : m.values[i]!;
          return (
            <button key={m.key} type="button" aria-pressed={m === shown} onClick={() => setMetric(m.key)} data-testid={m.testId} className="group/kpi grid min-w-0 content-start gap-1 border-b-2 border-border py-3 text-left transition-colors hover:border-input aria-pressed:border-primary">
              <span className="text-sm text-muted-foreground group-hover/kpi:text-foreground group-aria-pressed/kpi:text-primary">{m.label}</span>
              <span className="truncate text-base font-semibold tabular-nums">{full(figure, m.unit)}</span>
              <span className="min-h-4 text-xs text-muted-foreground tabular-nums">
                {i !== null ? (hourly ? hours(Number(places[i]!)) : monthly ? monthLong(places[i]!) : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${places[i]!}T00:00:00Z`))) : compare && <Delta now={m.total} before={m.previous ?? null} unit={m.unit} down={m.down} />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(11rem,1fr)_auto] gap-x-3">
        <div className="col-span-2 mb-4 flex min-h-6 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {past ? (
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="flex items-center gap-2"><Key />{hourly ? dayShort(firstDay) : "Periode ini"}</span>
              <span className="flex items-center gap-2"><Key past />{hourly || monthly || n === 1 ? beforeDay(0) : `${beforeDay(0)} – ${beforeDay(n - 1)}`}</span>
            </span>
          ) : <span />}
          {hasBefore && (
            <label className="flex min-h-6 cursor-pointer items-center gap-2 max-sm:min-h-11">
              Bandingkan
              <Switch checked={comparing} onChange={(e) => setComparing(e.target.checked)} />
            </label>
          )}
        </div>
        <div aria-hidden className="-my-2 flex flex-col justify-between text-right text-xs leading-4 text-muted-foreground tabular-nums">
          {[top, top / 2, 0].map((t) => <span key={t}>{max > 0 || t === 0 ? compact(t, shown.unit) : "\u00a0"}</span>)}
        </div>
        <div ref={plot} className="relative min-w-0" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAt(null); } /* the link in the reading is part of it */}>
          <svg
            role="img"
            aria-label={`${shown.label} per ${WORD[granularity]}. Panah kiri dan kanan membaca tiap ${WORD[granularity]}${template ? `, Enter membuka ${WORD[granularity]} itu` : ""}.`}
            tabIndex={0}
            className={cn("absolute inset-0 size-full touch-pan-y overflow-visible rounded-sm outline-offset-4", href ? "cursor-pointer" : "cursor-crosshair", at && at.by !== "key" && "outline-none!")}
            onPointerMove={read}
            onPointerDown={read}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }}
            onClick={() => { if (href && at?.by === "mouse") router.push(href); }}
            onKeyDown={keys}
          >
            {/* Nothing painted reaches the empty parts of the plot, so this takes the pointer there. */}
            <rect width="100%" height="100%" fill="transparent" />
            {["0%", "50%"].map((y) => <line key={y} x1="0" x2="100%" y1={y} y2={y} className="stroke-border" />)}
            {bars && i !== null && <rect x={`${(i / n) * 100}%`} width={`${100 / n}%`} height="100%" className="fill-muted" />}
            {bars && values.map((v, k) => {
              if (!v) return null;
              const h = (v / top) * 100;
              return <rect key={places[k]} x={`${bandCenter(k, n)}%`} y={`${100 - h}%`} height={`${h}%`} className={cn("-translate-x-1/2 [clip-path:inset(0_round_3px_3px_0_0)] [transform-box:fill-box]", barWidth(n), k === running ? "fill-primary/45" : "fill-primary")} />;
            })}
            <line x1="0" x2="100%" y1="100%" y2="100%" className="stroke-input/60" />
            {places.map((key, k) => marked(k).length > 0 && (
              <g key={key} data-slot="chart-mark">
                <line x1={`${bandCenter(k, n)}%`} x2={`${bandCenter(k, n)}%`} y1="0" y2="100%" strokeDasharray="2 3" className="stroke-foreground/40" />
                <circle cx={`${bandCenter(k, n)}%`} cy="0" r="4" className="fill-foreground stroke-card" strokeWidth="2" />
              </g>
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" className="overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
              {!bars && <path d={areaPath(values, top, last)} className="fill-primary/8" />}
              {past && <path d={linePath(past, top)} vectorEffect="non-scaling-stroke" strokeWidth="1.5" strokeDasharray="4 4" strokeLinecap="butt" className="stroke-input" />}
              {!bars && (
                <>
                  {i !== null && <path d={`M${x} 0V100`} vectorEffect="non-scaling-stroke" className="stroke-input" />}
                  <path d={linePath(values, top, 0, solid)} vectorEffect="non-scaling-stroke" strokeWidth="2" className="stroke-primary" />
                  {solid < last && <path d={linePath(values, top, solid, last)} vectorEffect="non-scaling-stroke" strokeWidth="2" strokeDasharray="2 5" className="stroke-primary" />}
                </>
              )}
              {/* A zero-length round stroke stays a circle although the drawing stretches. */}
              {past && i !== null && past[i] != null && <><path d={dotAt(past, i)} vectorEffect="non-scaling-stroke" strokeWidth="11" className="stroke-card" /><path d={dotAt(past, i)} vectorEffect="non-scaling-stroke" strokeWidth="7" className="stroke-input" /></>}
              {!bars && i !== null && values[i] != null && <><path d={dotAt(values, i)} vectorEffect="non-scaling-stroke" strokeWidth="13" className="stroke-card" /><path d={dotAt(values, i)} vectorEffect="non-scaling-stroke" strokeWidth="9" className="stroke-primary" /></>}
            </svg>
          </svg>
          {i !== null && (
            <div
              data-slot="chart-tip"
              // Set after hydration only. Beside the reading, on the side with more room, always inside the plot's width. Above the plot for a finger, so every day stays free to touch.
              style={{ left: `clamp(0px, ${x < 50 ? `${x}% + 14px` : `${x}% - 14px - 12rem`}, max(0px, 100% - 12rem))` }}
              className={cn("absolute z-10 grid w-48 max-w-full gap-1 rounded-lg bg-popover p-3 text-xs shadow-lg ring-1 ring-foreground/10", held ? "bottom-full mb-2" : "pointer-events-none -top-2")}
            >
              <span className="text-muted-foreground">{title(i)}{open && " · belum selesai"}</span>
              <span className="flex items-center gap-2"><Key /><span className="text-sm font-semibold tabular-nums">{full(value, shown.unit)}</span></span>
              {past && (
                <>
                  <span className="flex items-center gap-2 text-muted-foreground tabular-nums"><Key past />{full(was, shown.unit)}<span className="ml-auto">{beforeDay(i)}</span></span>
                  {!open && <Delta now={value} before={was} unit={shown.unit} down={shown.down} className="tabular-nums" />}
                </>
              )}
              {marked(i).map((text) => <span key={text} className="text-foreground">{text}</span>)}
              {!held && href && <span className="text-primary">{at!.by === "key" ? "Enter" : "Klik"}: {opens.toLowerCase()}</span>}
              {held && href && (
                // Keeps the focus on the chart until the tap lands, or the reading would close under the finger.
                <Link href={href} onMouseDown={(e) => e.preventDefault()} className="-mx-3 -mb-3 mt-1 flex min-h-11 items-center border-t px-3 text-sm font-medium text-primary">{opens}</Link>
              )}
            </div>
          )}
        </div>
        <svg aria-hidden className="col-start-2 mt-2 h-4 w-full overflow-visible fill-muted-foreground text-xs tabular-nums">
          {ticks(hourly || n <= 14 ? 4 : 3, "@lg:hidden")}
          {ticks(8, "hidden @lg:inline")}
        </svg>
      </div>
      <p className="sr-only" aria-live="polite">{at?.by === "key" && i !== null && `${title(i)}${open ? ", belum selesai" : ""}: ${full(value, shown.unit)}${past ? `, sebelumnya ${full(was, shown.unit)}` : ""}${marked(i).map((text) => `. ${text}`).join("")}`}</p>
      {/* The hiding is on a box: a table grows past the 1 px of `sr-only` and would widen a phone page. `ShowNumbers` shows it to everyone. */}
      <div className="sr-only" data-chart-table>
        <table className="w-full text-sm tabular-nums [&_td]:py-2 [&_td]:pl-4 [&_td]:text-right [&_th]:py-2 [&_th]:font-medium [&_th[scope=col]:not(:first-child)]:pl-4 [&_th[scope=col]:not(:first-child)]:text-right [&_th]:text-left [&_tr]:border-b">
          <caption className="sr-only">{series.map((m) => m.label).join(", ")} per {WORD[granularity]}</caption>
          <thead className="text-muted-foreground"><tr><th scope="col">{hourly ? "Jam" : monthly ? "Bulan" : "Tanggal"}</th>{series.map((m) => <th key={m.key} scope="col">{m.label}</th>)}{hasBefore && <th scope="col">{shown.label} sebelumnya</th>}</tr></thead>
          <tbody>
            {places.slice(0, last + 1).map((key, k) => (
              <tr key={key}>
                {/* The link is there only while the table is shown (globals.css): before that it would be a stop nobody can see, and the chart opens the day by Enter. */}
                <th scope="row">{linkOf(k) ? <><span>{title(k)}</span><Link href={linkOf(k)!} className="text-primary underline-offset-4 hover:underline">{title(k)}</Link></> : title(k)}{marked(k).map((text) => <span key={text} className="block text-xs font-normal text-muted-foreground">{text}</span>)}</th>
                {series.map((m) => <td key={m.key}>{full(m.values[k]!, m.unit)}</td>)}{hasBefore && <td>{full(before![k]!, shown.unit)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/** The line key of a series. */
const Key = ({ past = false }: { past?: boolean }) => (
  <svg aria-hidden width="14" height="16" className="shrink-0"><path d="M0 8h14" strokeWidth={past ? 1.5 : 2.5} strokeDasharray={past ? "4 3" : undefined} className={past ? "stroke-input" : "stroke-primary"} /></svg>
);
