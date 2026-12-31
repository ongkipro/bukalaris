import { buttonVariants } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import { MessageCircleIcon } from "lucide-react";

/**
 * The way to the seller from a buyer's order pages: their own WhatsApp with the order number filled in. Shown only when the store has a number, and only
 * one per page: `confirmIdr` (the COD bill of an order that waits for confirmation) makes it the confirmation, `problem` (goods the
 * buyer has received) the complaint, `undelivered` (the courier could not hand it over) the day the buyer can receive it. A message changes no status; the seller still does that. It never holds a name or an address.
 */
export function OrderContact({ whatsapp, storeName, orderId, confirmIdr, problem, undelivered, className }: { whatsapp: string; storeName: string; orderId: number; confirmIdr?: number | undefined; problem?: boolean; undelivered?: boolean; className?: string }) {
  const [label, text] =
    confirmIdr !== undefined ? ["Konfirmasi lewat WhatsApp", `saya konfirmasi pesanan #${orderId}, total ${rupiah(confirmIdr).replace(/\s/g, " ")} bayar di tempat (COD).`]
    : undelivered ? ["Atur pengantaran ulang", `paket pesanan #${orderId} belum berhasil diantar. Saya bisa menerima hari … jam …. Tolong kabari kurirnya, ya.`]
    : problem ? ["Barang bermasalah? Chat penjual", `barang di pesanan #${orderId} bermasalah. Saya kirim foto atau videonya di sini.`]
    : ["Hubungi penjual lewat WhatsApp", `saya mau tanya pesanan #${orderId}.`];
  return (
    <a
      href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`Halo ${storeName}, ${text}`)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: "outline", className: `h-11 ${className ?? ""}` })}
      data-testid="order-contact"
    >
      <MessageCircleIcon data-icon="inline-start" />
      {label}
    </a>
  );
}
