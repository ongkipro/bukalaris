import { SubmitButton } from "@/components/submit-button";
import { CsrfField } from "@/lib/auth-csrf-form";
import type { Cover } from "@bukalaris/db";
import type { ReactNode } from "react";
import type { ThemeView } from "../_lib";
import { GalleryRail } from "./product-gallery";
import { StoreImage } from "./store-image";

/**
 * D-116: a product page (SF-05) in parts, ready to be arranged by a theme (`Product` in `_themes`). Each part is what every theme shows; an empty one
 * is nothing. The page (`products/[slug]/page.tsx`) reads the data and makes them, so a price, a stock or a limit is said in one place.
 */
export type ProductParts = {
  view: ThemeView;
  base: string;
  id: number;
  title: string;
  images: Cover[];
  /** Counters, ad signals and structured data; it draws nothing, and every theme has to include it. */
  tracking: ReactNode;
  breadcrumb: ReactNode;
  badge: ReactNode;
  rating: ReactNode;
  /** Follows the chosen variant, as `flashNote` does. */
  price: ReactNode;
  flashNote: ReactNode;
  digitalNote: ReactNode;
  error: ReactNode;
  /** Stands in place of the form when nothing can be bought. */
  soldOut: ReactNode;
  action: (form: FormData) => Promise<void>;
  variants: ReactNode;
  /** The quantity with its price steps, or the notice of a paused store. */
  quantity: ReactNode;
  paused: boolean;
  /** Payment, shipping, the seller's WhatsApp and "Bagikan". */
  help: ReactNode;
  /** The description under its heading, a long one folded; `text` is the same as the seller wrote it. */
  description: ReactNode;
  text: string;
  specs: ReactNode;
  reviews: ReactNode;
  others: ReactNode;
};

const PHOTO_SIZES = "(min-width: 1152px) 616px, (min-width: 816px) 54vw, 100vw";

/** The photos as one swiped row, with thumbnails where a mouse cannot swipe. Edge to edge on a phone. */
export function PhotoSwipe({ base, id, title, images }: Pick<ProductParts, "base" | "id" | "title" | "images">) {
  const several = images.length > 1;
  return (
    <div className={`-mx-(--sf-gutter) @2xl:mx-0 ${several ? "@5xl:grid @5xl:grid-cols-[4.5rem_minmax(0,1fr)] @5xl:gap-3" : ""}`}>
      <ul id="foto" aria-label={`Foto ${title}`} className={`relative flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth @2xl:rounded-lg ${several ? "@5xl:col-start-2 @5xl:row-start-1" : ""}`}>
        {(several ? images : [images[0]]).map((img, i, all) => (
          <li key={img?.id ?? 0} id={`foto-${i + 1}`} className="relative w-full shrink-0 snap-center scroll-mt-[calc(var(--sf-under)+1rem)]">
            <StoreImage base={base} image={img} sizes={PHOTO_SIZES} priority={i === 0} eager={i === 1} className="aspect-square w-full" fallbackLabel={`Belum ada foto untuk ${title}`} />
            {all.length > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-foreground/75 px-2.5 py-1 text-xs font-medium tabular-nums text-background @3xl:hidden">{i + 1}/{all.length}</span>}
          </li>
        ))}
      </ul>
      {several && <GalleryRail key={id} galleryId="foto" thumbs={images.map((img) => <StoreImage key={img.id} base={base} image={{ ...img, alt: "" }} sizes="64px" eager className="aspect-square w-full" />)} />}
    </div>
  );
}

/** Name, rating, price, flash sale and what stands in the way of buying. */
export function ProductHead({ badge, title, rating, price, flashNote, digitalNote, error, className = "" }: Pick<ProductParts, "badge" | "title" | "rating" | "price" | "flashNote" | "digitalNote" | "error"> & { className?: string }) {
  return (
    <div className={`grid gap-2 ${className}`}>
      {badge}
      <h1 className="sf-product-title text-2xl leading-tight font-semibold tracking-tight text-pretty wrap-anywhere @5xl:text-[1.75rem]">{title}</h1>
      {rating}
      {price}
      {flashNote}
      {digitalNote}
      {error}
    </div>
  );
}

/** The order form around the variants, the quantity and the {@link BuyBar}. */
export function BuyForm({ action, className, children }: Pick<ProductParts, "action"> & { className?: string; children: ReactNode }) {
  return (
    <form action={action} className={className}>
      <CsrfField />
      {children}
    </form>
  );
}

const BAR_BUTTON = "h-12 min-w-fit flex-[1_1_0] px-3 text-sm font-semibold @3xl:w-full @3xl:flex-none @3xl:px-4";

/** Both buttons: a bar at the bottom of a phone's screen, one under the other in the buy column of a wide page. A paused store has none. */
export function BuyBar({ paused }: Pick<ProductParts, "paused">) {
  if (paused) return null;
  return (
    <div className="sf-buy-bar sticky bottom-0 z-10 order-last -mx-(--sf-gutter) flex gap-2 border-t bg-background px-(--sf-gutter) pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] @max-3xl:-mb-(--sf-section) @2xl:mx-0 @2xl:px-0 @3xl:static @3xl:order-none @3xl:grid @3xl:grid-cols-1 @3xl:gap-2.5 @3xl:border-0 @3xl:p-0" data-testid="buy-bar" data-bottom-bar>
      <SubmitButton name="intent" value="cart" variant="outline" pendingText="Tunggu…" size="lg" className={BAR_BUTTON}><span><span className="sr-only @[21rem]:not-sr-only">Tambah ke </span><span className="inline-block first-letter:uppercase @[21rem]:first-letter:normal-case">keranjang</span></span></SubmitButton>
      <SubmitButton name="intent" value="buy" pendingText="Tunggu…" size="lg" className={BAR_BUTTON}>Beli sekarang</SubmitButton>
    </div>
  );
}
