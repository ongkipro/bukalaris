import type { StoreTheme } from ".";
import { StoreImage } from "../_components/store-image";
import { etalase } from "./etalase";
import { PartHead } from "./parts";
import Link from "next/link";

/** D-116: a calm shop window. One large picture, few words, much air; its CSS is minimalis.css. */
export const minimalis: StoreTheme = {
  home: {
    koleksi: ({ base, collections, data: { collectionPhotos }, imageBase }) =>
      collections.length > 0 && (
        <section aria-labelledby="koleksi" data-testid="home-collections" className="grid min-w-0 gap-5 @3xl:gap-6">
          <PartHead id="koleksi" title="Koleksi" />
          <ul className="grid grid-cols-2 gap-x-(--sf-gap-x) gap-y-(--sf-gap-y) @2xl:grid-cols-3">
            {collections.slice(0, 6).map((c) => {
              const photo = collectionPhotos?.get(c.id);
              return (
                <li key={c.id}>
                  <Link href={`${base}/collections/${c.slug}`} className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <div className="overflow-hidden rounded-lg bg-muted">
                      <StoreImage base={(photo && imageBase?.(photo.productId)) ?? base} image={photo} sizes="(min-width: 1152px) 352px, (min-width: 704px) 33vw, 50vw" className="sf-card-img w-full" fallbackLabel="" />
                    </div>
                    <h3 className="mt-3 text-base font-medium wrap-anywhere underline-offset-4 group-hover:underline">{c.title}</h3>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ),
  },
  Product: etalase.Product,
};
