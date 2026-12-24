import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { CommissionSummary } from "@/components/commission-summary";
import { ConsoleSection, Facts, Nothing, Panel } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FormGuard } from "@/components/form-guard";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  commissionStatusLabel,
  commissionStatusTone,
  defaultWibDateTimeInput,
  membershipStatusLabel,
  membershipStatusTone,
  paymentMethodLabel,
  responseOutcomeLabel,
  responseOutcomeTone,
} from "@/lib/affiliate";
import { CsrfField } from "@/lib/auth-csrf-form";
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
import { PlusIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { recordCorrectionAction, recordPaymentAction, reversePaymentByIdAction } from "../actions";
import { CommissionPicker } from "./commission-picker";

export const metadata = { title: "Rincian afiliator — Bukalaris" };

const PAYMENTS = 5;
const LINES = 10;
const SAVED_LABEL: Record<string, string> = {
  payment_recorded: "Pembayaran dicatat. Menunggu konfirmasi afiliator.",
  correction_recorded: "Koreksi manual dicatat dan ikut di pembayaran berikutnya.",
  payment_reversed: "Catatan pembayaran dibatalkan. Komisinya siap dibayar lagi.",
};

export default async function SellerAffiliateDetailPage({
  params,
  searchParams,
}: PageProps<"/seller/affiliates/[affiliateId]">) {
  const scope = await sellerScope();
  const { affiliateId: rawId } = await params;
  const affiliateId = Number(rawId);
  if (!Number.isSafeInteger(affiliateId) || affiliateId <= 0) notFound();

  const sp = await searchParams;
  const { error, saved } = sp;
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
  const status = typeof sp.status === "string" && Object.hasOwn(commissionStatusLabel, sp.status) ? sp.status : undefined;
  const at = listPages(`/seller/affiliates/${affiliateId}`, ["bayar", "komisi"], sp, status ? { status } : {});
  // Newest first, a few at a time: the history is looked up, not worked through.
  const paymentPage = at("bayar", [...payments].sort((a, b) => b.paymentId - a.paymentId), "seller-payments-heading", PAYMENTS);
  const linePage = at("komisi", lines.filter((l) => !status || l.status === status).sort((a, b) => b.commissionId - a.commissionId), "seller-lines-heading", LINES);
  const payableLines = lines.filter((l) => l.status === "payable");
  const openCorrections = corrections.filter((c) => c.paymentId === null);
  const deliveredNonVoid = lines.filter((l) => l.deliveredAt !== null && l.status !== "void");
  const displayName = member?.displayName ?? summary?.affiliateName ?? `Afiliator #${affiliateId}`;
  const defaultTransfer = defaultWibDateTimeInput();
  const pickerKey = `${payableLines.map((l) => l.commissionId).join(",")}:${openCorrections.map((c) => c.correctionId).join(",")}`;

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title={displayName}
        back={{ href: "/seller/affiliates?tab=tagihan", label: "Komisi" }}
        badge={
          <span className="flex flex-wrap gap-1.5">
            {member && (
              <StatusBadge
                label={membershipStatusLabel[member.status] ?? member.status}
                tone={membershipStatusTone[member.status] ?? "outline"}
              />
            )}
            {summary?.inArrears && <StatusBadge label={`Menunggak ${summary.oldestPayableAgeDays} hari`} tone="destructive" />}
            {freeze.frozen && <StatusBadge label="Program dibekukan" tone="destructive" />}
          </span>
        }
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {summary && (
        <Panel data-testid="affiliate-detail-summary">
          <h2 className="sr-only">Ringkasan komisi</h2>
          <CommissionSummary s={summary} current={status} href={(k) => `/seller/affiliates/${affiliateId}?status=${k}#seller-lines-heading`} />
        </Panel>
      )}

      {/* Rekening penerima komisi (masked unless owner AND payable commission exists) */}
      <ConsoleSection
        id="payee-bank-heading"
        title="Rekening penerima komisi"
        split
        action={
          payeeBank && (
            <StatusBadge
              label={payeeBank.revealed ? "Nomor lengkap (tercatat di audit)" : "Nomor disamarkan"}
              tone={payeeBank.revealed ? "warning" : "secondary"}
            />
          )
        }
        className="text-sm"
        data-testid="payee-bank-section"
      >
        {payeeBank ? (
          <div className="grid gap-3">
            <Facts
              columns={2}
              items={[
                ["Bank", <span key="b" className="font-medium">{payeeBank.bankCode}</span>],
                [
                  "Nomor rekening",
                  <span key="a" className="flex flex-wrap items-center gap-2 font-mono" data-testid="payee-bank-account">
                    <span>{payeeBank.account}</span>
                    {payeeBank.revealed && <CopyButton value={payeeBank.account} label="nomor rekening penerima" />}
                  </span>,
                ],
                ["Nama pemilik", payeeBank.holderName],
                ["Diperbarui", tanggal(payeeBank.changedAt)],
              ]}
            />
            <p className="text-xs text-muted-foreground">
              Nomor lengkap hanya tampil untuk pemilik toko saat ada komisi siap dibayar.
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Muncul setelah afiliator mengisi rekening dan punya komisi di toko ini.
          </p>
        )}
      </ConsoleSection>

      {/* Catat pembayaran komisi (owner only; allowed while billing is read-only) */}
      {canPay && (
        <ConsoleSection
          id="record-payment-heading"
          title="Catat pembayaran komisi"
          split
          description="Transfer sendiri lewat bank, lalu catat di sini. Bukalaris tidak memegang uangnya."
          className="text-sm"
          data-testid="record-payment-section"
        >
          {payableLines.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada komisi yang siap dibayar.</p>
          ) : (
            <KeepForm key={pickerKey} action={recordPaymentAction.bind(null, affiliateId)} className="grid min-w-0 gap-4" aria-label="Catat pembayaran komisi">
              <CommissionPicker
                items={payableLines.map((l) => ({
                  id: l.commissionId,
                  amountIdr: l.commissionIdr,
                  label: `Komisi #${l.commissionId}${l.payableAt ? ` · siap bayar ${tanggal(l.payableAt)}` : ""}`,
                  overdue: l.overdue,
                }))}
                corrections={openCorrections.map((c) => ({ correctionId: c.correctionId, amountIdr: c.amountIdr, reason: c.reason }))}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid content-start gap-2">
                  <Label htmlFor="pay-time">Waktu transfer (WIB)</Label>
                  <Input id="pay-time" name="transferredAt" type="datetime-local" required defaultValue={defaultTransfer} />
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="pay-payer-bank">Bank pengirim</Label>
                  <NativeSelect id="pay-payer-bank" name="payerBankCode" defaultValue="BCA">
                    {BANKS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="pay-payer-name">Nama pemilik rekening pengirim</Label>
                  <Input id="pay-payer-name" name="payerAccountName" required minLength={2} maxLength={120} autoComplete="off" />
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="pay-payee-bank">Bank penerima</Label>
                  <NativeSelect id="pay-payee-bank" name="payeeBankCode" defaultValue={payeeBank?.bankCode ?? "BCA"}>
                    {BANKS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid content-start gap-2">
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
                <div className="grid content-start gap-2">
                  <Label htmlFor="pay-ref">Nomor referensi transaksi bank</Label>
                  <Input id="pay-ref" name="bankReference" required minLength={3} maxLength={64} autoComplete="off" placeholder="Misal TRF-20261201-001" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Catatan tidak bisa diubah, hanya bisa dibatalkan sebelum afiliator konfirmasi.</p>
              <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan catatan…">Simpan catatan pembayaran</SubmitButton>
              <FormGuard />
            </KeepForm>
          )}
        </ConsoleSection>
      )}

      {/* Koreksi manual (owner only) */}
      {canPay && (
        <ConsoleSection
          id="record-correction-heading"
          title="Koreksi manual"
          split
          description="Otomatis masuk ke pembayaran berikutnya."
          action={
            <SidePanel name="koreksi" title="Catat koreksi manual" triggerVariant="outline" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Catat koreksi</>}>
              <form action={recordCorrectionAction.bind(null, affiliateId)} className={panelFormClass} aria-label="Catat koreksi komisi">
                <CsrfField />
                <PanelBody>
                  <p role="note" className="rounded-lg bg-warning-soft px-3 py-2.5 text-sm">
                    Alasannya dibaca afiliator. Jangan tulis nama, kontak, alamat, atau nomor pesanan pembeli.
                  </p>
                  <div className="grid gap-2">
                    <Label htmlFor="corr-direction">Jenis koreksi</Label>
                    <NativeSelect id="corr-direction" name="direction" defaultValue="deduct">
                      <option value="deduct">Potongan (mengurangi)</option>
                      <option value="add">Tambahan (menambah)</option>
                    </NativeSelect>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="corr-amount">Nominal koreksi (IDR)</Label>
                    <Input id="corr-amount" name="amountIdr" type="number" min={1} required placeholder="5000" />
                  </div>
                  <div className="grid gap-2">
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
                  <div className="grid gap-2">
                    <Label htmlFor="corr-reason">Alasan koreksi</Label>
                    <Input id="corr-reason" name="reason" required minLength={3} maxLength={300} placeholder="Misalnya: retur paket setelah status siap bayar" />
                  </div>
                </PanelBody>
                <PanelFooter>
                  <SubmitButton pendingText="Menyimpan…">Simpan koreksi</SubmitButton>
                </PanelFooter>
              </form>
            </SidePanel>
          }
          className="text-sm"
          data-testid="record-correction-section"
        >
          {openCorrections.length === 0 ? (
            <Nothing>Tidak ada koreksi terbuka.</Nothing>
          ) : (
            <ul className="grid gap-2">
              {openCorrections.map((c) => (
                <li key={c.correctionId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
                  <span className="[overflow-wrap:anywhere]">{c.reason}</span>
                  <span className="text-right font-medium tabular-nums">{rupiah(c.amountIdr)}</span>
                </li>
              ))}
            </ul>
          )}
        </ConsoleSection>
      )}

      {/* Riwayat pembayaran */}
      <ConsoleSection id="seller-payments-heading" title="Riwayat catatan pembayaran" data-testid="seller-payments-section">
        {payments.length === 0 ? (
          <EmptyState pose="money" title="Belum ada pembayaran dicatat" />
        ) : (
          <ul className="divide-y">
            {paymentPage.rows.map((p) => (
              <li key={p.paymentId} className="grid gap-1 py-3 first:pt-0 text-sm" data-testid={`seller-payment-${p.paymentId}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-semibold [overflow-wrap:anywhere]">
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
                  <span className="text-right font-semibold whitespace-nowrap tabular-nums">{rupiah(p.amountIdr)}</span>
                </div>
                <Disclosure title={p.kind === "payment" ? "Rincian transfer" : "Rincian pembalikan"} open={p.kind === "payment" && p.reversedBy === null && p.response?.outcome !== "confirmed"}>
                  <Facts
                    columns={2}
                    items={
                      p.kind === "payment"
                        ? [
                            ["Metode & referensi", <span key="m">{paymentMethodLabel[p.method ?? ""] ?? p.method} · <span className="font-mono">{p.bankReference}</span></span>],
                            ["Pengirim", `${p.payerBankCode} · ${p.payerAccountName}`],
                            ["Penerima", <span key="p" className="font-mono">{p.payeeBankCode} {p.payeeAccountMasked}</span>],
                            ["Waktu transfer", `${p.transferredAt ? tanggal(p.transferredAt) : "—"} · dicatat ${tanggal(p.recordedAt)}`],
                            p.response
                              ? ["Tanggapan afiliator", `${responseOutcomeLabel[p.response.outcome]} pada ${tanggal(p.response.at)}${p.response.reason ? ` — ${p.response.reason}` : ""}`]
                              : null,
                          ]
                        : [
                            ["Alasan pembalikan", p.reason],
                            ["Dicatat", tanggal(p.recordedAt)],
                          ]
                    }
                  />
                </Disclosure>
                {canPay && p.kind === "payment" && p.reversedBy === null && p.response?.outcome !== "confirmed" && (
                  <div>
                    <AskButton
                      danger
                      action={reversePaymentByIdAction.bind(null, affiliateId, p.paymentId)}
                      label="Batalkan catatan"
                      icon={<Undo2Icon />}
                      title={`Batalkan pembayaran #${p.paymentId}?`}
                      message="Catatan pembalik dibuat dan komisi kembali siap dibayar."
                      ask={{ name: "reason", label: "Alasan pembatalan", placeholder: "Misal: salah nominal atau referensi", minLength: 3, maxLength: 300 }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pager size={PAYMENTS} page={paymentPage.page} pages={paymentPage.pages} total={paymentPage.total} noun="catatan" name="pembayaran" href={paymentPage.href} />
      </ConsoleSection>

      {/* Rincian komisi */}
      <ConsoleSection
        id="seller-lines-heading"
        title={status ? `Rincian komisi: ${commissionStatusLabel[status]}` : "Rincian komisi"}
        action={status && <Link href={`/seller/affiliates/${affiliateId}#seller-lines-heading`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Tampilkan semua</Link>}
        data-testid="seller-lines-section"
      >
        {lines.length === 0 ? (
          <EmptyState pose="money" title="Belum ada komisi" />
        ) : linePage.total === 0 ? (
          <Nothing>Tidak ada komisi dengan status ini.</Nothing>
        ) : (
          <Table className="max-md:block">
            <caption className="sr-only">Rincian komisi</caption>
            <TableHeader className="max-md:sr-only">
              <TableRow>
                <TableHead>Komisi</TableHead>
                <TableHead numeric>Dasar</TableHead>
                <TableHead>Status</TableHead>
                <TableHead numeric>Komisi (IDR)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {linePage.rows.map((l) => (
                <TableRow key={l.commissionId} className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1 max-md:py-3 max-md:*:px-3 max-md:*:py-0">
                  <TableCell className="whitespace-normal max-md:col-start-1 max-md:row-start-1">
                    <span className="font-medium">Komisi #{l.commissionId}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Dicatat {tanggal(l.createdAt)}{l.payableAt ? ` · siap bayar ${tanggal(l.payableAt)}` : ""}
                      {l.paymentId !== null ? ` · Pembayaran #${l.paymentId}` : ""}
                    </span>
                  </TableCell>
                  <TableCell numeric className="text-muted-foreground max-md:col-start-1 max-md:row-start-2 max-md:text-left max-md:text-xs">
                    <span className="md:hidden">Dasar: </span>{rupiah(l.commissionBaseIdr)}
                  </TableCell>
                  <TableCell className="max-md:col-span-2 max-md:row-start-3 max-md:mt-1">
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge label={commissionStatusLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} />
                      {l.overdue && <StatusBadge label="Menunggak" tone="destructive" />}
                    </span>
                  </TableCell>
                  <TableCell numeric className="font-medium max-md:col-start-2 max-md:row-start-1">
                    {rupiah(l.commissionIdr)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager size={LINES} page={linePage.page} pages={linePage.pages} total={linePage.total} noun="komisi" href={linePage.href} />
      </ConsoleSection>
    </section>
  );
}
