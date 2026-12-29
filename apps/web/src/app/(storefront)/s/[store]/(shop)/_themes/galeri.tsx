import type { StoreTheme } from ".";
import { BuyBar, BuyForm, PhotoSwipe, ProductHead } from "../_components/product-parts";
import { LinkTabs } from "../_components/sort-form";
import { ProductList, ProductsHead } from "./parts";

/** The collections as chips over a wall: on the home page and, with the one shown marked, on the page of each. */
export function GalleryChips({ base, collections, current }: { base: string; collections: { slug: string; title: string }[]; current?: string }) {
  if (collections.length === 0) return null;
  const all = base || "/";
  return (
    <LinkTabs
      label="Koleksi"
      className="sf-chips"
      items={[{ href: current ? all : `${all}#produk`, label: "Semua", current: !current }, ...collections.map((c) => ({ href: `${base}/collections/${c.slug}`, label: c.title, current: c.slug === current }))]}
    />
  );
}

/** D-116: a wall of photos in their own height (`_components/wall.tsx`); its CSS is galeri.css. */
export const galeri: StoreTheme = {
  home: {
    produk: (props) => (
      <section aria-labelledby="produk" className="grid min-w-0 gap-4 @3xl:gap-5">
        <ProductsHead page={props.page} quiet={props.collections.length > 0} />
        <GalleryChips base={props.base} collections={props.collections} />
        <ProductList {...props} />
      </section>
    ),
  },
  // The photo stays beside the words while they are read; the wall of other products runs under both. On a phone the wrappers vanish (`contents`), so
  // the buy bar is an item of the page itself and sticks for its whole length.
  Product: (p) => (
    <div className="flex flex-col gap-(--sf-section)">
      <article className="contents @3xl:mx-auto @3xl:grid @3xl:w-full @3xl:max-w-[66rem] @3xl:grid-cols-2 @3xl:items-start @3xl:gap-x-8 @5xl:gap-x-12">
        {p.tracking}
        <div className="sf-photo relative -mb-3 grid gap-2 @3xl:sticky @3xl:top-[calc(var(--sf-head)+1rem)] @3xl:mb-0">
          {p.breadcrumb}
          <PhotoSwipe {...p} />
        </div>
        <div className="grid gap-5 @max-3xl:contents @3xl:mt-8">
          <ProductHead {...p} className="@max-3xl:-mb-3" />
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
            <div className="grid gap-(--sf-section) border-t border-border pt-(--sf-section) @3xl:gap-8 @3xl:pt-6">
              {p.description}
              {p.specs}
            </div>
          )}
        </div>
      </article>
      {p.reviews && <div className="@3xl:mx-auto @3xl:w-full @3xl:max-w-[66rem]">{p.reviews}</div>}
      {p.others}
    </div>
  ),
};
