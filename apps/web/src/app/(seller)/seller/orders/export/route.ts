import { sellerScope } from "@/lib/context";
import { withError } from "@/lib/errors";
import { can, DomainError, jakartaDate, ordersCsv } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { narrowingOf, queryOf, viewOf } from "../narrowing";

/** The order list as a CSV, with the filter of the page (owner only). Same contract as the income export (`finance/income/export/route.ts`). */
export async function GET(req: NextRequest) {
  const asked = narrowingOf(Object.fromEntries(req.nextUrl.searchParams));
  const query = queryOf(viewOf(asked));
  const back = query.size ? `/seller/orders?${query}` : "/seller/orders";
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") redirect(back);

  const scope = await sellerScope(); // redirects to /login or /seller when there is no active membership
  if (!can(scope, "privacy.manage")) return new Response("Akses ditolak.", { status: 403, headers: { "Cache-Control": "no-store" } });
  let refused: DomainError;
  try {
    const out = await ordersCsv(scope, { status: asked.status ?? asked.tab.statuses, ...asked.narrowing });
    return new Response(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pesanan-${scope.storeSlug}-${jakartaDate(new Date())}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    refused = err;
  }
  redirect(withError(back, refused.message)); // outside the try: redirect throws; sealed (D-53)
}

/** Next would answer HEAD with the GET handler: a link checker or download manager must not run an export. */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
