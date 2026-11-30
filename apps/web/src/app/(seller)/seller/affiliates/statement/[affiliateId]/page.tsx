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
import { sellerScope } from "@/lib/context";
import { BANKS } from "@/lib/finance";
import { rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { AFFILIATE_PAYMENT_MAX_COMMISSIONS, can, payeeBankDetails, sellerAffiliateStatement, type StatementPayment } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { correctionAction, recordPaymentAction, reversePaymentAction } from "../../actions";
import { commissionLabel, commissionTone, SAVED } from "../../labels";
import { SellerPaysNote } from "../../tabs";
import { CommissionPicker } from "./commission-picker";

export const metadata = { title: "Komisi afiliator — Bukalaris" };

/** "2026-11-30T14:05" in WIB: the default of the transfer time field (the action reads it back with `jakartaInstant`). */
const wibNow = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 16);

/**
 * SC-37 (T-110, ADR-0015 decisions 4, 5 and 9; D-39 items 1 to 4 and 11): one affiliate's statement in this store, the payment record with the typed bank
 * data (the "proof", no file: C-A2), corrections and reversals. Both roles read; recording is `affiliate.payments.manage` (owner).
 */
export default async function AffiliateStatementDetailPage({ params, searchParams }: PageProps<"/seller/affiliates/statement/[affiliateId]">) {
  const { affiliateId: raw } = await params;
  const { error, saved } = await searchParams;
  if (!/^[0-9]{1,15}$/.test(raw)) notFound();
  const affiliateId = Number(raw);
  const scope = await sellerScope();
  const stmt = await sellerAffiliateStatement(scope);
  const summary = stmt.summary.find((r) => r.affiliateId === affiliateId);
  if (!summary) notFound();
  const lines = stmt.lines.filter((l) => l.affiliateId === affiliateId).reverse();
  const payments = stmt.payments.filter((p) => p.affiliateId === affiliateId).reverse();
  const corrections = stmt.corrections.filter((k) => k.affiliateId === affiliateId).reverse();
  const openCorrections = corrections.filter((k) => k.paymentId === null);
  const payable = lines.filter((l) => l.status === "payable").reverse(); // oldest first
  const manage = can(scope, "affiliate.payments.manage");
  const bank = await payeeBankDetails(scope, affiliateId);
  const savedKey = typeof saved === "string" ? saved : undefined;
  const banks = bank && !(BANKS as readonly string[]).includes(bank.bankCode) ? [bank.bankCode, ...BANKS] : BANKS;
  const delivered = lines.filter((l) => l.status !== "pending" && l.status !== "void");
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        back={{ href: "/seller/affiliates/statement", label: "Tagihan komisi" }}
        title={summary.affiliateName}
        badge={summary.inArrears ? <StatusBadge label="Tunggakan" tone="destructive" data-testid="arrears-badge" /> : undefined}
        description={`Afiliator #${affiliateId}. Komisi menjadi siap dibayar setelah pesanan diterima pembeli dan masa tunggu selesai.`}
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED[savedKey] : undefined} />
      <SellerPaysNote />

      <dl className="grid gap-3 sm:grid-cols-3" data-testid="pair-summary">
        <div className="grid content-start gap-1 rounded-lg border p-4">
          <dt className="text-sm text-muted-foreground">Siap dibayar</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums" data-testid="pair-payable">{rupiah(summary.payable.idr)}</dd>
          <dd className="text-xs text-muted-foreground">{summary.payable.count} komisi{summary.oldestPayableAgeDays !== null && <>, tertua {summary.oldestPayableAgeDays} hari</>}</dd>
        </div>
        <div className="grid content-start gap-1 rounded-lg border p-4">
          <dt className="text-sm text-muted-foreground">Dibayar, menunggu konfirmasi</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums" data-testid="pair-paid">{rupiah(summary.paid.idr)}</dd>
          <dd className="text-xs text-muted-foreground">Dikonfirmasi {rupiah(summary.confirmed.idr)} · disanggah {rupiah(summary.disputed.idr)}</dd>
        </div>
        <div className="grid content-start gap-1 rounded-lg border p-4">
          <dt className="text-sm text-muted-foreground">Sisa yang harus dibayar</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums">{rupiah(summary.netOwedIdr)}</dd>
          <dd className="text-xs text-muted-foreground">Termasuk koreksi terbuka {rupiah(summary.openCorrectionsIdr)}. Menunggu pesanan diterima: {rupiah(summary.pending.idr)}.</dd>
        </div>
      </dl>
      {summary.inArrears && (
        <p role="note" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm" data-testid="arrears-note">
          {summary.overdue.count} komisi ({rupiah(summary.overdue.idr)}) sudah siap dibayar lebih dari {summary.arrearsDays} hari. Bayar dan catat transfernya; tunggakan yang dibiarkan dapat membuat Bukalaris membekukan program afiliasi toko Anda.
        </p>
      )}

      <section aria-labelledby="rekening" className="grid gap-2 rounded-lg border p-4 text-sm" data-testid="payee-bank">
        <h2 id="rekening" className="text-base font-semibold">Rekening afiliator</h2>
        {bank ? (
          <>
            <p>
              <span className="font-medium">{bank.bankCode}</span> <span className="tabular-nums" data-testid="payee-account">{bank.account}</span> a.n. <span data-testid="payee-holder">{bank.holderName}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {bank.revealed
                ? "Nomor lengkap tampil karena toko masih punya komisi siap dibayar untuk afiliator ini. Setiap tampilan nomor lengkap tercatat."
                : manage
                  ? "Nomor lengkap hanya tampil selama ada komisi siap dibayar."
                  : "Hanya pemilik toko yang melihat nomor rekening lengkap."}{" "}
              Diperbarui afiliator <time dateTime={bank.changedAt.toISOString()}>{tanggal(bank.changedAt)}</time>.
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">Afiliator belum mengisi rekening, atau belum ada komisi untuk afiliator ini. Minta afiliator mengisi rekeningnya di portal afiliasi.</p>
        )}
      </section>

      {manage && (
        <section aria-labelledby="bayar" className="grid gap-3" data-testid="record-payment">
          <div className="grid gap-1">
            <h2 id="bayar" className="text-base font-semibold">Catat pembayaran</h2>
            <p className="text-sm text-muted-foreground">Transfer dulu dari rekening Anda, lalu catat data transaksinya di sini sebagai bukti. Afiliator mengonfirmasi atau menyanggah setiap pembayaran.</p>
          </div>
          {payable.length === 0 ? (
            <EmptyState title="Tidak ada komisi siap dibayar">Komisi muncul di sini setelah pesanan diterima pembeli dan masa tunggu selesai.</EmptyState>
          ) : (
            <form action={recordPaymentAction} className="grid gap-4 rounded-lg border p-4" aria-label="Catat pembayaran komisi">
              <CsrfField />
              <input type="hidden" name="affiliateId" value={affiliateId} />
              <CommissionPicker
                items={payable.slice(0, AFFILIATE_PAYMENT_MAX_COMMISSIONS).map((l) => ({ id: l.commissionId, amountIdr: l.commissionIdr, label: `Komisi #${l.commissionId} · siap ${l.payableAt ? tanggalSaja(l.payableAt) : "—"}` }))}
                correctionsIdr={summary.openCorrectionsIdr}
                preselect={AFFILIATE_PAYMENT_MAX_COMMISSIONS}
              />
              {openCorrections.length > 0 && (
                <div className="grid gap-1 text-sm" data-testid="open-corrections">
                  <p className="font-medium">Koreksi yang ikut dihitung</p>
                  <ul className="grid gap-1">
                    {openCorrections.map((k) => (
                      <li key={k.correctionId} className="flex justify-between gap-2">
                        <span className="min-w-0 [overflow-wrap:anywhere]">{k.reason}</span>
                        <span className="shrink-0 tabular-nums">{rupiah(k.amountIdr)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="amountIdr">Jumlah yang ditransfer (Rp)</Label>
                  <Input id="amountIdr" name="amountIdr" inputMode="numeric" pattern="[0-9.\s]+" required autoComplete="off" aria-describedby="amount-help" />
                  <p id="amount-help" className="text-xs text-muted-foreground">Ketik persis jumlah di bukti transfer. Harus sama dengan total di atas.</p>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="transferredAt">Waktu transfer (WIB)</Label>
                  <Input id="transferredAt" name="transferredAt" type="datetime-local" defaultValue={wibNow()} required />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="payerBankCode">Bank pengirim</Label>
                  <NativeSelect id="payerBankCode" name="payerBankCode" defaultValue="BCA">{BANKS.map((b) => <option key={b} value={b}>{b}</option>)}</NativeSelect>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="payerAccountName">Nama pemilik rekening pengirim</Label>
                  <Input id="payerAccountName" name="payerAccountName" required minLength={2} maxLength={120} autoComplete="off" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="payeeBankCode">Bank penerima</Label>
                  <NativeSelect id="payeeBankCode" name="payeeBankCode" defaultValue={bank?.bankCode ?? "BCA"}>{banks.map((b) => <option key={b} value={b}>{b}</option>)}</NativeSelect>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="payeeAccountNumber">Nomor rekening penerima</Label>
                  <Input id="payeeAccountNumber" name="payeeAccountNumber" inputMode="numeric" pattern="[0-9\s\-]{5,30}" required autoComplete="off" defaultValue={bank?.revealed ? bank.account : undefined} />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="bankReference">Nomor referensi transaksi bank</Label>
                  <Input id="bankReference" name="bankReference" required minLength={3} maxLength={64} autoComplete="off" />
                </div>
              </div>
              <SubmitButton className="sm:justify-self-start" pendingText="Mencatat…">Catat pembayaran</SubmitButton>
            </form>
          )}
        </section>
      )}

      <section aria-labelledby="riwayat-bayar" className="grid gap-3" data-testid="payments">
        <h2 id="riwayat-bayar" className="text-base font-semibold">Riwayat pembayaran</h2>
        {payments.length === 0 ? (
          <EmptyState title="Belum ada pembayaran">Pembayaran yang Anda catat dan jawaban afiliator muncul di sini. Catatan tidak pernah diubah atau dihapus; kesalahan dibatalkan dengan catatan pembatalan.</EmptyState>
        ) : (
          <ul className="divide-y rounded-lg border">
            {payments.map((p) => <PaymentRow key={p.paymentId} p={p} affiliateId={affiliateId} manage={manage} />)}
          </ul>
        )}
      </section>

      <section aria-labelledby="koreksi" className="grid gap-3" data-testid="corrections">
        <div className="grid gap-1">
          <h2 id="koreksi" className="text-base font-semibold">Koreksi</h2>
          <p className="text-sm text-muted-foreground">Potongan (misalnya pesanan dikembalikan setelah komisinya siap dibayar) atau tambahan (misalnya kekurangan bayar sebelumnya). Setiap koreksi terbuka ikut dihitung pada pembayaran berikutnya.</p>
        </div>
        {corrections.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {corrections.map((k) => (
              <li key={k.correctionId} className="grid gap-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="grid min-w-0 gap-0.5">
                  <span className="[overflow-wrap:anywhere]">{k.reason}</span>
                  <span className="text-muted-foreground">
                    <time dateTime={k.createdAt.toISOString()}>{tanggal(k.createdAt)}</time>
                    {k.commissionId && <> · komisi #{k.commissionId}</>}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className={`font-medium tabular-nums ${k.amountIdr < 0 ? "text-destructive" : ""}`}>{rupiah(k.amountIdr)}</span>
                  <StatusBadge label={k.paymentId ? `Diterapkan pada pembayaran #${k.paymentId}` : "Terbuka"} tone={k.paymentId ? "secondary" : "warning"} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <form action={correctionAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" aria-label="Catat koreksi">
            <CsrfField />
            <input type="hidden" name="affiliateId" value={affiliateId} />
            <div className="grid gap-1.5">
              <Label htmlFor="direction">Jenis koreksi</Label>
              <NativeSelect id="direction" name="direction" defaultValue="deduct">
                <option value="deduct">Potongan (mengurangi)</option>
                <option value="add">Tambahan (menambah)</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="corr-amount">Jumlah (Rp)</Label>
              <Input id="corr-amount" name="amountIdr" inputMode="numeric" pattern="[0-9.\s]+" required autoComplete="off" />
            </div>
            {delivered.length > 0 && (
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="corr-commission">Tentang komisi (opsional)</Label>
                <NativeSelect id="corr-commission" name="commissionId" defaultValue="">
                  <option value="">Tidak terkait satu komisi</option>
                  {delivered.map((l) => <option key={l.commissionId} value={l.commissionId}>Komisi #{l.commissionId} · {rupiah(l.commissionIdr)}</option>)}
                </NativeSelect>
              </div>
            )}
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="corr-reason">Alasan</Label>
              <Textarea id="corr-reason" name="reason" required maxLength={300} rows={2} aria-describedby="corr-warning" />
              <p id="corr-warning" role="note" className="rounded-md bg-amber-500/10 p-2 text-xs" data-testid="no-buyer-data-warning">
                <strong>Jangan tulis data pembeli</strong> (nama, nomor HP, alamat atau nomor pesanan) di alasan. Afiliator membaca alasan ini. Tulis singkat, misalnya &ldquo;Barang dikembalikan setelah komisi siap dibayar&rdquo;.
              </p>
            </div>
            <SubmitButton variant="outline" className="sm:col-span-2 sm:justify-self-start">Catat koreksi</SubmitButton>
          </form>
        )}
      </section>

      <section aria-labelledby="komisi" className="grid gap-3" data-testid="lines">
        <h2 id="komisi" className="text-base font-semibold">Semua komisi</h2>
        {lines.length === 0 ? (
          <EmptyState title="Belum ada komisi">Komisi tercatat saat pembeli memesan lewat tautan atau kode afiliator ini.</EmptyState>
        ) : (
          <ul className="divide-y rounded-lg border">
            {lines.map((l) => (
              <li key={l.commissionId} className="grid gap-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`line-${l.commissionId}`}>
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium">Komisi #{l.commissionId}</span>
                  <span className="text-muted-foreground">
                    Dari penjualan {rupiah(l.commissionBaseIdr)} · dicatat <time dateTime={l.createdAt.toISOString()}>{tanggalSaja(l.createdAt)}</time>
                    {l.payableAt && <> · siap <time dateTime={l.payableAt.toISOString()}>{tanggalSaja(l.payableAt)}</time></>}
                    {l.paymentId && <> · pembayaran #{l.paymentId}</>}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className="font-medium tabular-nums">{rupiah(l.commissionIdr)}</span>
                  <StatusBadge label={commissionLabel[l.status]} tone={commissionTone[l.status]} />
                  {l.overdue && <StatusBadge label="Lewat batas" tone="destructive" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

function PaymentRow({ p, affiliateId, manage }: { p: StatementPayment; affiliateId: number; manage: boolean }) {
  if (p.kind === "reversal")
    return (
      <li className="grid gap-1 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`payment-${p.paymentId}`}>
        <div className="grid min-w-0 gap-0.5">
          <span className="font-medium">Pembatalan #{p.paymentId} atas pembayaran #{p.reversesPaymentId}</span>
          <span className="text-muted-foreground [overflow-wrap:anywhere]"><time dateTime={p.recordedAt.toISOString()}>{tanggal(p.recordedAt)}</time>{p.reason && <> · {p.reason}</>}</span>
        </div>
        <span className="font-medium tabular-nums text-destructive sm:text-right">{rupiah(p.amountIdr)}</span>
      </li>
    );
  const answer = p.response;
  const reversible = manage && p.reversedBy === null && answer?.outcome !== "confirmed";
  return (
    <li className="grid gap-2 p-3 text-sm" data-testid={`payment-${p.paymentId}`}>
      <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="grid min-w-0 gap-0.5">
          <span className="font-medium">Pembayaran #{p.paymentId}</span>
          <span className="text-muted-foreground [overflow-wrap:anywhere]">
            {p.transferredAt && <>Transfer <time dateTime={p.transferredAt.toISOString()}>{tanggal(p.transferredAt)}</time> · </>}
            {p.payerBankCode} a.n. {p.payerAccountName} → {p.payeeBankCode} {p.payeeAccountMasked} · ref. {p.bankReference}
          </span>
          {answer?.reason && <span className="text-muted-foreground [overflow-wrap:anywhere]">Alasan sanggahan: {answer.reason}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <span className="font-medium tabular-nums">{rupiah(p.amountIdr)}</span>
          {p.reversedBy !== null ? (
            <StatusBadge label={`Dibatalkan (#${p.reversedBy})`} tone="outline" />
          ) : answer ? (
            <StatusBadge label={answer.outcome === "confirmed" ? "Dikonfirmasi afiliator" : "Disanggah afiliator"} tone={answer.outcome === "confirmed" ? "success" : "destructive"} />
          ) : (
            <StatusBadge label="Menunggu konfirmasi afiliator" tone="warning" />
          )}
        </div>
      </div>
      {reversible && (
        <form action={reversePaymentAction} className="flex flex-wrap items-end gap-2" aria-label={`Batalkan pembayaran #${p.paymentId}`}>
          <CsrfField />
          <input type="hidden" name="affiliateId" value={affiliateId} />
          <input type="hidden" name="paymentId" value={p.paymentId} />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <Label htmlFor={`rev-${p.paymentId}`}>Alasan pembatalan</Label>
            <Input id={`rev-${p.paymentId}`} name="reason" required maxLength={300} autoComplete="off" className="min-w-40" />
          </div>
          <ConfirmSubmit size="sm" variant="outline" message={`Batalkan pembayaran #${p.paymentId} sebesar ${rupiah(p.amountIdr)}? Komisinya kembali siap dibayar dan catatan pembatalan tidak dapat dihapus.`}>
            Batalkan pembayaran
          </ConfirmSubmit>
        </form>
      )}
    </li>
  );
}
