import { duration } from "@/components/charts/geometry.mts";
import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { orderStatusLabel, type Tone } from "@/lib/status";
import {
  BATCH_MAX,
  buyerChats,
  can,
  COURIER_LABELS,
  SHIP_QUEUE_STATE_LABEL,
  SHIP_QUEUE_STATES,
  SHIPMENT_STATUS_LABEL,
  shipQueue,
  type ShipQueueRow,
  type ShipQueueState } from "@bukalaris/db";
import { FileTextIcon, MessageCircleIcon, PrinterIcon, StickyNoteIcon, TruckIcon } from "lucide-react";
import Link from "next/link";
import { CourierBalance } from "../../_lib/courier-balance";
import { jobsOf, LABEL_SIZES } from "../jobs";
import { OrderPicks } from "../order-picks";
import { orderHref, shipView } from "../narrowing";
import { PickupChoice } from "../pickup-choice";
import { shortArea } from "../status";

export const metadata = { title: "Pengiriman massal — Bukalaris" };

const QUEUE_TONE: Record<ShipQueueState, Tone> = {
  needs_booking: "default",
  booking: "warning",
  awaiting_pickup: "transit",
  problem: "destructive",
  returning: "warning",
  stuck: "warning",
};

/**
 * Bulk shipping queue (T-169): physical parcels waiting for booking, pickup, or attention, coming back or standing still, oldest first.
 * Without a `state` in the address it opens on what waits for a booking, and on everything when nothing does; `state=all` is everything.
 * Reuses `OrderPicks` and `PickupChoice` from the order list; every count and row comes from `shipQueue`.
 */
