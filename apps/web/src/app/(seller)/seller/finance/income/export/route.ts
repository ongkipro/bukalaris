import { sellerScope } from "@/lib/context";
import { withError } from "@/lib/errors";
import { can, DomainError, sellerIncomeCsv } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { resolveExportRange } from "../../../_lib/period";
import { incomeFilterOf } from "../filter";

/**
 * Per-order income CSV download (T-168): owner only (`finance.read`).
 * Follows the billing invoice export contract (`billing/invoices/export/route.ts`): same security headers,
 * same `sec-fetch-site` guard against cross-site/sibling-host triggers, `HEAD` refused with 405.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const site = req.headers.get("sec-fetch-site");
  const backParams = new URLSearchParams();
  for (const k of ["period", "from", "to"]) {
    const v = params.get(k);
    if (v) backParams.set(k, v);
  }
  const filter = incomeFilterOf(Object.fromEntries(params));
  for (const [k, v] of Object.entries(filter)) backParams.set(k, v);
  const backUrl = backParams.size ? `/seller/finance/income?${backParams}` : "/seller/finance/income";
  if (site === "cross-site" || site === "same-site") redirect(backUrl);

  const scope = await sellerScope(); // redirects to /login or /seller when there is no active membership
  if (!can(scope, "finance.read")) {
    return new Response("Akses ditolak.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  let refused: DomainError;
  try {
    const now = new Date();
    const { input, fromDay, toDay } = resolveExportRange(params, now, "30d");
    const out = await sellerIncomeCsv(scope, input, now, filter);
    return new Response(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="penghasilan-${scope.storeSlug}-${fromDay}-${toDay}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    if (err.code === "forbidden") {
      return new Response("Akses ditolak.", { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    refused = err;
  }
  redirect(withError(backUrl, refused.message)); // outside the try: redirect throws; sealed (D-53)
}

/** Next would answer HEAD with the GET handler: a link checker or download manager must not run an export. */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
