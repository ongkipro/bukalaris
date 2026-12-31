import { BuyerFrame } from "@/components/buyer-frame";
import { CopyButton } from "@/components/copy-button";
import { OrderContact } from "@/components/order-contact";
import { Pixels } from "@/components/pixels/pixels";
import { SignalEvent } from "@/components/pixels/runtime";
import { buttonVariants } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import { browserMatch, signalsFor } from "@/lib/signals";
import { buyerStore, hostStoreScope, ORDER_COOKIE, servesStore } from "@/lib/storefront";
import { Notice } from "@/components/notice";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { buyerBankTransfer, channelReturnTarget, db, gatewayEnabled, getBuyerOrder, purchaseEventId, signOrderLink, storefrontScope, type OrderStatus } from "@bukalaris/db";
import { BankTransferInstruction } from "@/components/bank-transfer";
import { recheckPaymentAction, retryPaymentAction } from "../actions";
import { PaymentActions, PaymentCodes, paymentSavedText } from "../payment-actions";
import { CheckIcon, ClockIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

/** The provider returns `YYYYMMDDHHMMSS` in WIB or a ready-made stamp: show the first as `dd/mm/yyyy hh:mm WIB`, anything else as returned. */
const wibStamp = (s: string) => {
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}$/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]} WIB` : s;
};

/** Sections stand on the page itself, a hairline between them (D-88). */
const CARD = "grid grid-cols-1 gap-4 py-8 first:pt-0 last:pb-0";
/** The page can be opened again later, when the order may have ended. */
const headline = ({ status, replacedBy }: { status: OrderStatus; replacedBy: number | null }) => (replacedBy ? "Pesanan diubah" : status === "cancelled" ? "Pesanan dibatalkan" : status === "returned" ? "Pesanan dikembalikan" : "Pesanan diterima");

/** What happens from here, by payment method and by how far the order is; an order already on its way or closed has none. */
function nextSteps(o: { status: OrderStatus; paymentMethod: string; hasPhysical: boolean; hasDigital: boolean }, due: boolean): string[] {
  const cod = o.paymentMethod === "cod";
  const access = "Buka akses produk digital dari tautan status pesanan di emailmu.";
  if (cod && (o.status === "awaiting_confirmation" || o.status === "on_hold"))
    return ["Penjual mengonfirmasi pesanan lewat nomor HP kamu.", "Penjual menyiapkan pesanan dan menyerahkannya ke kurir.", "Kamu membayar ke kurir saat barang tiba."];
  const after = !o.hasPhysical ? access : o.hasDigital ? `Penjual mengirim barang fisik. ${access}` : "Penjual menyiapkan dan mengirim pesananmu.";
  if (due)
    return o.paymentMethod === "bank_transfer"
      ? ["Transfer sesuai jumlah tepat sebelum batas waktu.", "Kirim foto bukti transfer di halaman status pesanan.", `Penjual mencocokkan transfermu. ${after}`]
      : ["Selesaikan pembayaran sebelum batas waktu.", "Tunggu pembayaran diverifikasi; tidak perlu mengirim bukti.", after];
  if (!o.hasPhysical) return o.status === "completed" ? [access] : [];
  if (o.status !== "placed" && o.status !== "processing") return [];
  return ["Penjual menyiapkan pesananmu.", "Pesanan diserahkan ke kurir.", cod ? "Kamu membayar ke kurir saat barang tiba." : "Barang dikirim ke alamatmu."];
}

/** The order this browser placed (its order cookie is the authority), on a host that serves its store; cached per request. */
const placedOrder = cache(async (order: unknown) => {
  const id = typeof order === "string" && /^[0-9]{1,15}$/.test(order) ? Number(order) : null;
  const cartId = (await cookies()).get(ORDER_COOKIE)?.value;
  const o = id ? await getBuyerOrder(db(), id, cartId) : null;
  // A store host shows only its own store's order (T-103); the title below follows the same rule, so it never names another store.
  return o && (await servesStore(o.storeSlug)) ? { o, cartId } : null;
});

export async function generateMetadata({ searchParams }: PageProps<"/checkout/confirmation">): Promise<Metadata> {
  const found = await placedOrder((await searchParams).order);
  return { title: found ? `${headline(found.o)} — ${found.o.storeName}` : "Checkout" };
}

export default async function ConfirmationPage({ searchParams }: PageProps<"/checkout/confirmation">) {
  const { order, saved, error } = await searchParams;
  const found = await placedOrder(order);
  if (!found) notFound();
  const { o, cartId } = found;
  // Headless buyers return to the channel's registered origin + path (allowlist, channels track).
  const back = (await channelReturnTarget(db(), cartId)) ?? ((await hostStoreScope()) ? "/" : `/s/${o.storeSlug}`);
  const signals = await signalsFor(o.storeId);
  // T-106: the buyer's payment actions carry the store's cart CSRF token (the order cookie is the authority, as for this page).
  const sf = o.payment?.sellerAccount ? await storefrontScope(db(), o.storeSlug) : null;
  const csrf = sf ? await cartCsrfToken(sf) : undefined;
  const savedKey = typeof saved === "string" && saved in paymentSavedText ? saved : undefined;
  const match = signals ? browserMatch(o) : undefined;
  // T-113: a bank-transfer order shows the seller's accounts and the exact total; the proof upload lives on the signed order-status page.
  const bank = o.paymentMethod === "bank_transfer" ? await buyerBankTransfer(db(), { storeId: o.storeId, orderId: o.id }) : null;
  const cod = o.paymentMethod === "cod";
  const ended = o.status === "cancelled" || o.status === "returned";
  // A prepaid order leaves `awaiting_payment` only through a verified payment or its end.
  const paid = !cod && !ended && (o.status !== "awaiting_payment" || o.payment?.status === "paid" || !!bank?.confirmed);
  const due = !cod && !ended && !paid;
  const payable = !!o.payment?.instruction && !o.payment.retryable;
  const steps = nextSteps(o, due);
  // T-160: every order, not only a bank transfer. The order cookie already proved this browser placed it, and a buyer without e-mail has no other way back.
  const statusLink = (
    <a
      href={`/o/${signOrderLink(o.id)}`}
      className={buttonVariants({ variant: ended ? "outline" : "default", className: "h-auto min-h-11 w-full py-2.5 text-center font-medium whitespace-normal sm:w-fit sm:px-6" })}
      data-testid="order-status-link"
    >
      {bank?.canUpload ? "Kirim bukti transfer di halaman status pesanan" : "Lihat status pesanan"}
    </a>
  );
  const Icon = ended ? XIcon : due ? ClockIcon : CheckIcon;
  const shop = await buyerStore(o.storeSlug);
  return (
    <BuyerFrame storeName={o.storeName} home={back} logo={shop.logo} narrow>
    <div className="grid grid-cols-1 divide-y" data-buyer-order data-purchase-event={cod && signals ? purchaseEventId(o.id) : undefined}>
    <section className={`${CARD} justify-items-center text-center`} aria-labelledby="done">
      <Pixels storeId={o.storeId} match={match} />
      {signals && o.paymentMethod === "cod" && (
        <SignalEvent
          config={signals}
          store={o.storeSlug}
          name="Purchase"
          eventId={purchaseEventId(o.id)}
          orderId={String(o.id)}
          items={o.lines.map((l) => ({ id: l.variantCatalogId, quantity: l.quantity, price: l.unitPrice }))}
          value={o.subtotal}
          match={match}
          serverLeg={false}
        />
      )}
      <span aria-hidden className={`grid size-14 place-items-center rounded-full ${ended ? "bg-muted text-foreground" : due ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}`}>
        <Icon className="size-7" />
      </span>
      <h1 id="done" className="text-2xl font-semibold tracking-tight">{headline(o)}</h1>
      <div className="grid gap-1">
        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span>Nomor pesanan <strong data-testid="order-id" className="select-all font-mono">#{o.id}</strong></span>
          <CopyButton daily value={String(o.id)} label="nomor pesanan" />
        </p>
        <p className="text-sm text-muted-foreground">Simpan nomor ini untuk menanyakan status pesanan ke {o.storeName}.</p>
      </div>
      <p role="status" className="w-full rounded-lg bg-muted/60 p-3.5 text-sm leading-relaxed" data-testid="payment-status">
        {ended
          ? `${o.replacedBy ? `Penjual mengubah pesanan ini menjadi pesanan #${o.replacedBy}, dan pesanan itu yang berlaku sekarang.` : o.paymentExpired ? "Pesanan ini dibatalkan otomatis karena pembayaran belum diterima sampai batas waktu." : o.cancelledByBuyer ? "Kamu sudah membatalkan pesanan ini." : o.status === "cancelled" ? "Pesanan ini dibatalkan." : "Paket pesanan ini dikembalikan ke penjual."} ${cod ? "Hubungi penjual bila ada pertanyaan." : o.refundRecorded ? "Penjual sudah mencatat refund; rinciannya ada di halaman status pesanan." : o.paidAfterClose ? "Pembayaranmu tercatat setelah pesanan ditutup; hubungi penjual untuk refund." : "Hubungi penjual bila kamu sudah membayar."}`
          : cod
            ? o.status === "completed" ? "Pesanan COD ini sudah selesai. Terima kasih." : `Bayar di tempat (COD) saat barang tiba.${o.status === "awaiting_confirmation" || o.status === "on_hold" ? " Penjual akan menghubungi nomor HP kamu untuk konfirmasi sebelum pesanan dikirim." : ""}`
          : paid
            ? bank ? "Pembayaran dikonfirmasi penjual. Terima kasih." : "Pembayaran terverifikasi. Terima kasih."
          : bank
            ? bank.expired ? "Batas waktu transfer sudah lewat, jadi pesanan ini segera dibatalkan otomatis." : "Menunggu transfer bank. Ikuti instruksi di bawah, lalu kirim foto bukti transfer di halaman status pesanan."
          : !o.payment
            ? "Menunggu pembayaran. Instruksi pembayaran sedang disiapkan — muat ulang halaman ini nanti."
              : o.payment.requestState === "failed"
                ? o.payment.sellerAccount && gatewayEnabled()
                  ? "Instruksi pembayaran tidak dapat dibuat. Pesananmu tetap tersimpan: buat tagihan baru di bawah."
                  : "Instruksi pembayaran tidak dapat dibuat. Hubungi penjual atau buat pesanan baru."
                : o.payment.retryable
                  ? gatewayEnabled()
                    ? "Batas waktu pembayaran sudah lewat. Bila kamu sudah membayar, cek status; bila belum, buat tagihan baru."
                    : "Batas waktu pembayaran sudah lewat. Hubungi penjual bila kamu sudah membayar."
                : o.payment.requestState === "unknown"
                  ? "Instruksi pembayaran sedang kami periksa ke penyedia pembayaran. Jangan membayar sebelum instruksi tampil; muat ulang halaman ini nanti."
                  : o.payment.requestState === "in_progress"
                    ? "Menunggu pembayaran. Instruksi pembayaran sedang disiapkan — muat ulang halaman ini nanti."
                    : "Menunggu pembayaran. Selesaikan pembayaran sebelum batas waktu di bawah."}
      </p>
      {cod && !ended && o.status !== "completed" && (
        <div className="grid w-full justify-items-center gap-2 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4 text-center text-amber-950">
          <p className="text-xs font-medium text-amber-900">Siapkan uang tunai pas</p>
          <p className="text-2xl font-bold tracking-tight tabular-nums">{rupiah(o.bill?.billIdr ?? o.total)}</p>
          <p className="text-xs text-amber-900">
            Dibayar ke kurir {o.courier} saat paket tiba.{o.bill && o.bill.codFeeIdr > 0 ? " Sudah termasuk ongkir dan biaya COD." : ""}
          </p>
          <CopyButton
            daily
            text="Salin pesan untuk orang rumah"
            label="pesan COD untuk orang rumah"
            value={`Titip terima paket COD dari ${o.storeName}${o.courier ? ` (${o.courier})` : ""} untuk pesanan #${o.id}. Siapkan uang tunai pas ${rupiah(o.bill?.billIdr ?? o.total)}.`}
          />
        </div>
      )}
      <Notice error={typeof error === "string" ? error : undefined} saved={savedKey} savedText={savedKey ? paymentSavedText[savedKey] : undefined} />
      {o.payment?.environment === "sandbox" && <p className="text-xs text-muted-foreground" data-testid="test-order">Pesanan uji coba: tidak ada uang sungguhan yang ditagih.</p>}
      {!(due && bank) && statusLink}
    </section>
    {due && bank && (
      <div className={CARD}>
        <BankTransferInstruction bank={bank} storeName={o.storeName} />
        {statusLink}
      </div>
    )}
    {due && o.payment && (payable || o.payment.retryable || o.payment.requestState === "accepted") && (
      <section aria-labelledby="instruksi" className={CARD}>
        <h2 id="instruksi" className="font-semibold">Pembayaran · {o.payment.channelCode}</h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Total tagihan <strong className="text-lg tabular-nums">{rupiah(o.payment.totalIdr)}</strong>{o.payment.adminFeeIdr > 0 && <span className="text-sm text-muted-foreground"> termasuk biaya layanan</span>}</span>
          <CopyButton daily value={String(o.payment.totalIdr)} label="total tagihan" />
        </p>
        {payable && <PaymentCodes payment={o.payment} qrTestId="payment-qr" expiry={wibStamp(o.payment.instruction!.expiresAt)} />}
        <PaymentActions payment={o.payment} orderStatus={o.status} recheck={recheckPaymentAction.bind(null, o.id)} retry={retryPaymentAction.bind(null, o.id)} csrf={csrf} />
      </section>
    )}
    {steps.length > 0 && (
      <section aria-labelledby="langkah" className={CARD}>
        <h2 id="langkah" className="text-base font-semibold">Langkah berikutnya</h2>
        <ol className="grid gap-3 text-sm">
          {steps.map((text, i) => (
            <li key={text} className="flex gap-3">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">{i + 1}</span>
              <span className="min-w-0 pt-0.5 leading-snug">{text}</span>
            </li>
          ))}
        </ol>
      </section>
    )}
    <section aria-labelledby="rincian" className={CARD}>
      <h2 id="rincian" className="text-base font-semibold">Rincian pesanan</h2>
      <ul className="divide-y text-sm">
        {o.lines.map((l) => (
          <li key={l.variantId} className="flex justify-between gap-4 py-2.5 first:pt-0">
            <span className="min-w-0 break-words">{l.productTitle} · {l.variantTitle} × {l.quantity}</span>
            <span className="shrink-0 text-right tabular-nums">{rupiah(l.lineTotal)}</span>
          </li>
        ))}
      </ul>
      {o.hasPhysical ? (
        <p className="text-sm text-muted-foreground" data-testid="shipping-route">
          Dikirim dengan <strong className="font-medium text-foreground">{o.courier}</strong> ke {o.destinationAreaLabel}.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="digital-no-shipping">
          Produk digital — tanpa pengiriman fisik.
        </p>
      )}
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t pt-3 text-sm tabular-nums">
        <dt className="pr-4 text-muted-foreground">Subtotal</dt><dd className="text-right">{rupiah(o.subtotal)}</dd>
        {o.goodsDiscount > 0 && <><dt className="pr-4 text-muted-foreground">Diskon barang</dt><dd className="text-right" data-testid="order-goods-discount">−{rupiah(o.goodsDiscount)}</dd></>}
        {o.hasPhysical && o.shippingDiscount > 0 && <><dt className="pr-4 text-muted-foreground">Diskon ongkir</dt><dd className="text-right" data-testid="order-shipping-discount">−{rupiah(o.shippingDiscount)}</dd></>}
        {o.hasPhysical && (
          <><dt className="pr-4 text-muted-foreground">Ongkir{o.shippingDiscount > 0 && <span className="font-normal"> (setelah diskon)</span>}</dt><dd className="text-right" data-testid="order-shipping">{rupiah(o.shippingFee)}</dd></>
        )}
        <dt className="border-t pt-2 pr-4 font-semibold">Total</dt><dd className="border-t pt-2 text-right font-semibold" data-testid="order-total">{rupiah(o.total)}</dd>
        {o.paymentMethod === "cod" && o.bill && o.bill.codFeeIdr > 0 && (
          <>
            <dt className="pr-4 text-muted-foreground">Biaya COD</dt><dd className="text-right" data-testid="cod-fee">{rupiah(o.bill.codFeeIdr)}</dd>
            <dt className="border-t pt-2 pr-4 text-base font-bold">Dibayar ke kurir</dt><dd className="border-t pt-2 text-right text-base font-bold" data-testid="cod-bill">{rupiah(o.bill.billIdr)}</dd>
          </>
        )}
        {o.payment && (
          <>
            <dt className="pr-4 text-muted-foreground">Biaya layanan pembayaran</dt><dd className="text-right" data-testid="payment-fee">{rupiah(o.payment.adminFeeIdr)}</dd>
            <dt className="border-t pt-2 pr-4 text-base font-bold">Total tagihan</dt><dd className="border-t pt-2 text-right text-base font-bold" data-testid="payment-total">{rupiah(o.payment.totalIdr)}</dd>
          </>
        )}
      </dl>
      <p className="text-xs text-muted-foreground" data-testid="payee-notice">
        Pembayaran pesanan ini diterima langsung oleh {o.storeName}; Bukalaris hanya menyimpan catatan transaksi.
      </p>
    </section>
    <div className="flex flex-wrap gap-3 pt-8">
      <a href={back} className={buttonVariants({ variant: "outline", className: "h-11 w-full sm:w-fit" })} data-testid="return-link">Kembali ke toko</a>
      {shop.whatsapp && <OrderContact whatsapp={shop.whatsapp} storeName={o.storeName} orderId={o.id} confirmIdr={cod && (o.status === "awaiting_confirmation" || o.status === "on_hold") ? (o.bill?.billIdr ?? o.total) : undefined} className="w-full sm:w-fit" />}
    </div>
    </div>
    </BuyerFrame>
  );
}
