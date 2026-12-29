import { buttonVariants } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import { cardFlashPrices, coverImages, productRatings, storefrontBanner, storefrontPromotions, type StorefrontScope, type Template } from "@bukalaris/db";
import { TicketPercentIcon } from "lucide-react";
import Link from "next/link";
import { GRID_PAGE, gridHref, gridMore, type homeGrid } from "../_lib";
import { afterFlash, flashProducts, FlashStrip } from "./flash-strip";
import { collectionPill, EmptyState, GridNotice, GridPager, ProductGrid } from "./product-grid";
import { Hero } from "./hero";
import { SearchForm } from "./search-form";
import { LinkTabs } from "./sort-form";
import { StoreImage } from "./store-image";

type Page = Awaited<ReturnType<typeof homeGrid>>;
type Promo = NonNullable<Awaited<ReturnType<typeof storefrontPromotions>>>;

/** What SF-01 draws beside its product list, for the home page and the seller theme preview. Offers belong to the first page; ratings and offers to Etalase. */
export async function homeData(scope: StorefrontScope, page: Page, template: Template) {
  const first = !page.cursor;
  const etalase = template === "etalase";
  const promo = first && etalase ? await storefrontPromotions(scope) : null;
  const ids = page.products.map((p) => p.id);
  const [covers, flash, banner, ratings] = await Promise.all([
    coverImages(scope, [...new Set([...ids, ...(promo?.flashes.map((f) => f.productId) ?? [])])]),
    cardFlashPrices(scope, ids),
    first ? storefrontBanner(scope) : null,
    etalase ? productRatings(scope, ids) : undefined,
  ]);
  return { covers, flash, banner, promo, ratings };
}

type HomeProps = {
  base: string;
  storeName: string;
  imageBase?: (productId: number | null) => string;
  description: string;
  collections: { id: number; slug: string; title: string }[];
  page: Page;
  data: Awaited<ReturnType<typeof homeData>>;
  template: Template;
};

/**
 * SF-01 body, shared by the home page and the seller theme preview (D-56). On the first page the store name (or Butik's promo banner) is the
 * h1 and "Produk" is a section under it; on later pages "Produk" is the h1.
 */
export function HomeView(props: HomeProps) {
  return props.template === "butik" ? <ButikHome {...props} /> : <EtalaseHome {...props} />;
}

function Products({ base, page, data: { covers, flash, ratings, banner, promo }, template, imageBase }: HomeProps) {
  // Under Etalase's offers the grid starts below the first screen, so its photos do not compete with the banner.
  const below = template === "etalase" && Boolean(banner || promo?.flashes.length);
  return (
    <>
      <GridNotice text={page.notice} />
      {page.products.length === 0 ? (
        <EmptyState title="Belum ada produk yang dijual." hint="Toko ini sedang menyiapkan katalognya." />
      ) : (
        <ProductGrid base={base} products={page.products} covers={covers} flash={flash} ratings={ratings} template={template} imageBase={imageBase} priorityCount={below ? 0 : 4} />
      )}
      <GridPager page={page} more={gridMore(page.shown)} href={(cursor, shown) => gridHref(base || "/", "default", cursor, shown)} />
    </>
  );
}

/** Keyset pages know no total: the first page says "24+" like the bounded search, later pages say nothing. */
function ProductCount({ page }: { page: Page }) {
  if (page.cursor || page.products.length === 0) return null;
  return <p className="text-sm tabular-nums text-muted-foreground">{page.products.length}{page.nextCursor ? "+" : ""} produk</p>;
}

// ── Etalase ────────────────────────────────────────────────────────────────────────────

/** T-178 (D-93): offers first, then the collections as tabs over the grid. Every part without real content is left out; the header names the store. */
function EtalaseHome(props: HomeProps) {
  const { base, storeName, collections, page, data, imageBase } = props;
  const { banner, promo, covers } = data;
  const first = !page.cursor;
  const flashes = flashProducts(promo?.flashes ?? []);
  const vouchers = promo?.vouchers ?? [];
  const tabs = collections.length > 0;
  const ListHeading = first ? "h2" : "h1";
  const products = first && flashes.length > 0 ? afterFlash(page.products, flashes.slice(0, 6), Boolean(page.nextCursor) || page.shown > GRID_PAGE) : page.products;
  return (
    <div data-home className="grid grid-cols-[minmax(0,1fr)] gap-(--sf-section)">
      {first && (
        <>
          <h1 className="sr-only">{storeName}</h1>
          {banner && <Hero {...banner} base={base} imageBase={imageBase?.(banner.productId)} as="h2" linked className="-mt-(--sf-main-pt) @2xl:mt-0" />}
          {vouchers.length > 0 && <Vouchers base={base} vouchers={vouchers} />}
          {flashes.length > 0 && <FlashStrip base={base} items={flashes} covers={covers} imageBase={imageBase} />}
        </>
      )}
      <section aria-labelledby="produk" className="grid min-w-0 gap-5 @3xl:gap-6">
        <div className={tabs && first ? "sr-only" : "flex items-baseline justify-between gap-4"}>
          <ListHeading id="produk" className="scroll-mt-28 text-lg font-semibold tracking-tight @3xl:text-xl">Produk</ListHeading>
          <ProductCount page={page} />
        </div>
        {tabs && (
          <LinkTabs
            label="Koleksi"
            items={[{ href: `${base || "/"}#produk`, label: "Semua", current: true }, ...collections.map((c) => ({ href: `${base}/collections/${c.slug}`, label: c.title }))]}
          />
        )}
        <Products {...props} page={{ ...page, products }} />
        {products.length < page.products.length && (
          <Link href={`${gridHref(base || "/", "default", null, GRID_PAGE * 2)}#produk`} className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 min-w-44 justify-self-center" })}>
            Lihat semua {page.products.length} produk
          </Link>
        )}
      </section>
    </div>
  );
}

