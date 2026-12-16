import { imageResponse, readMedia } from "@/lib/media";
import { db, getStorefrontStore, logoRef, mediaFile, storefrontScope } from "@bukalaris/db";
import type { NextRequest } from "next/server";

/**
 * Public store logo (T-136, D-69): the store is resolved from the host/path and the version must be the store's current logo, so
 * a replaced or removed logo answers 404; `?w=` picks one of its stored widths (D-54) and the file is read by the key derived from
 * the store row. The version in the URL changes with every upload, so the response is cached as immutable like a product image.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/s/[store]/logo/[version]">) {
  const { store, version } = await ctx.params;
  if (!/^[1-9][0-9]{0,8}$/.test(version)) return new Response(null, { status: 404 });
  const scope = await storefrontScope(db(), store);
  const logo = scope && (await getStorefrontStore(scope)).logo;
  const file = scope && logo && logo.version === Number(version) && mediaFile(logoRef(scope.storeId, logo), req.nextUrl.searchParams.get("w"));
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readMedia(file.key);
  if (!bytes) return new Response(null, { status: 404 });
  return imageResponse(bytes, file.mime);
}
