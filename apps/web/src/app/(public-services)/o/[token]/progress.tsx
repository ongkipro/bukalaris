import type { OrderStatus, parcelTrouble } from "@bukalaris/db";
import { cn } from "cn";
import { CheckIcon } from "lucide-react";

type Step = { label: string; at: readonly OrderStatus[] };

/** What happens next. None while a payment is awaited: the payment section right below knows whether to pay, renew the bill or wait for the seller. */
function statusNote(status: OrderStatus, hasPhysical: boolean, tracked: boolean, trouble: ReturnType<typeof parcelTrouble>): string | null {
  if (status === "awaiting_confirmation" || status === "on_hold")
    return "Penjual sedang meninjau pesanan dan akan menghubungi nomor HP kamu sebelum dikirim.";
  if (status === "placed" || status === "processing")
    return hasPhysical
      ? "Pesanan sedang disiapkan penjual untuk diserahkan ke kurir."
      : "Pesananmu sedang diproses.";
  if (trouble === "undelivered") return "Kurir belum berhasil menyerahkan paketnya. Pastikan ada yang menerima, atau kabari penjual kapan kamu bisa menerimanya.";
  if (trouble === "returning") return "Paket sedang dibawa kembali ke toko. Hubungi penjual kalau kamu masih mau menerimanya.";
  if (status === "shipped") return `Paket sudah diserahkan ke kurir. ${tracked ? "Pantau perjalanan paket di bawah." : "Salin nomor resi di bawah, lalu cek di situs atau aplikasi kurirnya."}`;
  if (status === "completed") return "Pesanan sudah selesai. Terima kasih sudah berbelanja.";
  return null;
}

/** The buyer's view of where the order stands, from its status, its payment method and what the courier reports. An order that ended early gets a sentence instead. */
export function OrderProgress({ status, replacedBy, paymentMethod, hasPhysical, refundShown, paymentExpired, cancelledByBuyer, paidAfterClose, tracked, trouble }: { status: OrderStatus; replacedBy: number | null; paymentMethod: string; hasPhysical: boolean; refundShown: boolean; paymentExpired: boolean; cancelledByBuyer: boolean; paidAfterClose: boolean; /** The journey of the parcel stands on the page. */ tracked: boolean; trouble: ReturnType<typeof parcelTrouble> }) {
  const cod = paymentMethod === "cod";
  if (status === "cancelled")
    return (
      <p className="text-muted-foreground" data-testid="cancel-reason">
        {replacedBy ? `Penjual mengubah pesanan ini menjadi pesanan #${replacedBy}. Yang berlaku sekarang pesanan #${replacedBy}; tautannya ada di email atau bisa kamu minta ke penjual.` : paymentExpired ? "Pesanan ini dibatalkan otomatis karena pembayaran belum diterima sampai batas waktu." : cancelledByBuyer ? "Kamu sudah membatalkan pesanan ini. Penjual tidak akan mengirimnya." : "Pesanan ini dibatalkan dan tidak akan diproses."}
        {!cod && !refundShown && (paidAfterClose ? " Pembayaranmu tercatat setelah pesanan dibatalkan. Penjual perlu mengembalikan danamu; hubungi penjual untuk refund." : " Hubungi penjual bila kamu sudah membayar.")}
      </p>
    );
  if (status === "returned") return <p className="text-muted-foreground">Paket pesanan ini dikembalikan ke penjual. Hubungi penjual untuk langkah selanjutnya.</p>;
  const steps: Step[] = [
    cod ? { label: "Konfirmasi penjual", at: ["awaiting_confirmation", "on_hold"] } : { label: "Pembayaran", at: ["awaiting_payment"] },
    { label: "Disiapkan", at: ["placed", "processing"] },
    ...(hasPhysical ? [{ label: "Dikirim", at: ["shipped"] } satisfies Step] : []),
    { label: "Selesai", at: ["completed"] },
  ];
  const here = steps.findIndex((s) => s.at.includes(status));
  const note = statusNote(status, hasPhysical, tracked, trouble);
  return (
    <div className="grid gap-4">
      {note && (
        <p
          role={trouble ? "alert" : undefined}
          className={cn(
            "text-sm leading-relaxed",
            trouble === "returning"
              ? "rounded-xl border border-destructive/25 bg-destructive/10 px-3.5 py-3 font-medium text-destructive"
              : trouble === "undelivered"
                ? "rounded-xl border border-amber-300/80 bg-amber-50 px-3.5 py-3 font-medium text-amber-950"
                : "text-muted-foreground",
          )}
          data-testid="status-note"
        >
          {note}
        </p>
      )}
      <ol aria-label="Progres pesanan" className="grid sm:flex sm:gap-2" data-testid="order-progress">
        {steps.map((s, i) => {
          const done = i < here || status === "completed";
          const current = i === here && !done;
          return (
            <li
              key={s.label}
              aria-current={i === here ? "step" : undefined}
              className={cn(
                "relative flex items-center gap-2.5 pb-4 text-muted-foreground last:pb-0 not-last:before:absolute not-last:before:top-6 not-last:before:bottom-0 not-last:before:left-3 not-last:before:w-px not-last:before:bg-border sm:flex-1 sm:border-t-2 sm:pt-3 sm:pb-0 sm:not-last:before:hidden",
                done && "not-last:before:bg-emerald-700/50 sm:border-emerald-700",
                current && "sm:border-primary",
                i <= here && "text-foreground",
                i === here && "font-semibold",
              )}
            >
              <span aria-hidden className={cn("relative z-10 grid size-6 shrink-0 place-items-center rounded-full border border-input bg-background text-xs tabular-nums", current && "border-primary bg-primary text-primary-foreground", done && "border-emerald-700 bg-emerald-700 text-white")}>
                {done ? <CheckIcon className="size-3.5" /> : i + 1}
              </span>
              <span className="min-w-0">{s.label}{done && <span className="sr-only"> (sudah)</span>}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
