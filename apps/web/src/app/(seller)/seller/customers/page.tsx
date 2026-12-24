import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { SortHead } from "@/components/sort-head";
import { SortMenu } from "@/components/sort-menu";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { currentUser, sellerScope } from "@/lib/context";
import { angka, rupiah, tanggalSaja } from "@/lib/format";
import {
  can,
  CUSTOMER_SEGMENT_INFO,
  CUSTOMER_SEGMENTS,
  CUSTOMER_SORTS,
  customerCounts,
  CUSTOMERS_CSV_MAX_ROWS,
  listCustomers,
  waUrl,
  type CustomerSegment,
  type CustomerSort,
} from "@bukalaris/db";
import { DownloadIcon, MessageCircleIcon, PhoneIcon, ShoppingBagIcon } from "lucide-react";
import Link from "next/link";
import { cityOf, shortArea } from "../orders/status";
import { ExportForm } from "./export-form";
import { customerFilterOf, SEGMENT_TONE, telHref } from "./segments";

export const metadata = { title: "Pelanggan — Bukalaris" };

const SORT_LABELS: Record<CustomerSort, string> = {
  recent: "Pesanan terbaru",
  orders: "Pesanan terbanyak",
  paid: "Belanja terbesar",
  open: "Tagihan terbuka terbesar",
};

/**
 * Store-scoped customer list (T-166): buyers grouped by canonical phone key from real, non-redacted orders.
 * A customer is addressed by the numeric id (first eligible order id), never by phone or e-mail; `?back=` repeats only this list's own address.
 */
