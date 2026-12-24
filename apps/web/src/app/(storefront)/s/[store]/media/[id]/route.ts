import { imageResponse, readMedia } from "@/lib/media";
import { db, getPublicMedia, mediaFile, storefrontScope } from "@bukalaris/db";
import type { NextRequest } from "next/server";

/**
 * Public image: the store is resolved from the host/path, the id must belong to that store and to an active
 * product, or be an image of the store itself that something published shows (C56, `getPublicMedia`); `?w=` picks one of its stored widths (D-54), the
 * file is read from MEDIA_DIR by the key derived from that row.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/s/[store]/media/[id]">) {
  const { store, id } = await ctx.params;
  if (!/^[0-9]{1,15}$/.test(id)) return new Response(null, { status: 404 });
  const scope = await storefrontScope(db(), store);
  const m = scope && (await getPublicMedia(scope, Number(id)));
  const file = m && (m.productStatus === null || m.productStatus === "active") && mediaFile(m, req.nextUrl.searchParams.get("w"));
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readMedia(file.key);
  if (!bytes) return new Response(null, { status: 404 });
  return m!.productStatus === null ? imageResponse(bytes, file.mime, 300) : imageResponse(bytes, file.mime);
}
