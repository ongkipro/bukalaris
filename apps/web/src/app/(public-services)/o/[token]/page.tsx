import { BuyerFrame } from "@/components/buyer-frame";
import { Notice } from "@/components/notice";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { BANKS, refundReasonLabel, refundStatusLabel } from "@/lib/finance";
import { rupiah, tanggalIso } from "@/lib/format";
import { CopyButton } from "@/components/copy-button";
import { FileField } from "@/components/file-field";
import { BUYER_CANCEL_REASONS, buyerCanCancel, BUYER_REFUND_METHOD_LABEL, BUYER_STATUS_LABEL, buyerBankTransfer, buyerOrderMoneyForLink, buyerOrderPayment, buyerReviews, db, gatewayEnabled, getOrderForLink, getPublishedPage, getRefundForLink, getShipmentForLink, parcelTrouble, PROOF_MAX_BYTES, PROOF_MAX_FILES, providerStatusLabel, resolveBuyerOrder, resolveOrderDigitalGrants, SHIPMENT_STATUS_LABEL, shipmentTimeline, storefrontScope } from "@bukalaris/db";
import { buyerStore, clientIp, servesStore, storefrontUrl } from "@/lib/storefront";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cn } from "cn";
import { cache } from "react";
import { PaymentActions, PaymentCodes, paymentSavedText } from "../../../(checkout)/checkout/payment-actions";
import { cancelByLinkAction, recheckPaymentByLinkAction, retryPaymentByLinkAction, submitRefundDestinationAction, uploadProofByLinkAction } from "./actions";
import { BankTransferInstruction, PROOF_STATUS_LABEL } from "@/components/bank-transfer";
import { OrderContact } from "@/components/order-contact";
import { OrderProgress } from "./progress";
import { OrderReviews } from "./reviews";

export const dynamic = "force-dynamic";

const dt = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
/** Sections stand on the page itself, a hairline between them (D-88). */
const CARD = "grid grid-cols-1 gap-4 py-8 first:pt-0 last:pb-0 text-sm";
const formatTimelineAt = (at: Date | string) => {
  if (typeof at !== "string") return `${dt.format(at)} WIB`;
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})$/.exec(at.trim());
  if (m) {
    const d = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00+07:00`);
    if (Number.isFinite(d.getTime())) return `${dt.format(d)} WIB`;
  }
  return at ? `${at} WIB` : "—";
};

/** The order a signed link grants, on a host that serves its store (T-103); cached per request for the title and the page. */
const linkedOrder = cache(async (token: string) => {
  const o = await getOrderForLink(db(), token);
  // On a store host only that store's orders: another store's valid link is the same not-found as an invalid one, and its title names no store.
  return o && (await servesStore(o.storeSlug)) ? o : null;
});

export async function generateMetadata({ params }: PageProps<"/o/[token]">): Promise<Metadata> {
  const o = await linkedOrder((await params).token);
  return { title: o ? `Pesanan #${o.id} — ${o.storeName}` : "Status pesanan" };
}

/**
 * Buyer order status behind a signed, expiring link (`/o/<orderId>.<expiry>.<hmac>`, T-36).
 * Shows that order's status, lines, totals, courier, tracking number and destination area
 * label only — no street address, phone or other orders. Invalid links are a 404 (see not-found.tsx).
 */
