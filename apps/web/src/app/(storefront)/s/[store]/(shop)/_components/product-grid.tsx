import { STAR } from "@/components/review";
import { buttonVariants } from "@/components/ui/button";
import { angka, nilai, rupiah } from "@/lib/format";
import { canonicalSlug, type Cover, type FlashPrice, type Template } from "@bukalaris/db";
import { InfoIcon, StarIcon } from "lucide-react";
import Link from "next/link";
import { StoreImage } from "./store-image";
import { LoadMore } from "./load-more";

export type CardProduct = { id: number; catalogId: string; title: string; slug: string | null; minPrice: number | null; soldOut?: boolean };

/** Card width in the responsive theme: 2 columns, 4 from a 672px container (704px viewport), capped by the 72rem wrap. */
const CARD_SIZES = "(min-width: 1152px) 258px, (min-width: 704px) 25vw, 50vw";
/** Butik stays at 3 columns on wide viewports (~347px inside the 72rem wrap). */
const CARD_SIZES_BUTIK = "(min-width: 1152px) 347px, (min-width: 704px) 33vw, 50vw";

/** Both themes: photos on the page itself, without a box (Butik's measures are in globals.css). */
const LOOK = {
  etalase: {
    list: "gap-x-(--sf-gap-x) gap-y-(--sf-gap-y) @2xl:grid-cols-4",
    link: "block rounded-lg",
    media: "rounded-lg",
    title: "line-clamp-2 mt-(--sf-card-gap) text-sm font-medium leading-snug",
  },
  butik: {
    list: "gap-x-3 gap-y-6 @2xl:grid-cols-3 @2xl:gap-x-5 @2xl:gap-y-8 @5xl:grid-cols-4",
    link: "block rounded-xl",
    media: "rounded-xl border border-border/60",
    title: "line-clamp-2 mt-2.5 text-sm font-medium leading-snug @2xl:text-base",
  },
} as const;

