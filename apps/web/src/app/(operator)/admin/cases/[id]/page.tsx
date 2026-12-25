import { AskButton } from "@/components/ask-button";
import { KeepForm } from "@/components/keep-form";
import { Capped } from "@/components/pager";
import { Code, ConsoleSection, Facts, Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StaffPicker } from "@/components/staff-picker";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { consoleGate } from "@/lib/console-gate";
import { CASE_KIND_LABEL, CASE_PRIORITY, CASE_RESOLUTION, CASE_STATUS_LABEL, CASE_STATUS_TONE, reasonText, targetLabel } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { ACTION_KIND_LABEL, ACTION_STATUS_LABEL, savedText, statusLabel } from "@/lib/governance";
import { checkRowClass, inlineLinkClass } from "@/lib/ui";
import { CASE_TRANSITIONS, caseNeighbours, getCase, hasPlatformCap, jakartaDate, type CaseStatus } from "@bukalaris/db";
import { ShieldAlertIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../access-denied";
import { addNoteAction, assignCaseAction, handOverCaseAction, moveCaseAction, rescheduleCaseAction } from "../actions";
import { LIST_PARAMS, openedFrom } from "../../opened-from";
import { caseListFilter } from "../list-filter";
import { keepPanelClass } from "../open-case-panel";

const MOVE_LABEL: Record<string, string> = { in_progress: "Kerjakan", waiting: "Tandai menunggu", resolved: "Selesaikan", closed: "Tutup kasus", open: "Buka kembali" };

const REASON = { name: "reason", label: "Alasan", minLength: 5, maxLength: 500 };
const or = (v: string, none: string) => (v === "-" ? none : v);

/** A stored system note (`status open -> in_progress: why`) in words. */
const moved = (body: string) => body
  .replace(/^status (\w+) -> (\w+)/, (_, a: string, b: string) => `Status: ${CASE_STATUS_LABEL[a] ?? a} → ${CASE_STATUS_LABEL[b] ?? b}`)
  .replace(/^assignee (.+?) -> (.+?): /, (_, a: string, b: string) => `Petugas: ${or(a, "belum ada")} → ${or(b, "belum ada")}: `)
  .replace(/^(priority \w+ -> \w+, )?due (\S+) -> ([\d/]+|-): /, (_, first: string | undefined, a: string, b: string) => `${first ?? ""}Tenggat: ${or(a, "tanpa")} → ${or(b, "tanpa")}: `)
  .replace(/^priority (\w+) -> (\w+)/, (_, a: string, b: string) => `Prioritas: ${CASE_PRIORITY[a]?.label ?? a} → ${CASE_PRIORITY[b]?.label ?? b}`);

const SUBJECT_PAGE: Record<string, string> = { store: "/admin/stores/", user: "/admin/accounts/seller/", affiliate: "/admin/affiliates/" };
function Subject({ kind, id, name }: { kind: string; id: string; name: string | null }) {
  const text = name ?? <Code>{id}</Code>;
  return <>{SUBJECT_PAGE[kind] ? <Link href={`${SUBJECT_PAGE[kind]}${encodeURIComponent(id)}`} className={inlineLinkClass}>{text}</Link> : text}<span className="block text-xs text-muted-foreground">{targetLabel(kind)}</span></>;
}

export default async function CaseDetailPage({ params, searchParams }: PageProps<"/admin/cases/[id]">) {
  const g = await consoleGate("/admin/cases/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved, back } = await searchParams;
  const caseId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const c = Number.isSafeInteger(caseId) ? await allowed(getCase(g.op, caseId)) : null;
  if (c === undefined) return <AccessDenied capability="cases.read" />;
  if (!c) notFound();
  const from = openedFrom(back, "/admin/cases", LIST_PARAMS.cases);
  const [canWrite, beside] = await Promise.all([hasPlatformCap(g.op, "cases.write"), caseNeighbours(g.op, c.id, caseListFilter(from.sp))]);
  const moves = CASE_TRANSITIONS[c.status as CaseStatus];
  const chip = <StatusBadge label={CASE_STATUS_LABEL[c.status] ?? c.status} tone={CASE_STATUS_TONE[c.status] ?? "outline"} />;
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: from.href, label: "Semua kasus" }}
        neighbours={from.beside(beside, (id) => `/admin/cases/${id}`)}
        title={c.title}
        description={<span className="font-mono">{c.caseNumber}</span>}
        more={[c.subjectKind === "user" && !!c.subjectId && moves.length > 0 && c.status !== "resolved" && g.caps.includes("break_glass.approve") && { label: "Minta akses darurat", icon: <ShieldAlertIcon />, href: `/admin/staff/break-glass?${new URLSearchParams({ user: c.subjectId, case: c.caseNumber, panel: "minta" })}` }]}
        action={canWrite && moves.length > 0 ? (
          <SidePanel name="status" title="Ubah status kasus" triggerVariant="default" trigger="Ubah status">
            <KeepForm action={moveCaseAction.bind(null, c.id, from.href, c.status as CaseStatus)} className={`${keepPanelClass} group/move`} aria-label="Ubah status kasus">
              <PanelBody>
                <fieldset className="grid gap-1">
                  <legend className="mb-1 font-medium">Langkah berikutnya</legend>
                  {moves.map((to) => <label key={to} className={checkRowClass}><input type="radio" name="to" value={to} required defaultChecked={moves.length === 1} className="mt-0.5 size-4 shrink-0 accent-primary" />{MOVE_LABEL[to]}</label>)}
                </fieldset>
                {moves.includes("resolved") && (
                  <div className="hidden gap-1.5 group-has-[input[value=resolved]:checked]/move:grid">
                    <Label htmlFor="resolutionCode">Penyelesaian</Label>
                    <NativeSelect id="resolutionCode" name="resolutionCode" defaultValue="answered">{Object.entries(CASE_RESOLUTION).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
                  </div>
                )}
                <div className="grid gap-1.5"><Label htmlFor="reason">Alasan</Label><Input id="reason" name="reason" required minLength={5} maxLength={500} /></div>
              </PanelBody>
              <PanelFooter><SubmitButton className="max-sm:h-11" pendingText="Menyimpan…">Simpan status</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        ) : undefined}
        badge={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {chip}
            {c.overdue && <StatusBadge label="Lewat tenggat" tone="destructive" />}
          </span>
        }
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Panel className="lg:col-start-2 lg:row-start-1">
          <Facts
            items={[
              ["Tentang", c.subjectKind ? <Subject key="s" kind={c.subjectKind} id={c.subjectId!} name={c.subject} /> : "Tanpa subjek"],
              ["Jenis", CASE_KIND_LABEL[c.kind] ?? c.kind],
              ["Petugas", c.assignee ?? "Belum ada petugas"],
              ["Prioritas", CASE_PRIORITY[c.priority]?.label ?? c.priority],
              ["Tenggat", c.dueAt ? <time key="t" dateTime={c.dueAt.toISOString()}>{tanggal(c.dueAt)}</time> : "Tanpa tenggat"],
              !!c.resolutionCode && ["Penyelesaian", CASE_RESOLUTION[c.resolutionCode] ?? <Code key="r">{c.resolutionCode}</Code>],
            ]}
          />
          {canWrite && c.status !== "closed" && (
            <div className="flex flex-wrap items-center gap-2">
              {c.assigneeUserId
                ? <AskButton action={assignCaseAction.bind(null, c.id, from.href, c.assigneeUserId, false)} label="Lepas" title="Lepas kasus ini?" message="Kasus kembali ke antrean tanpa petugas." ask={REASON} />
                : <AskButton action={assignCaseAction.bind(null, c.id, from.href, null, true)} label="Ambil" title="Ambil kasus ini?" ask={REASON} />}
              <SidePanel name="oper" title="Oper kasus" triggerVariant="outline" trigger="Oper">
                <KeepForm action={handOverCaseAction.bind(null, c.id, from.href, c.assigneeUserId)} className={keepPanelClass} aria-label="Oper kasus">
                  <PanelBody>
                    <div className="grid gap-1.5"><Label htmlFor="assigneeId">Petugas baru</Label><StaffPicker id="assigneeId" name="assigneeId" defaultValue="" required op={g.op} capability="cases.write" holding="cases.write" /></div>
                    <div className="grid gap-1.5"><Label htmlFor="oper-reason">Alasan</Label><Input id="oper-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  </PanelBody>
                  <PanelFooter><SubmitButton className="max-sm:h-11" pendingText="Mengoper…">Oper kasus</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
              <SidePanel name="tenggat" title="Prioritas dan tenggat" triggerVariant="outline" trigger="Ubah tenggat">
                <KeepForm action={rescheduleCaseAction.bind(null, c.id, from.href, { priority: c.priority, dueAt: c.dueAt })} className={keepPanelClass} aria-label="Prioritas dan tenggat">
                  <PanelBody>
                    <div className="grid gap-1.5"><Label htmlFor="case-priority">Prioritas</Label><NativeSelect id="case-priority" name="priority" defaultValue={c.priority}>{Object.entries(CASE_PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</NativeSelect></div>
                    <div className="grid gap-1.5"><Label htmlFor="case-due">Tenggat (opsional)</Label><Input id="case-due" name="due" type="date" defaultValue={c.dueAt ? jakartaDate(c.dueAt) : ""} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="due-reason">Alasan</Label><Input id="due-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  </PanelBody>
                  <PanelFooter><SubmitButton className="max-sm:h-11" pendingText="Menyimpan…">Simpan</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
            </div>
          )}
        </Panel>
        <ConsoleSection id="riwayat" title="Riwayat" className="lg:col-start-1 lg:row-start-1">
          {canWrite && c.status !== "closed" && (
            <KeepForm action={addNoteAction.bind(null, c.id, from.href)} className="grid gap-2">
              <Label htmlFor="body">Tambah catatan</Label>
              <Textarea id="body" name="body" required maxLength={2000} rows={3} aria-describedby="body-help" />
              <p id="body-help" className="text-xs text-muted-foreground">Tidak bisa diubah. Kontak, tautan dan nomor panjang dibuang saat disimpan.</p>
              <div><SubmitButton size="sm" variant="outline" className="max-sm:h-11" pendingText="Menyimpan…">Simpan catatan</SubmitButton></div>
            </KeepForm>
          )}
          <Timeline
            label="Riwayat kasus"
            shown={15}
            items={[
              ...c.notes.map((n) => ({ key: `n${n.id}`, at: n.createdAt, text: n.kind === "system" ? <strong className="font-medium">{moved(n.body)}</strong> : n.body, note: <span className="text-xs text-muted-foreground">{n.author}</span> })),
              ...c.actions.map((a) => ({ key: `a${a.id}`, at: a.createdAt, text: <strong className="font-medium">{ACTION_KIND_LABEL[a.actionKind] ?? a.actionKind}: {(ACTION_STATUS_LABEL[a.status] ?? a.status).toLowerCase()}</strong>, note: a.resultCode && <Code>{a.resultCode}</Code> })),
              ...c.events.map((e) => ({ key: `e${e.id}`, at: e.createdAt, text: <strong className="font-medium">{targetLabel(e.subjectKind)}: {statusLabel(e.fromStatus)} → {statusLabel(e.toStatus)}</strong>, note: <span className="text-xs text-muted-foreground">{reasonText(e.reasonCode)}</span> })),
              { key: "open", at: c.createdAt, text: <strong className="font-medium">Kasus dibuka</strong> },
            ]}
          />
          <Capped shown={Math.max(c.actions.length, c.events.length)} cap={50}>semuanya tercatat di audit</Capped>
        </ConsoleSection>
      </div>
    </section>
  );
}
