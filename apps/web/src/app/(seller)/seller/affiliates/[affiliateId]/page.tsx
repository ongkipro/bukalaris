import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  commissionStatusLabel,
  commissionStatusTone,
  defaultWibDateTimeInput,
  membershipStatusLabel,
  membershipStatusTone,
  paymentMethodLabel,
  responseOutcomeLabel,
  responseOutcomeTone,
  SELLER_PAYS_DISCLOSURE,
} from "@/lib/affiliate";
import { sellerScope } from "@/lib/context";
import { BANKS } from "@/lib/finance";
import { rupiah, tanggal } from "@/lib/format";
import {
  can,
  listMemberships,
  payeeBankDetails,
  sellerAffiliateFreezeStatus,
  sellerAffiliateStatement,
} from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { recordCorrectionAction, recordPaymentAction, reversePaymentAction } from "../actions";

export const metadata = { title: "Rincian afiliator — Bukalaris" };

const SAVED_LABEL: Record<string, string> = {
  payment_recorded: "Catatan pembayaran komisi berhasil disimpan. Menunggu konfirmasi dari afiliator.",
  correction_recorded: "Koreksi manual dicatat dan akan otomatis diterapkan pada pembayaran berikutnya.",
  payment_reversed: "Pembayaran dibatalkan melalui catatan pembalik; komisi kembali ke status siap dibayar.",
};

