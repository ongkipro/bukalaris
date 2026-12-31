import { ApprovalStep } from "@/components/approval-step";
import { Capped } from "@/components/pager";
import { CaseReasonFields } from "@/components/case-reason-fields";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, Facts, KpiStrip, Panel, SectionNav } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone, commissionStatusLabel, membershipStatusLabel, membershipStatusTone } from "@/lib/affiliate";
import { consoleGate } from "@/lib/console-gate";
import { reasonText } from "@/lib/console-labels";
import { angka, rupiah, tanggal } from "@/lib/format";
import { ACTION_KIND_LABEL, ACTION_STATUS_LABEL, savedText, statusLabel } from "@/lib/governance";
import { affiliateAccountDiagnostics, affiliateNeighbours, DomainError, hasPlatformCap, liveApproval, type AffiliateDiagnostics } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../access-denied";
import { LIST_PARAMS, openedFrom } from "../../opened-from";
import { AccountAction, AccountStep } from "../../accounts/account-action";
import { OpenCasePanel } from "../../cases/open-case-panel";
import { executeAffiliateMfaResetAction, requestAffiliateMfaResetAction, revokeAffiliateSessionsAction, startAffiliateRecoveryAction, suspendAffiliateAction } from "../actions";

export const metadata = { title: "Akun afiliator" };

