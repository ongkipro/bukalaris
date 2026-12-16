import type { Cover } from "@bukalaris/db";
import Link from "next/link";
import { gridHref, type homeGrid } from "../_lib";
import { EmptyState, GridNotice, GridPager, ProductGrid } from "./product-grid";
import { SearchForm } from "./search-form";

/** SF-01 body: description, search, collections and one grid page. Shared by the home page and the seller theme preview (D-56). */
export function HomeView({ base, description, collections, page, covers, imageBase }: {
  base: string;
  imageBase?: (productId: number) => string;
  description: string;
  collections: { id: number; slug: string; title: string }[];
  page: Awaited<ReturnType<typeof homeGrid>>;
  covers: Map<number, Cover>;
}) {
  const home = base || "/";
  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        {description && <p className="max-w-prose text-pretty text-muted-foreground @2xl:text-lg">{description}</p>}
        <SearchForm id="sf-search-home" base={base} className="sf-search-inline max-w-md" />
      </section>
      {collections.length > 0 && (
        <section aria-labelledby="koleksi" className="grid gap-3">
          <h2 id="koleksi" className="text-sm font-semibold text-muted-foreground">Koleksi</h2>
          <ul className="flex flex-wrap gap-2">
            {collections.map((c) => (
              <li key={c.id}>
                <Link href={`${base}/collections/${c.slug}`} className="inline-block rounded-full border px-3.5 py-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                  {c.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="produk" className="grid gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <h1 id="produk" className="text-2xl font-semibold tracking-tight">Produk</h1>
          {/* Keyset pages know no total: the first page says "24+" like the bounded search, later pages say nothing. */}
          {!page.cursor && page.products.length > 0 && <p className="text-sm tabular-nums text-muted-foreground">{page.products.length}{page.nextCursor ? "+" : ""} produk</p>}
        </div>
        <GridNotice text={page.notice} />
        {page.products.length === 0 ? (
          <EmptyState title="Belum ada produk yang dijual." hint="Toko ini sedang menyiapkan katalognya." />
        ) : (
          <ProductGrid base={base} products={page.products} covers={covers} imageBase={imageBase} />
        )}
        <GridPager first={page.cursor ? home : undefined} next={page.nextCursor ? gridHref(home, "default", page.nextCursor) : undefined} />
      </section>
    </div>

  );
}
