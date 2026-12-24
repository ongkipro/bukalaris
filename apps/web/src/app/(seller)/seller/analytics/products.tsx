import { RankBars } from "@/components/charts/rank-bars";
import { ConsoleSection, Nothing } from "@/components/console-section";
import { FilterTabs } from "@/components/filter-tabs";
import { Pager } from "@/components/pager";
import { SortHead } from "@/components/sort-head";
import { SortMenu } from "@/components/sort-menu";
import { Thumb } from "@/components/thumb";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { angka, rupiah } from "@/lib/format";
import { coverThumb } from "@/lib/media-thumb";
import { LOW_STOCK_DAYS, LOW_STOCK_LIMIT, PRODUCT_INSIGHTS_PAGE_SIZE, sellerCollectionsSales, sellerProducts, VIEWED_NOT_SOLD_MIN, type ProductInsight, type ProductInsightOnly, type ProductInsightSort } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { FACT } from "./labels";
import { Bar, Delta, Opens, persen, PHONE_ROW, PhoneLine, type PartProps } from "./parts";
import { running, shownQuery } from "./range.mts";

const SORTS: readonly { value: ProductInsightSort; label: string }[] = [
  { value: "value", label: "Nilai tertinggi" },
  { value: "units", label: "Paling laku" },
  { value: "views", label: "Paling dilihat" },
  { value: "conversion", label: "Konversi tertinggi" },
  { value: "returned", label: "Paling banyak retur" },
];
const ONLY: Record<string, ProductInsightOnly> = { stok: "low", "belum-laku": "unsold" };
export const parseOnly = (v: unknown) => (typeof v === "string" && Object.hasOwn(ONLY, v) ? v : "");
export const parseSort = (v: unknown): ProductInsightSort => SORTS.find((s) => s.value === v)?.value ?? "value";

const stockText = (p: Pick<ProductInsight, "stock" | "daysLeft">) => (p.stock === null ? "Tanpa batas" : p.stock === 0 ? "Habis" : angka(p.stock));
const daysText = (days: number | null) => (days === null ? null : days === 0 ? "kurang dari sehari" : `cukup ${angka(days)} hari`);

