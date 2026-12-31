import { KeepForm } from "@/components/keep-form";
import { ConsoleSection, Nothing, Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Timeline } from "@/components/timeline";
import { StatusBadge } from "@/components/status-badge";
import { StaffPicker } from "@/components/staff-picker";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { ISSUE_CATEGORY_LABEL, ISSUE_LIST_PARAMS, ISSUE_SEVERITY_LABEL, ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABEL, ISSUE_STATUS_TONE } from "@/lib/governance";
import { consoleIssues, ISSUE_TRANSITIONS, issueNeighbours, logWindowAround, type IssueStatus } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ZodError } from "zod";
import { AccessDenied } from "../../access-denied";
import { openedFrom } from "../../opened-from";
import { assignIssueAction, takeIssueAction, transitionIssueAction } from "../actions";
import { issueListFilter } from "../list-filter";

export const metadata = { title: "Detail laporan" };

const EVENT_KIND_LABEL: Record<string, string> = {
  note: "Catatan ditambahkan",
  view: "Laporan dibuka",
  export: "Laporan diekspor",
};
const personOf = (people: Record<string, string>, id: string | null) => (id === null ? "belum ada" : (people[id] ?? "staf yang sudah pergi"));
const issueStatus = (s: string | null) => (s === null ? "—" : (ISSUE_STATUS_LABEL[s] ?? s));

