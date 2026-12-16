import { currentUser, storePreference } from "@/lib/context";
import { imageResponse, readMedia } from "@/lib/media";
import { db, listProductMedia, mediaFile, sellerContext } from "@bukalaris/db";
import type { NextRequest } from "next/server";

/** Seller preview of an own image (draft products included): session + membership scoped, the store the seller switched to (T-143), private cache. */
export async function GET(req: NextRequest, ctx: RouteContext<"/seller/products/[id]/media/[mediaId]">) {
  const { id, mediaId } = await ctx.params;
  if (!/^[0-9]{1,15}$/.test(id) || !/^[0-9]{1,15}$/.test(mediaId)) return new Response(null, { status: 404 });
  const u = await currentUser();
  if (!u) return new Response(null, { status: 401 });
  const sctx = await sellerContext(db(), u.id, await storePreference());
  if (!sctx.ok) return new Response(null, { status: 403 });
  const m = (await listProductMedia(sctx.scope, Number(id))).find((x) => x.id === Number(mediaId));
  const file = m && mediaFile(m, req.nextUrl.searchParams.get("w"));
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readMedia(file.key);
  if (!bytes) return new Response(null, { status: 404 });
  return imageResponse(bytes, file.mime, 0);
}
