import { STAR } from "@/components/review";
import { buttonVariants } from "@/components/ui/button";
import { angka, nilai, rupiah } from "@/lib/format";
import { NONCE_HEADER } from "@/lib/security-headers";
import { canonicalSlug, type Cover, type FlashPrice } from "@bukalaris/db";
import { InfoIcon, StarIcon } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import type { ThemeView } from "../_lib";
import { StoreImage } from "./store-image";
import { LoadMore } from "./load-more";
import { Wall } from "./wall";

export type CardProduct = { id: number; catalogId: string; title: string; slug: string | null; minPrice: number | null; soldOut?: boolean };

/** Width of the page between its margins (`--sf-wrap`), and of one card in it: the phone's columns, four from a 704 px screen on, the seller's number on a wide one. */
const pageWidth = (template: ThemeView["template"]) => (template === "galeri" ? 1360 : 1104);
function cardSizes({ template, look }: ThemeView, n: number) {
  // Minimalis shows few products large (minimalis.css).
  const most = template === "minimalis" ? n : Infinity;
  const wide = Math.min(Number(look.wide), Math.max(2, most));
  return `(min-width: ${pageWidth(template) + 48}px) ${Math.round((pageWidth(template) - (wide - 1) * 24) / wide)}px, (min-width: 704px) ${Math.round(100 / Math.min(template === "minimalis" ? 3 : 4, wide))}vw, ${100 / Math.min(Number(look.phone), most)}vw`;
}

/** A photo in its own shape, within 9:16 and 16:9: a very long one does not take the whole screen, a very flat one is no mere stripe. */
const shape = ({ width, height }: Cover) => (height * 9 > width * 16 ? "aspect-[9/16]" : width * 9 > height * 16 ? "aspect-video" : "");

/**
 * Product cards: photos on the page itself, without a box. Columns and the photo's shape are the seller's (`.sf-grid`, `.sf-card-img` in globals.css);
 * photos in their own shape make a {@link Wall}.
 * `imageBase`: where a product's images are served, when not under `base` (the seller theme preview: Seller Admin's own image route, T-143).
 */
export async function ProductGrid({ base, products, covers, flash, ratings, view, priorityCount = 4, imageBase }: {
  base: string;
  products: CardProduct[];
  covers: Map<number, Cover>;
  /** Running flash prices by product (`cardFlashPrices`). */
  flash?: Map<number, FlashPrice>;
  /** Shown reviews by product (`cardRatings`); a product without one says nothing. */
  ratings?: Map<number, { average: number; count: number }>;
  view: ThemeView;
  priorityCount?: number;
  imageBase?: (productId: number) => string;
}) {
  const sizes = cardSizes(view, products.length);
  // Etalase says the percent beside the price, the quieter cards on the photo.
  const onPhoto = view.template === "minimalis" || view.template === "galeri";
  const wall = view.look.photo === "asli";
  const cards = products.map((p, i) => {
    const running = p.soldOut ? undefined : flash?.get(p.id);
    // A cheaper variant without a sale keeps the card on its normal lowest price.
    const sale = running && running.salePrice <= (p.minPrice ?? Infinity) ? running : undefined;
    const rating = ratings?.get(p.id);
    const cover = covers.get(p.id);
    return (
      <li key={p.id} className="sf-card" suppressHydrationWarning={wall}>
        <Link href={`${base}/products/${canonicalSlug(p)}`} className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <div className="sf-card-media relative overflow-hidden rounded-lg bg-muted">
            <StoreImage
              base={imageBase?.(p.id) ?? base}
              image={cover}
              sizes={sizes}
              priority={i < priorityCount}
              className={`sf-card-img w-full ${wall && cover ? shape(cover) : ""} motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03] ${p.soldOut ? "opacity-60" : ""}`}
            />
            {/* The card still opens the product page, which says what each variant has. */}
            {p.soldOut && <span className="absolute bottom-2 left-2 rounded-full bg-foreground px-2.5 py-1 text-xs font-medium text-background">Stok habis</span>}
            {sale && onPhoto && <SalePercent {...sale} className="sf-sale-badge absolute bottom-2 left-2 rounded-md bg-(--sale) px-2 py-1 text-xs font-semibold text-white" />}
          </div>
          <h3 className="sf-card-title mt-(--sf-card-gap) line-clamp-2 text-sm leading-snug font-medium break-words decoration-primary group-hover:underline">{p.title}</h3>
          {sale ? <SalePrice {...sale} percent={!onPhoto} /> : <p className="sf-card-price mt-1 text-[0.9375rem] font-semibold tabular-nums">{rupiah(p.minPrice)}</p>}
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
  });
  if (wall) return <Wall nonce={(await headers()).get(NONCE_HEADER) ?? undefined}>{cards}</Wall>;
  return <ul className="sf-grid grid gap-x-(--sf-gap-x) gap-y-(--sf-gap-y)" data-testid="product-grid">{cards}</ul>;
}

type Sale = { basePrice: number; salePrice: number };

/** "−25%" of a running flash price; nothing below one percent. */
export function SalePercent({ basePrice, salePrice, className = "" }: Sale & { className?: string }) {
  const percent = Math.floor(((basePrice - salePrice) / basePrice) * 100);
  if (percent < 1) return null;
  return <span className={`tabular-nums ${className}`}><span className="sr-only">Diskon </span>−{percent}%</span>;
}

/** A card's sale price in `--sale` (globals.css) with its percent, unless the photo says that; the normal price under it. */
export function SalePrice({ percent = true, ...sale }: Sale & { percent?: boolean }) {
  return (
    <div className="mt-1 text-xs tabular-nums">
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-(--sale)"><span className="sf-card-price text-[0.9375rem] font-semibold">{rupiah(sale.salePrice)}</span>{percent && <SalePercent {...sale} className="font-medium" />}</p>
      <s className="text-muted-foreground"><span className="sr-only">Harga normal </span>{rupiah(sale.basePrice)}</s>
    </div>
  );
}

/** D-51: a refused or used-up cursor shows page one with this note. Information, not an error: a neutral `role="status"`. */
export function GridNotice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-start gap-2 text-sm">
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

export function EmptyState({ title, hint, action }: { title: React.ReactNode; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="grid justify-items-start gap-2">
      <p className="text-base font-semibold">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
