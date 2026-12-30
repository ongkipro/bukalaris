import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { collection, collectionProduct, media, product, productReview } from "../schema.ts";
import type { SellerScope, StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { canonicalSlug } from "../seller/commerce/catalog.ts";
import { coverOf, type Cover } from "./content.ts";

// D-116: what the parts of a home page draw besides products, offers and the banner. Each is read only when the theme shows that part.

/** The picture of each published collection: the cover of its first active product that has one. A collection without a picture is left out. */
export async function collectionCovers(scope: StorefrontScope): Promise<Map<number, Cover & { productId: number }>> {
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .selectDistinctOn([collectionProduct.collectionId], { collectionId: collectionProduct.collectionId, productId: product.id, id: media.id, alt: media.alt, width: media.width, height: media.height })
      .from(collectionProduct)
      .innerJoin(collection, and(eq(collection.storeId, collectionProduct.storeId), eq(collection.id, collectionProduct.collectionId), eq(collection.status, "published")))
      .innerJoin(product, and(eq(product.storeId, collectionProduct.storeId), eq(product.id, collectionProduct.productId), eq(product.status, "active")))
      .innerJoin(media, and(eq(media.storeId, product.storeId), eq(media.productId, product.id)))
      .where(eq(collectionProduct.storeId, scope.storeId))
      .orderBy(asc(collectionProduct.collectionId), asc(collectionProduct.position), asc(media.position), asc(media.id));
    return new Map(rows.map((r) => [r.collectionId, { ...coverOf(r), productId: r.productId }]));
  });
}

/** One image of the store's own library (T-182); null for a product photo, a deleted image or another store's. Its file is public only while something shows it (`getPublicMedia`). */
export async function storeImage(scope: StorefrontScope | SellerScope, mediaId: number): Promise<Cover | null> {
  return inStore(scope, async ({ exec: tx }) => {
    const [m] = await tx.select({ id: media.id, alt: media.alt, width: media.width, height: media.height }).from(media).where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId), isNull(media.productId)));
    return m ? coverOf(m) : null;
  });
}

export type HomeReview = { id: number; rating: number; body: string; buyerName: string | null; productTitle: string; productSlug: string };
/** The newest shown reviews with words, whatever their rating (D-93: the page never picks the good ones); each names the product it is about. */
export async function latestReviews(scope: StorefrontScope, limit = 6): Promise<HomeReview[]> {
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .select({ id: productReview.id, rating: productReview.rating, body: productReview.body, buyerName: productReview.buyerName, productTitle: product.title, slug: product.slug, catalogId: product.catalogId })
      .from(productReview)
      .innerJoin(product, and(eq(product.storeId, productReview.storeId), eq(product.id, productReview.productId), eq(product.status, "active")))
      .where(and(eq(productReview.storeId, scope.storeId), eq(productReview.status, "shown"), ne(sql`btrim(${productReview.body})`, "")))
      .orderBy(desc(productReview.createdAt), desc(productReview.id))
      .limit(limit);
    return rows.map(({ slug, catalogId, ...r }) => ({ ...r, productSlug: canonicalSlug({ slug, catalogId }) }));
  });
}
