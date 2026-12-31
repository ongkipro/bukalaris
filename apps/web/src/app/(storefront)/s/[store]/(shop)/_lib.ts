import "server-only";
import { logoUrl, mediaUrl } from "@/lib/media";
import { cartCookie, storefrontHome, storeOr404 } from "@/lib/storefront";
import { automaticMenus, type Cover, DomainError, getCart, getStorefrontStore, hasPublishedPosts, isFiltered, listPublishedCollections, listPublishedPages, listPublishedProductPage, type Look, mediaWidths, type ProductFilter, promoHubTitle, publishedMenus, type ProductSort, type StorefrontScope, type Template, type ThemeContent } from "@bukalaris/db";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ZodError } from "zod";

export const storeProfile = cache(async (slug: string) => getStorefrontStore((await storeOr404(slug)).scope));

/** Store shell data for /s/[store]: scope, link base, profile (theme) and navigation: the menus the seller edited, otherwise what is published (T-170). */
export const storeShell = cache(async (slug: string) => {
  const { scope, base } = await storeOr404(slug);
  const [profile, collections, pages, promo, own, blog] = await Promise.all([
    storeProfile(slug),
    listPublishedCollections(scope),
    listPublishedPages(scope),
    promoHubTitle(scope),
    publishedMenus(scope),
    hasPublishedPosts(scope),
  ]);
  const automatic = automaticMenus({ promo, blog, collections, pages });
  return { scope, base, profile, collections, promo: promo !== null, menus: { header: own.header ?? automatic.header, footer: own.footer ?? automatic.footer } };
});

/** The buyer's cart in this store, read once per request: the header's count and the cart page share it. */
export const storeCart = cache(async (slug: string) => {
  const { scope } = await storeShell(slug);
  return getCart(scope, (await cookies()).get(cartCookie(scope.storeId))?.value);
});

/** D-116: the theme a page is drawn in. The store profile is one; the seller's preview passes a draft that is not saved. */
export type ThemeView = { template: Template; look: Look; content: ThemeContent };

/**
 * D-116: the theme, the layout and the seller's choices as attributes of the `.sf` element. globals.css and the themes' own sheets read them, so a page
 * does not have to know them. T-136 (D-69): the neutral accent `ink` sets none, so its tokens stay exactly the buyer tokens of D-65.
 */
export const themeAttrs = ({ template, theme, accent, look }: { template: Template; theme: string; accent: string; look: Look }) => ({
  "data-theme": theme,
  "data-template": template,
  "data-store-accent": accent === "ink" ? undefined : accent,
  "data-heading": look.heading,
  "data-corner": look.corner,
  "data-ground": look.ground,
  "data-photo": look.photo,
  "data-wide": look.wide,
  "data-phone": look.phone,
  "data-logo": look.logo,
});

/** wa.me deep link for a normalized Indonesian number (62…). On a product page the question names the product and its address. */
export const waLink = (number: string, storeName: string, product?: { title: string; url: string }) =>
  `https://wa.me/${number}?text=${encodeURIComponent(`Halo ${storeName}, saya mau tanya ${product ? `${product.title}\n${product.url}` : "produk."}`)}`;

/** The browser tab's icon: the store's logo. Without one the browser asks for `/favicon.ico` (`public/`), as on every other page. */
export async function storeIcon(store: string): Promise<Pick<Metadata, "icons">> {
  const [{ base }, { logo }] = await Promise.all([storeOr404(store), storeProfile(store)]);
  return logo ? { icons: { icon: logoUrl(base, logo) } } : {};
}

/**
 * Title, description, canonical and share preview of a public store page (C09). `path` is the page below the store's base. Every address comes from the
 * store's configured origin (`storefrontHome`), never from the request host. Without a picture of its own a page shows the logo, and without a logo none.
 */
export async function shareMeta(store: string, page: { title: string; path: string; description?: string | null; image?: Cover | null }): Promise<Metadata> {
  const [{ scope }, profile] = await Promise.all([storeOr404(store), storeProfile(store)]);
  const base = await storefrontHome(scope.storeSlug);
  const url = base + page.path;
  const line = (text?: string | null) => text?.trim().replace(/\s+/g, " ").slice(0, 160);
  const description = line(page.description);
  const picture = page.image ? { ...page.image, url: mediaUrl(base, page.image.id) } : profile.logo && { ...profile.logo, url: logoUrl(base, profile.logo), alt: scope.storeName };
  // The address without `?w=` serves the JPEG at the widest stored width.
  const width = picture ? Math.max(...mediaWidths(picture.width)) : 0;
  return {
    title: page.title,
    ...(description && { description }),
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      locale: "id_ID",
      siteName: scope.storeName,
      title: page.title,
      description: description || line(profile.description) || `Belanja di ${scope.storeName}.`,
      url,
      ...(picture && { images: [{ url: picture.url, width, height: Math.round((picture.height * width) / picture.width), alt: picture.alt || page.title }] }),
    },
  };
}

