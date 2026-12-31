import { CopyButton } from "@/components/copy-button";
import { rupiah } from "@/lib/format";
import type { BuyerBankTransfer } from "@bukalaris/db";

const dt = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
export const PROOF_STATUS_LABEL = { sent: "Terkirim, menunggu penjual", accepted: "Diterima penjual", rejected: "Ditolak penjual" } as const;

/**
 * T-113 (ADR-0013 decision 37): what the buyer of a bank-transfer order must do, on the confirmation and the order-status page: the exact
 * amount (with the unique code of the order when it has one, T-204), the seller's destination accounts frozen on the order, and the end of the payment window. Never the seller's provider.
 */
export function BankTransferInstruction({ bank, storeName }: { bank: BuyerBankTransfer; storeName: string }) {
  if (bank.confirmed || bank.orderStatus !== "awaiting_payment") return null;
  // The buyer has done their part, and the order is not cancelled by itself while the proof waits: nothing here may ask for the money again.
  if (bank.proofs.some((p) => p.status === "sent"))
    return (
      <div className="grid gap-1 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-sm text-emerald-950" data-testid="proof-waiting">
        <p className="font-semibold">Bukti sudah terkirim. Jangan transfer lagi.</p>
        <p className="text-emerald-900">Penjual sedang mencocokkan dana masuk; pesanan tidak dibatalkan otomatis selama bukti menunggu dicek.</p>
      </div>
    );
  // The order is cancelled by the next clean-up run; until then the account numbers must not invite a late transfer.
  if (bank.expired)
    return (
      <p role="alert" className="rounded-lg bg-destructive/10 p-3.5 text-sm text-destructive" data-testid="bank-transfer-expired">
        Batas waktu transfer sudah lewat ({dt.format(bank.expiresAt)} WIB). Jangan transfer lagi untuk pesanan ini. Kalau kamu sudah telanjur transfer, hubungi penjual; kalau belum, buat pesanan baru.
      </p>
    );
  const formattedTotal = rupiah(bank.totalIdr);
  return (
    <section aria-labelledby="bank-transfer-heading" className="grid grid-cols-1 gap-3 text-sm" data-testid="bank-transfer-instruction">
      <h2 id="bank-transfer-heading" className="text-base font-semibold">Transfer ke rekening {storeName}</h2>
      <div className="grid gap-1 rounded-xl border border-amber-300/80 bg-amber-50/60 p-3.5 text-amber-950">
        <span className="text-xs font-medium text-amber-900">Jumlah transfer tepat</span>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xl font-bold tracking-tight tabular-nums" data-testid="bank-transfer-total">
            {bank.uniqueCode > 0 ? (
              <>
                {formattedTotal.slice(0, -3)}
                <span className="rounded bg-amber-100 px-1 text-amber-950">{formattedTotal.slice(-3)}</span>
              </>
            ) : (
              formattedTotal
            )}
          </strong>
          <CopyButton daily value={String(bank.totalIdr)} label="jumlah transfer" />
        </div>
        {bank.uniqueCode > 0 && (
          <div className="grid gap-1.5 border-t border-amber-200/80 pt-2 text-xs text-amber-900">
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 tabular-nums">
              <dt>Total pesanan</dt><dd className="text-right whitespace-nowrap">{rupiah(bank.totalIdr - bank.uniqueCode)}</dd>
              <dt>Kode unik</dt><dd className="text-right whitespace-nowrap" data-testid="bank-transfer-code">{rupiah(bank.uniqueCode)}</dd>
            </dl>
            <p>Transfer persis sampai angka terakhir supaya penjual bisa mengenali pembayaranmu. Kode unik diterima penjual.</p>
          </div>
        )}
      </div>
      <ul className="divide-y rounded-lg border" aria-label="Rekening tujuan">
        {bank.accounts.map((a) => (
          <li key={`${a.bankCode}-${a.accountNumber}`} className="grid grid-cols-1 gap-1 p-3.5" data-testid="bank-account">
            <span className="break-words text-xs text-muted-foreground">
              <strong className="font-semibold text-foreground">{a.bankCode}</strong> · a.n. {a.holderName}
            </span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="select-all break-all font-mono text-lg tracking-tight">{a.accountNumber}</strong>
              <CopyButton daily value={a.accountNumber} label={`nomor rekening ${a.bankCode}`} />
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Bayar sebelum <strong className="font-medium text-foreground" data-testid="bank-transfer-expiry">{dt.format(bank.expiresAt)} WIB</strong>; setelah itu pesanan dibatalkan otomatis. Pesanan diproses setelah penjual mengonfirmasi dana masuk di rekeningnya.
      </p>
    </section>
  );
}
