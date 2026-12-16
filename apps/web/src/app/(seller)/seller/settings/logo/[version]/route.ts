import { currentUser, STORE_COOKIE } from "@/lib/context";
import { imageResponse, readMedia } from "@/lib/media";
import { db, getStoreSettings, logoRef, mediaFile, sellerContext } from "@bukalaris/db";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

/**
 * T-136: the seller's own logo in Seller Admin (the settings page and the theme preview), which the seller host serves instead of the
 * storefront path: session + membership scoped like a product image preview, the version must be the store's current one, private cache.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/seller/settings/logo/[version]">) {
  const { version } = await ctx.params;
  if (!/^[1-9][0-9]{0,8}$/.test(version)) return new Response(null, { status: 404 });
  const u = await currentUser();
  if (!u) return new Response(null, { status: 401 });
  const sctx = await sellerContext(db(), u.id, Number((await cookies()).get(STORE_COOKIE)?.value) || undefined);
  if (!sctx.ok) return new Response(null, { status: 403 });
  const { logo } = await getStoreSettings(sctx.scope);
  const file = logo && logo.version === Number(version) && mediaFile(logoRef(sctx.scope.storeId, logo), req.nextUrl.searchParams.get("w"));
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readMedia(file.key);
  if (!bytes) return new Response(null, { status: 404 });
  return imageResponse(bytes, file.mime, 0);
}
