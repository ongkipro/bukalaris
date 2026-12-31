import { ApprovalStep } from "@/components/approval-step";
import { Capped } from "@/components/pager";
import { CaseReasonFields, CaseSelect } from "@/components/case-reason-fields";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, Panel, SectionNav } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { consoleGate } from "@/lib/console-gate";
import { MAIL_LABEL, reasonText } from "@/lib/console-labels";
import { tanggal } from "@/lib/format";
import { ACTION_KIND_LABEL, ACTION_STATUS_LABEL, savedText, statusLabel } from "@/lib/governance";
import { accountDiagnostics, DomainError, hasPlatformCap, liveApproval, ownRevealGrants, type AccountDiagnostics } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../../access-denied";
import { OpenCasePanel } from "../../../cases/open-case-panel";
import { AccountAction, AccountStep } from "../../account-action";
import { executeMfaResetAction, requestMfaResetAction, revealAction, revokeSessionsAction, startRecoveryAction, suspendAction } from "../../actions";

export const metadata = { title: "Detail akun" };

/** Taken by the provider is not read by the person, and a later bounce is not received (D-106). */
const MAIL_STATE = {
  accepted: ["Diterima penyedia email", "success"],
  pending: ["Menunggu", "secondary"],
  unknown: ["Belum diketahui", "warning"],
  bounced: ["Ditolak alamat tujuan", "destructive"],
  failed: ["Gagal", "destructive"],
  expired: ["Kedaluwarsa", "secondary"],
} as const;

