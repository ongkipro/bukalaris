import { and, eq, inArray, notLike, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { surfaceOriginsFromEnv } from "../../platform/host.ts";
import { withStore } from "../../platform/tenant.ts";
import { landingPage, landingPageRevision, product, store, variant } from "../../schema.ts";
import { soldOutSql } from "../../seller/commerce/low-stock.ts";
import { DEMO_STORE_SLUGS } from "../console-figures.ts";
import { enqueue, markDispatched, registerHandler } from "./jobs.ts";
import { registerReconciler } from "./manage.ts";
import { notifyOwners } from "./notify.ts";
import { periodKey } from "./scheduler.ts";

// T-205 (R-08): the owners hear that a product on a published landing page sold out, at most once per product and WIB day (the key of `landing.sold_out`).
// Checkout only notes the products of which it took the last piece of a variant; the worker looks at the whole product and the pages after the commit, so
// two buyers who take the last two variants at the same moment are seen too.

export const SOLD_OUT_CHECK = "landing.sold_out_check";
export const SOLD_OUT = "landing.sold_out";

/** After the stock was taken, in the order's transaction. */
export async function queueSoldOutCheck(tx: Executor, storeId: number, orderId: number, lines: readonly { variantId: number; trackStock: boolean }[]): Promise<void> {
  const tracked = lines.filter((l) => l.trackStock).map((l) => l.variantId);
  if (tracked.length === 0) return;
  const empty = await tx.selectDistinct({ productId: variant.productId }).from(variant).where(and(eq(variant.storeId, storeId), inArray(variant.id, tracked), eq(variant.stock, 0)));
  if (empty.length) await enqueue(tx, { kind: SOLD_OUT_CHECK, storeId, key: `sold-out-check:${orderId}`, payload: { products: empty.map((e) => e.productId) } });
}

registerHandler(SOLD_OUT_CHECK, async ({ db }, j) => {
  const { products } = z.object({ products: z.array(z.number().int().positive()).min(1) }).parse(j.payload);
  await withStore(db, j.storeId, async (tx) => {
    const shelf = { tracked: sql`bool_and(${variant.trackStock})`, stock: sql`sum(${variant.stock})`, status: product.status };
    const gone = await tx.select({ id: product.id }).from(product)
      .innerJoin(store, and(eq(store.id, product.storeId), eq(store.status, "active"), notLike(store.slug, DEMO_STORE_SLUGS)))
      .innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id), eq(variant.hidden, false))) // what a hidden variant still has in stock is not for sale
      .where(and(eq(product.storeId, j.storeId), inArray(product.id, products))).groupBy(product.id).having(soldOutSql(shelf));
    for (const { id } of gone) {
      if ((await pagesWith(tx, j.storeId, id)).length > 0) await enqueue(tx, { kind: SOLD_OUT, storeId: j.storeId, key: `sold-out:${id}:${periodKey("day", new Date())}`, payload: { productId: id } });
    }
  });
}, { replaySafe: true });

/** The published pages whose order block sells this product. */
const pagesWith = (tx: Executor, storeId: number, productId: number) =>
  tx.select({ id: landingPage.id, title: landingPage.title }).from(landingPage)
    .innerJoin(landingPageRevision, and(eq(landingPageRevision.storeId, landingPage.storeId), eq(landingPageRevision.id, landingPage.publishedRevisionId)))
    .where(and(eq(landingPage.storeId, storeId), sql`${landingPageRevision.document} -> 'blocks' @> ${JSON.stringify([{ type: "order", productId }])}::jsonb`)).orderBy(landingPage.id);

const PAGES_NAMED_MAX = 5;
registerHandler(SOLD_OUT, async ({ db }, j) => {
  const { productId } = z.object({ productId: z.number().int().positive() }).parse(j.payload);
  await withStore(db, j.storeId, async (tx) => {
    const [p] = await tx.select({ title: product.title, storeName: store.name }).from(product).innerJoin(store, eq(store.id, product.storeId)).where(and(eq(product.storeId, j.storeId), eq(product.id, productId)));
    const pages = await pagesWith(tx, j.storeId, productId);
    if (!p || pages.length === 0) return;
    // Committed with the mails, as in `late-orders.ts`: a job that lost its lease never writes them twice.
    await markDispatched(tx, j);
    const origin = surfaceOriginsFromEnv(process.env).appOrigin;
    await notifyOwners(tx, j.storeId, `[${p.storeName}] Stok habis: ${p.title}`, [
      `Stok ${p.title} habis, padahal produk ini masih dijual di landing page:`,
      ...pages.slice(0, PAGES_NAMED_MAX).map((l) => `- ${l.title}`),
      ...(pages.length > PAGES_NAMED_MAX ? [`- dan ${pages.length - PAGES_NAMED_MAX} halaman lain`] : []),
      "",
      "Pembeli yang datang dari iklan tidak bisa memesan. Tambah stoknya, atau hentikan iklannya dulu.",
      "",
      `Tambah stok: ${origin}/seller/products/${productId}`,
      `Landing page: ${origin}/seller/landing-pages`,
    ].join("\n"));
  });
});
registerReconciler(SOLD_OUT, async () => "done");
