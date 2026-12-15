import { coverImages } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, GridNotice, GridPager, ProductGrid } from "./_components/product-grid";
import { SearchForm } from "./_components/search-form";
import { gridCursor, gridHref, gridRobots, homeGrid, storeShell } from "./_lib";

export async function generateMetadata({ params, searchParams }: PageProps<"/s/[store]">): Promise<Metadata> {
  const page = await homeGrid((await params).store, gridCursor((await searchParams).cursor));
  return { robots: gridRobots(page.notice !== undefined) };
}

export default async function StoreHome({ params, searchParams }: PageProps<"/s/[store]">) {
  const { store } = await params;
  const { scope, base, profile, collections } = await storeShell(store);
  // SF-01 (D-51): one bounded page, newest products first, the cursor in `?cursor=`.
  const page = await homeGrid(store, gridCursor((await searchParams).cursor));
  const covers = await coverImages(scope, page.products.map((p) => p.id));
  const home = base || "/";
  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        {profile.description && <p className="max-w-prose text-pretty text-muted-foreground @2xl:text-lg">{profile.description}</p>}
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
          <ProductGrid base={base} products={page.products} covers={covers} />
        )}
        <GridPager first={page.cursor ? home : undefined} next={page.nextCursor ? gridHref(home, "default", page.nextCursor) : undefined} />
      </section>
    </div>
  );
}
