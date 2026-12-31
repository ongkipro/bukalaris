import { Code, ConsoleSection, Panel } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { consoleGate } from "@/lib/console-gate";
import { ACCESS_LEVEL_LABEL, auditLabel, targetLabel } from "@/lib/console-labels";
import { tanggal } from "@/lib/format";
import { log } from "@/lib/log";
import { listReturn } from "@/lib/paging";
import { consoleAuditEntry, DomainError, type AuditEntryDetail } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import { Actor, auditSentence } from "../shared";

export const metadata = { title: "Entri audit" };

const DAY = 86_400_000;
/** A list link around this entry. The list's range is at most 7 days, so three days either side. */
const around = (at: Date, filter: Record<string, string>) =>
  `/admin/audit?${new URLSearchParams({ ...filter, from: new Date(at.getTime() - 3 * DAY).toISOString(), to: new Date(at.getTime() + 3 * DAY).toISOString() })}`;

export default async function AuditEntryPage({ params, searchParams }: PageProps<"/admin/audit/[id]">) {
  const g = await consoleGate("/admin/audit/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  let detail: AuditEntryDetail | null = null;
  let state: "ok" | "unavailable" = "ok";
  try {
    detail = await consoleAuditEntry(g.op, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") return <AccessDenied capability="audit.read" />;
    await log("error", "audit source unavailable", { module: "admin.audit", operation: "consoleAuditEntry", error_name: err instanceof Error ? err.name : "unknown" });
    state = "unavailable";
  }
  const e = detail?.entry;
  // The others stand in the tab this entry stands in.
  const tab: Record<string, string> = detail?.view === "reads" ? { tab: "baca" } : detail?.view === "denied" ? { tab: "ditolak" } : {};

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        back={{ href: listReturn((await searchParams).back, "/admin/audit"), label: "Kembali ke audit" }}
        title={e ? `Entri audit #${e.id}` : "Entri audit"}
        description={e && detail ? auditSentence(e, detail.names) : undefined}
        badge={
          e?.outcome ? (
            <StatusBadge
              label={e.outcome === "allowed" ? "Diizinkan" : e.outcome === "denied" ? "Ditolak" : e.outcome}
              tone={e.outcome === "allowed" ? "success" : e.outcome === "denied" ? "destructive" : "secondary"}
            />
          ) : undefined
        }
      />
      {state === "unavailable" && (
        <EmptyState kind="failed" title="Entri gagal dibaca." />
      )}
      {state === "ok" && !e && (
        <EmptyState kind="none" title="Entri tidak ditemukan atau sudah melewati masa simpan" action={<Link href="/admin/audit" className={buttonVariants({ variant: "outline", size: "sm" })}>Kembali ke audit</Link>} />
      )}
      {e && detail && (
        <>
          <Panel>
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]" data-testid="audit-entry">
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">ID entri</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono">
                  {e.id} <CopyButton value={String(e.id)} label="ID entri" />
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Waktu</dt>
                <dd><time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time></dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Aktor</dt>
                <dd className="grid gap-0.5"><Actor id={e.actorUserId} names={detail.names} />{detail.names.people[e.actorUserId] && <Code>{e.actorUserId}</Code>}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Tindakan</dt>
                <dd className="grid gap-0.5">
                  {auditLabel(e.action) && <span className="font-medium">{auditLabel(e.action)}</span>}
                  <Code>{e.action}</Code>
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Izin</dt>
                <dd className="font-mono break-all">{e.actorCapability ?? "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Target</dt>
                <dd className="grid gap-0.5">
                  {e.subjectKind ? <><span>{targetLabel(e.subjectKind)}</span><Code>{e.subjectKind}:{e.subjectId ?? ""}</Code></> : "—"}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Toko</dt>
                <dd>{e.storeId ? <Link href={`/admin/stores/${e.storeId}`} className="underline underline-offset-4">{detail.names.stores[String(e.storeId)] ?? `ID ${e.storeId}`}</Link> : "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Kasus</dt>
                <dd className="font-mono break-all">
                  {e.caseId && detail.pivots.case && /^[1-9]\d*$/.test(e.caseId) ? <Link href={`/admin/cases/${e.caseId}`} className="underline underline-offset-4">{e.caseId}</Link> : (e.caseId ?? "—")}
                </dd>
              </div>
              {e.accessLevel && (
                <div className="grid gap-0.5">
                  <dt className="text-xs text-muted-foreground">Tingkat akses</dt>
                  <dd>{ACCESS_LEVEL_LABEL[e.accessLevel] ?? e.accessLevel} <Code>{e.accessLevel}</Code></dd>
                </div>
              )}
              <div className="grid gap-0.5 sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Rincian</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere]" data-testid="audit-fields">
                  {Object.entries(e.fields).map(([k, v]) => <span key={k} className="block font-mono text-xs">{k}={v}</span>)}
                  {e.reason ?? (Object.keys(e.fields).length === 0 ? <span className="text-muted-foreground">disamarkan</span> : null)}
                </dd>
              </div>
            </dl>
          </Panel>

          <ConsoleSection id="pivots-heading" title="3 hari sebelum dan sesudahnya">
            <ul className="grid gap-1.5 text-sm">
              <li><Link href={around(e.createdAt, { ...tab, actor: e.actorUserId })} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">Tindakan lain oleh aktor ini</Link></li>
              {detail.pivots.subject && e.subjectKind && e.subjectId && (
                <li><Link href={around(e.createdAt, { ...tab, subjectKind: e.subjectKind, subjectId: e.subjectId })} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">Tindakan lain pada target ini</Link></li>
              )}
              {detail.pivots.case && e.caseId && (
                <li><Link href={around(e.createdAt, { ...tab, caseId: e.caseId })} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">Tindakan lain dalam kasus ini</Link></li>
              )}
              <li className="pt-1">
                <Link href={`/admin/audit?${new URLSearchParams({ tab: "baca", subjectKind: "audit_log", subjectId: String(e.id), from: new Date(detail.readAt.getTime() - 7 * DAY).toISOString(), to: detail.readAt.toISOString() })}`} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11">
                  Siapa yang membuka entri ini (7 hari terakhir)
                </Link>
              </li>
            </ul>
          </ConsoleSection>
        </>
      )}
    </section>
  );
}
