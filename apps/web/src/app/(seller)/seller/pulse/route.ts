import { sellerScope } from "@/lib/context";
import { sellerPulse } from "@bukalaris/db";
import type { NextRequest } from "next/server";

/**
 * How many real orders came in after `?since=<id>`, the newest one on the seller's home (T-180). A route and not a server action: an action's answer may
 * carry the page again, and the rows of the home must not move until the seller asks for it.
 */
export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  const since = req.nextUrl.searchParams.get("since") ?? "";
  if (!/^\d{1,15}$/.test(since)) return Response.json({ error: "invalid" }, { status: 400, headers });
  const scope = await sellerScope(); // redirects when there is no session or no active membership
  return Response.json({ newOrders: (await sellerPulse(scope, Number(since))).newOrders }, { headers });
}
