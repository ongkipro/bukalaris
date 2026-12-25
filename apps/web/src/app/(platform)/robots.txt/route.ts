import { publicOrigin } from "@/components/site/site-config";

// Next treats this file name as metadata and would otherwise render it during the build, before the origin is configured.
export const dynamic = "force-dynamic";

/** S8: `bukalaris.com/robots.txt`. A store host has its own (`/s/<store>/robots.txt`); every console host answers 404 (`dispatchHostPath`). */
export function GET() {
  return new Response(`User-agent: *\nDisallow: /r/\nDisallow: /api/\n\nSitemap: ${publicOrigin()}/sitemap.xml\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
