import { Logo } from "@/components/brand/logo";
import { PageHeader } from "@/components/page-header";
import { SITE } from "@/components/site/site-config";
import { bpsPercent, invoiceStatusLabel, periode, settlementLabel, termLabel, voidReasonLabel } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggalIso, tanggalSaja } from "@/lib/format";
import { gatewayEnabled, getInvoice, getStoreSettings, invoiceBreakdown, invoiceIssuer, sellerFaktur, supportContact, transferAccount } from "@bukalaris/db";
import { cn } from "cn";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PrintButton } from "../../../../orders/print/print-button";

/** Also the name of the saved PDF. */
export async function generateMetadata({ params }: PageProps<"/seller/billing/invoices/[id]/cetak">): Promise<Metadata> {
  const scope = await sellerScope();
  const invoice = await getInvoice(scope.exec, scope.storeId, (await params).id);
  return { title: invoice ? `Tagihan ${invoice.number} - ${scope.storeName}` : "Tagihan langganan" };
}

/**
 * The invoice of one subscription period on one A4 sheet, to print or save as PDF: the amounts stored on the invoice, never worked out again. It is not a
 * faktur pajak and says so; the number of the faktur is shown once the team has made one. The free months (Rp 0) are no sale and get no sheet.
 */
export default async function InvoiceSheetPage({ params }: PageProps<"/seller/billing/invoices/[id]/cetak">) {
  const scope = await sellerScope();
  const invoice = await getInvoice(scope.exec, scope.storeId, (await params).id);
  if (!invoice || invoice.kind !== "subscription") notFound();
  const pending = invoice.status === "pending";
  const [shop, company, account, faktur] = await Promise.all([
    getStoreSettings(scope),
    invoiceIssuer(scope.exec),
    pending && !gatewayEnabled() ? transferAccount(scope.exec) : null,
    invoice.status === "paid" && invoice.ppnIdr > 0 ? sellerFaktur(scope.exec, scope.storeId, invoice.id) : null,
  ]);
  const b = invoiceBreakdown(invoice);
  const { whatsapp, email } = supportContact();
  const issuer = [company.registeredAddress ?? SITE.company.location, email ?? SITE.contact.email, whatsapp && `WhatsApp ${whatsapp.replace(/^62/, "0")}`].filter(Boolean);
  const buyer = [[shop.publicAddress, shop.publicCity].filter(Boolean).join(", "), shop.publicEmail].filter(Boolean);

  return (
    <section className="grid max-w-4xl gap-6 print:block print:max-w-none">
      <div className="print:hidden">
        <PageHeader back={{ href: `/seller/billing/invoices/${invoice.id}`, label: "Kembali ke tagihan" }} title="Tagihan langganan" action={<PrintButton />} />
      </div>
      <article aria-label={`Tagihan ${invoice.number}`} data-testid="invoice-sheet" className="grid w-full gap-6 rounded-lg border bg-white p-4 text-sm text-black sm:p-10 print:gap-5 print:rounded-none print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <Logo className="h-5 text-primary" />
            <p className="mt-1 font-medium">{company.legalName ?? SITE.company.legalName}</p>
            {issuer.map((line) => <p key={line} className="text-xs [overflow-wrap:anywhere]">{line}</p>)}
          </div>
          <div className="min-w-0 sm:text-right print:text-right">
            <h2 className="text-xl font-semibold">Tagihan</h2>
            <p className="mt-1 font-mono [overflow-wrap:anywhere]">{invoice.number}</p>
            <p className="mt-2 inline-block border-2 border-black px-2 py-0.5 font-semibold" data-testid="invoice-sheet-status">{invoiceStatusLabel[invoice.status]}</p>
          </div>
        </header>

        <div className="grid gap-x-8 gap-y-4 border-y border-black/30 py-4 sm:grid-cols-2 print:grid-cols-2">
          <div className="min-w-0">
            <h3 className="text-xs">Ditagihkan kepada</h3>
            <p className="font-semibold [overflow-wrap:anywhere]">{shop.name}</p>
            {buyer.map((line) => <p key={line} className="[overflow-wrap:anywhere]">{line}</p>)}
          </div>
          <dl className="grid content-start gap-1">
            <Line label="Tanggal tagihan">{tanggalSaja(invoice.createdAt)}</Line>
            {pending && <Line label="Jatuh tempo">{tanggalSaja(invoice.dueAt)}</Line>}
            {invoice.paidAt && <Line label="Tanggal lunas">{tanggalSaja(invoice.paidAt)}</Line>}
            {faktur && <Line label="Faktur pajak"><span className="font-mono">{faktur.fakturNumber}</span>, {tanggalIso(faktur.fakturDate)}</Line>}
          </dl>
        </div>

        <table className="w-full text-left tabular-nums">
          <caption className="sr-only">Yang ditagihkan</caption>
          <thead>
            <tr className="border-b border-black/30"><th scope="col" className="pb-2 font-medium">Keterangan</th><th scope="col" className="pb-2 pl-4 text-right font-medium">Harga</th></tr>
          </thead>
          <tbody>
            <tr className="border-b border-black/30">
              <td className="py-3 align-top"><span className="font-medium">Langganan {SITE.name}, {termLabel(invoice.termMonths)}</span><span className="block text-xs">{periode({ start: invoice.periodStart, end: invoice.periodEnd })}</span></td>
              <td className="py-3 pl-4 text-right align-top whitespace-nowrap">{rupiah(b.priceIdr)}</td>
            </tr>
          </tbody>
        </table>

        <dl className="grid w-full gap-1.5 tabular-nums sm:ml-auto sm:max-w-sm print:ml-auto print:max-w-sm print:break-inside-avoid">
          <Line label={invoice.ppnEnabled ? "Harga sebelum PPN" : "Harga"} money>{rupiah(b.priceIdr)}</Line>
          {b.legal && <Line label="DPP nilai lain (11/12 dari harga)" money>{rupiah(b.baseIdr)}</Line>}
          {invoice.ppnEnabled && <Line label={`PPN${b.rateBps === null ? "" : ` ${bpsPercent(b.rateBps)}${b.legal ? " dari DPP nilai lain" : ""}`}`} money>{rupiah(b.ppnIdr)}</Line>}
          <Line label="Total" strong money><span data-testid="invoice-sheet-total">{rupiah(b.totalIdr)}</span></Line>
        </dl>

        {account && (
          <div className="grid gap-2 border-t border-black/30 pt-4 print:break-inside-avoid" data-testid="invoice-sheet-transfer">
            <h3 className="font-semibold">Cara bayar</h3>
            <dl className="grid gap-1 sm:max-w-md print:max-w-md">
              <Line label="Bank">{account.bank}</Line>
              <Line label="Nomor rekening"><span className="tabular-nums">{account.accountNumber}</span></Line>
              <Line label="Atas nama">{account.holder}</Line>
              <Line label="Berita transfer"><span className="font-mono">{invoice.number}</span></Line>
            </dl>
            <p>Transfer tepat {rupiah(b.totalIdr)}, lalu kirim buktinya ke tim {SITE.name}.</p>
          </div>
        )}
        {invoice.status === "paid" && invoice.settlementSource && <p className="border-t border-black/30 pt-4">{settlementLabel[invoice.settlementSource]}.</p>}
        {invoice.status === "void" && <p className="border-2 border-black p-2 font-semibold">Tagihan ini dibatalkan. Jangan dibayar. {voidReasonLabel(invoice.voidReason)}.</p>}

        <footer className="border-t border-black/30 pt-3 text-xs">Dokumen ini tagihan, bukan faktur pajak.</footer>
      </article>
    </section>
  );
}

/** `money`: an amount never breaks over two lines; its label does. */
const Line = ({ label, strong, money, children }: { label: string; strong?: boolean; money?: boolean; children: ReactNode }) => (
  <div className={cn("flex min-w-0 items-baseline justify-between gap-4", strong && "mt-1 border-t border-black/30 pt-2 text-base font-semibold")}>
    <dt>{label}</dt>
    <dd className={cn("text-right", money ? "shrink-0 whitespace-nowrap" : "min-w-0 [overflow-wrap:anywhere]")}>{children}</dd>
  </div>
);
