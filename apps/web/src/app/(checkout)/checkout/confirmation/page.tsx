import { BuyerFrame } from "@/components/buyer-frame";
import { CopyButton } from "@/components/copy-button";
import { QrisCode } from "@/components/qris-code";
import { Pixels } from "@/components/pixels/pixels";
import { SignalEvent } from "@/components/pixels/runtime";
import { rupiah } from "@/lib/format";
import { browserMatch, signalsFor } from "@/lib/signals";
import { buyerLogo, hostStoreScope, ORDER_COOKIE, servesStore } from "@/lib/storefront";
import { Notice } from "@/components/notice";
import { cartCsrfToken } from "@/lib/auth-csrf";
import { buyerBankTransfer, channelReturnTarget, db, getBuyerOrder, purchaseEventId, signOrderLink, storefrontScope } from "@bukalaris/db";
import { BankTransferInstruction } from "@/components/bank-transfer";
import { recheckPaymentAction, retryPaymentAction } from "../actions";
import { PaymentActions, paymentSavedText } from "../payment-actions";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

/** The provider returns `YYYYMMDDHHMMSS` in WIB or a ready-made stamp: show the first as `dd/mm/yyyy hh:mm WIB`, anything else as returned. */
const wibStamp = (s: string) => {
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}$/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]} WIB` : s;
};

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
  return { title: found ? `Pesanan diterima — ${found.o.storeName}` : "Checkout" };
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
  return (
    <BuyerFrame storeName={o.storeName} home={back} logo={await buyerLogo(o.storeSlug)} narrow>
    <section className="grid gap-4 rounded-xl border bg-background p-6" aria-labelledby="done" data-purchase-event={o.paymentMethod === "cod" && signals ? purchaseEventId(o.id) : undefined}>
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
      <p className="text-sm font-medium text-muted-foreground">Terima kasih</p>
      <h1 id="done" className="-mt-2 text-2xl font-semibold tracking-tight">Pesanan diterima</h1>
      <p>
        Nomor pesanan <strong data-testid="order-id" className="select-all font-mono">#{o.id}</strong> di {o.storeName}. Simpan nomor ini untuk menanyakan status pesanan.
      </p>
      <p role="status" className="rounded-lg bg-muted/60 p-3" data-testid="payment-status">
        {o.paymentMethod === "cod"
          ? "Bayar di tempat (COD) saat barang tiba. Penjual akan menghubungi nomor HP Anda untuk konfirmasi sebelum pesanan dikirim."
          : bank
            ? bank.confirmed ? "Pembayaran dikonfirmasi penjual. Terima kasih." : o.status === "cancelled" ? "Pesanan dibatalkan." : "Menunggu transfer bank. Ikuti instruksi di bawah, lalu kirim foto bukti transfer di halaman status pesanan."
          : !o.payment
            ? "Menunggu pembayaran. Instruksi pembayaran sedang disiapkan — muat ulang halaman ini nanti."
            : o.payment.status === "paid" || ["placed", "processing", "shipped", "completed"].includes(o.status)
              ? "Pembayaran terverifikasi. Terima kasih."
              : o.payment.requestState === "failed"
                ? o.payment.sellerAccount
                  ? "Instruksi pembayaran tidak dapat dibuat. Pesanan Anda tetap tersimpan: buat tagihan baru di bawah."
                  : "Instruksi pembayaran tidak dapat dibuat. Hubungi penjual atau buat pesanan baru."
                : o.payment.retryable
                  ? "Batas waktu pembayaran sudah lewat. Bila Anda sudah membayar, cek status; bila belum, buat tagihan baru."
                : o.payment.requestState === "unknown"
                  ? "Instruksi pembayaran sedang kami periksa ke penyedia pembayaran. Jangan membayar sebelum instruksi tampil; muat ulang halaman ini nanti."
                  : o.payment.requestState === "in_progress"
                    ? "Menunggu pembayaran. Instruksi pembayaran sedang disiapkan — muat ulang halaman ini nanti."
                    : "Menunggu pembayaran. Selesaikan pembayaran sebelum batas waktu di bawah."}
      </p>
      <Notice error={typeof error === "string" ? error : undefined} saved={savedKey} savedText={savedKey ? paymentSavedText[savedKey] : undefined} />
      {o.payment?.environment === "sandbox" && <p className="text-xs text-muted-foreground" data-testid="test-order">Pesanan uji: toko ini memakai akun pembayaran uji coba (sandbox), tidak ada uang sungguhan yang ditagih.</p>}
      {bank && (
        <>
          <BankTransferInstruction bank={bank} storeName={o.storeName} />
          <a href={`/o/${signOrderLink(o.id)}`} className="inline-flex min-h-6 w-fit items-center py-1 text-sm underline underline-offset-4" data-testid="order-status-link">
            {bank.canUpload ? "Kirim bukti transfer di halaman status pesanan" : "Lihat status pesanan"}
          </a>
        </>
      )}
      <PaymentActions payment={o.payment} orderStatus={o.status} recheck={recheckPaymentAction.bind(null, o.id)} retry={retryPaymentAction.bind(null, o.id)} csrf={csrf} />
      {o.payment?.instruction && o.payment.status !== "paid" && !o.payment.retryable && (o.status === "awaiting_payment" || !o.payment.sellerAccount) && (
        <section aria-labelledby="instruksi" className="grid gap-2 rounded-lg border p-3 text-sm" data-testid="payment-instruction">
          <h2 id="instruksi" className="font-medium">Instruksi pembayaran · {o.payment.channelCode}</h2>
          {o.payment.instruction.virtualAccount && (
            <p className="flex flex-wrap items-center gap-2">
              <span>Nomor virtual account: <strong className="select-all font-mono" data-testid="payment-va">{o.payment.instruction.virtualAccount}</strong></span>
              <CopyButton value={o.payment.instruction.virtualAccount} label="nomor virtual account" />
            </p>
          )}
          {o.payment.instruction.paymentCode && (
            <p className="flex flex-wrap items-center gap-2">
              <span>Kode pembayaran: <strong className="select-all font-mono" data-testid="payment-code">{o.payment.instruction.paymentCode}</strong></span>
              <CopyButton value={o.payment.instruction.paymentCode} label="kode pembayaran" />
            </p>
          )}
          {o.payment.instruction.url && (
            <p><a href={o.payment.instruction.url} rel="noopener noreferrer" className="inline-flex min-h-6 items-center py-1 underline underline-offset-4" data-testid="payment-url">Buka halaman pembayaran</a></p>
          )}
          {o.payment.instruction.qr && (
            <QrisCode payload={o.payment.instruction.qr} totalIdr={o.payment.totalIdr} testId="payment-qr" />
          )}
          <p className="text-muted-foreground">Bayar sebelum <span data-testid="payment-expiry">{wibStamp(o.payment.instruction.expiresAt)}</span>. Tagihan tertera di atas termasuk biaya layanan.</p>
        </section>
      )}
      <ul className="divide-y text-sm">
        {o.lines.map((l) => (
          <li key={l.variantId} className="flex justify-between gap-4 py-2">
            <span className="min-w-0">{l.productTitle} · {l.variantTitle} × {l.quantity}</span>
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
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t pt-2 text-sm tabular-nums">
        <dt>Subtotal</dt><dd className="text-right">{rupiah(o.subtotal)}</dd>
        {o.goodsDiscount > 0 && <><dt>Diskon barang</dt><dd className="text-right" data-testid="order-goods-discount">−{rupiah(o.goodsDiscount)}</dd></>}
        {o.hasPhysical && o.shippingDiscount > 0 && <><dt>Diskon ongkir</dt><dd className="text-right" data-testid="order-shipping-discount">−{rupiah(o.shippingDiscount)}</dd></>}
        {o.hasPhysical && (
          <><dt>Ongkir{o.shippingDiscount > 0 && <span className="font-normal text-muted-foreground"> (setelah diskon)</span>}</dt><dd className="text-right" data-testid="order-shipping">{rupiah(o.shippingFee)}</dd></>
        )}
        <dt className="font-semibold">Total</dt><dd className="text-right font-semibold" data-testid="order-total">{rupiah(o.total)}</dd>
        {o.paymentMethod === "cod" && o.bill && o.bill.codFeeIdr > 0 && (
          <>
            <dt>Biaya COD</dt><dd className="text-right" data-testid="cod-fee">{rupiah(o.bill.codFeeIdr)}</dd>
            <dt className="font-semibold">Dibayar ke kurir</dt><dd className="text-right font-semibold" data-testid="cod-bill">{rupiah(o.bill.billIdr)}</dd>
          </>
        )}
        {o.payment && (
          <>
            <dt>Biaya layanan pembayaran</dt><dd className="text-right" data-testid="payment-fee">{rupiah(o.payment.adminFeeIdr)}</dd>
            <dt className="font-semibold">Total tagihan</dt><dd className="text-right font-semibold" data-testid="payment-total">{rupiah(o.payment.totalIdr)}</dd>
          </>
        )}
      </dl>
      <p className="text-xs text-muted-foreground" data-testid="payee-notice">
        Pembayaran pesanan ini diterima langsung oleh {o.storeName}; Bukalaris hanya menyimpan catatan transaksi.
      </p>
      <a href={back} className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm underline underline-offset-4" data-testid="return-link">Kembali ke toko</a>
    </section>
    </BuyerFrame>
  );
}
