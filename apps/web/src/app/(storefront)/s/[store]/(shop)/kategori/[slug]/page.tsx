import { buttonVariants } from "@/components/ui/button";
import { cardFlashPrices, coverImages, isFiltered, toProductFilter, toProductSort } from "@bukalaris/db";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm } from "../../_components/filter-form";
import { EmptyState, GridNotice, GridPager, ProductGrid } from "../../_components/product-grid";
import { SortTabs } from "../../_components/sort-form";
import { GRID_PAGE, collectionGrid, gridCursor, gridHref, gridMore, gridRobots, gridShown, offersFilter, shareMeta, storeShell } from "../../_lib";
import { BreadcrumbJsonLd } from "../../_components/breadcrumb-json-ld";
import { GalleryChips } from "../../_themes/galeri";
import { cardRatings } from "../../_themes/parts";

type Props = PageProps<"/s/[store]/kategori/[slug]">;

/** SF-02 (D-51): one bounded page in the D-46 sort; the cursor is bound to this sort and collection. 404 unless published. */
async function load({ params, searchParams }: Props) {
  const [{ store, slug }, query] = await Promise.all([params, searchParams]);
  const sort = toProductSort(query.sort);
  const filter = toProductFilter(query);
  const [{ scope, base, profile, collections }, page] = await Promise.all([storeShell(store), collectionGrid(store, slug, sort, gridCursor(query.cursor), gridShown(query.tampil), filter.min, filter.max, filter.available)]);
  return { store, scope, base, profile, collections, sort, filter, page, c: page.collection };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { store, scope, sort, filter, page, c } = await load(props);
  const covers = await coverImages(scope, page.products.map((p) => p.id));
  const repeats = page.notice !== undefined || sort !== "default" || page.shown > GRID_PAGE || isFiltered(filter);
  return {
    ...(await shareMeta(store, {
      title: `${c.title} — ${scope.storeName}`,
      path: gridHref(`/kategori/${c.slug}`, "default", repeats ? undefined : page.cursor),
      description: c.description,
      image: page.products.map((p) => covers.get(p.id)).find(Boolean),
    })),
    robots: gridRobots(repeats),
  };
}

export default async function CollectionPage(props: Props) {
  const { scope, base, profile, collections, sort, filter, page, c } = await load(props);
  const ids = page.products.map((p) => p.id);
  const [covers, flash, ratings] = await Promise.all([coverImages(scope, ids), cardFlashPrices(scope, ids), cardRatings(scope, profile, ids)]);
  const path = `${base}/kategori/${c.slug}`;
  const several = page.products.length > 1 || page.cursor !== undefined || page.nextCursor !== null;
  return (
    <section className="grid gap-5 @3xl:gap-6">
      <BreadcrumbJsonLd scope={scope} steps={[{ name: c.title, path: `/kategori/${c.slug}` }]} />
      {profile.template === "galeri" ? (
        <GalleryChips base={base} collections={collections} current={c.slug} />
      ) : (
        <nav aria-label="Jalur halaman" className="text-sm text-muted-foreground">
          <Link href={base || "/"} className="-my-1.5 inline-flex min-h-11 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground @3xl:my-0 @3xl:min-h-8">
            <ChevronLeftIcon className="size-4" aria-hidden />
            Beranda
          </Link>
        </nav>
      )}
      {/* A flex column, so the sort row can stick along all of it. */}
      <div className="flex min-w-0 flex-col gap-5 @3xl:gap-6">
        <header className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance break-words @3xl:text-[1.75rem]">{c.title}</h1>
          {c.description && <p className="max-w-prose text-sm text-pretty break-words text-muted-foreground">{c.description}</p>}
          {!page.cursor && <p className="text-sm tabular-nums text-muted-foreground">{page.products.length}{page.nextCursor ? "+" : ""} produk</p>}
        </header>
        {/* A new sort starts at page one: the tabs carry no cursor. */}
        {several && <SortTabs sort={sort} defaultLabel="Pilihan toko" href={(s) => gridHref(path, s, null, undefined, filter)} />}
        {offersFilter(page, filter) && <FilterForm action={path} filter={filter} keep={sort === "default" ? {} : { sort }} href={(f) => gridHref(path, sort, null, undefined, f)} />}
        <GridNotice text={page.notice} />
        {page.products.length === 0 && isFiltered(filter) ? (
          <EmptyState
            title="Tidak ada produk yang cocok dengan filter."
            action={<Link href={gridHref(path, sort)} className={buttonVariants({ variant: "outline", className: "h-11" })}>Hapus filter</Link>}
          />
        ) : page.products.length === 0 ? (
          <EmptyState
            title="Koleksi ini belum berisi produk yang dijual."
            hint="Lihat koleksi lain atau kembali ke katalog utama toko."
            action={<Link href={base || "/"} className={buttonVariants({ variant: "outline", className: "h-11" })}>Lihat semua produk</Link>}
          />
        ) : (
          <ProductGrid base={base} products={page.products} covers={covers} flash={flash} ratings={ratings} view={profile} />
        )}
        <GridPager page={page} more={gridMore(page.shown)} href={(cursor, shown) => gridHref(path, sort, cursor, shown, filter)} />
      </div>
    </section>
  );
}