export default async function ShipQueuePage({ searchParams }: PageProps<"/seller/orders/ship">) {
  const scope = await sellerScope();
  if (!can(scope, "orders.fulfill")) {
    return (
      <section className="grid max-w-3xl gap-6">
        <PageHeader title="Pengiriman massal" />
        <p role="note" data-testid="ship-denied" className="text-sm text-muted-foreground">
          Akun ini tidak punya izin untuk mengurus pengiriman massal.
        </p>
      </section>
    );
  }

  const sp = await searchParams;
  const { state: asked, courier, q } = shipView(sp);
  const page = parsePage(sp.page);

  const now = new Date();
  const waiting = sp.state === undefined ? await shipQueue(scope, { state: "needs_booking", courier, q, page }, now) : null;
  const state = waiting?.total ? "needs_booking" : asked;
  const result = waiting?.total ? waiting : await shipQueue(scope, { state, courier, q, page }, now);
  const { rows, counts, couriers, totalPages } = result;
  // Read with the rest, not after it: a part that arrives late holds up the whole page's first response to a tap.
  const [chats, balance] = await Promise.all([buyerChats(scope, rows.map((r) => r.orderId)), rows.length > 0 ? CourierBalance({ scope }) : null]);
  const picks = rows.filter((r) => r.selectable);
  const leadId = rows.find((r) => r.queueState === "problem" || r.queueState === "returning" || r.queueState === "stuck" || (r.queueState === "needs_booking" && r.selectable) || (r.queueState === "awaiting_pickup" && jobsOf(r.orderStatus, r).includes("labels")))?.orderId;
  const handOverCouriers = [...new Set(picks.flatMap((r) => r.handOverCourier ?? []))];
  const hasQueue = counts.all > 0 || couriers.length > 0 || !!courier || !!q;
  const narrowed = !!(state || courier || q || page > 1);

  const courierOptions = couriers.map((c) => ({ value: c.code, label: c.label, ...(!q && { count: c.count }) }));
  if (courier && !couriers.some((c) => c.code === courier)) {
    courierOptions.push({ value: courier, label: COURIER_LABELS[courier] ?? courier });
  }

  const href = (over: Record<string, string | number | undefined> = {}) => {
    const merged: Record<string, string | number | undefined> = { state: state ?? "all", courier, q, page: page > 1 ? page : undefined, ...over };
    if (merged.page === 1) merged.page = undefined;
    const query = new URLSearchParams(Object.entries(merged).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
    return query.size ? `/seller/orders/ship?${query}` : "/seller/orders/ship";
  };
  const here = href();

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Pengiriman massal" />

      {hasQueue && (
        <div className="grid grid-cols-1 gap-4">
          <FilterTabs<"" | ShipQueueState>
            label="Filter status pengiriman"
            current={state ?? ""}
            items={[
              { value: "", label: "Semua", href: href({ state: "all", page: undefined }), count: counts.all },
              ...SHIP_QUEUE_STATES.map((s) => ({
                value: s,
                label: SHIP_QUEUE_STATE_LABEL[s],
                href: href({ state: s, page: undefined }),
                count: counts[s],
              })),
            ]}
          />
          <ListToolbar
            action="/seller/orders/ship"
            keep={{ state: state ?? "all" }}
            search={{ value: q, label: "Cari paket", placeholder: "Cari nomor, nama, HP, atau produk" }}
            found={{ count: result.total, noun: "paket" }}
            filters={courierOptions.length > 0 ? [{ name: "courier", label: "Kurir", icon: <TruckIcon />, value: courier ?? "", options: courierOptions }] : []}
          />
        </div>
      )}

      {balance}

      {rows.length === 0 ? (
        narrowed ? (
          !q && !courier && page === 1 && state && counts.all > 0 ? (
            <EmptyState
              kind="done"
              title={`Tidak ada paket di tab “${SHIP_QUEUE_STATE_LABEL[state]}”`}
              action={
                <Link href="/seller/orders/ship?state=all" className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>
                  Lihat semua antrean
                </Link>
              }
            />
          ) : (
            <EmptyState
              filtered
              title={
                q ? `Tidak ada paket yang cocok dengan “${q}”`
                  : state
                  ? `Tidak ada paket di tab “${SHIP_QUEUE_STATE_LABEL[state]}”`
                  : courier
                    ? `Tidak ada paket dengan kurir ${COURIER_LABELS[courier] ?? courier}`
                    : "Halaman antrean ini kosong"
              }
              action={
                <Link href="/seller/orders/ship?state=all" className={buttonVariants({ variant: "outline" })}>
                  Lihat semua antrean
                </Link>
              }
            >
              {q ? "Coba nomor pesanan, nama, nomor HP, atau nama produk." : courier ? "Coba tab lain atau hapus filter kurir." : "Coba buka halaman sebelumnya atau lihat semua antrean."}
            </EmptyState>
          )
        ) : (
          <EmptyState pose="packing"
            title="Tidak ada paket yang menunggu dikirim"
            action={
              <Link href="/seller/orders" className={buttonVariants({ variant: "outline" })}>
                Buka daftar pesanan
              </Link>
            }
          >
            Pesanan yang sudah dikonfirmasi atau dibayar muncul di sini.
          </EmptyState>
        )
      ) : (
        <OrderPicks key={here} max={BATCH_MAX} toBook={picks.filter((r) => jobsOf(r.orderStatus, r).includes("book")).map((r) => r.orderId)} handOver={handOverCouriers.length > 0 && <PickupChoice couriers={handOverCouriers} />} labelFormats={LABEL_SIZES}>
          <Table cards stickyHeader>
            <caption className="sr-only">Antrean pengiriman massal</caption>
            <TableHeader>
              <TableRow>
                {picks.length > 0 && (
                  <TableHead className="w-8 pr-0">
                    <Checkbox data-row-pick="all" aria-label="Pilih semua pesanan di halaman ini" className="align-middle" />
                  </TableHead>
                )}
                <TableHead className="w-full min-w-40">Penerima</TableHead>
                <TableHead>Paket</TableHead>
                <TableHead numeric>Tagihan COD</TableHead>
                <TableHead>Pengiriman</TableHead>
                <TableHead><span className="sr-only">Langkah berikutnya</span></TableHead>
                <TableHead><span className="sr-only">Tindakan lain</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <ShipRow key={r.orderId} row={r} now={now} here={here} chat={chats.get(r.orderId)} hasPicks={picks.length > 0} isLead={r.orderId === leadId} />
              ))}
            </TableBody>
          </Table>
        </OrderPicks>
      )}

      <Pager page={result.page} pages={totalPages} total={result.total} noun="paket" name="pengiriman" href={(n) => href({ page: n })} />
    </section>
  );
}

