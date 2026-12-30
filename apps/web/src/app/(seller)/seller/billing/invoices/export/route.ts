import { invoiceKindLabel, invoiceStatusLabel, settlementLabel, voidReasonLabel } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { DomainError, exportSellerInvoices, type InvoiceExportWords } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { withError } from "@/lib/errors";

// HTTP-29 (T-71 slice 2, TX-P3): the store's own subscription invoices as a CSV download, generated per request and audited by the service
// (`billing.invoices.export`). A refused range goes back to the SC-31 form with the reason. Only the seller's own request runs it: a navigation
// from another site or a sibling host (a store front) gets the form instead, so nothing outside Bukalaris can cause an export or its audit row.
const WORDS: InvoiceExportWords = { kind: (v) => invoiceKindLabel[v], status: (v) => invoiceStatusLabel[v], source: (v) => settlementLabel[v], voidReason: voidReasonLabel };

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get("from") ?? "";
  const to = req.nextUrl.searchParams.get("to") ?? "";
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") redirect(`/seller/billing/export?${new URLSearchParams({ from, to })}`);
  const scope = await sellerScope(); // redirects to /login or /seller when there is no active membership
  let refused: DomainError;
  try {
    const out = await exportSellerInvoices(scope, { from, to }, WORDS);
    return new Response(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="invoice-langganan-${scope.storeSlug}-${out.from}-${out.to}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    refused = err;
  }
  redirect(withError(`/seller/billing/export?${new URLSearchParams({ from, to })}`, refused.message)); // outside the try: redirect throws; sealed (D-53)
}

/** Next would answer HEAD with the GET handler: a link checker or download manager must not run (and audit) an export. */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
