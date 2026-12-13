import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/status";
import type { ComponentProps } from "react";

/** One badge for every enum: `label` and `tone` come from `@/lib/status`, never from a raw value. */
// A long label may wrap inside a narrow table cell (320 px) instead of widening the table past the screen; in flex rows `shrink-0` keeps it on one line.
export function StatusBadge({ label, tone, className, ...props }: { label: string; tone: Tone } & Omit<ComponentProps<typeof Badge>, "variant" | "children">) {
  return (
    <Badge variant={tone} className={`h-auto min-h-5 whitespace-normal ${className ?? ""}`} {...props}>
      {label}
    </Badge>
  );
}
