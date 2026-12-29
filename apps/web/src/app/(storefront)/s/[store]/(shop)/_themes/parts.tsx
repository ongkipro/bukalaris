import { Stars } from "@/components/review";
import { buttonVariants } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import { cardFlashPrices, collectionCovers, coverImages, DomainError, type HomePart, latestReviews, listPublishedProductPage, productRatings, storefrontBanner, storefrontPromotions, storeImage, type StorefrontScope } from "@bukalaris/db";
import { TicketPercentIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { GRID_PAGE, gridHref, gridMore, type homeGrid, type ThemeView } from "../_lib";
import { afterFlash, flashProducts, FlashStrip, fullRow } from "../_components/flash-strip";
import { Hero } from "../_components/hero";
import { EmptyState, GridNotice, GridPager, ProductGrid } from "../_components/product-grid";
import { StoreImage } from "../_components/store-image";

// D-116: what a home page is made of. Each part answers nothing when it has nothing to show, so a page never has an empty heading. The ones here are
// drawn alike in every theme; a theme's own file (`etalase.tsx`, `minimalis.tsx`, `galeri.tsx`) gives those it draws its own way.

type Page = Awaited<ReturnType<typeof homeGrid>>;
type HomeCollection = { id: number; slug: string; title: string };
/** Products of the chosen collection: two whole rows of a wide page. */
const PICKS = { "3": 6, "4": 8, "5": 10 } as const;

export const cardRatings = (scope: StorefrontScope, { look }: ThemeView, ids: number[]) => (look.rating ? productRatings(scope, ids) : undefined);

/** Reads what the shown parts draw, and nothing for the others. A later page of the list carries the list alone. */
export async function homeData(scope: StorefrontScope, page: Page, view: ThemeView, collections: HomeCollection[]) {
  const { look, content } = view;
  const shown = page.cursor ? [] : look.parts;
  const has = (part: HomePart) => shown.includes(part);
  const chosen = has("pilihan") ? collections.find((c) => c.id === content.featured) : undefined;
  const [promo, picked] = await Promise.all([
    has("voucher") || has("flash") ? storefrontPromotions(scope) : null,
    chosen && listPublishedProductPage(scope, { collection: chosen.slug, limit: PICKS[look.wide] }, "default").catch((err: unknown) => {
      if (err instanceof DomainError && err.code === "not_found") return undefined; // unpublished while the page loads
      throw err;
    }),
  ]);
  const flashes = has("flash") ? flashProducts(promo?.flashes ?? []) : [];
  const picks = chosen && picked && picked.products.length > 0 ? { ...chosen, products: picked.products } : null;
  const ids = [...new Set([...page.products, ...(picks?.products ?? [])].map((p) => p.id))];
  const { title, text, mediaId } = content.story;
  const [covers, flash, ratings, banner, collectionPhotos, storyPhoto, reviews] = await Promise.all([
    coverImages(scope, [...new Set([...ids, ...flashes.map((f) => f.productId)])]),
    cardFlashPrices(scope, ids),
    cardRatings(scope, view, ids),
    has("banner") ? storefrontBanner(scope) : null,
    has("koleksi") && collections.length > 0 ? collectionCovers(scope) : null,
    has("cerita") && mediaId !== null ? storeImage(scope, mediaId) : null,
    has("ulasan") ? latestReviews(scope) : [],
  ]);
  const story = has("cerita") && (title || text || storyPhoto) ? { title, text, image: storyPhoto } : null;
  // Whether pictures stand above the list of all products: its photos then start below the first screen and do not compete with them.
  const pictures: Partial<Record<HomePart, boolean>> = { banner: banner !== null, flash: flashes.length > 0, pilihan: picks !== null, koleksi: collectionPhotos !== null, cerita: story?.image != null };
  const below = shown.slice(0, shown.indexOf("produk")).some((part) => pictures[part]);
  return { covers, flash, ratings, banner, flashes, vouchers: has("voucher") ? (promo?.vouchers ?? []) : [], picks, collectionPhotos, story, reviews, below };
}

export type HomeProps = {
  base: string;
  storeName: string;
  description: string;
  /** Where an image is served when not under `base` (the seller's preview); null is an image of the store's own library. */
  imageBase?: (productId: number | null) => string;
  collections: HomeCollection[];
  page: Page;
  data: Awaited<ReturnType<typeof homeData>>;
  view: ThemeView;
};
export type HomePartView = (props: HomeProps) => ReactNode;
export type HomeParts = Partial<Record<HomePart, HomePartView>>;

/** Heading of a part, with the way to all of it where there is more than the part shows. */
export function PartHead({ id, title, more }: { id: string; title: string; more?: { href: string; of: string } }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="sf-part-title min-w-0 scroll-mt-28 text-lg font-semibold tracking-tight wrap-anywhere @3xl:text-xl">{title}</h2>
      {more && <Link href={more.href} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-sm font-medium underline-offset-4 hover:underline @3xl:my-0 @3xl:min-h-7">Lihat semua<span className="sr-only"> {more.of}</span></Link>}
    </div>
  );
}

/** Heading and count of the list of all products; `quiet` keeps the heading for readers where chips or tabs over the list already name it. */
export function ProductsHead({ page, title = "Produk", quiet = false }: { page: Page; title?: string; quiet?: boolean }) {
  const Heading = page.cursor ? "h1" : "h2";
  return (
    <div className={quiet && !page.cursor ? "sr-only" : "flex items-baseline justify-between gap-4"}>
      <Heading id="produk" className="sf-part-title scroll-mt-28 text-lg font-semibold tracking-tight @3xl:text-xl">{title}</Heading>
      {/* Keyset pages know no total: the first page says "24+" like the bounded search, later pages say nothing. */}
      {!page.cursor && page.products.length > 0 && <p className="text-sm tabular-nums text-muted-foreground">{page.products.length}{page.nextCursor ? "+" : ""} produk</p>}
    </div>
  );
}

/** The list of all products with its notices and pager, without a heading. */
export function ProductList({ base, page, data: { covers, flash, ratings, flashes, below }, view, imageBase }: HomeProps) {
  const whole = page.nextCursor !== null || page.shown > GRID_PAGE || view.look.photo === "asli";
  // A wall is ordered page by page, so "Muat lagi" leaves the cards already shown where they are.
  const step = view.look.photo === "asli" ? GRID_PAGE : page.products.length || 1;
  const pages = Array.from({ length: Math.ceil(page.products.length / step) }, (_, i) => page.products.slice(i * step, (i + 1) * step));
  const products = flashes.length > 0 ? pages.flatMap((list) => afterFlash(list, flashes.slice(0, 6), fullRow(view.look), whole)) : page.products;
  return (
    <>
      <GridNotice text={page.notice} />
      {products.length === 0 ? (
        <EmptyState title="Belum ada produk yang dijual." hint="Toko ini sedang menyiapkan katalognya." />
      ) : (
        <ProductGrid base={base} products={products} covers={covers} flash={flash} ratings={ratings} view={view} imageBase={imageBase} priorityCount={below ? 0 : 4} />
      )}
      <GridPager page={{ ...page, products }} more={gridMore(page.shown)} href={(cursor, shown) => gridHref(base || "/", "default", cursor, shown)} />
      {products.length < page.products.length && (
        <Link href={`${gridHref(base || "/", "default", null, GRID_PAGE * 2)}#produk`} className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 min-w-44 justify-self-center" })}>
          Lihat semua {page.products.length} produk
        </Link>
      )}
    </>
  );
}

const Products: HomePartView = (props) => (
  <section aria-labelledby="produk" className="grid min-w-0 gap-5 @3xl:gap-6">
    <ProductsHead page={props.page} />
    <ProductList {...props} />
  </section>
);

/** The promo picture of `/seller/promotions`. As the first part of a phone's page it starts right under the header. */
const Banner: HomePartView = ({ base, data: { banner }, imageBase, view }) =>
  banner && <Hero {...banner} base={base} imageBase={imageBase?.(banner.productId)} as="h2" linked className={view.look.parts[0] === "banner" ? "-mt-(--sf-main-pt) @2xl:mt-0" : ""} />;

const Flash: HomePartView = ({ base, data: { flashes, covers }, imageBase }) => flashes.length > 0 && <FlashStrip base={base} items={flashes} covers={covers} imageBase={imageBase} />;

type Voucher = NonNullable<Awaited<ReturnType<typeof storefrontPromotions>>>["vouchers"][number];
const voucherTitle = (v: Voucher) =>
  v.kind === "free_shipping" ? "Gratis ongkir" : v.kind === "fixed" ? `Potongan ${rupiah(v.value)}` : `Diskon ${(v.value / 100).toLocaleString("id-ID")}%${v.maxDiscountIdr ? ` hingga ${rupiah(v.maxDiscountIdr)}` : ""}`;
/** The limits a buyer has to know first; the code and the end date are on the promo page. */
const voucherTerms = (v: Voucher) => [v.minPurchaseIdr > 0 ? `min. ${rupiah(v.minPurchaseIdr)}` : "tanpa minimum", v.scope === "all" ? "" : "produk tertentu"].filter(Boolean).join(", ");

/** The public vouchers as one line of text that opens the promo page; it scrolls sideways when they do not fit. */
const Vouchers: HomePartView = ({ base, data: { vouchers } }) =>
  vouchers.length > 0 && (
    <section aria-labelledby="sf-vouchers" data-testid="home-vouchers" className="-my-3 min-w-0">
      <h2 id="sf-vouchers" className="sr-only">Voucher toko</h2>
      <ul className="relative -mx-(--sf-gutter) flex gap-8 overflow-x-auto px-(--sf-gutter) text-sm tabular-nums [scrollbar-width:none] @2xl:mx-0 @2xl:px-0">
        {vouchers.slice(0, 8).map((v) => (
          <li key={v.code} className={vouchers.length === 1 ? "min-w-0" : "shrink-0"}>
            <Link href={`${base}/promo`} className="group flex min-h-11 items-center gap-2 -outline-offset-2!">
              <TicketPercentIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="underline-offset-4 group-hover:underline"><span className="font-semibold">{voucherTitle(v)}</span>, {voucherTerms(v)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

/** The collection the seller chose, in the seller's own order. */
const Picks: HomePartView = ({ base, data: { picks, covers, flash, ratings }, view, imageBase }) =>
  picks && (
    <section aria-labelledby="pilihan" data-testid="home-picks" className="grid min-w-0 gap-5 @3xl:gap-6">
      <PartHead id="pilihan" title={picks.title} more={{ href: `${base}/collections/${picks.slug}`, of: picks.title }} />
      <ProductGrid base={base} products={picks.products} covers={covers} flash={flash} ratings={ratings} view={view} imageBase={imageBase} priorityCount={view.look.parts[0] === "pilihan" ? 4 : 0} />
    </section>
  );

/** A picture of the store beside a few words of the seller. */
const Story: HomePartView = ({ base, data: { story }, imageBase }) =>
  story && (
    <section aria-label={story.title || "Cerita toko"} data-testid="home-story" className={`sf-story grid items-center gap-5 ${story.image ? "@3xl:grid-cols-2 @3xl:gap-12" : ""}`}>
      {story.image && <StoreImage base={imageBase?.(null) ?? base} image={story.image} sizes="(min-width: 1152px) 528px, (min-width: 816px) 50vw, 100vw" className="aspect-[4/3] w-full rounded-lg" />}
      <div className="grid gap-3">
        {story.title && <h2 className="sf-part-title text-lg font-semibold tracking-tight text-balance wrap-anywhere @3xl:text-xl">{story.title}</h2>}
        {story.text && <p className="max-w-prose text-sm leading-relaxed text-pretty wrap-anywhere whitespace-pre-line text-muted-foreground @3xl:text-base">{story.text}</p>}
      </div>
    </section>
  );

/** The newest reviews of the store, each with the product it is about (D-93: whatever their rating). */
const Reviews: HomePartView = ({ base, data: { reviews } }) =>
  reviews.length > 0 && (
    <section aria-labelledby="ulasan-toko" data-testid="home-reviews" className="grid min-w-0 gap-5 @3xl:gap-6">
      <PartHead id="ulasan-toko" title="Ulasan pembeli" />
      <ul className="relative -mx-(--sf-gutter) flex snap-x scroll-px-(--sf-gutter) gap-(--sf-gap-x) overflow-x-auto px-(--sf-gutter) [scrollbar-width:none] @3xl:mx-0 @3xl:grid @3xl:grid-cols-3 @3xl:overflow-visible @3xl:px-0">
        {reviews.map((r) => (
          <li key={r.id} className={`grid shrink-0 snap-start content-start gap-2 rounded-lg border border-border p-4 text-sm ${reviews.length === 1 ? "w-full" : "w-[82%] @2xl:w-[46%]"} @3xl:w-auto`}>
            <Stars rating={r.rating} bare />
            <p className="line-clamp-5 leading-relaxed text-pretty wrap-anywhere">{r.body}</p>
            <p className="text-muted-foreground">
              {r.buyerName ?? "Pembeli"}, <Link href={`${base}/products/${r.productSlug}`} className="font-medium wrap-anywhere text-foreground underline-offset-4 hover:underline">{r.productTitle}</Link>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );

export const SHARED: HomeParts = { banner: Banner, voucher: Vouchers, flash: Flash, pilihan: Picks, cerita: Story, ulasan: Reviews, produk: Products };
