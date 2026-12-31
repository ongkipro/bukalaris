import { angka } from "@/lib/format";
import type { SellerScope } from "@bukalaris/db";
import { changePercent } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Shown } from "./range.mts";

/** What every part of the page gets; each loads only its own figures. */
export type PartProps = { scope: SellerScope; shown: Shown; now: Date };

/** On phones a table row has two lines: name and amount, then its counts in words. */
export const PHONE_ROW = "max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:py-3 max-md:*:px-3 max-md:*:py-0";
export const PhoneLine = ({ parts }: { /** A count of nothing is left out. */ parts: readonly (readonly [n: number | null, what: string] | string | false)[] }) => (
  <span className="block text-xs text-muted-foreground tabular-nums md:hidden">{parts.flatMap((p) => (typeof p === "string" ? [p] : p && p[0] ? [`${angka(p[0])} ${p[1]}`] : [])).map((text) => text.replaceAll(" ", "\u00a0")).join(" · ")}</span>
);

/** A figure that opens its rows; without rows, or without a list that holds exactly them, it is plain text. */
export const Opens = ({ href, children }: { href?: string | false | undefined; children: ReactNode }) => (href ? <Link href={href} className="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline max-sm:min-h-11">{children}</Link> : children);

/** The bar of the figure the table is sorted by: it compares the rows. Phones have no room for it. */
export const Bar = ({ value, max }: { value: number; max: number }) => (
  <svg aria-hidden className="mt-1.5 block h-1.5 w-full max-md:hidden">
    <rect width="100%" height="100%" rx="3" className="fill-muted" />
    {value > 0 && <rect width={`${Math.max(0.8, (value / max) * 100)}%`} height="100%" rx="3" className="fill-primary" />}
  </svg>
);
/** A table row that opens nothing does not light up. */
export const STILL = "hover:bg-transparent";

/** Against the equally long time before; nothing when there is nothing to compare with. `down`: less is better. */
export function Delta({ now, before, down = false }: { now: number | null; before: number | null; down?: boolean }): ReactNode {
  const by = changePercent(now, before);
  if (by === null) return null;
  if (by === 0) return <span className="text-xs text-muted-foreground">tetap</span>;
  return (
    <span className={cn("text-xs whitespace-nowrap tabular-nums", by > 0 !== down ? "text-success" : "text-destructive")}>
      <span aria-hidden>{by > 0 ? "▲" : "▼"} </span>
      <span className="sr-only">{by > 0 ? "naik " : "turun "}</span>
      {angka(Math.abs(by))}%
    </span>
  );
}

/** From basis points; an unknown rate is a dash. */
export const persen = (bps: number | null) => (bps === null ? "—" : `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`);
