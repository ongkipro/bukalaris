import { commissionStatusLabel } from "@/lib/affiliate";
import { angka, rupiah, tanggal } from "@/lib/format";
import { cn } from "cn";
import Link from "next/link";

type Bucket = { count: number; idr: number };
type Part = "pending" | "payable" | "paid" | "confirmed" | "disputed";
type Summary = Record<Part, Bucket> & {
  netOwedIdr: number;
  openCorrectionsIdr: number;
  oldestPayableAt: Date | null;
  oldestPayableAgeDays: number | null;
  arrearsDays: number;
};

/**
 * What one store owes one affiliate and the path of its commissions, drawn the same for the seller and for the affiliate because both read one shared
 * statement. `href` makes every part a link to its rows and `current` marks the one that is open; `labels` are the reader's own words.
 */
export function CommissionSummary({ s, href, current, labels = commissionStatusLabel }: { s: Summary; href: (status: Part) => string; current?: string | undefined; labels?: Record<string, string> }) {
  const parts: Part[] = ["pending", "payable", "paid", "confirmed", ...(s.disputed.count > 0 ? ["disputed" as const] : [])];
  return (
    <div className="grid min-w-0 gap-4 text-sm">
      <dl className="grid gap-0.5">
        <dt className="text-muted-foreground">Harus dibayar</dt>
        <dd className="text-2xl font-semibold tabular-nums">{rupiah(s.netOwedIdr)}</dd>
        {(s.openCorrectionsIdr !== 0 || s.oldestPayableAt) && (
          <dd className="text-xs text-muted-foreground tabular-nums">
            {[
              s.openCorrectionsIdr !== 0 && `Termasuk koreksi terbuka ${rupiah(s.openCorrectionsIdr)}`,
              s.oldestPayableAt && `Tertua sejak ${tanggal(s.oldestPayableAt)} (${s.oldestPayableAgeDays} hari, batas ${s.arrearsDays} hari)`,
            ].filter(Boolean).join(" · ")}
          </dd>
        )}
      </dl>
      <ol aria-label="Perjalanan komisi" className="-mx-2 grid grid-cols-2 gap-1 md:auto-cols-fr md:grid-flow-col md:grid-cols-none">
        {parts.map((k) => (
          <li key={k} className="min-w-0">
            <Link
              href={href(k)}
              aria-current={current === k ? "true" : undefined}
              className={cn("grid h-full min-w-0 content-start gap-0.5 rounded-lg p-2 transition-colors hover:bg-canvas", current === k && "bg-accent")}
            >
              <span className={cn("text-muted-foreground", current === k && "font-medium text-foreground")}>{labels[k]}</span>
              <span className={cn("font-semibold tabular-nums", k === "disputed" && "text-destructive")}>{rupiah(s[k].idr)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{angka(s[k].count)} komisi</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
