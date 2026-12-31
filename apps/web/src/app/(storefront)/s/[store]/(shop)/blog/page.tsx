import { BlogPage, blogMetadata } from "./blog-page";

export async function generateMetadata({ params, searchParams }: PageProps<"/s/[store]/blog">) {
  return blogMetadata((await params).store, undefined, (await searchParams).page);
}

export default async function StoreBlog({ params, searchParams }: PageProps<"/s/[store]/blog">) {
  return <BlogPage store={(await params).store} rawPage={(await searchParams).page} />;
}
