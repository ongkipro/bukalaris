import { buttonVariants } from "@/components/ui/button";
import { coverImages, toProductSort } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, GridNotice, GridPager, ProductGrid } from "../../_components/product-grid";
import { SortForm } from "../../_components/sort-form";
import { collectionGrid, gridCursor, gridHref, gridRobots, storeShell } from "../../_lib";

type Props = PageProps<"/s/[store]/collections/[slug]">;

/** SF-02 (D-51): one bounded page in the D-46 sort; the cursor is bound to this sort and collection. 404 unless published. */
async function load({ params, searchParams }: Props) {
  const [{ store, slug }, query] = await Promise.all([params, searchParams]);
  const sort = toProductSort(query.sort);
  const [{ scope, base }, page] = await Promise.all([storeShell(store), collectionGrid(store, slug, sort, gridCursor(query.cursor))]);
  return { scope, base, sort, page, c: page.collection };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { scope, sort, page, c } = await load(props);
  return { title: `${c.title} — ${scope.storeName}`, robots: gridRobots(page.notice !== undefined || sort !== "default") };
}

export default async function CollectionPage(props: Props) {
  const { scope, base, sort, page, c } = await load(props);
  const covers = await coverImages(scope, page.products.map((p) => p.id));
  const path = `${base}/collections/${c.slug}`;
  const several = page.products.length > 1 || page.cursor !== undefined || page.nextCursor !== null;
  return (
    <section className="grid gap-5">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
        {c.description && <p className="max-w-prose text-pretty text-muted-foreground">{c.description}</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {!page.cursor && <p className="text-sm tabular-nums text-muted-foreground">{page.products.length}{page.nextCursor ? "+" : ""} produk</p>}
          {/* A new sort starts at page one: the form carries no cursor. */}
          {several && <SortForm action={path} sort={sort} defaultLabel="Pilihan toko" />}
        </div>
      </header>
      <GridNotice text={page.notice} />
      {page.products.length === 0 ? (
        <EmptyState
          title="Koleksi ini belum berisi produk yang dijual."
          hint="Lihat koleksi lain atau kembali ke katalog utama toko."
          action={<Link href={base || "/"} className={buttonVariants({ variant: "outline" })}>Lihat semua produk</Link>}
        />
      ) : (
        <ProductGrid base={base} products={page.products} covers={covers} />
      )}
      <GridPager first={page.cursor ? gridHref(path, sort) : undefined} next={page.nextCursor ? gridHref(path, sort, page.nextCursor) : undefined} />
    </section>
  );
}
