import { cn } from "cn";
import { bandCenter, linePath } from "./geometry.mts";

/** A tiny line for a table row; the figure beside it carries the value, so it is silent unless it gets a `label`. Null = unknown, a gap. */
export function Spark({ values, label, className }: { values: readonly (number | null)[]; label?: string | undefined; className?: string }) {
  const known = values.filter((v) => v !== null);
  if (known.length < 2) return null;
  const top = Math.max(...known, 1);
  const end = values.findLastIndex((v) => v !== null);
  return (
    <svg {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} className={cn("h-6 w-20 p-1", className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" className="overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={linePath(values, top)} vectorEffect="non-scaling-stroke" strokeWidth="1.5" className="stroke-input" />
        <path d={`M${bandCenter(end, values.length)} ${100 - (values[end]! / top) * 100}h0`} vectorEffect="non-scaling-stroke" strokeWidth="5" className="stroke-primary" />
      </svg>
    </svg>
  );
}