/** SA-11 detail (T-72 slice A): masked account, its store memberships, platform-wide suspension and the sign-in support actions on its user. */
export default async function AffiliateAccountPage({ params, searchParams }: PageProps<"/admin/affiliates/[id]">) {
  const g = await consoleGate("/admin/affiliates/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved, back } = await searchParams;
  const from = openedFrom(back, "/admin/affiliates", LIST_PARAMS.affiliates);
  let d: AffiliateDiagnostics;
  try {
    d = await affiliateAccountDiagnostics(g.op, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") return <AccessDenied capability="affiliate.accounts.read" />;
    if (err instanceof DomainError && err.code === "not_found") notFound(); // unknown account or staff identity: no existence hint
    throw err;
  }
  const [canReview, canSupport, canCase, beside] = await Promise.all([
    hasPlatformCap(g.op, "affiliate.accounts.review"),
    hasPlatformCap(g.op, "accounts.support"),
    hasPlatformCap(g.op, "cases.write"),
    affiliateNeighbours(g.op, d.id, { status: (["active", "suspended", "closed"] as const).find((x) => x === from.sp.status), q: from.sp.q }),
  ]);
  const request = canSupport ? await liveApproval(g.op, { actionKey: "mfa.reset", targetKind: "user", targetId: d.userId }) : null;
  const reset = request && d.actions.find((a) => a.approvalRequestId === request.id);
  const here = from.to(`/admin/affiliates/${d.id}`);
  const switchable = d.status === "active" || d.status === "suspended";
  const count = (n: number) => `${angka(n)} komisi`;
  const c = d.commissions;
  const figures = [
    { label: "Harus dibayar toko", value: rupiah(c.payable.idr + d.openCorrectionsIdr), note: d.openCorrectionsIdr ? `Setelah koreksi ${rupiah(d.openCorrectionsIdr)}` : count(c.payable.count), testId: "komisi-payable" },
    ...(["pending", "paid", "confirmed"] as const).map((k) => ({ label: commissionStatusLabel[k], value: rupiah(c[k].idr), note: count(c[k].count), testId: `komisi-${k}` })),
    ...(c.disputed.count ? [{ label: commissionStatusLabel.disputed, value: rupiah(c.disputed.idr), note: count(c.disputed.count), testId: "komisi-disputed" }] : []),
  ];
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: from.href, label: "Akun afiliator" }}
        neighbours={from.beside(beside, (x) => `/admin/affiliates/${x}`)}
        title={<span data-testid="nama">{d.maskedName}</span>}
        badge={<StatusBadge label={affiliateAccountStatusLabel[d.status] ?? d.status} tone={affiliateAccountStatusTone[d.status] ?? "outline"} />}
        description={<>Afiliator #{d.id}</>}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <KpiStrip label="Komisi" items={figures} />
      <Panel data-testid="diagnostik">
        <Facts
          columns={3}
          items={[
            ["Email", <span key="v" data-testid="email">{d.maskedEmail}{d.emailVerified ? "" : " (belum terverifikasi)"}</span>],
            ["Nomor kontak", <span key="v" data-testid="ponsel" className="tabular-nums">{d.maskedPhone}</span>],
            ["Terdaftar", tanggal(d.createdAt)],
            ["Akun masuk", d.identitySuspended ? "Ditangguhkan (tidak bisa masuk ke portal)" : "Aktif"],
            ["Verifikasi dua langkah", d.mfaEnrolled ? "Ya" : "Tidak"],
            ["Sesi aktif", <span key="v" data-testid="sesi" className="tabular-nums">{d.activeSessions}{d.lastSessionAt && `, terakhir ${tanggal(d.lastSessionAt)}`}</span>],
            ["ID akun masuk", <Code key="v">{d.userId}</Code>],
            !!d.statusReason && ["Alasan status", <span key="v" data-testid="alasan-status">{d.statusReason}</span>],
          ]}
        />
      </Panel>
      <SectionNav
        items={[
          ["kasus", "Kasus"],
          ...(reset ? [["menunggu", "Reset MFA"] as const] : []),
          ...(canSupport ? [["tindakan", "Tindakan"] as const] : []),
          ["toko", "Toko"],
          ["aktivitas", "Aktivitas"],
          ["riwayat", "Riwayat"],
          ...(canReview ? [["tangguh", d.status === "suspended" ? "Pulihkan" : "Tangguhkan"] as const] : []),
        ]}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="kasus" title="Kasus terbuka" action={canCase && <OpenCasePanel label="Buka kasus untuk akun ini" subjectKind="affiliate" subjectId={String(d.id)} back={here} />} empty={d.openCases.length === 0 && "Belum ada. Buka kasus dulu untuk menjalankan tindakan."}>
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
                run={executeAffiliateMfaResetAction.bind(null, d.id, from.href, reset.id)}
                runLabel="Jalankan reset"
                confirm={{ title: "Reset verifikasi dua langkah akun ini?", message: "Semua sesinya berakhir dan kontaknya diberi tahu." }}
              />
            </ConsoleSection>
          )}

          {canSupport && (
            <ConsoleSection id="tindakan" title="Tindakan akun">
              <ul className="divide-y">
                <AccountAction name="sesi" title="Akhiri semua sesi" trigger="Akhiri sesi" action={revokeAffiliateSessionsAction.bind(null, d.id, from.href, d.userId)} submit={<ConfirmSubmit variant="outline" message="Akhiri semua sesi akun ini?">Akhiri sesi</ConfirmSubmit>}>
                  <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="sesi" />
                </AccountAction>
                <AccountAction name="pulih" title="Kirim tautan pemulihan" note="Dikirim ke email yang tercatat. Kamu tidak akan melihat tautannya." trigger="Kirim tautan" action={startAffiliateRecoveryAction.bind(null, d.id, from.href, d.userId)} submit={<SubmitButton pendingText="Mengantre…" disabled={d.identitySuspended}>Kirim tautan</SubmitButton>}>
                  <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="pulih" />
                </AccountAction>
                {!reset && (
                  <AccountAction
                    name="mfa"
                    title="Reset verifikasi dua langkah"
                    note="Butuh persetujuan staf kedua dulu."
                    trigger="Minta reset"
                    action={requestAffiliateMfaResetAction.bind(null, d.id, from.href, d.userId)}
                    submit={<ConfirmSubmit variant="outline" message="Minta reset verifikasi dua langkah akun ini?">Minta reset</ConfirmSubmit>}
                  >
                    <CaseReasonFields openCases={d.openCases} openCaseHref={canCase && "?panel=kasus"} prefix="mfa" />
                  </AccountAction>
                )}
              </ul>
            </ConsoleSection>
          )}
        </div>

        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="toko" title="Keanggotaan toko" empty={d.memberships.length === 0 && "Belum bergabung dengan toko mana pun."}>
            <ul className="divide-y text-sm">
              {d.memberships.map((m) => (
                <li key={m.storeId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <Link href={`/admin/stores/${m.storeId}`} className="inline-flex min-h-6 items-center font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline max-sm:min-h-11">{m.storeName}</Link>
                  <StatusBadge label={membershipStatusLabel[m.status] ?? m.status} tone={membershipStatusTone[m.status] ?? "outline"} />
                  {m.netOwedIdr !== 0 && <span className="w-full text-muted-foreground tabular-nums">Harus dibayar {rupiah(m.netOwedIdr)}</span>}
                </li>
              ))}
            </ul>
          </ConsoleSection>

          <ConsoleSection id="aktivitas" title="Aktivitas 30 hari" description="Angka mentah untuk dibaca, bukan penilaian otomatis.">
            <Facts
              items={[
                ["Klik tercatat", angka(d.risk.clicks)],
                ["Pesanan dari tautannya", d.risk.voided ? `${angka(d.risk.orders)}, ${angka(d.risk.voided)} batal` : angka(d.risk.orders)],
                ["Pesanan sendiri yang ditolak", angka(d.risk.selfReferral)],
                ["Klik ditolak karena terlalu cepat", angka(d.risk.refused)],
                ["Klik bukan dari buka halaman", angka(d.risk.nonNavigation)],
              ]}
            />
          </ConsoleSection>

          <ConsoleSection id="riwayat" title="Riwayat status dan tindakan" empty={d.history.length + d.actions.length === 0 && "Belum ada."}>
            <Timeline
              label="Riwayat"
              data-testid="riwayat"
              items={[
                ...d.history.map((h) => ({ key: `h${h.id}`, at: h.createdAt, text: `${h.subjectKind === "affiliate" ? "Akun afiliator" : "Akun masuk"}: ${statusLabel(h.fromStatus)} → ${statusLabel(h.toStatus)} · ${reasonText(h.reasonCode)}` })),
                ...d.actions.map((a) => ({ key: `a${a.id}`, at: a.createdAt, text: `${ACTION_KIND_LABEL[a.actionKind] ?? a.actionKind} · ${ACTION_STATUS_LABEL[a.status] ?? a.status}`, note: a.resultCode && <Code>{a.resultCode}</Code> })),
              ]}
            />
            <Capped shown={Math.max(d.history.length, d.actions.length)} cap={20}>semuanya tercatat di audit</Capped>
          </ConsoleSection>
        </div>
      </div>

      {canReview && (
        <ConsoleSection
          id="tangguh"
          danger={d.status === "active"}
          title={d.status === "suspended" ? "Pulihkan akun afiliator" : "Tangguhkan akun afiliator"}
          description={!switchable
            ? `Akun berstatus ${affiliateAccountStatusLabel[d.status] ?? d.status}: tidak bisa ditangguhkan atau dipulihkan dari sini.`
            : d.status === "suspended" ? "Tautan dan kode berlaku lagi di toko yang keanggotaannya aktif." : "Tautan, kode dan atribusi baru berhenti di semua toko."}
          action={switchable && (
            <AccountStep
              name="tangguh"
              title={d.status === "suspended" ? "Pulihkan akun afiliator" : "Tangguhkan akun afiliator"}
              trigger={d.status === "suspended" ? "Pulihkan akun" : "Tangguhkan akun"}
              action={suspendAffiliateAction.bind(null, d.id, from.href, d.status !== "suspended")}
              submit={d.status === "suspended" ? (
                <SubmitButton pendingText="Memulihkan…">Pulihkan akun</SubmitButton>
              ) : (
                <ConfirmSubmit variant="destructive" title="Tangguhkan akun afiliator ini?" message="Tautan, kode dan atribusi baru berhenti di semua toko. Komisi yang sudah tercatat tetap ada.">Tangguhkan akun</ConfirmSubmit>
              )}
            >
              <CaseReasonFields
                openCases={d.openCases}
                openCaseHref={canCase && "?panel=kasus"}
                prefix="tangguh"
                reasonLabel={d.status === "suspended" ? "Alasan" : "Alasan (ditampilkan ke afiliator)"}
                reasonHelp={d.status === "suspended" ? undefined : "Jangan cantumkan data pribadi orang lain."}
              />
            </AccountStep>
          )}
        />
      )}
    </section>
  );
}