export default async function AccountDetailPage({ params, searchParams }: PageProps<"/admin/accounts/[kind]/[id]">) {
  const g = await consoleGate("/admin/accounts/[kind]/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { kind, id } = await params;
  const { error, saved } = await searchParams;
  let d: AccountDiagnostics;
  try {
    d = await accountDiagnostics(g.op, kind, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") return <AccessDenied capability="accounts.read" />;
    if (err instanceof DomainError && err.code === "not_found") notFound(); // unknown account, staff identity or unsupported kind: no existence hint
    throw err;
  }
  const [canSupport, canSuspend, canReveal, canCase] = await Promise.all([
    hasPlatformCap(g.op, "accounts.support"),
    hasPlatformCap(g.op, "accounts.suspend"),
    hasPlatformCap(g.op, "accounts.reveal"),
    hasPlatformCap(g.op, "cases.write"),
  ]);
  const grants = canReveal ? [] : await ownRevealGrants(g.op, d.id);
  const request = canSupport ? await liveApproval(g.op, { actionKey: "mfa.reset", targetKind: "user", targetId: d.id }) : null;
  const reset = request && d.actions.find((a) => a.approvalRequestId === request.id);
  const here = `/admin/accounts/seller/${d.id}`;
  const shown = (f: "email" | "name") => d.revealed.find((r) => r.field === f);
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: "/admin/accounts", label: "Cari akun" }}
        title="Akun seller"
        badge={<StatusBadge label={d.status === "suspended" ? "Ditangguhkan" : "Aktif"} tone={d.status === "suspended" ? "destructive" : "success"} />}
        description={<>Referensi <span className="font-mono">{d.id}</span></>}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <Panel>
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3 [overflow-wrap:anywhere]" data-testid="diagnostik">
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Nama</dt><dd data-testid="nama">{shown("name")?.value ?? d.maskedName}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Email</dt><dd data-testid="email">{shown("email")?.value ?? d.maskedEmail}{d.emailVerified ? "" : " (belum terverifikasi)"}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Verifikasi dua langkah</dt><dd>{d.mfaEnrolled ? "Ya" : "Tidak"}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Sesi aktif</dt><dd className="tabular-nums" data-testid="sesi">{d.activeSessions}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Sesi terbaru</dt><dd>{d.lastSessionAt ? <time dateTime={d.lastSessionAt.toISOString()}>{tanggal(d.lastSessionAt)}</time> : "—"}</dd></div>
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Peran toko</dt><dd>{d.storeOwner ? "Pemilik toko" : "Anggota tim"}</dd></div>
        </dl>
        {d.revealed.length > 0 && (
          <p role="status" className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-xs text-warning">
            <strong>Data pribadi sedang diungkap ({d.revealed.map((r) => (r.field === "email" ? "Email" : "Nama")).join(", ")})</strong> sampai <time dateTime={d.revealed[0]!.expiresAt.toISOString()}>{tanggal(d.revealed[0]!.expiresAt)}</time>. Setiap pembacaan tercatat.
          </p>
        )}
      </Panel>
      <SectionNav
        items={[
          ["kasus", "Kasus"],
          ...(reset ? [["menunggu", "Reset MFA"] as const] : []),
          ...(canSupport || canReveal || grants.length > 0 ? [["tindakan", "Tindakan"] as const] : []),
          ["email", "Email"],
          ["toko", "Toko"],
          ["riwayat", "Riwayat"],
          ...(canSuspend ? [["tangguh", d.status === "suspended" ? "Pulihkan" : "Tangguhkan"] as const] : []),
        ]}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="kasus" title="Kasus terbuka" action={canCase && <OpenCasePanel label="Buka kasus untuk akun ini" subjectKind="user" subjectId={d.id} back={here} />} empty={d.openCases.length === 0 && "Belum ada. Buka kasus dulu untuk menjalankan tindakan."}>
            <ul className="divide-y text-sm">
              {d.openCases.map((c) => (
                <li key={c.id} className="py-2.5 [overflow-wrap:anywhere]">
                  <Link href={`/admin/cases/${c.id}`} className="inline-flex min-h-6 items-center font-mono underline underline-offset-4 max-sm:min-h-11">{c.caseNumber}</Link> · {c.title}
                </li>
              ))}
            </ul>
          </ConsoleSection>

          {reset && (
            <ConsoleSection id="menunggu" title="Reset verifikasi dua langkah">
              <ApprovalStep
                request={request}
                ask={null}
                facts={[["Alasan", request.reason]]}
                run={executeMfaResetAction.bind(null, d.id, reset.id)}
                runLabel="Jalankan reset"
                confirm={{ title: "Reset verifikasi dua langkah akun ini?", message: "Semua sesinya berakhir dan kontaknya diberi tahu." }}
              />
            </ConsoleSection>
          )}

          {(canSupport || canReveal || grants.length > 0) && (
            <ConsoleSection id="tindakan" title="Tindakan akun">
              <ul className="divide-y">
                {canSupport && (
                  <>
                    <AccountAction name="sesi" title="Akhiri semua sesi" trigger="Akhiri sesi" action={revokeSessionsAction.bind(null, d.id)} submit={<ConfirmSubmit variant="outline" message="Akhiri semua sesi akun ini?">Akhiri sesi</ConfirmSubmit>}>
                      <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="sesi" />
                    </AccountAction>
                    <AccountAction name="pulih" title="Kirim tautan pemulihan" note="Dikirim ke kontak yang tercatat. Kamu tidak akan melihat tautannya." trigger="Kirim tautan" action={startRecoveryAction.bind(null, d.id)} submit={<SubmitButton pendingText="Mengantre…" disabled={d.status === "suspended"}>Kirim tautan</SubmitButton>}>
                      <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="pulih" />
                    </AccountAction>
                    {!reset && (
                      <AccountAction
                        name="mfa"
                        title="Reset verifikasi dua langkah"
                        note={d.storeOwner ? "Pemilik toko: butuh persetujuan staf kedua dulu." : d.affiliateAccount ? "Juga akun afiliasi: butuh persetujuan staf kedua dulu." : "Anggota tim: langsung direset, dan kontaknya diberi tahu."}
                        trigger={d.storeOwner || d.affiliateAccount ? "Minta reset" : "Reset"}
                        action={requestMfaResetAction.bind(null, d.id)}
                        submit={<ConfirmSubmit variant="outline" message={d.storeOwner || d.affiliateAccount ? "Minta reset verifikasi dua langkah akun ini?" : "Reset verifikasi dua langkah akun ini?"}>{d.storeOwner || d.affiliateAccount ? "Minta reset" : "Reset"}</ConfirmSubmit>}
                      >
                        <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="mfa" />
                      </AccountAction>
                    )}
                  </>
                )}
                {(canReveal || grants.length > 0) && (
                  <AccountAction name="ungkap" title="Ungkap nilai asli" note={canReveal ? "Nilai tampil 5 menit dan pengungkapannya tercatat." : "Lewat akses darurat. Nilai tampil paling lama 5 menit dan tercatat."} trigger="Ungkap" action={revealAction.bind(null, d.id)} submit={<SubmitButton pendingText="Mengungkap…">Ungkap</SubmitButton>}>
                    <div className="grid gap-1.5"><Label htmlFor="ungkap-field">Kolom</Label><NativeSelect id="ungkap-field" name="field"><option value="email">Email</option><option value="name">Nama</option></NativeSelect></div>
                    <div className="grid gap-1.5"><Label htmlFor="ungkap-tujuan">Tujuan</Label><NativeSelect id="ungkap-tujuan" name="purposeCode"><option value="support_case">Kasus dukungan</option><option value="fraud_or_abuse_review">Tinjauan penipuan atau penyalahgunaan</option><option value="verification_review">Tinjauan verifikasi</option></NativeSelect></div>
                    <div className="grid gap-1.5 sm:col-span-2"><CaseSelect id="ungkap-case" openCases={canReveal ? d.openCases : grants} openCaseHref={canCase && "?panel=kasus"} /></div>
                    <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ungkap-reason">Alasan</Label><Input id="ungkap-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  </AccountAction>
                )}
              </ul>
            </ConsoleSection>
          )}

          <ConsoleSection id="email" title="Email terakhir" empty={d.mails.length === 0 && "Belum ada email ke alamat akun ini."}>
            <ul className="divide-y text-sm" data-testid="email-terakhir">
              {d.mails.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                  <span>{MAIL_LABEL[m.kind]} <time dateTime={m.createdAt.toISOString()} className="block text-xs text-muted-foreground">{tanggal(m.createdAt)}</time></span>
                  <StatusBadge label={MAIL_STATE[m.state][0]} tone={MAIL_STATE[m.state][1]} />
                </li>
              ))}
            </ul>
          </ConsoleSection>
        </div>

        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="toko" title="Toko" empty={d.memberships.length === 0 && "Belum jadi anggota toko mana pun."}>
            <ul className="divide-y text-sm">
              {d.memberships.map((m) => (
                <li key={m.storeId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <Link href={`/admin/stores/${m.storeId}`} className="inline-flex min-h-6 items-center font-medium [overflow-wrap:anywhere] underline underline-offset-4 max-sm:min-h-11">{m.storeName}</Link>
                  <span className="text-muted-foreground">{m.role === "owner" ? "Pemilik" : "Staf"} · {m.storeStatus === "active" ? "aktif" : "ditangguhkan"}</span>
                </li>
              ))}
            </ul>
          </ConsoleSection>

          <ConsoleSection id="riwayat" title="Riwayat status dan tindakan" empty={d.history.length + d.actions.length === 0 && "Belum ada."}>
            <Timeline
              label="Riwayat"
              data-testid="riwayat"
              items={[
                ...d.history.map((h) => ({ key: `h${h.id}`, at: h.createdAt, text: `${statusLabel(h.fromStatus)} → ${statusLabel(h.toStatus)} · ${reasonText(h.reasonCode)}` })),
                ...d.actions.map((a) => ({ key: `a${a.id}`, at: a.createdAt, text: `${ACTION_KIND_LABEL[a.actionKind] ?? a.actionKind} · ${ACTION_STATUS_LABEL[a.status] ?? a.status}`, note: a.resultCode && <Code>{a.resultCode}</Code> })),
              ]}
            />
            <Capped shown={Math.max(d.history.length, d.actions.length)} cap={20}>semuanya tercatat di audit</Capped>
          </ConsoleSection>
        </div>
      </div>

      {canSuspend && (
        <ConsoleSection
          id="tangguh"
          danger={d.status !== "suspended"}
          title={d.status === "suspended" ? "Pulihkan akun" : "Tangguhkan akun"}
          description={d.status === "suspended" ? "Akun bisa masuk lagi; sesi lama tidak kembali." : "Semua sesinya berakhir dan akun tidak bisa masuk."}
          action={
            <AccountStep
              name="tangguh"
              title={d.status === "suspended" ? "Pulihkan akun" : "Tangguhkan akun"}
              trigger={d.status === "suspended" ? "Pulihkan akun" : "Tangguhkan akun"}
              action={suspendAction.bind(null, d.id, d.status !== "suspended")}
              submit={d.status === "suspended" ? (
                <SubmitButton pendingText="Memulihkan…">Pulihkan akun</SubmitButton>
              ) : (
                <ConfirmSubmit variant="destructive" title="Tangguhkan akun ini?" message="Semua sesinya berakhir dan akun tidak bisa masuk. Keanggotaan toko tidak berubah.">Tangguhkan akun</ConfirmSubmit>
              )}
            >
              <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="tangguh" />
            </AccountStep>
          }
        />
      )}
    </section>
  );
}