const voucherTitle = (v: Promo["vouchers"][number]) =>
  v.kind === "free_shipping" ? "Gratis ongkir" : v.kind === "fixed" ? `Potongan ${rupiah(v.value)}` : `Diskon ${(v.value / 100).toLocaleString("id-ID")}%${v.maxDiscountIdr ? ` hingga ${rupiah(v.maxDiscountIdr)}` : ""}`;
/** The limits a buyer has to know first; the code and the end date are on the promo page. */
const voucherTerms = (v: Promo["vouchers"][number]) =>
  [
    v.minPurchaseIdr > 0 ? `min. ${rupiah(v.minPurchaseIdr)}` : "tanpa minimum",
    v.scope === "all" ? "" : "produk tertentu",
  ].filter(Boolean).join(", ");

/** The public vouchers as one line of text that opens the promo page; it scrolls sideways when they do not fit. */
function Vouchers({ base, vouchers }: { base: string; vouchers: Promo["vouchers"] }) {
  const one = vouchers.length === 1;
  return (
    <section aria-labelledby="sf-vouchers" data-testid="home-vouchers" className="-my-3 min-w-0">
      <h2 id="sf-vouchers" className="sr-only">Voucher toko</h2>
      <ul className="relative -mx-(--sf-gutter) flex gap-8 overflow-x-auto px-(--sf-gutter) text-sm tabular-nums [scrollbar-width:none] @2xl:mx-0 @2xl:px-0">
        {vouchers.slice(0, 8).map((v) => (
          <li key={v.code} className={one ? "min-w-0" : "shrink-0"}>
            <Link href={`${base}/promo`} className="group flex min-h-11 items-center gap-2 -outline-offset-2!">
              <TicketPercentIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="underline-offset-4 group-hover:underline"><span className="font-semibold">{voucherTitle(v)}</span>, {voucherTerms(v)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Butik ──────────────────────────────────────────────────────────────────────────────

function ButikHome(props: HomeProps) {
  const { base, storeName, description, collections, page, data: { banner }, imageBase } = props;
  const ListHeading = page.cursor ? "h1" : "h2";
  return (
    <div className="sf-home grid gap-6 @2xl:gap-8">
      {!page.cursor && (banner ? (
        <section aria-labelledby="sf-banner-title" data-testid="butik-banner" className="sf-banner grid gap-5 text-center @2xl:gap-6">
          <div className="overflow-hidden rounded-sm bg-muted">
            <StoreImage
              base={imageBase?.(banner.productId) ?? base}
              image={banner.image}
              sizes="(min-width: 1152px) 1104px, 100vw"
              priority
              className="aspect-[16/9] w-full @2xl:aspect-[21/9]"
            />
          </div>
          <div className="mx-auto grid max-w-2xl justify-items-center gap-2.5">
            <h1 id="sf-banner-title" className="text-3xl font-normal tracking-tight text-balance break-words @2xl:text-5xl">
              {banner.title}
            </h1>
            {banner.subtitle && (
              <p className="max-w-prose text-sm leading-relaxed text-pretty break-words text-muted-foreground @2xl:text-base">
                {banner.subtitle}
              </p>
            )}
            {banner.ctaLabel && banner.ctaHref && (
              <Link href={`${base}${banner.ctaHref}`} className={buttonVariants({ size: "lg", className: "mt-1 h-11 px-6" })}>
                {banner.ctaLabel}
              </Link>
            )}
          </div>
        </section>
      ) : (
        <div className="sf-hero grid gap-1">
          <h1 className="sf-hero-title text-2xl font-semibold tracking-tight text-balance break-words @2xl:text-3xl">{storeName}</h1>
          {description && <p className="sf-hero-desc max-w-prose text-sm leading-relaxed text-pretty break-words text-muted-foreground @2xl:text-base">{description}</p>}
        </div>
      ))}
      <SearchForm id="sf-search-home" base={base} className="sf-search-inline" />
      {collections.length > 0 && (
        <section aria-labelledby="koleksi" className="sf-collections grid gap-2.5">
          <h2 id="koleksi" className="sf-collections-heading text-lg font-semibold tracking-tight @2xl:text-xl">Koleksi</h2>
          <ul className="sf-collections-list -mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] @2xl:mx-0 @2xl:flex-wrap @2xl:px-0">
            {collections.map((c) => (
              <li key={c.id} className="sf-collections-item shrink-0">
                <Link href={`${base}/collections/${c.slug}`} className={`sf-collection-link ${collectionPill}`}>
                  {c.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="produk" className="grid gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <ListHeading id="produk" className="sf-section-heading scroll-mt-28 text-lg font-semibold tracking-tight @2xl:text-2xl">Produk</ListHeading>
          <ProductCount page={page} />
        </div>
        <Products {...props} />
      </section>
    </div>
  );
}
