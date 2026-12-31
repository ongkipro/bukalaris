import { rupiah } from "@/lib/format";
import { CheckCircle2Icon, TruckIcon } from "lucide-react";

/** Checkout grants it on the goods after discounts, and only when they cover the courier's cost (`checkoutPromotions`): the words say no more than that. */
const LIMIT = "selama ongkirnya tidak melebihi nilai barang";

/** C10: the store's automatic free shipping in one line. `left`: what this cart still misses; without it the rule itself. */
export function FreeShipping({ from, left, className = "" }: { from: number; left?: number; className?: string }) {
  const text = left
    ? `Kurang ${rupiah(left)} lagi untuk gratis ongkir.`
    : left === 0
      ? `Belanja ini gratis ongkir, ${LIMIT}.`
      : `Gratis ongkir ${from > 0 ? `mulai belanja ${rupiah(from)} setelah diskon` : "tanpa minimum belanja"}, ${LIMIT}.`;
  if (left !== undefined && from > 0) {
    const pct = left === 0 ? 100 : Math.min(99, Math.max(4, Math.round(((from - left) / from) * 100)));
    return (
      <div className={`grid gap-2 rounded-lg bg-muted/60 px-3.5 py-3 ${className}`}>
        <div className="flex items-start gap-2.5">
          {left === 0 ? (
            <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-(--success)" aria-hidden />
          ) : (
            <TruckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <p className="min-w-0 text-sm tabular-nums" data-testid="free-shipping">{text}</p>
        </div>
        <svg aria-hidden viewBox="0 0 100 4" preserveAspectRatio="none" className="h-1.5 w-full overflow-hidden rounded-full bg-border">
          <rect width={pct} height="4" className={left === 0 ? "fill-(--success)" : "fill-primary"} />
        </svg>
      </div>
    );
  }
  return (
    <p className={`text-sm tabular-nums ${className}`} data-testid="free-shipping">{text}</p>
  );
}
