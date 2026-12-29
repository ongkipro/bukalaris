import { cardFlashPrices, coverImages, isFiltered, listPublishedProductPage, productRatings, searchPublishedProducts, toProductFilter, toProductSort, type ProductFilter } from "@bukalaris/db";
import { buttonVariants } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon, SearchXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm } from "../_components/filter-form";
import { EmptyState, ProductGrid } from "../_components/product-grid";
import { SearchForm } from "../_components/search-form";
import { SortForm, SortTabs } from "../_components/sort-form";
import { filterParams, GRID_PAGE, gridHref, gridMore, gridRobots, gridShown, offersFilter, storeShell } from "../_lib";
import { LoadMore } from "../_components/load-more";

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
  const butik = profile.template === "butik";
  const shown = gridShown(tampil);
  const { q, products: found, more } = await searchPublishedProducts(scope, typeof rawQ === "string" ? rawQ.slice(0, 100) : "", sort, shown, filter);
  // Etalase without a search: the categories and the newest products, the page behind "Kategori" in the bottom bar (D-114).
  const browse = !butik && q === "";
  const products = browse ? (await listPublishedProductPage(scope, { limit: 8 }, "newest")).products : found;
  const longer = more ? gridMore(shown) : undefined;
  const href = (s = sort, f: ProductFilter = filter, length?: number) => gridHref(`${base}/search`, s, null, length, f, q);
  const longerHref = longer ? href(sort, filter, longer) : undefined;
  const narrowed = products.length === 0 && isFiltered(filter);
  const ids = products.map((p) => p.id);
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), productRatings(scope, ids)]);
  const form = <SearchForm id="sf-search-page" base={base} q={q} className={`w-full max-w-lg ${butik ? "" : "sf-search-page"}`} autoFocus={butik ? q === "" : rawQ === ""} showSubmit />;
  return (
    <section className="grid gap-5 @3xl:gap-6">
      <nav aria-label="Jalur halaman" className={`text-sm text-muted-foreground ${browse && collections.length > 0 ? "@max-3xl:hidden" : ""}`}>
        <Link href={base || "/"} className="inline-flex min-h-8 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground">
          <ChevronLeftIcon className="size-4" aria-hidden />
          Beranda
        </Link>
      </nav>
      {/* A flex column, so the sort row can stick along all of it. */}
      <div className="flex min-w-0 flex-col gap-5 @3xl:gap-6">
        {/* Etalase: the title says what was searched for. On a wide page the header holds the field (`sf-search-page`, globals.css). */}
        {butik || q === "" ? (
          <>
            <h1 className={`text-2xl font-semibold tracking-tight ${butik ? "@2xl:text-3xl" : "@3xl:text-[1.75rem]"}`}>{browse && collections.length > 0 ? "Kategori" : "Cari produk"}</h1>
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
              <ul className="-mt-2 grid @2xl:grid-cols-2 @2xl:gap-x-10">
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
                  <h2 id="terbaru" className="text-lg font-semibold tracking-tight @3xl:text-xl">Produk terbaru</h2>
                  <Link href={base || "/"} className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">Lihat semua</Link>
                </div>
                <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} />
              </section>
            )}
          </>
        ) : q === "" ? (
          <p className="text-sm text-muted-foreground">Ketik nama produk yang dicari, lalu tekan Cari.</p>
        ) : (
          <>
            {butik && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <p role="status" className="text-sm text-muted-foreground">
                  {products.length === 0
                    ? <>Tidak ada hasil untuk <q className="text-foreground">{q}</q>.</>
                    : <>{products.length}{more ? "+" : ""} hasil untuk <q className="text-foreground">{q}</q></>}
                </p>
                {products.length > 1 && <SortForm action={`${base}/search`} sort={sort} defaultLabel="Nama A–Z" keep={{ q, ...filterParams(filter) }} />}
              </div>
            )}
            {products.length > 1 && !butik && <SortTabs sort={sort} defaultLabel="Nama A–Z" href={(s) => href(s)} />}
            {offersFilter({ products }, filter) && <FilterForm action={`${base}/search`} filter={filter} keep={{ q, ...(sort !== "default" && { sort }) }} href={(f) => href(sort, f)} />}
            {products.length === 0 ? (
              <EmptyState
                icon={butik && <SearchXIcon className="size-6" />}
                title={narrowed ? <span role="status">Tidak ada produk yang cocok dengan filter.</span> : butik ? "Produk tidak ditemukan." : <span role="status">Produk tidak ditemukan.</span>}
                hint={butik && !narrowed ? "Coba kata lain yang lebih singkat atau lihat semua produk toko." : undefined}
                action={<Link href={narrowed ? href(sort, {}) : base || "/"} className={buttonVariants({ variant: "outline", className: "h-11 px-5" })}>{narrowed ? "Hapus filter" : "Lihat semua produk"}</Link>}
              />
            ) : (
              <>
                <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} template={profile.template} />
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
