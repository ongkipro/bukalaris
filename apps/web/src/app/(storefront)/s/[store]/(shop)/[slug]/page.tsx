import { getPublishedPage } from "@bukalaris/db";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BreadcrumbJsonLd } from "../_components/breadcrumb-json-ld";
import { MarkdownLite } from "../_components/markdown-lite";
import { plainText, shareMeta, storeShell } from "../_lib";

export async function generateMetadata({ params }: PageProps<"/s/[store]/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope } = await storeShell(store);
  const p = await getPublishedPage(scope, slug);
  if (!p) return { title: scope.storeName };
  return shareMeta(store, { title: `${p.title} — ${scope.storeName}`, path: `/${p.slug}`, description: plainText(p.body) });
}

/** SF-05: a page of the store stands at its root (D-122); the words of the other addresses are reserved (`RESERVED_ROUTE_ROOTS`). */
export default async function CmsPage({ params }: PageProps<"/s/[store]/[slug]">) {
  const { store, slug } = await params;
  const { scope, base } = await storeShell(store);
  const p = await getPublishedPage(scope, slug);
  if (!p) notFound();
  return (
    <article className="sf-prose-page grid w-full max-w-prose gap-5 @3xl:gap-6">
      <BreadcrumbJsonLd scope={scope} steps={[{ name: p.title, path: `/${p.slug}` }]} />
      <nav aria-label="Jalur halaman" className="text-sm text-muted-foreground">
        <Link href={base || "/"} className="-my-1.5 inline-flex min-h-11 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground @3xl:my-0 @3xl:min-h-8">
          <ChevronLeftIcon className="size-4" aria-hidden />
          Beranda
        </Link>
      </nav>
      <h1 className="text-2xl font-semibold tracking-tight text-balance break-words @3xl:text-[1.75rem]">{p.title}</h1>
      <MarkdownLite body={p.body} />
    </article>
  );
}
