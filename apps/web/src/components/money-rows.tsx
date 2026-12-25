import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";

/** A total with its label above it, and what it is made of under it: label left, value right. */
export const Total = ({ label, value, href, ...props }: { label: ReactNode; value: ReactNode; /** The rows behind it; the whole cell opens them. */ href?: string | undefined; "data-testid"?: string }) => (
  <div className="group/total relative grid gap-1" {...props}>
    <p className="text-sm text-muted-foreground">{href ? <Link href={href} className="underline-offset-4 group-hover/total:underline after:absolute after:inset-0 after:rounded-md">{label}</Link> : label}</p>
    <p className="text-2xl font-semibold tabular-nums">{value}</p>
  </div>
);

export type MoneyRow = { key: string; label: ReactNode; /** How many orders or bills stand behind the value. */ count?: string | undefined; value: ReactNode; href?: string | undefined; testId?: string | undefined; /** Part of the row above it. */ part?: boolean };
/** `fill`: the rows, with hairlines between them, share the height of their panel, unless some are parts of another. */
export const MoneyRows = ({ rows, fill = false, ...props }: { rows: readonly MoneyRow[]; fill?: boolean; "data-testid"?: string }) => (
  <dl className={cn("grid text-sm", fill && !rows.some((r) => r.part) && "auto-rows-fr")} {...props}>
    {rows.map((r) => (
      <div key={r.key} data-testid={r.testId} className={cn("group/row relative flex min-h-9 items-center justify-between gap-2", fill && !r.part && "min-h-12 not-first:border-t", r.part && "min-h-8 pl-4 text-muted-foreground")}>
        <dt className="min-w-0 wrap-anywhere">
          {r.href ? <Link href={r.href} className="underline-offset-4 group-hover/row:underline after:absolute after:inset-0 after:rounded-md">{r.label}</Link> : r.label}
          {r.count && <span className="text-muted-foreground"> · {r.count}</span>}
        </dt>
        <dd className={cn("shrink-0 tabular-nums", fill && !r.part && "font-semibold")}>{r.value}</dd>
      </div>
    ))}
  </dl>
);
