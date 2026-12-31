import { CsrfField } from "@/lib/auth-csrf-form";
import { CopyButton } from "@/components/copy-button";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { HashTarget } from "@/components/hash-target";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { keepPanelClass, PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { OrderStatusBadge, StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Thumb } from "@/components/thumb";
import { Timeline, type TimelineItem } from "@/components/timeline";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal, tanggalIso } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { orderActionLabel, orderStatusLabel, paymentLabel } from "@/lib/status";
import { BOOKABLE, bookingUncertain, buyerChats, can, cancellable, cancelPending, codBookingAllowed, codPayoutNotes, courierReports, coverImages, customerIdOfOrder, gatewayEnabled, sellerBankTransferOrder, sellerOrderDigitalGrants, displayableCategory, EXTEND_MAX_DAYS, getOrder, getShipment, listOrderNotes, orderIncome, orderMails, orderNeighbours, PARCEL_STATE_LABEL, parcelStateOf, PICKUP_VOLUME_LABEL, pickupText, providerStatusLabel, rebookClosed, recipientOpen, RETRYABLE, SELLER_REFUND_METHOD_LABEL, SELLER_REFUND_METHODS, SHIPMENT_STATUS_LABEL, shipmentStatusHistory, shipmentTimeline, shipQueueNeighbours, shipQueueStateOf, SLIP_STATUSES, TERMINAL, whiteLabel, wibDay, wibToday, type OrderStatus, type RiskReason, variantChoices, REPLACEABLE } from "@bukalaris/db";
import { BanIcon, CalendarPlusIcon, MessageCircleIcon, PauseIcon, PencilIcon, PhoneIcon, PlusIcon, PrinterIcon, ReceiptIcon, RepeatIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { notFound } from "next/navigation";
import { orderAction } from "../actions";
import { Age } from "../age";
import { LABEL_SIZES } from "../jobs";
import { openedFrom, orderHref } from "../narrowing";
import { noteSaved, StoreNotes } from "../notes";
import { PickupChoice } from "../pickup-choice";
import { CANCEL_REASONS, REJECT_REASONS } from "../reasons";
import { parseId, shipmentTone } from "../status";
import { CorrectionForm } from "./correction-form";
import { CourierLabel } from "./courier-label";
import { ParcelHelp } from "./parcel-help";
import { ResultWatch } from "./result-watch";
import { StatusLink } from "./status-link";
import { OrderSteps } from "./steps";
import { bookShipmentAction, cancelBookingAction, checkReturnAction, confirmBankTransferAction, correctRecipientAction, correctVariantAction, correctWaybillAction, endOwnWaybillAction, extendBankTransferAction, extendDigitalGrantAction, linkUnknownBookingAction, recordRefundAction, refreshTrackingAction, rejectProofAction, releaseUnknownBookingAction, revokeDigitalGrantAction } from "./actions";
import { PROOF_STATUS_LABEL } from "@/components/bank-transfer";

const label = (s: string) => orderStatusLabel[s as OrderStatus] ?? s;
const savedText: Record<string, string> = {
  chat: "Pesanan chat dicatat.",
  diubah: "Perubahan disimpan sebagai pesanan ini. Pesanan lama ditutup dan stoknya disesuaikan. Kabari pembeli nomor barunya.",
  booking: "Booking diminta. Resi dan status terisi otomatis.",
  cancel: "Pembatalan diminta. Hasilnya terisi otomatis.",
  tracking: "Pembaruan status diminta. Hasilnya terisi otomatis.",
  released: "Booking dilepas. Pesanan ini bisa dibooking lagi.",
  linked: "Order dari akun Mengantar ditautkan. Statusnya diperbarui otomatis.",
  recipient: "Data penerima diperbarui.",
  variant: "Varian diganti dan stoknya disesuaikan. Pembeli tidak dikabari otomatis.",
  waybill: "Resi diperbarui dan tampil di halaman pembeli. Email baru tidak dikirim.",
  ended: "Hasil pengiriman dicatat.",
  checked: "Barang retur dicek. Yang layak jual kembali ke stok.",
  refund: "Refund tercatat pada pesanan ini. Bukalaris tidak mengirim uangnya.",
  bank_extended: "Batas waktu bayar diperpanjang. Kabari pembeli batas barunya.",
  bank_confirmed: "Transfer bank dikonfirmasi. Pesanan sudah dibayar dan bisa diproses.",
  bank_digital: "Transfer bank dikonfirmasi. Pesanan selesai dan pembeli sudah bisa membuka produknya.",
  proof_rejected: "Bukti ditolak. Pembeli melihat alasannya dan bisa mengirim bukti baru.",
  grant_extended: "Masa berlaku akses digital diperbarui.",
  grant_revoked: "Akses digital dicabut. Tautannya tidak lagi tampil ke pembeli.",
  ...noteSaved,
};
/** C50: "accepted" is the mail server's word, never the buyer's inbox. */
const MAIL_STATUS = { pending: "Menunggu dikirim", accepted: "Diterima server email", failed: "Gagal dikirim", expired: "Kedaluwarsa sebelum terkirim" } as const;
const FeeRow = ({ label, value, testId }: { label: string; value: number; testId: string }) => (
  <><dt>{label}</dt><dd className="text-right" data-testid={testId}>{rupiah(value)}</dd></>
);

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
  const { error, saved, panel, back } = await searchParams;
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
  // T-107 (ADR-0013 section 8): the seller holds the Mengantar and AutoLaris accounts, so Seller Admin names them; the platform-managed path stays white-label.
  const brand = (t: string) => (ownAccount ? t.replaceAll("Bukalaris Kirim", "Mengantar").replace(/\b(a)kun kurir\b/gi, "$1kun Mengantar") : t);
  const money = o.money?.mode === "seller_owned" ? o.money : null;
  const refundLeft = money ? money.refundableIdr : 0;
  const canRefund = can(scope, "finance.confirm_payment") && (!!o.paidAt || o.paidAfterClose);
  /** The rule of `REFUND_OWED`, which marks the row in the lists. */
  const refundOwed = (o.status === "cancelled" || o.status === "returned") && (!!o.paidAt || o.paidAfterClose) && refundLeft > 0;
  const cod = o.paymentMethod === "cod";
  const buyerPaysFee = (cod ? money?.codFeeBearer : money?.paymentFeeBearer) === "buyer";
  const fee = money && o.paymentMethod !== "bank_transfer" && {
    label: `${cod ? "Biaya COD" : "Biaya layanan"} (perkiraan)${buyerPaysFee ? "" : ", ditanggung toko"}`,
    value: cod ? money.expectedCodFeeIdr : money.expectedGatewayFeeIdr,
    testId: cod ? "order-cod-fee" : "order-gateway-fee",
  };
  const todayWib = wibToday();
  // T-115: the parcel's status categories as read from the store's own account (decision 42) and the account's own figures (decision 45).
  const statusHistory = ownAccount && shipmentRow ? await shipmentStatusHistory(scope, o.id) : [];
  const helpable = ownAccount && !!shipmentRow?.providerOrderId && !!shipmentRow.trackingNumber && shipmentRow.status !== "cancelled";
  const cancelling = ownAccount && !!shipmentRow && cancelPending(shipmentRow);
  const rebookable = !!shipmentRow && !rebookClosed(shipmentRow) && ((RETRYABLE as readonly string[]).includes(shipmentRow.status) || (ownAccount && shipmentRow.status === "cancelled"));
  // A platform booking whose outcome is not known: repeating it is never one plain click.
  const askFirst = !ownAccount && !!shipmentRow && bookingUncertain(shipmentRow);
  // T-162: an unpaid order that exists at the courier is only paid, so its hand-over stands.
  const paying = !!shipmentRow?.providerOrderId && shipmentRow.status !== "cancelled";
  // The first sentence of the courier's refusal is read at once, the rest on demand.
  const [problem, ...rest] = brand(whiteLabel(shipmentRow?.lastError ?? "")).split(/(?<=[.!?])\s+(?=[A-Z(])/);
  const problemRest = rest.join(" ");
  const confirming = o.status === "awaiting_confirmation" || o.status === "on_hold";
  // T-113: a bank-transfer order: the frozen destinations, the buyer's proofs (finance role only) and the confirmation of decision 38.
  const bank = o.paymentMethod === "bank_transfer" ? await sellerBankTransferOrder(scope, o.id) : null;
  const digitalGrants = o.hasDigital ? await sellerOrderDigitalGrants(scope, o.id) : [];
  const [mails, notes, chat, customerId] = await Promise.all([orderMails(scope, o.id), listOrderNotes(scope, o.id), buyerChats(scope, [o.id]).then((m) => m.get(o.id)), customerIdOfOrder(scope, o.id)]);
  /** S-07: what each line can still be changed to; empty once a parcel is booked. */
  const swaps = fulfil ? await variantChoices(scope, o.id) : new Map<number, never[]>();
  const finance = can(scope, "finance.confirm_payment");
  const income = can(scope, "finance.read") ? await orderIncome(scope, o.id) : null;
  // T-204 S-03: whether the courier paid this COD out to the store, by the store's own notes.
  const payouts = income?.method === "cod" && income.paidAt ? await codPayoutNotes(scope, o.id) : [];
  // What the buyer paid and the store passes on: shipping, and a fee the buyer bears. With it the rows lead from the bill to the net.
  const shippingOut = income && income.orderStatus !== "cancelled" ? income.shippingIdr + income.shippingDiscountIdr : 0;
  const passedOn = income ? income.buyerPaysIdr - income.storeFeeIdr - income.refundedIdr - income.netIdr : 0;
  const passedOnLabel = passedOn === shippingOut ? "Ongkir untuk kurir" : `${shippingOut > 0 ? "Ongkir dan biaya" : "Biaya"} ${cod ? "COD" : "layanan"}`;
  const from = openedFrom(back);
  const self = orderHref(o.id, from.href);
  const [covers, beside] = await Promise.all([coverImages(scope, o.lines.map((l) => l.productId)), from.queue ? shipQueueNeighbours(scope, o.id, from.queue) : orderNeighbours(scope, o.id, from.list)]);
  // C49: the first history row of a chat order names the member who entered it.
  const [entry, moves] = o.source === "chat" ? [o.history[0], o.history.slice(1)] : [undefined, o.history];
  // One story of the order, its parcel and the buyer's mails. The courier's own status list, when there is one, tells the parcel's part instead of the raw events.
  const parcelEvents = !shipmentRow ? [] : shipmentTimeline(shipmentRow, ownAccount ? "Mengantar" : undefined).map((t) => {
    const raw = typeof t.at === "string";
    const at = typeof t.at === "string" ? new Date(`${t.at.replace(" ", "T")}+07:00`) : t.at;
    return { raw, at: Number.isNaN(at.getTime()) ? (shipmentRow.lastTrackedAt ?? shipmentRow.createdAt) : at, text: brand(t.text) };
  });
  const quiet = (text: string) => <span className="text-muted-foreground">{text}</span>;
  const story: TimelineItem[] = [
    { key: "made", at: o.createdAt, text: `${o.replacesOrderId ? `Pengganti pesanan #${o.replacesOrderId}, dicatat oleh ${entry?.actorName ?? "–"}` : o.source === "chat" ? `Pesanan chat dicatat oleh ${entry?.actorName ?? "–"}` : "Pesanan dibuat oleh pembeli"} · ${paymentLabel[o.paymentMethod]}` },
    ...moves.map((m) => ({
      key: `move-${m.id}`,
      at: m.createdAt,
      text: m.fromStatus === m.toStatus ? "Catatan" : <strong className="font-medium">{label(m.toStatus)}</strong>,
      note: (m.actorName || m.note) && quiet([m.actorName && `oleh ${m.actorName}`, m.note && brand(m.note)].filter(Boolean).join(" · ")),
    })),
    ...mails.map((m) => ({ key: `mail-${m.id}`, at: m.createdAt, text: <span data-testid="order-mail">Email ke pembeli: {MAIL_STATUS[m.status]}</span>, note: quiet(m.subject) })),
    ...parcelEvents.filter((e) => !(e.raw && statusHistory.length > 0)).map((e, i) => ({ key: `parcel-${i}`, at: e.at, text: e.text })),
    ...statusHistory.map((h, i) => ({
      key: `courier-${i}`,
      at: h.providerChangedAt ?? h.observedAt,
      text: <>{h.parcelState ? PARCEL_STATE_LABEL[h.parcelState as keyof typeof PARCEL_STATE_LABEL] : "Status kurir belum dikenal"} <span className="font-mono text-xs text-muted-foreground">{displayableCategory(h.category) ?? ""}</span></>,
    })),
  ];
  const booked = courierReports(o.trackingNumber, shipmentRow);
  const payWord = cod
    ? o.status === "completed" ? (income?.moneyState === "cod_paid_out" ? "COD sudah cair" : "COD ditagih kurir") : o.status === "cancelled" || o.status === "returned" ? "COD tidak tertagih" : "Belum dibayar"
    : o.paidAt || o.payment?.status === "paid" ? "Sudah dibayar" : o.status === "cancelled" ? "Dibatalkan" : "Belum dibayar";
  // What the parcel panel offers: the booking first, a waybill of one's own folded under it, or alone where no booking is possible.
  const canBook = fulfil && bookable && !platformBookingClosed && !codLocked;
  const resi = o.trackingNumber ?? shipmentRow?.trackingNumber;
  // T-193: no courier account reports on this parcel, and its money never touches Bukalaris: the owner ends the order.
  const endable = o.status === "shipped" && o.hasPhysical && !!money && !booked;
  const sent = o.history.findLast((h) => h.toStatus === "shipped" && h.fromStatus !== "shipped");
  // T-194: what came back and nobody looked at yet.
  const unchecked = o.lines.flatMap((l) => (l.returned?.sellable === null ? [{ ...l, back: l.returned.quantity }] : []));
  const oneUnit = unchecked.length === 1 && unchecked[0]!.back === 1 ? unchecked[0] : undefined;
  const ownWaybill = fulfil && o.actions.includes("ship");
  const parcel = o.hasPhysical && !!(shipmentRow || o.trackingNumber || (fulfil && bookable));
  /** The one filled button of the page: the order's own step in the header, else the parcel's. */
  const step = fulfil ? o.actions.find((a) => a === "confirm" || a === "pay" || a === "process") : undefined;
  /** In the header; on a phone in the bar at the bottom, beside the call and the chat that come before it. */
  const stepForm = (className: string) => step && (
    <form action={orderAction.bind(null, o.id, step)} className={className}>
      <CsrfField />
      <SubmitButton pendingText="Memproses…" className="max-sm:h-11 max-sm:w-full">{orderActionLabel[step]}</SubmitButton>
    </form>
  );
  // The courier could not deliver it, carries it back or does not move it: the buyer is one tap away on a phone.
  const queued = shipmentRow ? await shipQueueStateOf(scope, o.id) : null;
  const trouble = queued === "problem" || queued === "returning" || queued === "stuck";
  const bar = !!step || trouble;
  // A booking or a cancellation ends when the page no longer says so; a tracking read when the parcel was read again.
  const underWay = !shipmentRow ? undefined : shipmentRow.status === "queued" || shipmentRow.status === "booking" ? "booking" : saved === "cancel" && cancelling ? "cancel" : saved === "tracking" ? `tracking-${shipmentRow.lastTrackedAt?.getTime() ?? 0}` : undefined;
  const bookingVariant = step ? "outline" : "default";
  const bankOpen = !!bank && !bank.confirmation && o.status === "awaiting_payment";
  /** An unpaid transfer with something to pay: the message to the buyer stands beside the accounts. */
  const askPay = bankOpen && bank.transferIdr > 0 && !bank.proofWaiting;
  /** The buyer says the transfer is made and this member may not look at the proof: the next step is the owner's. */
  const ownerChecks = !!bank?.proofWaiting && !finance;
  const contact = step ? buttonVariants({ variant: "outline", size: "icon", className: "size-11" }) : buttonVariants({ variant: "outline", className: "h-11 min-w-0 flex-1" });
  const closing = (word: string) => [
    bank?.proofWaiting && "Pembeli sudah kirim bukti transfer.",
    o.lines.some((l) => l.trackStock) && "Stok barangnya kembali.",
    o.buyerEmail ? "Pembeli dapat email." : "Pembeli tidak dikabari otomatis.",
    o.paidAt && (!money && o.payment?.status === "paid" ? "Refund dibuka untuk pembeli." : "Uangnya kamu kembalikan sendiri."),
    `Pesanan yang ${word} tidak bisa dibuka lagi.`,
  ].filter(Boolean).join(" ");
  const manual = (
    <form action={orderAction.bind(null, o.id, "ship")} className="grid gap-2" aria-label="Resi sendiri">
      <CsrfField />
      {/* No courier account reports on such a parcel. */}
      {money && <p className="text-sm text-muted-foreground" data-testid="own-waybill-end-note">Statusnya tidak diperbarui otomatis. Setelah paket sampai, {finance ? "kamu" : "pemilik toko"} yang menyelesaikan pesanan ini.</p>}
      <Label htmlFor="trackingNumber">Nomor resi kurir</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="trackingNumber" name="trackingNumber" required minLength={3} maxLength={80} placeholder={`Resi ${o.courier}`} className="w-0 min-w-40 grow" />
        <SubmitButton variant={canBook ? "outline" : "default"} className="max-sm:h-11" pendingText="Mengirim…">{orderActionLabel.ship}</SubmitButton>
      </div>
    </form>
  );
  const riskText = (r: RiskReason) => (r.code === "repeat_unconfirmed" ? <Link href={`/seller/orders?tab=konfirmasi&sameBuyer=${o.id}`} className="font-medium underline underline-offset-4">{r.message}</Link> : r.message);
  const hasGateway = gatewayEnabled();
  const extending = fulfil && typeof panel === "string" ? digitalGrants.find((g) => g.state === "active" && `akses-${g.id}` === panel) : undefined;

  const bankSection = bank && (
        <ConsoleSection id="bank-transfer" title={<>Transfer bank</>} className="text-sm" data-testid="bank-transfer">
          {o.total === 0 ? <p className="text-muted-foreground">Tidak ada yang perlu ditransfer.</p> : (
            <>
              <p className="text-muted-foreground">
                Pembeli harus transfer tepat <strong className="tabular-nums text-foreground" data-testid="bank-transfer-due">{rupiah(bank.transferIdr)}</strong>{bank.uniqueCode > 0 && <> (termasuk kode unik <span className="tabular-nums">{rupiah(bank.uniqueCode)}</span>)</>} sebelum {tanggal(bank.expiresAt)}.
              </p>
              <ul className="grid gap-1" aria-label="Rekening tujuan pesanan ini">
                {bank.accounts.map((a) => <li key={`${a.bankCode}-${a.accountNumber}`} className="font-mono">{a.bankCode} {a.accountNumber} · <span className="font-sans">a.n. {a.holderName}</span></li>)}
              </ul>
              {askPay && chat && (
                <div className="grid gap-1.5" data-testid="bank-transfer-message">
                  <p className="text-muted-foreground">Kirim rekening, jumlah, batas waktu, dan tautan pesanan dalam satu pesan.</p>
                  <StatusLink key={`${bank.transferIdr}-${bank.expiresAt.getTime()}`} orderId={o.id} pay />
                </div>
              )}
              {bank.extensions.length > 0 && <p className="text-muted-foreground" data-testid="bank-transfer-extended">Sudah diperpanjang {bank.extensions.reduce((n, x) => n + x.days, 0)} hari, terakhir {tanggal(bank.extensions.at(-1)!.createdAt)}.</p>}
              {bank.extendDays.length > 0 && (
                <form action={extendBankTransferAction.bind(null, o.id)} className="flex flex-wrap items-end gap-3" aria-label="Perpanjang batas waktu bayar">
                  <CsrfField />
                  <input type="hidden" name="from" value={bank.expiresAt.toISOString()} />
                  <div className="grid gap-1.5">
                    <Label htmlFor="bank-extend">Tambah waktu bayar</Label>
                    <NativeSelect id="bank-extend" name="days" defaultValue="1" aria-describedby="bank-extend-help">
                      {bank.extendDays.map((d) => <option key={d} value={d}>{d} hari</option>)}
                    </NativeSelect>
                  </div>
                  <SubmitButton variant="outline" className="max-sm:h-11" pendingText="Memperpanjang…">Perpanjang</SubmitButton>
                  <p id="bank-extend-help" className="basis-full text-xs text-muted-foreground">Paling banyak {EXTEND_MAX_DAYS} hari per pesanan. Stoknya tetap dipegang selama itu.</p>
                </form>
              )}
            </>
          )}
          {bank.confirmation ? (
            <p data-testid="bank-transfer-confirmation">Dikonfirmasi {tanggal(bank.confirmation.createdAt)}: {bank.confirmation.reason}{bank.confirmation.proofId ? " (dengan bukti dari pembeli)" : o.total > 0 && " (tanpa bukti)"}</p>
          ) : ownerChecks ? (
            <p data-testid="proof-owner-checks">Pembeli sudah kirim bukti transfer. Pemilik toko yang mengeceknya.</p>
          ) : bank.proofs === null ? (
            <p className="text-muted-foreground">Bukti transfer dan konfirmasi hanya untuk pemilik toko.</p>
          ) : null}
          {bank.proofs && bank.proofs.length > 0 && (
            <ul className="divide-y" aria-label="Bukti transfer dari pembeli" data-testid="seller-proofs">
              {bank.proofs.map((p) => (
                <li key={p.id} className="grid gap-2 py-3">
                  <span className="flex flex-wrap justify-between gap-x-4">
                    <span data-testid="seller-proof-status">{PROOF_STATUS_LABEL[p.status]}</span>
                    <span className="text-muted-foreground">{tanggal(p.createdAt)}</span>
                  </span>
                  {p.rejectReason && <span>Alasan ditolak: {p.rejectReason}</span>}
                  {p.purged ? (
                    <span className="text-muted-foreground">Foto sudah dihapus (disimpan 90 hari setelah pesanan selesai).</span>
                  ) : (
                    <span className="flex flex-wrap gap-3">
                      {Array.from({ length: p.files }, (_, i) => (
                        <a key={i} href={`/seller/orders/${o.id}/proof/${p.id}/${i + 1}`} className="inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11" download data-testid="seller-proof-file">Unduh foto {i + 1}</a>
                      ))}
                    </span>
                  )}
                  {p.status === "sent" && o.status === "awaiting_payment" && finance && (
                    <KeepForm action={rejectProofAction.bind(null, o.id, p.id)} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end" aria-label="Tolak bukti transfer">
                      <div className="grid gap-1.5">
                        <Label htmlFor={`reject-${p.id}`}>Alasan menolak (dibaca pembeli)</Label>
                        <Input id={`reject-${p.id}`} name="reason" required minLength={5} maxLength={500} />
                      </div>
                      <SubmitButton variant="outline" className="max-sm:h-11" pendingText="Menolak…">Tolak bukti</SubmitButton>
                    </KeepForm>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!bank.confirmation && o.status === "awaiting_payment" && finance && (
            <KeepForm action={confirmBankTransferAction.bind(null, o.id)} className="grid gap-3" aria-label="Konfirmasi transfer bank">
              <p className="text-muted-foreground">Cek dulu <span className="tabular-nums" data-testid="bank-transfer-check">{rupiah(bank.transferIdr)}</span> di mutasi rekeningmu; Bukalaris tidak memeriksanya. Konfirmasi tidak bisa diubah.</p>
              <div className="grid gap-1.5">
                <Label htmlFor="bank-proof">Bukti yang dicocokkan</Label>
                <NativeSelect id="bank-proof" name="proofId" defaultValue={bank.proofs?.find((p) => p.status === "sent")?.id ?? ""}>
                  <option value="">Tanpa bukti (dana sudah terlihat di rekening)</option>
                  {bank.proofs?.filter((p) => p.status === "sent").map((p) => <option key={p.id} value={p.id}>Bukti {tanggal(p.createdAt)}</option>)}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bank-reason">Alasan</Label>
                <Input id="bank-reason" name="reason" required minLength={5} maxLength={500} placeholder="Contoh: dana masuk di mutasi BCA tanggal …" />
              </div>
              <SubmitButton className="justify-self-start max-sm:h-11 max-sm:w-full" pendingText="Mengonfirmasi…">Konfirmasi transfer diterima</SubmitButton>
            </KeepForm>
          )}
        </ConsoleSection>
  );

  return (
    <>
    <section className={cn("grid gap-4 sm:gap-6", bar && "max-sm:[&_:is(a,button,input,select,summary)]:scroll-mb-24")}>
      <HashTarget />
      <PageHeader
        back={{ href: from.href, label: from.label }}
        neighbours={{ previous: beside.previous ? orderHref(beside.previous, from.href) : undefined, next: beside.next ? orderHref(beside.next, from.href) : undefined }}
        title={`Pesanan #${o.id}`}
        action={stepForm("max-sm:hidden")}
        more={[
          o.hasPhysical && SLIP_STATUSES.includes(o.status) && { label: "Cetak slip", icon: <PrinterIcon />, href: `/seller/orders/print?ids=${o.id}` },
          o.status !== "cancelled" && o.status !== "returned" && { label: "Cetak nota", icon: <ReceiptIcon />, href: `/seller/orders/${o.id}/receipt` },
          fulfil && !o.redacted && REPLACEABLE.includes(o.status) && !bank?.proofWaiting && { label: "Ubah pesanan", icon: <PencilIcon />, href: `/seller/orders/new?from=${o.id}&ganti=1` },
          fulfil && !o.redacted && { label: "Pesan lagi", icon: <RepeatIcon />, href: `/seller/orders/new?from=${o.id}` },
          fulfil && o.actions.includes("hold") && { label: orderActionLabel.hold, icon: <PauseIcon />, action: orderAction.bind(null, o.id, "hold"), confirm: { title: `Tahan pesanan #${o.id}?`, message: "Pesanan tidak dikirim dulu dan stoknya tetap disimpan. Bisa dikonfirmasi atau ditolak nanti.", label: orderActionLabel.hold, ask: { name: "reason", label: "Alasan penahanan", placeholder: "mis. Nomor HP belum bisa dihubungi" } } },
          fulfil && o.actions.includes("reject") && { label: orderActionLabel.reject, icon: <BanIcon />, danger: true, action: orderAction.bind(null, o.id, "reject"), confirm: { title: `Tolak pesanan COD #${o.id}?`, message: closing("ditolak"), label: orderActionLabel.reject, ask: { name: "reason", label: "Alasan penolakan", placeholder: "Tercatat di riwayat pesanan", choices: REJECT_REASONS } } },
          fulfil && !ownerChecks && o.actions.includes("cancel") && { label: orderActionLabel.cancel, icon: <BanIcon />, danger: true, action: orderAction.bind(null, o.id, "cancel"), confirm: { title: `Batalkan pesanan #${o.id}?`, message: closing("dibatalkan"), label: orderActionLabel.cancel, ask: { name: "reason", label: "Alasan pembatalan", placeholder: "Tercatat di riwayat pesanan", choices: CANCEL_REASONS } } },
        ]}
        badge={
          <span className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={o.status} data-testid="order-status" />
            <Age of={o} />
            {o.testOrder && <span className="text-sm text-muted-foreground" data-testid="test-order">Pesanan uji</span>}
          </span>
        }
        description={<time dateTime={o.createdAt.toISOString()}>{tanggal(o.createdAt)}</time>}
      />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? savedText[saved === "bank_confirmed" && o.status === "completed" ? "bank_digital" : saved] : undefined} />
      {(o.replacedBy ?? o.replacesOrderId) && (
        <p role="note" className="text-sm text-muted-foreground" data-testid="replace-link">
          {o.replacedBy && <>Diganti oleh <Link href={orderHref(o.replacedBy, from.href)} className="font-medium text-foreground underline underline-offset-4">pesanan #{o.replacedBy}</Link>. Pesanan ini tidak dihitung sebagai pembatalan.</>}
          {o.replacedBy && o.replacesOrderId && " "}
          {o.replacesOrderId && <>Pengganti <Link href={orderHref(o.replacesOrderId, from.href)} className="font-medium text-foreground underline underline-offset-4">pesanan #{o.replacesOrderId}</Link>.</>}
        </p>
      )}
      {o.testOrder && (
        <p role="note" className="text-sm text-muted-foreground" data-testid="test-order-note">
          Pesanan uji: tidak ada uang sungguhan dan tidak dihitung di penjualan.
        </p>
      )}

      {o.paymentExpired && (
        <p role="note" className="text-sm text-muted-foreground" data-testid="payment-expired-note">
          Dibatalkan otomatis karena lewat batas waktu bayar. Stok sudah kembali.
          {bank && fulfil && !o.redacted && (
            <> Kalau uangnya ternyata sudah masuk, pilih <Link href={`/seller/orders/new?from=${o.id}`} className="font-medium text-foreground underline underline-offset-4">Pesan lagi</Link> lalu {finance ? "konfirmasi pembayaran" : "minta pemilik toko mengonfirmasi pembayaran"} di pesanan baru. Kalau barangnya habis, kembalikan uangnya ke pembeli.</>
          )}
        </p>
      )}
      {o.paidAfterClose && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm" data-testid="paid-after-close-note">
          Pembayaran masuk setelah pesanan ditutup.{" "}
          {refundLeft > 0 ? "Kembalikan dana ke pembeli dari akun toko, lalu catat refund di bawah." : "Refund penuh sudah dicatat."}
        </p>
      )}

      <OrderSteps status={o.status} paymentMethod={o.paymentMethod} hasPhysical={o.hasPhysical} />

      {/* Reading order on phones: what to do, what was bought, who to call, the money, the history. From 64rem the buyer and the money stand beside it. */}
      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
      <div id="actions" className="grid min-w-0 scroll-mt-24 gap-4 sm:gap-6">
      {confirming && (o.risk.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="cod-risk">Tidak ada sinyal risiko dari riwayat toko ini. Tetap telepon pembeli dulu.</p>
      ) : (
        <ConsoleSection id="risk" title={<><span aria-hidden className="mr-2 inline-block size-2 rounded-full bg-status-warning align-middle" />Sinyal risiko COD</>} className="gap-2 text-sm" data-testid="cod-risk">
          {o.risk.length === 1 ? (
            <p>{riskText(o.risk[0]!)} Telepon pembeli dulu.</p>
          ) : (
            <>
              <p>Telepon pembeli dulu.</p>
              <ul className="list-disc space-y-1 pl-5">
                {o.risk.map((r) => (
                  <li key={r.code}>{riskText(r)}</li>
                ))}
              </ul>
            </>
          )}
        </ConsoleSection>
      ))}

      {step === "pay" && <p className="text-sm text-muted-foreground">Cek dulu transfernya di rekeningmu; Bukalaris tidak memeriksanya.</p>}
      {fulfil && o.status === "awaiting_payment" && o.payment?.sellerAccount && (
        <p className="text-sm text-muted-foreground" data-testid="own-account-confirm">
          Uang sudah masuk tapi belum terverifikasi? Konfirmasi di{" "}
          <Link href="/seller/payments/transactions" className="font-medium text-foreground underline underline-offset-4">Transaksi pembayaran</Link>.
        </p>
      )}
      {!fulfil && <p className="text-sm text-muted-foreground">Akun ini hanya bisa melihat. Pemilik atau staf toko yang memproses pesanan.</p>}
      {bankOpen && bankSection}

      {unchecked.length > 0 && (
        <ConsoleSection id="retur" title="Cek barang retur" className="text-sm" data-testid="return-check">
          {!can(scope, "inventory.write") ? <p className="text-muted-foreground">Pemilik atau staf toko yang mengecek barangnya.</p> : (
            <KeepForm action={checkReturnAction.bind(null, o.id, unchecked.map((l) => l.variantId))} className="grid gap-4" aria-label="Cek barang retur">
              {oneUnit ? (
                <>
                  <p className="[overflow-wrap:anywhere]">{oneUnit.productTitle} · {oneUnit.variantTitle}</p>
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton name={`layak-${oneUnit.variantId}`} value="1" className="max-sm:h-11">Layak jual</SubmitButton>
                    <SubmitButton name={`layak-${oneUnit.variantId}`} value="0" variant="outline" className="max-sm:h-11">Rusak</SubmitButton>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-muted-foreground">Isi jumlah yang layak jual. Sisanya dicatat rusak.</p>
                  <ul className="grid gap-3">
                    {unchecked.map((l) => (
                      <li key={l.variantId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                        <Label htmlFor={`layak-${l.variantId}`} className="min-w-0 flex-1 basis-40 leading-normal [overflow-wrap:anywhere]">{l.productTitle} · {l.variantTitle}</Label>
                        <span className="flex items-center gap-2 tabular-nums">
                          <Input id={`layak-${l.variantId}`} name={`layak-${l.variantId}`} type="number" inputMode="numeric" min={0} max={l.back} step={1} required defaultValue={l.back} className="w-20 text-right" />
                          dari {angka(l.back)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <SubmitButton className="justify-self-start max-sm:h-11">Simpan</SubmitButton>
                </>
              )}
            </KeepForm>
          )}
        </ConsoleSection>
      )}

      {parcel && (
        <ConsoleSection
          id="shipment"
          title={bookable ? "Kirim paket" : "Paket"}
          action={shipmentRow && <span className={`text-sm ${shipmentTone[shipmentRow.status] === "destructive" ? "text-destructive" : "text-muted-foreground"}`} data-testid="shipment-status">{cancelling ? "Pembatalan belum pasti" : brand(SHIPMENT_STATUS_LABEL[shipmentRow.status])}</span>}
          data-testid="shipment"
        >
          {underWay && <ResultWatch key={underWay.split("-")[0]} stamp={underWay} />}
          {(shipmentRow || o.trackingNumber) && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Resi</dt>
              <dd className="flex flex-wrap items-center gap-x-2">
                <span className={resi ? "font-mono break-all" : "text-muted-foreground"} data-testid={shipmentRow ? "shipment-resi" : "tracking"}>{resi ?? "Resi belum ada"}</span>
                {resi && <CopyButton daily value={resi} label="resi" />}
                {fulfil && o.status === "shipped" && !booked && !o.redacted && (
                  <SidePanel name="resi" title="Ubah resi" triggerVariant="outline" triggerSize="sm" trigger="Ubah resi">
                    <CorrectionForm action={correctWaybillAction.bind(null, o.id)} label="Ubah resi" fields={[{ name: "trackingNumber", label: "Nomor resi kurir", value: o.trackingNumber ?? "", minLength: 3, maxLength: 80 }]} />
                  </SidePanel>
                )}
              </dd>
              {shipmentRow?.providerStatus && (
                <>
                  <dt className="text-muted-foreground">Status kurir</dt>
                  {ownAccount ? (
                    <dd data-testid="parcel-state">
                      {(() => {
                        const state = parcelStateOf(shipmentRow.providerStatus);
                        return state ? PARCEL_STATE_LABEL[state] : `Kode dari akun Mengantar: ${displayableCategory(shipmentRow.providerStatus) ?? "tidak terbaca"} (belum dikenal Bukalaris)`;
                      })()}
                    </dd>
                  ) : (
                    <dd data-testid="shipment-provider-status">{providerStatusLabel(shipmentRow.providerStatus) ?? "Belum dikenal"}</dd>
                  )}
                </>
              )}
              {ownAccount && shipmentRow && (
                <>
                  <dt className="text-muted-foreground">Cara serah</dt>
                  <dd data-testid="shipment-hand-over">
                    {shipmentRow.pickupType === "drop_off" ? "Antar sendiri ke agen kurir" : shipmentRow.pickupAt && shipmentRow.pickupVolume ? `Dijemput ${pickupText(shipmentRow.pickupAt)}, ${PICKUP_VOLUME_LABEL[shipmentRow.pickupVolume].toLowerCase()}` : "Dijemput kurir"}
                  </dd>
                </>
              )}
            </dl>
          )}

          {endable && (finance ? (
            <div>
              <SidePanel name="selesai" title="Selesaikan pesanan" trigger="Selesaikan pesanan">
                <KeepForm action={endOwnWaybillAction.bind(null, o.id)} className={keepPanelClass} aria-label="Selesaikan pesanan">
                  <PanelBody>
                    <fieldset className="grid gap-2">
                      <legend className="mb-2 text-sm font-medium">Hasil pengiriman</legend>
                      {([["completed", "Sudah diterima", cod ? "Pesanan selesai dan COD dicatat sudah ditagih kurir." : "Pesanan selesai."], ["returned", "Kembali ke toko", "Pesanan ditutup sebagai retur."]] as const).map(([value, name, effect]) => (
                        <label key={value} className="flex min-h-11 items-start gap-2 py-1.5 text-sm">
                          <input type="radio" name="outcome" value={value} required className="mt-0.5 size-4 accent-primary" />
                          <span>{name}<span className="block text-muted-foreground">{effect}</span></span>
                        </label>
                      ))}
                    </fieldset>
                    <div className="grid gap-1.5">
                      <Label htmlFor="happenedOn">Tanggal diterima atau kembali</Label>
                      <Input id="happenedOn" name="happenedOn" type="date" required min={wibDay(sent?.createdAt ?? o.createdAt)} max={todayWib} defaultValue={todayWib} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="endReason">Alasan</Label>
                      <Input id="endReason" name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="mis. Pembeli konfirmasi lewat WhatsApp" />
                    </div>
                    <p className="text-sm text-muted-foreground">Tidak bisa diubah lagi.</p>
                  </PanelBody>
                  <PanelFooter><SubmitButton className="max-sm:h-11">Simpan</SubmitButton></PanelFooter>
                </KeepForm>
              </SidePanel>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="own-waybill-owner">Pemilik toko yang menyelesaikan pesanan ini.</p>
          ))}
          {!shipmentRow && platformBookingClosed && fulfil && bookable && (
            <p role="note" className="text-sm text-muted-foreground" data-testid="platform-booking-closed">
              Booking otomatis butuh Akun Mengantar.{" "}
              <Link href="/seller/payments" className="font-medium text-foreground underline underline-offset-4">Hubungkan</Link>, atau kirim dengan resi sendiri{o.status === "placed" && " setelah diproses"}.
            </p>
          )}
          {!shipmentRow && codLocked && fulfil && bookable && (
            <p className="text-sm text-muted-foreground" data-testid="cod-locked">Booking COD belum dibuka. Kirim dengan resi sendiri{o.status === "placed" && " setelah diproses"}.</p>
          )}
          {!shipmentRow && canBook && (
            <form action={bookShipmentAction.bind(null, o.id)} className="grid gap-4" aria-label="Booking pengiriman">
              <CsrfField />
              <p className="text-sm">{o.courier} · {o.weightKg} kg{cod && ` · COD ${rupiah(o.billIdr)}`}</p>
              {ownAccount && <PickupChoice couriers={[o.courierCode!]} orderId={o.id} />}
              <SubmitButton variant={bookingVariant} className="justify-self-start max-sm:h-11 max-sm:w-full" pendingText="Mengantre…">{ownAccount ? "Booking sekarang" : "Kirim dengan Bukalaris Kirim"}</SubmitButton>
            </form>
          )}

          {shipmentRow && (
            <>
              {shipmentRow.lastError && (
                <div className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm break-words text-destructive" data-testid="shipment-error">
                  {problem}{" "}
                  {problemRest && <details className="mt-1"><summary className="w-fit cursor-pointer font-medium underline-offset-4 hover:underline">Selengkapnya</summary>{problemRest}</details>}
                </div>
              )}
              {fulfil && ownAccount && shipmentRow.status === "unknown" && !cancelling && (
                <div className="grid gap-6" data-testid="shipment-unknown">
                  <p className="text-sm">Booking ulang dikunci. Cek daftar order di akun Mengantar toko, lalu pilih salah satu:</p>
                  <KeepForm action={linkUnknownBookingAction.bind(null, o.id)} className="grid gap-2" aria-label="Tautkan order kurir">
                    <p className="text-sm font-medium">Order ada di akun Mengantar: tautkan</p>
                    <div className="grid gap-2">
                      <Label htmlFor="providerOrderId">ID order kurir</Label>
                      <Input id="providerOrderId" name="providerOrderId" required minLength={3} maxLength={64} autoComplete="off" />
                    </div>
                    <SubmitButton variant="outline" className="justify-self-start max-sm:h-11" pendingText="Menautkan…">Tautkan order</SubmitButton>
                  </KeepForm>
                  <KeepForm action={releaseUnknownBookingAction.bind(null, o.id)} className="grid gap-2" aria-label="Lepaskan booking">
                    <Label htmlFor="releaseReason">Tidak ada order di akun Mengantar: lepaskan booking</Label>
                    <Input id="releaseReason" name="reason" required minLength={5} maxLength={300} placeholder="mis. Daftar order akun Mengantar sudah dicek, kosong" />
                    <ConfirmSubmit variant="destructive" className="justify-self-start max-sm:h-11" message={`Lepaskan booking pesanan #${o.id}? Pastikan paket ini tidak ada di akun Mengantar, supaya tidak terbit dua order.`}>
                      Lepaskan booking
                    </ConfirmSubmit>
                  </KeepForm>
                </div>
              )}
              {ownAccount && shipmentRow.providerOrderId && shipmentRow.trackingNumber && !cancelling && !(TERMINAL as readonly string[]).includes(shipmentRow.status) && (
                <CourierLabel orderId={o.id} formats={LABEL_SIZES} primary={!step && !canBook && shipmentRow.status === "booked"} />
              )}
              {fulfil && (rebookable || helpable || (shipmentRow.providerOrderId && !(TERMINAL as readonly string[]).includes(shipmentRow.status))) && (
                <div className="flex flex-wrap items-end gap-2">
                  {rebookable && bookable && (
                    <form action={bookShipmentAction.bind(null, o.id)} className="grid gap-2">
                      <CsrfField />
                      {ownAccount && !paying && <PickupChoice couriers={[shipmentRow.courierCode]} orderId={o.id} />}
                      {askFirst && <p className="text-sm">Hubungi Bukalaris dulu sebelum mencoba lagi, supaya tidak terbit dua order.</p>}
                      {askFirst ? (
                        <ConfirmSubmit variant="outline" className="justify-self-start max-sm:h-11" message={`Coba lagi booking pesanan #${o.id}? Lanjutkan hanya kalau Bukalaris sudah memastikan belum ada order yang terbit.`}>Coba lagi</ConfirmSubmit>
                      ) : (
                        <SubmitButton variant={bookingVariant} className="justify-self-start max-sm:h-11" pendingText="Mengantre…">Coba lagi</SubmitButton>
                      )}
                    </form>
                  )}
                  {shipmentRow.providerOrderId && !(TERMINAL as readonly string[]).includes(shipmentRow.status) && (
                    <form action={refreshTrackingAction.bind(null, o.id)}>
                      <CsrfField />
                      <SubmitButton variant="outline" className="max-sm:h-11" pendingText="Meminta…">Perbarui status</SubmitButton>
                    </form>
                  )}
                  {ownAccount && cancellable(shipmentRow) && (
                    <form action={cancelBookingAction.bind(null, o.id)}>
                      <CsrfField />
                      <ConfirmSubmit variant="destructive" className="max-sm:h-11" title={`Batalkan booking pesanan #${o.id}?`} message={`Resi ${shipmentRow.trackingNumber} dihapus dari akun Mengantar toko dan pesanan kembali ke Diproses. Pesanannya sendiri tidak dibatalkan.`}>
                        Batalkan booking
                      </ConfirmSubmit>
                    </form>
                  )}
                  {helpable && <ParcelHelp orderId={o.id} />}
                </div>
              )}
            </>
          )}
          {ownWaybill && (canBook ? <Disclosure title="Sudah punya resi sendiri?">{manual}</Disclosure> : manual)}
        </ConsoleSection>
      )}

      <ConsoleSection id="lines" title="Barang">
        <ul className="-my-3 divide-y text-sm">
          {o.lines.map((l) => (
            <li key={l.variantId} className="flex items-center gap-3 py-3">
              <Thumb seed={l.productId} src={coverThumb(l.productId, covers.get(l.productId))} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <Link href={`/seller/products/${l.productId}`} className="font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">{l.productTitle} · {l.variantTitle}</Link>
                <span className="text-muted-foreground tabular-nums">{l.quantity} × {rupiah(l.unitPrice)}</span>
                {!!swaps.get(l.variantId)?.length && (
                  <span>
                    <SidePanel name={`varian-${l.variantId}`} title="Ganti varian" description={`${l.productTitle} · ${l.variantTitle}, ${l.quantity} barang`} triggerVariant="outline" triggerSize="sm" trigger={<>Ganti varian<span className="sr-only"> {l.productTitle} {l.variantTitle}</span></>}>
                      <KeepForm action={correctVariantAction.bind(null, o.id, l.variantId)} className={keepPanelClass} aria-label={`Ganti varian ${l.productTitle}`}>
                        <PanelBody>
                          <fieldset className="grid gap-2">
                            <legend className="mb-2 text-sm font-medium">Ganti jadi</legend>
                            {swaps.get(l.variantId)!.map((v) => (
                              <label key={v.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                                <input type="radio" name="to" value={v.id} required className="size-4 shrink-0 accent-foreground" />
                                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{v.title}</span>
                                <span className="text-muted-foreground tabular-nums">stok {angka(v.stock)}</span>
                              </label>
                            ))}
                          </fieldset>
                          <p className="text-sm text-muted-foreground">Hanya varian dengan harga dan ongkir yang sama. Total pesanan tidak berubah.</p>
                        </PanelBody>
                        <PanelFooter><SubmitButton className="max-sm:h-11">Ganti varian</SubmitButton></PanelFooter>
                      </KeepForm>
                    </SidePanel>
                  </span>
                )}
                {typeof l.returned?.sellable === "number" && <span className="text-muted-foreground tabular-nums" data-testid="return-result">Retur: {angka(l.returned.sellable)} layak jual, {angka(l.returned.quantity - l.returned.sellable)} rusak</span>}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{rupiah(l.lineTotal)}</span>
            </li>
          ))}
        </ul>
      </ConsoleSection>
      <StoreNotes about="order" id={o.id} notes={notes} canAdd={fulfil && !o.redacted} />
      </div>

      <div className="grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:grid-cols-1">
        <ConsoleSection id="buyer" title="Pembeli" className="gap-2 text-sm">
          <p className="font-medium [overflow-wrap:anywhere]">{customerId ? <Link href={`/seller/customers/${customerId}`} className="underline-offset-4 hover:underline" data-testid="order-customer">{o.buyerName}</Link> : o.buyerName}</p>
          <p className="flex flex-wrap items-center gap-x-2">
            <a href={`tel:${o.buyerPhone}`} className="inline-flex min-h-6 items-center underline-offset-4 hover:underline max-sm:min-h-11">{o.buyerPhone}</a>
            <CopyButton daily value={o.buyerPhone} label="nomor HP" />
          </p>
          {o.buyerEmail && <p className="text-muted-foreground [overflow-wrap:anywhere]">{o.buyerEmail}</p>}
          {chat && <a href={chat} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm", className: "w-fit max-sm:h-11" })} data-testid="buyer-whatsapp"><MessageCircleIcon data-icon="inline-start" aria-hidden />WhatsApp</a>}
          {chat && !askPay && <StatusLink key={`${o.status}-${o.trackingNumber}`} orderId={o.id} />}
          {!o.hasPhysical && <p className="text-muted-foreground" data-testid="seller-order-digital">Pesanan digital, tanpa pengiriman.</p>}
        </ConsoleSection>
        {o.hasPhysical && (
          <ConsoleSection id="address" title="Alamat" className="gap-2 text-sm" action={<CopyButton daily value={[o.buyerName, o.buyerPhone, o.shippingAddress, o.destinationAreaLabel].filter(Boolean).join("\n")} label="alamat" />}>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{o.shippingAddress}</p>
            <p className="text-muted-foreground">{o.destinationAreaLabel}</p>
            {fulfil && recipientOpen(o, shipmentRow) && (
              <div>
                <SidePanel name="penerima" title="Ubah data penerima" description={o.destinationAreaLabel} triggerVariant="outline" triggerSize="sm" trigger="Ubah data penerima">
                  <CorrectionForm
                    action={correctRecipientAction.bind(null, o.id)}
                    label="Ubah data penerima"
                    fields={[
                      { name: "buyerName", label: "Nama", value: o.buyerName, minLength: 2, maxLength: 120 },
                      { name: "buyerPhone", label: "Nomor HP", value: o.buyerPhone, type: "tel", inputMode: "tel", pattern: "\\+?[0-9]{10,15}", title: "10 sampai 15 digit, misalnya 081234567890" },
                      { name: "shippingAddress", label: "Alamat lengkap", value: o.shippingAddress ?? "", rows: 3, minLength: 10, maxLength: 500 },
                    ]}
                  />
                </SidePanel>
              </div>
            )}
            {o.status === "returned" && <p className="text-destructive">Paket kembali ke toko.</p>}
          </ConsoleSection>
        )}
        <ConsoleSection id="payment" title="Pembayaran" className="gap-1.5 text-sm">
          <p className="font-medium">{payWord}</p>
          {refundOwed && !finance && <p className="text-muted-foreground" data-testid="refund-owner-pays">Perlu refund. Pemilik toko yang mengembalikan uangnya dan mencatatnya.</p>}
          <p className="text-muted-foreground">{paymentLabel[o.paymentMethod]}{o.payment?.sellerAccount ? " · akun AutoLaris toko" : ""}</p>
          {o.payment && (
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
          )}
          {o.paidAt && <p className="text-muted-foreground">{cod ? "Dibayar pembeli ke kurir" : "Dikonfirmasi dibayar"} {tanggal(o.paidAt)}</p>}
          {payouts.length > 0 && (
            <ul className="grid gap-1 text-muted-foreground" aria-label="Catatan pencairan COD" data-testid="order-cod-payouts">
              {payouts.map((p, i) => <li key={i} className="wrap-anywhere">{p.receivedOn ? `Sudah cair ${tanggalIso(p.receivedOn)}${p.courierRef ? `, ref ${p.courierRef}` : ""}` : `Catatan cair dibatalkan ${tanggal(p.createdAt)}: ${p.reason}`}</li>)}
            </ul>
          )}
          {o.confirmedAt && <p className="text-muted-foreground">Pesanan COD dikonfirmasi {tanggal(o.confirmedAt)}</p>}
          {o.paymentMethod === "cod" && !o.paidAt && o.status === "completed" && (
            <p className="text-muted-foreground">{money ? "Uangnya dibayar Mengantar ke akun toko." : "Uangnya masih di Dana dalam Proses."}</p>
          )}
        </ConsoleSection>
        <ConsoleSection id="bill" title="Rincian biaya" className="gap-3">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{rupiah(o.subtotal)}</dd>
          {o.goodsDiscount > 0 && <><dt>Diskon barang (dibiayai toko)</dt><dd className="text-right" data-testid="order-goods-discount">−{rupiah(o.goodsDiscount)}</dd></>}
          {o.hasPhysical && (
            <><dt>Ongkir{o.shippingDiscount > 0 && <span className="font-normal text-muted-foreground"> (diskon ongkir dibiayai toko {rupiah(o.shippingDiscount)})</span>}</dt><dd className="text-right">{rupiah(o.shippingFee)}</dd></>
          )}
          {/* A fee the buyer bears is part of the bill; one the store bears stands under it. */}
          {fee && buyerPaysFee && <FeeRow {...fee} />}
          {money ? (
            <><dt className="font-semibold">{o.paymentMethod === "cod" ? "Ditagih kurir ke pembeli" : "Tagihan ke pembeli"}</dt><dd className="text-right font-semibold" data-testid="order-bill">{rupiah(money.billIdr)}</dd></>
          ) : (
            <><dt className="font-semibold">Total</dt><dd className="text-right font-semibold" data-testid="order-total">{rupiah(o.total)}</dd></>
          )}
          {bank && bank.uniqueCode > 0 && (
            <>
              <dt>Kode unik <span className="text-muted-foreground">(di luar penjualan)</span></dt><dd className="text-right" data-testid="order-unique-code">{rupiah(bank.uniqueCode)}</dd>
              <dt>Jumlah transfer</dt><dd className="text-right" data-testid="order-transfer">{rupiah(bank.transferIdr)}</dd>
            </>
          )}
          {fee && !buyerPaysFee && <FeeRow {...fee} />}
          {/* What stays with the store, by the rule of the income report; nothing is an amount before the money came in. */}
          {income && (income.paidAt ? (
            <>
              {passedOn > 0 && <FeeRow label={passedOnLabel} value={passedOn} testId="order-net-shipping" />}
              {income.refundedIdr > 0 && <FeeRow label="Refund" value={income.refundedIdr} testId="order-net-refund" />}
              <dt className="font-semibold">Bersih untuk toko</dt><dd className="text-right font-semibold" data-testid="order-net">{rupiah(income.netIdr)}</dd>
              {income.marginIdr !== null ? (
                <><dt>Margin</dt><dd className="text-right" data-testid="order-margin">{income.marginIdr < 0 && "−"}{rupiah(Math.abs(income.marginIdr))}</dd></>
              ) : income.uncostedLines > 0 && income.uncostedLines < o.lines.length && income.orderStatus !== "cancelled" && income.orderStatus !== "returned" && (
                <><dt>Margin</dt><dd className="text-right text-muted-foreground" data-testid="order-margin">{angka(income.uncostedLines)} barang tanpa harga modal</dd></>
              )}
            </>
          ) : (
            <><dt>Bersih untuk toko</dt><dd className="text-right text-muted-foreground" data-testid="order-net">{income.orderStatus === "cancelled" || income.orderStatus === "returned" ? "Tidak ada uang masuk" : "Belum diterima"}</dd></>
          ))}
        </dl>
        </ConsoleSection>
        {o.hasPhysical && (
          <div className="px-4 sm:col-span-full sm:px-6">
            <Disclosure title="Detail teknis">
              <dl className="grid gap-2 [&_dd]:break-words [&_dt]:text-xs [&_dt]:text-muted-foreground">
                <div><dt>Layanan kurir</dt><dd>{o.courier} <span className="font-mono text-xs">{o.courierCode}</span> · {o.weightKg} kg</dd></div>
                <div><dt>Akun kurir</dt><dd data-testid="order-shipping-account">{ownAccount ? "Akun Mengantar: milik toko" : `Akun Bukalaris Kirim: ${o.shippingAccountKind === "partner_managed" ? "Akun khusus toko" : "Akun induk Bukalaris Kirim"}`}</dd></div>
                {shipmentRow?.providerOrderId && <div><dt>{ownAccount ? "ID order Mengantar" : "Order Bukalaris Kirim"}</dt><dd className="font-mono">{shipmentRow.providerOrderId}</dd></div>}
                {shipmentRow?.lastTrackedAt && <div><dt>Status kurir dibaca</dt><dd>{tanggal(shipmentRow.lastTrackedAt)}</dd></div>}
              </dl>
              {ownAccount && shipmentRow?.providerFiguresAt && Object.keys(shipmentRow.providerFigures).length > 0 && (
                <div className="grid gap-1.5" data-testid="parcel-figures">
                  <p className="text-sm font-medium">Angka dari akun Mengantar toko</p>
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
                    {(Object.entries(shipmentRow.providerFigures) as [string, number][]).map(([field, value]) => (
                      <div key={field} className="contents">
                        <dt className="min-w-0 break-words text-muted-foreground">{FIGURE_LABEL[field] ?? field}</dt>
                        <dd className="text-right tabular-nums">{rupiah(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-muted-foreground">Dibaca {tanggal(shipmentRow.providerFiguresAt)}, tidak dicocokkan oleh Bukalaris.</p>
                </div>
              )}
              {statusHistory.length > 0 && parcelEvents.some((e) => e.raw) && (
                <Timeline label="Semua kejadian di kurir" data-testid="shipment-timeline" items={parcelEvents.filter((e) => e.raw).map((e, i) => ({ key: String(i), at: e.at, text: e.text }))} />
              )}
            </Disclosure>
          </div>
        )}
      </div>

      <div className="grid min-w-0 gap-4 sm:gap-6">
      {!bankOpen && bankSection}
      {o.hasDigital && digitalGrants.length > 0 && (
        <ConsoleSection id="akses-digital" title={<>Akses digital pesanan</>} className="text-sm" data-testid="seller-digital-grants">
          <ul className="divide-y">
            {digitalGrants.map((g) => {
              const expired = g.expiresAt !== null && g.expiresAt <= new Date();
              const tone = g.state === "revoked" ? "destructive" : expired ? "warning" : "success";
              const stateText = g.state === "revoked" ? "Dicabut" : expired ? "Kedaluwarsa" : "Aktif";
              return (
                <li key={g.id} className="grid gap-2.5 py-3" data-testid={`grant-${g.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{g.productTitle} · {g.variantTitle}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {g.isTest && <StatusBadge label="Uji coba" tone="secondary" />}
                      {g.state === "active" && fulfil ? (
                        <RowMenu
                          label={`Ubah akses ${g.productTitle} · ${g.variantTitle}: ${stateText}`}
                          status={<StatusBadge label={stateText} tone={tone} data-testid={`grant-state-${g.id}`} />}
                          items={[
                            { label: "Perpanjang akses", icon: <CalendarPlusIcon />, href: `${self}${self.includes("?") ? "&" : "?"}panel=akses-${g.id}` },
                            { label: "Cabut akses", icon: <BanIcon />, action: revokeDigitalGrantAction.bind(null, o.id, g.id), danger: true, separated: true, confirm: { title: `Cabut akses ${g.productTitle}?`, message: "Tautan hilang dari halaman pembeli, tapi izin filenya tetap kamu atur sendiri.", ask: { name: "reason", label: "Alasan pencabutan", placeholder: "mis. permintaan refund" } } },
                          ]}
                        />
                      ) : (
                        <StatusBadge label={stateText} tone={tone} data-testid={`grant-state-${g.id}`} />
                      )}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Diberikan {tanggal(g.grantedAt)} · Berlaku hingga: {g.expiresAt ? tanggal(g.expiresAt) : "Tanpa batas waktu"}
                  </p>
                  {g.state === "revoked" && g.revokedReason && (
                    <p className="text-xs text-destructive">Alasan pencabutan: {g.revokedReason}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </ConsoleSection>
      )}

      {money && ((canRefund && refundLeft > 0) || money.refunds.length > 0) && (
        <ConsoleSection
          id="money"
          title="Refund"
          className="text-sm"
          data-testid="order-money"
          action={canRefund && refundLeft > 0 && (
            <SidePanel name="refund" title="Catat refund" triggerVariant="outline" triggerSize="sm" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Catat refund</>}>
              <KeepForm action={recordRefundAction.bind(null, o.id)} className={keepPanelClass} aria-label="Catat refund">
                <PanelBody>
                  <p className="text-muted-foreground">
                    Catat uang yang sudah kamu kembalikan sendiri; Bukalaris tidak mengirim refund. Sisa yang bisa dicatat: <strong className="font-medium text-foreground tabular-nums">{rupiah(refundLeft)}</strong>.
                  </p>
                  <div className="grid gap-1.5">
                    <Label htmlFor="refundAmount">Jumlah refund (Rp)</Label>
                    <Input id="refundAmount" name="amountIdr" inputMode="numeric" pattern="[0-9.]+" required autoComplete="off" className="tabular-nums" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="refundedOn">Tanggal refund</Label>
                    <Input id="refundedOn" name="refundedOn" type="date" required max={todayWib} defaultValue={todayWib} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="refundMethod">Cara refund</Label>
                    <NativeSelect id="refundMethod" name="method" defaultValue="bank_transfer">
                      {SELLER_REFUND_METHODS.filter((m) => hasGateway || o.payment?.sellerAccount || m !== "autolaris").map((m) => <option key={m} value={m}>{SELLER_REFUND_METHOD_LABEL[m]}</option>)}
                    </NativeSelect>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="refundReference">Referensi transfer <span className="font-normal text-muted-foreground">(opsional)</span></Label>
                    <Input id="refundReference" name="reference" maxLength={120} autoComplete="off" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="refundReason">Alasan</Label>
                    <Input id="refundReason" name="reason" required minLength={5} maxLength={500} placeholder="mis. Barang habis, uang dikembalikan penuh" />
                  </div>
                  {o.buyerEmail && <p className="text-xs text-muted-foreground">Pembeli langsung menerima email refund ini, tanpa alasan dan referensinya.</p>}
                </PanelBody>
                <PanelFooter>
                  <SubmitButton pendingText="Mencatat…">Catat refund</SubmitButton>
                </PanelFooter>
              </KeepForm>
            </SidePanel>
          )}
        >
          <p className="text-muted-foreground">
            Dibayar langsung ke {o.paymentMethod === "cod" ? "akun Mengantar" : o.paymentMethod === "bank_transfer" ? "rekening bank" : "akun AutoLaris"} milik toko. Refund kamu bayar sendiri, lalu dicatat di sini.
          </p>
          {money.refundedIdr > 0 && (
            <dl className="flex justify-between gap-4 tabular-nums">
              <dt>Refund tercatat</dt>
              <dd data-testid="order-refunded">−{rupiah(money.refundedIdr)}</dd>
            </dl>
          )}
          {money.refunds.length > 0 && (
            <ol className="divide-y" aria-label="Refund tercatat" data-testid="order-refunds">
              {money.refunds.map((r) => (
                <li key={r.id} className="grid gap-0.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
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
        </ConsoleSection>
      )}

      <ConsoleSection id="history" title="Riwayat">
        <Timeline label="Riwayat pesanan" items={story} data-testid="order-timeline" />
        {mails.some((m) => m.status === "accepted") && <p className="text-xs text-muted-foreground">Diterima server email belum tentu sampai di kotak masuk pembeli.</p>}
      </ConsoleSection>
      </div>
      </div>

      {extending && (
        <SidePanel name={`akses-${extending.id}`} title={`Perpanjang akses ${extending.productTitle}`}>
          <KeepForm key={extending.id} action={extendDigitalGrantAction.bind(null, o.id, extending.id)} className={panelFormClass} aria-label={`Perpanjang akses ${extending.productTitle}`}>
            <PanelBody>
              <div className="grid gap-1.5">
                <Label htmlFor={`grant-days-${extending.id}`}>Tambah hari (kosong = tanpa batas)</Label>
                <Input id={`grant-days-${extending.id}`} name="days" type="number" min={1} max={3650} placeholder="mis. 30" className="tabular-nums" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`grant-ext-reason-${extending.id}`}>Alasan perpanjangan</Label>
                <Input id={`grant-ext-reason-${extending.id}`} name="reason" required minLength={5} maxLength={500} placeholder="mis. permintaan pembeli" />
              </div>
            </PanelBody>
            <PanelFooter>
              <SubmitButton>Perpanjang akses</SubmitButton>
            </PanelFooter>
          </KeepForm>
        </SidePanel>
      )}
    </section>
    {bar && (
      <div role="region" aria-label={step ? "Langkah berikutnya" : "Hubungi pembeli"} data-testid="order-step-bar" data-step-bar className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mt-4 flex gap-2 rounded-xl bg-popover p-2 shadow-xl ring-1 ring-foreground/10 sm:hidden print:hidden">
        <a href={`tel:${o.buyerPhone}`} aria-label="Telepon pembeli" className={contact}><PhoneIcon aria-hidden />{!step && "Telepon"}</a>
        {chat && <a href={chat} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp pembeli" className={contact}><MessageCircleIcon aria-hidden />{!step && "WhatsApp"}</a>}
        {stepForm("min-w-0 flex-1")}
      </div>
    )}
    </>
  );
}
