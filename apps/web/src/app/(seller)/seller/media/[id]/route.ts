import { currentUser, storePreference } from "@/lib/context";
import { imageResponse, readMedia } from "@/lib/media";
import { db, getSellerImage, mediaFile, sellerContext } from "@bukalaris/db";
import type { NextRequest } from "next/server";

/** Seller Admin's own view of any image of the store, used or not (C56): session + membership scoped, the store the seller switched to, no cache. */
export async function GET(req: NextRequest, ctx: RouteContext<"/seller/media/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9]{1,15}$/.test(id)) return new Response(null, { status: 404 });
  const u = await currentUser();
  if (!u) return new Response(null, { status: 401 });
  const sctx = await sellerContext(db(), u.id, await storePreference());
  if (!sctx.ok) return new Response(null, { status: 403 });
  const m = await getSellerImage(sctx.scope, Number(id));
  const file = m && mediaFile(m, req.nextUrl.searchParams.get("w"));
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readMedia(file.key);
  if (!bytes) return new Response(null, { status: 404 });
  return imageResponse(bytes, file.mime, 0);
}
