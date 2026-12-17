import { CsrfField } from "@/lib/auth-csrf-form";
import { ActionCard, CaseReasonFields } from "@/components/case-reason-fields";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone, membershipStatusLabel, membershipStatusTone } from "@/lib/affiliate";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { ACTION_KIND_LABEL, ACTION_STATUS_LABEL, reasonLabel, savedText, statusLabel } from "@/lib/governance";
import { affiliateAccountDiagnostics, DomainError, hasPlatformCap, type AffiliateDiagnostics } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../access-denied";
import { openCaseAction } from "../../cases/actions";
import { executeAffiliateMfaResetAction, requestAffiliateMfaResetAction, revokeAffiliateSessionsAction, startAffiliateRecoveryAction, suspendAffiliateAction } from "../actions";

export const metadata = { title: "Akun afiliasi" };


/** SA-11 detail (T-72 slice A): masked account, its store memberships, platform-wide suspension and the sign-in support actions on its user. */
export default async function AffiliateAccountPage({ params, searchParams }: PageProps<"/admin/affiliates/[id]">) {
  const g = await consoleGate("/admin/affiliates/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved } = await searchParams;
  let d: AffiliateDiagnostics;
  try {
    d = await affiliateAccountDiagnostics(g.op, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "forbidden") return <AccessDenied capability="affiliate.accounts.read" />;
    if (err instanceof DomainError && err.code === "not_found") notFound(); // unknown account or staff identity: no existence hint
    throw err;
  }
  const [canReview, canSupport, canCase] = await Promise.all([hasPlatformCap(g.op, "affiliate.accounts.review"), hasPlatformCap(g.op, "accounts.support"), hasPlatformCap(g.op, "cases.write")]);
  const waiting = d.actions.filter((a) => a.actionKind === "reset_mfa" && ["awaiting_approval", "approved"].includes(a.status));
  const here = `/admin/affiliates/${d.id}`;
  const switchable = d.status === "active" || d.status === "suspended";
  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        back={{ href: "/admin/affiliates", label: "Akun afiliasi" }}
        title="Akun afiliasi"
        badge={<StatusBadge label={affiliateAccountStatusLabel[d.status] ?? d.status} tone={affiliateAccountStatusTone[d.status] ?? "outline"} />}
        description={<>Afiliasi #{d.id}, akun masuk <span className="font-mono break-all">{d.userId}</span>. Kontak disamarkan; tidak ada kata sandi, tautan, token, kode atau kunci yang pernah ditampilkan di sini.</>}
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <dl className="grid gap-x-6 gap-y-2 rounded-lg border p-4 text-sm sm:grid-cols-[max-content_1fr]" data-testid="diagnostik">
        <dt className="text-muted-foreground">Nama tampilan</dt><dd data-testid="nama">{d.maskedName}</dd>
        <dt className="text-muted-foreground">Email</dt><dd data-testid="email">{d.maskedEmail}{d.emailVerified ? "" : " (belum terverifikasi)"}</dd>
        <dt className="text-muted-foreground">Nomor kontak</dt><dd data-testid="ponsel" className="tabular-nums">{d.maskedPhone}</dd>
        <dt className="text-muted-foreground">Terdaftar</dt><dd><time dateTime={d.createdAt.toISOString()}>{tanggal(d.createdAt)}</time></dd>
        {d.statusReason && <><dt className="text-muted-foreground">Alasan status</dt><dd data-testid="alasan-status" className="break-words">{d.statusReason}</dd></>}
        <dt className="text-muted-foreground">Akun masuk</dt><dd>{d.identitySuspended ? "Ditangguhkan (tidak bisa masuk ke portal)" : "Aktif"}</dd>
        <dt className="text-muted-foreground">Verifikasi dua langkah</dt><dd>{d.mfaEnrolled ? "Ya" : "Tidak"}</dd>
        <dt className="text-muted-foreground">Sesi aktif</dt><dd className="tabular-nums" data-testid="sesi">{d.activeSessions}</dd>
        <dt className="text-muted-foreground">Sesi terbaru</dt><dd>{d.lastSessionAt ? <time dateTime={d.lastSessionAt.toISOString()}>{tanggal(d.lastSessionAt)}</time> : "—"}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">Nilai identitas di atas selalu disamarkan di layar ini.</p>

      <section aria-labelledby="toko" className="grid gap-2">
        <h2 id="toko" className="text-lg font-semibold">Keanggotaan toko</h2>
        <p className="text-xs text-muted-foreground">Diputuskan oleh seller tiap toko. Penangguhan di bawah berlaku di semua toko tanpa mengubah keanggotaan atau komisi yang sudah tercatat.</p>
        {d.memberships.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Belum bergabung dengan toko mana pun.</p> : (
          <ul className="divide-y rounded-lg border text-sm">
            {d.memberships.map((m) => (
              <li key={m.storeId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Link href={`/admin/stores/${m.storeId}`} className="underline underline-offset-4">{m.storeName}</Link>
                <StatusBadge label={membershipStatusLabel[m.status] ?? m.status} tone={membershipStatusTone[m.status] ?? "outline"} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="kasus" className="grid gap-2">
        <h2 id="kasus" className="text-lg font-semibold">Kasus terbuka</h2>
        {d.openCases.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Tidak ada kasus terbuka untuk akun ini. Tindakan di bawah butuh satu.</p> : (
          <ul className="divide-y rounded-lg border text-sm">{d.openCases.map((c) => <li key={c.id} className="p-3"><Link href={`/admin/cases/${c.id}`} className="font-mono underline underline-offset-4">{c.caseNumber}</Link> · {c.title}</li>)}</ul>
        )}
        {canCase && (
          <form action={openCaseAction} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" aria-label="Buka kasus untuk akun ini">
            <CsrfField />
            <input type="hidden" name="subjectKind" value="affiliate" /><input type="hidden" name="subjectId" value={String(d.id)} /><input type="hidden" name="back" value={here} />
            <div className="grid gap-1.5"><Label htmlFor="case-title">Judul kasus</Label><Input id="case-title" name="title" required minLength={3} maxLength={200} /></div>
            <div className="grid gap-1.5"><Label htmlFor="case-reason">Alasan</Label><Input id="case-reason" name="reason" required minLength={5} maxLength={500} /></div>
            <SubmitButton variant="outline" pendingText="Membuka…">Buka kasus</SubmitButton>
          </form>
        )}
      </section>

      {canReview && (
        <ActionCard id="tangguh" title={d.status === "suspended" ? "Pulihkan akun afiliasi" : "Tangguhkan akun afiliasi"}>
          {switchable ? (
            <>
              <p className="text-xs text-muted-foreground">
                {d.status === "suspended"
                  ? "Tautan, kode dan atribusi baru berlaku lagi di toko yang keanggotaannya aktif. Pesanan yang sedang dicatat atribusinya ditunggu dulu."
                  : "Semua tautan dan kode berhenti dan tidak ada atribusi baru di toko mana pun. Afiliator tetap bisa masuk dan melihat laporannya; komisi yang sudah tercatat tidak diubah."}
              </p>
              <form action={suspendAffiliateAction.bind(null, d.id, d.status !== "suspended")} className="grid gap-3 sm:grid-cols-2">
                <CsrfField />
                <CaseReasonFields openCases={d.openCases} prefix="tangguh" reasonLabel={d.status === "suspended" ? "Alasan" : "Alasan (ditampilkan ke afiliator)"} reasonHelp={d.status === "suspended" ? undefined : "Afiliator membaca alasan ini di portalnya. Jangan cantumkan data pribadi orang lain."} />
                <div>
                  {d.status === "suspended" ? <SubmitButton pendingText="Memulihkan…">Pulihkan akun</SubmitButton> : <ConfirmSubmit variant="destructive" message="Tangguhkan akun afiliasi ini di semua toko?">Tangguhkan akun</ConfirmSubmit>}
                </div>
              </form>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Akun berstatus {affiliateAccountStatusLabel[d.status] ?? d.status}: tidak bisa ditangguhkan atau dipulihkan dari sini.</p>
          )}
        </ActionCard>
      )}

      {waiting.length > 0 && (
        <ActionCard id="menunggu" title="Reset verifikasi dua langkah menunggu">
          {waiting.map((a) => (
            <div key={a.id} className="grid gap-2 text-sm" data-testid={`menunggu-${a.id}`}>
              <p>{a.status === "approved" ? "Disetujui oleh penyetuju kedua. Pemohon asli menjalankannya." : "Menunggu penyetuju kedua di halaman Persetujuan. Belum ada yang direset."}</p>
              {a.status === "approved" && canSupport && (
                <form action={executeAffiliateMfaResetAction.bind(null, d.id, a.id)}>
                  <CsrfField />
                  <SubmitButton pendingText="Menjalankan…">Jalankan reset</SubmitButton>
                </form>
              )}
            </div>
          ))}
        </ActionCard>
      )}

      {canSupport && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ActionCard id="sesi-h" title="Akhiri semua sesi">
            <form action={revokeAffiliateSessionsAction.bind(null, d.id, d.userId)} className="grid gap-3 sm:grid-cols-2">
              <CsrfField />
              <CaseReasonFields openCases={d.openCases} prefix="sesi" />
              <div><ConfirmSubmit variant="outline" message="Akhiri semua sesi akun ini?">Akhiri sesi</ConfirmSubmit></div>
            </form>
          </ActionCard>
          <ActionCard id="pulih" title="Kirim tautan pemulihan">
            <p className="text-xs text-muted-foreground">Dikirim ke email yang tercatat. Anda tidak akan melihat tautannya.</p>
            <form action={startAffiliateRecoveryAction.bind(null, d.id, d.userId)} className="grid gap-3 sm:grid-cols-2">
              <CsrfField />
              <CaseReasonFields openCases={d.openCases} prefix="pulih" />
              <div><SubmitButton variant="outline" pendingText="Mengantre…" disabled={d.identitySuspended}>Kirim tautan</SubmitButton></div>
            </form>
          </ActionCard>
          <ActionCard id="mfa" title="Reset verifikasi dua langkah">
            <p className="text-xs text-muted-foreground">Akun afiliasi: butuh persetujuan staf kedua sebelum dijalankan.</p>
            <form action={requestAffiliateMfaResetAction.bind(null, d.id, d.userId)} className="grid gap-3 sm:grid-cols-2">
              <CsrfField />
              <CaseReasonFields openCases={d.openCases} prefix="mfa" />
              <div><ConfirmSubmit variant="outline" message="Minta reset verifikasi dua langkah akun ini?">Minta reset</ConfirmSubmit></div>
            </form>
          </ActionCard>
        </div>
      )}

      <section aria-labelledby="riwayat" className="grid gap-2">
        <h2 id="riwayat" className="text-lg font-semibold">Riwayat status dan tindakan</h2>
        {d.history.length + d.actions.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Belum ada.</p> : (
          <ul className="divide-y rounded-lg border text-sm" data-testid="riwayat">
            {d.history.map((h) => <li key={`h${h.id}`} className="p-3">{h.subjectKind === "affiliate" ? "Akun afiliasi" : "Akun masuk"}: {statusLabel(h.fromStatus)} → {statusLabel(h.toStatus)} · {reasonLabel(h.reasonCode)} · <time dateTime={h.createdAt.toISOString()}>{tanggal(h.createdAt)}</time></li>)}
            {d.actions.map((a) => <li key={`a${a.id}`} className="p-3">{ACTION_KIND_LABEL[a.actionKind] ?? a.actionKind} · {ACTION_STATUS_LABEL[a.status] ?? a.status}{a.resultCode ? <> · <span className="font-mono text-xs text-muted-foreground">{a.resultCode}</span></> : null} · <time dateTime={a.createdAt.toISOString()}>{tanggal(a.createdAt)}</time></li>)}
          </ul>
        )}
      </section>
    </section>
  );
}