function ShipRow({ row: r, now, here, chat, hasPicks, isLead }: { row: ShipQueueRow; now: Date; here: string; chat: string | undefined; hasPicks: boolean; isLead: boolean }) {
  const brand = (t: string) => (r.ownAccount ? t.replaceAll("Bukalaris Kirim", "Mengantar") : t);
  const since = r.queueState === "returning" || r.queueState === "stuck" ? (r.lastUpdateAt ?? r.bookedAt) : null;
  const jobs = jobsOf(r.orderStatus, r);
  const quiet = "block text-xs text-muted-foreground";
  const step = (label: string, extra?: { book?: number; label?: number; hash?: string }) => (
    <Link href={orderHref(r.orderId, here, extra?.hash ?? "shipment")} data-row-book={extra?.book} data-row-label={extra?.label} className={buttonVariants({ variant: isLead ? "default" : "outline", size: "sm", className: "max-sm:h-11" })}>
      {label}<span className="sr-only"> pesanan #{r.orderId}</span>
    </Link>
  );
  return (
    <TableRow href={orderHref(r.orderId, here)} data-testid="ship-row">
      {hasPicks && (
        <TableCell place="tick" className="pr-0">
          {r.selectable && (
            <label className="-m-2 inline-flex p-2 align-middle max-sm:-m-3 max-sm:p-3">
              <Checkbox data-row-pick="" data-step={jobs.join(" ")} value={r.orderId} aria-label={`Pilih pesanan #${r.orderId}`} />
            </label>
          )}
        </TableCell>
      )}
      <TableCell place="name">
        <div className="grid min-w-0 gap-0.5 sm:w-0 sm:min-w-full">
          <Link href={orderHref(r.orderId, here)} className="truncate font-medium underline-offset-4 hover:underline"><span className="font-normal text-muted-foreground tabular-nums">#{r.orderId}</span> {r.buyerName}</Link>
          <span className="truncate text-xs text-muted-foreground" title={r.area ?? undefined} data-testid="ship-area">{r.hasNote && <span title="Ada catatan toko" data-testid="ship-has-note"><StickyNoteIcon aria-hidden className="mr-1 inline size-3.5 align-text-bottom" /><span className="sr-only">Ada catatan toko · </span></span>}{r.area ? shortArea(r.area) : "Area tujuan belum tercatat"}{r.testOrder && " · Pesanan uji"}<span className="sm:hidden"> · {[r.courier, r.weightKg !== null && `${angka(r.weightKg)} kg`].filter(Boolean).join(" · ")}</span></span>
        </div>
      </TableCell>
      <TableCell>
        <span className="block" data-testid="ship-courier">{r.courier}</span>
        <span className={`${quiet} tabular-nums`} data-testid="ship-parcel">{angka(r.itemCount)} barang · {r.weightKg !== null ? `${angka(r.weightKg)} kg` : "berat belum tercatat"}</span>
      </TableCell>
      <TableCell numeric place="amount">
        <span className={r.codAmountIdr > 0 ? "block font-medium" : "block text-muted-foreground"} data-testid="ship-cod">{r.codAmountIdr > 0 ? rupiah(r.codAmountIdr) : "Non-COD"}</span>
        <time dateTime={r.createdAt.toISOString()} className={quiet} title="Tanggal pesanan">{tanggalSaja(r.createdAt)}</time>
      </TableCell>
      <TableCell place="state">
        <span className="grid justify-items-start gap-0.5 text-xs text-muted-foreground">
          <span className="flex flex-wrap items-center gap-x-2">
            <StatusBadge label={SHIP_QUEUE_STATE_LABEL[r.queueState]} tone={QUEUE_TONE[r.queueState]} data-testid="ship-queue-state" />
            {r.courierProblemAt && <time dateTime={r.courierProblemAt.toISOString()} title={tanggal(r.courierProblemAt)} data-testid="ship-problem-at">sejak {tanggalSaja(r.courierProblemAt)}</time>}
            {since && <time dateTime={since.toISOString()} title={tanggal(since)} data-testid="ship-last-update">{r.lastUpdateAt ? "kabar terakhir" : "dibooking"} {duration((now.getTime() - since.getTime()) / 60_000)} lalu</time>}
          </span>
          {r.queueState === "problem" && r.shipmentStatus ? (
            <Link href={orderHref(r.orderId, here, "shipment")} className="block max-w-56 py-1 text-destructive underline-offset-4 hover:underline max-sm:whitespace-normal sm:truncate" data-testid="ship-reason">
              {brand((r.shipmentStatus === "problem" && r.courierProblem) || SHIPMENT_STATUS_LABEL[r.shipmentStatus])}
            </Link>
          ) : r.trackingNumber ? (
            <span className="font-mono" data-testid="ship-waybill">{r.trackingNumber}</span>
          ) : (
            <span>Pesanan {orderStatusLabel[r.orderStatus].toLowerCase()}</span>
          )}
        </span>
      </TableCell>
      <TableCell place="step" className="text-right">
        {r.queueState === "problem" || r.queueState === "returning" || r.queueState === "stuck"
          ? step("Periksa")
          : r.queueState === "needs_booking" && r.selectable
            ? step("Booking", jobs.includes("book") ? { book: r.orderId } : undefined)
            : r.queueState === "awaiting_pickup" && jobs.includes("labels") && step("Cetak label", { label: r.orderId, hash: "label" })}
      </TableCell>
      <TableCell place="menu" className="pl-0 text-right">
        <RowMenu
          label={`Aksi lain untuk pesanan #${r.orderId}`}
          items={[
            jobs.includes("labels") && { label: "Label kurir", icon: <FileTextIcon />, href: orderHref(r.orderId, here, "label") },
            r.selectable && { label: "Cetak slip", icon: <PrinterIcon />, href: `/seller/orders/print?ids=${r.orderId}` },
            !!chat && { label: "WhatsApp", icon: <MessageCircleIcon />, href: chat, external: true },
          ]}
        />
      </TableCell>
    </TableRow>
  );
}
