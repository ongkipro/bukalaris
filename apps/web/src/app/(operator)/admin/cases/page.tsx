import { OlderPager } from "@/components/pager";
import { Code } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { KeepForm } from "@/components/keep-form";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { StorePicker } from "@/components/store-picker";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { CASE_KIND_LABEL, CASE_PRIORITY, CASE_STATUS_LABEL, CASE_STATUS_TONE, targetLabel } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { tanggalSaja } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { inlineLinkClass } from "@/lib/ui";
import { CASE_KINDS, CASE_STATUSES, hasPlatformCap, listCases } from "@bukalaris/db";
import { PlusIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { openCaseAction } from "./actions";

export const metadata = { title: "Kasus" };
const PETUGAS = { saya: "me", kosong: "none" } as const;
const Nil = ({ children }: { children: string }) => <span className="text-muted-foreground">{children}</span>;

export default async function CasesPage({ searchParams }: PageProps<"/admin/cases">) {
  const g = await consoleGate("/admin/cases");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved, status: rawStatus, cursor, q: rawQ } = sp;
  const petugas = sp.petugas === "saya" || sp.petugas === "kosong" ? sp.petugas : undefined;
  const status = typeof rawStatus === "string" && ["all", ...CASE_STATUSES].includes(rawStatus) ? rawStatus : undefined;
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const kinds = q ? CASE_KINDS.filter((k) => (CASE_KIND_LABEL[k] ?? "").toLowerCase().includes(q.toLowerCase())) : [];
  const href = (over: Record<string, string> = {}) => { const query = new URLSearchParams({ ...(status && { status }), ...(petugas && { petugas }), ...(q && { q }), ...over }); return `/admin/cases${query.size ? `?${query}` : ""}`; };
  const tab = (s?: string) => { const query = new URLSearchParams({ ...(s && { status: s }), ...(petugas && { petugas }), ...(q && { q }) }); return `/admin/cases${query.size ? `?${query}` : ""}`; };
  const list = await allowed(listCases(g.op, { status: status === "all" ? undefined : (status ?? "live"), assignee: petugas && PETUGAS[petugas], q, kinds, cursor: typeof cursor === "string" && /^(\d{1,18}|-)\.[1-9]\d{0,14}$/.test(cursor) ? cursor : undefined }));
  if (list === undefined) return <AccessDenied capability="cases.read" />;
  const canWrite = await hasPlatformCap(g.op, "cases.write");
  const shown = list.items;
  const narrowed = !!(status || petugas || q);

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Kasus"
        action={canWrite && (
          <SidePanel name="baru" title="Buka kasus baru" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Buka kasus baru</>}>
            <PanelBody>
              {sp.umum === "1" && !sp.toko ? (
                <>
                  <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">Kasus umum tidak bisa dipakai untuk tindakan akun.<Link href={href({ panel: "baru" })} scroll={false} className={inlineLinkClass}>Pilih toko</Link></p>
                  <OpenCaseForm />
                </>
              ) : (
                <>
                  <StorePicker op={g.op} capability="cases.write" action="/admin/cases" params={sp} keep={{ status, petugas, q, panel: "baru" }}>{(s) => <OpenCaseForm storeId={s.id} />}</StorePicker>
                  {!sp.toko && <Link href={href({ panel: "baru", umum: "1" })} scroll={false} className={`${inlineLinkClass} w-fit text-sm`}>Kasus umum, tanpa toko</Link>}
                </>
              )}
            </PanelBody>
          </SidePanel>
        )}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <div className="grid gap-4">
        <FilterTabs
          label="Filter status kasus"
          current={status ?? ""}
          items={[
            { value: "", label: "Belum selesai", href: tab(), count: list.counts.live },
            ...CASE_STATUSES.map((s) => ({ value: s, label: CASE_STATUS_LABEL[s]!, href: tab(s), count: list.counts[s] })),
            { value: "all", label: "Semua", href: tab("all"), count: list.counts.all },
          ]}
        />
        {(list.items.length > 0 || petugas || q) && (
          <ListToolbar
            action="/admin/cases"
            keep={{ status }}
            search={{ value: q, label: "Cari kasus", placeholder: "Cari nomor kasus, judul, atau jenis" }}
            filters={[{ name: "petugas", label: "Petugas", icon: <UserIcon />, value: petugas ?? "", options: [{ value: "saya", label: "Kasusku" }, { value: "kosong", label: "Belum ada petugas" }] }]}
          />
        )}
      </div>
      {shown.length === 0 ? (
        narrowed ? (
          <EmptyState filtered title={q ? `Tidak ada kasus yang cocok dengan “${q}”` : petugas === "saya" ? "Tidak ada kasusmu di sini" : petugas ? "Semua kasus di sini sudah ada petugasnya" : "Tidak ada kasus dengan status ini"} action={<Link href="/admin/cases?status=all" className={buttonVariants({ variant: "outline" })}>Lihat semua kasus</Link>} />
        ) : (
          <EmptyState kind="done" title="Beres. Tidak ada yang menunggu." />
        )
      ) : (
        <Table cards stickyHeader aria-label="Daftar kasus">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40%]">Kasus</TableHead>
              <TableHead>Tentang</TableHead>
              <TableHead>Petugas</TableHead>
              <TableHead>Tenggat</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((c) => (
              <TableRow key={c.id} href={`/admin/cases/${c.id}`} data-testid="case-row">
                <TableCell place="name" className="whitespace-normal">
                  <Link href={`/admin/cases/${c.id}`} className="inline-block min-h-6 font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">{c.title}</Link>
                  <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"><span className="font-mono">{c.caseNumber}</span>{CASE_KIND_LABEL[c.kind] ?? c.kind} · dibuka <time dateTime={c.createdAt.toISOString()}>{tanggalSaja(c.createdAt)}</time></span>
                </TableCell>
                <TableCell className="whitespace-normal [overflow-wrap:anywhere]">{c.subjectKind ? <>{c.subject ?? <Code>{c.subjectId}</Code>}<span className="block text-xs text-muted-foreground">{targetLabel(c.subjectKind)}</span></> : <Nil>Tanpa subjek</Nil>}</TableCell>
                <TableCell place="fact" className="whitespace-normal [overflow-wrap:anywhere]">
                  {c.assignee ?? <Nil>Belum ada petugas</Nil>}
                  <span className="text-muted-foreground sm:hidden">{c.subjectKind && <> · {c.subject ?? targetLabel(c.subjectKind)}</>}{c.dueAt && <> · tenggat <time dateTime={c.dueAt.toISOString()}>{tanggalSaja(c.dueAt)}</time></>}</span>
                </TableCell>
                <TableCell>{c.dueAt ? <time dateTime={c.dueAt.toISOString()}>{tanggalSaja(c.dueAt)}</time> : <Nil>Tanpa tenggat</Nil>}</TableCell>
                <TableCell place="state">
                  <span className="flex flex-wrap gap-1.5">
                    {c.overdue && <StatusBadge label="Lewat tenggat" tone="destructive" />}
                    {["high", "urgent"].includes(c.priority) && <StatusBadge label={CASE_PRIORITY[c.priority]!.label} tone={CASE_PRIORITY[c.priority]!.tone} />}
                    <StatusBadge label={CASE_STATUS_LABEL[c.status] ?? c.status} tone={CASE_STATUS_TONE[c.status] ?? "outline"} />
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <OlderPager newest={cursor ? href() : undefined} older={list.nextCursor ? href({ cursor: String(list.nextCursor) }) : undefined} noun="kasus" />
    </section>
  );
}

const OpenCaseForm = ({ storeId }: { storeId?: number }) => (
  <KeepForm action={openCaseAction} className="grid gap-5 text-sm" aria-label="Buka kasus baru">
    {storeId && <><input type="hidden" name="subjectKind" value="store" /><input type="hidden" name="subjectId" value={storeId} /></>}
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid content-start gap-1.5">
        <Label htmlFor="kind">Jenis</Label>
        <NativeSelect id="kind" name="kind" defaultValue="support">
          {CASE_KINDS.map((k) => <option key={k} value={k}>{CASE_KIND_LABEL[k]}</option>)}
        </NativeSelect>
      </div>
      <div className="grid content-start gap-1.5">
        <Label htmlFor="priority">Prioritas</Label>
        <NativeSelect id="priority" name="priority" defaultValue="normal">
          {Object.entries(CASE_PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </NativeSelect>
      </div>
      <div className="grid content-start gap-1.5">
        <Label htmlFor="due">Tenggat (opsional)</Label>
        <Input id="due" name="due" type="date" />
      </div>
    </div>
    <div className="grid gap-1.5">
      <Label htmlFor="title">Judul</Label>
      <Input id="title" name="title" required minLength={3} maxLength={200} aria-describedby="title-help" />
      <p id="title-help" className="text-xs text-muted-foreground">Email, telepon, tautan dan kata sandi dihapus saat disimpan.</p>
    </div>
    <div className="grid gap-1.5">
      <Label htmlFor="reason">Alasan membuka kasus</Label>
      <Input id="reason" name="reason" required minLength={5} maxLength={500} />
    </div>
    <div><SubmitButton pendingText="Membuka…">Buka kasus</SubmitButton></div>
  </KeepForm>
);
