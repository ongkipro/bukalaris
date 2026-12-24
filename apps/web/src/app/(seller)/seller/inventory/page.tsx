import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { ConsoleSection, Nothing } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { SortMenu } from "@/components/sort-menu";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { StatusBadge } from "@/components/status-badge";
import { SortHead } from "@/components/sort-head";
import { SubmitButton } from "@/components/submit-button";
import { Thumb } from "@/components/thumb";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { productStatusLabel, productStatusTone } from "@/lib/status";
import { can, coverImages, INVENTORY_CSV_MAX_ROWS, INVENTORY_SORTS, inventoryPage, listStockAdjustments, LOW_STOCK_DAYS, LOW_STOCK_LIMIT, type InventorySort } from "@bukalaris/db";
import { BoxIcon, ClipboardListIcon, DownloadIcon } from "lucide-react";
import Link from "next/link";
import { CellEdit } from "../products/cell-edit";
import { adjustStockAction } from "./actions";
import { StockCountForm } from "./count-form";
import { inventoryFilterOf, usual } from "./filter";
import { StockEdit } from "./stock-edit";
import { StockFields } from "./stock-fields";

export const metadata = { title: "Inventaris — Bukalaris" };

const LIST = "/seller/inventory";
/** The stored reason of an order's stock change already names the order: that number is the link. */
function Reason({ text, orderId }: { text: string; orderId: number | null }) {
  if (!orderId) return text;
  const at = text.search(new RegExp(`#${orderId}(?!\\d)`)), end = at + `#${orderId}`.length;
  const link = <Link href={`/seller/orders/${orderId}`} className="inline-flex min-h-6 items-center underline underline-offset-4">#{orderId}</Link>;
  return at < 0 ? <>{text} · {link}</> : <>{text.slice(0, at)}{link}{text.slice(end)}</>;
}
/** How far "Muat lagi" opens the history under the list; older entries stand on the page of their order. */
const LOG_STEPS = [10, 50, 100, 200] as const;
const SORT_LABEL: Record<InventorySort, string> = { name: "Nama A–Z", price: "Harga terendah", stock: "Stok paling sedikit", sold: "Paling laku", cover: "Paling cepat habis" };
const PRODUCT_STATUSES = [
  { value: "active", label: productStatusLabel.active },
  { value: "draft", label: productStatusLabel.draft },
  { value: "archived", label: productStatusLabel.archived },
] as const;

