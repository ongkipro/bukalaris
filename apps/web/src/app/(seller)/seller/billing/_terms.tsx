import { CopyButton } from "@/components/copy-button";
import { KeepForm } from "@/components/keep-form";
import { SubmitButton } from "@/components/submit-button";
import { SupportContact } from "@/components/support-contact";
import { termLabel } from "@/lib/billing";
import { rupiah, tanggalIso } from "@/lib/format";
import type { Invoice, NextInvoice, TransferAccount } from "@bukalaris/db";
import type { ReactNode } from "react";
import { chooseTermAction } from "./actions";

/** The four terms with what each costs. The server makes the invoice from the number of months alone. */
export function TermForm({ next }: { next: Extract<NextInvoice, { kind: "open" }> }) {
  return (
    <KeepForm action={chooseTermAction} className="grid gap-4" aria-label="Pilih lama langganan">
      <fieldset className="grid min-w-0">
        <legend className="sr-only">Lama langganan</legend>
        <div className="divide-y">
          {next.offers.map((o) => (
            <label key={o.termMonths} className="flex min-w-0 cursor-pointer items-start gap-3 py-3 text-sm first:pt-0" data-testid={`term-${o.termMonths}`}>
              <input type="radio" name="termMonths" value={o.termMonths} defaultChecked={o.termMonths === next.term} className="mt-0.5 size-4 shrink-0 accent-primary" />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex items-baseline justify-between gap-x-3">
                  <span className="min-w-0 font-medium">{termLabel(o.termMonths)}{o.savedIdr > 0 && <span className="font-normal text-success"> · hemat {rupiah(o.savedIdr)}</span>}</span>
                  <strong className="shrink-0 whitespace-nowrap tabular-nums">{rupiah(o.totalIdr)}</strong>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {rupiah(o.perMonthIdr)} per bulan. {o.ppnIdr > 0 ? `${rupiah(o.dppIdr)} + PPN ${rupiah(o.ppnIdr)}.` : ""} Aktif sampai sebelum {tanggalIso(o.end)}.
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div><SubmitButton variant={next.pending ? "outline" : "default"}>{next.pending ? "Ganti tagihan" : "Buat tagihan"}</SubmitButton></div>
    </KeepForm>
  );
}

const Row = ({ label, copy, children }: { label: string; copy?: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex min-w-0 flex-wrap items-center gap-2 font-medium [overflow-wrap:anywhere] tabular-nums">{children}{copy && <CopyButton value={copy} label={label} daily />}</dd>
  </div>
);

/** T-197: where and what to transfer for one unpaid invoice; the team records the transfer. Without an account set, the team is the way. `pay`: the reader has the button "Saya sudah transfer". */
export function TransferSteps({ invoice, account, storeName, pay }: { invoice: Pick<Invoice, "number" | "totalIdr">; account: TransferAccount | null; storeName: string; pay: boolean }) {
  if (!account) {
    return (
      <div className="grid gap-1 text-sm">
        <p data-testid="billing-team-note">Pembayaran langganan diatur langsung bersama tim Bukalaris.</p>
        <SupportContact storeName={storeName} />
      </div>
    );
  }
  return (
    <div className="grid gap-3 text-sm" data-testid="billing-transfer">
      <dl className="divide-y">
        <Row label="Bank">{account.bank}</Row>
        <Row label="Nomor rekening" copy={account.accountNumber}>{account.accountNumber}</Row>
        <Row label="Atas nama">{account.holder}</Row>
        <Row label="Jumlah transfer" copy={String(invoice.totalIdr)}>{rupiah(invoice.totalIdr)}</Row>
        <Row label="Berita transfer" copy={invoice.number}><span className="font-mono">{invoice.number}</span></Row>
      </dl>
      <p className="text-muted-foreground">Transfer tepat sejumlah itu dan tulis nomor tagihannya, {pay ? "lalu tekan “Saya sudah transfer”." : "lalu minta pemilik toko menekan “Saya sudah transfer” di halaman ini."} Tagihan lunas setelah tim mencatat transfermu.</p>
      <SupportContact storeName={storeName} about={`saya sudah transfer ${rupiah(invoice.totalIdr)} untuk tagihan ${invoice.number}.`} />
    </div>
  );
}
