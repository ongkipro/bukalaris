import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { SortHead } from "@/components/sort-head";
import { StatusBadge } from "@/components/status-badge";
import { DummyImage } from "@/components/dummy-image";
import { Thumb } from "@/components/thumb";
import { ViewSwitch } from "@/components/view-switch";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { isUndo } from "@/lib/notice-token.mts";
import { productStatusLabel, productStatusTone } from "@/lib/status";
import { storefrontHome } from "@/lib/storefront";
import { can, CATALOG_SORTS, coverImages, getProduct, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, IMPORT_TEMPLATE, LOW_STOCK_LIMIT, mediaWidths, PRODUCT_GAPS, productPage, type CatalogSort } from "@bukalaris/db";
import { ArchiveIcon, BoxIcon, CopyIcon, CopyPlusIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, ImagePlusIcon, ListTodoIcon, PencilIcon, PlusIcon, UploadIcon } from "lucide-react";
import Link from "next/link";
import { duplicateProductAction, productStatusAction } from "../actions";
import { undoAction } from "../undo";
import { SortMenu } from "@/components/sort-menu";
import { CellEdit } from "./cell-edit";
import { ImportForm } from "./import-form";
import { ProductPicks } from "./product-picks";
import { VariantCells } from "./variant-cells";

export const metadata = { title: "Produk — Bukalaris" };

const TABS = [
  { value: "", label: "Semua" },
  { value: "active", label: "Aktif" },
  { value: "draft", label: "Draf" },
  { value: "archived", label: "Diarsipkan" },
  { value: "habis", label: "Stok habis" },
] as const;

const KINDS = [{ value: "physical", label: "Barang fisik" }, { value: "digital", label: "Produk digital" }] as const;
const GAP_LABEL = { perlu: "Perlu dilengkapi", foto: "Tanpa foto" } as const;
const SORT_LABEL: Record<CatalogSort, string> = { newest: "Terbaru", name: "Nama A–Z", price: "Harga terendah", stock: "Stok paling sedikit", sold: "Paling laku", cover: "Paling cepat habis" };
type Product = Awaited<ReturnType<typeof productPage>>["products"][number];
const SAVED: Record<string, string> = { active: "Produk sekarang tampil di toko.", draft: "Produk disembunyikan dari toko.", archived: "Produk diarsipkan.", impor: "Produk dari file tersimpan sebagai draf.", varian: "Harga dan stok tersimpan.", urung: "Perubahan diurungkan." };
/** Which way a sort runs when the address does not say. */
const usual = (sort: CatalogSort) => (sort === "sold" ? "desc" : "asc");

