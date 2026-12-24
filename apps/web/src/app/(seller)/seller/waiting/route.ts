import { currentUser, seller } from "@/lib/context";
import { waitingRows } from "../nav";

/** The counts of the menu, asked once a minute by an open Seller Admin (C24): numbers only, for the member's own store and rights. `store` says which one: another tab may have switched. */
export async function GET() {
  const headers = { "cache-control": "private, no-store" };
  if (!(await currentUser())) return Response.json({ counts: {} }, { status: 401, headers });
  const { ctx } = await seller();
  if (!ctx.ok) return Response.json({ counts: {} }, { status: 403, headers });
  return Response.json({ store: ctx.scope.storeId, counts: await waitingRows(ctx.scope) }, { headers });
}
