import { angka, tanggal } from "@/lib/format";
import type { Cover, storefrontPromotions } from "@bukalaris/db";
import Link from "next/link";
import { Countdown } from "../promo/countdown";
import { SalePrice } from "./product-grid";
import { StoreImage } from "./store-image";

type Flash = NonNullable<Awaited<ReturnType<typeof storefrontPromotions>>>["flashes"][number];

/**
 * One entry per product, at its lowest running price: the strip shows products, the promo page every variant. The units are those of all its variants
 * on sale, because the card names no variant; without a cap on one of them there is no figure.
 */
export function flashProducts(flashes: readonly Flash[]): Flash[] {
  const lowest = new Map<number, Flash>();
  for (const f of flashes) {
    const seen = lowest.get(f.productId);
    if (!seen) lowest.set(f.productId, f);
    else
      lowest.set(f.productId, {
        ...(f.salePrice < seen.salePrice ? f : seen),
        stockCap: seen.stockCap === null || f.stockCap === null ? null : seen.stockCap + f.stockCap,
        soldCount: seen.soldCount + f.soldCount,
      });
  }
  return [...lowest.values()];
}

/** Cards in a full row of the wide product grid, and two full rows on a phone. */
export const ROW = 4;

/**
 * A product list under the flash sale: what the sale shows right above comes after all others, and only as many of it as fill the last row, so nothing
 * is missing from the page. `whole`: keep every card (a list with more pages, or one the buyer asked for in full).
 */
export function afterFlash<P extends { id: number }>(products: P[], flashes: readonly Flash[], whole = false): P[] {
  const onSale = new Set(flashes.map((f) => f.productId));
  const others = products.filter((p) => !onSale.has(p.id));
  const ordered = [...others, ...products.filter((p) => onSale.has(p.id))];
  return whole || others.length < ROW ? ordered : ordered.slice(0, Math.ceil(others.length / ROW) * ROW);
}

const LIST = {
  /** Photo and words side by side, one product under the other. */
  rows: "grid-cols-[minmax(0,1fr)]",
  /** Swiped sideways until six fit in a row. */
  strip: "-mx-4 snap-x scroll-px-4 auto-cols-[9rem] grid-flow-col overflow-x-auto px-4 [scrollbar-width:none] @3xl:-mx-6 @3xl:scroll-px-6 @3xl:px-6 @4xl:mx-0 @4xl:overflow-visible @4xl:px-0",
  /** The promo page: every item, each with its variant. */
  all: "grid-cols-2 @2xl:grid-cols-3",
} as const;

/** Etalase: the running flash sale on a soft ground. On the home page `items` come from {@link flashProducts}; `all` is the promo page's full list. */
export function FlashStrip({ base, items, covers, all = false, imageBase }: {
  base: string;
  items: readonly Flash[];
  covers: Map<number, Cover>;
  all?: boolean;
  imageBase?: (productId: number) => string;
}) {
  const ends = items.map((f) => f.endsAt.getTime());
  const firstEnd = new Date(Math.min(...ends));
  // Up to four products share the wide row as a photo with its words beside it, so the band has no empty half.
  const few = items.length <= 4;
  // Too few for a phone's columns: the same photo with its words beside it, one under the other, instead of a lone card.
  const rows = items.length === 1 || (all && few);
  const row = rows ? "flex items-center gap-4" : few ? "@4xl:flex @4xl:items-center @4xl:gap-4" : "";
  const media = rows ? "w-32 shrink-0" : few ? "@4xl:w-32 @4xl:shrink-0" : "";
  const oneEnd = ends.every((e) => e === firstEnd.getTime());
  return (
    <section aria-labelledby="flash" data-testid="flash-strip" className="sf-band grid grid-cols-[minmax(0,1fr)] gap-4 py-6 @3xl:py-8">
      <div className="flex items-start justify-between gap-4 @2xl:items-baseline">
        <div className="@2xl:flex @2xl:items-baseline @2xl:gap-4">
          <h2 id="flash" className="text-xl font-semibold tracking-tight">Flash sale</h2>
          {/* One countdown stands for all only when all end together; otherwise the first end is named. The date gives way to it once it runs. */}
          <p className="group text-sm tabular-nums text-muted-foreground">
            {oneEnd ? "Berakhir " : "Mulai berakhir "}
            <span className="group-has-[[role=timer]]:hidden">{tanggal(firstEnd)}</span>
            {(oneEnd || all) && <> <Countdown endsAtIso={firstEnd.toISOString()} /></>}
          </p>
        </div>
        {!all && <Link href={`${base}/promo`} className="inline-flex min-h-7 shrink-0 items-center text-sm font-medium underline-offset-4 hover:underline">Lihat semua<span className="sr-only"> flash sale</span></Link>}
      </div>
      {/* `relative`: hidden text for readers inside a scroller stays inside it, instead of widening the page. */}
      <ul className={`relative grid gap-x-4 gap-y-6 ${LIST[rows ? "rows" : all ? "all" : "strip"]} ${few ? "@4xl:auto-cols-fr @4xl:grid-flow-col @4xl:grid-cols-none" : "@4xl:auto-cols-auto @4xl:grid-flow-row @4xl:grid-cols-6"}`}>
        {(all ? items : items.slice(0, 12)).map((f, i) => (
          <li key={f.id} data-testid={all ? "flash-item" : undefined} className={`snap-start ${!all && i > 5 ? "@4xl:hidden" : ""}`}>
            <Link href={`${base}/products/${f.productSlug ?? f.productCatalogId}`} className={`group block rounded-lg -outline-offset-2! ${row}`}>
              <div className={`overflow-hidden rounded-lg bg-muted ${media}`}>
                <StoreImage
                  base={imageBase?.(f.productId) ?? base}
                  image={covers.get(f.productId)}
                  sizes={all ? "(min-width: 1152px) 171px, (min-width: 944px) 16vw, (min-width: 704px) 33vw, 50vw" : "(min-width: 1152px) 171px, (min-width: 944px) 16vw, 144px"}
                  className="aspect-square w-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
                />
              </div>
              <div className="min-w-0">
                <p className="mt-2 truncate text-sm decoration-primary group-hover:underline">{f.productTitle}</p>
                {all && <p className="truncate text-sm text-muted-foreground">{f.variantTitle}</p>}
                <SalePrice {...f} />
                {/* The units say something only when some are sold or few are left. */}
                {f.stockCap !== null && (f.soldCount > 0 || f.stockCap <= 5) && (
                  <p className="text-sm tabular-nums text-muted-foreground">{f.soldCount > 0 ? `Terjual ${angka(f.soldCount)} dari ${angka(f.stockCap)}` : `Stok promo ${angka(f.stockCap)}`}</p>
                )}
                {all && !oneEnd && <p className="text-sm tabular-nums text-muted-foreground">Sampai {tanggal(f.endsAt)}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
