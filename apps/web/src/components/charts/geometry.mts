// Pure helpers of the chart kit (T-180): scales, ticks, shares and short labels. No React, no data access; tested in packages/db/test/t180-charts.test.ts.

export type Unit = "rupiah" | "angka" | "persen" | "menit";

const num = (n: number, digits = 0) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits }).format(n);

/** A whole figure: "Rp 1.250.000", "1.250", "2,4%", "3 jam 10 mnt". `persen` takes basis points. */
export function full(n: number | null, unit: Unit): string {
  if (n === null) return "—";
  if (unit === "rupiah") return `${n < 0 ? "−" : ""}Rp\u00a0${num(Math.abs(n))}`;
  if (unit === "persen") return `${num(n / 100, 1)}%`;
  if (unit === "menit") return duration(n);
  return num(n);
}

/** "45 mnt", "3 jam 10 mnt", "2 hari 4 jam": the two largest parts. */
export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const [days, hours, rest] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
  if (days) return `${num(days)} hari${hours ? ` ${hours} jam` : ""}`;
  if (hours) return `${hours} jam${rest ? ` ${rest} mnt` : ""}`;
  return `${rest} mnt`;
}

const STEPS = [[1e12, "T"], [1e9, "M"], [1e6, "jt"], [1e3, "rb"]] as const;
/** An axis label: "Rp 1,2 jt", "Rp 500 rb", "12 rb"; under 10.000 a count stays whole. */
export function compact(n: number, unit: Unit): string {
  if (unit === "persen" || unit === "menit") return full(n, unit);
  const step = n >= (unit === "rupiah" ? 1e3 : 1e4) ? STEPS.find(([size]) => n >= size) : undefined;
  const text = step ? `${num(n / step[0], 1)}\u00a0${step[1]}` : num(n);
  return unit === "rupiah" && n !== 0 ? `Rp\u00a0${text}` : text;
}

/** The upper end of an axis with a labelled middle: both are round numbers, and whole ones for money and counts (`whole`). */
export function axisTop(max: number, whole = true): number {
  if (!(max > 0)) return whole ? 2 : 1;
  const half = max / 2;
  const power = 10 ** Math.floor(Math.log10(half));
  for (const p of [power, power * 10]) for (const s of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
    const step = Number((s * p).toPrecision(3));
    if (step >= half * (1 - 1e-9) && (!whole || Number.isInteger(step))) return step * 2;
  }
  return power * 20;
}

/** Percent against the time before; null when there is nothing to compare with. */
export const change = (now: number | null, before: number | null): number | null => (now === null || before === null || before <= 0 ? null : Math.round(((now - before) / before) * 100));

/** Middle of band `i` of `n`, in percent of the plot. */
export const bandCenter = (i: number, n: number) => ((i + 0.5) / n) * 100;
/** The band under a fraction (0..1) of the plot. */
export const bandAt = (fraction: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(fraction * n)));

const at = (values: readonly (number | null)[], top: number, i: number) => `${bandCenter(i, values.length).toFixed(2)} ${(100 - (values[i]! / top) * 100).toFixed(2)}`;
/** A line in a 100 × 100 box from point `from` to `to`; an unknown point breaks it, and a lone known point is a zero-length stroke (a dot). */
export function linePath(values: readonly (number | null)[], top: number, from = 0, to = values.length - 1): string {
  let d = "";
  for (let i = from; i <= to; i++) {
    if (values[i] == null) continue;
    const joined = i > from && values[i - 1] != null;
    d += `${joined ? "L" : "M"}${at(values, top, i)}`;
    if (!joined && (i === to || values[i + 1] == null)) d += "h0";
  }
  return d;
}
/** The wash under the same line, one closed shape per unbroken piece. */
export function areaPath(values: readonly (number | null)[], top: number, to = values.length - 1): string {
  let d = "";
  for (let i = 0; i <= to; i++) {
    if (values[i] == null || (i > 0 && values[i - 1] != null)) continue;
    let end = i;
    while (end < to && values[end + 1] != null) end++;
    if (end === i) continue;
    d += `M${bandCenter(i, values.length).toFixed(2)} 100`;
    for (let k = i; k <= end; k++) d += `L${at(values, top, k)}`;
    d += `L${bandCenter(end, values.length).toFixed(2)} 100Z`;
  }
  return d;
}

export type XTick = { i: number; x: number; anchor: "start" | "middle" | "end" };
/** At most `max` labels at equal steps: days count back from the newest, hours forward from 00 in steps of 1, 2, 3, 4 or 6. A label at the edge stays inside. */
export function xTicks(n: number, max: number, hourly = false): XTick[] {
  if (n < 1) return [];
  const need = Math.max(1, Math.ceil(n / max));
  const step = hourly ? ([1, 2, 3, 4, 6, 12].find((s) => s >= need) ?? need) : need;
  const picked: number[] = [];
  for (let i = hourly ? 0 : n - 1; i >= 0 && i < n; i += hourly ? step : -step) picked.push(i);
  if (!hourly) picked.reverse();
  return picked.map((i) => {
    const x = bandCenter(i, n);
    return x < 4 && n > 1 ? { i, x: 0, anchor: "start" } : x > 96 && n > 1 ? { i, x: 100, anchor: "end" } : { i, x, anchor: "middle" };
  });
}

