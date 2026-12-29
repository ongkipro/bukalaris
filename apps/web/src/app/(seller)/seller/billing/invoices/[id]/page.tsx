import { ConsoleSection, Facts } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { bpsPercent, invoiceKindLabel, invoiceStatusLabel, invoiceStatusTone, settlementLabel, termLabel, voidReasonLabel } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal, tanggalIso } from "@/lib/format";
import { can, defaultProviders, DomainError, gatewayEnabled, getInvoice, invoiceAttempts, invoiceBreakdown, paymentView, sellerFaktur, storeTaxData, subscriptionChannels, transferAccount, transferClaims } from "@bukalaris/db";
import { PrinterIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Instruction, PayForm } from "../../_payment";
import { ClaimRefused, TransferClaimBox } from "../../_claim";
import { TransferSteps } from "../../_terms";

export const metadata = { title: "Tagihan — Bukalaris" };

export default async function InvoicePage({ params, searchParams }: PageProps<"/seller/billing/invoices/[id]">) {
  const scope = await sellerScope();
  const { id } = await params;
  const { error, saved, returned, status } = await searchParams;
  // The store is the scope's; another store's invoice id is invisible (row-level security) and filtered again in the query: not found, never "forbidden".
  const invoice = await getInvoice(scope.exec, scope.storeId, id);
  if (!invoice) notFound();
  const attempts = invoice.status === "pending" ? await invoiceAttempts(scope.exec, scope.storeId, invoice.id) : [];
  const attempt = attempts.find((a) => a.requestState !== "failed" && (a.status === "pending" || a.status === "unknown")) ?? null;
  const hasGateway = gatewayEnabled();
  const account = hasGateway ? null : await transferAccount(scope.exec);
  const pay = can(scope, "billing.pay") && invoice.kind === "subscription" && invoice.status === "pending";
  const claim = invoice.kind === "subscription" && can(scope, "billing.pay") ? ((await transferClaims(scope)).find((c) => c.invoiceId === invoice.id) ?? null) : null;
  let channels: { code: string }[] = [];
  let channelError: string | undefined;
  if (hasGateway && pay) {
    try {
      channels = await subscriptionChannels(defaultProviders().payment);
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      channelError = err.message;
    }
  }
  const b = invoiceBreakdown(invoice);
  const faktur = invoice.status === "paid" && invoice.ppnIdr > 0 ? await sellerFaktur(scope.exec, scope.storeId, invoice.id) : undefined;
  const askTaxData = faktur === null && can(scope, "billing.pay") && !(await storeTaxData(scope));
  const back = typeof status === "string" && ["pending", "paid", "void"].includes(status) ? `/seller/billing?status=${status}` : "/seller/billing";
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title={<span className="break-all font-mono text-lg sm:text-xl">{invoice.number}</span>}
        badge={<StatusBadge label={invoiceStatusLabel[invoice.status]} tone={invoiceStatusTone[invoice.status]} data-testid="invoice-status" />}
        description={`${invoiceKindLabel[invoice.kind]}${invoice.kind === "subscription" ? ` ${termLabel(invoice.termMonths)}` : ""} · periode ${tanggalIso(invoice.periodStart)} sampai sebelum ${tanggalIso(invoice.periodEnd)} WIB`}
        back={{ href: back, label: "Kembali ke langganan" }}
        action={invoice.kind === "subscription" && <Link href={`/seller/billing/invoices/${invoice.id}/cetak`} className={buttonVariants({ variant: "outline" })}><PrinterIcon data-icon="inline-start" aria-hidden />Cetak tagihan</Link>}
      />
      <Notice error={error} saved={saved} />
      {returned && invoice.status === "pending" && (
        <p role="status" className="text-sm text-muted-foreground" data-testid="billing-returned">
          Menunggu verifikasi pembayaran. Kembali dari halaman bank belum berarti lunas.
        </p>
      )}

      <ConsoleSection id="rincian" title="Rincian biaya" split>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm tabular-nums" data-testid="invoice-amounts">
          {b.legal && <><dt className="text-muted-foreground">Harga sebelum PPN</dt><dd className="text-right" data-testid="invoice-price">{rupiah(b.priceIdr)}</dd></>}
          <dt className="text-muted-foreground">{b.legal ? "DPP nilai lain (11/12 dari harga)" : "Harga sebelum PPN"}</dt>
          <dd className="text-right" data-testid="invoice-dpp">{rupiah(b.baseIdr)}</dd>
          <dt className="text-muted-foreground">PPN{b.rateBps !== null ? ` (${bpsPercent(b.rateBps)}${b.legal ? " dari DPP nilai lain" : ""})` : ""}</dt>
          <dd className="text-right" data-testid="invoice-ppn">{invoice.ppnEnabled ? rupiah(invoice.ppnIdr) : "Rp0 — belum dipungut"}</dd>
          <dt className="border-t pt-2 font-semibold">Total</dt>
          <dd className="border-t pt-2 text-right font-semibold" data-testid="invoice-total">{rupiah(invoice.totalIdr)}</dd>
        </dl>
        {b.ppnIdr > 0 && <p className="text-sm text-muted-foreground">Ini tagihan, bukan faktur pajak.</p>}
      </ConsoleSection>

      {invoice.status === "pending" && invoice.kind === "subscription" && (
        <ConsoleSection id="tagihan-bayar" title={hasGateway ? "Bayar tagihan" : "Pembayaran tagihan"} split>
          {attempt && <Instruction view={paymentView(attempt)} />}
          <ClaimRefused claim={claim} />
          {!hasGateway ? (
            claim?.status !== "open" && <TransferSteps invoice={invoice} account={account} storeName={scope.storeName} pay={pay} />
          ) : !pay ? (
            <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa membayar.</p>
          ) : channelError ? (
            <p role="alert" className="text-sm text-destructive">{channelError}</p>
          ) : (
            <PayForm channels={channels} invoiceId={invoice.id} label={attempt ? "Buat instruksi baru" : "Bayar sekarang"} />
          )}
          {pay && (claim || account) && <TransferClaimBox invoiceId={invoice.id} claim={claim} payable on="invoice" secondary={hasGateway} />}
        </ConsoleSection>
      )}
      {invoice.status !== "pending" && (claim?.status === "open" || claim?.status === "handled") && (
        <ConsoleSection id="tagihan-bayar" title="Kabar transfermu" split><TransferClaimBox invoiceId={invoice.id} claim={claim} payable={false} on="invoice" /></ConsoleSection>
      )}

      <ConsoleSection id="detail-tagihan" title="Detail tagihan" split>
        <Facts
          columns={2}
          items={[
            ["Dibuat", <time key="c" dateTime={invoice.createdAt.toISOString()}>{tanggal(invoice.createdAt)}</time>],
            ["Jatuh tempo", <time key="d" dateTime={invoice.dueAt.toISOString()}>{tanggal(invoice.dueAt)}</time>],
            invoice.paidAt ? [invoice.settlementSource === "comp" ? "Dicatat" : "Lunas", <time key="p" dateTime={invoice.paidAt.toISOString()}>{tanggal(invoice.paidAt)}</time>] : null,
            invoice.settlementSource ? ["Sumber", <span key="s" data-testid="invoice-source">{settlementLabel[invoice.settlementSource]}</span>] : null,
            faktur ? ["Nomor faktur pajak", <span key="f" className="font-mono" data-testid="invoice-faktur">{faktur.fakturNumber}</span>] : faktur === null ? ["Faktur pajak", <span key="f" data-testid="invoice-faktur">{askTaxData ? <>Belum dibuat. Tim butuh data pajakmu dulu. <Link href="/seller/billing#data-pajak" className="font-medium underline underline-offset-4">Isi data pajak</Link></> : "Belum dibuat. Nomornya muncul di sini setelah tim membuatnya."}</span>] : null,
            faktur ? ["Tanggal faktur pajak", tanggalIso(faktur.fakturDate)] : null,
            invoice.status === "void" ? ["Dibatalkan", voidReasonLabel(invoice.voidReason)] : null,
          ]}
        />
      </ConsoleSection>
    </section>
  );
}
