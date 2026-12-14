import { buttonVariants } from "@/components/ui/button";
import { coverImages, getPublishedCollection, toProductSort } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, ProductGrid } from "../../_components/product-grid";
import { SortForm } from "../../_components/sort-form";
import { storeShell } from "../../_lib";

export async function generateMetadata({ params }: PageProps<"/s/[store]/collections/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope } = await storeShell(store);
  const c = await getPublishedCollection(scope, slug);
  return { title: c ? `${c.title} — ${scope.storeName}` : scope.storeName };
}

export default async function CollectionPage({ params, searchParams }: PageProps<"/s/[store]/collections/[slug]">) {
  const { store, slug } = await params;
  const sort = toProductSort((await searchParams).sort);
  const { scope, base } = await storeShell(store);
  const c = await getPublishedCollection(scope, slug, sort);
  if (!c) notFound();
  const covers = await coverImages(scope, c.products.map((p) => p.id));
  return (
    <section className="grid gap-5">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
        {c.description && <p className="max-w-prose text-pretty text-muted-foreground">{c.description}</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm tabular-nums text-muted-foreground">{c.products.length} produk</p>
          {c.products.length > 1 && <SortForm action={`${base}/collections/${c.slug}`} sort={sort} defaultLabel="Pilihan toko" />}
        </div>
      </header>
      {c.products.length === 0 ? (
        <EmptyState
          title="Koleksi ini belum berisi produk yang dijual."
          hint="Lihat koleksi lain atau kembali ke katalog utama toko."
          action={<Link href={base || "/"} className={buttonVariants({ variant: "outline" })}>Lihat semua produk</Link>}
        />
      ) : (
        <ProductGrid base={base} products={c.products} covers={covers} />
      )}
    </section>
  );
}
