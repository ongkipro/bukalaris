import { requirePortalCsrf } from "@/lib/auth-csrf";
import { seller } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { DomainError, openWhatsAppRecovery } from "@bukalaris/db";
import type { NextRequest } from "next/server";

const LIST = "/seller/customers/carts";

/** The view the form stood in; only the parameters of this list are taken from it. */
function viewOf(back: FormDataEntryValue | null) {
  const asked = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  const query = new URLSearchParams(["tab", "q", "kontak", "page"].flatMap((k) => (asked.get(k) ? [[k, asked.get(k)!]] : [])));
  return query.size ? `${LIST}?${query}` : LIST;
}

/**
 * "Hubungi lewat WhatsApp" (SC-26): stamp "WA dibuka" on this store's abandoned session and go to `wa.me` with the prefilled message and a signed resume
 * link, valid for 7 days or until the session's 30-day purge, whichever is sooner, on the store's own host (`storeLinks`, ADR-0014 decision 7). The
 * session id is a row id of THIS store (RLS); another store's id is simply not found. A route and not a Server Action, because an action's form cannot open
 * a tab of its own. The policy's `form-action 'self'` refuses a redirect of a form to another site, so a small page goes on instead.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => new FormData());
  try {
    await requirePortalCsrf(form);
    const { ctx } = await seller();
    if (!ctx.ok) throw new DomainError("forbidden", "Akses ditolak.");
    const { url } = await openWhatsAppRecovery(ctx.scope, Number(form.get("id")));
    return new Response(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>WhatsApp</title></head><body><a href="${url}">Buka WhatsApp</a></body></html>`, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Refresh: `0;url=${url}` },
    });
  } catch (err) {
    return new Response(null, { status: 303, headers: { Location: withError(viewOf(form.get("back")), userError(err)), "Cache-Control": "no-store" } });
  }
}
