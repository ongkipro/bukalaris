import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CUSTOM_RANGE_MAX_DAYS, PERIODS, type Period } from "@bukalaris/db";
import Link from "next/link";

export const PERIOD_LABEL: Record<Period | "custom", string> = { today: "Hari ini", "7d": "7 hari", "30d": "30 hari", custom: "Rentang tanggal" };

/**
 * URL-addressable period (`?period=` or `?from=&to=`): plain links and a GET form, so the keyboard path is Tab + Enter and
 * the choice is shareable. The custom range is validated on the server (`customRange`); the date inputs only help.
 */
export function PeriodSwitcher({ period, from, to, today }: { period: Period | "custom"; from?: string; to?: string; today: string }) {
  return (
    <div className="grid gap-3">
      <nav aria-label="Periode" className="flex flex-wrap gap-2 text-sm">
        {PERIODS.map((p) => (
          <Link key={p} href={p === "today" ? "/seller" : `/seller?period=${p}`} aria-current={p === period ? "page" : undefined} className={buttonVariants({ variant: p === period ? "default" : "outline", size: "sm" })}>
            {PERIOD_LABEL[p]}
          </Link>
        ))}
      </nav>
      <details open={period === "custom"} className="group text-sm">
        <summary className="w-fit cursor-pointer py-1 font-medium underline-offset-4 hover:underline">{PERIOD_LABEL.custom}</summary>
        <form method="get" action="/seller" className="mt-2 flex flex-wrap items-end gap-3" aria-label="Rentang tanggal">
          <div className="grid gap-1">
            <Label htmlFor="range-from">Dari</Label>
            <Input id="range-from" name="from" type="date" required max={today} defaultValue={from} className="w-40" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="range-to">Sampai</Label>
            <Input id="range-to" name="to" type="date" required max={today} defaultValue={to} className="w-40" />
          </div>
          <button type="submit" className={buttonVariants({ variant: period === "custom" ? "default" : "outline", size: "sm" })}>
            Terapkan
          </button>
          <p className="basis-full text-xs text-muted-foreground">Hari kalender WIB, termasuk kedua tanggal; paling lama {CUSTOM_RANGE_MAX_DAYS} hari dan tidak melewati hari ini.</p>
        </form>
      </details>
    </div>
  );
}
