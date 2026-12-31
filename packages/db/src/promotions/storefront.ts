import { and, asc, eq, inArray, isNull, min, or, sql, type SQL } from "drizzle-orm";
import { collection, collectionProduct, media, product, variant } from "../schema.ts";
import type { Executor } from "../client.ts";
import type { Cover } from "../storefront/content.ts";
import type { SellerScope, StorefrontScope } from "../platform/scoped.ts";
import { currentStorePath } from "../platform/host.ts";
import { withStore } from "../platform/tenant.ts";
import { discount, flashSale, flashSaleItem, promoHub, promoHubCollection } from "./schema-promotions.ts";

/** Navigation link only: whether the store has switched its promo hub on. */
export async function promoHubTitle(scope: StorefrontScope | SellerScope): Promise<string | null> {
  return withStore(scope.exec, scope.storeId, async (tx) => (await tx.select({ title: promoHub.title }).from(promoHub).where(and(eq(promoHub.storeId, scope.storeId), eq(promoHub.enabled, true))))[0]?.title ?? null);
}

/** Promo banner for the store's home page; present only when the store's promo hub is enabled with a banner image of its own or on an active product (`productId` null: an image of the store itself). */
export type StoreBanner = { title: string; subtitle: string; ctaLabel: string; ctaHref: string; productId: number | null; image: Cover };