export default async function InventoryPage({ searchParams }: PageProps<"/seller/inventory">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const { tab: current, first, filter } = inventoryFilterOf(sp);
  const { q, status, sort, dir } = filter;
  const statusFilter = status ?? "";
  const older = LOG_STEPS.find((n) => String(n) === sp.riwayat) ?? LOG_STEPS[0];
  const write = can(scope, "inventory.write");
  const counting = write && sp.mode === "hitung";
  const reading = inventoryPage(scope, { ...filter, page: parsePage(sp.page) });

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: current || undefined, q: q || undefined, status: statusFilter || undefined, sort: sort === first ? undefined : sort, dir: dir === usual(sort) ? undefined : dir, mode: counting ? "hitung" : undefined, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const sorted = (by: InventorySort, way = usual(by)) => href({ sort: by === first ? undefined : by, dir: way === usual(by) ? undefined : way });
  const head = (by: InventorySort) => ({ href: sorted(by, by === sort ? (dir === "asc" ? "desc" : "asc") : usual(by)), active: by === sort && (dir === "asc" ? "ascending" as const : "descending" as const) });
  const changed = typeof sp.saved === "string" ? /^(\d{1,7})-(\d{1,7})$/.exec(sp.saved) : null;

  async function mode() {
    const { rows, page } = await reading;
    const to = { page: page > 1 ? String(page) : undefined };
    if (counting) return <Link href={href({ ...to, mode: undefined })} className={buttonVariants({ variant: "outline" })}>Selesai</Link>;
    return rows.some((v) => v.trackStock) && <Link href={href({ ...to, mode: "hitung" })} className={buttonVariants({ variant: "outline" })}><ClipboardListIcon data-icon="inline-start" aria-hidden />Hitung stok</Link>;
  }

  async function stock() {
    const [{ rows, counts, total, page, pages, value }, history] = await Promise.all([reading, listStockAdjustments(scope, older + 1)]);
    const log = history.slice(0, older);
    const recentLog = log.slice(0, 3);
    const restLog = log.slice(3);
    const nextLog = history.length > older ? LOG_STEPS.find((n) => n > older) : undefined;
    const any = counts.all > 0 || !!q || !!status; // a store without variants shows no toolbar
    const covers = await coverImages(scope, [...new Set(rows.map((v) => v.productId))]);
    const counted = rows.filter((v) => v.trackStock);
    const paged = { page: page > 1 ? String(page) : undefined, riwayat: older > LOG_STEPS[0] ? String(older) : undefined };
    const here = href(paged);
    const priced = can(scope, "catalog.write");
    const named = (v: (typeof rows)[number]) => `${v.productTitle} ${v.variantTitle}`;
    const cover = (v: (typeof rows)[number]) => (v.coverDays === null ? "–" : `${angka(v.coverDays)} hari`);
    // The form as a page of its own: only a browser without JavaScript follows the link of a stock number.
    const adjusting = write && !counting ? rows.find((v) => String(v.variantId) === sp.atur && v.trackStock) : undefined;

    return (
      <>
        {adjusting && (
          <form action={adjustStockAction.bind(null, adjusting.variantId, here)} aria-label={`Ubah stok ${named(adjusting)}`} className="grid max-w-80 gap-4 text-sm">
            <CsrfField />
            <input type="hidden" name="seen" value={adjusting.stock} />
            <p className="font-medium">{named(adjusting)}, stok {adjusting.stock}</p>
            <StockFields id="atur" name={named(adjusting)} />
            <div className="flex gap-2"><SubmitButton>Simpan</SubmitButton><Link href={here} className={buttonVariants({ variant: "ghost" })}>Batal</Link></div>
          </form>
        )}
        {any && !counting && (
          <div className="grid grid-cols-1 gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <FilterTabs
              label="Filter inventaris"
              current={current}
              items={[
                { value: "", label: "Semua", href: href({ tab: undefined, sort: undefined, dir: undefined }), count: counts.all },
                { value: "menipis", label: "Menipis", href: href({ tab: "menipis", sort: undefined, dir: undefined }), count: counts.low },
                { value: "habis", label: "Stok habis", href: href({ tab: "habis", sort: undefined, dir: undefined }), count: counts.soldOut },
              ]}
            />
            <p className="text-sm text-muted-foreground tabular-nums" data-testid="list-total">{angka(total)} varian{value && value.known > 0 && <span data-testid="stock-value"> · Nilai stok {rupiah(value.idr)}{value.missing > 0 && `, ${angka(value.missing)} tanpa harga modal`}</span>}</p>
            </div>
            {current === "menipis" && <p className="text-sm text-muted-foreground">Sisa {LOW_STOCK_LIMIT} atau kurang, atau habis dalam {LOW_STOCK_DAYS} hari.</p>}
            <ListToolbar
              key={current}
              action={LIST}
              keep={{ tab: current || undefined, sort: sort === first ? undefined : sort, dir: dir === usual(sort) ? undefined : dir }}
              found={{ count: total, noun: "varian" }}
              search={{ value: q, label: "Cari produk, varian, atau SKU", placeholder: "Cari produk, varian, atau SKU" }}
              filters={[{ name: "status", label: "Status produk", icon: <BoxIcon />, value: statusFilter, options: PRODUCT_STATUSES }]}
            >
              <SortMenu value={sort} options={[first, ...INVENTORY_SORTS.filter((s) => s !== first)].map((s) => ({ value: s, label: SORT_LABEL[s], href: sorted(s) }))} />
            </ListToolbar>
          </div>
        )}
        {counting ? (
          // The key is the address, not the rows: a save may empty this tab, and the form keeps its result and the rows it refused.
          <StockCountForm
            key={[current, q, statusFilter, sort, dir, sp.page].join("|")}
            rows={counted.map((v) => ({ variantId: v.variantId, productId: v.productId, name: v.productTitle, detail: `${v.variantTitle}${v.sku ? ` · SKU ${v.sku}` : ""}${v.reserved ? ` · ${angka(v.reserved)} dipesan` : ""}`, unchecked: v.unchecked, stock: v.stock, cover: coverThumb(v.productId, covers.get(v.productId)) }))}
          />
        ) : !any ? (
          <EmptyState
            title="Belum ada varian"
            action={can(scope, "catalog.write") && <Link href="/seller/products/new" className={buttonVariants()}>Tambah produk</Link>}
          >
            Tambah produk dulu, lalu atur stoknya di sini.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState
            filtered
            title={q ? `Tidak ada varian yang cocok dengan “${q}”` : current === "habis" ? "Tidak ada stok yang habis" : current === "menipis" ? "Tidak ada stok yang menipis" : "Tidak ada varian yang cocok"}
            action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua varian</Link>}
          >
            {q ? "Coba nama produk, varian, atau SKU." : "Coba tab atau status produk lain."}
          </EmptyState>
        ) : (
          <Table stickyHeader cards>
            <caption className="sr-only">Daftar stok varian</caption>
            <TableHeader>
              <TableRow>
                <SortHead {...head("name")}>Produk dan varian</SortHead>
                <SortHead numeric {...head("price")}>Harga</SortHead>
                <SortHead numeric {...head("sold")}>Terjual 30 hari</SortHead>
                <SortHead numeric {...head("cover")}>Cukup untuk</SortHead>
                <TableHead numeric>Dipesan</TableHead>
                <SortHead numeric {...head("stock")}>Stok</SortHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((v) => {
                const out = v.trackStock && v.stock === 0;
                return (
                  <TableRow key={v.variantId} href={`/seller/products/${v.productId}`} data-testid={`variant-${v.variantId}`}>
                    <TableCell place="name" className="w-full max-w-0 sm:min-w-56">
                      <div className="flex items-center gap-3">
                        <Thumb seed={v.productId} src={coverThumb(v.productId, covers.get(v.productId))} />
                        <div className="min-w-0 flex-1">
                          <Link href={`/seller/products/${v.productId}`} title={v.productTitle} className="block truncate font-medium underline-offset-4 hover:underline">{v.productTitle}</Link>
                          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                            <span className="min-w-0 truncate"><span className="sr-only">· </span>{v.variantTitle}{v.sku && ` · SKU ${v.sku}`}</span>
                            {v.productStatus !== "active" && <StatusBadge label={productStatusLabel[v.productStatus]} tone={productStatusTone[v.productStatus]} />}
                          </span>
                          {v.unchecked > 0 && <span className="block text-xs font-medium text-warning" data-testid="unchecked">{angka(v.unchecked)} retur belum dicek</span>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell numeric>{priced ? <CellEdit field="price" name={named(v)} productId={v.productId} variantId={v.variantId} value={v.price} /> : rupiah(v.price)}</TableCell>
                    <TableCell numeric className="text-muted-foreground">{v.sold30 ? angka(v.sold30) : "–"}</TableCell>
                    <TableCell numeric className={v.coverDays !== null && v.coverDays <= LOW_STOCK_DAYS ? "text-warning" : "text-muted-foreground"} data-testid="cover">{cover(v)}</TableCell>
                    <TableCell numeric className="text-muted-foreground" data-testid="reserved">{v.reserved ? angka(v.reserved) : "–"}</TableCell>
                    <TableCell place="state" className="text-xs text-muted-foreground tabular-nums sm:hidden">
                      {v.sold30 ? (
                        <>
                          {angka(v.sold30)} terjual 30h
                          {v.coverDays !== null && (
                            <> · <span className={v.coverDays <= LOW_STOCK_DAYS ? "font-medium text-warning" : undefined}>sisa {cover(v)}</span></>
                          )}
                        </>
                      ) : "Belum terjual 30h"}
                      {v.reserved > 0 && ` · ${angka(v.reserved)} dipesan`}
                    </TableCell>
                    <TableCell place="amount" numeric>
                      {out ? <StatusBadge label="Habis" tone="destructive" className="mr-2" /> : <span className="text-xs text-muted-foreground sm:hidden">Stok </span>}
                      {!v.trackStock ? <span className="text-muted-foreground" data-testid="stock">Tak terbatas</span>
                      : write ? <StockEdit variantId={v.variantId} name={named(v)} stock={v.stock} lowLimit={LOW_STOCK_LIMIT} keep={current !== ""} href={`${here}${here.includes("?") ? "&" : "?"}atur=${v.variantId}`}><StockFields id={`stok-${v.variantId}`} name={named(v)} /></StockEdit>
                      : <strong className={out ? "font-semibold text-destructive" : v.trackStock && v.stock <= LOW_STOCK_LIMIT ? "font-semibold text-warning" : "font-semibold"} data-testid="stock">{v.stock}</strong>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager page={page} pages={pages} total={total} noun="varian" href={(to) => href({ page: to > 1 ? String(to) : undefined })} />

        <ConsoleSection
          id="log"
          title="Riwayat penyesuaian"
        >
          {log.length === 0 ? (
            <Nothing>Belum ada penyesuaian stok.</Nothing>
          ) : (
            <>
              <ol className="divide-y text-sm">
                {recentLog.map((l) => (
                  <li key={l.id} className="grid gap-0.5 py-2.5 first:pt-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-x-4">
                    <div className="grid min-w-0 gap-0.5">
                      <span className="font-medium [overflow-wrap:anywhere]">{l.productTitle} · {l.variantTitle}</span>
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        <Reason text={l.reason} orderId={l.orderId} /> · <time dateTime={l.createdAt.toISOString()}>{tanggal(l.createdAt)}</time> · {l.actorName ?? "–"}
                      </p>
                    </div>
                    <strong className={`shrink-0 tabular-nums sm:text-right ${l.delta < 0 ? "text-destructive" : "text-success"}`}>
                      {l.delta > 0 ? `+${angka(l.delta)}` : angka(l.delta)}
                    </strong>
                  </li>
                ))}
              </ol>
              {(restLog.length > 0 || nextLog) && (
                <Disclosure title={`Lihat ${angka(restLog.length)} riwayat sebelumnya`} open={older > LOG_STEPS[0]}>
                  {restLog.length > 0 && (
                    <ol className="divide-y text-sm">
                      {restLog.map((l) => (
                        <li key={l.id} className="grid gap-0.5 py-2.5 first:pt-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-x-4">
                          <div className="grid min-w-0 gap-0.5">
                            <span className="font-medium [overflow-wrap:anywhere]">{l.productTitle} · {l.variantTitle}</span>
                            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                              <Reason text={l.reason} orderId={l.orderId} /> · <time dateTime={l.createdAt.toISOString()}>{tanggal(l.createdAt)}</time> · {l.actorName ?? "–"}
                            </p>
                          </div>
                          <strong className={`shrink-0 tabular-nums sm:text-right ${l.delta < 0 ? "text-destructive" : "text-success"}`}>
                            {l.delta > 0 ? `+${angka(l.delta)}` : angka(l.delta)}
                          </strong>
                        </li>
                      ))}
                    </ol>
                  )}
                  {nextLog && (
                    <Link href={`${href({ ...paged, riwayat: String(nextLog) })}#log`} scroll={false} className={buttonVariants({ variant: "outline", className: "justify-self-start max-sm:h-11" })}>
                      Muat riwayat lebih lama
                    </Link>
                  )}
                  {!nextLog && history.length > older && <p className="text-xs text-muted-foreground">Menampilkan {older} penyesuaian terakhir.</p>}
                </Disclosure>
              )}
            </>
          )}
        </ConsoleSection>
      </>
    );
  }

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={counting ? "Hitung stok" : "Inventaris"}
        description={counting && "Isi jumlah di rak. Barang untuk pesanan yang belum dikirim dan barang retur yang belum dicek jangan ikut dihitung."}
        action={write && <Streamed>{mode()}</Streamed>}
        more={[!counting && { label: "Unduh CSV", icon: <DownloadIcon />, href: href().replace(LIST, `${LIST}/export`), external: true, note: `Maksimal ${angka(INVENTORY_CSV_MAX_ROWS)} varian` }]}
      />
      <Notice error={sp.error} saved={sp.saved} savedText={changed ? `Stok ${changed[1]} jadi ${changed[2]}.` : undefined} />
      <Streamed shape="list">{stock()}</Streamed>
    </section>
  );
}
