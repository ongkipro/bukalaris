import { KeepForm } from "@/components/keep-form";
import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { capabilityLabel } from "@/lib/console-labels";
import { angka, tanggal } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { checkRowClass } from "@/lib/ui";
import { BREAK_GLASS_ALLOWLIST, breakGlassRequests, breakGlassStarts, listBreakGlass } from "@bukalaris/db";
import { AccessDenied } from "../../access-denied";
import { activateBreakGlassAction, requestBreakGlassAction, revokeBreakGlassAction } from "./actions";
import { keepPanelClass } from "../../cases/open-case-panel";

export const metadata = { title: "Akses darurat" };
const STATE = { active: { label: "Aktif", tone: "warning" }, revoked: { label: "Dicabut", tone: "destructive" }, expired: { label: "Berakhir", tone: "secondary" } } as const;

export default async function BreakGlassPage({ searchParams }: PageProps<"/admin/staff/break-glass">) {
  const g = await consoleGate("/admin/staff/break-glass");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
  const list = await allowed(listBreakGlass(g.op, parsePage(sp.page)));
  if (list === undefined) return <AccessDenied capability="break_glass.approve" />;
  const [userId, caseNumber] = [String(sp.user ?? ""), String(sp.case ?? "")];
  const [requests, { starts, from }] = await Promise.all([breakGlassRequests(g.op), breakGlassStarts(g.op, userId && caseNumber ? { userId, caseNumber } : undefined)]);
  const { grants } = list;

  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: "/admin/staff", label: "Staf dan izin" }}
        title="Akses darurat"
        action={starts.length > 0 && (
          <SidePanel name="minta" title="Minta akses darurat" description="Orang kedua harus menyetujuinya. Semua pembaca audit diberi tahu." trigger="Minta akses darurat">
            <KeepForm action={requestBreakGlassAction} className={keepPanelClass} aria-label="Minta akses darurat">
              <PanelBody>
                <div className="grid gap-1.5">
                  <Label htmlFor="start">Akun dan kasus</Label>
                  <NativeSelect id="start" name="start" defaultValue={from ? `${from.caseNumber}:${from.userId}` : undefined}>
                    {starts.map((o) => <option key={`${o.caseNumber}:${o.userId}`} value={`${o.caseNumber}:${o.userId}`}>{o.name}, kasus {o.caseNumber}</option>)}
                  </NativeSelect>
                </div>
                <fieldset className="grid gap-1">
                  <legend className="mb-1 font-medium">Izin yang dipinjam</legend>
                  {BREAK_GLASS_ALLOWLIST.map((c) => <label key={c} className={checkRowClass}><Checkbox name="capabilities" value={c} defaultChecked={c === "accounts.reveal"} className="mt-0.5" />{capabilityLabel(c)}</label>)}
                </fieldset>
                <div className="grid gap-1.5"><Label htmlFor="minutes">Lama (menit, paling lama 60)</Label><Input id="minutes" name="minutes" type="number" min={1} max={60} defaultValue={30} required /></div>
                <div className="grid gap-1.5"><Label htmlFor="reason">Alasan</Label><Input id="reason" name="reason" required minLength={5} maxLength={500} defaultValue={from ? `Menangani kasus ${from.caseNumber}` : undefined} /></div>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Meminta…">Minta persetujuan</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        )}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      {starts.length === 0 && <p className="text-sm text-muted-foreground">Akses darurat dimulai dari kasus terbuka tentang satu akun. Belum ada kasus seperti itu.</p>}

      {requests.length > 0 && (
        <ConsoleSection id="permintaan" title="Permintaan">
          {requests.map((r) => (
            <ApprovalStep
              key={r.id}
              request={r}
              ask={null}
              facts={[["Akun", r.name], ["Kasus", r.caseNumber], ["Izin yang dipinjam", r.capabilities.map(capabilityLabel).join(", ")], ["Lama", `${angka(Math.round(r.durationSeconds / 60))} menit`], ["Alasan", r.reason]]}
              run={activateBreakGlassAction}
              runLabel="Mulai akses darurat"
              confirm={{ title: "Mulai akses darurat?", message: `Waktu ${angka(Math.round(r.durationSeconds / 60))} menit langsung berjalan. Semua pembaca audit diberi tahu.` }}
            />
          ))}
        </ConsoleSection>
      )}

      {grants.length === 0 ? (
        <EmptyState title="Belum ada akses darurat" />
      ) : (
        <Table cards stickyHeader aria-label="Akses darurat berjalan dan riwayat">
          <TableHeader><TableRow><TableHead>Akun</TableHead><TableHead>Izin yang dipinjam</TableHead><TableHead>Waktu</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Tindakan</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {grants.map((e) => {
              const state = STATE[e.state];
              return (
                <TableRow key={e.id} data-testid={`bg-${e.id}`}>
                  <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]"><span className="font-medium">{e.targetName}</span><span className="block text-xs text-muted-foreground">Kasus {e.caseId}</span></TableCell>
                  <TableCell place="fact" className="whitespace-normal">{e.capabilities.map(capabilityLabel).join(", ")}<span className="block text-muted-foreground sm:hidden"><time dateTime={e.startsAt.toISOString()}>{tanggal(e.startsAt)}</time> – <time dateTime={e.expiresAt.toISOString()}>{tanggal(e.expiresAt)}</time></span></TableCell>
                  <TableCell className="whitespace-normal"><time dateTime={e.startsAt.toISOString()}>{tanggal(e.startsAt)}</time> – <time dateTime={e.expiresAt.toISOString()}>{tanggal(e.expiresAt)}</time></TableCell>
                  <TableCell place="state"><span className="flex flex-wrap gap-1.5"><StatusBadge label={state.label} tone={state.tone} />{e.reviewedAt && <StatusBadge label="Ditinjau" tone="outline" />}</span></TableCell>
                  <TableCell place="step" className="text-right">
                    {e.state === "active" && (
                      <form action={revokeBreakGlassAction.bind(null, e.id)}>
                        <CsrfField />
                        <ConfirmSubmit variant="outline" size="sm" title="Cabut akses darurat ini?" message="Akses langsung berakhir dan tidak bisa dilanjutkan.">Cabut</ConfirmSubmit>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="akses darurat" href={(n) => `/admin/staff/break-glass${n > 1 ? `?page=${n}` : ""}`} />
    </section>
  );
}