/** Text and context render only as text nodes (no HTML, no markdown): `{value}` in JSX is escaped by React. */
export default async function IssueDetailPage({ params, searchParams }: PageProps<"/admin/issues/[id]">) {
  const g = await consoleGate("/admin/issues/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const n = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const data = Number.isSafeInteger(n) && n > 0 ? await consoleIssues(g.op, { id: n }) : undefined;
  const r = data?.items[0];
  if (!r) notFound();
  const c = r.context;
  const { error, saved, back } = await searchParams;
  const from = openedFrom(back, "/admin/issues", ISSUE_LIST_PARAMS);
  // An address typed by hand may hold a filter that does not exist: then there is no list to stand in.
  const beside = await issueNeighbours(g.op, r.id, issueListFilter(from.sp).filter).catch((err) => { if (err instanceof ZodError) return { previous: null, next: null }; throw err; });

  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: from.href, label: "Semua laporan" }}
        neighbours={from.beside(beside, (x) => `/admin/issues/${x}`)}
        title={`Laporan #${r.id}`}
        badge={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <StatusBadge label={ISSUE_SEVERITY_LABEL[r.severity] ?? r.severity} tone={ISSUE_SEVERITY_TONE[r.severity] ?? "secondary"} />
            <StatusBadge label={ISSUE_STATUS_LABEL[r.status] ?? r.status} tone={ISSUE_STATUS_TONE[r.status] ?? "secondary"} />
          </span>
        }
        description={
          <>
            Halaman <span className="font-mono">{r.pageId === "unmapped" ? "tidak terpetakan" : r.pageId}</span> · rute <span className="font-mono">{r.route}</span> · <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
          </>
        }
      />
      <Notice error={error} saved={saved} savedText="Perubahan tersimpan dan tercatat di audit." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          <Panel>
            <p className="text-sm font-medium">{r.pageTitle} · {r.pageTask}</p>
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]">
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Jenis / tingkat</dt>
                <dd>
                  {ISSUE_CATEGORY_LABEL[r.category] ?? r.category} (<span className="font-mono text-xs">{r.category}</span>) · {ISSUE_SEVERITY_LABEL[r.severity] ?? r.severity} (<span className="font-mono text-xs">{r.severity}</span>)
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <StatusBadge label={ISSUE_STATUS_LABEL[r.status] ?? r.status} tone={ISSUE_STATUS_TONE[r.status] ?? "secondary"} />
                  <span className="font-mono text-xs text-muted-foreground">{r.status}</span>
                </dd>
              </div>
              <div className="grid gap-0.5 sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Deskripsi{r.scrubbed ? " (sudah dibersihkan)" : ""}</dt>
                <dd className="break-words whitespace-pre-wrap" data-testid="description">{r.description}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Kontrol</dt>
                <dd className="font-mono break-all">{r.controlId ?? (c.controlName ? `${c.controlRole ?? ""} ${c.controlName}` : "—")}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Event log terkait</dt>
                <dd className="flex flex-wrap gap-2">
                  {r.linkedLogEventIds.length
                    ? r.linkedLogEventIds.map((logId) =>
                        g.caps.includes("logs.read") ? <Link className="underline underline-offset-4" href={`/admin/logs/${logId}`} key={logId}>Event #{logId}</Link> : <span key={logId}>Event #{logId}</span>,
                      )
                    : "—"}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Catatan penyelesaian</dt>
                <dd className="break-words">{r.resolutionNote ?? "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Duplikat dari</dt>
                <dd>{r.duplicateOf ? <Link className="underline underline-offset-4" href={`/admin/issues/${r.duplicateOf}`}>#{r.duplicateOf}</Link> : "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">Rilis / Viewport</dt>
                <dd className="font-mono break-all tabular-nums">{c.release ?? "—"} · {c.viewport ? `${c.viewport.width} × ${c.viewport.height}` : "—"}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">User agent / konteks parsial</dt>
                <dd className="text-xs text-muted-foreground break-all">{c.userAgent || "—"} · Parsial: {c.partial ? "Ya" : "Tidak"}</dd>
              </div>
            </dl>
          </Panel>

          <ConsoleSection id="req" title="Permintaan terakhir">
            {c.recentRequests.length === 0 ? (
              <Nothing>Tidak dikirim.</Nothing>
            ) : (
              <ul className="divide-y text-sm">
                {c.recentRequests.map((q, i) => (
                  <li key={i} className="py-2.5 font-mono text-xs [overflow-wrap:anywhere]" data-testid="request-entry">
                    {q.method} {q.route} → {q.status} ·{" "}
                    {g.caps.includes("logs.read") ? <Link className="underline underline-offset-4" href={`/admin/logs?${new URLSearchParams({ requestId: q.requestId, ...logWindowAround(r.createdAt) })}`}>{q.requestId}</Link> : q.requestId}
                  </li>
                ))}
              </ul>
            )}
          </ConsoleSection>

          <ConsoleSection id="err" title="Error klien dan aksi gagal">
            {c.recentClientErrors.length + c.failedActions.length === 0 ? (
              <Nothing>Tidak dikirim.</Nothing>
            ) : (
              <ul className="divide-y text-sm">
                {c.recentClientErrors.map((e, i) => <li key={`e${i}`} className="py-2.5 text-xs [overflow-wrap:anywhere]">{e.name}: {e.message}</li>)}
                {c.failedActions.map((a, i) => <li key={`a${i}`} className="py-2.5 font-mono text-xs">{a.name} → {a.code}</li>)}
              </ul>
            )}
          </ConsoleSection>
        </div>

        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="triage" title="Pemeriksaan dan penugasan" className="gap-6">
            {!r.assigneeId && (
              <form action={takeIssueAction.bind(null, r.id, from.href, "report")}>
                <CsrfField />
                <SubmitButton variant="outline" pendingText="Mengambil…">Ambil sendiri</SubmitButton>
              </form>
            )}
            <KeepForm action={assignIssueAction.bind(null, r.id, from.href, r.assigneeId)} className="grid min-w-0 content-start gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="issue-assignee">Penanggung jawab</Label>
                <StaffPicker id="issue-assignee" name="assigneeId" defaultValue={r.assigneeId ?? ""} op={g.op} capability="ops.issues.manage" holding="ops.issues.manage" empty="Belum ditugaskan" />
              </div>
              <div><SubmitButton variant="outline" pendingText="Menyimpan…">Simpan penugasan</SubmitButton></div>
            </KeepForm>

            <KeepForm action={transitionIssueAction.bind(null, r.id, from.href, r.status as IssueStatus)} className="group/status grid min-w-0 content-start gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="issue-status-next">Status berikut</Label>
                <NativeSelect id="issue-status-next" name="to">
                  {ISSUE_TRANSITIONS[r.status as IssueStatus].map((s) => (
                    <option key={s} value={s}>{ISSUE_STATUS_LABEL[s] ?? s}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="issue-note">Catatan penyelesaian</Label>
                <Textarea id="issue-note" name="note" maxLength={2000} rows={3} aria-describedby="note-help" />
              </div>
              <p id="note-help" className="text-xs text-muted-foreground">Wajib untuk menutup laporan. Jangan tulis data pribadi atau kredensial.</p>
              <div className="hidden gap-1.5 group-has-[option[value=duplicate]:checked]/status:grid">
                <Label htmlFor="issue-dup">Nomor target duplikat</Label>
                <Input id="issue-dup" type="number" min={1} name="duplicateOf" />
              </div>
              <div><SubmitButton pendingText="Menyimpan…">Simpan status</SubmitButton></div>
            </KeepForm>
          </ConsoleSection>

          <ConsoleSection id="duplikat" title="Kemungkinan duplikat">
            {data!.duplicates.length ? (
              <ul className="divide-y text-sm">
                {data!.duplicates.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <Link className="font-medium underline underline-offset-4" href={`/admin/issues/${d.id}`}>#{d.id}</Link>
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusBadge label={ISSUE_STATUS_LABEL[d.status] ?? d.status} tone={ISSUE_STATUS_TONE[d.status] ?? "secondary"} />
                      {d.status !== "duplicate" && ISSUE_TRANSITIONS[r.status as IssueStatus].includes("duplicate") && (
                        <KeepForm action={transitionIssueAction.bind(null, r.id, from.href, r.status as IssueStatus)} className="grid gap-2">
                          <input type="hidden" name="to" value="duplicate" />
                          <input type="hidden" name="duplicateOf" value={d.id} />
                          <input type="hidden" name="note" value={`Duplikat dari #${d.id}`} />
                          <SubmitButton variant="outline" size="sm" pendingText="Menandai…">Tandai duplikat<span className="sr-only"> dari #{d.id}</span></SubmitButton>
                        </KeepForm>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Nothing>Tidak ada dengan kunci yang sama.</Nothing>
            )}
          </ConsoleSection>

          <ConsoleSection id="peristiwa" title="Riwayat">
            <Timeline
              label="Riwayat laporan"
              items={data!.events.map((e) => ({
                key: String(e.id),
                at: e.createdAt,
                text: e.kind === "status" ? `Status: ${issueStatus(e.fromValue)} ke ${issueStatus(e.toValue)}` : e.kind === "assign" ? `Penanggung jawab: ${personOf(data!.people, e.fromValue)} ke ${personOf(data!.people, e.toValue)}` : (EVENT_KIND_LABEL[e.kind] ?? e.kind),
                note: <span className="text-xs text-muted-foreground">{personOf(data!.people, e.actorUserId)}{e.reason && <span className="block">{e.reason}</span>}</span>,
              }))}
            />
          </ConsoleSection>
        </div>
      </div>
    </section>
  );
}
