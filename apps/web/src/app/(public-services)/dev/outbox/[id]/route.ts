import { listOutbox, mailHtml, platformDb } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { outboxOpen } from "../_open";

/** One mail of the local outbox as its reader sees it (D-123). It needs inline styles, so it carries its own policy: no script, nothing but our pictures. */
export async function GET(_: Request, { params }: RouteContext<"/dev/outbox/[id]">) {
  if (!(await outboxOpen())) notFound();
  const id = Number((await params).id);
  const mail = (await listOutbox(platformDb())).find((m) => m.id === id);
  if (!mail?.textBody) notFound();
  return new Response(mail.htmlBody ?? mailHtml(mail.subject, mail.textBody), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox allow-popups allow-top-navigation-by-user-activation" },
  });
}
