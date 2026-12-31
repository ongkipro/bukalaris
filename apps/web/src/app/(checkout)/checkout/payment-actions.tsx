import { CopyButton } from "@/components/copy-button";
import { QrisCode } from "@/components/qris-code";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { SubmitButton } from "@/components/submit-button";
import { gatewayEnabled, type OrderPaymentView } from "@bukalaris/db";

// T-106 (ADR-0013 decisions 21 to 25, RL-PAY-RECHECK): what a buyer may do about a prepaid order that still awaits payment, on the checkout
// confirmation and on the signed order-status page. "Check now" only schedules a status check on the store's own key (the page shows the
// last known status); a new instruction is offered only when the last one failed or expired, and the old one stays payable.

export const paymentSavedText: Record<string, string> = {
  recheck: "Status pembayaran sedang dicek ke penyedia pembayaran. Muat ulang halaman ini sebentar lagi.",
  retry: "Tagihan baru sedang dibuat. Muat ulang halaman ini sebentar lagi. Tagihan lama tetap tercatat; bila sudah terlanjur dibayar, pesanan tetap diproses.",
};

export function PaymentActions({ payment, orderStatus, recheck, retry, csrf }: {
  payment: OrderPaymentView | null;
  orderStatus: string;
  recheck: (f: FormData) => Promise<void>;
  retry: (f: FormData) => Promise<void>;
  /** Cart CSRF token of the confirmation page; the signed order-status link is its own authority. */
  csrf?: string;
}) {
  if (!gatewayEnabled() || !payment || orderStatus !== "awaiting_payment" || payment.status === "paid") return null;
  const checkable = payment.requestState === "accepted";
  if (!checkable && !payment.retryable) return null;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" data-testid="payment-actions">
      {checkable && (
        <form action={recheck} aria-label="Cek status pembayaran">
          {csrf && <CsrfField token={csrf} />}
          <SubmitButton variant="outline" className="w-full sm:w-auto" pendingText="Mengecek…">Saya sudah bayar, cek status</SubmitButton>
        </form>
      )}
      {payment.retryable && (
        <form action={retry} aria-label="Buat tagihan baru">
          {csrf && <CsrfField token={csrf} />}
          <SubmitButton className="w-full sm:w-auto" pendingText="Membuat tagihan…">Buat tagihan baru</SubmitButton>
        </form>
      )}
    </div>
  );
}

/** How to pay an online bill, on both pages: the provider's own number, code, page or QR, each with its copy button. */
export function PaymentCodes({ payment, qrTestId, expiry }: { payment: OrderPaymentView; qrTestId: string; expiry: string }) {
  const i = payment.instruction;
  if (!i) return null;
  return (
    <div className="grid grid-cols-1 gap-3 rounded-lg bg-muted/60 p-3 text-sm" data-testid="payment-instruction">
      {i.virtualAccount && (
        <div>
          <p className="text-muted-foreground">Nomor virtual account</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="select-all break-all font-mono text-lg" data-testid="payment-va">{i.virtualAccount}</strong>
            <CopyButton daily value={i.virtualAccount} label="nomor virtual account" />
          </p>
        </div>
      )}
      {i.paymentCode && (
        <div>
          <p className="text-muted-foreground">Kode pembayaran</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="select-all break-all font-mono text-lg" data-testid="payment-code">{i.paymentCode}</strong>
            <CopyButton daily value={i.paymentCode} label="kode pembayaran" />
          </p>
        </div>
      )}
      {i.url && <a href={i.url} rel="noopener noreferrer" className={buttonVariants({ className: "w-full sm:w-fit" })} data-testid="payment-url">Buka halaman pembayaran</a>}
      {i.qr && <QrisCode payload={i.qr} totalIdr={payment.totalIdr} testId={qrTestId} />}
      <p>Bayar sebelum <strong className="font-medium" data-testid="payment-expiry">{expiry}</strong>.</p>
    </div>
  );
}