export async function Products({ scope, shown, now, sort, only, page }: PartProps & { sort: ProductInsightSort; only: string; page: number }) {
  const [list, collections] = await Promise.all([sellerProducts(scope, shown.range, now, { sort, only: ONLY[only], page }), sellerCollectionsSales(scope, shown.range, now)]);
  const href = (by: ProductInsightSort, to = 1, filter = only) => `/seller/analytics${shownQuery(shown, {}, { tampil: filter, urut: by === "value" ? undefined : by, page: to > 1 ? String(to) : undefined })}`;
  /** What a phone says under the name: what runs out goes before how often it was seen, and the figure the list is sorted by is always there, also 0. */
  const line = (p: ProductInsight) => {
    const low = p.stock !== null && (p.stock <= LOW_STOCK_LIMIT || (p.daysLeft !== null && p.daysLeft <= LOW_STOCK_DAYS));
    return [
      `${angka(p.units)} terjual`,
      low && (p.stock === 0 ? "stok habis" : `sisa ${angka(p.stock!)}${p.daysLeft === null ? "" : p.daysLeft ? `, ${angka(p.daysLeft)} hari` : ", kurang dari sehari"}`),
      sort === "views" ? `${p.views === null ? "—" : angka(p.views)} dilihat`
        : sort === "returned" ? `${angka(p.returnedUnits)} diretur`
        : sort === "conversion" ? `konversi ${persen(p.conversionBps)}`
        : !low && ([p.views, "dilihat"] as const),
      sort !== "returned" && ([p.returnedUnits, "diretur"] as const),
    ];
  };
  const head = (by: ProductInsightSort) => ({ numeric: true, href: href(by), active: sort === by && ("descending" as const) });
  // The rows are sorted by it, so the first has the most of this page. Returns are a loss: a long bar would read as an achievement.
  const figure = { value: "valueIdr", units: "units", views: "views", conversion: "conversionBps", returned: "returnedUnits" } as const;
  const most = Math.max(1, ...list.rows.map((p) => p[figure[sort]] ?? 0));
  const bar = (by: ProductInsightSort, p: ProductInsight) => by === sort && by !== "returned" && <Bar value={p[figure[by]] ?? 0} max={most} />;

  return (
    <>
      <ConsoleSection id="produk" title="Penjualan per produk" data-testid="analytics-products" action={list.total > 1 && <div className="lg:hidden"><SortMenu value={sort} options={SORTS.map((s) => ({ ...s, href: href(s.value) }))} /></div>}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <FilterTabs label="Filter produk" current={only} items={[
            { value: "", label: "Semua", href: href(sort, 1, ""), count: list.counts.all },
            { value: "stok", label: FACT.lowStock, href: href(sort, 1, "stok"), count: list.counts.low },
            { value: "belum-laku", label: FACT.viewedNotSold, href: href(sort, 1, "belum-laku"), count: list.counts.unsold },
          ]} />
          {only === "stok" && <span className="text-sm"><Opens href="/seller/inventory?tab=menipis">Atur stok per varian</Opens></span>}
        </div>
        {list.rows.length === 0 ? <Nothing>{only === "stok" ? "Tidak ada stok yang menipis." : only ? `Tidak ada produk yang dilihat ${VIEWED_NOT_SOLD_MIN} kali tanpa terjual.` : "Belum ada produk aktif."}</Nothing> : (
          <>
            <Table className="max-md:block">
              <caption className="sr-only">Produk di periode ini, {SORTS.find((s) => s.value === sort)!.label.toLowerCase()} dulu</caption>
              <TableHeader className="max-md:sr-only">
                <TableRow>
                  <TableHead>Produk</TableHead>
                  <SortHead {...head("views")}>Dilihat</SortHead>
                  <TableHead numeric className="max-xl:hidden">Keranjang</TableHead>
                  <SortHead {...head("units")}>Terjual</SortHead>
                  <SortHead {...head("conversion")} title={`Pesanan dibanding berapa kali produk dilihat, mulai ${VIEWED_NOT_SOLD_MIN} kali dilihat`}>Konversi</SortHead>
                  <SortHead {...head("returned")} className="max-lg:hidden">Diretur</SortHead>
                  <TableHead numeric className="max-md:hidden">Stok</TableHead>
                  <SortHead {...head("value")}>Nilai barang</SortHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {list.rows.map((p) => (
                  <TableRow key={p.productId} href={`/seller/products/${p.productId}`} className={PHONE_ROW}>
                    <TableCell className="w-full max-w-0 whitespace-normal max-md:max-w-none max-md:pr-0!">
                      <div className="flex items-center gap-3">
                        <Thumb seed={p.productId} src={coverThumb(p.productId, p.cover ?? undefined)} />
                        <div className="grid min-w-0 gap-0.5">
                          <Link href={`/seller/products/${p.productId}`} title={p.title} className="truncate font-medium underline-offset-4 hover:underline">{p.title}</Link>
                          <PhoneLine parts={line(p)} />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell numeric className="max-md:hidden">{p.views === null ? "—" : angka(p.views)}{bar("views", p)}</TableCell>
                    <TableCell numeric className="max-xl:hidden">{p.cartAdds === null ? "—" : angka(p.cartAdds)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{angka(p.units)}{bar("units", p)}</TableCell>
                    <TableCell numeric className="max-md:hidden">{persen(p.conversionBps)}{bar("conversion", p)}</TableCell>
                    <TableCell numeric className="max-lg:hidden">{angka(p.returnedUnits)}</TableCell>
                    <TableCell numeric className="max-md:hidden">
                      <span className={cn("block", p.stock === 0 && "text-destructive")}>{stockText(p)}</span>
                      {p.stock !== 0 && p.daysLeft !== null && <span className="block text-xs text-muted-foreground">{daysText(p.daysLeft)}</span>}
                    </TableCell>
                    <TableCell numeric>
                      <span className="block font-medium">{rupiah(p.valueIdr)}</span>
                      {!running(shown) && <Delta now={p.valueIdr} before={p.prevValueIdr} />}
                      {bar("value", p)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pager page={list.page} pages={list.pages} total={list.total} size={PRODUCT_INSIGHTS_PAGE_SIZE} noun="produk" href={(to) => href(sort, to)} />
          </>
        )}
      </ConsoleSection>

      <ConsoleSection id="koleksi" title="Penjualan per koleksi" description={collections.length > 1 && "Produk di beberapa koleksi dihitung di tiap koleksinya."} data-testid="analytics-collections">
        {collections.length === 0 ? <Nothing>Belum ada produk terjual di periode ini.</Nothing> : (
          <RankBars label="Nilai barang per koleksi" unit="rupiah" rows={collections.map((c) => ({ key: c.collectionId ?? "none", label: c.name, value: c.valueIdr, note: `${angka(c.units)} terjual`, href: c.collectionId === null ? undefined : `/seller/collections/${c.collectionId}` }))} />
        )}
      </ConsoleSection>
    </>
  );
}