export async function storefrontBanner(scope: StorefrontScope): Promise<StoreBanner | null> {
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [row] = await tx
      .select({
        title: promoHub.title,
        subtitle: promoHub.subtitle,
        ctaLabel: promoHub.bannerCtaLabel,
        ctaHref: promoHub.bannerCtaHref,
        productId: product.id,
        id: media.id,
        alt: media.alt,
        width: media.width,
        height: media.height,
      })
      .from(promoHub)
      .innerJoin(media, and(eq(media.storeId, promoHub.storeId), eq(media.id, promoHub.bannerMediaId)))
      .leftJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(promoHub.storeId, scope.storeId), eq(promoHub.enabled, true), or(isNull(media.productId), eq(product.status, "active"))));
    if (!row) return null;
    return {
      title: row.title,
      subtitle: row.subtitle,
      ctaLabel: row.ctaLabel,
      ctaHref: currentStorePath(row.ctaHref),
      productId: row.productId,
      image: { id: row.id, alt: row.alt, width: row.width, height: row.height },
    };
  });
}
/** Public projection: only currently usable store offers, never buyer counters or fingerprints. */
export async function storefrontPromotions(scope: StorefrontScope) {
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [hub] = await tx.select().from(promoHub).where(and(eq(promoHub.storeId, scope.storeId), eq(promoHub.enabled, true)));
    if (!hub) return null;
    const vouchers = await tx.select({ code: discount.code, kind: discount.kind, value: discount.value, minPurchaseIdr: discount.minPurchaseIdr, maxDiscountIdr: discount.maxDiscountIdr, scope: discount.scope, endsAt: discount.endsAt }).from(discount).where(and(eq(discount.storeId, scope.storeId), eq(discount.public, true), eq(discount.status, "active"), sql`clock_timestamp() between ${discount.startsAt} and ${discount.endsAt}`, sql`(${discount.usageLimit} is null or ${discount.usedCount} < ${discount.usageLimit})`)).orderBy(asc(discount.createdAt), asc(discount.id)).limit(100);
    const flashes = await tx.select({ id: flashSaleItem.id, title: flashSale.title, endsAt: flashSale.endsAt, productId: product.id, productTitle: product.title, productSlug: product.slug, productCatalogId: product.catalogId, variantTitle: variant.title, variantId: variant.id, basePrice: variant.price, salePrice: flashSaleItem.salePriceIdr, stockCap: flashSaleItem.stockCap, soldCount: flashSaleItem.soldCount, stock: variant.stock }).from(flashSaleItem)
      .innerJoin(flashSale, and(eq(flashSale.storeId, flashSaleItem.storeId), eq(flashSale.id, flashSaleItem.flashSaleId)))
      .innerJoin(product, and(eq(product.storeId, flashSaleItem.storeId), eq(product.id, flashSaleItem.productId)))
      .innerJoin(variant, and(eq(variant.storeId, flashSaleItem.storeId), eq(variant.id, flashSaleItem.variantId)))
      .where(and(eq(flashSale.storeId, scope.storeId), eq(flashSale.status, "active"), eq(product.status, "active"), sql`clock_timestamp() between ${flashSale.startsAt} and ${flashSale.endsAt}`, sql`(${flashSaleItem.stockCap} is null or ${flashSaleItem.soldCount} < ${flashSaleItem.stockCap})`, sql`${variant.stock} > 0 and not ${variant.hidden} and ${flashSaleItem.salePriceIdr} < ${variant.price}`)).orderBy(asc(flashSale.createdAt), asc(flashSale.id), asc(flashSaleItem.id)).limit(100);
    const featured = await tx.select({ id: collection.id, title: collection.title, slug: collection.slug }).from(promoHubCollection).innerJoin(collection, and(eq(collection.storeId, promoHubCollection.storeId), eq(collection.id, promoHubCollection.collectionId))).where(and(eq(promoHubCollection.storeId, scope.storeId), eq(collection.status, "published"))).orderBy(asc(promoHubCollection.position));
    // Discounted products include targets of live goods vouchers, not invented reference prices.
    const products = await tx.select({ id: product.id, catalogId: product.catalogId, slug: product.slug, title: product.title, minPrice: min(variant.price), soldOut: sql<boolean>`bool_and(${variant.trackStock} and ${variant.stock} <= 0)` }).from(product).innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id), eq(variant.hidden, false))).innerJoin(discount, eq(discount.storeId, product.storeId)).where(and(eq(product.storeId, scope.storeId), eq(product.status, "active"), eq(discount.public, true), eq(discount.status, "active"), sql`${discount.kind} <> 'free_shipping' and clock_timestamp() between ${discount.startsAt} and ${discount.endsAt}`, sql`(${discount.usageLimit} is null or ${discount.usedCount} < ${discount.usageLimit})`, sql`(${discount.scope} = 'all' or (${discount.scope} = 'product' and ${discount.productId} = ${product.id}) or (${discount.scope} = 'collection' and exists (select 1 from ${collectionProduct} cp where cp.store_id = ${scope.storeId} and cp.collection_id = ${discount.collectionId} and cp.product_id = ${product.id})))`)).groupBy(product.id, product.catalogId, product.slug, product.title).orderBy(asc(product.catalogId)).limit(100); // catalogue order, as the storefront default sort
    const [bannerRow] = hub.bannerMediaId === null ? [] : await tx.select().from(media).where(and(eq(media.storeId, scope.storeId), eq(media.id, hub.bannerMediaId)));
    const banner: Cover | null = bannerRow ? { id: bannerRow.id, alt: bannerRow.alt, width: bannerRow.width, height: bannerRow.height } : null;
    return { hub, banner, vouchers, flashes: flashes.filter((f, i) => flashes.findIndex((x) => x.variantId === f.variantId) === i), featured, products };
  });
}

/** The running flash price of one variant. `left`: units still at this price, null without a cap. */
export type FlashPrice = { variantId: number; productId: number; basePrice: number; salePrice: number; startsAt: Date; endsAt: Date; left: number | null; inStock: boolean };

/**
 * Running flash prices of the given products (all active products when omitted), by variant. The same choice as `checkoutPromotions`: the oldest
 * running sale wins, a used-up one no longer counts, and it must be below the normal price. Display only: the order reads it again.
 */
