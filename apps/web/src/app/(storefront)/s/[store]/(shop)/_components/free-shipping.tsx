import { rupiah } from "@/lib/format";

/** Checkout grants it on the goods after discounts, and only when they cover the courier's cost (`checkoutPromotions`): the words say no more than that. */
const LIMIT = "selama ongkirnya tidak melebihi nilai barang";

/** C10: the store's automatic free shipping in one line. `left`: what this cart still misses; without it the rule itself. */
export function FreeShipping({ from, left, className = "" }: { from: number; left?: number; className?: string }) {
  return (
    <p className={`text-sm tabular-nums ${className}`} data-testid="free-shipping">
      {left
        ? `Kurang ${rupiah(left)} lagi untuk gratis ongkir.`
        : left === 0
          ? `Belanja ini gratis ongkir, ${LIMIT}.`
          : `Gratis ongkir ${from > 0 ? `mulai belanja ${rupiah(from)} setelah diskon` : "tanpa minimum belanja"}, ${LIMIT}.`}
    </p>
  );
}
