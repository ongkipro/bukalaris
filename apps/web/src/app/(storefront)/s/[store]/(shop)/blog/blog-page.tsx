import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { listPostCategories, listPublishedPosts, POSTS_PER_PAGE } from "@bukalaris/db";
import { cn } from "cn";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BreadcrumbJsonLd } from "../_components/breadcrumb-json-ld";
import { PostList } from "../_components/post-list";
import { shareMeta, storeShell } from "../_lib";

/** SF-14 (D-122): the blog, whole or one category. A blog without articles, a category without one and a page past the end are a 404. */
const load = cache(async (store: string, category: string | undefined, page: number) => {
  const { scope, base } = await storeShell(store);
  const [categories, { posts, total }] = await Promise.all([listPostCategories(scope), listPublishedPosts(scope, { page, ...(category !== undefined && { category }) })]);
  if (posts.length === 0) notFound();
  return { scope, base, categories, posts, total, current: categories.find((c) => c.slug === category) };
});
const pathOf = (category: string | undefined, page = 1) => `/blog${category === undefined ? "" : `/kategori/${category}`}${page > 1 ? `?page=${page}` : ""}`;

export async function blogMetadata(store: string, category: string | undefined, rawPage: unknown): Promise<Metadata> {
  const page = parsePage(rawPage);
  const { scope, posts, current } = await load(store, category, page);
  const name = current ? `${current.name} — Blog ${scope.storeName}` : `Blog ${scope.storeName}`;
  return shareMeta(store, {
    title: page > 1 ? `${name}, halaman ${page}` : name,
    path: pathOf(category, page),
    description: `${current ? `Artikel tentang ${current.name}` : "Artikel"} dari ${scope.storeName}: ${posts.slice(0, 3).map((p) => p.title).join(", ")}.`,
    image: posts.find((p) => p.cover)?.cover ?? null,
  });
}

const CHIP = "inline-flex min-h-11 items-center rounded-full border px-4 text-sm whitespace-nowrap transition-colors @3xl:min-h-9";

export async function BlogPage({ store, category, rawPage }: { store: string; category?: string; rawPage: unknown }) {
  const page = parsePage(rawPage);
  const { scope, base, categories, posts, total, current } = await load(store, category, page);
  const chips = [{ slug: undefined, name: "Semua" }, ...categories];
  return (
    <section className="grid gap-6 @3xl:gap-8">
      <BreadcrumbJsonLd scope={scope} steps={[{ name: "Blog", path: "/blog" }, ...(current ? [{ name: current.name, path: pathOf(current.slug) }] : [])]} />
      <h1 className="text-2xl font-semibold tracking-tight text-balance break-words @3xl:text-[1.75rem]">{current?.name ?? "Blog"}</h1>
      {categories.length > 0 && (
        <nav aria-label="Kategori blog">
          <ul className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <li key={c.slug ?? ""}>
                <Link href={`${base}${pathOf(c.slug)}`} aria-current={c.slug === category ? "page" : undefined} className={cn(CHIP, c.slug === category ? "border-foreground bg-foreground text-background" : "border-input hover:bg-muted")}>{c.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <PostList base={base} posts={posts} priority />
      <Pager page={page} pages={Math.ceil(total / POSTS_PER_PAGE)} total={total} size={POSTS_PER_PAGE} noun="artikel" href={(n) => `${base}${pathOf(category, n)}`} />
    </section>
  );
}
