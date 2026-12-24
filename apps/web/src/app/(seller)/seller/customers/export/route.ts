import { requirePortalCsrf } from "@/lib/auth-csrf";
import { seller } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { stepUpWithCode } from "@/lib/step-up";
import { can, customersCsv, customersExportStepUp, DomainError, jakartaDate } from "@bukalaris/db";
import type { NextRequest } from "next/server";
import { customerBack, customerFilterOf } from "../segments";

/**
 * The customer list as a CSV, with the filter of the page (T-196): the store owner only, with a fresh 6-digit code. A POST, so the code is never in an
 * address and no link can start it. The panel (`export-form.tsx`) asks for JSON and shows a refusal in place; a plain form post goes back to the same view.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => new FormData());
  const back = customerBack(form.get("back"));
  try {
    const site = req.headers.get("sec-fetch-site");
    if (site === "cross-site" || site === "same-site") throw new DomainError("csrf", "Sesi formulir berubah. Muat ulang halaman, lalu coba lagi.");
    await requirePortalCsrf(form);
    const { ctx } = await seller();
    if (!ctx.ok || !can(ctx.scope, "privacy.manage")) throw new DomainError("forbidden", "Akses ditolak.");
    const { scope } = ctx;
    const code = form.get("code");
    const proofId = await stepUpWithCode(scope, typeof code === "string" ? code : "", customersExportStepUp(scope));
    const out = await customersCsv(scope, customerFilterOf(Object.fromEntries(new URLSearchParams(back.split("?")[1]))), proofId);
    return new Response(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pelanggan-${scope.storeSlug}-${jakartaDate(new Date())}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Export-Rows": String(out.rows),
        ...(out.truncated && { "X-Export-Truncated": "1" }),
      },
    });
  } catch (err) {
    const error = userError(err);
    if (req.headers.get("accept") !== "application/json") return new Response(null, { status: 303, headers: { Location: withError(back, error), "Cache-Control": "no-store" } });
    const kind = err instanceof DomainError ? err.code : "";
    return Response.json({ error }, { status: kind === "rate_limited" ? 429 : kind === "forbidden" || kind === "csrf" ? 403 : 400, headers: { "Cache-Control": "no-store" } });
  }
}
