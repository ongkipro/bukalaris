import { publicOrigin } from "@/components/site/site-config";
import { APEX_PUBLIC_PATHS } from "@bukalaris/db/host";

// Next treats this file name as metadata and would otherwise render it during the build, before the origin is configured.
export const dynamic = "force-dynamic";

/** S8: exactly the public pages the apex serves, so a page added there is listed here. The paths are constants: nothing needs escaping. */
export function GET() {
  const base = publicOrigin();
  const urls = APEX_PUBLIC_PATHS.map((path) => `<url><loc>${base}${path}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