export async function flashPrices(scope: StorefrontScope, productIds?: readonly number[]): Promise<Map<number, FlashPrice>> {
  if (productIds?.length === 0) return new Map();
  return withStore(scope.exec, scope.storeId, (tx) => flashPricesIn(tx, scope.storeId, productIds));
}
/** `flashPrices` inside a store context that is already open. */
export async function flashPricesIn(tx: Executor, storeId: number, productIds?: readonly number[]): Promise<Map<number, FlashPrice>> {
  const rows = await tx
    .select({ variantId: variant.id, productId: variant.productId, basePrice: variant.price, salePrice: flashSaleItem.salePriceIdr, startsAt: flashSale.startsAt, endsAt: flashSale.endsAt, stockCap: flashSaleItem.stockCap, soldCount: flashSaleItem.soldCount, inStock: sql<boolean>`(not ${variant.trackStock} or ${variant.stock} > 0)` })
    .from(flashSaleItem)
    .innerJoin(flashSale, and(eq(flashSale.storeId, flashSaleItem.storeId), eq(flashSale.id, flashSaleItem.flashSaleId)))
    .innerJoin(variant, and(eq(variant.storeId, flashSaleItem.storeId), eq(variant.id, flashSaleItem.variantId)))
    .where(
      and(
        eq(flashSaleItem.storeId, storeId),
        productIds && inArray(variant.productId, [...productIds]),
        eq(flashSale.status, "active"),
        eq(variant.hidden, false),
        sql`clock_timestamp() between ${flashSale.startsAt} and ${flashSale.endsAt}`,
        sql`(${flashSaleItem.stockCap} is null or ${flashSaleItem.soldCount} < ${flashSaleItem.stockCap})`,
        sql`${flashSaleItem.salePriceIdr} < ${variant.price}`,
      ),
    )
    .orderBy(asc(flashSale.createdAt), asc(flashSale.id), asc(flashSaleItem.id));
  const found = new Map<number, FlashPrice>();
  for (const { stockCap, soldCount, ...r } of rows) if (!found.has(r.variantId)) found.set(r.variantId, { ...r, left: stockCap === null ? null : stockCap - soldCount });
  return found;
}

/** The lowest running flash price per product among variants in stock, for a product card. */
export async function cardFlashPrices(scope: StorefrontScope, productIds: readonly number[]): Promise<Map<number, FlashPrice>> {
  const cards = new Map<number, FlashPrice>();
  for (const f of (await flashPrices(scope, productIds)).values()) if (f.inStock && f.salePrice < (cards.get(f.productId)?.salePrice ?? Infinity)) cards.set(f.productId, f);
  return cards;
}

/**
 * The price a product card shows (`cardFlashPrices` beside the lowest normal price), as an aggregate over the product's variants: the same choice of
 * flash sale as `flashPrices`. For a query that groups by product and joins the visible rows of `variant`.
 */
export const shownPrice: SQL<number> = sql`least(min(${variant.price}), min(case when not ${variant.trackStock} or ${variant.stock} > 0 then (
  select fi.sale_price_idr from public.flash_sale_item fi join public.flash_sale fs on fs.store_id = fi.store_id and fs.id = fi.flash_sale_id
  where fi.store_id = ${variant.storeId} and fi.variant_id = ${variant.id} and fs.status = 'active' and clock_timestamp() between fs.starts_at and fs.ends_at
    and (fi.stock_cap is null or fi.sold_count < fi.stock_cap) and fi.sale_price_idr < ${variant.price}
  order by fs.created_at, fs.id, fi.id limit 1) end))`;

/** From which amount the store pays the shipping by itself, or null. `checkoutPromotions` applies it also while the promo page is off, so this does not ask for the page. */
export async function freeShippingFrom(scope: StorefrontScope): Promise<number | null> {
  return withStore(scope.exec, scope.storeId, async (tx) => (await tx.select({ from: promoHub.freeShipThresholdIdr }).from(promoHub).where(and(eq(promoHub.storeId, scope.storeId), eq(promoHub.freeShipEnabled, true))))[0]?.from ?? null);
}
/** What is still missing to that amount: physical lines only, at the price the buyer pays now (T-111). Null for a cart without one: nothing is shipped. */
export function freeShippingLeft(from: number, lines: readonly { productKind: "physical" | "digital"; price: number; quantity: number }[]): number | null {
  const physical = lines.filter((l) => l.productKind === "physical");
  return physical.length === 0 ? null : Math.max(0, from - physical.reduce((s, l) => s + l.price * l.quantity, 0));
}
