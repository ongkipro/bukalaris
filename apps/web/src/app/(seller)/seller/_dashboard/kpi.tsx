import { changePercent } from "@bukalaris/db";
import { angka } from "@/lib/format";
import { cn } from "cn";

export { angka };

/** Percent against the period before; nothing when there is nothing to compare with. */
export function Change({ now, before }: { now: number; before: number }) {
  const by = changePercent(now, before);
  if (by === null) return null;
  if (by === 0) return <span className="text-muted-foreground">tetap</span>;
  return (
    <span className={cn("whitespace-nowrap tabular-nums", by > 0 ? "text-success" : "text-destructive")}>
      <span aria-hidden>{by > 0 ? "▲" : "▼"} </span><span className="sr-only">{by > 0 ? "naik " : "turun "}</span>{angka(Math.abs(by))}%
    </span>
  );
}
