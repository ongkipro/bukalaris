import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { sellerScope } from "@/lib/context";
import { rupiah, tanggal, tanggalIso } from "@/lib/format";
import { orderActionLabel, orderStatusLabel, orderStatusTone, paymentLabel, type Tone } from "@/lib/status";
import { BOOKABLE, can, codBookingAllowed, sellerBankTransferOrder, sellerOrderDigitalGrants, displayableCategory, getOrder, getShipment, PARCEL_STATE_LABEL, parcelStateOf, providerStatusLabel, RETRYABLE, SELLER_REFUND_METHOD_LABEL, SELLER_REFUND_METHODS, SHIPMENT_STATUS_LABEL, shipmentStatusHistory, shipmentTimeline, TERMINAL, whiteLabel, wibToday, type OrderStatus, type ShipmentStatus } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { orderAction } from "../actions";
import { parseId } from "../status";
import { bookShipmentAction, confirmBankTransferAction, extendDigitalGrantAction, linkUnknownBookingAction, recordRefundAction, refreshTrackingAction, rejectProofAction, releaseUnknownBookingAction, revokeDigitalGrantAction } from "./actions";
import { PROOF_STATUS_LABEL } from "@/components/bank-transfer";

const label = (s: string) => orderStatusLabel[s as OrderStatus] ?? s;
const shipmentTone: Record<ShipmentStatus, Tone> = {
  queued: "warning",
  booking: "warning",
  unknown: "destructive",
  awaiting_account: "warning",
  awaiting_balance: "warning",
  booked: "outline",
  in_transit: "default",
  delivered: "success",
  returned: "destructive",
  problem: "warning",
  cancelled: "destructive",
  failed: "destructive",
};
const savedText: Record<string, string> = {
  booking: "Booking diminta. Resi dan status pesanan diperbarui otomatis; muat ulang halaman ini sebentar lagi.",
  tracking: "Pembaruan status diminta; muat ulang halaman ini sebentar lagi.",
  released: "Booking dilepas. Anda boleh membooking pesanan ini lagi.",
  linked: "Order dari akun Mengantar ditautkan. Status diperbarui otomatis dari akun Mengantar Anda.",
  refund: "Refund tercatat pada pesanan ini. Bukalaris tidak mengirim uang; refund sudah Anda bayar sendiri.",
  bank_confirmed: "Transfer bank dikonfirmasi. Pesanan sekarang berstatus dibayar dan bisa diproses.",
  proof_rejected: "Bukti ditolak. Pembeli melihat alasan Anda dan bisa mengirim bukti baru.",
  grant_extended: "Masa berlaku akses digital diperbarui dan tercatat di audit.",
  grant_revoked: "Akses digital dicabut dan tercatat di audit. Tautan tidak lagi tampil di halaman status pesanan pembeli.",
};
const bearerText = { buyer: "ditanggung pembeli", seller: "ditanggung toko" } as const;
const pickupChoices = [
  { value: "scheduled_pickup", label: "Dijemput kurir di alamat pickup" },
  { value: "drop_off", label: "Antar sendiri ke agen kurir" },
] as const;

/** T-115: the documented per-parcel fields of the store's own courier account, named as the account names them (their meaning is the account's). */
const FIGURE_LABEL: Record<string, string> = {
  estimatedPrice: "Ongkir (estimatedPrice)",
  estimatedSpecialPrice: "Ongkir dengan diskon akun (estimatedSpecialPrice)",
  discount: "Diskon akun (discount)",
  COD_FEE: "Biaya COD (COD_FEE)",
  COD_AMOUNT: "Nilai COD (COD_AMOUNT)",
  GOODS_AMOUNT: "Nilai barang (GOODS_AMOUNT)",
};

