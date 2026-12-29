import { KeepForm } from "@/components/keep-form";
import { ApprovalStep } from "@/components/approval-step";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, Facts, Nothing, Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attemptStatusLabel, bpsPercent, channelName, invoiceKindLabel, invoiceStatusLabel, invoiceStatusTone, settlementLabel, termLabel, voidReasonLabel } from "@/lib/billing";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { rupiah, tanggal, tanggalIso } from "@/lib/format";
import { billingInvoiceDetail, claimSender, consoleInvoices, correctionState, DomainError, gatewayEnabled, invoiceBreakdown, invoiceClaims, jakartaDate, markPaidRequest, transferCorrectionOf, type InvoiceDetail } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { parsePage } from "@/lib/paging";
import { AccessDenied } from "../../../access-denied";
import { besideOn } from "../../../opened-from";
import { invoiceFrom, invoiceListFilter } from "../../list-filter";
import { FakturSection } from "./faktur-section";
import { correctTransferAction, endTransferClaimAction, failUnknownAttemptAction, markPaidAction, requestCorrectionAction, requestMarkPaidAction, sendReminderAction, voidInvoiceAction } from "./actions";

export const metadata = { title: "Tagihan" };

const EVENT_LABEL: Record<string, string> = {
  invoice_created: "Tagihan dibuat",
  attempt_created: "Percobaan pembayaran dibuat",
  attempt_accepted: "Instruksi pembayaran terbit",
  attempt_failed: "Instruksi pembayaran gagal",
  attempt_paid: "Pembayaran terverifikasi lunas",
  coverage_applied: "Masa aktif diberikan",
  invoice_voided: "Tagihan dibatalkan",
  invoice_lapsed: "Periode lewat tanpa pembayaran",
  invoice_marked_paid: "Dilunasi lewat transfer",
  comp_granted: "Masa gratis diberikan",
  transfer_claimed: "Penjual mengabari sudah transfer",
  transfer_not_found: "Transfer belum bisa dicatat",
  transfer_handled: "Kabar transfer dijawab",
  transfer_corrected: "Transfer yang salah dicatat dikoreksi",
  payment_on_covered_invoice: "Pembayaran masuk untuk tagihan yang sudah lunas",
  payment_on_void_invoice: "Pembayaran masuk untuk tagihan yang sudah dibatalkan",
  status_changed: "Status langganan berubah",
};
const SAVED: Record<string, string> = {
  asked: "Diajukan. Orang kedua memutuskannya di Persetujuan.",
  answered: "Jawaban disimpan. Penjual bisa membacanya dan dapat email.",
  reminded: "Pengingat masuk antrean email.",
  corrected: "Transfer dikoreksi. Masa aktif toko kembali seperti sebelumnya.",
};
const SOURCE_LABEL: Record<string, string> = {
  seller: "penjual (seller)",
  operator: "staf konsol (operator)",
  cron: "penjadwal otomatis (cron)",
};

