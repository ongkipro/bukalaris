import { ConsoleSection, KpiStrip } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { OrderStatusBadge, StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggalSaja } from "@/lib/format";
import { paymentShortLabel } from "@/lib/status";
import { can, CUSTOMER_SEGMENT_INFO, customerNeighbours, getCustomer, listCustomerNotes, waUrl } from "@bukalaris/db";
import { MessageCircleIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { noteSaved, StoreNotes } from "../../orders/notes";
import { parseId } from "../../orders/status";
import { customerBack, customerFilterOf, customerHref, SEGMENT_TONE, telHref } from "../segments";

export const metadata = { title: "Detail pelanggan — Bukalaris" };

/**
 * Customer detail (T-166): addressed strictly by numeric customer id (first eligible order id), never by phone.
 * No `loading.tsx` above this route because it calls `notFound()`.
 */
export default async function CustomerDetailPage({ params, searchParams }: PageProps<"/seller/customers/[id]">) {
  const { id } = await params;
  const customerId = parseId(id);
  const scope = await sellerScope();
  const sp = await searchParams;
  const back = customerBack(sp.back);
  const [detail, beside, notes] = Number.isSafeInteger(customerId)
    ? await Promise.all([getCustomer(scope, customerId), customerNeighbours(scope, customerId, customerFilterOf(Object.fromEntries(new URLSearchParams(back.split("?")[1])))), listCustomerNotes(scope, customerId)])
    : [null, null, []];
  if (!detail) notFound();
  const besideHref = (id: number | null | undefined) => (id ? customerHref(id, back) : undefined);

  const { customer, orders, areas } = detail;
  const chat = waUrl(customer.phone);
  const lost = customer.segments.includes("risky") ? orders.find((o) => o.status === "returned" || (o.paymentMethod === "cod" && o.status === "cancelled" && !o.replacedBy)) : undefined;

  return (
    <section className="grid min-w-0 gap-6">
      <PageHeader
        back={{ href: back, label: "Semua pelanggan" }}
        neighbours={{ previous: besideHref(beside?.previous), next: besideHref(beside?.next) }}
        title={customer.name}
        badge={
          customer.segments.length > 0 && (
            <span className="flex flex-wrap gap-1.5" data-testid="customer-segments">
              {customer.segments.map((seg) => (
                <StatusBadge key={seg} label={CUSTOMER_SEGMENT_INFO[seg].label} tone={SEGMENT_TONE[seg]} />
              ))}
            </span>
          )
        }
        description={<>Pelanggan sejak <time dateTime={customer.firstOrderAt.toISOString()}>{tanggalSaja(customer.firstOrderAt)}</time></>}
        action={
          <>
            {can(scope, "orders.fulfill") && <Link href={`/seller/orders/new?from=${customer.lastOrderId}`} className={buttonVariants({ variant: "outline" })}>Buat pesanan</Link>}
            {chat && (
              <a href={chat} target="_blank" rel="noopener noreferrer" className={buttonVariants()} data-testid="buyer-whatsapp">
                <MessageCircleIcon data-icon="inline-start" aria-hidden />WhatsApp
              </a>
            )}
          </>
        }
      />

      <Notice error={sp.error} saved={sp.saved} savedText={Object.entries(noteSaved).find(([k]) => k === sp.saved)?.[1]} />

      {customer.segments.includes("risky") && (
        <p className="text-sm text-muted-foreground" data-testid="risk-reason">
          {lost ? (
            <>Berisiko COD: <Link href={`/seller/orders/${lost.id}`} className="font-medium text-foreground underline underline-offset-4">pesanan #{lost.id}</Link> {lost.status === "returned" ? "diretur" : "batal"}, dan belum ada yang selesai setelahnya.</>
          ) : CUSTOMER_SEGMENT_INFO.risky.description}
        </p>
      )}
      <KpiStrip
        label="Ringkasan pelanggan"
        items={[
          {
            label: "Pesanan",
            value: angka(customer.orders),
            note: [`${angka(customer.completed)} selesai`, customer.cancelled > 0 && `${angka(customer.cancelled)} batal`, customer.returned > 0 && `${angka(customer.returned)} retur`].filter(Boolean).join(" · "),
          },
          { label: "Belanja dibayar", value: rupiah(customer.paidIdr), note: "Sudah dikurangi refund" },
          { label: "Tagihan terbuka", value: rupiah(customer.openIdr), testId: "customer-open" },
        ]}
      />

      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-4 sm:gap-6 lg:col-start-2">
          <ConsoleSection id="kontak" title="Kontak" className="gap-2 text-sm" data-testid="customer-facts">
            <p className="flex flex-wrap items-center gap-x-2">
              <a href={telHref(customer.phone)} className="inline-flex min-h-6 items-center tabular-nums underline-offset-4 hover:underline max-sm:min-h-11" data-testid="customer-phone-link">{customer.phone}</a>
              <CopyButton daily value={customer.phone} label="nomor HP" />
            </p>
            {customer.email && <p className="[overflow-wrap:anywhere]">{customer.email}</p>}
            {areas.length <= 1 && customer.area && <p className="text-muted-foreground" data-testid="customer-area">{customer.area}</p>}
          </ConsoleSection>
          <StoreNotes about="customer" id={customer.id} notes={notes} canAdd={can(scope, "orders.fulfill")} />
          {areas.length > 1 && (
            <ConsoleSection id="area" title="Area pengiriman" data-testid="customer-areas">
              <ul className="grid gap-2 text-sm">{areas.map((area) => <li key={area} className="break-words">{area}</li>)}</ul>
            </ConsoleSection>
          )}
        </div>
        <ConsoleSection
          id="pesanan"
          title="Riwayat pesanan"
          className="lg:col-start-1 lg:row-start-1"
          description={customer.orders > orders.length ? `${angka(orders.length)} terbaru dari ${angka(customer.orders)} pesanan.` : undefined}
          data-testid="customer-orders"
        >
          <Table cards>
            <caption className="sr-only">Daftar pesanan {customer.name}</caption>
            <TableHeader>
              <TableRow>
                <TableHead className="w-full min-w-40">Pesanan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead numeric>Tagihan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id} href={`/seller/orders/${o.id}`} data-testid="customer-order-row">
                  <TableCell place="name">
                    <div className="grid min-w-0 gap-0.5 sm:w-0 sm:min-w-full">
                      <Link href={`/seller/orders/${o.id}`} title={o.item ?? undefined} className="truncate font-medium underline-offset-4 hover:underline"><span className="font-normal text-muted-foreground tabular-nums">#{o.id}</span> {o.item}{o.moreItems > 0 && ` +${o.moreItems} lagi`}</Link>
                      <time dateTime={o.createdAt.toISOString()} className="text-xs text-muted-foreground">{tanggalSaja(o.createdAt)}</time>
                    </div>
                  </TableCell>
                  <TableCell place="state">
                    <OrderStatusBadge status={o.status} />
                    {o.replacedBy && <span className="block text-xs text-muted-foreground">Diganti #{o.replacedBy}</span>}
                  </TableCell>
                  <TableCell numeric place="amount">
                    <span className="block font-medium">{rupiah(o.billIdr)}</span>
                    <span className="block text-xs text-muted-foreground">{paymentShortLabel[o.paymentMethod]}{o.paidAt ? (o.paymentMethod === "cod" ? " · ditagih kurir" : " · dibayar") : !["cancelled", "returned"].includes(o.status) && " · belum dibayar"}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ConsoleSection>
      </div>
    </section>
  );
}
