import { CopyButton } from "@/components/copy-button";
import { QrisCode } from "@/components/qris-code";
import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { attemptStatusLabel, channelName } from "@/lib/billing";
import { rupiah, tanggal } from "@/lib/format";
import type { SubscriptionPaymentView } from "@bukalaris/db";
import { payAction } from "./actions";

/** The live payment instruction of an invoice (reused on every visit) and its honest status: only a verified settlement is "lunas". */
export function Instruction({ view }: { view: SubscriptionPaymentView }) {
  const i = view.instruction;
  return (
    <section aria-labelledby="instruksi" className="grid min-w-0 gap-3 text-sm" data-testid="billing-instruction">
      <h3 id="instruksi" className="font-semibold">Instruksi pembayaran · {channelName(view.channelCode)}</h3>
      <p data-testid="billing-attempt-status" role="status">{attemptStatusLabel(view)}</p>
      {i?.virtualAccount && (
        <p className="flex flex-wrap items-center gap-2">
          <span>Nomor virtual account: <strong className="select-all break-all font-mono" data-testid="billing-va">{i.virtualAccount}</strong></span>
          <CopyButton value={i.virtualAccount} label="nomor virtual account" />
        </p>
      )}
      {i?.paymentCode && (
        <p className="flex flex-wrap items-center gap-2">
          <span>Kode pembayaran: <strong className="select-all break-all font-mono">{i.paymentCode}</strong></span>
          <CopyButton value={i.paymentCode} label="kode pembayaran" />
        </p>
      )}
      {i?.url && (
        <p><a href={i.url} rel="noopener noreferrer" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">Buka halaman pembayaran</a></p>
      )}
      {i?.qr && <QrisCode payload={i.qr} totalIdr={view.totalIdr} testId="billing-qr" />}
      <p className="text-muted-foreground">
        Total yang dibayar <span className="tabular-nums">{rupiah(view.totalIdr)}</span>
        {view.status === "expired" ? "" : <> · bayar sebelum <span data-testid="billing-expiry">{tanggal(view.expiresAt)}</span></>}.
      </p>
    </section>
  );
}

/** Pay form: one channel select from the provider's current list; the same form is a retry when the instruction failed or expired. */
export function PayForm({ channels, invoiceId, label }: { channels: { code: string }[]; invoiceId?: string | undefined; label: string }) {
  if (channels.length === 0) return <p role="note" className="text-sm text-muted-foreground">Metode pembayaran sedang tidak tersedia. Coba lagi sebentar.</p>;
  return (
    <form action={payAction} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" data-testid="billing-pay-form">
      <CsrfField />
      {invoiceId && <input type="hidden" name="invoiceId" value={invoiceId} />}
      <div className="grid gap-2">
        <Label htmlFor={`channel-${invoiceId ?? "now"}`}>Metode pembayaran</Label>
        <NativeSelect id={`channel-${invoiceId ?? "now"}`} name="channel" defaultValue={channels[0]!.code}>
          {channels.map((c) => (
            <option key={c.code} value={c.code}>{channelName(c.code)}</option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton pendingText="Memproses…">{label}</SubmitButton>
    </form>
  );
}
