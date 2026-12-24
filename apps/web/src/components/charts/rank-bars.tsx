import { cn } from "cn";
import Link from "next/link";
import { full, rankWidth, share, type Unit } from "./geometry.mts";

export type RankRow = { key: string | number; label: string; value: number; href?: string | undefined; /** A second fact, small and grey: "12 pesanan". */ note?: string | undefined };

/**
 * Rows of one measure, longest bar first in the caller's order (D-96): label, value and, with `total`, the share of it. The bar compares, so a single row
 * has none; with `total` it is drawn against that whole, like the percentage beside it. A rate (`persen`: returns, losses) has no bar, a long one would
 * read as an achievement; `bar={false}` for a loss in another unit. A row with `href` is one link.
 */
export function RankBars({ rows, unit, total, label, bar = unit !== "persen", ...props }: { rows: readonly RankRow[]; unit: Unit; /** What the shares are of. */ total?: number | undefined; /** Names the list for a screen reader. */ label: string; bar?: boolean; "data-testid"?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <ol aria-label={label} className="@container grid min-w-0 gap-1 text-sm" {...props}>
      {rows.map((r) => (
        <li key={r.key} className={cn("group/rank relative -mx-2 grid min-h-11 content-center gap-1.5 rounded-md px-2 py-1.5 transition-colors", r.href && "outline-ring hover:bg-muted has-focus-visible:bg-muted has-focus-visible:outline-2")}>
          <span className="flex min-w-0 items-baseline gap-3">
            <span className="min-w-0 flex-1 @md:flex @md:items-baseline @md:gap-2">
              <span className="block truncate">{r.href ? <Link href={r.href} className="outline-none! underline-offset-4 group-hover/rank:underline after:absolute after:inset-0 after:rounded-md">{r.label}</Link> : r.label}</span>
              {r.note && <span className="block shrink-0 text-xs text-muted-foreground tabular-nums">{r.note}</span>}
            </span>
            <span className="shrink-0 font-medium tabular-nums">{full(r.value, unit)}</span>
            {total !== undefined && <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{share(r.value, total) ?? "—"}</span>}
          </span>
          {bar && rows.length > 1 && max > 0 && (
            <svg aria-hidden className="h-1.5 w-full">
              <rect width="100%" height="100%" rx="3" className="fill-muted transition-colors group-hover/rank:fill-border" />
              {r.value > 0 && <rect width={`${rankWidth(r.value, max, total)}%`} height="100%" rx="3" className="fill-primary" />}
            </svg>
          )}
        </li>
      ))}
    </ol>
  );
}
