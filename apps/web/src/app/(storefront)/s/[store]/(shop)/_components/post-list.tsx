import { tanggalSaja } from "@/lib/format";
import { slugifyTitle, type listPublishedPosts } from "@bukalaris/db";
import Link from "next/link";
import { plainText } from "../_lib";
import { StoreImage } from "./store-image";

const categorySlug = (name: string) => slugifyTitle(name)!;
export type PostCard = Awaited<ReturnType<typeof listPublishedPosts>>["posts"][number];

/** An article's day, and its category as a link. */
export const PostFacts = ({ base, post, link = true }: { base: string; post: Pick<PostCard, "firstPublishedAt" | "category">; link?: boolean }) => (
  <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
    <time dateTime={post.firstPublishedAt.toISOString()}>{tanggalSaja(post.firstPublishedAt)}</time>
    {post.category && <><span aria-hidden>·</span>{link ? <Link href={`${base}/blog/kategori/${categorySlug(post.category)}`} className="inline-flex min-h-6 items-center underline-offset-4 hover:text-foreground hover:underline">{post.category}</Link> : <span>{post.category}</span>}</>}
  </p>
);

/** Articles as cards: picture, title, day and first words. One without a cover starts with its title. `level`: the heading above them is one higher. */
export function PostList({ base, posts, level: Title = "h2", priority = false }: { base: string; posts: PostCard[]; level?: "h2" | "h3"; priority?: boolean }) {
  return (
    <ul className="grid gap-x-5 gap-y-8 @xl:grid-cols-2 @5xl:grid-cols-3">
      {posts.map((p, i) => (
        <li key={p.id} data-testid="post-card">
          <Link href={`${base}/blog/${p.slug}`} className="group grid gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {p.cover && (
              <div className="overflow-hidden rounded-lg bg-muted">
                <StoreImage base={base} image={p.cover} sizes="(min-width: 1152px) 360px, (min-width: 576px) 50vw, 100vw" priority={priority && i === 0} className="aspect-[3/2] w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]" />
              </div>
            )}
            <div className="grid gap-1.5">
              <PostFacts base={base} post={p} link={false} />
              <Title className="text-lg leading-snug font-semibold tracking-tight text-balance break-words decoration-primary group-hover:underline">{p.title}</Title>
              <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{plainText(p.start)}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
