import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  commissionStatusLabel,
  commissionStatusTone,
  membershipStatusLabel,
  membershipStatusTone,
  paymentMethodLabel,
  rateLabel,
  responseOutcomeLabel,
  responseOutcomeTone,
  SELLER_PAYS_DISCLOSURE,
} from "@/lib/affiliate";
import { affiliateSession, listPublicAffiliateStores } from "@/lib/context";
import { rupiah, tanggal } from "@/lib/format";
import { currentAffiliateTerms, db, listOwnMemberships, ownAffiliateStatement } from "@bukalaris/db";
import Link from "next/link";
import { redirect } from "next/navigation";
import { applyToStoreAction, respondPaymentAction } from "../actions";

export const metadata = { title: "Laporan & Toko — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  applied_pending: "Pengajuan bergabung dikirim ke penjual toko. Menunggu persetujuan penjual.",
  applied_active: "Keanggotaan Anda langsung aktif di toko ini. Anda dapat membuat tautan promosi sekarang.",
  payment_confirmed: "Penerimaan pembayaran telah dikonfirmasi.",
  payment_disputed: "Sengketa pembayaran dicatat pada laporan bersama.",
};

export default async function AffiliateOverviewPage({ searchParams }: PageProps<"/affiliate">) {
  const s = await affiliateSession();
  if (!s) redirect("/affiliate/login");
  if (!s.ctx.ok) return null; // the layout renders the denial notice
  const { affiliate } = s.ctx;
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;

  const [statement, memberships, notice, openStores] = await Promise.all([
    ownAffiliateStatement(db(), affiliate.id),
    listOwnMemberships(db(), affiliate.id),
    currentAffiliateTerms(db(), "notice"),
    listPublicAffiliateStores(),
  ]);

  const storeNames = new Map<number, string>();
  for (const m of memberships) storeNames.set(m.storeId, m.storeName);
  for (const st of statement.summary) storeNames.set(st.storeId, st.storeName);
  const joinedStoreIds = new Set(
    memberships.filter((m) => m.status === "active" || m.status === "pending").map((m) => m.storeId),
  );
  const eligibleStores = openStores.filter((st) => !joinedStoreIds.has(st.storeId));
  const noticeParagraphs = notice.body.split("\n\n").filter(Boolean);
  // What needs the affiliate first (D-55): seller-recorded payments that wait for a confirmation or a dispute.
  const awaitingResponse = statement.payments.filter((p) => p.kind === "payment" && p.reversedBy === null && !p.response).length;

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Laporan komisi dan toko"
        description="Pantau kewajiban komisi dari setiap toko, konfirmasi pembayaran dari penjual, dan ajukan bergabung ke toko."
        action={
          <Link href="/affiliate/links" className="inline-flex min-h-6 items-center text-sm font-medium underline underline-offset-4">
            Kelola tautan &amp; kode
          </Link>
        }
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {affiliate.status !== "active" && (
        <aside role="alert" className="grid gap-1 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">Status akun afiliasi Anda saat ini: {affiliate.status}.</p>
          {affiliate.statusReason && <p>Alasan: {affiliate.statusReason}</p>}
          <p className="text-xs">Tautan, kode, dan pengajuan baru dinonaktifkan sementara, tetapi catatan komisi yang sudah ada tetap ditampilkan.</p>
        </aside>
      )}

      <section aria-labelledby="aff-todo-heading" data-testid="affiliate-todo" className={awaitingResponse > 0 ? "grid gap-1 rounded-lg border border-warning/50 bg-warning-soft p-4 text-sm" : "grid gap-1 rounded-lg border bg-card p-4 text-sm"}>
        <h2 id="aff-todo-heading" className={awaitingResponse > 0 ? "font-semibold text-warning" : "font-semibold"}>Perlu tindakan</h2>
        {awaitingResponse > 0 ? (
          <p>
            <span className="font-semibold tabular-nums">{awaitingResponse}</span> pembayaran dari penjual menunggu konfirmasi atau sengketa dari Anda.{" "}
            <a href="#aff-payments-heading" className="font-medium underline underline-offset-4">Tanggapi pembayaran</a>
          </p>
        ) : (
          <p className="text-muted-foreground">Tidak ada pembayaran yang menunggu tanggapan Anda.</p>
        )}
      </section>

      <p role="note" data-testid="affiliate-seller-pays-notice" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        {SELLER_PAYS_DISCLOSURE}
      </p>

      {/* 1. Ringkasan laporan lintas toko (shared statement) */}
      <section aria-labelledby="aff-summary-heading" className="grid gap-3" data-testid="affiliate-statement-section">
        <h2 id="aff-summary-heading" className="text-base font-semibold">Laporan komisi per toko</h2>
        {statement.summary.length === 0 ? (
          <EmptyState title="Belum ada catatan komisi">
            Ajukan bergabung ke toko di bawah, buat tautan atau kode promosi setelah disetujui, dan komisi dari pesanan terafiliasi akan muncul di sini.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {statement.summary.map((s) => (
              <li key={s.storeId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`aff-store-summary-${s.storeId}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{s.storeName}</span>
                    {s.frozen && <StatusBadge label="Program toko dibekukan" tone="destructive" data-testid={`aff-frozen-${s.storeId}`} />}
                    {s.inArrears && (
                      <StatusBadge
                        label={`Menunggak (> ${s.arrearsDays} hari)`}
                        tone="destructive"
                        data-testid={`aff-arrears-${s.storeId}`}
                      />
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">Dibayar oleh penjual toko</span>
                </div>
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Menunggu ({s.pending.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.pending.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Siap dibayar ({s.payable.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.payable.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Dicatat bayar ({s.paid.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.paid.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Dikonfirmasi ({s.confirmed.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.confirmed.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Disengketakan ({s.disputed.count})</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.disputed.idr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Koreksi terbuka</dt>
                    <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(s.openCorrectionsIdr)}</dd>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-2.5">
                    <dt className="text-xs text-muted-foreground">Net terutang</dt>
                    <dd className="mt-1 text-right font-semibold tabular-nums">{rupiah(s.netOwedIdr)}</dd>
                  </div>
                </dl>
                {s.oldestPayableAt && (
                  <p className="text-xs text-muted-foreground">
                    Komisi siap bayar tertua sejak {tanggal(s.oldestPayableAt)} ({s.oldestPayableAgeDays} hari · batas tunggakan {s.arrearsDays} hari).
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Pembayaran dari penjual & konfirmasi / sengketa */}
      <section aria-labelledby="aff-payments-heading" className="grid gap-3" data-testid="affiliate-payments-section">
        <h2 id="aff-payments-heading" className="text-base font-semibold">Catatan pembayaran dari penjual</h2>
        {statement.payments.length === 0 ? (
          <EmptyState title="Belum ada pembayaran yang dicatat penjual">
            Saat penjual mencatat transfer komisi untuk Anda, rinciannya muncul di sini untuk Anda konfirmasi atau sengketakan.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {statement.payments.map((p) => (
              <li key={p.paymentId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`aff-payment-${p.paymentId}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {storeNames.get(p.storeId) ?? `Toko #${p.storeId}`} ·{" "}
                      {p.kind === "reversal" ? `Pembalikan #${p.paymentId} (untuk #${p.reversesPaymentId})` : `Pembayaran #${p.paymentId}`}
                    </span>
                    {p.reversedBy !== null && <StatusBadge label={`Dibatalkan (#${p.reversedBy})`} tone="outline" />}
                    {p.response && (
                      <StatusBadge
                        label={responseOutcomeLabel[p.response.outcome] ?? p.response.outcome}
                        tone={responseOutcomeTone[p.response.outcome] ?? "outline"}
                        data-testid={`aff-payment-response-${p.paymentId}`}
                      />
                    )}
                    {p.kind === "payment" && p.reversedBy === null && !p.response && (
                      <StatusBadge label="Perlu tanggapan Anda" tone="warning" />
                    )}
                  </div>
                  <span className="text-right font-semibold tabular-nums">{rupiah(p.amountIdr)}</span>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[max-content_minmax(0,1fr)]">
                  {p.kind === "payment" ? (
                    <>
                      <dt className="text-muted-foreground">Metode &amp; referensi</dt>
                      <dd className="break-all">{paymentMethodLabel[p.method ?? ""] ?? p.method} · <span className="font-mono">{p.bankReference}</span></dd>
                      <dt className="text-muted-foreground">Pengirim</dt>
                      <dd>{p.payerBankCode} · {p.payerAccountName}</dd>
                      <dt className="text-muted-foreground">Rekening tujuan</dt>
                      <dd className="font-mono">{p.payeeBankCode} {p.payeeAccountMasked}</dd>
                      <dt className="text-muted-foreground">Waktu transfer</dt>
                      <dd>{p.transferredAt ? tanggal(p.transferredAt) : "—"} · dicatat {tanggal(p.recordedAt)}</dd>
                    </>
                  ) : (
                    <>
                      <dt className="text-muted-foreground">Alasan pembalikan</dt>
                      <dd className="break-words">{p.reason}</dd>
                      <dt className="text-muted-foreground">Dicatat</dt>
                      <dd>{tanggal(p.recordedAt)}</dd>
                    </>
                  )}
                  {p.response && (
                    <>
                      <dt className="text-muted-foreground">Tanggapan Anda</dt>
                      <dd className="break-words">
                        {responseOutcomeLabel[p.response.outcome]} pada {tanggal(p.response.at)}
                        {p.response.reason ? ` — ${p.response.reason}` : ""}
                      </dd>
                    </>
                  )}
                </dl>
                {p.kind === "payment" && p.reversedBy === null && !p.response && (
                  <div className="flex flex-wrap items-end gap-3 border-t pt-3">
                    <form action={respondPaymentAction} aria-label={`Konfirmasi pembayaran #${p.paymentId}`}>
                      <CsrfField />
                      <input type="hidden" name="paymentId" value={p.paymentId} />
                      <input type="hidden" name="outcome" value="confirmed" />
                      <ConfirmSubmit message={`Konfirmasi bahwa Anda sudah menerima transfer ${rupiah(p.amountIdr)} (ref ${p.bankReference})? Keputusan ini tidak bisa diubah.`}>
                        Konfirmasi diterima
                      </ConfirmSubmit>
                    </form>
                    <form action={respondPaymentAction} className="flex flex-wrap items-end gap-2" aria-label={`Sengketakan pembayaran #${p.paymentId}`}>
                      <CsrfField />
                      <input type="hidden" name="paymentId" value={p.paymentId} />
                      <input type="hidden" name="outcome" value="disputed" />
                      <div className="grid gap-1">
                        <Label htmlFor={`dispute-reason-${p.paymentId}`} className="text-xs">Alasan sengketa</Label>
                        <Input
                          id={`dispute-reason-${p.paymentId}`}
                          name="reason"
                          required
                          minLength={3}
                          maxLength={300}
                          placeholder="Misal: dana belum masuk atau nominal kurang"
                          className="h-8 w-60"
                        />
                      </div>
                      <ConfirmSubmit variant="destructive" size="sm" message={`Tandai pembayaran #${p.paymentId} sebagai disengketakan?`}>
                        Sengketakan
                      </ConfirmSubmit>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 3. Rincian baris komisi & koreksi (NO order id, NO buyer data) */}
      {(statement.lines.length > 0 || statement.corrections.length > 0) && (
        <section aria-labelledby="aff-lines-heading" className="grid gap-3" data-testid="affiliate-lines-section">
          <h2 id="aff-lines-heading" className="text-base font-semibold">Rincian komisi dan koreksi</h2>
          {statement.lines.length > 0 && (
            <ul className="divide-y rounded-lg border text-sm">
              {statement.lines.map((l) => (
                <li key={l.commissionId} className="grid gap-1.5 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{storeNames.get(l.storeId) ?? `Toko #${l.storeId}`} · Komisi #{l.commissionId}</span>
                      <StatusBadge label={commissionStatusLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} />
                      {l.overdue && <StatusBadge label="Menunggak" tone="destructive" />}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Dasar <span className="tabular-nums">{rupiah(l.commissionBaseIdr)}</span> · tercatat {tanggal(l.createdAt)}
                      {l.payableAt ? ` · siap bayar ${tanggal(l.payableAt)}` : ""}
                    </p>
                  </div>
                  <span className="text-right font-semibold tabular-nums">{rupiah(l.commissionIdr)}</span>
                </li>
              ))}
            </ul>
          )}
          {statement.corrections.length > 0 && (
            <ul className="divide-y rounded-lg border text-sm">
              {statement.corrections.map((k) => (
                <li key={k.correctionId} className="grid gap-1 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div>
                    <p className="font-medium">
                      Koreksi #{k.correctionId} · {storeNames.get(k.storeId) ?? `Toko #${k.storeId}`}
                    </p>
                    <p className="text-xs text-muted-foreground break-words">
                      {k.reason} · {k.paymentId !== null ? `diterapkan ke pembayaran #${k.paymentId}` : "terbuka (diterapkan ke pembayaran berikutnya)"}
                    </p>
                  </div>
                  <span className="text-right font-semibold tabular-nums">{rupiah(k.amountIdr)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 4. Keanggotaan toko & pengajuan bergabung ke toko */}
      <section aria-labelledby="aff-stores-heading" className="grid gap-4 rounded-lg border p-4 text-sm" data-testid="affiliate-memberships-section">
        <h2 id="aff-stores-heading" className="text-base font-semibold">Keanggotaan toko</h2>
        {memberships.length === 0 ? (
          <p className="text-xs text-muted-foreground">Anda belum bergabung ke toko mana pun. Ajukan bergabung di bawah ini.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {memberships.map((m) => (
              <li key={m.membershipId} className="flex flex-wrap items-center justify-between gap-2 p-3" data-testid={`own-membership-${m.storeId}`}>
                <div>
                  <p className="font-medium">{m.storeName} <span className="font-mono text-xs text-muted-foreground">({m.storeSlug})</span></p>
                  <p className="text-xs text-muted-foreground">
                    Diajukan {tanggal(m.createdAt)}{m.reviewedAt ? ` · ditinjau ${tanggal(m.reviewedAt)}` : ""}
                  </p>
                </div>
                <StatusBadge label={membershipStatusLabel[m.status] ?? m.status} tone={membershipStatusTone[m.status] ?? "outline"} />
              </li>
            ))}
          </ul>
        )}

        {affiliate.status === "active" && (
          <form action={applyToStoreAction} className="grid gap-3.5 border-t pt-4" aria-label="Ajukan bergabung ke toko" data-testid="apply-store-form">
            <CsrfField />
            <input type="hidden" name="noticeVersion" value={notice.version} />
            <h3 className="text-sm font-semibold">Ajukan bergabung ke program afiliasi toko</h3>
            <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs leading-relaxed" data-testid="affiliate-notice-box">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{notice.title} · Versi {notice.version}</span>
                {notice.isDraft && <StatusBadge label="Draf" tone="warning" />}
              </div>
              {noticeParagraphs.map((p, i) => (
                <p key={i} className="whitespace-pre-line">{p}</p>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="apply-store-select">Pilih toko yang membuka program</Label>
                <NativeSelect id="apply-store-select" name="storeId" defaultValue={eligibleStores[0] ? String(eligibleStores[0].storeId) : ""}>
                  <option value="">{eligibleStores.length > 0 ? "— Pilih toko —" : "Tidak ada toko baru di daftar"}</option>
                  {eligibleStores.map((st) => (
                    <option key={st.storeId} value={st.storeId}>
                      {st.name} ({st.slug}) · standar {rateLabel(st.defaultRateBps)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="apply-store-slug">Atau ketik slug toko (opsional)</Label>
                <Input id="apply-store-slug" name="storeSlug" placeholder="Misal toko-a" maxLength={64} autoComplete="off" />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="apply-channels">Kanal promosi Anda (pisahkan dengan koma, opsional)</Label>
              <Input id="apply-channels" name="channels" placeholder="Instagram @akun, TikTok @akun, YouTube" maxLength={500} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="apply-note">Catatan pengajuan untuk penjual (opsional)</Label>
              <Textarea id="apply-note" name="note" rows={2} maxLength={500} placeholder="Ceritakan singkat audiens atau cara promosi Anda (jangan sertakan nomor HP atau email)." />
            </div>
            <label className="flex min-h-6 items-start gap-2 text-xs leading-relaxed">
              <input type="checkbox" name="noticeAgreed" required className="mt-0.5 size-4 shrink-0 accent-foreground" />
              <span>Saya telah membaca dan menyetujui pemberitahuan afiliator versi {notice.version} di atas, termasuk bahwa komisi dibayarkan langsung oleh penjual toko.</span>
            </label>
            <SubmitButton className="sm:justify-self-start" pendingText="Mengajukan…">Ajukan bergabung ke toko</SubmitButton>
          </form>
        )}
      </section>
    </section>
  );
}
