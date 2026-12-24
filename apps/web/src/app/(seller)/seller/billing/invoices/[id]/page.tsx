import { ConsoleSection, Facts } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SupportContact } from "@/components/support-contact";
import { StatusBadge } from "@/components/status-badge";
import { bpsPercent, invoiceKindLabel, invoiceStatusLabel, invoiceStatusTone, settlementLabel, voidReasonLabel } from "@/lib/billing";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal, tanggalIso } from "@/lib/format";
import { can, defaultProviders, DomainError, gatewayEnabled, getInvoice, invoiceAttempts, paymentView, subscriptionChannels } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { Instruction, PayForm } from "../../_payment";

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
  const pay = can(scope, "billing.pay") && invoice.kind === "subscription" && invoice.status === "pending";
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
  const back = typeof status === "string" && ["pending", "paid", "void"].includes(status) ? `/seller/billing?status=${status}` : "/seller/billing";
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title={<span className="break-all font-mono text-lg sm:text-xl">{invoice.number}</span>}
        badge={<StatusBadge label={invoiceStatusLabel[invoice.status]} tone={invoiceStatusTone[invoice.status]} data-testid="invoice-status" />}
        description={`${invoiceKindLabel[invoice.kind]} · periode ${tanggalIso(invoice.periodStart)} sampai sebelum ${tanggalIso(invoice.periodEnd)} WIB`}
        back={{ href: back, label: "Kembali ke langganan" }}
      />
      <Notice error={error} saved={saved} />
      {returned && invoice.status === "pending" && (
        <p role="status" className="text-sm text-muted-foreground" data-testid="billing-returned">
          Menunggu verifikasi pembayaran. Kembali dari halaman bank belum berarti lunas.
        </p>
      )}

      <ConsoleSection id="rincian" title="Rincian biaya" split>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm tabular-nums" data-testid="invoice-amounts">
          <dt className="text-muted-foreground">DPP (dasar pengenaan pajak)</dt>
          <dd className="text-right" data-testid="invoice-dpp">{rupiah(invoice.dppIdr)}</dd>
          <dt className="text-muted-foreground">PPN{invoice.ppnRateBps !== null ? ` (${bpsPercent(invoice.ppnRateBps)})` : ""}</dt>
          <dd className="text-right" data-testid="invoice-ppn">{invoice.ppnEnabled ? rupiah(invoice.ppnIdr) : "Rp0 — belum dipungut"}</dd>
          <dt className="border-t pt-2 font-semibold">Total</dt>
          <dd className="border-t pt-2 text-right font-semibold" data-testid="invoice-total">{rupiah(invoice.totalIdr)}</dd>
        </dl>
      </ConsoleSection>

      {invoice.status === "pending" && invoice.kind === "subscription" && (
        <ConsoleSection id="tagihan-bayar" title={hasGateway ? "Bayar tagihan" : "Pembayaran tagihan"} split>
          {attempt && <Instruction view={paymentView(attempt)} />}
          {!hasGateway ? (
            <div className="grid gap-1">
              <p className="text-sm text-muted-foreground" data-testid="billing-team-note">Pembayaran langganan diatur langsung bersama tim Bukalaris.</p>
              <SupportContact storeName={scope.storeName} />
            </div>
          ) : !pay ? (
            <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa membayar.</p>
          ) : channelError ? (
            <p role="alert" className="text-sm text-destructive">{channelError}</p>
          ) : (
            <PayForm channels={channels} invoiceId={invoice.id} label={attempt ? "Buat instruksi baru" : "Bayar sekarang"} />
          )}
        </ConsoleSection>
      )}

      <ConsoleSection id="detail-tagihan" title="Detail tagihan" split>
        <Facts
          columns={2}
          items={[
            ["Dibuat", <time key="c" dateTime={invoice.createdAt.toISOString()}>{tanggal(invoice.createdAt)}</time>],
            ["Jatuh tempo", <time key="d" dateTime={invoice.dueAt.toISOString()}>{tanggal(invoice.dueAt)}</time>],
            invoice.paidAt ? [invoice.settlementSource === "provider" ? "Lunas" : "Dicatat", <time key="p" dateTime={invoice.paidAt.toISOString()}>{tanggal(invoice.paidAt)}</time>] : null,
            invoice.settlementSource ? ["Sumber", <span key="s" data-testid="invoice-source">{settlementLabel[invoice.settlementSource]}</span>] : null,
            invoice.status === "void" ? ["Dibatalkan", voidReasonLabel(invoice.voidReason)] : null,
          ]}
        />
      </ConsoleSection>
    </section>
  );
}