export default async function AdminInvoicePage({ params, searchParams }: PageProps<"/admin/billing/invoices/[id]">) {
  const g = await consoleGate("/admin/billing/invoices/[id]");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved, back } = await searchParams;
  let d: InvoiceDetail;
  try {
    d = await billingInvoiceDetail(g.op, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "not_found") notFound();
    throw err;
  }
  const { invoice: i } = d;
  const from = invoiceFrom(back);
  const b = invoiceBreakdown(i);
  const list = from.faktur ? null : await consoleInvoices(g.op, { ...invoiceListFilter(from.sp), page: parsePage(from.sp.page) });
  const open = g.caps.includes("billing.manage") && i.kind === "subscription" && i.status === "pending";
  const manage = g.caps.includes("billing.manage");
  const request = open ? await markPaidRequest(g.op, i.id) : null;
  const [claim, ...earlier] = await invoiceClaims(g.op, i.id);
  const waiting = claim?.status === "open" ? claim : null;
  const payable = i.status === "pending";
  const sender = waiting && manage ? await claimSender(g.op, i.id) : null;
  const fix = manage && i.status === "paid" && i.settlementSource === "bookkeeping" ? await correctionState(g.op, i) : null;
  const corrected = i.voidReason === "transfer_corrected" ? await transferCorrectionOf(g.op, i) : null;
  const transferDate = (d.events.find((e) => e.kind === "invoice_marked_paid")?.detail as { transferDate?: string } | undefined)?.transferDate;

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title={<span className="break-all font-mono text-lg sm:text-xl">{i.number}</span>}
        badge={<StatusBadge label={i.kind === "comp" ? "Masa gratis" : invoiceStatusLabel[i.status]} tone={i.kind === "comp" ? "secondary" : invoiceStatusTone[i.status]} />}
        description={`${d.store.name} · ${invoiceKindLabel[i.kind]} ${termLabel(i.termMonths)} · periode ${tanggalIso(i.periodStart)} sampai sebelum ${tanggalIso(i.periodEnd)} · dibuat oleh ${SOURCE_LABEL[i.source] ?? i.source}`}
        back={{ href: from.href, label: from.faktur ? "Faktur pajak" : "Semua tagihan" }}
        action={open && !waiting && !request && (
          <form action={sendReminderAction.bind(null, i.id, from.href, i.storeId)}><CsrfField /><SubmitButton variant="outline">Kirim pengingat</SubmitButton></form>
        )}
        {...(list && { neighbours: from.beside(besideOn(list.invoices, i.id), (x) => `/admin/billing/invoices/${x}`) })}
      />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      <Panel className="gap-6">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm tabular-nums" data-testid="admin-invoice-amounts">
          {b.legal && <><dt className="text-muted-foreground">Harga</dt><dd className="text-right">{rupiah(b.priceIdr)}</dd></>}
          <dt className="text-muted-foreground">{b.legal ? "DPP nilai lain (11/12 dari harga)" : "DPP"}</dt><dd className="text-right">{rupiah(b.baseIdr)}</dd>
          <dt className="text-muted-foreground">PPN{b.rateBps !== null ? ` (${bpsPercent(b.rateBps)}${b.legal ? " dari DPP nilai lain" : ""}, kebijakan pajak #${i.taxPolicyVersionId})` : ""}</dt>
          <dd className="text-right">{i.ppnEnabled ? rupiah(i.ppnIdr) : "Rp0 (PPN mati saat tagihan dibuat)"}</dd>
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{rupiah(i.totalIdr)}</dd>
        </dl>

        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]">
          <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Dibuat</dt><dd>{tanggal(i.createdAt)}</dd></div>
          {i.settlementSource && (
            <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Pelunasan</dt><dd data-testid="admin-invoice-source">{settlementLabel[i.settlementSource]}{i.settlementRef ? ` · ${i.settlementRef}` : ""}{transferDate && ` · ${tanggalIso(transferDate)}`}</dd></div>
          )}
          <div className="grid gap-0.5">
            <dt className="text-xs text-muted-foreground">Masa aktif</dt>
            <dd data-testid="admin-invoice-coverage">
              {i.coverageAppliedAt ? `Diberikan ${tanggal(i.coverageAppliedAt)}` : "Belum diberikan"}
            </dd>
          </div>
          {i.status === "void" && <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Dibatalkan</dt><dd>{voidReasonLabel(i.voidReason)}</dd></div>}
        </dl>
      </Panel>

      {corrected && (
        <ConsoleSection id="koreksi" title="Transfer dikoreksi" data-testid="transfer-corrected">
          <Facts items={[["Dikoreksi", tanggal(corrected.createdAt)], ["Alasan", corrected.reason], ["Semula lunas", tanggal(corrected.paidAt)], ["Bukti semula", corrected.settlementRef], ["Masa aktif", corrected.restoredUntil ? `Dari ${tanggal(corrected.coveredUntil)} kembali ke ${tanggal(corrected.restoredUntil)}` : `Sampai ${tanggal(corrected.coveredUntil)}, ditarik semua`]]} />
        </ConsoleSection>
      )}

      {claim && claim.status !== "recorded" && (
        <ConsoleSection id="kabar" title={waiting ? "Penjual bilang sudah transfer" : claim.status === "not_found" ? "Transfer belum bisa dicatat" : "Kabar transfer sudah dijawab"} description={!waiting || request ? undefined : payable ? `Cek mutasi bank. Tagihannya ${rupiah(i.totalIdr)}. Kalau uangnya sudah masuk penuh, catat di bawah.` : "Tagihan ini sudah tidak bisa dibayar. Cek uangnya, lalu jawab penjual."} data-testid="admin-claim">
          <Facts items={[["Tanggal transfer", tanggalIso(claim.transferDate)], waiting && manage ? ["Nama pengirim", sender] : null, ["Dikirim", tanggal(claim.updatedAt)], claim.endReason ? ["Jawaban tim", claim.endReason] : null]} />
          {waiting && request && <p className="text-sm font-medium" data-testid="claim-asked">{request.status === "approved" ? `Sudah disetujui (#${request.id}), tinggal dijalankan.` : `Sudah diajukan sebagai lunas (#${request.id}). Menunggu orang kedua.`}</p>}
          {waiting && manage && !request && (
            <KeepForm action={endTransferClaimAction.bind(null, i.id, from.href, waiting.id)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end [&>[role=alert]]:col-span-full" aria-label={payable ? "Transfer belum bisa dicatat" : "Jawab kabar transfer"}>
              <div className="grid gap-1.5"><Label htmlFor="claim-reason">{payable ? "Kenapa belum bisa dicatat (dibaca penjual)" : "Jawaban untuk penjual"}</Label>{payable && <p id="claim-reason-help" className="text-xs text-muted-foreground">Uangnya tidak ada, atau jumlahnya tidak pas. Kalau kurang, tulis yang masuk dan kurangnya.</p>}<Input id="claim-reason" name="reason" required minLength={5} maxLength={500} aria-describedby={payable ? "claim-reason-help" : undefined} /></div>
              <SubmitButton variant="outline">{payable ? "Belum bisa dicatat" : "Kirim jawaban"}</SubmitButton>
            </KeepForm>
          )}
        </ConsoleSection>
      )}

      {earlier.length > 0 && (
        <ConsoleSection id="kabar-lama" title="Kabar transfer sebelumnya" data-testid="admin-claims-earlier">
          <ul className="divide-y">
            {earlier.map((c) => (
              <li key={c.id} className="py-3 first:pt-0 last:pb-0"><Facts items={[["Tanggal transfer", tanggalIso(c.transferDate)], c.endedAt ? ["Dijawab", tanggal(c.endedAt)] : null, c.endReason ? ["Jawaban tim", c.endReason] : null]} /></li>
            ))}
          </ul>
        </ConsoleSection>
      )}

      <FakturSection op={g.op} invoiceId={i.id} from={from.href} manage={g.caps.includes("tax.manage")} />

      {(d.attempts.length > 0 || gatewayEnabled()) && <ConsoleSection id="percobaan" title="Percobaan pembayaran">
        {d.attempts.length === 0 ? (
          <Nothing>Belum ada percobaan pembayaran.</Nothing>
        ) : (
          <ul className="divide-y text-sm">
            {d.attempts.map((a) => (
              <li key={a.id} className="grid gap-2 py-3" data-testid="admin-attempt">
                <span className="break-all font-mono font-medium">{a.localReference}</span>
                <span className="text-muted-foreground">{channelName(a.channelCode)} · {rupiah(a.totalIdr)} · {attemptStatusLabel(a)} · berlaku sampai {tanggal(a.expiresAt)}</span>
                {manage && a.requestState === "unknown" && a.status !== "paid" && (
                  <KeepForm action={failUnknownAttemptAction.bind(null, i.id, from.href, i.storeId, a.id)} className="grid gap-2 pt-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end [&>[role=alert]]:col-span-full">
                    <div className="grid gap-1.5"><Label htmlFor={`fu-${a.id}`}>Alasan (penyedia terbukti tidak membuat tagihan)</Label><Input id={`fu-${a.id}`} name="reason" required minLength={5} maxLength={500} /></div>
                    <ConfirmSubmit title="Tandai percobaan ini gagal?" message="Lakukan hanya kalau penyedia pasti tidak membuat tagihan." variant="outline">Tandai gagal</ConfirmSubmit>
                  </KeepForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </ConsoleSection>}

      {open && (
        <ConsoleSection
          id="aksi"
          title="Catat pembayaran transfer"
          className="gap-6"
          description="Menambah masa aktif sesuai periode tagihan ini. Butuh persetujuan orang kedua."
        >
          <ApprovalStep
            request={request}
            facts={request ? [["Jumlah", rupiah(request.payload.amountIdr)], ["Masa aktif", `${tanggalIso(request.payload.coverageStart)} sampai sebelum ${tanggalIso(request.payload.coverageEnd)}`], ["Tanggal transfer", tanggalIso(request.payload.transferDate)], ["Bukti", request.payload.evidence], ["Alasan", request.reason]] : []}
            run={markPaidAction.bind(null, i.id, from.href)}
            runLabel="Tandai lunas"
            confirm={{ title: "Tandai lunas?", message: `${i.number}, ${d.store.name}, ${rupiah(i.totalIdr)}. Masa aktif bertambah sampai sebelum ${tanggalIso(i.periodEnd)}. Kalau salah, koreksinya butuh dua orang dan tidak bisa lagi setelah faktur dicatat.` }}
            ask={
              <KeepForm action={requestMarkPaidAction.bind(null, i.id, from.href, i.storeId)} className="grid gap-3 md:grid-cols-2 [&>[role=alert]]:col-span-full" aria-label="Ajukan pelunasan transfer">
                <div className="grid gap-1.5"><Label htmlFor="mp-evidence">Nomor referensi transfer dari bank</Label><Input id="mp-evidence" name="evidence" required minLength={5} maxLength={200} aria-describedby="mp-evidence-help" /><p id="mp-evidence-help" className="text-xs text-muted-foreground">Satu nomor untuk satu tagihan. Bila satu transfer untuk dua periode, tambahkan “bagian 2”.</p></div>
                <div className="grid gap-1.5"><Label htmlFor="mp-date">Tanggal transfer</Label><Input id="mp-date" name="transferDate" type="date" required defaultValue={waiting?.transferDate} max={jakartaDate(new Date())} /></div>
                <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="mp-reason">Alasan</Label><Input id="mp-reason" name="reason" required minLength={5} maxLength={500} /></div>
                <div className="md:col-span-2"><SubmitButton>Ajukan pelunasan</SubmitButton></div>
              </KeepForm>
            }
          />
        </ConsoleSection>
      )}
      {fix && (
        <ConsoleSection id="koreksi" title="Salah catat transfer?" description="Tagihan ini batal dan masa aktif toko kembali seperti sebelum transfer dicatat. Butuh persetujuan orang kedua." danger data-testid="transfer-correction">
          {fix.refused ? <p className="text-sm">{fix.refused}</p> : (
            <ApprovalStep
              request={fix.request}
              facts={fix.request ? [["Jumlah", rupiah(fix.request.payload.amountIdr)], ["Bukti", fix.request.payload.evidence], ["Masa aktif yang ditarik", `${tanggalIso(fix.request.payload.coverageStart)} sampai sebelum ${tanggalIso(fix.request.payload.coverageEnd)}`], ["Alasan", fix.request.reason]] : []}
              run={correctTransferAction.bind(null, i.id, from.href)}
              runLabel="Koreksi transfer"
              runVariant="destructive"
              confirm={{ title: "Koreksi transfer ini?", message: `${i.number}, ${d.store.name}, ${rupiah(i.totalIdr)}. Tagihan batal dan masa aktifnya ditarik. Tidak bisa dikembalikan.` }}
              ask={
                <KeepForm action={requestCorrectionAction.bind(null, i.id, from.href)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end [&>[role=alert]]:col-span-full" aria-label="Ajukan koreksi transfer">
                  <div className="grid gap-1.5"><Label htmlFor="fix-reason">Alasan koreksi</Label><Input id="fix-reason" name="reason" required minLength={5} maxLength={500} /></div>
                  <SubmitButton variant="outline">Ajukan koreksi</SubmitButton>
                </KeepForm>
              }
            />
          )}
        </ConsoleSection>
      )}
      {open && (
        <ConsoleSection id="batalkan" danger title="Batalkan tagihan" description="Penjual tidak bisa lagi membayar tagihan ini.">
          <KeepForm action={voidInvoiceAction.bind(null, i.id, from.href, i.storeId)} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end [&>[role=alert]]:col-span-full" aria-label="Batalkan tagihan">
            <div className="grid gap-1.5"><Label htmlFor="void-reason">Alasan pembatalan (dibaca penjual, tercetak di tagihan)</Label><Input id="void-reason" name="reason" required minLength={5} maxLength={500} /></div>
            <ConfirmSubmit message="Batalkan tagihan ini? Penjual dapat email berisi alasan ini." variant="destructive">Batalkan</ConfirmSubmit>
          </KeepForm>
        </ConsoleSection>
      )}

      <ConsoleSection id="riwayat" title="Riwayat">
        <ol className="divide-y text-sm">
          {d.events.map((e) => (
            <li key={e.id} className="grid gap-0.5 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
              <time dateTime={e.createdAt.toISOString()} className="text-muted-foreground">{tanggal(e.createdAt)}</time>
              <span className="grid gap-0.5"><span className="font-medium">{EVENT_LABEL[e.kind] ?? e.kind}</span>{e.actorName && <span className="text-muted-foreground">oleh {e.actorName}</span>}<Code>{e.kind}</Code></span>
            </li>
          ))}
        </ol>
      </ConsoleSection>
    </section>
  );
}
