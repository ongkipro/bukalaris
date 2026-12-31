import { db, storefrontScope } from "@bukalaris/db";
import { storefrontHome } from "@/lib/storefront";

// Next treats this file name as metadata and would otherwise render it during the build, without a database.
export const dynamic = "force-dynamic";

/** C38: what a crawler leaves alone on a store host, and where the sitemap is. An unknown or suspended store has none. */
export async function GET(_req: Request, ctx: RouteContext<"/s/[store]/robots.txt">) {
  const scope = await storefrontScope(db(), (await ctx.params).store);
  if (!scope) return new Response(null, { status: 404 });
  const text = `User-agent: *\nDisallow: /keranjang\nDisallow: /checkout\nDisallow: /o/\nDisallow: /api/\n\nSitemap: ${await storefrontHome(scope.storeSlug)}/sitemap.xml\n`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
}
