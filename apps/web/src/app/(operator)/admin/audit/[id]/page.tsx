import { CopyButton } from "@/components/copy-button";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { log } from "@/lib/log";
import { consoleAuditEntry, DomainError, type AuditEntryDetail } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";

export const metadata = { title: "Entri audit" };

const DAY = 86_400_000;
/** A list link around this entry. The list's range is at most 7 days, so three days either side. */
const around = (at: Date, filter: Record<string, string>) =>
  `/admin/audit?${new URLSearchParams({ ...filter, from: new Date(at.getTime() - 3 * DAY).toISOString(), to: new Date(at.getTime() + 3 * DAY).toISOString() })}`;

export default async function AuditEntryPage({ params }: PageProps<"/admin/audit/[id]">) {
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
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: "/admin/audit", label: "Kembali ke audit" }}
        title={e ? `Entri audit #${e.id}` : "Entri audit"}
        description="Satu tindakan staf. Nilai disamarkan menurut daftar yang diizinkan per tindakan; membuka entri ini juga tercatat. Tidak ada ubah atau hapus."
      />
      {state === "unavailable" && (
        <p role="alert" className="rounded-lg border border-destructive/40 p-6">
          <strong className="block">Sumber audit tidak tersedia.</strong>Entri tidak bisa dimuat saat ini. Coba lagi beberapa saat lagi.
        </p>
      )}
      {state === "ok" && !e && (
        <div role="alert" className="rounded-lg border border-dashed p-6">
          <p className="font-medium">Entri tidak ditemukan atau sudah melewati masa simpan.</p>
          <Link href="/admin/audit" className={`${buttonVariants({ variant: "outline", size: "sm" })} mt-3`}>Kembali ke audit</Link>
        </div>
      )}
      {e && detail && (
        <>
          <dl className="grid gap-x-6 gap-y-3 rounded-lg border p-4 text-sm sm:grid-cols-[max-content_1fr]" data-testid="audit-entry">
            <dt className="text-muted-foreground">ID entri</dt>
            <dd className="flex flex-wrap items-center gap-2 font-mono">
              {e.id} <CopyButton value={String(e.id)} label="ID entri" />
            </dd>
            <dt className="text-muted-foreground">Waktu</dt>
            <dd><time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time></dd>
            <dt className="text-muted-foreground">Aktor</dt>
            <dd className="font-mono break-all">{e.actorUserId}</dd>
            <dt className="text-muted-foreground">Tindakan</dt>
            <dd className="font-mono break-all">{e.action}</dd>
            <dt className="text-muted-foreground">Izin</dt>
            <dd className="font-mono break-all">{e.actorCapability ?? "—"}</dd>
            <dt className="text-muted-foreground">Target</dt>
            <dd className="font-mono break-all">{e.subjectKind ? `${e.subjectKind}:${e.subjectId ?? ""}` : "—"}</dd>
            <dt className="text-muted-foreground">Toko</dt>
            <dd>{e.storeId ? <Link href={`/admin/stores/${e.storeId}`} className="font-mono underline underline-offset-4">toko:{e.storeId}</Link> : "—"}</dd>
            <dt className="text-muted-foreground">Kasus</dt>
            <dd className="font-mono break-all">{e.caseId && detail.pivots.case && /^[1-9]\d*$/.test(e.caseId) ? <Link href={`/admin/cases/${e.caseId}`} className="underline underline-offset-4">{e.caseId}</Link> : (e.caseId ?? "—")}</dd>
            <dt className="text-muted-foreground">Hasil</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {e.outcome ? <StatusBadge label={e.outcome === "allowed" ? "Diizinkan" : e.outcome === "denied" ? "Ditolak" : e.outcome} tone={e.outcome === "allowed" ? "success" : e.outcome === "denied" ? "destructive" : "secondary"} /> : "—"}
              {e.accessLevel && <span className="font-mono text-xs text-muted-foreground">{e.accessLevel}</span>}
            </dd>
            <dt className="text-muted-foreground">Rincian</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]" data-testid="audit-fields">
              {Object.entries(e.fields).map(([k, v]) => <span key={k} className="block font-mono text-xs">{k}={v}</span>)}
              {e.reason ?? (Object.keys(e.fields).length === 0 ? <span className="text-muted-foreground">disamarkan</span> : null)}
            </dd>
          </dl>
          <nav aria-labelledby="pivots-heading" className="grid gap-2">
            <h2 id="pivots-heading" className="font-medium">Di sekitar entri ini (3 hari sebelum dan sesudah)</h2>
            <ul className="grid gap-1 text-sm">
              <li><Link href={around(e.createdAt, { actor: e.actorUserId })} className="inline-flex min-h-6 items-center underline underline-offset-4">Tindakan lain oleh aktor ini</Link></li>
              {detail.pivots.subject && e.subjectKind && e.subjectId && (
                <li><Link href={around(e.createdAt, { subjectKind: e.subjectKind, subjectId: e.subjectId })} className="inline-flex min-h-6 items-center underline underline-offset-4">Tindakan lain pada target ini</Link></li>
              )}
              {detail.pivots.case && e.caseId && (
                <li><Link href={around(e.createdAt, { caseId: e.caseId })} className="inline-flex min-h-6 items-center underline underline-offset-4">Tindakan lain dalam kasus ini</Link></li>
              )}
            </ul>
            <p className="text-sm">
              <Link href={`/admin/audit?${new URLSearchParams({ subjectKind: "audit_log", subjectId: String(e.id), from: new Date(detail.readAt.getTime() - 7 * DAY).toISOString(), to: detail.readAt.toISOString() })}`} className="inline-flex min-h-6 items-center underline underline-offset-4">
                Siapa yang membuka entri ini (7 hari terakhir)
              </Link>
            </p>
          </nav>
        </>
      )}
    </section>
  );
}