/** A Markdown-lite text without its signs and link targets, for a description or a card. */
export const plainText = (body: string) => body.replace(/\]\([^)]*\)|^\s*(?:#+|[-*]|\d+\.)\s+|\*\*|\[/gm, "").replace(/\s+/g, " ").trim();

/** Grid page size (D-51): whole rows at 2, 3 and 4 columns, like the search bound, and inside D-47's `limit` 1..100. */
export const GRID_PAGE = 24;

/** D-91: a grid grows by whole pages in place, up to this many products; after that the next page is a page of its own. */
export const GRID_MAX = GRID_PAGE * 4;
/** `?tampil=` as the grids read it: a whole number of pages up to `GRID_MAX`; anything else is one page. */
export function gridShown(v: string | string[] | undefined) {
  const n = typeof v === "string" && /^[1-9][0-9]{1,2}$/.test(v) ? Number(v) : GRID_PAGE;
  return n % GRID_PAGE === 0 && n <= GRID_MAX ? n : GRID_PAGE;
}
/** What "Muat lagi" asks for, or nothing once the grid is at its longest. */
export const gridMore = (shown: number) => (shown < GRID_MAX ? shown + GRID_PAGE : undefined);

/** `?cursor=` as the grid reads it: a repeated or empty value counts as none. */
export const gridCursor = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : undefined);

/**
 * One page of the home or collection grid (SF-01/SF-02, D-51). A cursor the service refuses (malformed, or issued for another
 * sort or collection) or one after which no product is left shows the first page with a notice instead of an error page: the
 * storefront's answer to what the Storefront API rejects with 400 `invalid_query`. A collection that is not published, also one
 * unpublished or renamed while the page loads, is a 404.
 */
async function productGridPage(scope: StorefrontScope, cursor: string | undefined, shown: number, list: { collection?: string; sort: ProductSort; filter?: ProductFilter }) {
  const load = (c?: string) =>
    listPublishedProductPage(scope, { collection: list.collection, cursor: c, limit: shown }, list.sort, list.filter).catch((err: unknown) => {
      if (err instanceof DomainError && err.code === "not_found") notFound();
      if (err instanceof ZodError && c) return null; // a refused cursor
      if (err instanceof ZodError) notFound(); // without a cursor only the collection slug of the URL can be invalid
      throw err;
    });
  const page = cursor ? await load(cursor) : null;
  if (page && page.products.length > 0) return { ...page, cursor, shown, notice: undefined };
  return { ...(await load())!, cursor: undefined, shown, notice: cursor ? "Tautan halaman ini sudah tidak berlaku, jadi daftar produk ditampilkan dari awal." : undefined };
}

/** The store home grid, newest products first (D-51); shared by `generateMetadata` and the page, so one query per request. */
export const homeGrid = cache(async (store: string, cursor: string | undefined, shown: number = GRID_PAGE) => productGridPage((await storeShell(store)).scope, cursor, shown, { sort: "newest" }));

/** A collection grid in its D-46 sort, narrowed by the buyer's filter; shared by `generateMetadata` and the page (plain arguments, so `cache` finds it again). */
export const collectionGrid = cache(async (store: string, slug: string, sort: ProductSort, cursor: string | undefined, shown: number, min?: number, max?: number, available?: boolean) => {
  const page = await productGridPage((await storeShell(store)).scope, cursor, shown, { collection: slug, sort, filter: { min, max, available } });
  if (page.collection?.slug !== slug) notFound(); // the service trims and lowercases a slug; the page answers its exact URL only
  return { ...page, collection: page.collection };
});

/** D-51 item 5: pages that repeat other content (a refused cursor's page one, a re-sorted collection) say noindex but keep their links followed. */
export const gridRobots = (noindex: boolean): Metadata["robots"] => (noindex ? { index: false, follow: true } : undefined);

/** The query values of a filter, as `toProductFilter` reads them. */
export const filterParams = (f: ProductFilter): Record<string, string> => ({ ...(f.min && { min: String(f.min) }), ...(f.max && { maks: String(f.max) }), ...(f.available && { tersedia: "1" }) });
/** A list of a handful of products needs no filter; one the buyer already narrowed keeps it. */
export const offersFilter = (page: { products: unknown[]; cursor?: string; nextCursor?: string | null }, filter: ProductFilter) =>
  isFiltered(filter) || page.products.length > 8 || Boolean(page.cursor || page.nextCursor);

/** Link to one grid page: the default sort and the first page stay out of the URL. */
export function gridHref(path: string, sort: ProductSort = "default", cursor?: string | null, shown?: number, filter: ProductFilter = {}, search?: string) {
  const q = new URLSearchParams(search === undefined ? {} : { q: search });
  if (sort !== "default") q.set("sort", sort);
  for (const [k, v] of Object.entries(filterParams(filter))) q.set(k, v);
  if (cursor) q.set("cursor", cursor);
  if (shown && shown > GRID_PAGE) q.set("tampil", String(shown));
  return q.size > 0 ? `${path}?${q}` : path;
}
