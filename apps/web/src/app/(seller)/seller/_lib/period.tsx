import { DateRange } from "@/components/date-range";
import { daysText } from "@/components/charts/geometry.mts";
import {
  CUSTOM_RANGE_MAX_DAYS,
  customRange,
  DAY_MS,
  DomainError,
  jakartaDate,
  periodRange,
  startOfJakartaDay,
} from "@bukalaris/db";

export const REPORT_PRESETS = ["7d", "30d", "90d"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];
export type ReportPeriod = ReportPreset | "custom";

export const REPORT_PERIOD_LABEL: Record<ReportPeriod, string> = {
  "7d": "7 hari",
  "30d": "30 hari",
  "90d": "90 hari",
  custom: "Rentang tanggal",
};

const isPreset = (v: unknown): v is ReportPreset =>
  typeof v === "string" && (REPORT_PRESETS as readonly string[]).includes(v);

/** Exact `[from, to)` WIB calendar window for 7, 30, or 90 inclusive days ending today. */
export function reportPresetRange(preset: ReportPreset, now: Date): { from: Date; to: Date } {
  if (preset === "7d" || preset === "30d") return periodRange(preset, now);
  const today = startOfJakartaDay(now);
  return { from: new Date(today.getTime() - 89 * DAY_MS), to: new Date(today.getTime() + DAY_MS) };
}

export type ResolvedReportRange = {
  period: ReportPeriod;
  /** Passed to `sellerAnalytics` or `sellerIncome` (preset string when supported by `Period`, else exact `[from, to)`). */
  input: "7d" | "30d" | { from: Date; to: Date };
  range: { from: Date; to: Date };
  fromDay: string;
  toDay: string;
  customFrom?: string;
  customTo?: string;
  todayWib: string;
  rangeError?: string;
};

/**
 * Resolve `?period=7d|30d|90d` or `?from=YYYY-MM-DD&to=YYYY-MM-DD` for seller reports.
 * An invalid custom range falls back to 30 days with an inline explanation, matching `/seller`.
 */
export function resolveReportRange(
  sp: Record<string, string | string[] | undefined>,
  now: Date = new Date(),
  fallback: ReportPreset = "30d",
): ResolvedReportRange {
  const todayStart = startOfJakartaDay(now);
  const todayWib = jakartaDate(todayStart);
  const asked = sp.from !== undefined || sp.to !== undefined;
  const custom = asked ? customRange(sp.from, sp.to, now) : null;
  if (custom) {
    const fromDay = String(sp.from);
    const toDay = String(sp.to);
    return { period: "custom", input: custom, range: custom, fromDay, toDay, customFrom: fromDay, customTo: toDay, todayWib };
  }
  const rangeError = asked
    ? `Rentang tanggal tidak valid. Cek lagi tanggalnya: paling lama ${CUSTOM_RANGE_MAX_DAYS} hari dan tidak lewat hari ini.`
    : undefined;
  const period: ReportPreset = !asked && isPreset(sp.period) ? sp.period : fallback;
  const range = reportPresetRange(period, now);
  const lastDay = new Date(range.to.getTime() - 1);
  return {
    period,
    input: period === "90d" ? range : period,
    range,
    fromDay: jakartaDate(range.from),
    toDay: jakartaDate(lastDay),
    todayWib,
    rangeError,
  };
}

/** The period inside a sentence: "dibayar 30 hari terakhir", "dari pesanan 1 Des – 7 Des". */
export const periodWords = (r: ResolvedReportRange) => (r.period === "custom" ? daysText(r.fromDay, r.toDay, r.todayWib) : `${REPORT_PERIOD_LABEL[r.period]} terakhir`);

/** Strict parser for download routes: refuses invalid custom dates or unknown periods instead of silently falling back. */
export function resolveExportRange(
  params: URLSearchParams,
  now: Date = new Date(),
  fallback: ReportPreset = "30d",
): { input: "7d" | "30d" | { from: Date; to: Date }; fromDay: string; toDay: string } {
  const rawFrom = params.get("from");
  const rawTo = params.get("to");
  if (rawFrom !== null || rawTo !== null) {
    const custom = customRange(rawFrom, rawTo, now);
    if (!custom) {
      throw new DomainError(
        "range_invalid",
        `Rentang tanggal tidak valid. Cek lagi tanggalnya: paling lama ${CUSTOM_RANGE_MAX_DAYS} hari dan tidak lewat hari ini.`,
      );
    }
    return { input: custom, fromDay: rawFrom!, toDay: rawTo! };
  }
  const rawPeriod = params.get("period");
  if (rawPeriod !== null && rawPeriod !== "" && !isPreset(rawPeriod)) {
    throw new DomainError("range_invalid", "Periode tidak valid.");
  }
  const period: ReportPreset = rawPeriod && isPreset(rawPeriod) ? rawPeriod : fallback;
  const range = reportPresetRange(period, now);
  return {
    input: period === "90d" ? range : period,
    fromDay: jakartaDate(range.from),
    toDay: jakartaDate(new Date(range.to.getTime() - 1)),
  };
}

/**
 * The period of a seller report (7, 30, 90 days, or two WIB dates) as the shared `DateRange`.
 */
export function PeriodPicker({
  action,
  period,
  today,
  range,
  keep = {},
  defaultPreset = "30d",
}: {
  action: string;
  period: ReportPeriod;
  from?: string;
  to?: string;
  today: string;
  range: { from: Date; to: Date };
  keep?: Record<string, string | undefined>;
  defaultPreset?: ReportPreset;
}) {
  const kept = Object.entries(keep).filter((e): e is [string, string] => !!e[1]);
  const presetHref = (p: ReportPreset) => {
    const q = new URLSearchParams(kept);
    if (p !== defaultPreset) q.set("period", p);
    return q.size ? `${action}?${q}` : action;
  };

  return (
    <DateRange
      action={action}
      presets={REPORT_PRESETS.map((p) => ({ value: p, label: REPORT_PERIOD_LABEL[p], href: presetHref(p) }))}
      current={period}
      from={jakartaDate(range.from)}
      to={jakartaDate(new Date(range.to.getTime() - 1))}
      today={today}
      maxDays={CUSTOM_RANGE_MAX_DAYS}
      keep={kept}
    />
  );
}
