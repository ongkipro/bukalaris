import { sellerScope } from "@/lib/context";
import { withError } from "@/lib/errors";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { readShown, shownQuery } from "../range.mts";
import { analyticsCsv } from "./csv";

/** One part of the analytics page as CSV (T-180), for the period in the address. Same guards as the income download (HTTP-39). */
export async function GET(req: NextRequest) {
  const now = new Date();
  const shown = readShown(Object.fromEntries(req.nextUrl.searchParams), now);
  const back = `/seller/analytics${shownQuery(shown)}`;
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") redirect(back);
  const scope = await sellerScope(); // redirects without an active membership; the services check `orders.read`, which owner and staff have
  if (shown.error) redirect(withError(back, shown.error)); // never a file for other days than were asked for
  return new Response(await analyticsCsv(scope, shown.section, shown.range, now), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="analitik-${shown.section}-${scope.storeSlug}-${shown.fromDay}-${shown.toDay}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Next would answer HEAD with the GET handler: a link checker or download manager must not run an export. */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