export default async function CustomersPage({ searchParams }: PageProps<"/seller/customers">) {
  const sp = await searchParams;
  const { segment, sort, dir, q } = customerFilterOf(sp);
  const page = parsePage(sp.page);

  const scope = await sellerScope();
  const [list, counts, user] = await Promise.all([
    listCustomers(scope, { q, segment, sort, dir, page }),
    customerCounts(scope),
    currentUser(),
  ]);

  const { customers, totalPages } = list;
  const narrowed = !!(q || segment || page > 1);

  const href = (over: Record<string, string | number | undefined> = {}) => {
    const merged: Record<string, string | number | undefined> = {
      segment,
      q: q || undefined,
      sort: sort !== "recent" ? sort : undefined,
      dir,
      page: page > 1 ? page : undefined,
      ...over,
    };
    if (merged.sort === "recent") merged.sort = undefined;
    if (merged.page === 1) merged.page = undefined;
    const query = new URLSearchParams(Object.entries(merged).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
    return query.size ? `/seller/customers?${query}` : "/seller/customers";
  };

  const here = href();
  const canExport = can(scope, "privacy.manage") && list.total > 0;
  const customerHref = (id: number) => `/seller/customers/${id}${here === "/seller/customers" ? "" : `?back=${encodeURIComponent(here)}`}`;

  /** A column head: the largest or newest first, the other way round when it is pressed again. */
  const sortBy = (s: CustomerSort) => ({
    href: href({ sort: s, dir: sort === s && !dir ? "asc" : undefined, page: undefined }),
    active: sort === s && (dir ? ("ascending" as const) : ("descending" as const)),
  });

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Pelanggan"
        more={[canExport && { label: "Unduh CSV", icon: <DownloadIcon />, href: `${here}${here.includes("?") ? "&" : "?"}panel=unduh`, note: list.total > CUSTOMERS_CSV_MAX_ROWS && `Hanya ${angka(CUSTOMERS_CSV_MAX_ROWS)} pelanggan teratas` }]}
      />
      <Notice error={sp.error} />
      {canExport && (
        <SidePanel name="unduh" title="Unduh CSV pelanggan">
          {user?.twoFactorEnabled ? (
            <ExportForm back={here} total={list.total} max={CUSTOMERS_CSV_MAX_ROWS} />
          ) : (
            <PanelBody>
              <p role="note" data-testid="mfa-needed">
                Daftar pelanggan bisa diunduh setelah verifikasi dua langkah aktif.{" "}
                <Link href="/account/security?next=/seller/customers" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">Aktifkan di Keamanan akun</Link>
              </p>
            </PanelBody>
          )}
        </SidePanel>
      )}

      {counts.all > 0 && (
        <div className="grid grid-cols-1 gap-4">
          <FilterTabs<"" | CustomerSegment>
            label="Filter segmen pelanggan"
            current={segment ?? ""}
            items={[
              { value: "", label: "Semua", href: href({ segment: undefined, page: undefined }), count: counts.all },
              ...CUSTOMER_SEGMENTS.map((s) => ({
                value: s,
                label: CUSTOMER_SEGMENT_INFO[s].label,
                href: href({ segment: s, page: undefined }),
                count: counts[s],
              })),
            ]}
          />
          {segment && (
            <p className="text-xs text-muted-foreground" data-testid="segment-description">
              {CUSTOMER_SEGMENT_INFO[segment].description}
            </p>
          )}
          <ListToolbar
            key={`${segment ?? ""}:${sort}:${dir ?? ""}`}
            action="/seller/customers"
            keep={{ segment, sort: sort !== "recent" ? sort : undefined, dir }}
            found={{ count: list.total, noun: "pelanggan" }}
            search={{ value: q, label: "Cari pelanggan", placeholder: "Cari nama, nomor HP, atau email" }}
          >
            <div className="lg:hidden"><SortMenu
              value={sort}
              options={CUSTOMER_SORTS.map((s) => ({
                value: s,
                label: SORT_LABELS[s],
                href: href({ sort: s, dir: undefined, page: undefined }),
              }))}
            /></div>
          </ListToolbar>
        </div>
      )}

      {customers.length === 0 ? (
        narrowed ? (
          <EmptyState
            filtered
            title={
              q
                ? `Tidak ada pelanggan yang cocok dengan “${q}”`
                : segment
                  ? `Belum ada pelanggan di segmen “${CUSTOMER_SEGMENT_INFO[segment].label}”`
                  : "Halaman pelanggan ini kosong"
            }
            action={
              <Link href="/seller/customers" className={buttonVariants({ variant: "outline" })}>
                Lihat semua pelanggan
              </Link>
            }
          >
            {q ? "Coba nama, minimal 3 angka nomor HP, atau email." : "Coba segmen lain."}
          </EmptyState>
        ) : (
          <EmptyState pose="people"
            title="Belum ada pelanggan"
            action={
              <Link href="/seller/orders" className={buttonVariants({ variant: "outline" })}>
                Buka daftar pesanan
              </Link>
            }
          >
            Pembeli muncul di sini begitu ada pesanan.
          </EmptyState>
        )
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Daftar pelanggan toko</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full min-w-40">Pelanggan</TableHead>
              <TableHead className="max-xl:hidden">Area</TableHead>
              <TableHead>Segmen</TableHead>
              <SortHead numeric {...sortBy("orders")}>Pesanan</SortHead>
              <SortHead numeric className="max-lg:hidden" {...sortBy("recent")}>Terakhir</SortHead>
              <SortHead numeric {...sortBy("open")}>Tagihan terbuka</SortHead>
              <SortHead numeric {...sortBy("paid")}>Belanja dibayar</SortHead>
              <TableHead><span className="sr-only">Tindakan lain</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.map((c) => {
              const chat = waUrl(c.phone);
              return (
              <TableRow key={c.id} href={customerHref(c.id)} data-testid="customer-row">
                <TableCell place="name">
                  <div className="grid min-w-0 gap-0.5 sm:w-0 sm:min-w-full">
                    <Link href={customerHref(c.id)} title={c.name} className="truncate font-medium underline-offset-4 hover:underline">{c.name}</Link>
                    <span className="truncate text-xs text-muted-foreground tabular-nums">{c.phone}{c.area && <span className="xl:hidden"> · {cityOf(c.area)}</span>}</span>
                  </div>
                </TableCell>
                <TableCell className="max-xl:hidden">
                  {c.area && <span title={c.area} className="block max-w-52 truncate text-muted-foreground">{shortArea(c.area)}</span>}
                </TableCell>
                <TableCell place="state">
                  {c.segments.length > 0 && <span className="flex flex-wrap gap-1">{c.segments.map((seg) => <StatusBadge key={seg} label={CUSTOMER_SEGMENT_INFO[seg].label} tone={SEGMENT_TONE[seg]} />)}</span>}
                </TableCell>
                <TableCell numeric place="fact" className="max-sm:text-left">
                  <span className="block">{angka(c.orders)}<span className="sm:hidden"> pesanan · terakhir {tanggalSaja(c.lastOrderAt)}</span></span>
                  {c.returned + c.cancelled > 0 && <span className="block text-xs text-muted-foreground max-sm:hidden">{[c.returned > 0 && `${angka(c.returned)} retur`, c.cancelled > 0 && `${angka(c.cancelled)} batal`].filter(Boolean).join(" · ")}</span>}
                </TableCell>
                <TableCell numeric className="text-muted-foreground max-lg:hidden"><time dateTime={c.lastOrderAt.toISOString()}>{tanggalSaja(c.lastOrderAt)}</time></TableCell>
                <TableCell numeric data-testid="customer-open">{c.openIdr > 0 && rupiah(c.openIdr)}</TableCell>
                <TableCell numeric place="amount">
                  <span className="block font-medium">{rupiah(c.paidIdr)}</span>
                  {c.openIdr > 0 && <span className="block text-xs text-muted-foreground sm:hidden">tagihan terbuka {rupiah(c.openIdr)}</span>}
                </TableCell>
                <TableCell place="menu" className="pl-0 text-right">
                  <RowMenu
                    label={`Aksi lain untuk ${c.name}`}
                    items={[
                      can(scope, "orders.fulfill") && { label: "Buat pesanan", icon: <ShoppingBagIcon />, href: `/seller/orders/new?from=${c.lastOrderId}` },
                      !!chat && { label: "WhatsApp", icon: <MessageCircleIcon />, href: chat, external: true },
                      { label: "Telepon", icon: <PhoneIcon />, href: telHref(c.phone), external: true },
                    ]}
                  />
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Pager page={list.page} pages={totalPages} total={list.total} noun="pelanggan" href={(n) => href({ page: n })} />
    </section>
  );
}
