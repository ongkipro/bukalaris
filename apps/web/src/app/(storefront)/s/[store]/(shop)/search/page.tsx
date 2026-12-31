import { cardFlashPrices, coverImages, isFiltered, listPublishedProductPage, searchPublishedProducts, toProductFilter, toProductSort, type ProductFilter } from "@bukalaris/db";
import { buttonVariants } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm } from "../_components/filter-form";
import { EmptyState, ProductGrid } from "../_components/product-grid";
import { SearchForm } from "../_components/search-form";
import { SortTabs } from "../_components/sort-form";
import { GRID_PAGE, gridHref, gridMore, gridRobots, gridShown, offersFilter, storeShell } from "../_lib";
import { LoadMore } from "../_components/load-more";
import { cardRatings } from "../_themes/parts";

export async function generateMetadata({ searchParams }: PageProps<"/s/[store]/search">): Promise<Metadata> {
  const query = await searchParams;
  return { title: "Cari produk", robots: gridRobots(query.q === "" || isFiltered(toProductFilter(query))) };
}

export default async function SearchPage({ params, searchParams }: PageProps<"/s/[store]/search">) {
  const { store } = await params;
  const query = await searchParams;
  const { q: rawQ, sort: rawSort, tampil } = query;
  const filter = toProductFilter(query);
  const sort = toProductSort(rawSort);
  const { scope, base, profile, collections } = await storeShell(store);
  const shown = gridShown(tampil);
  const { q, products: found, more } = await searchPublishedProducts(scope, typeof rawQ === "string" ? rawQ.slice(0, 100) : "", sort, shown, filter);
  // Without a search: the categories and the newest products, the page behind "Kategori" in the bottom bar (D-114).
  const browse = q === "";
  const noMatch = !browse && found.length === 0 && !isFiltered(filter);
  const products = browse ? (await listPublishedProductPage(scope, { limit: 8 }, "newest")).products : found;
  const fallback = noMatch ? (await listPublishedProductPage(scope, { limit: 4 }, "newest")).products : [];
  const longer = more ? gridMore(shown) : undefined;
  const href = (s = sort, f: ProductFilter = filter, length?: number) => gridHref(`${base}/search`, s, null, length, f, q);
  const longerHref = longer ? href(sort, filter, longer) : undefined;
  const narrowed = products.length === 0 && isFiltered(filter);
  const ids = [...new Set([...products, ...fallback].map((p) => p.id))];
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), cardRatings(scope, profile, ids)]);
  const form = <SearchForm id="sf-search-page" base={base} q={q} className="sf-search-page w-full max-w-lg" autoFocus={rawQ === "" && collections.length === 0} showSubmit />;
  return (
    <section className="grid gap-5 @3xl:gap-6">
      <nav aria-label="Jalur halaman" className={`text-sm text-muted-foreground ${browse && collections.length > 0 ? "@max-3xl:hidden" : ""}`}>
        <Link href={base || "/"} className="-my-1.5 inline-flex min-h-11 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground @3xl:my-0 @3xl:min-h-8">
          <ChevronLeftIcon className="size-4" aria-hidden />
          Beranda
        </Link>
      </nav>
      {/* A flex column, so the sort row can stick along all of it. */}
      <div className="flex min-w-0 flex-col gap-5 @3xl:gap-6">
        {/* The title says what was searched for. On a wide page the header holds the field (`sf-search-page`, globals.css). */}
        {browse ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight @3xl:text-[1.75rem]">{collections.length > 0 ? "Kategori" : "Cari produk"}</h1>
            {form}
          </>
        ) : (
          <>
            {form}
            <div className="grid gap-1">
              <h1 className="text-2xl font-semibold tracking-tight text-balance wrap-anywhere @3xl:text-[1.75rem]">Hasil untuk <q>{q}</q></h1>
              {products.length > 0 && <p role="status" className="text-sm tabular-nums text-muted-foreground">{products.length}{more ? "+" : ""} produk</p>}
            </div>
          </>
        )}
        {browse ? (
          <>
            {collections.length > 0 && (
              <ul className="sf-cat-list -mt-2 grid @2xl:grid-cols-2 @2xl:gap-x-10">
                {collections.map((c) => (
                  <li key={c.id} className="border-b border-border">
                    <Link href={`${base}/collections/${c.slug}`} className="flex min-h-13 items-center justify-between gap-4 py-2 underline-offset-4 hover:underline">
                      <span className="min-w-0 wrap-anywhere">{c.title}</span>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {products.length > 0 && (
              <section aria-labelledby="terbaru" className="mt-2 grid gap-5">
                <div className="flex items-center justify-between gap-4">
                  <h2 id="terbaru" className="sf-part-title text-lg font-semibold tracking-tight @3xl:text-xl">Produk terbaru</h2>
                  <Link href={base || "/"} className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">Lihat semua</Link>
                </div>
                <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} view={profile} />
              </section>
            )}
          </>
        ) : (
          <>
            {products.length > 1 && <SortTabs sort={sort} defaultLabel="Nama A–Z" href={(s) => href(s)} />}
            {offersFilter({ products }, filter) && <FilterForm action={`${base}/search`} filter={filter} keep={{ q, ...(sort !== "default" && { sort }) }} href={(f) => href(sort, f)} />}
            {products.length === 0 ? (
              <div className="grid gap-6">
                <EmptyState
                  title={<span role="status">{narrowed ? "Tidak ada produk yang cocok dengan filter." : "Produk tidak ditemukan."}</span>}
                  hint={narrowed ? undefined : "Coba kata kunci lain."}
                  action={<Link href={narrowed ? href(sort, {}) : base || "/"} className={buttonVariants({ variant: "outline", className: "h-11 px-5" })}>{narrowed ? "Hapus filter" : "Lihat semua produk"}</Link>}
                />
                {noMatch && collections.length > 0 && (
                  <section aria-labelledby="jelajahi-koleksi" className="grid gap-3">
                    <h2 id="jelajahi-koleksi" className="sf-part-title text-lg font-semibold tracking-tight @3xl:text-xl">Jelajahi koleksi</h2>
                    <ul className="sf-cat-list grid @2xl:grid-cols-2 @2xl:gap-x-10">
                      {collections.map((c) => (
                        <li key={c.id} className="border-b border-border">
                          <Link href={`${base}/collections/${c.slug}`} className="flex min-h-13 items-center justify-between gap-4 py-2 underline-offset-4 hover:underline">
                            <span className="min-w-0 wrap-anywhere">{c.title}</span>
                            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {fallback.length > 0 && (
                  <section aria-labelledby="terbaru-fallback" className="grid gap-5">
                    <h2 id="terbaru-fallback" className="sf-part-title text-lg font-semibold tracking-tight @3xl:text-xl">Produk terbaru</h2>
                    <ProductGrid base={base} products={fallback} covers={covers} flash={flash} ratings={ratings} view={profile} priorityCount={0} />
                  </section>
                )}
              </div>
            ) : (
              <>
                <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} view={profile} />
                {(longerHref || shown > GRID_PAGE) && !(more && !longer) && <LoadMore next={longerHref} more={longerHref} shown={products.length} />}
                {more && !longer && <p role="status" className="text-center text-sm text-muted-foreground">Hasilnya masih banyak. Tambahkan kata lain supaya pencarian lebih tepat.</p>}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
