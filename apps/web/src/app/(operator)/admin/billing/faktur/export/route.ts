import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleGate } from "@/lib/console-gate";
import { userError, withError } from "@/lib/errors";
import { DomainError, exportFakturCsv } from "@bukalaris/db";

/** HTTP-57 (T-202): the invoices that still need a faktur, with the full tax data of their buyers. A POST with the form token, so no link starts it and the reason is in no address. A refusal answers the panel's script in JSON and the plain form with its page. */
export async function POST(request: Request) {
  const g = await consoleGate("/admin/billing/faktur/export", "tax.manage");
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (!g.ok) return Response.json({ error: "Akses ditolak." }, { status: 403, headers });
  try {
    const form = await request.formData().catch(() => new FormData());
    await requirePortalCsrf(form);
    const text = (k: string) => { const v = form.get(k); return typeof v === "string" ? v : ""; };
    const out = await exportFakturCsv(g.op, { from: text("from"), to: text("to"), reason: text("reason") });
    return new Response(out.csv, {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="faktur-${out.from}-${out.to}.csv"`, "X-Export-Rows": String(out.rows) },
    });
  } catch (err) {
    const kind = err instanceof DomainError ? err.code : "";
    const error = userError(err);
    if (request.headers.get("accept")?.includes("text/html")) return new Response(null, { status: 303, headers: { ...headers, Location: withError("/admin/billing/faktur?panel=unduh", error) } });
    return Response.json({ error }, { status: kind === "forbidden" || kind === "csrf" ? 403 : 400, headers });
  }
}
