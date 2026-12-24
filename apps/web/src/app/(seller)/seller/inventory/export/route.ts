import { sellerScope } from "@/lib/context";
import { withError } from "@/lib/errors";
import { can, DomainError, inventoryCsv, jakartaDate } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { inventoryFilterOf } from "../filter";

/** The stock list as a CSV, with the filter and sort of the page. Same contract as the order export (`orders/export/route.ts`). */
export async function GET(req: NextRequest) {
  const { filter } = inventoryFilterOf(Object.fromEntries(req.nextUrl.searchParams));
  const back = "/seller/inventory";
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") redirect(back);

  const scope = await sellerScope(); // redirects to /login or /seller when there is no active membership
  if (!can(scope, "catalog.read")) return new Response("Akses ditolak.", { status: 403, headers: { "Cache-Control": "no-store" } });
  let refused: DomainError;
  try {
    const out = await inventoryCsv(scope, filter);
    return new Response(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="stok-${scope.storeSlug}-${jakartaDate(new Date())}.csv"`,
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
