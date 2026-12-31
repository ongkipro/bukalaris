import { Code } from "@/components/console-section";
import { DateRange } from "@/components/date-range";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar, type ListFilter } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { OlderPager } from "@/components/pager";
import { PanelBody } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StorePicker } from "@/components/store-picker";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { ACCESS_LEVEL_LABEL, auditActionsNamed, capabilityLabel, FIELD_CLASS_LABEL, PURPOSE_LABEL, TARGET_KINDS, targetLabel } from "@/lib/console-labels";
import { angka, dayEnd, dayStart, tanggal } from "@/lib/format";
import { log } from "@/lib/log";
import { consoleAccessEvents, consoleAudit, DAY_MS, DomainError, jakartaDate, PLATFORM_CAPABILITIES, staffChoices, storeChoices, type AccessEventView, type AuditEntry, type AuditPage, type OperatorScope } from "@bukalaris/db";
import { FolderIcon, HashIcon, KeyRoundIcon, StoreIcon, TargetIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ZodError } from "zod";
import { AccessDenied } from "../access-denied";
import { openedAt } from "../opened-from";
import { Actor, auditSentence } from "./shared";

export const metadata = { title: "Audit" };

const TABS = [["", "Perubahan"], ["baca", "Pembacaan"], ["ditolak", "Ditolak"], ["data", "Akses data pribadi"]] as const;
const VIEW = { "": "changes", baca: "reads", ditolak: "denied" } as const;
const KEYS = ["tab", "q", "actor", "capability", "subjectKind", "subjectId", "storeId", "caseId", "from", "to", "cursor"] as const;
type Query = Record<(typeof KEYS)[number], string>;
const MAX_DAYS = 7;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const g = await consoleGate("/admin/audit");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const q = Object.fromEntries(KEYS.map((k) => [k, first(sp[k])])) as Query;
  const tab = TABS.find(([t]) => t === q.tab)?.[0] ?? "";
  const qs = (over: Partial<Record<keyof Query, string | undefined>>) => {
    const p = new URLSearchParams();
    for (const k of KEYS) {
      const v = k in over ? over[k] : q[k];
      if (v) p.set(k, v);
    }
    return p.size ? `/admin/audit?${p}` : "/admin/audit";
  };
  // A store chosen in the panel becomes the filter, and the panel is closed.
  if (tab !== "data" && typeof sp.toko === "string" && /^[1-9]\d{0,14}$/.test(sp.toko)) redirect(qs({ storeId: sp.toko, cursor: undefined }));
  return (
    <section className="grid gap-6">
      <PageHeader title="Audit" description="Membuka halaman ini juga tercatat." />
      <FilterTabs label="Jenis catatan audit" current={tab} items={TABS.map(([value, label]) => ({ value, label, href: value === "data" ? "/admin/audit?tab=data" : qs({ tab: value, cursor: undefined }) }))} />
      {tab === "data" ? <PersonalData op={g.op} cursor={q.cursor} /> : <Entries op={g.op} q={q} view={VIEW[tab]} qs={qs} params={sp} />}
    </section>
  );
}

const Unread = () => <EmptyState kind="failed" title="Audit gagal dibaca. Ini bukan berarti tidak ada tindakan." />;

