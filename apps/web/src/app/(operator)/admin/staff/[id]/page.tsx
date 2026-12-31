import { KeepForm, type KeepFormState } from "@/components/keep-form";
import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, SectionNav, SettingRow } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Capped } from "@/components/pager";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { TickedCount } from "@/components/ticked";
import { Timeline } from "@/components/timeline";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { APPROVAL_ACTION_LABEL, APPROVAL_STATUS, byArea, capabilityLabel, GRANT_SOURCE_LABEL } from "@/lib/console-labels";
import { allowed } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { REASON_CODES, savedText } from "@/lib/governance";
import { CAPABILITY_CATALOGUE, hasPlatformCap, liveApproval, staffDetail, staffGrantRequests } from "@bukalaris/db";
import { PlusIcon } from "lucide-react";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { listReturn } from "@/lib/paging";
import { AccessDenied } from "../../access-denied";
import { deactivateAction, executeMfaResetAction, giveAction, reactivateAction, requestMfaResetAction, revokeAction, revokeSessionsAction, runGrantAction } from "../actions";
import { GrantRow, isSensitive } from "../grant-row";
import { keepPanelClass } from "../../cases/open-case-panel";

export const metadata = { title: "Detail staf" };

export default async function StaffDetailPage({ params, searchParams }: PageProps<"/admin/staff/[id]">) {
  const g = await consoleGate("/admin/staff/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved, back } = await searchParams;
  const d = /^[A-Za-z0-9_-]{8,64}$/.test(id) ? await allowed(staffDetail(g.op, id)) : null;
  if (d === undefined) return <AccessDenied capability="staff.read" />;
  if (!d) notFound();
  const manage = await hasPlatformCap(g.op, "staff.manage");
  const own = d.userId === g.userId;
  const change = manage && !own;
  const active = d.status === "active";
  const requests = manage ? await staffGrantRequests(g.op, d.userId) : [];
  const held = new Set(d.grants.map((gr) => gr.capability));
  const grantable = CAPABILITY_CATALOGUE.filter((c) => c.phase !== "P2" && !held.has(c.name)).map((c) => ({ capability: c.name }));
  const resetRequest = change ? await liveApproval(g.op, { actionKey: "staff.mfa_reset", targetKind: "staff", targetId: d.userId }) : null;
  const reset = resetRequest && (d.pendingMfaResets.find((r) => r.approvalRequestId === resetRequest.id) ?? null);

  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: listReturn(back, "/admin/staff", ["status", "q", "mfa", "page"]), label: "Semua staf" }}
        title={d.name}
        badge={
          <span className="inline-flex flex-wrap gap-1.5">
            <StatusBadge label={active ? "Aktif" : "Dinonaktifkan"} tone={active ? "success" : "destructive"} />
            {!d.mfaEnrolled && <StatusBadge label="Tanpa verifikasi dua langkah" tone="warning" />}
          </span>
        }
        description={<><span className="break-all">{d.email}</span>{own && ". Izinmu sendiri tidak bisa kamu ubah sendiri."}</>}
        action={change && active && (
          <SidePanel name="beri" title="Beri izin" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Beri izin</>}>
            <KeepForm action={giveAction.bind(null, d.userId)} className={keepPanelClass} aria-label="Beri izin">
              <PanelBody>
                <div className="grid gap-1.5">
                  <Label htmlFor="capability">Izin</Label>
                  <NativeSelect id="capability" name="capability" aria-describedby="capability-help">
                    {byArea(grantable).map(({ area, items }) => <optgroup key={area} label={area}>{items.map((c) => <option key={c.capability} value={c.capability}>{capabilityLabel(c.capability)}{isSensitive(c.capability) ? " (sensitif)" : ""}</option>)}</optgroup>)}
                  </NativeSelect>
                  <p id="capability-help" className="text-xs text-muted-foreground">Izin sensitif menunggu persetujuan orang kedua.</p>
                </div>
                <div className="grid gap-1.5"><Label htmlFor="hours">Berlaku berapa jam</Label><Input id="hours" name="hours" type="number" min={1} placeholder="Kosongkan untuk tetap" /></div>
                <div className="grid gap-1.5"><Label htmlFor="grant-reason">Alasan</Label><Input id="grant-reason" name="reason" required minLength={5} maxLength={500} /></div>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Menyimpan…">Beri izin</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
        )}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <SectionNav
        items={[
          ...(requests.length > 0 ? [["permintaan", "Permintaan"] as const] : []),
          ...(change ? [["status", "Akun staf"] as const] : []),
          ["izin", `Izin (${d.grants.length})`],
          ["riwayat", "Riwayat"],
        ]}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          {requests.length > 0 && (
            <ConsoleSection id="permintaan" title="Izin sensitif yang diminta">
              {requests.map((r) => (
                <ApprovalStep
                  key={r.id}
                  request={r}
                  ask={null}
                  facts={[["Izin", <>{capabilityLabel(r.capability)} <Code>{r.capability}</Code></>], ["Berlaku", r.until ? `sampai ${tanggal(r.until)}` : "Tetap"], ["Alasan", r.reason]]}
                  run={runGrantAction.bind(null, d.userId)}
                  runLabel="Berikan izin"
                  confirm={{ title: `Berikan izin ${capabilityLabel(r.capability)}?`, message: "Semua sesi staf ini berakhir, jadi ia perlu masuk lagi." }}
                />
              ))}
            </ConsoleSection>
          )}
          {change && (
            <ConsoleSection id="status" title="Akun staf">
              <div className="divide-y">
                {active && (
                  <SettingRow title="Sesi" note={d.lastSessionAt ? <>Terbaru <time dateTime={d.lastSessionAt.toISOString()}>{tanggal(d.lastSessionAt)}</time></> : "Tidak sedang masuk."}>
                    <ReasonPanel name="sesi" title="Akhiri semua sesi" action={revokeSessionsAction.bind(null, d.userId)} label="Akhiri sesi" note="Staf ini langsung keluar dari semua perangkat." />
                  </SettingRow>
                )}
                {active && (
                  <SettingRow
                    title="Verifikasi dua langkah"
                    note={d.mfaEnrolled ? "Aktif." : "Belum aktif."}
                  >
                    <ApprovalStep
                      request={reset && resetRequest}
                      ask={<ReasonPanel name="reset" title="Minta reset verifikasi dua langkah" trigger="Minta reset" action={requestMfaResetAction.bind(null, d.userId)} label="Minta reset" note="Staf pengelola kedua harus menyetujuinya dulu." idempotent />}
                      facts={resetRequest ? [["Alasan", resetRequest.reason]] : []}
                      run={executeMfaResetAction.bind(null, d.userId, reset?.supportActionId ?? 0)}
                      runLabel="Jalankan reset"
                      confirm={{ title: `Reset verifikasi dua langkah ${d.name}?`, message: "Semua sesinya berakhir. Ia mendaftar lagi saat masuk berikutnya." }}
                    />
                  </SettingRow>
                )}
                {d.openRequests.length > 0 && (
                  <SettingRow title="Permintaan yang masih terbuka" note={d.openRequests.map((r) => <span key={r.id} className="block [overflow-wrap:anywhere]">#{r.id} {APPROVAL_ACTION_LABEL[r.actionKey] ?? r.actionKey}, {(APPROVAL_STATUS[r.status]?.[0] ?? r.status).toLowerCase()}</span>)}>{null}</SettingRow>
                )}
                <SettingRow title={active ? "Nonaktifkan staf" : "Aktifkan kembali"} note={active ? "Semua izin, permintaan dan sesinya langsung berakhir." : "Izin tidak ikut kembali. Berikan lagi yang perlu."}>
                  <ReasonPanel name="status" title={active ? "Nonaktifkan staf" : "Aktifkan kembali"} trigger={active ? "Nonaktifkan" : "Aktifkan kembali"} action={(active ? deactivateAction : reactivateAction).bind(null, d.userId)} label={active ? "Nonaktifkan" : "Aktifkan kembali"} note={active ? "Semua izin, permintaan persetujuan dan sesinya langsung berakhir." : undefined} danger={active} codes />
                </SettingRow>
              </div>
            </ConsoleSection>
          )}

          <ConsoleSection id="izin" title={`Izin (${d.grants.length})`} empty={d.grants.length === 0 && "Belum punya izin."}>
            <form action={revokeAction.bind(null, d.userId)} className="group/izin grid gap-5 text-sm" aria-label="Izin staf">
              <CsrfField />
              {byArea(d.grants).map(({ area, items }) => (
                <fieldset key={area} className="grid gap-1">
                  <legend className="text-xs font-medium text-muted-foreground">{area}</legend>
                  <ul className="divide-y">{items.map((gr) => <GrantRow key={gr.capability} {...gr} tick={change} />)}</ul>
                </fieldset>
              ))}
              {change && (
                <div className="flex flex-wrap items-end gap-3 border-t bg-card pt-3 group-has-[input[name=capabilities]:checked]/izin:sticky group-has-[input[name=capabilities]:checked]/izin:bottom-0 group-has-[input[name=capabilities]:checked]/izin:z-10 group-has-[input[name=capabilities]:checked]/izin:-mx-4 group-has-[input[name=capabilities]:checked]/izin:rounded-b-xl group-has-[input[name=capabilities]:checked]/izin:px-4 group-has-[input[name=capabilities]:checked]/izin:py-3 group-has-[input[name=capabilities]:checked]/izin:shadow-[0_-6px_16px_-6px_rgba(24,27,52,0.12)] sm:group-has-[input[name=capabilities]:checked]/izin:-mx-6 sm:group-has-[input[name=capabilities]:checked]/izin:px-6">
                  <div className="grid min-w-0 flex-1 basis-56 gap-1.5"><Label htmlFor="cabut-alasan">Alasan mencabut</Label><Input id="cabut-alasan" name="reason" required minLength={5} maxLength={500} /></div>
                  <ConfirmSubmit variant="outline" title="Cabut izin yang dicentang?" message="Semua sesi staf ini berakhir.">Cabut<TickedCount name="capabilities" /></ConfirmSubmit>
                </div>
              )}
            </form>
          </ConsoleSection>
        </div>

        <ConsoleSection id="riwayat" title="Riwayat izin" empty={d.events.length === 0 && "Belum ada."}>
          <Timeline
            label="Riwayat izin"
            items={d.events.map((e) => ({ key: String(e.id), at: e.createdAt, text: <>{e.action === "grant" ? "Diberikan" : "Dicabut"}: {capabilityLabel(e.capability)}</>, note: <span className="text-xs text-muted-foreground">{GRANT_SOURCE_LABEL[e.source] ?? e.source}{!e.actorUserId && ", di luar produk"}</span> }))}
          />
          <Capped shown={d.events.length} cap={30}>semuanya tercatat di audit</Capped>
        </ConsoleSection>
      </div>
    </section>
  );
}

