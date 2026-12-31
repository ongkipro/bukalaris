import { mediaUrl } from "@/lib/media";
import { storefrontHome } from "@/lib/storefront";
import { getPublishedPost, listPublishedPosts } from "@bukalaris/db";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BreadcrumbJsonLd } from "../../_components/breadcrumb-json-ld";
import { MarkdownLite } from "../../_components/markdown-lite";
import { PostFacts, PostList } from "../../_components/post-list";
import { StoreImage } from "../../_components/store-image";
import { plainText, shareMeta, storeShell } from "../../_lib";

const load = cache(async (store: string, slug: string) => {
  const { scope, base } = await storeShell(store);
  const post = await getPublishedPost(scope, slug);
  if (!post) notFound();
  return { scope, base, post };
});

export async function generateMetadata({ params }: PageProps<"/s/[store]/blog/[slug]">): Promise<Metadata> {
  const { store, slug } = await params;
  const { scope, post } = await load(store, slug);
  return shareMeta(store, { title: `${post.title} — ${scope.storeName}`, path: `/blog/${post.slug}`, description: plainText(post.start), image: post.cover });
}

/** SF-15 (D-122): one article. */
export default async function StoreArticle({ params }: PageProps<"/s/[store]/blog/[slug]">) {
  const { store, slug } = await params;
  const { scope, base, post } = await load(store, slug);
  const [{ posts: others }, home] = await Promise.all([listPublishedPosts(scope, { limit: 3, except: post.id }), storefrontHome(scope.storeSlug)]);
  const maker = { "@type": "Organization", name: scope.storeName, url: home };
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: plainText(post.start).slice(0, 160),
    mainEntityOfPage: `${home}/blog/${post.slug}`,
    inLanguage: "id-ID",
    datePublished: post.firstPublishedAt.toISOString(),
    dateModified: post.publishedAt.toISOString(),
    author: maker,
    publisher: maker,
    ...(post.category && { articleSection: post.category }),
    ...(post.cover && { image: mediaUrl(home, post.cover.id) }),
  };
  return (
    <div className="grid gap-12">
      <article className="sf-prose-page grid w-full max-w-prose gap-5 @3xl:gap-6">
        <BreadcrumbJsonLd scope={scope} steps={[{ name: "Blog", path: "/blog" }, { name: post.title, path: `/blog/${post.slug}` }]} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <nav aria-label="Jalur halaman" className="text-sm text-muted-foreground">
          <Link href={`${base}/blog`} className="-my-1.5 inline-flex min-h-11 items-center gap-1 rounded-sm py-1 transition-colors hover:text-foreground @3xl:my-0 @3xl:min-h-8">
            <ChevronLeftIcon className="size-4" aria-hidden />
            Blog
          </Link>
        </nav>
        <header className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance break-words @3xl:text-[1.75rem]">{post.title}</h1>
          <PostFacts base={base} post={post} />
        </header>
        {post.cover && <StoreImage base={base} image={post.cover} sizes="(min-width: 700px) 65ch, 100vw" priority className="h-auto w-full rounded-lg bg-muted" />}
        <MarkdownLite body={post.body} />
      </article>
      {others.length > 0 && (
        <section aria-labelledby="artikel-lain" className="grid gap-5">
          <h2 id="artikel-lain" className="text-lg font-semibold tracking-tight @3xl:text-xl">Artikel lain</h2>
          <PostList base={base} posts={others} level="h3" />
        </section>
      )}
    </div>
  );
}
