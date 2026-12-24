import type { PaletteHit } from "@/components/command-palette";
import { invoiceStatusLabel } from "@/lib/billing";
import { CASE_KIND_LABEL, CASE_STATUS_LABEL } from "@/lib/console-labels";
import { consoleGate } from "@/lib/console-gate";
import { rupiah } from "@/lib/format";
import { ISSUE_STATUS_LABEL } from "@/lib/governance";
import { consoleInvoices, issueByNumber, listCases, listStores } from "@bukalaris/db";

const FOUND = 5;
/** `PaletteHit` with the records only this console has. */
type Hit = Omit<PaletteHit, "kind"> & { kind: PaletteHit["kind"] | "case" | "invoice" | "issue" };

/**
 * Behind the console's search field: stores by name, slug or ID, and cases, invoices and problem reports by number, each only for who may read it. People
 * are looked up on their own audited page, never here.
 */
export async function GET(request: Request) {
  const g = await consoleGate("/admin/search");
  const headers = { "cache-control": "private, no-store" };
  if (!g.ok) return Response.json({ hits: [] }, { status: 403, headers });
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  if (!q) return Response.json({ hits: [] }, { headers });
  const { op, caps } = g;
  const number = q.replace(/^#/, "");
  const numbered = /\d/.test(number); // a name is no number: it finds stores only
  const [stores, cases, invoices, issue] = await Promise.all([
    caps.includes("tenants.read") ? listStores(op, { q }).then((r) => r.stores) : null,
    numbered && caps.includes("cases.read") ? listCases(op, { q: number }).then((r) => r.items.filter((c) => c.caseNumber.toLowerCase().includes(number.toLowerCase()))) : [],
    numbered && caps.includes("billing.read") ? consoleInvoices(op, { q: number }).then((r) => r.invoices.filter((i) => i.number.toLowerCase().includes(number.toLowerCase()))) : [],
    /^[1-9]\d{0,14}$/.test(number) && caps.includes("ops.issues.manage") ? issueByNumber(op, Number(number)) : null,
  ]);
  const hits: Hit[] = [
    ...cases.slice(0, FOUND).map((c) => ({ kind: "case" as const, href: `/admin/cases/${c.id}`, label: c.caseNumber, note: `${CASE_KIND_LABEL[c.kind] ?? c.kind} · ${CASE_STATUS_LABEL[c.status] ?? c.status}` })),
    ...invoices.slice(0, FOUND).map((i) => ({ kind: "invoice" as const, href: `/admin/billing/invoices/${i.id}`, label: i.number, note: `${i.storeName} · ${invoiceStatusLabel[i.status]}`, amount: rupiah(i.totalIdr) })),
    ...(issue ? [{ kind: "issue" as const, href: `/admin/issues/${issue.id}`, label: `Laporan #${issue.id}`, note: `${issue.pageTitle} · ${ISSUE_STATUS_LABEL[issue.status] ?? issue.status}` }] : []),
    ...(stores?.slice(0, FOUND) ?? []).map((s) => ({ kind: "store" as const, href: `/admin/stores/${s.id}`, label: s.name, note: `${s.slug} · ID ${s.id}${s.status === "suspended" ? " · ditangguhkan" : ""}` })),
    ...(stores ? [{ kind: "store" as const, href: `/admin/stores?${new URLSearchParams({ q })}`, label: `Cari toko “${q}”` }] : []),
  ];
  return Response.json({ hits }, { headers });
}
