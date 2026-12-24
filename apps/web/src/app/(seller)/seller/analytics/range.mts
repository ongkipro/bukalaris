// Which part and which days the analytics page shows, read from the address (T-180). Pure: the page and the download read it the same way; tested in packages/db/test/t180-analytics-range.test.ts.
import { addDays, daysText, jakarta } from "../../../../components/charts/geometry.mts";
import { CUSTOM_RANGE_MAX_DAYS, customRange, DAY_MS, jakartaDate } from "@bukalaris/db";

export { daysText };

export const SECTIONS = [
  { value: "ringkasan", label: "Ringkasan" },
  { value: "produk", label: "Produk" },
  { value: "pengunjung", label: "Pengunjung" },
  { value: "pelanggan", label: "Pelanggan" },
  { value: "pengiriman", label: "Pengiriman" },
  { value: "promosi", label: "Promosi" },
] as const;
export type Section = (typeof SECTIONS)[number]["value"];

export const PERIODS = [
  { value: "today", label: "Hari ini" },
  { value: "yesterday", label: "Kemarin" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
  { value: "90d", label: "90 hari" },
  { value: "month", label: "Bulan ini" },
  { value: "lastmonth", label: "Bulan lalu" },
] as const;
export type Preset = (typeof PERIODS)[number]["value"];
const DEFAULT: Preset = "30d";

/** Whole Jakarta days `fromDay`..`toDay`, both included. */
export type Shown = {
  section: Section;
  period: Preset | "custom";
  fromDay: string;
  toDay: string;
  range: { from: Date; to: Date };
  today: string;
  /** The period a single day was opened from (`?dari=`), to go back to. */
  back?: Back;
  /** What the address asked for and cannot be shown; the range is then the usual 30 days. */
  error?: string;
};

const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const monthStart = (day: string) => `${day.slice(0, 8)}01`;

function presetDays(preset: Preset, today: string): [from: string, to: string] {
  const lastMonth = shift(monthStart(today), -1);
  switch (preset) {
    case "today": return [today, today];
    case "yesterday": return [shift(today, -1), shift(today, -1)];
    case "7d": return [shift(today, -6), today];
    case "30d": return [shift(today, -29), today];
    case "90d": return [shift(today, -89), today];
    case "month": return [monthStart(today), today];
    case "lastmonth": return [monthStart(lastMonth), lastMonth];
  }
}

/** `value` is the word in the address, `query` opens the period again. */
export type Back = { value: string; label: string; query: string };
/** `?dari=7d` or `?dari=2026-12-01_2026-12-10`; anything else is ignored. */
export function readBack(v: unknown, now: Date): Back | undefined {
  if (typeof v !== "string") return undefined;
  const preset = PERIODS.find((p) => p.value === v);
  if (preset) return { value: v, label: preset.label, query: `period=${v}` };
  const [from, to, more] = v.split("_");
  return more === undefined && customRange(from, to, now) ? { value: v, label: daysText(from!, to!, jakartaDate(now)), query: `from=${from}&to=${to}` } : undefined;
}
/** The end of a chart link: one day ("{day}" is filled in by the chart) and where it was opened from. */
export const dayQuery = (s: { period: string; fromDay: string; toDay: string }) => `from={day}&to={day}&dari=${s.period === "custom" ? `${s.fromDay}_${s.toDay}` : s.period}`;

type Query = Record<string, string | string[] | undefined>;

export function readShown(sp: Query, now: Date): Shown {
  const today = jakartaDate(now);
  const section = SECTIONS.find((s) => s.value === sp.bagian)?.value ?? "ringkasan";
  const preset = (period: Preset, error?: string): Shown => {
    const [fromDay, toDay] = presetDays(period, today);
    return { section, period, fromDay, toDay, range: customRange(fromDay, toDay, now)!, today, ...(error && { error }) };
  };
  if (sp.from !== undefined || sp.to !== undefined) {
    const range = customRange(sp.from, sp.to, now);
    const back = sp.from === sp.to ? readBack(sp.dari, now) : undefined;
    if (range) return { section, period: "custom", fromDay: String(sp.from), toDay: String(sp.to), range, today, ...(back && { back }) };
    return preset(DEFAULT, `Rentang tanggal tidak valid. Cek lagi tanggalnya: paling lama ${CUSTOM_RANGE_MAX_DAYS} hari dan tidak lewat hari ini.`);
  }
  if (sp.period === undefined || sp.period === "") return preset(DEFAULT);
  const known = PERIODS.find((p) => p.value === sp.period);
  return known ? preset(known.value) : preset(DEFAULT, "Periode tidak dikenal, jadi yang tampil 30 hari.");
}

/** The address of what is shown, with some of it changed; the usual part and period stay out of it. */
export function shownQuery(shown: Pick<Shown, "section" | "period" | "fromDay" | "toDay" | "back">, over: { section?: Section; period?: Preset } = {}, extra: Record<string, string | undefined> = {}): string {
  const section = over.section ?? shown.section;
  const period = over.period ?? shown.period;
  const query = new URLSearchParams();
  if (section !== "ringkasan") query.set("bagian", section);
  if (period === "custom") {
    query.set("from", shown.fromDay);
    query.set("to", shown.toDay);
    if (shown.back) query.set("dari", shown.back.value);
  } else if (period !== DEFAULT) query.set("period", period);
  for (const [k, v] of Object.entries(extra)) if (v) query.set(k, v);
  return query.size ? `?${query}` : "";
}

/** The equally long time just before, as the services compare it. */
export const before = ({ from, to }: { from: Date; to: Date }) => ({ from: new Date(2 * from.getTime() - to.getTime()), to: from });
/** Only today: it is still running, so held against a whole day it would always look like a loss. */
export const running = (shown: Shown) => shown.fromDay === shown.today;

/** What the page compares with and how far today has come: "Dibanding 1 Nov – 30 Nov", "Sampai pukul 14.20 WIB". The running day is only compared in the trend, up to the same hour. */
export function basis(shown: Pick<Shown, "section" | "fromDay" | "toDay" | "today" | "range">, now: Date): string[] {
  const days = Math.round((shown.range.to.getTime() - shown.range.from.getTime()) / DAY_MS);
  const past = daysText(addDays(shown.fromDay, -days), addDays(shown.fromDay, -1), shown.today);
  const alone = shown.fromDay === shown.today;
  const minute = String(now.getUTCMinutes()).padStart(2, "0");
  return [
    ...(alone ? (shown.section === "ringkasan" ? [`Dibanding ${past} sampai jam yang sama`] : []) : [`Dibanding ${past}`]),
    ...(shown.toDay === shown.today ? [`Sampai pukul ${jakarta(now).hour}.${minute} WIB`] : []),
  ];
}
/** The order list behind a figure of the period: the same days, without test orders and, unless the figure counts them, without cancelled ones. */
export function ordersHref(shown: Pick<Shown, "fromDay" | "toDay">, filter: Record<string, string> = {}): string {
  return `/seller/orders?${new URLSearchParams({ ...filter, period: `${shown.fromDay}..${shown.toDay}`, ...(filter.status === "cancelled" || filter.tab ? { real: "1" } : { counted: "1" }) })}`;
}