export default async function OrderPage({ params, searchParams }: PageProps<"/seller/orders/[id]">) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const orderId = parseId(id);
  const o = Number.isSafeInteger(orderId) ? await getOrder(scope, orderId) : null;
  if (!o) notFound();
  const shipmentRow = await getShipment(scope, o.id);
  const fulfil = can(scope, "orders.fulfill");
  const bookable = (BOOKABLE as readonly string[]).includes(o.status);
  // T-105: a store on its own courier account collects its own COD; the platform COD gate does not apply to it.
  const ownAccount = o.shippingAccountKind === "seller_owned";
  const codLocked = !ownAccount && o.paymentMethod === "cod" && !codBookingAllowed();
  // T-107: an order paid to the store's own accounts is never booked on a platform shipping account (no platform debit or margin); without its own
  // Mengantar account the seller ships with a waybill of their own (the service and the database refuse the platform booking too).
  const platformBookingClosed = o.money?.mode === "seller_owned" && !ownAccount;
  const carrier = ownAccount ? "akun Mengantar toko" : "Bukalaris Kirim";
  // T-107 (ADR-0013 section 8): the seller holds the Mengantar and AutoLaris accounts, so Seller Admin names them; the platform-managed path stays white-label.
  const brand = (t: string) => (ownAccount ? t.replaceAll("Bukalaris Kirim", "Mengantar") : t);
  const money = o.money?.mode === "seller_owned" ? o.money : null;
  const refundLeft = money ? money.billIdr - money.refundedIdr : 0;
  const todayWib = wibToday();
  // T-115: the parcel's status categories as read from the store's own account (decision 42) and the account's own figures (decision 45).
  const statusHistory = ownAccount && shipmentRow ? await shipmentStatusHistory(scope, o.id) : [];
  const rebookable = !!shipmentRow && ((RETRYABLE as readonly string[]).includes(shipmentRow.status) || (ownAccount && shipmentRow.status === "cancelled"));
  const simple = o.actions.filter((a) => a === "confirm" || a === "pay" || a === "process");
  const confirming = o.status === "awaiting_confirmation" || o.status === "on_hold";
  // T-113: a bank-transfer order: the frozen destinations, the buyer's proofs (finance role only) and the confirmation of decision 38.
  const bank = o.paymentMethod === "bank_transfer" ? await sellerBankTransferOrder(scope, o.id) : null;
  const digitalGrants = o.hasDigital ? await sellerOrderDigitalGrants(scope, o.id) : [];
  const finance = can(scope, "finance.confirm_payment");

  return (
    <section className="grid max-w-3xl gap-6">
      <PageHeader
        back={{ href: "/seller/orders", label: "Semua pesanan" }}
        title={`Pesanan #${o.id}`}
        badge={
          <span className="flex flex-wrap gap-1.5">
            <StatusBadge label={orderStatusLabel[o.status]} tone={orderStatusTone[o.status]} data-testid="order-status" />
            {o.testOrder && <StatusBadge label="Pesanan uji" tone="outline" data-testid="test-order" />}
          </span>
        }
        description={
          <>
            Dibuat <time dateTime={o.createdAt.toISOString()}>{tanggal(o.createdAt)}</time> · diperbarui <time dateTime={o.updatedAt.toISOString()}>{tanggal(o.updatedAt)}</time>
          </>
        }
      />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? savedText[saved] : undefined} />
      {o.testOrder && (
        <p role="note" className="rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground" data-testid="test-order-note">
          Pesanan uji: dibuat lewat akun sandbox Mengantar atau AutoLaris. Tidak ada uang sungguhan, dan pesanan ini tidak dihitung di angka penjualan.
        </p>
      )}

      {confirming && (
        <section aria-labelledby="risk" className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm" data-testid="cod-risk">
          <h2 id="risk" className="text-base font-semibold">Sinyal risiko COD</h2>
          <p className="text-muted-foreground">
            Dari data toko ini saja. Hubungi pembeli di nomor HP di bawah sebelum mengonfirmasi; pesanan yang belum dikonfirmasi tidak akan dikirim.
          </p>
          {o.risk.length === 0 ? (
            <p>Tidak ada sinyal risiko dari riwayat toko ini.</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5">
              {o.risk.map((r) => (
                <li key={r.code}>{r.message}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {fulfil && o.actions.length > 0 && (
        <section aria-labelledby="actions" className="grid gap-4 rounded-lg border p-4">
          <h2 id="actions" className="text-base font-semibold">Tindakan</h2>
          {o.actions.includes("confirm") && (
            <p className="text-sm text-muted-foreground">Konfirmasi hanya setelah pembeli membenarkan pesanan dan alamatnya. Tahan jika belum bisa dihubungi; tolak jika pesanan tidak valid.</p>
          )}
          {o.actions.includes("pay") && (
            <p className="text-sm text-muted-foreground">
              Tandai dibayar hanya setelah Anda memeriksa transfer masuk sendiri. Ini konfirmasi manual, bukan rekonsiliasi otomatis dari penyedia pembayaran.
            </p>
          )}
          {o.status === "awaiting_payment" && o.payment?.sellerAccount && (
            <p className="text-sm text-muted-foreground" data-testid="own-account-confirm">
              Pembayaran pesanan ini lewat akun pembayaran milik toko. Status dicek otomatis; bila uangnya sudah masuk tetapi belum terverifikasi, konfirmasi dengan alasan dan bukti di{" "}
              <Link href="/seller/payments/transactions" className="font-medium text-foreground underline underline-offset-4">Transaksi pembayaran</Link>.
            </p>
          )}
          {simple.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {simple.map((a) => (
                <form key={a} action={orderAction.bind(null, o.id, a)}>
        <CsrfField />
                  <SubmitButton variant={a === "pay" ? "outline" : "default"} pendingText="Memproses…">{orderActionLabel[a]}</SubmitButton>
                </form>
              ))}
            </div>
          )}
          {o.actions.includes("ship") && (
            <form action={orderAction.bind(null, o.id, "ship")} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <CsrfField />
              <div className="grid gap-2">
                <Label htmlFor="trackingNumber">Nomor resi kurir</Label>
                <Input id="trackingNumber" name="trackingNumber" required minLength={3} maxLength={80} placeholder={`Resi ${o.courier}`} aria-describedby="tracking-help" />
                <p id="tracking-help" className="text-xs text-muted-foreground">Resi yang Anda buat sendiri di {o.courier}. Untuk resi otomatis, gunakan {ownAccount ? "booking Mengantar" : "Bukalaris Kirim"} di bawah.</p>
              </div>
              <SubmitButton pendingText="Mengirim…">{orderActionLabel.ship}</SubmitButton>
            </form>
          )}
          {o.actions.includes("hold") && (
            <form action={orderAction.bind(null, o.id, "hold")} className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <CsrfField />
              <div className="grid gap-2">
                <Label htmlFor="holdReason">Alasan penahanan</Label>
                <Input id="holdReason" name="reason" required minLength={5} maxLength={500} placeholder="mis. Nomor HP belum bisa dihubungi" aria-describedby="hold-help" />
                <p id="hold-help" className="text-xs text-muted-foreground">Pesanan menunggu tanpa dikirim; bisa dikonfirmasi atau ditolak nanti.</p>
              </div>
              <SubmitButton variant="outline" pendingText="Menahan…">{orderActionLabel.hold}</SubmitButton>
            </form>
          )}
          {o.actions.includes("reject") && (
            <form action={orderAction.bind(null, o.id, "reject")} className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <CsrfField />
              <div className="grid gap-2">
                <Label htmlFor="rejectReason">Alasan penolakan</Label>
                <Input id="rejectReason" name="reason" required minLength={5} maxLength={500} placeholder="Wajib, tercatat di riwayat" aria-describedby="reject-help" />
                <p id="reject-help" className="text-xs text-muted-foreground">Pesanan dibatalkan dan stok setiap barang dikembalikan sekali.</p>
              </div>
              <ConfirmSubmit variant="destructive" message={`Tolak pesanan COD #${o.id}? Stok barang akan dikembalikan dan pesanan tidak bisa dilanjutkan.`}>
                {orderActionLabel.reject}
              </ConfirmSubmit>
            </form>
          )}
          {o.actions.includes("cancel") && (
            <form action={orderAction.bind(null, o.id, "cancel")} className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <CsrfField />
              <div className="grid gap-2">
                <Label htmlFor="reason">Alasan pembatalan</Label>
                <Input id="reason" name="reason" required minLength={5} maxLength={500} placeholder="Wajib, tercatat di riwayat" aria-describedby="cancel-help" />
                <p id="cancel-help" className="text-xs text-muted-foreground">Stok setiap barang dikembalikan sekali saat dibatalkan.</p>
              </div>
              <ConfirmSubmit variant="destructive" message={`Batalkan pesanan #${o.id}? Stok barang akan dikembalikan dan pesanan tidak bisa dilanjutkan.`}>
                {orderActionLabel.cancel}
              </ConfirmSubmit>
            </form>
          )}
        </section>
      )}
      {!fulfil && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Akun Anda hanya dapat melihat pesanan; tindakan pemenuhan dilakukan pemilik atau staf toko.</p>}

      {platformBookingClosed && !shipmentRow && fulfil && bookable && (
        <p role="note" className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" data-testid="platform-booking-closed">
          Toko ini memakai akun pembayaran sendiri, jadi pengiriman tidak dibooking lewat akun Bukalaris. Hubungkan akun Mengantar toko di{" "}
          <Link href="/seller/payments" className="font-medium text-foreground underline underline-offset-4">Akun penyedia</Link> untuk booking otomatis, atau kirim dengan resi Anda sendiri lewat &ldquo;Kirim&rdquo; di atas.
        </p>
      )}

      {o.hasPhysical && (shipmentRow || (fulfil && bookable && !platformBookingClosed)) && (
        <section aria-labelledby="shipment" className="grid gap-4 rounded-lg border p-4" data-testid="shipment">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="shipment" className="text-base font-semibold">{ownAccount ? "Pengiriman lewat akun Mengantar toko" : "Pengiriman Bukalaris Kirim"}</h2>
            {shipmentRow && <StatusBadge label={SHIPMENT_STATUS_LABEL[shipmentRow.status]} tone={shipmentTone[shipmentRow.status]} data-testid="shipment-status" />}
          </div>

          {!shipmentRow && codLocked && (
            <p className="text-sm text-muted-foreground" data-testid="cod-locked">
              Booking COD lewat Bukalaris Kirim belum dibuka: kebijakan remitansi COD masih menunggu keputusan pemilik platform. Kirim pesanan COD ini dengan resi manual di atas.
            </p>
          )}
          {!shipmentRow && !codLocked && (
            <form action={bookShipmentAction.bind(null, o.id)} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" aria-label="Booking pengiriman">
              <CsrfField />
              <div className="grid gap-3">
                <p className="text-sm text-muted-foreground">
                  Booking {o.courier} ke {o.destinationAreaLabel} ({o.weightKg} kg{o.paymentMethod === "cod" ? `, COD ${rupiah(o.total)}` : ""}) lewat {carrier}. Resi terbit otomatis dan pesanan berpindah ke
                  &ldquo;Dikirim&rdquo;; pembeli diberi tahu sekali.
                </p>
                {ownAccount && <PickupChoice />}
              </div>
              <SubmitButton pendingText="Mengantre…">{ownAccount ? "Booking sekarang" : "Kirim dengan Bukalaris Kirim"}</SubmitButton>
            </form>
          )}

          {shipmentRow && (
            <>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Resi</dt>
                <dd className="font-mono break-all" data-testid="shipment-resi">{shipmentRow.trackingNumber ?? "Belum terbit"}</dd>
                <dt className="text-muted-foreground">Status kurir</dt>
                <dd data-testid="shipment-provider-status">{providerStatusLabel(shipmentRow.providerStatus) ?? "Belum ada pembaruan"}</dd>
                <dt className="text-muted-foreground">{ownAccount ? "ID order Mengantar" : "Order Bukalaris Kirim"}</dt>
                <dd className="font-mono break-all">{shipmentRow.providerOrderId ?? "—"}</dd>
                <dt className="text-muted-foreground">Diperbarui</dt>
                <dd>{shipmentRow.lastTrackedAt ? tanggal(shipmentRow.lastTrackedAt) : "—"}</dd>
                {ownAccount && shipmentRow.providerStatus && (
                  <>
                    <dt className="text-muted-foreground">Status paket</dt>
                    <dd data-testid="parcel-state">
                      {(() => {
                        const state = parcelStateOf(shipmentRow.providerStatus);
                        const raw = displayableCategory(shipmentRow.providerStatus);
                        return state ? PARCEL_STATE_LABEL[state] : `Kode dari akun kurir: ${raw ?? "tidak terbaca"} (belum dikenal Bukalaris, ditampilkan apa adanya)`;
                      })()}
                    </dd>
                  </>
                )}
              </dl>
              {ownAccount && shipmentRow.providerFiguresAt && Object.keys(shipmentRow.providerFigures).length > 0 && (
                <div className="grid gap-1.5" data-testid="parcel-figures">
                  <p className="text-sm font-medium">Angka dari akun Mengantar toko (hanya dibaca)</p>
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-lg border p-3 text-sm">
                    {(Object.entries(shipmentRow.providerFigures) as [string, number][]).map(([field, value]) => (
                      <div key={field} className="contents">
                        <dt className="min-w-0 break-words text-muted-foreground">{FIGURE_LABEL[field] ?? field}</dt>
                        <dd className="text-right tabular-nums">{rupiah(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-muted-foreground">Dibaca {tanggal(shipmentRow.providerFiguresAt)}. Angka ini milik akun kurir Anda; Bukalaris tidak mencatat atau mencocokkannya.</p>
                </div>
              )}
              {shipmentRow.lastError && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive" data-testid="shipment-error">
                  {brand(whiteLabel(shipmentRow.lastError))}
                </p>
              )}
              {fulfil && ownAccount && shipmentRow.status === "unknown" && (
                <div className="grid gap-4 rounded-lg border border-destructive/30 p-3" data-testid="shipment-unknown">
                  <p className="text-sm">Booking ulang dikunci. Buka daftar order di akun Mengantar toko, lalu pilih salah satu:</p>
                  <form action={linkUnknownBookingAction.bind(null, o.id)} className="grid gap-2" aria-label="Tautkan order kurir">
                    <CsrfField />
                    <p className="text-sm font-medium">Order ada di akun kurir: tautkan</p>
                    <div className="grid gap-2">
                      <Label htmlFor="providerOrderId">ID order kurir</Label>
                      <Input id="providerOrderId" name="providerOrderId" required minLength={3} maxLength={64} autoComplete="off" aria-describedby="link-help" />
                      <p id="link-help" className="text-xs text-muted-foreground">Resi dan status diambil dari akun kurir toko; pesanan berpindah ke &ldquo;Dikirim&rdquo; setelah resinya terbaca.</p>
                    </div>
                    <SubmitButton variant="outline" className="justify-self-start" pendingText="Menautkan…">Tautkan order</SubmitButton>
                  </form>
                  <form action={releaseUnknownBookingAction.bind(null, o.id)} className="grid gap-2 border-t pt-4" aria-label="Lepaskan booking">
                    <CsrfField />
                    <Label htmlFor="releaseReason">Tidak ada order di akun kurir: lepaskan booking</Label>
                    <Input id="releaseReason" name="reason" required minLength={5} maxLength={300} placeholder="mis. Daftar order akun kurir sudah dicek, kosong" />
                    <ConfirmSubmit variant="destructive" className="justify-self-start" message={`Lepaskan booking pesanan #${o.id}? Pastikan akun kurir tidak memuat order untuk paket ini, agar tidak terbit dua order.`}>
                      Lepaskan booking
                    </ConfirmSubmit>
                  </form>
                </div>
              )}
              {fulfil && (rebookable || (shipmentRow.providerOrderId && !(TERMINAL as readonly string[]).includes(shipmentRow.status))) && (
                <div className="flex flex-wrap items-end gap-2">
                  {rebookable && bookable && (
                    <form action={bookShipmentAction.bind(null, o.id)} className="grid gap-2">
                      <CsrfField />
                      {ownAccount && <PickupChoice current={shipmentRow.pickupType} />}
                      <SubmitButton className="justify-self-start" pendingText="Mengantre…">Coba lagi</SubmitButton>
                    </form>
                  )}
                  {shipmentRow.providerOrderId && !(TERMINAL as readonly string[]).includes(shipmentRow.status) && (
                    <form action={refreshTrackingAction.bind(null, o.id)}>
        <CsrfField />
                      <SubmitButton variant="outline" pendingText="Meminta…">Perbarui status</SubmitButton>
                    </form>
                  )}
                </div>
              )}
              {statusHistory.length > 0 && (
                <ol className="divide-y rounded-lg border text-sm" aria-label="Riwayat status di akun kurir" data-testid="parcel-status-history">
                  {statusHistory.map((h, i) => (
                    <li key={i} className="grid gap-0.5 p-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                      <time dateTime={(h.providerChangedAt ?? h.observedAt).toISOString()} className="text-muted-foreground">{tanggal(h.providerChangedAt ?? h.observedAt)}</time>
                      <span className="break-words">
                        {h.parcelState ? PARCEL_STATE_LABEL[h.parcelState as keyof typeof PARCEL_STATE_LABEL] : "Belum dikenal Bukalaris"} <span className="font-mono text-xs text-muted-foreground">{displayableCategory(h.category) ?? ""}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <ol className="divide-y rounded-lg border text-sm" aria-label="Riwayat pengiriman" data-testid="shipment-timeline">
                {shipmentTimeline(shipmentRow, ownAccount ? "Mengantar" : undefined).map((t, i) => (
                  <li key={i} className="grid gap-0.5 p-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                    {typeof t.at === "string" ? (
                      <span className="text-muted-foreground tabular-nums">{t.at ? `${t.at} WIB` : "—"}</span>
                    ) : (
                      <time dateTime={t.at.toISOString()} className="text-muted-foreground">{tanggal(t.at)}</time>
                    )}
                    <span className="break-words">{brand(t.text)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <section aria-labelledby="buyer" className="grid content-start gap-1.5 rounded-lg border p-4 text-sm">
          <h2 id="buyer" className="text-base font-semibold">{o.hasPhysical ? "Pembeli & Pengiriman" : "Pembeli"}</h2>
          <p className="font-medium">{o.buyerName}</p>
          <p><a href={`tel:${o.buyerPhone}`} className="underline underline-offset-4">{o.buyerPhone}</a></p>
          {o.buyerEmail && <p className="text-muted-foreground">{o.buyerEmail}</p>}
          {o.hasPhysical ? (
            <>
              <p className="whitespace-pre-line text-muted-foreground">{o.shippingAddress}</p>
              <p className="text-muted-foreground">Area: {o.destinationAreaLabel}</p>
              <p className="text-muted-foreground">Kurir: {o.courier} <span className="font-mono text-xs">({o.courierCode})</span> · {o.weightKg} kg</p>
              <p className="text-muted-foreground" data-testid="order-shipping-account">
                {ownAccount ? "Akun Mengantar: milik toko Anda" : `Akun Bukalaris Kirim: ${o.shippingAccountKind === "partner_managed" ? "Akun khusus toko Anda" : "Akun induk Bukalaris Kirim"}`}
              </p>
              {o.trackingNumber && <p>Resi: <span className="font-mono font-medium" data-testid="tracking">{o.trackingNumber}</span></p>}
            </>
          ) : (
            <p className="text-muted-foreground" data-testid="seller-order-digital">Pesanan digital — tanpa pengiriman fisik.</p>
          )}
          {o.status === "returned" && (
            <p className="mt-1 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
              Paket dikembalikan ke penjual (RTS). Stok setiap barang sudah dikembalikan ke inventaris.
            </p>
          )}
        </section>
        <section aria-labelledby="payment" className="grid content-start gap-1.5 rounded-lg border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="payment" className="text-base font-semibold">Pembayaran</h2>
            <StatusBadge
              label={
                o.paymentMethod === "cod"
                  ? o.status === "completed"
                    ? "COD diterima kurir"
                    : o.status === "cancelled" || o.status === "returned"
                      ? "COD tidak tertagih"
                      : "Bayar saat terima"
                  : o.paidAt || o.payment?.status === "paid"
                    ? "Sudah dibayar"
                    : o.status === "cancelled"
                      ? "Dibatalkan"
                      : "Belum dibayar"
              }
              tone={
                o.paymentMethod === "cod"
                  ? o.status === "completed"
                    ? "success"
                    : o.status === "cancelled" || o.status === "returned"
                      ? "outline"
                      : "warning"
                  : o.paidAt || o.payment?.status === "paid"
                    ? "success"
                    : o.status === "cancelled"
                      ? "outline"
                      : "warning"
              }
            />
          </div>
          <p className="font-medium">{paymentLabel[o.paymentMethod]}{o.payment?.sellerAccount ? " · akun AutoLaris toko" : ""}</p>
          {o.payment ? (
            <p className="text-muted-foreground" data-testid="payment-attempt">
              {o.payment.channelCode} · Total tagihan {rupiah(o.payment.totalIdr)} (termasuk biaya layanan {rupiah(o.payment.adminFeeIdr)}) ·{" "}
              {o.payment.status === "paid"
                ? "terverifikasi"
                : o.paidAt
                  ? "dikonfirmasi manual oleh penjual"
                  : o.payment.requestState === "failed"
                    ? "instruksi gagal dibuat"
                    : o.payment.requestState === "unknown"
                      ? "menunggu pengecekan ke penyedia"
                      : o.payment.requestState === "in_progress"
                        ? "instruksi sedang disiapkan"
                        : "menunggu pembayaran"}
            </p>
          ) : (
            <p className="text-muted-foreground">Tagihan online: —</p>
          )}
          {o.paidAt && <p className="text-muted-foreground">Dikonfirmasi dibayar {tanggal(o.paidAt)}</p>}
          {o.confirmedAt && <p className="text-muted-foreground">Pesanan COD dikonfirmasi {tanggal(o.confirmedAt)}</p>}
          {o.paymentMethod === "cod" && !o.paidAt && (
            <p className="text-muted-foreground">
              {o.status === "completed"
                ? money
                  ? "COD: paket sudah diterima pembeli; uang COD dibayarkan Mengantar ke akun Anda."
                  : "COD: paket sudah diterima pembeli; dana masuk ke Dana dalam Proses sampai direkonsiliasi ke Saldo Tersedia."
                : o.status === "cancelled" || o.status === "returned"
                  ? "COD: pesanan batal atau kembali ke toko (RTS), tidak ada uang yang ditagih."
                  : "COD: uang diterima kurir saat barang sampai, belum tercatat sebagai pembayaran."}
            </p>
          )}
        </section>
      </div>

      {bank && (
        <section aria-labelledby="bank-transfer" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="bank-transfer">
          <h2 id="bank-transfer" className="text-base font-semibold">Transfer bank</h2>
          <p className="text-muted-foreground">
            Pembeli diminta mentransfer tepat <strong className="tabular-nums text-foreground">{rupiah(o.total)}</strong> ke salah satu rekening ini sebelum {tanggal(bank.expiresAt)}. Cocokkan dengan mutasi rekening Anda sendiri: Bukalaris tidak memeriksa rekening bank.
          </p>
          <ul className="grid gap-1" aria-label="Rekening tujuan pesanan ini">
            {bank.accounts.map((a) => <li key={`${a.bankCode}-${a.accountNumber}`} className="font-mono">{a.bankCode} {a.accountNumber} · <span className="font-sans">a.n. {a.holderName}</span></li>)}
          </ul>
          {bank.confirmation ? (
            <p data-testid="bank-transfer-confirmation">Dikonfirmasi {tanggal(bank.confirmation.createdAt)}: {bank.confirmation.reason}{bank.confirmation.proofId ? " (dengan bukti dari pembeli)" : " (tanpa bukti)"}</p>
          ) : bank.proofs === null ? (
            <p className="text-muted-foreground">Bukti transfer dan konfirmasi hanya untuk pemilik toko.</p>
          ) : null}
          {bank.proofs && bank.proofs.length > 0 && (
            <ul className="divide-y rounded-lg border" aria-label="Bukti transfer dari pembeli" data-testid="seller-proofs">
              {bank.proofs.map((p) => (
                <li key={p.id} className="grid gap-2 p-3">
                  <span className="flex flex-wrap justify-between gap-x-4">
                    <span data-testid="seller-proof-status">{PROOF_STATUS_LABEL[p.status]}</span>
                    <span className="text-muted-foreground">{tanggal(p.createdAt)}</span>
                  </span>
                  {p.rejectReason && <span>Alasan ditolak: {p.rejectReason}</span>}
                  {p.purged ? (
                    <span className="text-muted-foreground">Foto sudah dihapus sesuai masa simpan (90 hari setelah pesanan selesai).</span>
                  ) : (
                    <span className="flex flex-wrap gap-3">
                      {Array.from({ length: p.files }, (_, i) => (
                        <a key={i} href={`/seller/orders/${o.id}/proof/${p.id}/${i + 1}`} className="inline-flex min-h-6 items-center underline underline-offset-4" download data-testid="seller-proof-file">Unduh foto {i + 1}</a>
                      ))}
                    </span>
                  )}
                  {p.status === "sent" && o.status === "awaiting_payment" && finance && (
                    <form action={rejectProofAction.bind(null, o.id, p.id)} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end" aria-label="Tolak bukti transfer">
                      <CsrfField />
                      <div className="grid gap-1.5">
                        <Label htmlFor={`reject-${p.id}`}>Alasan menolak (dibaca pembeli)</Label>
                        <Input id={`reject-${p.id}`} name="reason" required minLength={5} maxLength={500} />
                      </div>
                      <SubmitButton variant="outline" pendingText="Menolak…">Tolak bukti</SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!bank.confirmation && o.status === "awaiting_payment" && finance && (
            <form action={confirmBankTransferAction.bind(null, o.id)} className="grid gap-2 rounded-lg bg-muted/40 p-3" aria-label="Konfirmasi transfer bank">
              <CsrfField />
              <p className="text-muted-foreground">Konfirmasi hanya setelah dana {rupiah(o.total)} terlihat di mutasi rekening Anda. Catatan konfirmasi tidak bisa diubah.</p>
              <div className="grid gap-1.5">
                <Label htmlFor="bank-proof">Bukti yang Anda cocokkan</Label>
                <NativeSelect id="bank-proof" name="proofId" defaultValue={bank.proofs?.find((p) => p.status === "sent")?.id ?? ""}>
                  <option value="">Tanpa bukti (dana sudah terlihat di rekening)</option>
                  {bank.proofs?.filter((p) => p.status === "sent").map((p) => <option key={p.id} value={p.id}>Bukti {tanggal(p.createdAt)}</option>)}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bank-reason">Alasan</Label>
                <Input id="bank-reason" name="reason" required minLength={5} maxLength={500} placeholder="Contoh: dana masuk di mutasi BCA tanggal …" />
              </div>
              <SubmitButton pendingText="Mengonfirmasi…">Konfirmasi transfer diterima</SubmitButton>
            </form>
          )}
        </section>
      )}
      {o.hasDigital && digitalGrants.length > 0 && (
        <section id="akses-digital" aria-labelledby="grants-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="seller-digital-grants">
          <h2 id="grants-heading" className="text-base font-semibold">Akses digital pesanan</h2>
          <p className="text-muted-foreground">
            Tautan akses hanya tampil di halaman status pesanan pembeli selama status akses aktif. Mencabut akses menyembunyikan tautan di Bukalaris (izin di host penyimpanan Anda tetap Anda kelola sendiri).
          </p>
          <ul className="grid gap-3">
            {digitalGrants.map((g) => {
              const expired = g.expiresAt !== null && g.expiresAt <= new Date();
              const tone = g.state === "revoked" ? "destructive" : expired ? "warning" : "success";
              const stateText = g.state === "revoked" ? "Dicabut" : expired ? "Kedaluwarsa" : "Aktif";
              return (
                <li key={g.id} className="grid gap-2.5 rounded-md border p-3" data-testid={`grant-${g.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{g.productTitle} · {g.variantTitle}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {g.isTest && <StatusBadge label="Uji coba" tone="secondary" />}
                      <StatusBadge label={stateText} tone={tone} data-testid={`grant-state-${g.id}`} />
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Diberikan {tanggal(g.grantedAt)} · Berlaku hingga: {g.expiresAt ? tanggal(g.expiresAt) : "Tanpa batas waktu"}
                  </p>
                  {g.state === "revoked" && g.revokedReason && (
                    <p className="text-xs text-destructive">Alasan pencabutan: {g.revokedReason}</p>
                  )}
                  {g.state === "active" && fulfil && (
                    <div className="grid gap-3 border-t pt-2.5 sm:grid-cols-2">
                      <form action={extendDigitalGrantAction.bind(null, o.id, g.id)} className="grid gap-2" aria-label={`Perpanjang akses ${g.productTitle}`}>
                        <CsrfField />
                        <div className="grid gap-1">
                          <Label htmlFor={`grant-days-${g.id}`}>Tambah hari (kosong = tanpa batas)</Label>
                          <Input id={`grant-days-${g.id}`} name="days" type="number" min={1} max={3650} placeholder="mis. 30" />
                        </div>
                        <div className="grid gap-1">
                          <Label htmlFor={`grant-ext-reason-${g.id}`}>Alasan perpanjangan</Label>
                          <Input id={`grant-ext-reason-${g.id}`} name="reason" required minLength={5} maxLength={500} placeholder="mis. perpanjangan atas permintaan pembeli" />
                        </div>
                        <SubmitButton variant="outline" size="sm" className="justify-self-start" pendingText="Menyimpan…">Perpanjang akses</SubmitButton>
                      </form>
                      <form action={revokeDigitalGrantAction.bind(null, o.id, g.id)} className="grid gap-2" aria-label={`Cabut akses ${g.productTitle}`}>
                        <CsrfField />
                        <div className="grid gap-1">
                          <Label htmlFor={`grant-rev-reason-${g.id}`}>Alasan pencabutan</Label>
                          <Input id={`grant-rev-reason-${g.id}`} name="reason" required minLength={5} maxLength={500} placeholder="mis. permintaan refund / penyalahgunaan" />
                        </div>
                        <ConfirmSubmit variant="destructive" size="sm" className="justify-self-start" message="Cabut akses digital ini? Tautan tidak lagi tampil di halaman status pesanan pembeli.">
                          Cabut akses
                        </ConfirmSubmit>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {money && (
        <section aria-labelledby="money" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="order-money">
          <h2 id="money" className="text-base font-semibold">Uang pesanan</h2>
          <p className="text-muted-foreground">
            Dibayar langsung ke {o.paymentMethod === "cod" ? "akun Mengantar" : o.paymentMethod === "bank_transfer" ? "rekening bank" : "akun AutoLaris"} milik toko Anda. Bukalaris hanya mencatat: tidak memegang, memotong atau meneruskan uang ini.
          </p>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 tabular-nums">
            <dt>Total pesanan</dt>
            <dd className="text-right">{rupiah(o.total)}</dd>
            {o.paymentMethod === "cod" ? (
              <>
                <dt>Biaya COD Mengantar (perkiraan), {money.codFeeBearer ? bearerText[money.codFeeBearer] : "—"}</dt>
                <dd className="text-right" data-testid="order-cod-fee">{rupiah(money.expectedCodFeeIdr)}</dd>
              </>
            ) : o.paymentMethod === "bank_transfer" ? null : (
              <>
                <dt>Biaya layanan AutoLaris (perkiraan), {money.paymentFeeBearer ? bearerText[money.paymentFeeBearer] : "—"}</dt>
                <dd className="text-right" data-testid="order-gateway-fee">{rupiah(money.expectedGatewayFeeIdr)}</dd>
              </>
            )}
            <dt className="font-semibold">{o.paymentMethod === "cod" ? "Ditagih kurir ke pembeli" : "Tagihan ke pembeli"}</dt>
            <dd className="text-right font-semibold" data-testid="order-bill">{rupiah(money.billIdr)}</dd>
            {money.refundedIdr > 0 && (
              <>
                <dt>Refund yang Anda catat</dt>
                <dd className="text-right" data-testid="order-refunded">−{rupiah(money.refundedIdr)}</dd>
              </>
            )}
          </dl>
          {money.refunds.length > 0 && (
            <ol className="divide-y rounded-lg border" aria-label="Refund tercatat" data-testid="order-refunds">
              {money.refunds.map((r) => (
                <li key={r.id} className="grid gap-0.5 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
                  <div className="min-w-0">
                    <p>
                      {tanggalIso(r.refundedOn)} · {SELLER_REFUND_METHOD_LABEL[r.method]}
                      {r.reference ? <span className="break-all text-muted-foreground"> · ref {r.reference}</span> : null}
                    </p>
                    <p className="break-words text-muted-foreground">{r.reason} · dicatat {r.recordedBy ?? "—"}</p>
                  </div>
                  <span className="font-medium tabular-nums sm:text-right">{rupiah(r.amountIdr)}</span>
                </li>
              ))}
            </ol>
          )}
          {can(scope, "finance.confirm_payment") && o.paidAt && refundLeft > 0 && (
            <form action={recordRefundAction.bind(null, o.id)} className="grid gap-3 border-t pt-3 sm:grid-cols-2" aria-label="Catat refund">
              <CsrfField />
              <p className="text-muted-foreground sm:col-span-2">
                Sudah mengembalikan uang pembeli sendiri (dari rekening atau akun AutoLaris Anda)? Catat di sini. Bukalaris tidak mengirim refund. Sisa yang bisa dicatat: {rupiah(refundLeft)}.
                {o.buyerEmail && " Pembeli langsung menerima e-mail berisi jumlah, tanggal, dan cara refund; alasan dan referensi tidak ikut dikirim."}
              </p>
              <div className="grid gap-1.5">
                <Label htmlFor="refundAmount">Jumlah refund (Rp)</Label>
                <Input id="refundAmount" name="amountIdr" inputMode="numeric" pattern="[0-9.]+" required autoComplete="off" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="refundedOn">Tanggal refund</Label>
                <Input id="refundedOn" name="refundedOn" type="date" required max={todayWib} defaultValue={todayWib} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="refundMethod">Cara refund</Label>
                <NativeSelect id="refundMethod" name="method" defaultValue="bank_transfer">
                  {SELLER_REFUND_METHODS.map((m) => <option key={m} value={m}>{SELLER_REFUND_METHOD_LABEL[m]}</option>)}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="refundReference">Referensi transfer <span className="font-normal text-muted-foreground">(opsional)</span></Label>
                <Input id="refundReference" name="reference" maxLength={120} autoComplete="off" />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="refundReason">Alasan</Label>
                <Input id="refundReason" name="reason" required minLength={5} maxLength={500} placeholder="mis. Barang habis, uang dikembalikan penuh" />
              </div>
              <SubmitButton className="justify-self-start" pendingText="Mencatat…">Catat refund</SubmitButton>
            </form>
          )}
        </section>
      )}

      <section aria-labelledby="lines" className="grid gap-2">
        <h2 id="lines" className="text-base font-semibold">Barang</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {o.lines.map((l) => (
            <li key={l.variantId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 p-3">
              <span>
                {l.productTitle} · {l.variantTitle}
                <span className="text-muted-foreground tabular-nums"> × {l.quantity} @ {rupiah(l.unitPrice)}</span>
              </span>
              <span className="font-medium tabular-nums">{rupiah(l.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-3 text-sm tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{rupiah(o.subtotal)}</dd>
          {o.goodsDiscount > 0 && <><dt>Diskon barang (dibiayai toko)</dt><dd className="text-right" data-testid="order-goods-discount">−{rupiah(o.goodsDiscount)}</dd></>}
          {o.hasPhysical && (
            <><dt>Ongkir{o.shippingDiscount > 0 && <span className="font-normal text-muted-foreground"> (diskon ongkir dibiayai toko {rupiah(o.shippingDiscount)})</span>}</dt><dd className="text-right">{rupiah(o.shippingFee)}</dd></>
          )}
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold" data-testid="order-total">{rupiah(o.total)}</dd>
        </dl>
      </section>

      <section aria-labelledby="history" className="grid gap-2">
        <h2 id="history" className="text-base font-semibold">Riwayat status</h2>
        <ol className="divide-y rounded-lg border text-sm">
          <li className="grid gap-0.5 p-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
            <time dateTime={o.createdAt.toISOString()} className="text-muted-foreground">{tanggal(o.createdAt)}</time>
            <span>Pesanan dibuat oleh pembeli ({paymentLabel[o.paymentMethod]})</span>
          </li>
          {o.history.map((h) => (
            <li key={h.id} className="grid gap-0.5 p-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
              <time dateTime={h.createdAt.toISOString()} className="text-muted-foreground">{tanggal(h.createdAt)}</time>
              <div>
                <span>{label(h.fromStatus)} → <strong>{label(h.toStatus)}</strong> oleh {h.actorName ?? "—"}</span>
                {h.note && <p className="mt-1 break-words text-muted-foreground">{h.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </section>
  );
}

/** T-105 (ADR-0013 decision 28): how the parcel reaches the courier, chosen on every booking request. */
function PickupChoice({ current = "scheduled_pickup" }: { current?: string }) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1 text-sm font-medium">Cara serah paket</legend>
      {pickupChoices.map((c) => (
        <label key={c.value} className="flex min-h-6 items-center gap-2 text-sm">
          <input type="radio" name="pickupType" value={c.value} defaultChecked={current === c.value} required className="size-4 accent-foreground" />
          {c.label}
        </label>
      ))}
    </fieldset>
  );
}
