import { currentUser, seller } from "@/lib/context";
import { sellerWaiting } from "@bukalaris/db";
import { waitingRows } from "../nav";

/** The counts of the menu, asked once a minute by an open Seller Admin (C24), and of the bar over the page (T-201): numbers only, for the member's own store and rights. `store` says which one: another tab may have switched. */
export async function GET() {
  const headers = { "cache-control": "private, no-store" };
  if (!(await currentUser())) return Response.json({ counts: {} }, { status: 401, headers });
  const { ctx } = await seller();
  if (!ctx.ok) return Response.json({ counts: {} }, { status: 403, headers });
  const waiting = await sellerWaiting(ctx.scope);
  return Response.json({ store: ctx.scope.storeId, counts: waitingRows(waiting), late: waiting.late }, { headers });
}
