import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { assertCartHasRoom, openCartStore } from "../seller/commerce/checkout.ts";
import { isCatalogId } from "../seller/commerce/catalog.ts";
import { cart, cartLine, product, productSlugAlias, variant } from "../schema.ts";
import { DomainError, type StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { shownLandingPage, trafficSource } from "./traffic.ts";
import { pricedLine } from "../seller/commerce/quantity-price.ts";

// Public storefront reads and the server cart (SF-04, SF-06; the SF-01/SF-02 product grids page through
// `listPublishedProductPage` in content.ts, D-51).
// Only active products of the host-resolved store are visible; every statement runs in the
// store-context transaction (`inStore`) that row-level security requires (T-27).

const published = (scope: StorefrontScope) => and(eq(product.storeId, scope.storeId), eq(product.status, "active"));

const productCard = { id: product.id, catalogId: product.catalogId, title: product.title, slug: product.slug, kind: product.kind, description: product.description, brand: product.brand, gender: product.gender, ageGroup: product.ageGroup };

/**
 * Look up a published product by URL segment: an all-digit segment ≥ 10000 is the catalog id,
 * a smaller number a legacy database id (pre-D-8 URLs), anything else the readable slug or one
 * of its historical aliases. The caller compares `canonicalSlug()` with the segment and 308s
 * when they differ (legacy id, alias, or slug set later) — aliases point at the product, so
 * one redirect reaches the canonical URL.
 */
export async function getPublishedProduct(scope: StorefrontScope, segment: string) {
  const numeric = /^[0-9]{1,18}$/.test(segment);
  const embeddedId = !numeric
    ? (segment.match(/^([1-9][0-9]{4,17})-[a-z0-9-]+$/)?.[1] ?? segment.match(/^[a-z0-9-]+-([1-9][0-9]{4,17})$/)?.[1] ?? null)
    : null;
  const where = numeric ? (isCatalogId(segment) ? eq(product.catalogId, segment) : eq(product.id, Number(segment))) : eq(product.slug, segment);
  return inStore(scope, async (scope) => {
    let [p] = await scope.exec.select(productCard).from(product).where(and(published(scope), where));
    if (!p && !numeric) {
      [p] = await scope.exec
        .select(productCard)
        .from(productSlugAlias)
        .innerJoin(product, and(eq(product.storeId, productSlugAlias.storeId), eq(product.id, productSlugAlias.productId)))
        .where(and(published(scope), eq(productSlugAlias.storeId, scope.storeId), eq(productSlugAlias.slug, segment)));
    }
    if (!p && embeddedId) {
      [p] = await scope.exec.select(productCard).from(product).where(and(published(scope), eq(product.catalogId, embeddedId)));
    }
    if (!p) return null;
    const variants = await scope.exec
      .select({ id: variant.id, catalogId: variant.catalogId, title: variant.title, price: variant.price, bulkMinQuantity: variant.bulkMinQuantity, bulkPrice: variant.bulkPrice, stock: variant.stock, trackStock: variant.trackStock, weightGrams: variant.weightGrams, color: variant.color, size: variant.size })
      .from(variant)
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, p.id), eq(variant.hidden, false)))
      .orderBy(asc(variant.id));
    return { ...p, variants };
  });
}

const lineInput = z.strictObject({
  variantId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(0).max(99),
});

/** Returns the cart id only if it belongs to this store and is not checked out yet (in context, RLS hides foreign carts as well). */
async function ownCart(scope: StorefrontScope, cartId: string | undefined): Promise<string | null> {
  return (await inStore(scope, (scope) => openCartStore(scope.exec, cartId))) === scope.storeId ? cartId! : null;
}

/**
 * Set a variant's quantity in the buyer's cart (0 removes it). A missing or
 * foreign-store cart id starts a new cart for this store. Returns the cart id.
 * A line that is in the cart can always be removed, also after its product was archived or set to draft or its variant was hidden;
 * every other change needs a published product and a visible variant.
 * `source` (T-180) is where the visit that starts a new cart came from; an existing cart keeps its own.
 * `landingSlug` (T-204 S-09) is the landing page whose order form this is: found among the pages this store shows, and the last one wins.
 */
export async function setCartLine(scope: StorefrontScope, cartId: string | undefined, raw: unknown, mode: "add" | "set", source?: unknown, landingSlug?: string) {
  const { variantId, quantity } = lineInput.parse(raw);
  return inStore(scope, async (scope) => {
    let id = await ownCart(scope, cartId);
    if (quantity === 0 && id) {
      const removed = await scope.exec
        .delete(cartLine)
        .where(and(eq(cartLine.storeId, scope.storeId), eq(cartLine.cartId, id), eq(cartLine.variantId, variantId)))
        .returning({ variantId: cartLine.variantId });
      if (removed.length > 0) return id;
    }

    const [sellable] = await scope.exec
      .select({ id: variant.id })
      .from(variant)
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(published(scope), eq(variant.id, variantId), eq(variant.hidden, false)));
    if (!sellable) throw new DomainError("not_found", "Produk tidak tersedia.");

    if (!id) {
      if (quantity === 0) throw new DomainError("empty", "Keranjang kosong.");
      [{ id }] = (await scope.exec.insert(cart).values({ storeId: scope.storeId, source: trafficSource(source) }).returning({ id: cart.id })) as [{ id: string }];
    }
    if (quantity > 0) {
      await assertCartHasRoom(scope.exec, scope.storeId, id, variantId); // T-30 line cap
      await scope.exec
        .insert(cartLine)
        .values({ cartId: id, storeId: scope.storeId, variantId, quantity })
        .onConflictDoUpdate({
          target: [cartLine.cartId, cartLine.variantId],
          set: { quantity: mode === "add" ? sql`least(${cartLine.quantity} + ${quantity}, 99)` : quantity },
        });
      const landingPageId = await shownLandingPage(scope, landingSlug);
      // lazy: one page per cart, also for what the buyer adds from the shop later; split it per line when stores sell through several pages at once.
      if (landingPageId !== null) await scope.exec.update(cart).set({ landingPageId }).where(and(eq(cart.storeId, scope.storeId), eq(cart.id, id)));
    }
    return id;
  });
}

/** Cart lines priced from the current catalog (display only; checkout re-derives). */
export async function getCart(scope: StorefrontScope, cartId: string | undefined) {
  return inStore(scope, async (scope) => {
    const id = await ownCart(scope, cartId);
    if (!id) return { id: null, lines: [], subtotal: 0 };
    const rows = await scope.exec
      .select({
        variantId: variant.id,
        productTitle: product.title,
        productSlug: product.slug,
        productId: product.id,
        productKind: product.kind,
        productCatalogId: product.catalogId,
        variantTitle: variant.title,
        price: variant.price,
        bulkMinQuantity: variant.bulkMinQuantity,
        bulkPrice: variant.bulkPrice,
        stock: variant.stock,
        trackStock: variant.trackStock,
        quantity: cartLine.quantity,
        /** False once the product is archived or a draft, or the variant is hidden: the line can only be removed, and checkout refuses it. */
        available: sql<boolean>`(${product.status} = 'active' and not ${variant.hidden})`,
        variantHidden: variant.hidden,
      })
      .from(cartLine)
      .innerJoin(variant, and(eq(variant.storeId, cartLine.storeId), eq(variant.id, cartLine.variantId)))
      .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
      .where(and(eq(cartLine.storeId, scope.storeId), eq(cartLine.cartId, id)))
      .orderBy(asc(variant.id));
    const lines = rows.map(pricedLine);
    return { id, lines, subtotal: lines.reduce((s, l) => s + l.price * l.quantity, 0) };
  });
}