/** "2026-12-23" plus days. */
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The Asia/Jakarta calendar day and hour of an instant. */
export function jakarta(d: Date): { day: string; hour: string } {
  const iso = new Date(d.getTime() + 7 * 3_600_000).toISOString();
  return { day: iso.slice(0, 10), hour: iso.slice(11, 13) };
}
const short = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const long = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
/** "23 Des" */
export const dayShort = (day: string) => short.format(new Date(`${day}T00:00:00Z`));
/** "24 Nov – 23 Des", one day as "23 Des"; the year only when it is not this one. */
export function daysText(from: string, to: string, today: string): string {
  const text = from === to ? dayShort(to) : `${dayShort(from)} – ${dayShort(to)}`;
  return from.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${to.slice(0, 4)}`;
}
/** "Rabu, 23 Des" */
export const dayLong = (day: string) => long.format(new Date(`${day}T00:00:00Z`));
const monthName = new Intl.DateTimeFormat("id-ID", { month: "short", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
/** "Des" for "2026-12". */
export const monthShort = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));
/** "Desember 2026" */
export const monthLong = (month: string) => monthYear.format(new Date(`${month}-01T00:00:00Z`));
/** "14.00–15.00" for hour "14" and one hour. */
export const hours = (hour: number, length = 1) => `${String(hour).padStart(2, "0")}.00–${String(hour + length).padStart(2, "0")}.00`;

/** Fills `{day}` in a link template. */
export const fillDay = (template: string, day: string) => template.replaceAll("{day}", day);

export type Part = { value: number };
/** Parts of one bar in percent: each visible part is at least `min` wide, the rest shares what is left, so they always end at 100. */
export function segments(values: readonly number[], min = 1.5): { x: number; width: number }[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => ({ x: 0, width: 0 }));
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const small = raw.filter((w) => w > 0 && w < min).length * min;
  const big = raw.reduce((sum, w) => sum + (w >= min ? w : 0), 0);
  let x = 0;
  return raw.map((w) => {
    const width = w <= 0 ? 0 : w < min ? min : big > 0 ? (w / big) * (100 - small) : w;
    const start = x;
    x += width;
    return { x: start, width };
  });
}

/** At most `max` parts in the given order; the smallest beyond that become one `rest`. Order stays, so a part keeps its colour. */
export function foldParts<T extends Part>(parts: readonly T[], max: number): { kept: T[]; rest: T[] } {
  const known = parts.filter((p) => p.value > 0);
  if (known.length <= max) return { kept: known, rest: [] };
  const keep = new Set([...known].sort((a, b) => b.value - a.value).slice(0, max - 1));
  return { kept: known.filter((p) => keep.has(p)), rest: known.filter((p) => !keep.has(p)) };
}

/** "12%", "0,4%" under one percent, "<0,1%" for a trace; null without a whole. */
export function share(part: number, whole: number): string | null {
  if (whole <= 0) return null;
  const p = (part / whole) * 100;
  return p > 0 && p < 0.1 ? "<0,1%" : `${num(p, p < 1 ? 1 : 0)}%`;
}

/** The bar of one ranked row in percent of its track: of the whole when the share of the whole is printed beside it, else of the largest row. A trace stays visible. */
export const rankWidth = (value: number, max: number, total?: number) => (value <= 0 || (total ?? max) <= 0 ? 0 : Math.min(100, Math.max(0.8, (value / (total ?? max)) * 100)));

/** 0 for nothing, else 1..levels by share of the busiest cell. */
export const level = (value: number, max: number, levels = 4) => (value <= 0 || max <= 0 ? 0 : Math.min(levels, Math.ceil((value / max) * levels)));

/** The busiest three hours of a week: 00–03, 03–06 .. 21–24 per weekday (1 = Monday). Every block that shares the first place, in the order of the week; none without orders. */
export function busiestBlocks(cells: readonly { weekday: number; hour: number; orders: number }[]): { blocks: { weekday: number; hour: number }[]; orders: number } {
  const sums = new Array<number>(56).fill(0);
  for (const c of cells) sums[(c.weekday - 1) * 8 + Math.floor(c.hour / 3)]! += c.orders;
  const orders = Math.max(...sums);
  return { orders, blocks: orders > 0 ? sums.flatMap((n, i) => (n === orders ? [{ weekday: Math.floor(i / 8) + 1, hour: (i % 8) * 3 }] : [])) : [] };
}

/** For each step: how many of the step before went on. Unknown (null) for the first, after an empty step, and when a step outnumbers the one before. */
export function funnelRates(counts: readonly number[]): { rate: number | null; lost: number | null }[] {
  return counts.map((count, i) => {
    const before = counts[i - 1];
    return i === 0 || !before || count > before ? { rate: null, lost: null } : { rate: count / before, lost: before - count };
  });
}
/** The step that lost most, or -1. */
export function biggestLoss(rates: readonly { lost: number | null }[]): number {
  let best = -1;
  rates.forEach((r, i) => { if ((r.lost ?? 0) > (best < 0 ? 0 : rates[best]!.lost!)) best = i; });
  return best;
}
