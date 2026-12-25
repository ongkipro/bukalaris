import { db, storefrontScope, storefrontSitemap } from "@bukalaris/db";
import { storefrontHome } from "@/lib/storefront";

// Next treats this file name as metadata and would otherwise render it during the build, without a database.
export const dynamic = "force-dynamic";

/** C38: the store's published addresses on its own origin (DOM-3). An unknown or suspended store has none. */
export async function GET(_req: Request, ctx: RouteContext<"/s/[store]/sitemap.xml">) {
  const scope = await storefrontScope(db(), (await ctx.params).store);
  if (!scope) return new Response(null, { status: 404 });
  const base = await storefrontHome(scope.storeSlug);
  // Slugs hold only a-z, 0-9 and hyphens, so nothing here needs escaping.
  const urls = (await storefrontSitemap(scope)).map((u) => `<url><loc>${base}${u.path}</loc>${u.updatedAt ? `<lastmod>${u.updatedAt.toISOString()}</lastmod>` : ""}</url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
