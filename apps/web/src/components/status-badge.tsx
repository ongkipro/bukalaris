import { Badge } from "@/components/ui/badge";
import { orderStatusHue, orderStatusLabel, orderStatusTone, type Hue, type Tone } from "@/lib/status";
import type { OrderStatus } from "@bukalaris/db";
import type { ComponentProps } from "react";

/** One badge for every enum: `label` and `tone` come from `@/lib/status`, never from a raw value. A small dot in the tone's own colour (globals.css) helps the eye; the word says it. */
// A long label may wrap inside a narrow table cell (320 px) instead of widening the table past the screen; in flex rows `shrink-0` keeps it on one line.
export function StatusBadge({ label, tone, hue, className, ...props }: { label: string; tone: Tone; /** An order status has its own colour. */ hue?: Hue | undefined } & Omit<ComponentProps<typeof Badge>, "variant" | "children">) {
  return (
    <Badge variant={tone} data-hue={hue} className={`h-auto min-h-6 gap-1.5 whitespace-normal md:whitespace-nowrap ${className ?? ""}`} {...props}>
      <span aria-hidden data-dot className="size-1.5 shrink-0 rounded-full" />
      {label}
    </Badge>
  );
}

/** An order's status, the same everywhere. */
export const OrderStatusBadge = ({ status, ...props }: { status: OrderStatus } & Omit<ComponentProps<typeof StatusBadge>, "label" | "tone" | "hue">) => (
  <StatusBadge label={orderStatusLabel[status]} tone={orderStatusTone[status]} hue={orderStatusHue[status]} {...props} />
);