async function Entries({ op, q, view, qs, params }: { op: OperatorScope; q: Query; params: Record<string, string | string[] | undefined>; view: "changes" | "reads" | "denied"; qs: (over: Partial<Record<keyof Query, string | undefined>>) => string }) {
  let page: AuditPage | null = null;
  let invalid: string | null = null;
  try {
    page = await consoleAudit(op, { ...q, q: q.q.slice(0, 100), actions: q.q ? auditActionsNamed(q.q) : [], from: dayStart(q.from), to: dayEnd(q.to), view, limit: 50 });
  } catch (err) {
    if (err instanceof DomainError && err.code !== "forbidden") invalid = err.message;
    else if (err instanceof ZodError) invalid = err.issues[0]?.message ?? "Filter tidak valid.";
    else await log("error", "audit source unavailable", { module: "admin.audit", operation: "consoleAudit", error_name: err instanceof Error ? err.name : "unknown" });
  }
  const staff = await staffChoices(op, "audit.read");
  const store = /^[1-9]\d{0,14}$/.test(q.storeId) ? (await storeChoices(op, "audit.read", { id: Number(q.storeId) })).chosen : null;
  const now = new Date();
  const today = jakartaDate(now);
  const daysAgo = (n: number) => jakartaDate(new Date(now.getTime() - n * DAY_MS));
  const presets = [
    { value: "24h", label: "24 jam terakhir", from: undefined, to: undefined },
    { value: "today", label: "Hari ini", from: today, to: today },
    { value: "yesterday", label: "Kemarin", from: daysAgo(1), to: daysAgo(1) },
    { value: "7d", label: "7 hari terakhir", from: daysAgo(MAX_DAYS - 1), to: today },
  ];
  const current = presets.find((p) => (p.from ?? "") === q.from && (p.to ?? "") === q.to)?.value ?? "custom";
  // Set by a link from one entry: shown, and taken away with its own X.
  const pinned = (name: "actor" | "subjectId" | "storeId" | "caseId", label: string, icon: ListFilter["icon"], text: string): ListFilter[] => (q[name] ? [{ name, label, icon, value: q[name], options: [{ value: q[name], label: text }] }] : []);
  const hasFilter = Boolean(q.q || q.actor || q.capability || q.subjectKind || q.subjectId || q.storeId || q.caseId);
  const keep = KEYS.flatMap((k) => (q[k] && !["from", "to", "cursor"].includes(k) ? [[k, q[k]] as const] : []));

  return (
    <>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-[1_1_15rem]">
          <ListToolbar
            action="/admin/audit"
            keep={{ tab: q.tab, from: q.from, to: q.to }}
            search={{ value: q.q, label: "Cari di audit", placeholder: "Tindakan atau ID target" }}
            filters={[
              ...(q.actor && !staff.some((s) => s.userId === q.actor) ? pinned("actor", "Pelaku", <UserIcon />, q.actor) : [{ name: "actor", label: "Pelaku", icon: <UserIcon />, value: q.actor, options: staff.map((s) => ({ value: s.userId, label: s.name })) }]),
              { name: "subjectKind", label: "Target", icon: <TargetIcon />, value: q.subjectKind, options: TARGET_KINDS },
              { name: "capability", label: "Izin", icon: <KeyRoundIcon />, value: q.capability, options: PLATFORM_CAPABILITIES.map((c) => ({ value: c, label: capabilityLabel(c) })) },
              ...pinned("subjectId", "ID target", <HashIcon />, q.subjectId),
              ...pinned("storeId", "Toko", <StoreIcon />, store?.name ?? `Toko #${q.storeId}`),
              ...pinned("caseId", "Kasus", <FolderIcon />, q.caseId),
            ]}
          >
            <DateRange
              action="/admin/audit"
              presets={presets.map((p) => ({ value: p.value, label: p.label, href: qs({ from: p.from, to: p.to, cursor: undefined }) }))}
              current={current}
              from={jakartaDate(page?.from ?? now)}
              to={jakartaDate(page?.to ?? now)}
              today={today}
              maxDays={MAX_DAYS}
              keep={keep}
            />
          </ListToolbar>
        </div>
        {!q.storeId && (
          <SidePanel name="toko" title="Pilih toko" triggerVariant="outline" trigger={<><StoreIcon data-icon="inline-start" aria-hidden />Toko</>}>
            <PanelBody><StorePicker op={op} capability="audit.read" action="/admin/audit" params={params} keep={{ ...Object.fromEntries(keep), from: q.from, to: q.to, panel: "toko" }}>{() => null}</StorePicker></PanelBody>
          </SidePanel>
        )}
      </div>
      {invalid && <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-destructive">{invalid}</p>}
      {page === null ? !invalid && <Unread /> : (
        <>
          {page.items.length === 0 ? (
            <EmptyState filtered title={hasFilter ? "Tidak ada catatan yang cocok" : "Tidak ada catatan di rentang ini"} action={hasFilter ? <Link href={qs({ q: undefined, actor: undefined, capability: undefined, subjectKind: undefined, subjectId: undefined, storeId: undefined, caseId: undefined, cursor: undefined })} className={buttonVariants({ variant: "outline" })}>Hapus filter</Link> : undefined} />
          ) : <EntryTable here={qs({})} page={page} fold={view === "reads"} />}
          <p className="text-xs text-muted-foreground" data-testid="freshness"><time dateTime={page.from.toISOString()}>{tanggal(page.from)}</time> – <time dateTime={page.to.toISOString()}>{tanggal(page.to)}</time></p>
          <OlderPager newest={q.cursor ? qs({ cursor: undefined }) : undefined} older={page.nextCursor ? qs({ from: page.from.toISOString(), to: page.to.toISOString(), cursor: page.nextCursor }) : undefined} noun="audit" />
        </>
      )}
    </>
  );
}

/** Equal readings one after another, only within this page: the same person, action and target. */
function folded(items: readonly AuditEntry[]) {
  const same = (a: AuditEntry, b: AuditEntry) => a.actorUserId === b.actorUserId && a.action === b.action && a.subjectKind === b.subjectKind && a.subjectId === b.subjectId && a.storeId === b.storeId;
  const groups: [AuditEntry, ...AuditEntry[]][] = [];
  for (const e of items) {
    const last = groups.at(-1);
    if (last && same(last[0], e)) last.push(e);
    else groups.push([e]);
  }
  return groups;
}

const Open = ({ e, here, children }: { e: AuditEntry; here: string; children: ReactNode }) => <Link href={openedAt(`/admin/audit/${e.id}`, here)} className="relative inline-block min-h-6 underline-offset-4 hover:underline">{children}<span className="sr-only">, entri #{e.id}</span></Link>;
function EntryTable({ page, fold, here }: { page: AuditPage; fold: boolean; here: string }) {
  const groups = fold ? folded(page.items) : page.items.map((e): [AuditEntry, ...AuditEntry[]] => [e]);
  /** Whose record it is, where the target itself does not say so. */
  const ofStore = (e: AuditEntry) => (e.storeId && e.subjectKind && e.subjectKind !== "store" ? page.names.stores[e.storeId] : undefined);
  return (
    <Table cards stickyHeader aria-label="Catatan audit">
      <TableHeader><TableRow><TableHead className="w-[55%]">Tindakan</TableHead><TableHead>Pelaku</TableHead><TableHead>Waktu</TableHead></TableRow></TableHeader>
      <TableBody>
        {groups.map(([e, ...more]) => (
          <TableRow key={e.id} href={openedAt(`/admin/audit/${e.id}`, here)} data-testid="audit-row" data-action={e.action}>
            <TableCell place="name" className="align-top whitespace-normal [overflow-wrap:anywhere]">
              <span className="font-medium"><Open e={e} here={here}>{auditSentence(e, page.names)}</Open></span>
              {(ofStore(e) || e.reason || Object.keys(e.fields).length > 0) && <span className="line-clamp-2 text-xs text-muted-foreground">{[ofStore(e), ...Object.entries(e.fields).map(([k, v]) => (k === "count" && /^\d+$/.test(String(v)) ? `${angka(Number(v))} baris` : `${k}=${v}`)), e.reason].filter(Boolean).join(" · ")}</span>}
              {more.length > 0 && (
                <details className="text-xs">
                  <summary className="min-h-6 w-fit cursor-pointer py-1 font-medium text-primary underline-offset-4 hover:underline">{more.length + 1} kali</summary>
                  <ul className="grid gap-1">{more.map((m) => <li key={m.id}><Open e={m} here={here}><time dateTime={m.createdAt.toISOString()}>{tanggal(m.createdAt)}</time></Open></li>)}</ul>
                </details>
              )}
            </TableCell>
            <TableCell place="fact" className="align-top"><span className="block max-w-44 truncate" title={page.names.people[e.actorUserId] ?? e.actorUserId}><Actor id={e.actorUserId} names={page.names} /></span></TableCell>
            <TableCell place="state" className="align-top text-muted-foreground"><time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const ACCESS_PAGE = 50;
async function PersonalData({ op, cursor }: { op: OperatorScope; cursor: string }) {
  let events: AccessEventView[];
  try {
    events = await consoleAccessEvents(op, { limit: ACCESS_PAGE + 1, before: /^\d{1,15}$/.test(cursor) ? cursor : undefined });
  } catch (err) {
    await log("error", "audit source unavailable", { module: "admin.audit", operation: "consoleAccessEvents", error_name: err instanceof Error ? err.name : "unknown" });
    return <Unread />;
  }
  const shown = events.slice(0, ACCESS_PAGE);
  return (
    <>
      {shown.length === 0 ? <EmptyState kind="none" title="Belum ada data pribadi yang dibuka" /> : (
        <Table cards stickyHeader aria-label="Akses data pribadi">
          <TableHeader><TableRow><TableHead className="w-[45%]">Data</TableHead><TableHead>Keperluan</TableHead><TableHead>Pelaku</TableHead><TableHead>Waktu</TableHead></TableRow></TableHeader>
          <TableBody>
            {shown.map((e) => (
              <TableRow key={e.id} data-testid="access-row">
                <TableCell place="name" className="align-top whitespace-normal [overflow-wrap:anywhere]">
                  <span className="font-medium">{FIELD_CLASS_LABEL[e.fieldClass] ?? e.fieldClass}, {(ACCESS_LEVEL_LABEL[e.accessLevel] ?? e.accessLevel).toLowerCase()}</span>
                  <span className="block text-xs text-muted-foreground">{targetLabel(e.targetKind)} {e.targetId === "queue" ? "Antrean" : e.targetId === "all" ? "Semua" : <Code>{e.targetId}</Code>}</span>
                </TableCell>
                <TableCell place="fact" className="align-top whitespace-normal">{PURPOSE_LABEL[e.purposeCode] ?? e.purposeCode}{e.caseId && /^[1-9]\d{0,14}$/.test(e.caseId) ? <>, <Link href={`/admin/cases/${e.caseId}`} className="underline underline-offset-4">kasus {e.caseId}</Link></> : e.caseId && `, kasus ${e.caseId}`}</TableCell>
                <TableCell place="amount" className="align-top whitespace-normal [overflow-wrap:anywhere]">{e.actorName ?? <Code>{e.actorUserId}</Code>}</TableCell>
                <TableCell place="state" className="align-top text-muted-foreground"><time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <OlderPager newest={cursor ? "/admin/audit?tab=data" : undefined} older={events.length > ACCESS_PAGE ? `/admin/audit?tab=data&cursor=${shown.at(-1)!.id}` : undefined} noun="akses" />
    </>
  );
}
