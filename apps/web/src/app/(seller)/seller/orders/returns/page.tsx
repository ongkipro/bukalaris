import { OlderPager } from "@/components/pager";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { SortMenu } from "@/components/sort-menu";
import { OrderStatusBadge } from "@/components/status-badge";
import { Thumb } from "@/components/thumb";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal, tanggalSaja } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { paymentShortLabel } from "@/lib/status";
import { buyerChats, can, coverImages, listOrders, orderCouriers, orderDays, orderOutcomeReasons, orderPaymentMethods, orderStatusCounts, orderTotals } from "@bukalaris/db";
import { CreditCardIcon, MessageCircleIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { courierFilter, OwnDays, periodFilter } from "../filters";
import { LIST as ORDERS, narrowingOf, orderHref, queryOf } from "../narrowing";
import { parseId, shortArea } from "../status";
import { RETURN_TABS, returnTab, returnTabFilter } from "../tabs";

export const metadata = { title: "Pembatalan & retur — Bukalaris" };

const LIST = `${ORDERS}/returns`;
/** The days a period covers, both ends included. */
function daysOf(period: string): string {
  const { from, to } = orderDays(period)!;
  const [first, last] = [tanggalSaja(from), tanggalSaja(to ? new Date(to.getTime() - 1) : new Date())];
  return first === last ? first : `${first} – ${last}`;
}

/** Cancelled and returned orders with their latest transition reason from `order_status_history`. */
export default async function OrderReturnsPage({ searchParams }: PageProps<"/seller/orders/returns">) {
  const sp = await searchParams;
  const tab = returnTab(sp.tab);
  const { narrowing, sort, pickDays, badDays } = narrowingOf(sp);
  // An order that was changed is no cancellation (D-117).
  const mine = { ...narrowing, kept: true };
  const { q, payment, period } = narrowing;
  const cursor = typeof sp.cursor === "string" ? parseId(sp.cursor) : NaN;
  const paged = Number.isSafeInteger(cursor);

  const scope = await sellerScope();
  // A sum needs a period (D-91): without one the line speaks of the last 30 days and the list stays whole.
  const summed = period || "30d";
  const [{ orders, nextCursor }, counts, refund, retur, sum, couriers, methods] = await Promise.all([
    listOrders(scope, { ...mine, ...returnTabFilter(tab), sort, cursor: paged ? cursor : undefined }),
    orderStatusCounts(scope, mine),
    orderStatusCounts(scope, { ...mine, refund: true }),
    orderStatusCounts(scope, { ...mine, retur: true }),
    // A queue holds every order that waits, whatever its age, so it has no sum over days.
    tab.only ? null : orderTotals(scope, { ...mine, status: tab.statuses, period: summed }),
    orderCouriers(scope),
    orderPaymentMethods(scope),
  ]);
  const [reasons, chats, covers] = await Promise.all([
    orderOutcomeReasons(scope, orders.map((o) => o.id)),
    buyerChats(scope, orders.map((o) => o.id)),
    coverImages(scope, orders.flatMap((o) => o.firstItem?.productId ?? [])),
  ]);

  const found = (t: ReturnType<typeof returnTab>) => t.statuses.reduce((n, s) => n + (t.only ? { refund, retur }[t.only] : counts)[s], 0);
  const total = counts.cancelled + counts.returned;
  const narrowed = !!(tab.value || Object.values(narrowing).some(Boolean));

  const view = { tab: tab.value, ...narrowing, sort };
  const href = (over: Record<string, string | number | undefined> = {}) => {
    const query = queryOf({ ...view, ...over });
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const here = href({ cursor: paged ? cursor : undefined });
  const amount = sum && <><strong className="font-semibold tabular-nums">{angka(sum.orders)}</strong> pesanan · <strong className="font-semibold tabular-nums">{rupiah(sum.billIdr)}</strong></>;

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Pembatalan & retur" />

      {(total > 0 || narrowed) && (
        <div className="grid grid-cols-1 gap-4">
          <FilterTabs
            label="Filter status pembatalan dan retur"
            current={tab.value}
            items={RETURN_TABS.map((t) => ({
              value: t.value,
              label: t.label,
              href: href({ tab: t.value || undefined, cursor: undefined }),
              count: found(t),
            }))}
          />
          <ListToolbar
            key={tab.value}
            action={LIST}
            keep={{ tab: view.tab, sort }}
            search={{ value: q, label: "Cari pesanan batal atau retur", placeholder: "Cari nomor, nama, HP, resi, atau produk" }}
            found={{ count: found(tab), noun: "pesanan" }}
            filters={[
              ...(methods.length > 1 || payment ? [{ name: "payment", label: "Pembayaran", icon: <CreditCardIcon />, value: payment, options: Object.entries(paymentShortLabel).filter(([m]) => m === payment || (methods as string[]).includes(m)).map(([value, label]) => ({ value, label })) }] : []),
              ...courierFilter(narrowing.courier, couriers),
              periodFilter(period, pickDays),
            ]}
          >
            <OwnDays action={LIST} period={period} pickDays={pickDays} bad={badDays} keep={{ ...view, period: undefined }} />
            <SortMenu value={sort ?? ""} options={[{ value: "", label: "Terbaru dulu", href: href({ sort: undefined }) }, { value: "oldest", label: "Terlama dulu", href: href({ sort: "oldest" }) }]} />
          </ListToolbar>
          {amount && <p className="text-sm text-muted-foreground" data-testid="returns-sum">
            {period ? <>{amount} · dipesan {daysOf(period)}</> : <Link href={href({ period: summed })} className="inline-flex min-h-6 items-center underline-offset-4 hover:underline max-sm:min-h-11">{amount} · dipesan {daysOf(summed)}</Link>}
          </p>}
        </div>
      )}

      {orders.length === 0 ? (
        narrowed ? (
          !Object.values(narrowing).some(Boolean) && total > 0 && tab.only ? (
            <EmptyState
              kind="done"
              title={`Tidak ada pesanan di tab “${tab.label}”`}
              action={
                <Link href={LIST} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>
                  Lihat semua pembatalan & retur
                </Link>
              }
            />
          ) : (
            <EmptyState
              filtered
              title={q ? `Tidak ada pesanan batal atau retur untuk “${q}”` : tab.only ? `Tidak ada pesanan di tab “${tab.label}”` : `Tidak ada pesanan berstatus “${tab.label}”`}
              action={
                <Link href={LIST} className={buttonVariants({ variant: "outline" })}>
                  Lihat semua pembatalan & retur
                </Link>
              }
            >
              {q ? "Coba nomor pesanan, nama, nomor HP, resi, atau nama produk." : "Coba tab lain atau hapus filternya."}
            </EmptyState>
          )
        ) : (
          <EmptyState pose="packing"
            title="Belum ada pembatalan atau retur"
            action={
              <Link href="/seller/orders" className={buttonVariants({ variant: "outline" })}>
                Buka daftar pesanan
              </Link>
            }
          />
        )
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Daftar pesanan dibatalkan dan diretur</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="w-1/2 min-w-40">Pesanan</TableHead>
              <TableHead className="max-xl:hidden">Pembeli</TableHead>
              <TableHead className="max-[90rem]:hidden">Kurir</TableHead>
              <TableHead numeric>Tagihan</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-1/2 min-w-40">Alasan</TableHead>
              <TableHead><span className="sr-only">Tindakan lain</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((o) => {
              const item = o.firstItem;
              const reason = reasons.get(o.id);
              return (
                <TableRow key={o.id} href={orderHref(o.id, here)} data-testid="return-row">
                  <TableCell place="name">
                    <div className="flex items-center gap-3 sm:w-0 sm:min-w-full">
                      <Thumb seed={item?.productId} src={item && coverThumb(item.productId, covers.get(item.productId))} className="max-sm:hidden" />
                      <div className="grid min-w-0 gap-0.5">
                        <Link href={orderHref(o.id, here)} title={item?.title} className="truncate font-medium underline-offset-4 hover:underline"><span className="font-normal text-muted-foreground tabular-nums">#{o.id}</span> {item?.title}</Link>
                        <span className="truncate text-xs text-muted-foreground">
                          <span className="xl:hidden">{o.buyerName} · </span>
                          {item && <span className="max-xl:hidden">{item.variant} × {item.quantity}{o.lineCount > 1 && ` +${o.lineCount - 1} lagi`} · </span>}
                          <time dateTime={o.createdAt.toISOString()}>{tanggalSaja(o.createdAt)}</time>
                          {o.courier && <span className="min-[90rem]:hidden"> · {o.courier}</span>}
                          {o.testOrder && " · Pesanan uji"}
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="max-xl:hidden">
                    <span className="block max-w-40 truncate" title={o.buyerName}>{o.buyerName}</span>
                    {o.destination && <span className="block max-w-40 truncate text-xs text-muted-foreground" title={o.destination}>{shortArea(o.destination)}</span>}
                  </TableCell>
                  <TableCell className="max-[90rem]:hidden" data-testid="return-courier">
                    <span className="block max-w-36 truncate">{o.courier}</span>
                    {o.trackingNumber && <span className="block max-w-36 truncate font-mono text-xs text-muted-foreground" title={o.trackingNumber}>{o.trackingNumber}</span>}
                  </TableCell>
                  <TableCell numeric place="amount">
                    <span className="block font-medium">{rupiah(o.billIdr)}</span>
                    <span className="block text-xs text-muted-foreground">{paymentShortLabel[o.paymentMethod]}</span>
                  </TableCell>
                  <TableCell place="state">
                    <span className="flex flex-col items-start gap-0.5">
                      <OrderStatusBadge status={o.status} />
                      {o.refundOwed && <span className="text-xs font-medium text-warning" data-testid="refund-owed">Perlu refund</span>}
                    </span>
                  </TableCell>
                  <TableCell place="fact">
                    <div className="grid min-w-0 gap-0.5 sm:w-0 sm:min-w-full">
                      <span className="truncate max-sm:text-xs" title={reason?.note ?? undefined} data-testid="return-reason">{reason?.note ?? "Tanpa catatan alasan"}</span>
                      {reason && <time dateTime={reason.at.toISOString()} className="text-xs text-muted-foreground max-sm:hidden">{tanggal(reason.at)}</time>}
                    </div>
                  </TableCell>
                  <TableCell place="menu" className="pl-0 text-right">
                    <RowMenu label={`Aksi lain untuk pesanan #${o.id}`} items={[o.refundOwed && can(scope, "finance.confirm_payment") && { label: "Catat refund", icon: <Undo2Icon />, href: orderHref(o.id, here, "money") }, chats.has(o.id) && { label: "WhatsApp", icon: <MessageCircleIcon />, href: chats.get(o.id)!, external: true }]} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <OlderPager newest={paged ? href({ cursor: undefined }) : undefined} older={nextCursor ? href({ cursor: nextCursor }) : undefined} noun="pesanan" {...(sort && { labels: ["Kembali ke terlama", "Pesanan lebih baru"] as const })} />
    </section>
  );
}
