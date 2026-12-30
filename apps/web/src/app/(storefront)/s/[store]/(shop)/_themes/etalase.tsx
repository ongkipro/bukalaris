import type { StoreTheme } from ".";
import { BuyBar, BuyForm, PhotoSwipe, ProductHead } from "../_components/product-parts";
import { LinkTabs } from "../_components/sort-form";
import { ProductList, ProductsHead } from "./parts";

/** T-178 (D-93): many products. Offers first, then the collections as tabs over the list of all products. */
export const etalase: StoreTheme = {
  home: {
    produk: (props) => (
      <section aria-labelledby="produk" className="grid min-w-0 gap-5 @3xl:gap-6">
        <ProductsHead page={props.page} quiet={props.collections.length > 0} />
        {props.collections.length > 0 && (
          <LinkTabs
            label="Koleksi"
            items={[{ href: `${props.base || "/"}#produk`, label: "Semua", current: true }, ...props.collections.map((c) => ({ href: `${props.base}/collections/${c.slug}`, label: c.title }))]}
          />
        )}
        <ProductList {...props} />
      </section>
    ),
  },
  // On a phone the wrappers vanish (`contents`), so the buy bar is an item of the page itself and sticks for its whole length. Wide: balanced photo
  // and buy column above, with description and specs paired below so neither column floats beside an empty half.
  Product: (p) => (
    <div className="flex flex-col gap-(--sf-section)">
      <article className="contents @3xl:grid @3xl:grid-cols-2 @3xl:items-start @3xl:gap-x-8 @3xl:gap-y-(--sf-section) @5xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] @5xl:gap-x-12">
        {p.tracking}
        <div className="sf-photo relative -mb-3 grid gap-2 @3xl:col-start-1 @3xl:mb-0">
          {p.breadcrumb}
          <PhotoSwipe {...p} />
        </div>
        {/* Buy column beside the photo on tablet and desktop, aligned with the photo's top edge. */}
        <div className="grid gap-5 @max-3xl:contents @3xl:sticky @3xl:top-[calc(var(--sf-head)+1rem)] @3xl:col-start-2 @3xl:row-start-1 @3xl:-mx-1 @3xl:mt-8 @3xl:max-h-[calc(100dvh-var(--sf-head)-2rem)] @3xl:self-start @3xl:overflow-y-auto @3xl:p-1">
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
          <div className="@3xl:border-t @3xl:border-border/70 @3xl:pt-4">{p.help}</div>
        </div>
        {(p.description || p.specs) && (
          <div className={`grid gap-(--sf-section) border-t border-border pt-(--sf-section) @3xl:col-span-full ${p.description && p.specs ? "@3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @3xl:items-start @3xl:gap-x-10 @5xl:gap-x-12" : ""}`}>
            {p.description}
            {p.specs}
          </div>
        )}
      </article>
      {p.reviews}
      {p.others}
    </div>
  ),
};
