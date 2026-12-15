import { listPublishedProductPage } from "@bukalaris/db";
import { ZodError } from "zod";
import { apiError, canonicalPath, json, money, withChannel } from "../_lib";

/** listStorefrontProducts: one page of the channel's store's published products (`limit`, `cursor`, `q`, `collection`). */
export function GET(req: Request) {
  return withChannel(req, async ({ scope }) => {
    const sp = new URL(req.url).searchParams;
    // Known keys only (an empty value counts as absent); anything else in the query string is ignored.
    const query = Object.fromEntries(["limit", "cursor", "q", "collection"].flatMap((k) => (sp.get(k) ? [[k, sp.get(k)]] : [])));
    let page;
    try {
      page = await listPublishedProductPage(scope, query);
    } catch (err) {
      if (!(err instanceof ZodError)) throw err;
      return apiError(req, 400, "invalid_query", "Parameter query tidak valid.", {
        field_errors: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
      });
    }
    const items = page.products.map((p) => ({
      id: String(p.id),
      catalog_id: p.catalogId,
      slug: p.slug ?? p.catalogId,
      canonical_path: canonicalPath(scope.storeSlug, p),
      title: p.title,
      min_price: money(p.minPrice ?? 0),
    }));
    return json({ items, next_cursor: page.nextCursor });
  });
}
