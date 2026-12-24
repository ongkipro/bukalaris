import { portalCommissionLabel, ledgerFilter, ledgerHref, withNext } from "@/lib/affiliate";
import { affiliateSession } from "@/lib/context";
import { withError } from "@/lib/errors";
import { db, DomainError, ownCommissionCsv } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

/**
 * The commission ledger as CSV (HTTP-43), narrowed by the same address as the page. The signed-in affiliate's own rows only. Same contract as the
 * seller's income export: no-store, no cross-site or sibling-host trigger, `HEAD` refused.
 */
export async function GET(req: NextRequest) {
  const filter = ledgerFilter((k) => req.nextUrl.searchParams.get(k));
  const back = ledgerHref(filter);
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") redirect(back);
  const s = await affiliateSession();
  if (!s) redirect(withNext("/affiliate/login", back));
  if (!s.ctx.ok) return new Response("Akses ditolak.", { status: 403, headers: { "Cache-Control": "no-store" } });
  let refused: DomainError;
  try {
    const csv = await ownCommissionCsv(db(), s.ctx.affiliate.id, filter, portalCommissionLabel);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="komisi-${filter.month ?? "semua"}.csv"`,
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

/** Next would answer HEAD with the GET handler: a link checker must not run an export. */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
