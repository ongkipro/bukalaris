import { OlderPager } from "@/components/pager";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { OrderStatusBadge } from "@/components/status-badge";
import { SortMenu } from "@/components/sort-menu";
import { SubmitButton } from "@/components/submit-button";
import { Thumb } from "@/components/thumb";
import { ViewSwitch } from "@/components/view-switch";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, hariLabel, jam, rupiah, tanggal } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { orderStatusLabel, paymentShortLabel } from "@/lib/status";
import { allowedActions, BATCH_MAX, buyerChats, can, codRisks, coverImages, LATE_HOURS, listOrders, ORDER_STATUSES, ORDER_LIST_MAX, ORDER_SEARCH_MAX, ORDERS_CSV_MAX_ROWS, orderCouriers, orderFulfilment, orderPaymentMethods, orderStatusCounts, orderTotals, pastedNumbers, SHIPMENT_STATUS_LABEL, VERY_LATE_HOURS, type BulkStep, type OrderFulfilment, type OrderStatus, type RiskReason } from "@bukalaris/db";
import { BanIcon, CheckIcon, ChevronRightIcon, ClockAlertIcon, CreditCardIcon, DownloadIcon, FileTextIcon, ListChecksIcon, ListFilterIcon, MessageCircleIcon, PackageIcon, PauseIcon, PrinterIcon, ReceiptIcon, Undo2Icon, StickyNoteIcon, TicketPercentIcon, TruckIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { SOURCE_LABEL } from "../analytics/labels";
import { listOrderAction, type ListOrderAction } from "./actions";
import { Age, ageOf } from "./age";
import { BoardDrag } from "./board-drag";
import { courierFilter, OwnDays, periodFilter } from "./filters";
import { jobsOf, stopOf, LABEL_SIZES } from "./jobs";
import { OrderPicks } from "./order-picks";
import { PickupChoice } from "./pickup-choice";
import { cityOf, parseId, shipmentTone, shortArea } from "./status";
import { LIST, narrowingOf, orderHref, queryOf, viewOf, type Narrowing } from "./narrowing";
import { CANCEL_REASONS, REJECT_REASONS } from "./reasons";
import { BOARD_ENDS, BOARD_WORK, ORDER_TABS } from "./tabs";

export const metadata = { title: "Pesanan — Bukalaris" };

/** Where the money stands, apart from the step of the order: a delivered COD order was collected by the courier, which does not make it the store's yet. */
function paymentNote(method: keyof typeof paymentShortLabel, status: OrderStatus): ReactNode {
  // Between the phone cards and the wide table the name needs the width, and the status beside it says the same; on a phone that is so for an unpaid transfer.
  if (method !== "cod" && status === "awaiting_payment") return <>{paymentShortLabel[method]}<span className="max-xl:hidden"> · belum dibayar</span></>;
  const at = method === "cod"
    ? status === "cancelled" || status === "returned" ? "tidak ditagih" : status === "completed" ? "ditagih kurir" : "bayar saat terima"
    : status === "cancelled" ? "" : "sudah dibayar";
  return <>{paymentShortLabel[method]}{at && <span className="max-xl:hidden"> · {at}</span>}</>;
}
/** The one thing to know before the next step: a COD risk in two words (all reasons stand on the order), that a transfer can be checked now, or that the buyer still gets money back. */
function Mark({ method, risks, proof, refund = false }: { method: keyof typeof paymentShortLabel; risks: readonly RiskReason[] | undefined; proof: boolean; refund?: boolean }) {
  if (risks?.length) return <span className="font-medium text-warning" title={risks.map((r) => r.message).join(" ")} data-testid="order-risk">{paymentShortLabel[method]} · <span className="sr-only">risiko: </span>{risks[0]!.short}{risks.length > 1 && ` +${risks.length - 1}`}</span>;
  if (refund) return <span className="font-medium text-warning" data-testid="refund-owed">Perlu refund</span>;
  return proof ? <span className="font-medium text-success" data-testid="order-proof">Bukti masuk</span> : null;
}
/** The orders of a page that can have a risk mark. */
const waitingCod = (orders: readonly { id: number; status: OrderStatus; paymentMethod: string }[]) => orders.filter((o) => o.paymentMethod === "cod" && (o.status === "awaiting_confirmation" || o.status === "on_hold")).map((o) => o.id);
/** The result of a step taken in this list. */
const SAVED: Record<ListOrderAction, string> = { confirm: "dikonfirmasi", process: "mulai diproses", hold: "ditahan", reject: "ditolak", cancel: "dibatalkan" };
function savedText(saved: unknown): string | undefined {
  const [, action, id] = /^([a-z]+)-(\d{1,15})$/.exec(typeof saved === "string" ? saved : "") ?? [];
  return action && action in SAVED ? `Pesanan #${id} ${SAVED[action as ListOrderAction]}.` : undefined;
}

const ChatOrderLink = () => <Link href="/seller/orders/new" aria-label="Catat pesanan chat" className={buttonVariants({ variant: "outline", className: "max-sm:h-11" })}>Catat pesanan<span className="max-sm:hidden"> chat</span></Link>;

export default async function OrdersPage({ searchParams }: PageProps<"/seller/orders">) {
  const sp = await searchParams;
  const asked = narrowingOf(sp);
  const { status, tab, narrowing, sort, pickDays } = asked;
  const { q } = narrowing;
  const cursor = typeof sp.cursor === "string" ? parseId(sp.cursor) : NaN;
  const paged = Number.isSafeInteger(cursor);
  const scope = await sellerScope();
  if (sp.view === "board") return <OrderBoard scope={scope} asked={asked} error={sp.error} saved={sp.saved} />;
  const [{ orders, nextCursor }, counts, couriers, methods, sum] = await Promise.all([
    listOrders(scope, { status: status ?? tab.statuses, ...narrowing, sort, cursor: paged ? cursor : undefined }),
    orderStatusCounts(scope, narrowing),
    orderCouriers(scope),
    orderPaymentMethods(scope),
    narrowing.period ? orderTotals(scope, { ...narrowing, status: status ?? tab.statuses, period: narrowing.period }) : null,
  ]);
  const [risks, fulfilment, chats, covers] = await Promise.all([codRisks(scope, waitingCod(orders)), orderFulfilment(scope, orders.map((o) => o.id)), buyerChats(scope, orders.map((o) => o.id)), coverImages(scope, orders.flatMap((o) => o.firstItem?.productId ?? []))]);
  const fulfil = can(scope, "orders.fulfill");
  const pay = can(scope, "finance.confirm_payment");
  /** A row is ticked for a parcel (booking, slip) or for a step several orders can take at once. */
  const parcel = (id: number) => fulfil && !!fulfilment.get(id)?.selectable;
  const stepOf = (o: (typeof orders)[number]) => (fulfil ? quickStep(o.status, allowedActions(o.status, o.hasPhysical)) : undefined);
  const jobs = (o: (typeof orders)[number]) => (fulfil ? jobsOf(o.status, fulfilment.get(o.id), stepOf(o), stopOf(o)) : []);
  const picks = orders.some((o) => jobs(o).length > 0);
  const handOver = [...new Set(orders.flatMap((o) => (parcel(o.id) && fulfilment.get(o.id)!.handOverCourier) || []))];
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const leadId = leadOrderId(orders, fulfil, pay);
  const filtered = Object.values(narrowing).some(Boolean);
  const narrowed = !!(filtered || tab.value || status);

  const view = viewOf(asked);
  const href = (over: Record<string, string | number | undefined> = {}) => {
    const query = queryOf({ ...view, ...over });
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const here = href({ cursor: paged ? cursor : undefined });
  const listed = (status ? [status] : tab.statuses.length ? tab.statuses : ORDER_STATUSES).reduce((n, s) => n + counts[s], 0);
  const slips = orders.filter((o) => parcel(o.id)).map((o) => o.id);
  const days: { label: string; orders: typeof orders }[] = [];
  // Transfers that can be checked come first in the unpaid tab, whatever their day.
  const proofsApart = tab.value === "belum-bayar" && !narrowing.bukti;
  for (const o of orders) {
    const label = proofsApart && o.proofWaiting ? "Bukti masuk" : hariLabel(o.createdAt);
    if (days.at(-1)?.label === label) days.at(-1)!.orders.push(o);
    else days.push({ label, orders: [o] });
  }

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 sm:gap-6">
      <PageHeader
        title="Pesanan"
        action={fulfil && <ChatOrderLink />}
        more={[
          csvItem(scope, listed, queryOf(view)),
          slipsItem(slips),
        ]}
      />
      <Notice error={sp.error} saved={savedText(sp.saved) && "1"} savedText={savedText(sp.saved)} />
      {(total > 0 || narrowed) && (
        <div className="grid grid-cols-1 gap-3 sm:gap-4">
          {/* The work is the primary axis of the queue (UI-7), so it is a URL-addressable strip, not a dropdown. */}
          <FilterTabs label="Filter status" current={tab.value} items={ORDER_TABS.map((t) => ({ value: t.value, label: t.label, href: href({ tab: t.value, status: undefined }), count: t.statuses.length ? t.statuses.reduce((n, s) => n + counts[s], 0) : total }))} />
          <ListToolbar
            key={`${tab.value}:${status}`}
            action={LIST}
            keep={{ tab: tab.value, sort }}
            search={{ value: q, ...SEARCH }}
            found={{ count: listed, noun: "pesanan" }}
            filters={[
              ...(tab.statuses.length > 1 ? [{ name: "status", label: "Tahap", icon: <ListChecksIcon />, value: status ?? "", options: tab.statuses.map((s) => ({ value: s, label: orderStatusLabel[s], count: counts[s] })) }] : []),
              ...filtersOf(narrowing, pickDays, couriers, methods, tab.value === "belum-bayar"),
            ]}
          >
            <OwnDays action={LIST} period={narrowing.period} pickDays={pickDays} bad={asked.badDays} keep={{ ...view, period: undefined }} />
            <SortMenu value={sort ?? ""} options={[{ value: "", label: "Terbaru dulu", href: href({ sort: undefined }) }, { value: "oldest", label: "Terlama dulu", href: href({ sort: "oldest" }) }]} />
            <Views current="list" narrowing={narrowing} />
          </ListToolbar>
          <TooMany q={q} />
        </div>
      )}
      {orders.length === 0 ? (
        narrowed ? (
          !filtered && !status && total > 0 && (tab.value === "konfirmasi" || tab.value === "belum-bayar" || tab.value === "perlu-dikirim") ? (
            <EmptyState
              kind="done"
              title={
                tab.value === "konfirmasi"
                  ? "Tidak ada pesanan yang perlu dikonfirmasi"
                  : tab.value === "belum-bayar"
                    ? "Tidak ada pesanan yang belum dibayar"
                    : "Tidak ada pesanan yang perlu dikirim"
              }
              action={<Link href={LIST} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Lihat semua pesanan</Link>}
            />
          ) : (
            <EmptyState filtered title={q ? `Tidak ada pesanan yang cocok dengan “${q.length > 60 ? `${q.slice(0, 60)}…` : q}”` : filtered ? "Tidak ada pesanan dengan filter ini" : `Tidak ada pesanan berstatus “${status ? orderStatusLabel[status] : tab.label}”`} action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua pesanan</Link>}>
              {q ? "Coba nomor pesanan, nama, nomor HP, resi, SKU, atau nama produk." : undefined}
            </EmptyState>
          )
        ) : (
          <EmptyState pose="packing" title="Belum ada pesanan">Bagikan link tokomu, pesanan pertama langsung muncul di sini.</EmptyState>
        )
      ) : (
        <OrderPicks key={here} max={BATCH_MAX} labelFormats={LABEL_SIZES} handOver={handOver.length > 0 && <PickupChoice couriers={handOver} />}>
          <Table cards stickyHeader className="sm:max-2xl:[&_:is(td,th):not(:first-child,:last-child)]:px-2">
            <caption className="sr-only">Daftar pesanan</caption>
            <TableHeader>
              <TableRow>
                {picks && <TableHead className="w-8 pr-0"><Checkbox data-row-pick="all" aria-label="Pilih semua pesanan di halaman ini" className="align-middle" /></TableHead>}
                <TableHead className="w-full min-w-40">Pesanan</TableHead>
                <TableHead className="max-xl:hidden">Pembeli</TableHead>
                <TableHead className="max-[90rem]:hidden">Kurir</TableHead>
                <TableHead numeric>Tagihan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Langkah berikutnya</span></TableHead>
                <TableHead><span className="sr-only">Tindakan lain</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map((d, i) => {
                // A day that goes on over the page's edge has no number: it would count only what stands here.
                const whole = !(paged && i === 0) && !(nextCursor && i === days.length - 1);
                return (
                  <Fragment key={d.label}>
                    <tr className="max-sm:py-0!">
                      <th scope="rowgroup" colSpan={picks ? 8 : 7} data-day-head className="px-3 pt-4 pb-1 text-left text-xs font-medium text-muted-foreground max-sm:block max-sm:pt-3">
                        {d.label}{whole && <span className="font-normal tabular-nums"> · {angka(d.orders.length)} pesanan</span>}
                      </th>
                    </tr>
                    {d.orders.map((o) => {
                      const f = fulfilment.get(o.id);
                      const item = o.firstItem;
                      const actions = allowedActions(o.status, o.hasPhysical);
                      const resi = f?.trackingNumber ?? o.trackingNumber;
                      const coded = o.uniqueCode > 0 && o.status === "awaiting_payment";
                      const own = jobs(o);
                      const next = fulfil && nextStep({ id: o.id, status: o.status, actions, back: here, leadId, transfer: pay && o.paymentMethod === "bank_transfer", bookable: own.includes("book") });
                      return (
                        <TableRow key={o.id} href={orderHref(o.id, here)} data-testid="order-row">
                          {picks && (
                            <TableCell place="tick" className="pr-0">
                              {own.length > 0 && <label className="-m-2 inline-flex p-2 align-middle max-sm:-m-3 max-sm:p-3"><Checkbox data-row-pick="" data-step={own.join(" ")} value={o.id} aria-label={`Pilih pesanan #${o.id}`} /></label>}
                            </TableCell>
                          )}
                          <TableCell place="name">
                            <div className="flex items-center gap-3 sm:w-0 sm:min-w-full">
                              <Thumb seed={item?.productId} src={item && coverThumb(item.productId, covers.get(item.productId))} className="max-xl:hidden" />
                              <div className="grid min-w-0 gap-0.5">
                                <Link href={orderHref(o.id, here)} title={item?.title} className="truncate font-medium underline-offset-4 hover:underline"><span className="font-normal text-muted-foreground tabular-nums">#{o.id}</span> {item?.title}</Link>
                                <span className="truncate text-xs text-muted-foreground">
                                  {o.hasNote && <span title="Ada catatan toko" data-testid="order-has-note"><StickyNoteIcon aria-hidden className="mr-1 inline size-3.5 align-text-bottom" /><span className="sr-only">Ada catatan toko · </span></span>}
                                  <span className="xl:hidden">
                                    {o.buyerName}
                                    {o.destination && <span className={resi ? "sm:hidden" : undefined}> · {cityOf(o.destination)}</span>}
                                    {/* On a phone the courier has a line of its own where no step stands. */}
                                    {o.courier && <span className={next ? undefined : "max-sm:hidden"}> · {o.courier}{resi && ` ${resi}`}</span>}
                                  </span>
                                  <span className="max-xl:hidden">
                                    {item && <>{item.variant} × {item.quantity}{o.lineCount > 1 && ` +${o.lineCount - 1} lagi`} · </>}
                                    <time dateTime={o.createdAt.toISOString()} title={tanggal(o.createdAt)}>{proofsApart && o.proofWaiting ? tanggal(o.createdAt) : jam(o.createdAt)}</time>
                                  </span>
                                  {o.testOrder && " · Pesanan uji"}
                                </span>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="max-xl:hidden">
                            <span className="block max-w-36 truncate 2xl:max-w-44" title={o.buyerName}>{o.buyerName}</span>
                            {o.destination && <span className="block max-w-36 truncate text-xs text-muted-foreground 2xl:max-w-44" title={o.destination}>{shortArea(o.destination)}</span>}
                          </TableCell>
                          <TableCell place={next || !(o.courier || resi) ? undefined : "fact"} className="max-sm:text-xs max-sm:text-muted-foreground sm:max-[90rem]:hidden">
                            {o.courier && <span className="max-w-36 truncate sm:block">{o.courier}</span>}{" "}
                            {resi && <span className="max-w-36 truncate font-mono text-xs text-muted-foreground sm:block" title={resi} data-testid="booking-waybill">{resi}</span>}
                          </TableCell>
                          <TableCell numeric place="amount" className="max-sm:pl-0!">
                            <span className="block font-medium">{rupiah(o.billIdr)}</span>
                            <span className="block text-xs text-muted-foreground max-sm:ml-auto max-sm:max-w-36 max-sm:whitespace-normal">{Mark({ method: o.paymentMethod, risks: risks.get(o.id), proof: o.proofWaiting, refund: o.refundOwed }) ?? (coded ? null : paymentNote(o.paymentMethod, o.status))}</span>
                            {coded && <span className="block text-xs text-muted-foreground" data-testid="order-transfer"><span className="max-sm:hidden">Transfer {rupiah(o.billIdr + o.uniqueCode)}</span><span className="sm:hidden">+ kode {o.uniqueCode}</span></span>}
                          </TableCell>
                          <TableCell place="state">
                            <span className="grid justify-items-start gap-0.5">
                              {fulfil ? <StatusMenu id={o.id} status={o.status} hasPhysical={o.hasPhysical} back={here} bookable={own.includes("book")} /> : <OrderStatusBadge status={o.status} />}
                              {o.replacedBy ? <span className="text-xs text-muted-foreground" data-testid="order-replaced">Diganti #{o.replacedBy}</span> : <Standing order={o} f={f} back={here} />}
                            </span>
                          </TableCell>
                          <TableCell place="step" className="text-right">
                            {next}
                          </TableCell>
                          <TableCell place="menu" className="pl-0 text-right">
                            <RowMenu
                              label={`Aksi lain untuk pesanan #${o.id}`}
                              items={[
                                own.includes("labels") && { label: "Label kurir", icon: <FileTextIcon />, href: orderHref(o.id, here, "label") },
                                f?.selectable && { label: "Cetak slip", icon: <PrinterIcon />, href: `${LIST}/print?ids=${o.id}` },
                                chats.has(o.id) && { label: o.status === "awaiting_payment" && o.paymentMethod === "bank_transfer" && o.billIdr > 0 && !o.proofWaiting ? "Ingatkan bayar" : "WhatsApp", icon: <MessageCircleIcon />, href: chats.get(o.id)!, external: true },
                                ...(fulfil ? refusals(o.id, o.status, here, o.hasPhysical) : []),
                              ]}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </Fragment>
                );
              })}
            </TableBody>
            {sum && (
              <TableFooter className="bg-transparent max-sm:block" data-testid="orders-sum">
                <TableRow className="hover:bg-transparent max-sm:flex max-sm:items-baseline max-sm:justify-between">
                  {picks && <TableCell className="max-sm:hidden" />}
                  <TableCell className="whitespace-normal">Total filter ini <span className="font-normal text-muted-foreground">· {angka(sum.orders)} pesanan</span></TableCell>
                  <TableCell className="max-xl:hidden" />
                  <TableCell className="max-[90rem]:hidden" />
                  <TableCell numeric className="font-semibold">{rupiah(sum.billIdr)}</TableCell>
                  <TableCell colSpan={3} className="max-sm:hidden" />
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </OrderPicks>
      )}
      <OlderPager newest={paged ? href() : undefined} older={nextCursor ? href({ cursor: nextCursor }) : undefined} noun="pesanan" {...(sort && { labels: ["Kembali ke terlama", "Pesanan lebih baru"] as const })} />
    </section>
  );
}

/** The single first actionable order in the list or board: only its button takes the action colour, so a page never shows a column of filled buttons (ADMIN-UI §1.5). */
function leadOrderId(orders: readonly { id: number; status: OrderStatus; paymentMethod: string; proofWaiting: boolean }[], fulfil: boolean, pay: boolean): number | undefined {
  if (!fulfil) return undefined;
  for (const s of ["awaiting_confirmation", "placed", "processing"] as const) {
    const first = orders.find((o) => o.status === s);
    if (first) return first.id;
  }
  return pay ? orders.find((o) => o.status === "awaiting_payment" && o.paymentMethod === "bank_transfer" && o.proofWaiting)?.id : undefined;
}

/** The step an order takes without anything to fill in, as a button in its row and for several ticked rows at once. A held order is looked at first. */
const quickStep = (status: OrderStatus, actions: readonly string[]): BulkStep | undefined => (status === "awaiting_confirmation" ? "confirm" : actions.includes("process") ? "process" : undefined);

/** Export and slips stand in "Lainnya" of the list and of the board. */
const csvItem = (scope: Awaited<ReturnType<typeof sellerScope>>, rows: number, query: URLSearchParams) =>
  can(scope, "privacy.manage") && rows > 0 && { label: "Unduh CSV", icon: <DownloadIcon />, href: `${LIST}/export?${query}`, external: true, note: rows > ORDERS_CSV_MAX_ROWS && `Hanya ${angka(ORDERS_CSV_MAX_ROWS)} pesanan terbaru` };
const slipsItem = (ids: readonly number[]) =>
  ids.length > 0 && ids.length <= BATCH_MAX && { label: `Cetak ${ids.length} slip`, icon: <PrinterIcon />, href: `${LIST}/print?ids=${ids.join(",")}`, note: "Paket di halaman ini" };

/** The one most likely step. Confirming and starting to process need nothing else, so they happen here; the rest opens the order at its actions. */
function nextStep({ id, status, actions, back, leadId, transfer = false, bookable = false }: { id: number; status: OrderStatus; actions: readonly string[]; back: string; leadId: number | undefined; /** A bank transfer that this member may confirm. */ transfer?: boolean; /** Opens the in-place booking sheet on the list. */ bookable?: boolean }) {
  const variant = id === leadId ? "default" : "outline";
  const sr = <span className="sr-only"> pesanan #{id}</span>;
  const step = quickStep(status, actions);
  if (step)
    return (
      <form action={listOrderAction.bind(null, id, step, back)}>
        <CsrfField />
        <SubmitButton size="sm" variant={variant} pendingText="Menyimpan…" className="max-sm:h-11 xl:min-w-24">
          {step === "confirm" ? "Konfirmasi" : "Proses"}{sr}
        </SubmitButton>
      </form>
    );
  const label = status === "processing" ? "Kirim" : status === "on_hold" ? "Tinjau" : status === "awaiting_payment" && transfer ? "Cek transfer" : null;
  if (!label) return null;
  return (
    <Link href={orderHref(id, back, "actions")} data-row-book={label === "Kirim" && bookable ? id : undefined} className={buttonVariants({ variant, size: "sm", className: "max-sm:h-11 xl:min-w-24" })}>
      {label}{sr}
    </Link>
  );
}

/** Stopping an order asks why, in the same place; the reason is kept in the order's history. */
function refusals(id: number, status: OrderStatus, back: string, hasPhysical: boolean) {
  const closed = hasPhysical ? "Stok kembali, pesanan ditutup" : "Pesanan ditutup";
  const step = (action: ListOrderAction, label: string, icon: React.ReactNode, note: string, title: string, message: string, ask: string, placeholder: string, choices?: readonly string[]) =>
    ({ label, icon, note, action: listOrderAction.bind(null, id, action, back), danger: action !== "hold", separated: action !== "reject", confirm: { title, message, label, ask: { name: "reason", label: ask, placeholder, choices } } });
  return allowedActions(status).flatMap((a) =>
    a === "hold" ? [step(a, "Tahan pesanan", <PauseIcon key="i" />, "Belum dikirim, stok tetap disimpan", `Tahan pesanan #${id}?`, "Pesanan tidak dikirim dulu. Bisa dikonfirmasi atau ditolak nanti.", "Alasan penahanan", "mis. Nomor HP belum bisa dihubungi")]
    : a === "reject" ? [step(a, "Tolak pesanan", <BanIcon key="i" />, closed, `Tolak pesanan #${id}?`, `${closed}. Tidak bisa dibuka lagi.`, "Alasan penolakan", "Tercatat di riwayat pesanan", REJECT_REASONS)]
    : a === "cancel" ? [step(a, "Batalkan pesanan", <BanIcon key="i" />, closed, `Batalkan pesanan #${id}?`, `${closed}. Tidak bisa dibuka lagi.`, "Alasan pembatalan", "Tercatat di riwayat pesanan", CANCEL_REASONS)]
    : []);
}

/** Under the status: a booking that runs or failed, as a link to the parcel (why is told there), and how long the order waits; beside a booking only when that is too long. */
function Standing({ order, f, back }: { order: { id: number } & Parameters<typeof ageOf>[0]; f: OrderFulfilment | undefined; back: string }) {
  const open = f?.selectable && f.shipmentStatus && f.shipmentStatus !== "booked" && f.shipmentStatus !== "in_transit" ? f.shipmentStatus : null;
  if (!open) return <Age of={order} />;
  const label = SHIPMENT_STATUS_LABEL[open];
  return (
    <>
      <Link href={orderHref(order.id, back, "shipment")} data-testid="booking-state" className={`inline-flex min-h-6 items-center text-xs underline-offset-4 hover:underline ${shipmentTone[open] === "destructive" ? "text-destructive" : "text-warning"}`}>
        {f!.ownAccount ? label.replaceAll("Bukalaris Kirim", "Mengantar") : label}
      </Link>
      {!!ageOf(order)?.late && <Age of={order} />}
    </>
  );
}

const SEARCH = { label: "Cari pesanan", placeholder: "Cari nomor, nama, HP, resi, SKU, atau produk", maxLength: ORDER_SEARCH_MAX };
const TooMany = ({ q }: { q: string }) => (pastedNumbers(q)?.total ?? 0) > ORDER_LIST_MAX && <p role="status" className="text-sm text-warning">Hanya {ORDER_LIST_MAX} nomor pertama yang dicari.</p>;
const LATE_LEVELS = [LATE_HOURS, VERY_LATE_HOURS];
const filtersOf = (n: Narrowing, pickDays: boolean, couriers: readonly { code: string; label: string }[], methods: readonly string[], unpaid = false) => [
  ...(methods.length > 1 || n.payment ? [{ name: "payment", label: "Pembayaran", icon: <CreditCardIcon />, value: n.payment, options: Object.entries(paymentShortLabel).filter(([m]) => methods.includes(m) || m === n.payment).map(([value, label]) => ({ value, label })) }] : []),
  ...courierFilter(n.courier, couriers),
  periodFilter(n.period, pickDays),
  ...(n.voucher ? [{ name: "voucher", label: "Voucher", icon: <TicketPercentIcon />, value: String(n.voucher), options: [{ value: String(n.voucher), label: "Voucher ini" }] }] : []),
  ...(unpaid || n.bukti ? [{ name: "bukti", label: "Bukti", icon: <ReceiptIcon />, value: n.bukti ? "1" : "", options: [{ value: "1", label: "Masuk" }] }] : []),
  ...(n.retur ? [{ name: "retur", label: "Retur", icon: <Undo2Icon />, value: "1", options: [{ value: "1", label: "Perlu dicek" }] }] : []),
  ...(n.telat ? [{ name: "telat", label: "Menunggu", icon: <ClockAlertIcon />, value: String(n.telat), options: LATE_LEVELS.map((h) => ({ value: String(h), label: `Lebih dari ${h / 24} hari` })) }] : []),
  ...(n.sameBuyer ? [{ name: "sameBuyer", label: "Nomor HP", icon: <UserIcon />, value: String(n.sameBuyer), options: [{ value: String(n.sameBuyer), label: `Sama dengan #${n.sameBuyer}` }] }] : []),
  // Set by a link of a report; here they can only be taken off again.
  ...(n.source ? [{ name: "source", label: "Asal", icon: <ListFilterIcon />, value: n.source, options: Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label })) }] : []),
  ...(n.counted ? [{ name: "counted", label: "Isi", icon: <ListFilterIcon />, value: "1", options: [{ value: "1", label: "Tanpa batal & uji" }] }] : []),
  ...(n.real ? [{ name: "real", label: "Isi", icon: <ListFilterIcon />, value: "1", options: [{ value: "1", label: "Tanpa pesanan uji atau yang diganti" }] }] : []),
];

const Views = ({ current, narrowing }: { current: "list" | "board"; narrowing: Narrowing }) => {
  const at = (view?: string) => {
    const query = queryOf({ view, ...narrowing });
    return query.size ? `${LIST}?${query}` : LIST;
  };
  return <ViewSwitch current={current} items={[{ view: "list", href: at() }, { view: "board", href: at("board") }]} />;
};

/** The status badge as the place to change the status: the next step, then the ways to stop the order. A finished order has a plain badge. */
function StatusMenu({ id, status, hasPhysical, back, bookable = false }: { id: number; status: OrderStatus; hasPhysical: boolean; back: string; bookable?: boolean }) {
  const actions = allowedActions(status, hasPhysical);
  const badge = <OrderStatusBadge status={status} />;
  const items = [
    actions.includes("confirm") && { label: "Konfirmasi", note: "Status jadi Baru", icon: <CheckIcon />, action: listOrderAction.bind(null, id, "confirm", back) },
    actions.includes("process") && { label: "Mulai proses", note: "Status jadi Diproses, belum ada resi", icon: <PackageIcon />, action: listOrderAction.bind(null, id, "process", back) },
    bookable && status === "placed" && { label: "Booking kurir", note: "Langsung terbitkan resi", icon: <TruckIcon />, href: orderHref(id, back, "shipment") },
    actions.includes("ship") && { label: "Kirim", note: "Pembeli dapat resi", icon: <TruckIcon />, href: orderHref(id, back, "actions") },
    ...refusals(id, status, back, hasPhysical),
  ].filter((i) => !!i);
  return items.length ? <RowMenu label={`Ubah status pesanan #${id}: ${orderStatusLabel[status]}`} status={badge} items={items} /> : badge;
}

const BOARD_MAX = 10;
/**
 * The same orders as cards in columns (D-92), the ones that wait longest first. The four columns of work fill the screen; what waits for the buyer's money and
 * what is done are links to their tab. A card is moved on by its button or by dragging it to the next column. Below 64rem the columns stand under each other.
 */
async function OrderBoard({ scope, asked, error, saved }: { scope: Awaited<ReturnType<typeof sellerScope>>; asked: ReturnType<typeof narrowingOf>; error: unknown; saved: unknown }) {
  const { narrowing, pickDays } = asked;
  const [counts, couriers, methods, ...lists] = await Promise.all([orderStatusCounts(scope, narrowing), orderCouriers(scope), orderPaymentMethods(scope), ...BOARD_WORK.map((c) => listOrders(scope, { status: c.statuses, ...narrowing, sort: "oldest", limit: BOARD_MAX }))]);
  const cards = lists.flatMap((l) => l.orders);
  const [risks, chats, covers] = await Promise.all([codRisks(scope, waitingCod(cards)), buyerChats(scope, cards.map((o) => o.id)), coverImages(scope, cards.flatMap((o) => o.firstItem?.productId ?? []))]);
  const fulfil = can(scope, "orders.fulfill");
  const leadId = leadOrderId(cards, fulfil, false);
  const total = ORDER_STATUSES.reduce((n, s) => n + counts[s], 0);
  const here = `${LIST}?${queryOf({ view: "board", ...narrowing })}`;
  const count = (c: { statuses: readonly OrderStatus[] }) => c.statuses.reduce((n, s) => n + counts[s], 0);
  const listOf = (list: { tab?: string; status?: OrderStatus }, sort?: "oldest") => `${LIST}?${queryOf({ ...list, ...narrowing, sort })}`;
  const jump = "inline-flex min-h-9 items-center gap-1.5 rounded-md font-medium text-muted-foreground hover:text-foreground max-sm:min-h-11";
  const number = (n: number) => <span className="font-normal tabular-nums">{angka(n)}</span>;
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 sm:gap-6">
      <PageHeader
        title="Pesanan"
        action={fulfil && <ChatOrderLink />}
        more={[csvItem(scope, total, queryOf(narrowing)), slipsItem(fulfil ? cards.filter((o) => o.hasPhysical && (o.status === "placed" || o.status === "processing")).map((o) => o.id) : [])]}
      />
      <Notice error={error as string | undefined} saved={savedText(saved) && "1"} savedText={savedText(saved)} />
      <ListToolbar action={LIST} keep={{ view: "board" }} search={{ value: narrowing.q, ...SEARCH }} found={{ count: total, noun: "pesanan" }} filters={filtersOf(narrowing, pickDays, couriers, methods)}>
        <OwnDays action={LIST} period={narrowing.period} pickDays={pickDays} bad={asked.badDays} keep={{ view: "board", ...narrowing, period: undefined }} />
        <Views current="board" narrowing={narrowing} />
      </ListToolbar>
      <TooMany q={narrowing.q} />
      <nav aria-label="Kolom papan" className="flex flex-wrap items-center gap-x-5 text-sm">
        {BOARD_WORK.map((c) => count(c) > 0 && <a key={c.id} href={`#kolom-${c.id}`} className={`${jump} lg:hidden`}>{c.label} {number(count(c))}</a>)}
        {BOARD_ENDS.map((c) => <Link key={c.id} href={listOf(c.list)} data-hue={c.hue} className={`${jump} lg:last:ml-auto`}><span aria-hidden data-dot className="size-2 rounded-full" />{c.label} {number(count(c))}<ChevronRightIcon aria-hidden className="size-4" /></Link>)}
      </nav>
      <BoardDrag>
        <div role="group" aria-label="Papan pesanan" className="grid gap-x-4 gap-y-6 lg:grid-cols-4">
          {BOARD_WORK.map((c, i) => {
            const { orders, nextCursor } = lists[i]!;
            return (
              <section key={c.id} data-column={c.id} aria-labelledby={`kolom-${c.id}`} className="grid min-w-0 content-start gap-2 rounded-xl transition-shadow data-[drop=over]:bg-accent data-[drop=over]:ring-2 data-[drop=over]:ring-primary data-[drop=target]:ring-2 data-[drop=target]:ring-primary/40 sm:max-lg:grid-cols-2">
                <h2 id={`kolom-${c.id}`} data-hue={c.hue} className="flex min-h-9 scroll-mt-20 items-center gap-2 px-1 text-sm font-semibold sm:max-lg:col-span-full">
                  <span aria-hidden data-dot className="size-2 shrink-0 rounded-full" />
                  {c.label}
                  <span className="ml-auto font-normal text-muted-foreground tabular-nums">{angka(count(c))}</span>
                </h2>
                {orders.map((o) => (
                  <article key={o.id} data-card={o.id} data-next={fulfil && o.hasPhysical ? c.next : undefined} draggable={fulfil && o.hasPhysical && !!c.next} aria-label={`Pesanan #${o.id}`} data-testid="order-card" className="relative grid content-between gap-3 rounded-lg bg-card p-3 text-sm transition-shadow hover:shadow-md [&[draggable=true]]:cursor-grab [&[draggable=true]]:active:cursor-grabbing">
                    <div className="flex items-start gap-3">
                      <Thumb seed={o.firstItem?.productId} src={o.firstItem && coverThumb(o.firstItem.productId, covers.get(o.firstItem.productId))} />
                      <div className="grid min-w-0 flex-1 gap-0.5">
                        <Link href={orderHref(o.id, `${here}&kolom=${c.id}`)} draggable={false} className="truncate font-medium after:absolute after:inset-0 after:rounded-lg">{o.buyerName}</Link>
                        <span className="truncate text-xs text-muted-foreground">#{o.id} {o.firstItem?.title}{o.lineCount > 1 && ` +${o.lineCount - 1} lagi`}</span>
                      </div>
                      {chats.has(o.id) && <a href={chats.get(o.id)} target="_blank" rel="noopener noreferrer" draggable={false} aria-label={`WhatsApp pembeli pesanan #${o.id}`} className={buttonVariants({ variant: "ghost", size: "icon-sm", className: "relative z-10 -mt-1 -mr-1 text-muted-foreground max-sm:-mt-2 max-sm:-mr-2 max-sm:size-11" })}><MessageCircleIcon aria-hidden /></a>}
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <span className="grid min-w-0">
                        <span className="font-semibold tabular-nums">{rupiah(o.billIdr)}</span>
                        <span className="truncate text-xs text-muted-foreground">{Mark({ method: o.paymentMethod, risks: risks.get(o.id), proof: false }) ?? paymentShortLabel[o.paymentMethod]}{ageOf(o) && " · "}<Age of={o} /></span>
                      </span>
                      {fulfil && <span data-next-step className="relative z-10 shrink-0">{nextStep({ id: o.id, status: o.status, actions: allowedActions(o.status, o.hasPhysical), back: here, leadId })}</span>}
                    </div>
                  </article>
                ))}
                {nextCursor && <Link href={listOf(c.list, "oldest")} className="flex min-h-9 items-center justify-center rounded-lg text-sm font-medium text-primary hover:bg-card">{angka(count(c) - orders.length)} pesanan lagi</Link>}
              </section>
            );
          })}
        </div>
      </BoardDrag>
    </section>
  );
}