/** One thing done to the account with a reason, beside the page. */
function ReasonPanel({ name, title, trigger, action, label, note, danger = false, codes = false, idempotent = false }: { name: string; title: string; trigger?: string; action: (prev: KeepFormState, f: FormData) => Promise<KeepFormState>; label: string; note?: string | undefined; danger?: boolean; codes?: boolean; idempotent?: boolean }) {
  return (
    <SidePanel name={name} title={title} description={note} triggerVariant="outline" triggerSize="sm" trigger={trigger ?? label}>
      <KeepForm action={action} className={keepPanelClass} aria-label={title}>
        <PanelBody>
          {idempotent && <input type="hidden" name="idempotencyKey" value={randomUUID()} />}
          {codes ? (
            <div className="grid gap-1.5"><Label htmlFor={`${name}-kode`}>Kode alasan</Label><NativeSelect id={`${name}-kode`} name="reasonCode">{REASON_CODES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</NativeSelect></div>
          ) : <input type="hidden" name="reasonCode" value="staff_change" />}
          <div className="grid gap-1.5"><Label htmlFor={`${name}-alasan`}>Alasan</Label><Input id={`${name}-alasan`} name="reason" required minLength={5} maxLength={500} /></div>
        </PanelBody>
        <PanelFooter><SubmitButton variant={danger ? "destructive" : "default"} pendingText="Menyimpan…">{label}</SubmitButton></PanelFooter>
      </KeepForm>
    </SidePanel>
  );
}