/** Container-query grid: 2 columns in the 480px mobile theme, 4 in the responsive theme (3 in Butik). */
/** `imageBase`: where a product's images are served, when not under `base` (the seller theme preview: Seller Admin's own image route, T-143). */
export function ProductGrid({ base, products, covers, flash, ratings, priorityCount = 4, template = "etalase", imageBase }: {
  base: string;
  products: CardProduct[];
  covers: Map<number, Cover>;
  /** Running flash prices by product (`cardFlashPrices`). */
  flash?: Map<number, FlashPrice>;
  /** Shown reviews by product (`productRatings`); a product without one says nothing. Butik draws none. */
  ratings?: Map<number, { average: number; count: number }>;
  priorityCount?: number;
  template?: Template;
  imageBase?: (productId: number) => string;
}) {
  const sizes = template === "butik" ? CARD_SIZES_BUTIK : CARD_SIZES;
  const look = LOOK[template];
  return (
    <ul className={`sf-grid grid grid-cols-2 ${look.list}`} data-testid="product-grid">
      {products.map((p, i) => {
        const running = p.soldOut ? undefined : flash?.get(p.id);
        // A cheaper variant without a sale keeps the card on its normal lowest price.
        const sale = running && running.salePrice <= (p.minPrice ?? Infinity) ? running : undefined;
        const rating = template === "butik" ? undefined : ratings?.get(p.id);
        return (
        <li key={p.id}>
          <Link
            href={`${base}/products/${canonicalSlug(p)}`}
            className={`group outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${look.link}`}
          >
            <div className={`sf-card-media relative overflow-hidden bg-muted ${look.media}`}>
              <StoreImage
                base={imageBase?.(p.id) ?? base}
                image={covers.get(p.id)}
                sizes={sizes}
                priority={i < priorityCount}
                className={`sf-card-img aspect-square w-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03] ${p.soldOut ? "opacity-60" : ""}`}
              />
              {/* The card still opens the product page, which says what each variant has. */}
              {p.soldOut && <span className="absolute bottom-2 left-2 rounded-full bg-foreground px-2.5 py-1 text-xs font-medium text-background">Stok habis</span>}
              {sale && template === "butik" && <SaleBadge {...sale} className="absolute top-2 left-2" />}
            </div>
            <h3 className={`sf-card-title break-words decoration-primary group-hover:underline ${look.title}`}>{p.title}</h3>
            {template === "butik" ? (
              <p className={`sf-card-price mt-1 flex flex-wrap items-baseline gap-x-2 text-base font-semibold tabular-nums @2xl:text-lg ${sale ? "text-destructive" : ""}`}>
                {rupiah(sale ? sale.salePrice : p.minPrice)}
                {sale && <s className="text-xs font-normal text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(sale.basePrice)}</s>}
              </p>
            ) : sale ? <SalePrice {...sale} /> : <p className="mt-1 text-[0.9375rem] font-semibold tabular-nums">{rupiah(p.minPrice)}</p>}
            {rating && (
              <div className="mt-1 flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                <StarIcon className={`size-3.5 ${STAR}`} aria-hidden />
                <span aria-hidden>{nilai(rating.average)} ({angka(rating.count)})</span>
                <span className="sr-only">Nilai {nilai(rating.average)} dari 5, {angka(rating.count)} ulasan</span>
              </div>
            )}
          </Link>
        </li>
        );
      })}
    </ul>
  );
}

type Sale = { basePrice: number; salePrice: number };

/** "−25%" of a running flash price; nothing below one percent. */
export function SalePercent({ basePrice, salePrice, className = "" }: Sale & { className?: string }) {
  const percent = Math.floor(((basePrice - salePrice) / basePrice) * 100);
  if (percent < 1) return null;
  return <span className={`tabular-nums ${className}`}><span className="sr-only">Diskon </span>−{percent}%</span>;
}

/** Butik draws it as a label. */
export function SaleBadge({ className = "", ...sale }: Sale & { className?: string }) {
  return <SalePercent {...sale} className={`rounded-md bg-destructive px-1.5 py-0.5 text-xs font-semibold text-white ${className}`} />;
}

/** Etalase: a card's sale price in `--sale` (globals.css) with its percent, the normal price under it. */
export function SalePrice(sale: Sale) {
  return (
    <div className="mt-1 text-xs tabular-nums">
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-(--sale)"><span className="text-[0.9375rem] font-semibold">{rupiah(sale.salePrice)}</span><SalePercent {...sale} className="font-medium" /></p>
      <s className="text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(sale.basePrice)}</s>
    </div>
  );
}

/** A collection link drawn as a pill (home and promo hub). */
export const collectionPill = "inline-flex min-h-10 items-center rounded-full border border-input bg-background px-3.5 py-1.5 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";

/** D-51: a refused or used-up cursor shows page one with this note. Information, not an error: a neutral `role="status"`. */
export function GridNotice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="status" className="sf-note flex items-start gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

/**
 * Under a grid (D-51, D-91): more products in place, and on a later page the way back to the start. `href` builds the address of this list from a
 * cursor and a length. Shown once there is more than one page.
 */
export function GridPager({ page, more, href }: { page: { products: unknown[]; cursor?: string; nextCursor: string | null; shown: number }; more?: number; href: (cursor?: string, shown?: number) => string }) {
  if (!page.cursor && !page.nextCursor && page.products.length <= 24) return null;
  return (
    <nav aria-label="Halaman produk" className="grid gap-3">
      <LoadMore next={page.nextCursor ? href(page.nextCursor) : undefined} more={page.nextCursor && more ? href(page.cursor, more) : undefined} shown={page.products.length} />
      {page.cursor && <Link href={href()} className={buttonVariants({ variant: "ghost", size: "lg", className: "h-11 justify-self-center" })}>Kembali ke awal</Link>}
    </nav>
  );
}

export function EmptyState({ title, hint, action, icon }: { title: React.ReactNode; hint?: string; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="sf-note sf-empty grid justify-items-center gap-2 rounded-xl border border-dashed bg-muted/20 px-6 py-10 text-center">
      {icon && <span aria-hidden className="mb-1 grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">{icon}</span>}
      <p className="text-base font-semibold">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
