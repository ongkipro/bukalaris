import type { StoreTheme } from ".";
import { Hero } from "../_components/hero";
import { BuyBar, BuyForm, PhotoSwipe, ProductHead } from "../_components/product-parts";
import { StoreImage } from "../_components/store-image";
import { PartHead, SHARED } from "./parts";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

/** Twelfths of a wide row per collection, so no number of them leaves a hole; of five the first two share a row (minimalis.css draws the same). */
const SPAN = [12, 12, 6, 4, 3, 4, 4];

/** D-116: a calm shop window. One large picture, few words, much air; its CSS is minimalis.css. */
export const minimalis: StoreTheme = {
  home: {
    /** From edge to edge, its words in a box on it (under it on a phone); as the first thing of the page right under the header. */
    banner: ({ base, data: { banner }, imageBase }) =>
      banner && <Hero {...banner} base={base} imageBase={imageBase?.(banner.productId)} as="h2" linked sizes="100vw" className="sf-banner" />,
    koleksi: ({ base, collections, data: { collectionPhotos }, imageBase }) => {
      const shown = collections.slice(0, 6);
      const n = shown.length;
      return n > 0 && (
        <section aria-labelledby="koleksi" data-testid="home-collections" className="grid min-w-0 gap-5 @3xl:gap-6">
          <PartHead id="koleksi" title="Koleksi" more={collections.length > n ? { href: `${base}/search`, of: "koleksi" } : undefined} />
          <ul data-count={n} className="sf-collections grid grid-cols-2 gap-x-(--sf-gap-x) gap-y-(--sf-gap-y)">
            {shown.map((c, i) => {
              const photo = collectionPhotos?.get(c.id);
              const span = n === 5 && i < 2 ? 6 : SPAN[n]!;
              return (
                <li key={c.id}>
                  <Link href={`${base}/collections/${c.slug}`} className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <div className="overflow-hidden rounded-lg bg-muted">
                      <StoreImage base={(photo && imageBase?.(photo.productId)) ?? base} image={photo} sizes={`(min-width: 1152px) ${span * 92}px, (min-width: 704px) ${Math.round((span * 100) / 12)}vw, ${n % 2 === 1 && i === 0 ? 100 : 50}vw`} className="sf-card-img w-full" fallbackLabel="" />
                    </div>
                    <h3 className="mt-3 text-base wrap-anywhere underline-offset-4 group-hover:underline">{c.title}{"\u00a0"}<ArrowRightIcon className="inline size-4 align-[-0.125em] motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden /></h3>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      );
    },
    /** With no picture and no story above the products, the store's own words about itself open the page. */
    produk: (props) => (
      <>
        {!props.page.cursor && !props.data.below && !props.data.story && props.description && (
          <p data-testid="home-intro" className="sf-words line-clamp-4 text-lg leading-relaxed text-balance wrap-anywhere @3xl:text-xl">{props.description}</p>
        )}
        {SHARED.produk?.(props)}
      </>
    ),
  },
  // On a phone the wrappers vanish (`contents`), as in Etalase. Wide: the photos under each other (`sf-stack`) and one column beside them with all there
  // is to read and to choose; it stays in view as long as there are photos.
  Product: (p) => (
    <div className="flex flex-col gap-(--sf-section)">
      <article className="contents @3xl:grid @3xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] @3xl:items-start @3xl:gap-x-8 @5xl:gap-x-16">
        {p.tracking}
        <div className="sf-photo sf-stack relative -mb-3 grid gap-2 @3xl:mb-0">
          {p.breadcrumb}
          <PhotoSwipe {...p} />
        </div>
        <div className="grid gap-6 @max-3xl:contents @3xl:sticky @3xl:top-[calc(var(--sf-head)+1.5rem)] @3xl:mt-8">
          <ProductHead {...p} className="sf-buy-head @max-3xl:-mb-3" />
          {p.soldOut || (
            <BuyForm {...p} className="contents">
              <div className="grid gap-5">
                {p.variants}
                {p.quantity}
              </div>
              <BuyBar {...p} />
            </BuyForm>
          )}
          {p.help}
          {(p.description || p.specs) && (
            <div className="sf-about grid gap-(--sf-section) border-t border-border pt-(--sf-section) @3xl:gap-6 @3xl:pt-6">
              {p.description}
              {p.specs}
            </div>
          )}
        </div>
      </article>
      {p.reviews}
      {p.others}
    </div>
  ),
};
