import type { ListFilter } from "@/components/list-toolbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tanggalIso } from "@/lib/format";
import { wibToday, type Period } from "@bukalaris/db";
import { CalendarIcon, TruckIcon } from "lucide-react";
import { PICK_DAYS, queryOf } from "./narrowing";

const WHEN = [{ value: "today", label: "Hari ini" }, { value: "7d", label: "7 hari terakhir" }, { value: "30d", label: "30 hari terakhir" }] as const satisfies readonly { value: Period; label: string }[];
/** "7 hari terakhir", or "1 Des 2026 sampai 7 Des 2026" for days of one's own. */
export const periodLabel = (period: string) => WHEN.find((w) => w.value === period)?.label ?? [...new Set(period.split(".."))].map(tanggalIso).join(" sampai ");

export const courierFilter = (value: string, couriers: readonly { code: string; label: string; count?: number }[]): ListFilter[] =>
  couriers.length || value ? [{ name: "courier", label: "Kurir", icon: <TruckIcon />, value, options: couriers.map((c) => ({ value: c.code, label: c.label, ...(c.count !== undefined && { count: c.count }) })) }] : [];

export const periodFilter = (period: string, pickDays: boolean): ListFilter => ({
  name: "period",
  label: "Tanggal",
  icon: <CalendarIcon />,
  value: pickDays ? PICK_DAYS : period,
  options: [...WHEN, ...(period.includes("..") ? [{ value: period, label: periodLabel(period) }] : []), { value: PICK_DAYS, label: "Pilih tanggal" }],
});

/** The two days of "Pilih tanggal": a GET form in the toolbar (in its sheet on phones), there while days of one's own are asked for or in force. */
export function OwnDays({ action, period, pickDays, bad, keep }: { action: string; period: string; pickDays: boolean; bad: boolean; /** The rest of the list's address. */ keep: Record<string, string | number | boolean | undefined> }) {
  const [from, to] = period.includes("..") ? period.split("..") : [];
  if (!pickDays && !from) return null;
  const today = wibToday();
  return (
    <form method="get" action={action} aria-label="Pilih tanggal" className="flex flex-wrap items-center gap-2 text-sm max-sm:grid max-sm:w-full max-sm:grid-cols-2">
      {[...queryOf(keep)].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Input key={`from${from}`} name="from" type="date" aria-label="Dari tanggal" required max={today} defaultValue={from} className="w-full min-w-0 sm:w-38" />
      <span aria-hidden className="max-sm:hidden">–</span>
      <Input key={`to${to}`} name="to" type="date" aria-label="Sampai tanggal" required max={today} defaultValue={to} className="w-full min-w-0 sm:w-38" />
      <Button type="submit" variant="outline" className="max-sm:col-span-2 max-sm:h-11">Pakai</Button>
      {bad && <p role="alert" className="w-full text-destructive max-sm:col-span-2">Tanggal awal harus sebelum tanggal akhir, paling lama 366 hari.</p>}
    </form>
  );
}
