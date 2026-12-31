import { BlogPage, blogMetadata } from "../../blog-page";

export async function generateMetadata({ params, searchParams }: PageProps<"/s/[store]/blog/kategori/[slug]">) {
  const { store, slug } = await params;
  return blogMetadata(store, slug, (await searchParams).page);
}

export default async function StoreBlogCategory({ params, searchParams }: PageProps<"/s/[store]/blog/kategori/[slug]">) {
  const { store, slug } = await params;
  return <BlogPage store={store} category={slug} rawPage={(await searchParams).page} />;
}
