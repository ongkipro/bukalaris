import { NoticeMessage } from "@/components/notice-message";
import { PageHeader } from "@/components/page-header";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { orderStatusLabel, paymentLabel } from "@/lib/status";
import { getOrder, getStoreSettings, sellerBankTransferOrder } from "@bukalaris/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "../../print/print-button";
import { parseId } from "../../status";

/** Also the name of the saved PDF. */
export async function generateMetadata({ params }: PageProps<"/seller/orders/[id]/receipt">): Promise<Metadata> {
  const id = parseId((await params).id);
  return { title: Number.isSafeInteger(id) ? `Nota ${id} - ${(await sellerScope()).storeName}` : "Nota pesanan" };
}

/**
 * What the buyer ordered and pays, on one sheet to print or save as PDF: the figures frozen in the order, never worked out again. It is the store's own note:
 * no tax line, no tax number and no invoice number, and it says so. A cancelled or returned order gets none, because its amounts were not a sale.
 */
export default async function ReceiptPage({ params }: PageProps<"/seller/orders/[id]/receipt">) {
  const id = parseId((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const scope = await sellerScope();
  const [o, shop] = await Promise.all([getOrder(scope, id), getStoreSettings(scope)]);
  if (!o) notFound();
  const code = (o.paymentMethod === "bank_transfer" && (await sellerBankTransferOrder(scope, o.id))?.uniqueCode) || 0;
  const closed = o.status === "cancelled" || o.status === "returned";
  const cod = o.paymentMethod === "cod";
  const fee = o.money?.buyerFeeIdr ?? 0, refunded = o.money?.refundedIdr ?? 0;
  const contact = [[shop.publicAddress, shop.publicCity].filter(Boolean).join(", "), shop.whatsapp && `WhatsApp ${shop.whatsapp.replace(/^62/, "0")}`, shop.publicEmail].filter(Boolean);
  const row = (label: string, amount: string, strong = false) => (
    <div className={strong ? "flex justify-between gap-4 border-t border-black/30 pt-2 text-base font-semibold" : "flex justify-between gap-4"}><dt>{label}</dt><dd className="shrink-0">{amount}</dd></div>
  );

  return (
    <section className="grid gap-6 print:block">
      <div className="grid gap-4 print:hidden">
        <PageHeader back={{ href: `/seller/orders/${o.id}`, label: `Pesanan #${o.id}` }} title="Nota pesanan" action={!closed && <PrintButton />} />
        {closed && <NoticeMessage tone="warning">Pesanan ini {orderStatusLabel[o.status].toLowerCase()}, jadi tidak ada notanya.</NoticeMessage>}
      </div>
      {!closed && (
        <article aria-label={`Nota pesanan #${o.id}`} data-testid="receipt" className="grid w-full max-w-xl gap-4 rounded-lg border bg-white p-4 text-sm text-black print:max-w-none print:rounded-none print:border-0 print:p-0">
          <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-black/30 pb-3">
            <div className="min-w-0">
              <p className="text-base font-semibold [overflow-wrap:anywhere]">{shop.name}</p>
              {contact.map((c) => <p key={c} className="text-xs [overflow-wrap:anywhere]">{c}</p>)}
            </div>
            <p className="sm:text-right print:text-right">
              <span className="font-semibold">Nota pesanan <span className="tabular-nums">#{o.id}</span></span>
              <span className="block text-xs">{tanggalSaja(o.createdAt)}</span>
            </p>
          </header>
          {o.testOrder && <p className="border-2 border-black p-2 text-center font-bold">PESANAN UJI: bukan penjualan</p>}
          <div>
            <h2 className="text-xs font-medium">Pembeli</h2>
            {o.redacted ? <p>Data pembeli sudah dihapus.</p> : (
              <>
                <p className="font-semibold [overflow-wrap:anywhere]">{o.buyerName}</p>
                <p>{o.buyerPhone}</p>
                {o.shippingAddress && <p className="[overflow-wrap:anywhere] whitespace-pre-line">{o.shippingAddress}</p>}
                {o.shippingAddress && <p className="[overflow-wrap:anywhere]">{o.destinationAreaLabel}</p>}
              </>
            )}
          </div>
          <table className="w-full text-left tabular-nums">
            <caption className="sr-only">Barang pesanan #{o.id}</caption>
            <thead>
              <tr className="border-b border-black/30"><th scope="col" className="py-1 font-medium">Barang</th><th scope="col" className="py-1 pl-3 text-right font-medium">Jumlah harga</th></tr>
            </thead>
            <tbody>
              {o.lines.map((l) => (
                <tr key={l.variantId} className="print:break-inside-avoid">
                  <td className="py-1.5 [overflow-wrap:anywhere]">{l.productTitle} · {l.variantTitle}<span className="block text-xs">{angka(l.quantity)} × {rupiah(l.unitPrice)}</span></td>
                  <td className="py-1.5 pl-3 text-right align-top whitespace-nowrap">{rupiah(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="grid gap-1 border-t border-black/30 pt-3 tabular-nums print:break-inside-avoid">
            {row("Subtotal", rupiah(o.subtotal))}
            {o.goodsDiscount > 0 && row("Diskon", `−${rupiah(o.goodsDiscount)}`)}
            {o.hasPhysical && row(o.courier ? `Ongkir ${o.courier}` : "Ongkir", rupiah(o.shippingFee))}
            {fee > 0 && row(cod ? "Biaya COD" : "Biaya pembayaran", rupiah(fee))}
            {row("Total", rupiah(o.billIdr), true)}
            {code > 0 && row("Kode unik", rupiah(code))}
            {code > 0 && row("Jumlah transfer", rupiah(o.billIdr + code))}
            {refunded > 0 && row("Sudah dikembalikan", rupiah(refunded))}
          </dl>
          <p data-testid="receipt-paid">
            {paymentLabel[o.paymentMethod]}. {o.billIdr === 0 ? "Tidak ada yang perlu dibayar." : o.paidAt ? `Dibayar ${tanggal(o.paidAt)}.` : cod ? (o.status === "completed" ? "Dibayar ke kurir saat barang tiba." : "Bayar ke kurir saat barang tiba.") : "Belum dibayar."}
          </p>
          <p className="border-t border-black/30 pt-3 text-xs">Nota ini catatan pesanan dari toko, bukan faktur pajak.</p>
        </article>
      )}
    </section>
  );
}