export default async function SellerAffiliateDetailPage({
  params,
  searchParams,
}: PageProps<"/seller/affiliates/[affiliateId]">) {
  const scope = await sellerScope();
  const { affiliateId: rawId } = await params;
  const affiliateId = Number(rawId);
  if (!Number.isSafeInteger(affiliateId) || affiliateId <= 0) notFound();

  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;
  const canPay = can(scope, "affiliate.payments.manage");

  const [statement, memberships, payeeBank, freeze] = await Promise.all([
    sellerAffiliateStatement(scope),
    listMemberships(scope),
    payeeBankDetails(scope, affiliateId),
    sellerAffiliateFreezeStatus(scope),
  ]);

  const member = memberships.find((m) => m.affiliateId === affiliateId) ?? null;
  const summary = statement.summary.find((s) => s.affiliateId === affiliateId) ?? null;
  if (!member && !summary) notFound();

  const lines = statement.lines.filter((l) => l.affiliateId === affiliateId);
  const payments = statement.payments.filter((p) => p.affiliateId === affiliateId);
  const corrections = statement.corrections.filter((c) => c.affiliateId === affiliateId);
  const payableLines = lines.filter((l) => l.status === "payable");
  const openCorrections = corrections.filter((c) => c.paymentId === null);
  const payableSum = payableLines.reduce((acc, l) => acc + l.commissionIdr, 0);
  const openCorrectionsSum = openCorrections.reduce((acc, c) => acc + c.amountIdr, 0);
  const expectedNet = payableSum + openCorrectionsSum;
  const deliveredNonVoid = lines.filter((l) => l.deliveredAt !== null && l.status !== "void");
  const displayName = member?.displayName ?? summary?.affiliateName ?? `Afiliator #${affiliateId}`;
  const defaultTransfer = defaultWibDateTimeInput();

  return (
    <section className="grid max-w-5xl gap-6">
      <div>
        <Link href="/seller/affiliates" className="inline-flex min-h-6 items-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Kembali ke daftar afiliasi
        </Link>
      </div>

      <PageHeader
        title={displayName}
        description="Rincian kewajiban komisi, rekening penerima, dan catatan pembayaran di luar Bukalaris."
        action={
          <div className="flex flex-wrap gap-1.5">
            {member && (
              <StatusBadge
                label={membershipStatusLabel[member.status] ?? member.status}
                tone={membershipStatusTone[member.status] ?? "outline"}
              />
            )}
            {summary?.inArrears && <StatusBadge label={`Menunggak (> ${summary.arrearsDays} hari)`} tone="destructive" />}
            {freeze.frozen && <StatusBadge label="Program dibekukan" tone="destructive" />}
          </div>
        }
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      <p role="note" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        {SELLER_PAYS_DISCLOSURE}
      </p>

      {/* Ringkasan komisi */}
      {summary && (
        <div className="grid gap-2" data-testid="affiliate-detail-summary">
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Menunggu ({summary.pending.count})</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.pending.idr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Siap dibayar ({summary.payable.count})</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.payable.idr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Dicatat bayar ({summary.paid.count})</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.paid.idr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Dikonfirmasi ({summary.confirmed.count})</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.confirmed.idr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Disengketakan ({summary.disputed.count})</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.disputed.idr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Koreksi terbuka</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.openCorrectionsIdr)}</dd>
            </div>
            <div className="rounded-md border bg-muted/20 p-2.5">
              <dt className="text-xs text-muted-foreground">Net terutang</dt>
              <dd className="mt-1 text-right text-sm font-semibold tabular-nums">{rupiah(summary.netOwedIdr)}</dd>
            </div>
          </dl>
          {summary.oldestPayableAt && (
            <p className="text-xs text-muted-foreground">
              Komisi siap bayar tertua sejak {tanggal(summary.oldestPayableAt)} ({summary.oldestPayableAgeDays} hari · batas tunggakan {summary.arrearsDays} hari).
            </p>
          )}
        </div>
      )}

      {/* Rekening penerima komisi (masked unless owner AND payable commission exists) */}
      <section aria-labelledby="payee-bank-heading" className="grid gap-2 rounded-lg border p-4 text-sm" data-testid="payee-bank-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="payee-bank-heading" className="text-base font-semibold">Rekening penerima komisi</h2>
          {payeeBank && (
            <StatusBadge
              label={payeeBank.revealed ? "Nomor lengkap (tercatat di audit)" : "Nomor disamarkan"}
              tone={payeeBank.revealed ? "warning" : "secondary"}
            />
          )}
        </div>
        {payeeBank ? (
          <>
            <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[max-content_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Bank</dt>
              <dd className="font-medium">{payeeBank.bankCode}</dd>
              <dt className="text-muted-foreground">Nomor rekening</dt>
              <dd className="flex flex-wrap items-center gap-2 font-mono" data-testid="payee-bank-account">
                <span>{payeeBank.account}</span>
                {payeeBank.revealed && <CopyButton value={payeeBank.account} label="nomor rekening penerima" />}
              </dd>
              <dt className="text-muted-foreground">Nama pemilik</dt>
              <dd>{payeeBank.holderName}</dd>
              <dt className="text-muted-foreground">Diperbarui</dt>
              <dd className="text-xs text-muted-foreground">{tanggal(payeeBank.changedAt)}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              {payeeBank.revealed
                ? "Nomor rekening lengkap hanya ditampilkan kepada pemilik toko selama masih ada komisi berstatus siap dibayar. Akses ini dicatat di log audit."
                : "Nomor rekening disamarkan. Nomor lengkap hanya ditampilkan kepada pemilik toko saat ada komisi yang siap dibayar."}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Rekening penerima belum tersedia atau belum dapat ditampilkan (hanya muncul setelah afiliator mengisi rekening dan memiliki riwayat komisi di toko ini).
          </p>
        )}
      </section>

      {/* Catat pembayaran komisi (owner only; allowed while billing is read-only) */}
      {canPay && (
        <section aria-labelledby="record-payment-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="record-payment-section">
          <h2 id="record-payment-heading" className="text-base font-semibold">Catat pembayaran komisi</h2>
          <p className="text-xs text-muted-foreground">
            Transfer dana dilakukan di luar Bukalaris. Masukkan data transaksi bank Anda di bawah ini (tanpa unggah berkas); catatan yang tersimpan tidak dapat diubah dan hanya dapat dibatalkan dengan catatan pembalik sebelum dikonfirmasi afiliator.
          </p>
          {payableLines.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada komisi berstatus siap dibayar untuk afiliator ini.</p>
          ) : (
            <form action={recordPaymentAction.bind(null, affiliateId)} className="grid gap-4" aria-label="Catat pembayaran komisi">
              <CsrfField />
              <fieldset className="grid gap-2">
                <legend className="text-xs font-medium text-muted-foreground">Pilih komisi yang dibayar ({payableLines.length} tersedia)</legend>
                <ul className="divide-y rounded-md border">
                  {payableLines.map((l) => (
                    <li key={l.commissionId} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                      <label className="flex min-h-6 items-center gap-2">
                        <input type="checkbox" name="commissionId" value={l.commissionId} defaultChecked className="size-4 shrink-0 accent-foreground" />
                        <span>
                          Komisi #{l.commissionId}
                          {l.payableAt ? ` · siap bayar ${tanggal(l.payableAt)}` : ""}
                        </span>
                        {l.overdue && <StatusBadge label="Lewat batas" tone="destructive" />}
                      </label>
                      <span className="text-right font-medium tabular-nums">{rupiah(l.commissionIdr)}</span>
                    </li>
                  ))}
                </ul>
              </fieldset>

              {openCorrections.length > 0 && (
                <div className="rounded-md border bg-muted/30 p-3 text-xs">
                  <p className="font-medium">Koreksi terbuka yang otomatis ikut diterapkan ({rupiah(openCorrectionsSum)}):</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {openCorrections.map((k) => (
                      <li key={k.correctionId}>
                        <span className="tabular-nums font-medium">{rupiah(k.amountIdr)}</span> — {k.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                Total seluruh komisi siap bayar ditambah koreksi terbuka:{" "}
                <strong className="tabular-nums text-foreground">{rupiah(expectedNet)}</strong>.
                {expectedNet <= 0 ? " Total harus lebih dari Rp 0 untuk mencatat pembayaran." : ""}
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-amount">Jumlah ditransfer (IDR)</Label>
                  <Input id="pay-amount" name="amountIdr" type="number" min={1} required defaultValue={expectedNet > 0 ? expectedNet : undefined} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-time">Waktu transfer (WIB)</Label>
                  <Input id="pay-time" name="transferredAt" type="datetime-local" required defaultValue={defaultTransfer} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-payer-bank">Bank pengirim</Label>
                  <NativeSelect id="pay-payer-bank" name="payerBankCode" defaultValue="BCA">
                    {BANKS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-payer-name">Nama pemilik rekening pengirim</Label>
                  <Input id="pay-payer-name" name="payerAccountName" required minLength={2} maxLength={120} autoComplete="off" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-payee-bank">Bank penerima</Label>
                  <NativeSelect id="pay-payee-bank" name="payeeBankCode" defaultValue={payeeBank?.bankCode ?? "BCA"}>
                    {BANKS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-payee-number">Nomor rekening penerima</Label>
                  <Input
                    id="pay-payee-number"
                    name="payeeAccountNumber"
                    inputMode="numeric"
                    pattern="[0-9]{5,24}"
                    required
                    autoComplete="off"
                    placeholder="5–24 angka tanpa spasi"
                  />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="pay-ref">Nomor referensi transaksi bank</Label>
                  <Input id="pay-ref" name="bankReference" required minLength={3} maxLength={64} autoComplete="off" placeholder="Misal TRF-20261201-001" />
                </div>
              </div>
              <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan catatan…">Simpan catatan pembayaran</SubmitButton>
            </form>
          )}
        </section>
      )}

      {/* Catat koreksi manual (owner only) */}
      {canPay && (
        <section aria-labelledby="record-correction-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="record-correction-section">
          <h2 id="record-correction-heading" className="text-base font-semibold">Catat koreksi manual</h2>
          <p role="note" className="rounded-md bg-amber-500/10 p-2.5 text-xs text-muted-foreground">
            Alasan koreksi akan terlihat oleh afiliator di laporan bersama. Jangan ketik nama, nomor HP, email, alamat, atau nomor pesanan pembeli di kolom alasan.
          </p>
          <form action={recordCorrectionAction.bind(null, affiliateId)} className="grid gap-3 sm:grid-cols-2" aria-label="Catat koreksi komisi">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="corr-amount">Nominal koreksi (IDR, negatif untuk pengurang)</Label>
              <Input id="corr-amount" name="amountIdr" type="number" required placeholder="-5000 atau 5000" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="corr-commission">Komisi rujukan (opsional)</Label>
              <NativeSelect id="corr-commission" name="commissionId" defaultValue="">
                <option value="">Tidak dikaitkan ke satu komisi</option>
                {deliveredNonVoid.map((l) => (
                  <option key={l.commissionId} value={l.commissionId}>
                    Komisi #{l.commissionId} · {rupiah(l.commissionIdr)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="corr-reason">Alasan koreksi</Label>
              <Input id="corr-reason" name="reason" required minLength={3} maxLength={300} placeholder="Misal: retur paket setelah status siap bayar" />
            </div>
            <SubmitButton variant="outline" className="sm:justify-self-start" pendingText="Menyimpan…">Simpan koreksi</SubmitButton>
          </form>
        </section>
      )}

      {/* Riwayat pembayaran */}
      <section aria-labelledby="seller-payments-heading" className="grid gap-3" data-testid="seller-payments-section">
        <h2 id="seller-payments-heading" className="text-base font-semibold">Riwayat catatan pembayaran</h2>
        {payments.length === 0 ? (
          <EmptyState title="Belum ada pembayaran dicatat">Catatan pembayaran yang Anda simpan akan muncul di sini.</EmptyState>
        ) : (
          <ul className="grid gap-3">
            {payments.map((p) => (
              <li key={p.paymentId} className="grid gap-2 rounded-lg border p-4 text-sm" data-testid={`seller-payment-${p.paymentId}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {p.kind === "reversal" ? `Pembalikan #${p.paymentId} (untuk #${p.reversesPaymentId})` : `Pembayaran #${p.paymentId}`}
                    </span>
                    {p.reversedBy !== null && <StatusBadge label={`Dibatalkan (#${p.reversedBy})`} tone="outline" />}
                    {p.response && (
                      <StatusBadge
                        label={responseOutcomeLabel[p.response.outcome] ?? p.response.outcome}
                        tone={responseOutcomeTone[p.response.outcome] ?? "outline"}
                        data-testid={`seller-payment-response-${p.paymentId}`}
                      />
                    )}
                    {p.kind === "payment" && p.reversedBy === null && !p.response && (
                      <StatusBadge label="Menunggu konfirmasi afiliator" tone="warning" />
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
                      <dt className="text-muted-foreground">Penerima</dt>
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
                      <dt className="text-muted-foreground">Tanggapan afiliator</dt>
                      <dd className="break-words">
                        {responseOutcomeLabel[p.response.outcome]} pada {tanggal(p.response.at)}
                        {p.response.reason ? ` — ${p.response.reason}` : ""}
                      </dd>
                    </>
                  )}
                </dl>
                {canPay && p.kind === "payment" && p.reversedBy === null && p.response?.outcome !== "confirmed" && (
                  <form action={reversePaymentAction.bind(null, affiliateId)} className="flex flex-wrap items-end gap-2 border-t pt-2.5" aria-label={`Batalkan pembayaran #${p.paymentId}`}>
                    <CsrfField />
                    <input type="hidden" name="paymentId" value={p.paymentId} />
                    <div className="grid gap-1">
                      <Label htmlFor={`rev-reason-${p.paymentId}`} className="text-xs">Alasan pembatalan</Label>
                      <Input id={`rev-reason-${p.paymentId}`} name="reason" required minLength={3} maxLength={300} placeholder="Misal: salah nominal atau referensi" className="h-8 w-60" />
                    </div>
                    <ConfirmSubmit variant="destructive" size="sm" message={`Buat catatan pembalik untuk pembayaran #${p.paymentId}? Komisi akan kembali siap dibayar.`}>Batalkan catatan</ConfirmSubmit>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Rincian komisi */}
      <section aria-labelledby="seller-lines-heading" className="grid gap-3" data-testid="seller-lines-section">
        <h2 id="seller-lines-heading" className="text-base font-semibold">Rincian komisi</h2>
        {lines.length === 0 ? (
          <EmptyState title="Belum ada baris komisi">Pesanan terafiliasi akan muncul di sini.</EmptyState>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {lines.map((l) => (
              <li key={l.commissionId} className="grid gap-1.5 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Komisi #{l.commissionId}</span>
                    <StatusBadge label={commissionStatusLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} />
                    {l.overdue && <StatusBadge label="Menunggak" tone="destructive" />}
                    {l.paymentId !== null && <span className="text-xs text-muted-foreground">Pembayaran #{l.paymentId}</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dasar <span className="tabular-nums">{rupiah(l.commissionBaseIdr)}</span> · dicatat {tanggal(l.createdAt)}
                    {l.payableAt ? ` · siap bayar ${tanggal(l.payableAt)}` : ""}
                  </p>
                </div>
                <span className="text-right font-semibold tabular-nums">{rupiah(l.commissionIdr)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
