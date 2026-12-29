import { angka, tanggal } from "@/lib/format";
import type { Cover, Look, storefrontPromotions } from "@bukalaris/db";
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

/** Cards that fill whole rows on a wide page and on a phone. */
export const fullRow = ({ wide, phone }: Look) => (Number(wide) % Number(phone) === 0 ? Number(wide) : Number(wide) * Number(phone));

/**
 * A product list under the flash sale: what the sale shows right above comes after all others, and only as many of it as fill the last `row`, so nothing
 * is missing from the page. `whole`: keep every card (a list with more pages, one the buyer asked for in full, or a wall of photos, which has no rows).
 */
export function afterFlash<P extends { id: number }>(products: P[], flashes: readonly Flash[], row: number, whole = false): P[] {
  const onSale = new Set(flashes.map((f) => f.productId));
  const others = products.filter((p) => !onSale.has(p.id));
  const ordered = [...others, ...products.filter((p) => onSale.has(p.id))];
  return whole || others.length < row ? ordered : ordered.slice(0, Math.ceil(others.length / row) * row);
}

/** One swiped row. A part of the next card always shows, so it is seen to go on. */
const RAIL =
  "-mx-(--sf-gutter) snap-x scroll-px-(--sf-gutter) auto-cols-[calc((100cqi_-_var(--rail)*var(--sf-gap-x))/(var(--rail)_+_0.3))] grid-flow-col overflow-x-auto px-(--sf-gutter) [--rail:2] [scrollbar-width:none] @2xl:[--rail:4]";

/** The strip by its number of products: up to four stand in one whole row on a wide page, more are swiped until six fit. */
const strip = (n: number) =>
  n === 2 ? "grid-cols-2" : n <= 4 ? `${RAIL} @2xl:mx-0 @2xl:auto-cols-fr @2xl:overflow-visible @2xl:px-0` : `${RAIL} @5xl:mx-0 @5xl:auto-cols-auto @5xl:grid-flow-row @5xl:overflow-visible @5xl:px-0 ${n === 5 ? "@5xl:grid-cols-5" : "@5xl:grid-cols-6"}`;

/** The running flash sale on a soft ground. On the home page `items` come from {@link flashProducts}; `all` is the promo page's full list. */
export function FlashStrip({ base, items, covers, all = false, imageBase }: {
  base: string;
  items: readonly Flash[];
  covers: Map<number, Cover>;
  all?: boolean;
  imageBase?: (productId: number) => string;
}) {
  const ends = items.map((f) => f.endsAt.getTime());
  const firstEnd = new Date(Math.min(...ends));
  const n = items.length;
  // Too few for a phone's columns: a photo with its words beside it, one under the other, instead of a lone card.
  const rows = n === 1 || (all && n <= 4);
  // Up to four products share a wide row the same way, so the band has no empty half.
  const row = rows ? "flex items-center gap-4" : n <= 3 ? "@2xl:flex @2xl:items-center @2xl:gap-3 @4xl:gap-4" : n === 4 ? "@5xl:flex @5xl:items-center @5xl:gap-4" : "";
  const media = rows ? (all && n === 3 ? "w-28 shrink-0 @2xl:w-20 @4xl:w-28" : "w-28 shrink-0 @2xl:w-32") : n <= 3 ? "@2xl:w-24 @2xl:shrink-0 @4xl:w-32" : n === 4 ? "@5xl:w-32 @5xl:shrink-0" : "";
  const list = rows ? `grid-cols-[minmax(0,1fr)] ${all ? (n === 3 ? "@2xl:grid-cols-3" : "@2xl:grid-cols-2") : ""}` : all ? `grid-cols-2 @2xl:grid-cols-3 ${n > 6 ? "@5xl:grid-cols-4" : ""}` : strip(n);
  const oneEnd = ends.every((e) => e === firstEnd.getTime());
  return (
    <section aria-labelledby="flash" data-testid="flash-strip" className="sf-band grid grid-cols-[minmax(0,1fr)] gap-5 py-6 @3xl:py-8">
      <div className="flex items-start justify-between gap-4 @2xl:items-baseline">
        <div className="grid gap-0.5 @2xl:flex @2xl:items-baseline @2xl:gap-4">
          <h2 id="flash" className="sf-part-title text-lg font-semibold tracking-tight @3xl:text-xl">Flash sale</h2>
          {/* One countdown stands for all only when all end together; otherwise the first end is named. The date gives way to it once it runs. */}
          <p className="group text-sm tabular-nums text-muted-foreground">
            {oneEnd ? "Berakhir " : "Mulai berakhir "}
            <span className="group-has-[[role=timer]]:hidden">{tanggal(firstEnd)}</span>
            {(oneEnd || all) && <> <Countdown endsAtIso={firstEnd.toISOString()} /></>}
          </p>
        </div>
        {!all && <Link href={`${base}/promo`} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-sm font-medium underline-offset-4 hover:underline @3xl:my-0 @3xl:min-h-7">Lihat semua<span className="sr-only"> flash sale</span></Link>}
      </div>
      {/* `relative`: hidden text for readers inside a scroller stays inside it, instead of widening the page. */}
      <ul className={`relative grid gap-x-(--sf-gap-x) gap-y-(--sf-gap-y) ${list}`}>
        {(all ? items : items.slice(0, 12)).map((f, i) => (
          <li key={f.id} data-testid={all ? "flash-item" : undefined} className={`snap-start ${!all && i > 5 ? "@5xl:hidden" : ""}`}>
            <Link href={`${base}/products/${f.productSlug ?? f.productCatalogId}`} className={`group block rounded-lg -outline-offset-2! ${row}`}>
              <div className={`overflow-hidden rounded-lg bg-muted ${media}`}>
                <StoreImage
                  base={imageBase?.(f.productId) ?? base}
                  image={covers.get(f.productId)}
                  sizes={rows ? "128px" : all ? "(min-width: 1152px) 258px, (min-width: 704px) 33vw, 50vw" : "(min-width: 1152px) 171px, (min-width: 704px) 24vw, 40vw"}
                  className="aspect-square w-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
                />
              </div>
              <div className="min-w-0">
                <p className={`${rows ? "" : "mt-(--sf-card-gap)"} ${rows ? "line-clamp-2" : "truncate @3xl:line-clamp-2 @3xl:whitespace-normal"} text-sm font-medium leading-snug decoration-primary group-hover:underline`}>{f.productTitle}</p>
                {all && <p className="mt-0.5 truncate text-xs text-muted-foreground">{f.variantTitle}</p>}
                <SalePrice {...f} />
                {/* The units say something only when some are sold or few are left. */}
                {f.stockCap !== null && (f.soldCount > 0 || f.stockCap <= 5) && (
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{f.soldCount > 0 ? `Terjual ${angka(f.soldCount)} dari ${angka(f.stockCap)}` : `Stok promo ${angka(f.stockCap)}`}</p>
                )}
                {all && !oneEnd && <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">Sampai {tanggal(f.endsAt)}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
