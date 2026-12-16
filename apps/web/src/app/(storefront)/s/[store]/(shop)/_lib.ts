import "server-only";
import { storeOr404 } from "@/lib/storefront";
import { DomainError, getStorefrontStore, listPublishedCollections, listPublishedPages, listPublishedProductPage, promoHubTitle, type ProductSort, type StorefrontScope } from "@bukalaris/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ZodError } from "zod";

/** Store shell data for /s/[store]: scope, link base, profile (theme) and published navigation. */
export const storeShell = cache(async (slug: string) => {
  const { scope, base } = await storeOr404(slug);
  const [profile, collections, pages, promo] = await Promise.all([
    getStorefrontStore(scope),
    listPublishedCollections(scope),
    listPublishedPages(scope),
    promoHubTitle(scope),
  ]);
  return { scope, base, profile, collections, pages, promo };
});

/** T-136 (D-69): the shell's `data-store-accent`; the neutral `ink` sets none, so its tokens stay exactly the buyer tokens of D-65. */
export const storeAccentAttr = (accent: string) => (accent === "ink" ? undefined : accent);

/** wa.me deep link for a normalized Indonesian number (62…). */
export const waLink = (number: string, storeName: string) =>
  `https://wa.me/${number}?text=${encodeURIComponent(`Halo ${storeName}, saya mau tanya produk.`)}`;

/** Grid page size (D-51): whole rows at 2, 3 and 4 columns, like the search bound; inside D-47's `limit` 1..100. */
const GRID_PAGE = 24;

/** `?cursor=` as the grid reads it: a repeated or empty value counts as none. */
export const gridCursor = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : undefined);

/**
 * One page of the home or collection grid (SF-01/SF-02, D-51). A cursor the service refuses (malformed, or issued for another
 * sort or collection) or one after which no product is left shows the first page with a notice instead of an error page: the
 * storefront's answer to what the Storefront API rejects with 400 `invalid_query`. A collection that is not published, also one
 * unpublished or renamed while the page loads, is a 404.
 */
async function productGridPage(scope: StorefrontScope, cursor: string | undefined, list: { collection?: string; sort: ProductSort }) {
  const load = (c?: string) =>
    listPublishedProductPage(scope, { collection: list.collection, cursor: c, limit: GRID_PAGE }, list.sort).catch((err: unknown) => {
      if (err instanceof DomainError && err.code === "not_found") notFound();
      if (err instanceof ZodError && c) return null; // a refused cursor
      if (err instanceof ZodError) notFound(); // without a cursor only the collection slug of the URL can be invalid
      throw err;
    });
  const page = cursor ? await load(cursor) : null;
  if (page && page.products.length > 0) return { ...page, cursor, notice: undefined };
  return { ...(await load())!, cursor: undefined, notice: cursor ? "Tautan halaman ini sudah tidak berlaku, jadi daftar produk ditampilkan dari awal." : undefined };
}

/** The store home grid, newest products first (D-51); shared by `generateMetadata` and the page, so one query per request. */
export const homeGrid = cache(async (store: string, cursor: string | undefined) => productGridPage((await storeShell(store)).scope, cursor, { sort: "newest" }));

/** A collection grid in its D-46 sort; shared by `generateMetadata` and the page. */
export const collectionGrid = cache(async (store: string, slug: string, sort: ProductSort, cursor: string | undefined) => {
  const page = await productGridPage((await storeShell(store)).scope, cursor, { collection: slug, sort });
  if (page.collection?.slug !== slug) notFound(); // the service trims and lowercases a slug; the page answers its exact URL only
  return { ...page, collection: page.collection };
});

/** D-51 item 5: pages that repeat other content (a refused cursor's page one, a re-sorted collection) say noindex but keep their links followed. */
export const gridRobots = (noindex: boolean): Metadata["robots"] => (noindex ? { index: false, follow: true } : undefined);

/** Link to one grid page: the default sort and the first page stay out of the URL. */
export function gridHref(path: string, sort: ProductSort = "default", cursor?: string | null) {
  const q = new URLSearchParams();
  if (sort !== "default") q.set("sort", sort);
  if (cursor) q.set("cursor", cursor);
  return q.size > 0 ? `${path}?${q}` : path;
}