export default async function ProductsPage({ searchParams }: PageProps<"/seller/products">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const kind = KINDS.find((k) => k.value === sp.kind)?.value;
  const gap = PRODUCT_GAPS.find((g) => g === sp.kelengkapan);
  const grid = sp.view === "grid";
  const sort = CATALOG_SORTS.find((s) => s === sp.sort) ?? "newest";
  const dir = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : usual(sort);
  const { products, counts, total, page, pages } = await productPage(scope, { tab: tab.value || undefined, q, kind, gap, sort, dir, page: parsePage(sp.page) });
  const any = counts.all > 0 || !!q || !!kind || !!gap; // an empty catalogue shows no toolbar
  const write = can(scope, "catalog.write");
  const covers = await coverImages(scope, products.map((p) => p.id));
  const home = await storefrontHome(scope.storeSlug);
  const href = (t: string, to = 1, view = grid ? "grid" : "", by: CatalogSort = sort, way: "asc" | "desc" = by === sort ? dir : usual(by)) => {
    const query = new URLSearchParams(Object.entries({ view, tab: t, q, kind: kind ?? "", kelengkapan: gap ?? "", sort: by === "newest" ? "" : by, dir: by === "newest" || way === usual(by) ? "" : way, page: to > 1 ? String(to) : "" }).filter(([, v]) => v));
    return query.size ? `/seller/products?${query}` : "/seller/products";
  };
  const here = href(tab.value, page);
  const editId = write && typeof sp.panel === "string" ? Number(/^varian-(\d{1,15})$/.exec(sp.panel)?.[1]) : NaN;
  const editing = products.some((p) => p.id === editId && p.variants > 1) ? await getProduct(scope, editId) : null;
  const panelHref = (id: number) => `${here}${here.includes("?") ? "&" : "?"}panel=varian-${id}`;
  const head = (by: CatalogSort) => ({ href: href(tab.value, 1, undefined, by, by === sort ? (dir === "asc" ? "desc" : "asc") : usual(by)), active: by === sort && (dir === "asc" ? "ascending" as const : "descending" as const) });
  const stockText = (p: Product) => (p.hasUnlimitedStock ? "Tak terbatas" : angka(p.stock ?? 0));
  const out = (p: Product) => !p.hasUnlimitedStock && !p.stock;
  const low = (p: Product) => !p.hasUnlimitedStock && (p.stock ?? 0) > 0 && (p.stock ?? 0) <= LOW_STOCK_LIMIT;
  /** Under the stock while the list is sorted by it. */
  const lasts = (p: Product) => sort === "cover" && p.coverDays !== null && `cukup ${angka(p.coverDays)} hari`;
  const count = (p: Product) => `${angka(p.variants)} varian`;
  /** One variant is edited in the cell, several in the panel beside the list. */
  const cell = (p: Product, field: "price" | "stock") => {
    if (field === "stock" && p.hasUnlimitedStock) return stockText(p);
    const value = field === "price" ? (p.minPrice ?? 0) : (p.stock ?? 0);
    const shown = field === "price" ? rupiah(p.minPrice) : stockText(p);
    if (!write || (field === "stock" && !can(scope, "inventory.write"))) return shown;
    if (p.onlyVariantId) return <CellEdit field={field} name={p.title} productId={p.id} variantId={p.onlyVariantId} value={value} />;
    if (!p.variants) return shown;
    return (
      <Link href={panelHref(p.id)} scroll={false} aria-label={`Ubah harga dan stok ${count(p)} ${p.title}, sekarang ${field === "price" ? "mulai " : ""}${shown}`} className="-mr-2 inline-flex min-h-8 items-center gap-1 rounded-md px-2 ring-inset hover:bg-background hover:ring-1 hover:ring-input max-sm:min-h-11">
        {field === "price" && <span className="text-xs text-muted-foreground">mulai</span>}{shown}
      </Link>
    );
  };
  const add = <Link href="/seller/products/new" className={buttonVariants()}><PlusIcon data-icon="inline-start" aria-hidden />Tambah produk</Link>;
  const statusItems = (p: Product) => [
    p.status !== "active" && { label: "Tampilkan di toko", icon: <EyeIcon />, action: productStatusAction.bind(null, p.id, "active", here), separated: true },
    p.status === "active" && { label: "Sembunyikan (draf)", icon: <EyeOffIcon />, action: productStatusAction.bind(null, p.id, "draft", here), separated: true },
    p.status !== "archived" && { label: "Arsipkan", icon: <ArchiveIcon />, action: productStatusAction.bind(null, p.id, "archived", here), danger: true },
  ];
  const statusOf = (p: Product) => {
    const badge = <StatusBadge label={productStatusLabel[p.status]} tone={productStatusTone[p.status]} />;
    return write ? <RowMenu label={`Ubah status ${p.title}: ${productStatusLabel[p.status]}`} status={badge} items={statusItems(p)} /> : badge;
  };
  const menuOf = (p: Product) => (
    <RowMenu
      label={`Aksi untuk ${p.title}`}
      items={[
        { label: write ? "Ubah produk" : "Buka produk", icon: write ? <PencilIcon /> : <EyeIcon />, href: `/seller/products/${p.id}` },
        p.status === "active" && { label: "Lihat di toko", icon: <ExternalLinkIcon />, href: `${home}/produk/${p.slug ?? p.catalogId}`, external: true },
        p.status === "active" && { label: "Salin tautan", icon: <CopyIcon />, copy: `${home}/produk/${p.slug ?? p.catalogId}` },
        write && !covers.get(p.id) && { label: "Tambah foto", icon: <ImagePlusIcon />, href: `/seller/products/${p.id}#gambar` },
        write && { label: "Duplikat", icon: <CopyPlusIcon />, action: duplicateProductAction.bind(null, p.id) },
        ...(write ? statusItems(p) : []),
      ]}
    />
  );
  const none = (
    <EmptyState filtered title="Tidak ada produk yang cocok" action={<Link href="/seller/products" className={buttonVariants({ variant: "outline" })}>Lihat semua produk</Link>}>
      {q ? `Tidak ada nama, SKU, atau ID “${q}” di tab ini.` : "Coba tab atau filter lain."}
    </EmptyState>
  );
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Produk"
        action={write && any && add}
        more={write ? [{ label: "Impor CSV", icon: <UploadIcon />, href: `${here}${here.includes("?") ? "&" : "?"}panel=impor` }] : []}
      />
      <Notice error={sp.error} saved={typeof sp.saved === "string" && (SAVED[sp.saved] || isUndo(sp.saved)) ? sp.saved : undefined} savedText={typeof sp.saved === "string" ? SAVED[sp.saved] : undefined} undo={undoAction} />
      {any && (
        <div className="grid grid-cols-1 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <FilterTabs label="Filter produk" current={tab.value} items={TABS.map((t) => ({ value: t.value, label: t.label, href: href(t.value), count: counts[t.value || "all"] }))} />
          <p className="text-sm text-muted-foreground tabular-nums" data-testid="list-total">{angka(total)} produk</p>
          </div>
          <ListToolbar
            action="/seller/products"
            keep={{ view: grid ? "grid" : undefined, tab: tab.value, sort: sort === "newest" ? undefined : sort, dir: dir === usual(sort) ? undefined : dir }}
            found={{ count: total, noun: "produk" }}
            search={{ value: q, label: "Cari nama, SKU, atau ID produk", placeholder: "Cari nama, SKU, atau ID produk" }}
            filters={[{ name: "kind", label: "Jenis", icon: <BoxIcon />, value: kind ?? "", options: KINDS }, { name: "kelengkapan", label: "Kelengkapan", icon: <ListTodoIcon />, value: gap ?? "", options: PRODUCT_GAPS.map((g) => ({ value: g, label: GAP_LABEL[g] })) }]}
          >
            <SortMenu value={sort} options={CATALOG_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s], href: href(tab.value, 1, undefined, s) }))} />
            <ViewSwitch current={grid ? "grid" : "list"} items={[{ view: "list", href: href(tab.value, page, "") }, { view: "grid", href: href(tab.value, page, "grid") }]} />
          </ListToolbar>
        </div>
      )}
      {!any ? (
        <EmptyState pose="photo" title="Belum ada produk" action={write && add}>
          Ubah statusnya jadi Aktif supaya tampil di toko.
        </EmptyState>
      ) : grid && products.length === 0 ? none : grid ? (
        <ul aria-label="Galeri produk" className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
          {products.map((p) => {
            const cover = covers.get(p.id);
            const widths = cover && mediaWidths(cover.width);
            return (
              <li key={p.id} data-testid="product-card" className="group/card relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-card transition-shadow hover:shadow-md">
                <div className="aspect-square overflow-hidden bg-muted">
                  {cover && widths ? (
                    // eslint-disable-next-line @next/next/no-img-element -- served by our own media route at the needed width
                    <img src={`/seller/products/${p.id}/media/${cover.id}?w=${widths[1] ?? widths[0]}`} alt="" width={640} height={640} loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover/card:scale-[1.03] motion-reduce:transition-none" />
                  ) : (
                    <DummyImage seed={p.id} className="size-full" />
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-3 text-sm">
                  <div className="grid gap-0.5">
                    <Link href={`/seller/products/${p.id}`} title={p.title} className="line-clamp-2 font-medium break-words after:absolute after:inset-0 after:rounded-xl">{p.title}</Link>
                    <span className="text-xs text-muted-foreground">{p.kind === "digital" && "Digital · "}{count(p)}</span>
                  </div>
                  <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 tabular-nums">
                    <span className="font-semibold"><span className="sr-only">Harga mulai </span>{rupiah(p.minPrice)}</span>
                    <span className={out(p) ? "text-xs text-destructive" : low(p) ? "text-xs text-warning" : "text-xs text-muted-foreground"}>Stok {stockText(p).toLowerCase()}{lasts(p) && `, ${lasts(p)}`}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="relative z-10 inline-flex">{statusOf(p)}</span>
                    <span className="relative z-10 -mr-1.5 inline-flex">{menuOf(p)}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <ProductPicks key={href(tab.value, parsePage(sp.page))} back={here}>
          {/* Also around an empty tab: the answer stays when every ticked product left it. */}
          {products.length === 0 ? none : <Table stickyHeader cards>
            <caption className="sr-only">Daftar produk</caption>
            <TableHeader>
              <TableRow>
                {write && <TableHead className="w-8 pr-0"><Checkbox data-row-pick="all" aria-label="Pilih semua produk di halaman ini" className="align-middle" /></TableHead>}
                <SortHead {...head("name")}>Produk</SortHead>
                <TableHead>Status</TableHead>
                <SortHead numeric {...head("price")}>Harga</SortHead>
                <SortHead numeric {...head("stock")}>Stok</SortHead>
                <SortHead numeric {...head("sold")}>Terjual 30 hari</SortHead>
                <TableHead><span className="sr-only">Tindakan</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id} href={`/seller/products/${p.id}`} current={p.id === editing?.id} data-testid="product-row">
                  {write && (
                    <TableCell place="tick" className="pr-0">
                      <label className="-m-2 inline-flex p-2 align-middle max-sm:-m-3 max-sm:p-3"><Checkbox data-row-pick="" value={p.id} aria-label={`Pilih ${p.title}`} /></label>
                    </TableCell>
                  )}
                  <TableCell place="name" className="w-full max-w-0 sm:min-w-56">
                    <div className="flex items-center gap-3">
                      <Thumb seed={p.id} src={coverThumb(p.id, covers.get(p.id))} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/seller/products/${p.id}`} title={p.title} className="block truncate font-medium underline-offset-4 hover:underline">{p.title}</Link>
                        <span className="block truncate text-xs text-muted-foreground tabular-nums">{p.kind === "digital" && "Digital · "}{count(p)}<span className="max-sm:hidden"> · {p.catalogId}</span></span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell place="state">{statusOf(p)}</TableCell>
                  <TableCell place="amount" numeric>
                    <span className={out(p) ? "text-xs text-destructive sm:hidden" : low(p) ? "text-xs text-warning sm:hidden" : "text-xs text-muted-foreground sm:hidden"}>Stok {stockText(p).toLowerCase()}{lasts(p) && `, ${lasts(p)}`} · </span>
                    {cell(p, "price")}
                  </TableCell>
                  <TableCell numeric className={out(p) ? "text-destructive" : low(p) ? "text-warning" : undefined}>{cell(p, "stock")}{lasts(p) && <span className="block text-xs text-muted-foreground" data-testid="cover">{lasts(p)}</span>}</TableCell>
                  <TableCell numeric className="text-muted-foreground">{p.sold30 ? angka(p.sold30) : "–"}</TableCell>
                  <TableCell place="menu" className="pl-0 text-right sm:w-0">{menuOf(p)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>}
        </ProductPicks>
      )}
      <Pager page={page} pages={pages} total={total} noun="produk" href={(to) => href(tab.value, to)} />
      {write && (
        <SidePanel name="impor" title="Impor produk dari CSV" wide>
          <ImportForm maxRows={IMPORT_MAX_ROWS} maxBytes={IMPORT_MAX_BYTES} template={IMPORT_TEMPLATE} />
        </SidePanel>
      )}
      {editing && (
        <SidePanel name={`varian-${editing.id}`} title="Harga dan stok" description={editing.title} wide>
          <VariantCells key={editing.id} productId={editing.id} back={here} stock={can(scope, "inventory.write")} variants={editing.variants.map(({ id, title, price, stock, trackStock, hidden }) => ({ id, title: hidden ? `${title} (disembunyikan)` : title, price, stock, trackStock }))} />
        </SidePanel>
      )}
    </section>
  );
}