export default async function OrderStatusPage({ params, searchParams }: PageProps<"/o/[token]">) {
  const { token } = await params;
  const query = await searchParams;
  // T-170: the review form is answered in its own section; the payment, transfer and refund sections share `error` and `saved`.
  const ofReview = query.untuk === "ulasan";
  // D-124: the answer to a cancellation stands at the status.
  const ofCancel = query.untuk === "batal";
  const { error, saved } = ofReview || ofCancel ? {} : query;
  const o = await linkedOrder(token);
  if (!o) notFound();
  // A refund exists only for a verified gateway payment on a cancelled or returned order (or a late payment): the buyer tells us where to send it.
  const refund = await getRefundForLink(db(), token);
  // T-107 (C-P9): an order paid to the store's own accounts: the COD fee the buyer bears and the refunds the seller recorded on the order.
  const own = await buyerOrderMoneyForLink(db(), token);
  // Courier tracking (T-39): only when the seller booked through Mengantar; resi alone shows above.
  const s = o.trackingNumber ? await getShipmentForLink(db(), token) : null;
  const tracking = s && s.trackingNumber ? s : null;
  const trouble = tracking && parcelTrouble({ status: o.status, shipmentStatus: tracking.status, providerStatus: tracking.providerStatus });
  // T-106: the payment of a prepaid order on the store's own AutoLaris account: instruction, "check now" and a new instruction.
  const ref = o.paymentMethod === "cod" ? null : await resolveBuyerOrder(db(), { token });
  const pay = ref ? await buyerOrderPayment(db(), ref) : null;
  // T-113: a bank-transfer order: the seller's accounts, the exact total, the proofs sent and the upload (decision 37).
  const bank = ref && o.paymentMethod === "bank_transfer" ? await buyerBankTransfer(db(), ref) : null;
  // T-112: single reader for buyer digital delivery (RL-ACCESS-OPEN, hides content on expiry/revocation/store suspension; skipped while unpaid so pre-payment refreshes never burn access quota).
  const digital = ref && o.hasDigital && o.status !== "awaiting_payment" && o.status !== "awaiting_confirmation"
    ? await resolveOrderDigitalGrants(db(), ref, { clientIp: await clientIp() })
    : null;
  // T-170: a completed order takes a review of each line; none for a test order or once the buyer's data is erased.
  const reviewRef = o.status === "completed" ? (ref ?? (await resolveBuyerOrder(db(), { token }))) : null;
  const reviews = reviewRef && (await buyerReviews(db(), reviewRef));
  const p = pay?.payment?.sellerAccount ? pay.payment : null;
  const paySaved = typeof saved === "string" && saved in paymentSavedText ? saved : undefined;
  const awaited = o.status === "awaiting_payment";
  const openRef = awaited || o.status === "awaiting_confirmation" || o.status === "on_hold" ? (ref ?? (await resolveBuyerOrder(db(), { token }))) : null;
  const cancellable = !!openRef && (await buyerCanCancel(db(), openRef));
  // Rendered once: directly under the status while the buyer still has to pay, after the order's details once that is settled.
  const paymentSection = p && (
    <section id="payment" aria-labelledby="payment-heading" className={`${CARD} scroll-mt-4`} data-testid="payment-section">
      <h2 id="payment-heading" className="font-semibold">Pembayaran</h2>
      {paySaved && <Notice saved={paySaved} savedText={paymentSavedText[paySaved]} />}
      {!refund && <Notice error={typeof error === "string" ? error : undefined} />}
      {p.environment === "sandbox" && <p className="text-xs text-muted-foreground" data-testid="test-order">Pesanan uji coba: tidak ada uang sungguhan yang ditagih.</p>}
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        <dt>Metode</dt><dd className="text-right font-mono">{p.channelCode}</dd>
        <dt>Biaya layanan pembayaran</dt><dd className="text-right">{rupiah(p.adminFeeIdr)}</dd>
        <dt className="font-semibold">Total tagihan</dt><dd className="text-right font-semibold" data-testid="payment-total">{rupiah(p.totalIdr)}</dd>
      </dl>
      {pay!.orderStatus === "awaiting_payment" && p.instruction && !p.retryable && (
        <PaymentCodes payment={p} qrTestId="order-status-qr" expiry={`${dt.format(p.expiresAt)} WIB`} />
      )}
      {pay!.orderStatus === "awaiting_payment" && p.retryable && (
        <p data-testid="payment-retry-note">
          {p.requestState === "failed" ? "Instruksi pembayaran tidak dapat dibuat." : "Batas waktu pembayaran sudah lewat."}{" "}
          {gatewayEnabled() ? "Pesananmu tetap tersimpan; buat tagihan baru bila belum membayar. Tanpa pembayaran, pesanan dapat dibatalkan otomatis 24 jam setelah batas waktu." : "Hubungi penjual bila belum membayar."}
        </p>
      )}
      <PaymentActions payment={p} orderStatus={pay!.orderStatus} recheck={recheckPaymentByLinkAction.bind(null, token)} retry={retryPaymentByLinkAction.bind(null, token)} />
    </section>
  );
  // Nothing to say about a transfer that never came; the answer to a proof sent too late still needs its place.
  const bankShowsInstruction = !!bank && !bank.confirmed && bank.orderStatus === "awaiting_payment" && !bank.expired && !bank.proofs.some((p) => p.status === "sent");
  const transferSection = bank && (awaited || bank.confirmed || bank.proofs.length > 0 || typeof error === "string") && (
    <section id="bank-transfer" aria-labelledby={bankShowsInstruction ? "bank-transfer-heading" : "bank-heading"} className={`${CARD} scroll-mt-4`} data-testid="bank-transfer-section">
      {!bankShowsInstruction && <h2 id="bank-heading" className="font-semibold">Pembayaran transfer bank</h2>}
      {!refund && <Notice error={typeof error === "string" ? error : undefined} saved={saved === "proof" ? "proof" : undefined} savedText="Bukti transfer terkirim. Penjual akan mencocokkannya dengan mutasi rekeningnya." />}
      {bank.confirmed && <p data-testid="bank-transfer-confirmed">Pembayaran sudah dikonfirmasi penjual.</p>}
      <BankTransferInstruction bank={bank} storeName={o.storeName} />
      {bank.proofs.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label="Bukti transfer yang dikirim" data-testid="proof-list">
          {bank.proofs.map((p) => (
            <li key={p.id} className="grid gap-1.5 p-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span
                  data-testid="proof-status"
                  className={cn(
                    "inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium",
                    p.status === "accepted"
                      ? "bg-emerald-100 text-emerald-900"
                      : p.status === "rejected"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-amber-100 text-amber-950",
                  )}
                >
                  {PROOF_STATUS_LABEL[p.status]}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{dt.format(p.createdAt)} WIB</span>
              </span>
              {p.status === "rejected" && <span className="text-sm text-destructive" data-testid="proof-reject-reason">Alasan penjual: {p.rejectReason}</span>}
              {!p.purged && (
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {Array.from({ length: p.files }, (_, i) => (
                    <a key={i} href={`/o/${token}/proof/${p.id}/${i + 1}`} className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-6" download>Unduh foto {i + 1}</a>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {bank.canUpload && (
        <form action={uploadProofByLinkAction.bind(null, token)} className="grid grid-cols-1 gap-2.5 border-t pt-4" aria-label="Kirim bukti transfer">
          {bank.proofs[0]?.status === "rejected" && <p className="rounded-lg border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-950" data-testid="proof-again">Bila kamu sudah mentransfer, jangan transfer lagi, cukup kirim bukti yang benar.</p>}
          <FileField name="proof" label="Foto bukti transfer" multiple required maxFiles={PROOF_MAX_FILES} maxBytes={PROOF_MAX_BYTES} hint="Maksimal 3 foto JPG, PNG, atau WebP, 3 MB per foto." />
          <p className="text-xs text-muted-foreground">Bukti hanya dilihat oleh kamu dan penjual. Mengirim bukti tidak langsung mengubah status pesanan: penjual mencocokkannya dengan mutasi rekeningnya lalu mengonfirmasi.</p>
          <SubmitButton className="w-full sm:w-fit" pendingText="Mengirim…">Kirim bukti transfer</SubmitButton>
        </form>
      )}
    </section>
  );
  const shop = await buyerStore(o.storeSlug);
  const codBill = own && own.codFeeIdr > 0 ? own.billIdr : o.total;
  const showCodCash = o.paymentMethod === "cod" && o.status !== "cancelled" && o.status !== "returned" && o.status !== "completed" && trouble !== "returning";
  const statusTone =
    o.replacedBy || o.status === "cancelled" || o.status === "returned"
      ? "border border-destructive/25 bg-destructive/10 text-destructive"
      : o.status === "completed"
        ? "border border-emerald-200 bg-emerald-50 text-emerald-950"
        : o.status === "awaiting_payment" || o.status === "awaiting_confirmation" || o.status === "on_hold" || !!trouble
          ? "border border-amber-300/80 bg-amber-50 text-amber-950"
          : "border border-border bg-muted/60 text-foreground";
  const latestCourierStatus = (tracking?.providerStatus && tracking.providerStatus !== "[dihapus]" ? providerStatusLabel(tracking.providerStatus) : null) ?? (tracking ? SHIPMENT_STATUS_LABEL[tracking.status] : `Dikirim lewat ${o.courier}`);
  const timeline = tracking ? shipmentTimeline(tracking, o.courier ?? undefined).slice(1).reverse() : [];
  // A parcel on its way or delivered: beside the contact stands the store's own published return page if it has one. No promise of ours. Only delivered goods can be a complaint.
  const sent = o.hasPhysical && (o.status === "shipped" || o.status === "completed");
  const store = await storefrontScope(db(), o.storeSlug);
  const home = await storefrontUrl(o.storeSlug);
  const policy = sent && store && (await getPublishedPage(store, "kebijakan-pengembalian"));
  const contactBlock = (shop.whatsapp || shop.publicEmail || policy) && (
    <div className="grid justify-items-start gap-2">
      {shop.whatsapp && <OrderContact whatsapp={shop.whatsapp} storeName={o.storeName} orderId={o.id} confirmIdr={o.paymentMethod === "cod" && (o.status === "awaiting_confirmation" || o.status === "on_hold") ? codBill : undefined} problem={sent && o.status === "completed"} undelivered={trouble === "undelivered"} className="w-full sm:w-fit" />}
      {!shop.whatsapp && shop.publicEmail && <a href={`mailto:${shop.publicEmail}?subject=${encodeURIComponent(`Pesanan #${o.id}`)}`} className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-6" data-testid="order-email">Email penjual</a>}
      {policy && <a href={`${home}/${policy.slug}`} referrerPolicy="no-referrer" className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-6" data-testid="return-policy">{policy.title}</a>}
    </div>
  );
  const progressSection = (
    <section className={CARD} aria-label="Progres pesanan">
      <OrderProgress status={o.status} replacedBy={o.replacedBy} paymentMethod={o.paymentMethod} hasPhysical={o.hasPhysical} refundShown={!!refund || !!own?.refunds.length} paymentExpired={o.paymentExpired} cancelledByBuyer={o.cancelledByBuyer} paidAfterClose={o.paidAfterClose} tracked={!!tracking} trouble={trouble} />
      {contactBlock}
    </section>
  );
  return (
    <BuyerFrame storeName={o.storeName} home={store ? home : undefined} logo={shop.logo} narrow>
    <div className="grid grid-cols-1 divide-y" data-buyer-order>
      <section className={CARD} aria-labelledby="status-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 id="status-heading" className="text-2xl font-semibold tracking-tight">
            Pesanan <span className="font-mono" data-testid="order-id">#{o.id}</span>
          </h1>
          <span className="text-xs text-muted-foreground">Diperbarui {dt.format(o.updatedAt)} WIB</span>
        </div>
        <p role="status" className={cn("rounded-xl px-3.5 py-3 text-base", statusTone)}>
          Status: <strong data-testid="order-status">{o.replacedBy ? `Diganti pesanan #${o.replacedBy}` : BUYER_STATUS_LABEL[o.status]}</strong>
        </p>
        {ofCancel && typeof query.error === "string" && <Notice error={query.error} />}
        {showCodCash && (
          <div className="grid gap-3 rounded-xl border border-amber-300/80 bg-amber-50/70 px-4 py-3.5 text-amber-950">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div>
                <p className="text-xs font-medium text-amber-900">Siapkan uang tunai pas</p>
                <p className="text-xs text-amber-900">Dibayar ke kurir saat paket tiba</p>
              </div>
              <p className="text-xl font-bold tabular-nums">{rupiah(codBill)}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/80 pt-2.5">
              <span className="text-xs text-amber-900">Beri tahu orang rumah</span>
              <CopyButton
                daily
                text="Salin pesan"
                label="pesan COD untuk orang rumah"
                value={`Titip terima paket COD dari ${o.storeName}${o.courier ? ` (${o.courier})` : ""} untuk pesanan #${o.id}. Siapkan uang tunai pas ${rupiah(codBill)}.`}
              />
            </div>
          </div>
        )}
        {o.status === "shipped" && o.hasPhysical && (tracking || o.trackingNumber) && (
          <div className={cn("grid gap-1.5 rounded-xl border px-4 py-3", trouble ? "border-amber-300/80 bg-amber-50/70 text-amber-950" : "border-border bg-muted/40 text-foreground")}>
            <span className={cn("text-xs font-medium", trouble ? "text-amber-900" : "text-muted-foreground")}>Posisi paket sekarang</span>
            <p className="text-sm font-semibold">{latestCourierStatus}</p>
            <p className={cn("text-xs", trouble ? "text-amber-900" : "text-muted-foreground")}>
              {o.courier}
              {o.trackingNumber && <> · <span className="font-mono">{o.trackingNumber}</span></>}
            </p>
            <a href="#delivery-heading" className="inline-flex min-h-11 w-fit items-center text-sm font-medium underline underline-offset-4 sm:min-h-6">
              Lihat resi &amp; perjalanan paket
            </a>
          </div>
        )}
        {!awaited && (
          <>
            <OrderProgress status={o.status} replacedBy={o.replacedBy} paymentMethod={o.paymentMethod} hasPhysical={o.hasPhysical} refundShown={!!refund || !!own?.refunds.length} paymentExpired={o.paymentExpired} cancelledByBuyer={o.cancelledByBuyer} paidAfterClose={o.paidAfterClose} tracked={!!tracking} trouble={trouble} />
            {contactBlock}
          </>
        )}
      </section>
      {awaited && paymentSection}
      {awaited && transferSection}
      {awaited && progressSection}
      {digital && (digital.rateLimited || digital.storeSuspended || digital.grants.length > 0) && (
        <section id="digital-access" aria-labelledby="digital-heading" className={CARD} data-testid="digital-grants">
          <h2 id="digital-heading" className="font-semibold">Akses produk digital</h2>
          {digital.rateLimited ? (
            <p role="alert" className="text-xs text-destructive" data-testid="digital-rate-limited">
              Tautan akses belum bisa dibuka sekarang. Coba lagi dalam {digital.retryAfterSec ?? 60} detik.
            </p>
          ) : digital.storeSuspended ? (
            <p className="text-xs text-muted-foreground" data-testid="digital-store-suspended">
              Tautan akses sementara tidak ditampilkan karena toko sedang dinonaktifkan.
            </p>
          ) : (
            <ul className="grid gap-3">
              {digital.grants.map((g) => (
                <li key={g.id} className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0" data-testid={`buyer-grant-${g.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{g.productTitle} · {g.variantTitle}</span>
                    {g.isTest && <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground" data-testid="grant-test-badge">Pesanan uji</span>}
                  </div>
                  {g.active ? (
                    <>
                      {g.links.length > 0 && (
                        <ul className="grid gap-2" aria-label={`Tautan akses ${g.productTitle}`}>
                          {g.links.map((l) => (
                            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2">
                              <span className="min-w-0">
                                <span className="block font-medium">{l.label}</span>
                                <span className="block font-mono text-xs text-muted-foreground" data-testid="access-link-host">{l.host}</span>
                              </span>
                              <a
                                href={l.url}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                referrerPolicy="no-referrer"
                                className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 sm:min-h-6"
                                data-testid="access-link"
                              >
                                Buka tautan
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      {g.note && (
                        <div className="rounded-md bg-muted/40 p-2.5 text-xs">
                          <p className="mb-1 font-medium text-foreground">Catatan dari penjual</p>
                          <p className="whitespace-pre-line text-muted-foreground" data-testid="access-note">{g.note}</p>
                        </div>
                      )}
                      {g.expiresAt && <p className="text-xs text-muted-foreground">Berlaku sampai {dt.format(g.expiresAt)} WIB.</p>}
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground" data-testid="grant-inactive">
                      {g.state === "revoked" ? "Akses produk digital ini sudah dicabut oleh penjual." : "Masa berlaku akses produk digital ini sudah berakhir."}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {reviews && <OrderReviews token={token} lines={reviews} notice={ofReview ? { error: query.error, saved: query.saved } : {}} className={`${CARD} scroll-mt-4`} />}
      <section aria-labelledby="delivery-heading" className={CARD}>
        <h2 id="delivery-heading" className="text-base font-semibold">Pengiriman</h2>
        <dl className="grid grid-cols-1 gap-3">
          {o.hasPhysical ? (
            <>
              <div className="grid gap-0.5 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
                <dt className="text-xs text-muted-foreground sm:text-sm">Kurir</dt>
                <dd className="font-medium sm:text-right" data-testid="courier">{o.courier}</dd>
              </div>
              <div className="grid gap-0.5 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
                <dt className="text-xs text-muted-foreground sm:shrink-0 sm:text-sm">Tujuan</dt>
                <dd className="break-words sm:text-right">{o.destinationAreaLabel}</dd>
              </div>
              <div className="grid gap-1 sm:flex sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-xs text-muted-foreground sm:text-sm">Nomor resi</dt>
                <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 sm:justify-end">
                  <span className={cn("break-all", o.trackingNumber ? "font-mono font-medium" : "text-muted-foreground")} data-testid="tracking">{o.trackingNumber ?? "Belum tersedia"}</span>
                  {o.trackingNumber && <CopyButton daily value={o.trackingNumber} label="nomor resi" />}
                </dd>
              </div>
            </>
          ) : (
            <div className="grid gap-0.5 sm:flex sm:justify-between sm:gap-4" data-testid="digital-no-shipping">
              <dt className="text-xs text-muted-foreground sm:text-sm">Pengiriman</dt>
              <dd className="font-medium">Produk digital (tanpa pengiriman fisik)</dd>
            </div>
          )}
        </dl>
        {tracking && (
          <section aria-labelledby="tracking-heading" className="grid grid-cols-1 gap-3 border-t pt-4" data-testid="tracking-timeline">
            <h3 id="tracking-heading" className="font-semibold">Perjalanan paket</h3>
            <p>
              <span className="font-medium" data-testid="tracking-status">
                {(tracking.providerStatus && tracking.providerStatus !== "[dihapus]" ? providerStatusLabel(tracking.providerStatus) : null) ?? SHIPMENT_STATUS_LABEL[tracking.status]}
              </span>
              {tracking.lastTrackedAt && <span className="block text-xs text-muted-foreground">Dicek {dt.format(tracking.lastTrackedAt)} WIB</span>}
            </p>
            <ol className="ml-1.5 grid gap-4 border-l">
              {timeline.slice(0, 4).map((t, i) => (
                <li key={i} className="relative pl-5">
                  <span aria-hidden className={cn("absolute top-1.5 -left-1.5 size-3 rounded-full border-2 border-background bg-input", i === 0 && "bg-primary")} />
                  <span className={cn("block break-words", i === 0 && "font-medium")}>{t.text}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">{formatTimelineAt(t.at)}</span>
                </li>
              ))}
            </ol>
            {timeline.length > 4 && (
              <details className="grid gap-3">
                <summary className="inline-flex min-h-11 w-fit cursor-pointer items-center text-xs font-medium text-muted-foreground underline underline-offset-4 sm:min-h-6">
                  Lihat riwayat sebelumnya ({timeline.length - 4})
                </summary>
                <ol className="ml-1.5 grid gap-4 border-l">
                  {timeline.slice(4).map((t, i) => (
                    <li key={i} className="relative pl-5">
                      <span aria-hidden className="absolute top-1.5 -left-1.5 size-3 rounded-full border-2 border-background bg-input" />
                      <span className="block break-words">{t.text}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">{formatTimelineAt(t.at)}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {tracking.trackingHistory.some((h) => h.desc === "[dihapus]") && (
              <p className="text-xs text-muted-foreground" data-testid="tracking-redacted-note">
                Keterangan bebas dari kurir telah dihapus sesuai kebijakan privasi data pembeli; waktu dan status paket tetap tercatat.
              </p>
            )}
          </section>
        )}
      </section>
      <section aria-labelledby="lines-heading" className={CARD}>
        <h2 id="lines-heading" className="text-base font-semibold">Rincian pesanan</h2>
        <ul className="divide-y text-sm">
          {o.lines.map((l) => (
            <li key={l.variantId} className="flex justify-between gap-4 py-2.5 first:pt-0">
              <span className="min-w-0 break-words">{l.productTitle} · {l.variantTitle} × {l.quantity}</span>
              <span className="shrink-0 tabular-nums">{rupiah(l.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t pt-3 text-sm tabular-nums">
          <dt className="pr-4 text-muted-foreground">Subtotal</dt><dd className="text-right">{rupiah(o.subtotal)}</dd>
          {o.goodsDiscount > 0 && <><dt className="pr-4 text-muted-foreground">Diskon barang</dt><dd className="text-right" data-testid="order-goods-discount">−{rupiah(o.goodsDiscount)}</dd></>}
          {o.hasPhysical && o.shippingDiscount > 0 && <><dt className="pr-4 text-muted-foreground">Diskon ongkir</dt><dd className="text-right" data-testid="order-shipping-discount">−{rupiah(o.shippingDiscount)}</dd></>}
          {o.hasPhysical && (
            <><dt className="pr-4 text-muted-foreground">Ongkir{o.shippingDiscount > 0 && <span className="font-normal"> (setelah diskon)</span>}</dt><dd className="text-right" data-testid="order-shipping">{rupiah(o.shippingFee)}</dd></>
          )}
          <dt className="border-t pt-2 pr-4 font-semibold">Total</dt><dd className="border-t pt-2 text-right font-semibold" data-testid="order-total">{rupiah(o.total)}</dd>
          {/* Nothing is collected for an order that ended early, as in its mail. */}
          {own && o.paymentMethod === "cod" && own.codFeeIdr > 0 && o.status !== "cancelled" && o.status !== "returned" && (
            <>
              <dt className="pr-4 text-muted-foreground">Biaya COD</dt><dd className="text-right" data-testid="cod-fee">{rupiah(own.codFeeIdr)}</dd>
              <dt className="border-t pt-2 pr-4 text-base font-bold">Dibayar ke kurir</dt><dd className="border-t pt-2 text-right text-base font-bold" data-testid="cod-bill">{rupiah(own.billIdr)}</dd>
            </>
          )}
        </dl>
        <dl className="grid gap-0.5 border-t pt-3 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
          <dt className="text-xs text-muted-foreground sm:text-sm">Metode pembayaran</dt>
          <dd className="font-medium sm:text-right">{o.paymentMethod === "cod" ? "Bayar di tempat (COD)" : o.paymentMethod === "bank_transfer" ? "Transfer bank ke rekening penjual" : "Bayar online"}</dd>
        </dl>
      </section>
      {!awaited && paymentSection}
      {!awaited && transferSection}
      {own && own.refunds.length > 0 && (
        <section aria-labelledby="seller-refund-heading" className={CARD} data-testid="seller-refunds">
          <h2 id="seller-refund-heading" className="font-semibold">Pengembalian dana dari penjual</h2>
          <p className="text-muted-foreground">Dibayar langsung oleh {o.storeName} dan dicatat pada pesanan ini. Hubungi penjual bila belum kamu terima.</p>
          <ul className="divide-y rounded-lg border">
            {own.refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-x-4 p-3">
                <span>{tanggalIso(r.refundedOn)} · {BUYER_REFUND_METHOD_LABEL[r.method]}</span>
                <span className="tabular-nums">{rupiah(r.amountIdr)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {refund && (
        <section id="refund" aria-labelledby="refund-heading" className={CARD} data-testid="refund-section">
          <h2 id="refund-heading" className="font-semibold">Pengembalian dana</h2>
          <Notice error={error} saved={saved} savedText="Rekening refund tersimpan. Tim Bukalaris memeriksanya sebelum mentransfer." />
          <p>
            <span data-testid="refund-status">{refundStatusLabel[refund.status] ?? refund.status}</span> · {refundReasonLabel[refund.reason] ?? refund.reason}
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
            <dt>Barang</dt><dd className="text-right">{rupiah(refund.goodsRefundIdr)}</dd>
            <dt>Ongkir</dt><dd className="text-right">{rupiah(refund.shippingRefundIdr)}</dd>
            <dt>Biaya admin pembayaran</dt><dd className="text-right">{rupiah(refund.feeRefundIdr)}</dd>
            <dt className="font-semibold">Dikembalikan penuh</dt><dd className="text-right font-semibold" data-testid="refund-amount">{rupiah(refund.amountIdr)}</dd>
          </dl>
          {refund.destinationSet && <p data-testid="refund-destination">Rekening tujuan: {refund.destinationBank} ••••{refund.destinationLast4}</p>}
          {refund.status === "pending" && refund.storeIssued ? (
            <p data-testid="refund-store-link">Untuk mengisi rekening refund, buka tautan status di email pesananmu.</p>
          ) : refund.status === "pending" ? (
            <form action={submitRefundDestinationAction.bind(null, token)} className="grid gap-3" aria-label="Rekening tujuan refund">
              <p className="text-xs text-muted-foreground">Isi rekening bank atau e-wallet atas nama kamu. Refund ditransfer manual oleh tim Bukalaris setelah diperiksa; nomor rekening tidak ditampilkan lagi setelah disimpan.</p>
              <div className="grid gap-1.5">
                <Label htmlFor="refund-bank">Bank atau e-wallet</Label>
                <NativeSelect id="refund-bank" name="bank" defaultValue={refund.destinationBank ?? "BCA"}>{BANKS.map((b) => <option key={b} value={b}>{b}</option>)}</NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="refund-account">Nomor rekening</Label>
                <Input id="refund-account" name="account" inputMode="numeric" pattern="[0-9]{5,24}" required autoComplete="off" aria-describedby="refund-account-help" />
                <p id="refund-account-help" className="text-xs text-muted-foreground">5–24 angka saja tanpa spasi atau tanda hubung.</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="refund-holder">Nama pemilik rekening</Label>
                <Input id="refund-holder" name="holder" required minLength={2} maxLength={120} autoComplete="off" />
              </div>
              <SubmitButton className="w-full sm:w-fit" pendingText="Menyimpan…">{refund.destinationSet ? "Ganti rekening refund" : "Simpan rekening refund"}</SubmitButton>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">Rekening sudah dikunci karena refund sedang atau sudah diproses.</p>
          )}
        </section>
      )}
      {cancellable && (
        <section className={CARD} aria-label="Batalkan pesanan">
          <details>
            <summary className="inline-flex min-h-11 w-fit cursor-pointer items-center font-medium underline underline-offset-4 sm:min-h-6">Batalkan pesanan ini</summary>
            <form action={cancelByLinkAction.bind(null, token)} className="mt-3 grid grid-cols-1 gap-3">
              {awaited && <p>Sudah transfer? Jangan dibatalkan, kirim bukti transfernya di atas.</p>}
              <div className="grid gap-1.5">
                <Label htmlFor="cancel-reason">Kenapa dibatalkan?</Label>
                <NativeSelect id="cancel-reason" name="reason" required defaultValue="">
                  <option value="" disabled>Pilih alasan</option>
                  {Object.entries(BUYER_CANCEL_REASONS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </NativeSelect>
              </div>
              <ConfirmSubmit variant="destructive" className="w-full sm:w-fit" title={`Batalkan pesanan #${o.id}?`} message="Penjual langsung diberi tahu. Pesanan yang sudah dibatalkan tidak bisa dibuka lagi.">Batalkan pesanan</ConfirmSubmit>
            </form>
          </details>
        </section>
      )}
      {store && <p className="py-6 text-sm"><a href={home} referrerPolicy="no-referrer" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 sm:min-h-6" data-testid="back-to-store">Belanja lagi di {o.storeName}</a></p>}
      <div className={cn("grid gap-2 text-xs text-muted-foreground", !store && "pt-6")}>
        <p data-testid="payee-notice">Pembayaran pesanan ini diterima langsung oleh {o.storeName}; Bukalaris hanya menyimpan catatan transaksi.</p>
        <p>Dipesan {dt.format(o.createdAt)} WIB. Hubungi penjual bila ada pertanyaan tentang pesanan ini.</p>
      </div>
    </div>
    </BuyerFrame>
  );
}
