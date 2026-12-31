import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SidePanel } from "@/components/side-panel";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { angka, rupiah, tanggal } from "@/lib/format";
import { ChevronRightIcon, PencilIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { undoAction } from "../../undo";
import { PromotionEditor } from "../editor";
import { byRunState, listHref, promotionPage, ReadOnly, RunBadge, runState, SwitchMenu, wib } from "../shared";

export const metadata = { title: "Flash sale — Bukalaris" };
const PATH = "/seller/promotions/flash-sales";

const GROUPS: { label: string; states: ReturnType<typeof runState>[] }[] = [
  { label: "Berjalan", states: ["active"] },
  { label: "Terjadwal", states: ["planned"] },
  { label: "Selesai", states: ["ended", "used", "off"] },
];
const rank = (s: Parameters<typeof runState>[0]) => GROUPS.findIndex((g) => g.states.includes(runState(s)));

export default async function FlashSalesPage({ searchParams }: PageProps<"/seller/promotions/flash-sales">) {
  const sp = await searchParams;
  const { data, writable, stoppable, readOnly, choices } = await promotionPage();
  const tabs = byRunState(data.sales, sp.tab, PATH);
  const list = pageOf([...tabs.shown].sort((a, b) => rank(a) - rank(b)), parsePage(sp.page));
  const toPage = (n: number) => listHref(PATH, tabs.current.value, n);
  const variants = new Map(data.variants.map((v) => [v.id, v]));
  const title = new Map(data.products.map((p) => [p.id, p.title]));
  const editing = writable && typeof sp.panel === "string" ? data.sales.find((r) => `edit-${r.id}` === sp.panel) : undefined;
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Flash sale"
        action={writable && (
          <SidePanel name="baru" title="Flash sale baru" wide trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Tambah flash sale</>}>
            <PromotionEditor type="flash" {...choices} initial={{ status: "active" }} />
          </SidePanel>
        )}
      />
      <Notice error={sp.error} saved={sp.saved} savedText={sp.saved === "urung" ? "Perubahan diurungkan." : undefined} undo={undoAction} />
      {readOnly && <ReadOnly>{readOnly}</ReadOnly>}
      {data.sales.length > 0 && <FilterTabs label="Filter status flash sale" current={tabs.current.value} items={tabs.items} />}
      {data.sales.length === 0 ? (
        <EmptyState title="Belum ada flash sale">Jual varian dengan harga khusus selama jadwalnya.</EmptyState>
      ) : tabs.shown.length === 0 ? (
        <EmptyState filtered title={`Tidak ada flash sale berstatus “${tabs.current.label}”`} action={<Link href={PATH} className={buttonVariants({ variant: "outline" })}>Lihat semua</Link>}>Coba tab lain.</EmptyState>
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Daftar flash sale</caption>
          <TableHeader>
            <TableRow><TableHead>Flash sale</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Tindakan</span></TableHead></TableRow>
          </TableHeader>
          {GROUPS.map(({ label, states }) => {
            const sales = list.rows.filter((s) => states.includes(runState(s)));
            return sales.length > 0 && (
              <TableBody key={label} aria-label={label}>
                {!tabs.current.value && <TableRow className="hover:bg-transparent max-sm:py-0!"><th colSpan={3} scope="rowgroup" className="px-3 pt-6 pb-2 max-sm:block text-left text-sm font-semibold">{label}</th></TableRow>}
                {sales.map((s) => {
                  const rows = data.items.filter((i) => i.flashSaleId === s.id).map((i) => ({ ...i, variant: variants.get(i.variantId) }));
                  const names = [...new Set(rows.map((i) => (i.variant && title.get(i.variant.productId)) ?? "Produk"))];
                  const capped = rows.filter((i) => i.stockCap !== null);
                  const sold = rows.reduce((n, i) => n + i.soldCount, 0);
                  const cap = capped.length === rows.length ? `${angka(sold)} dari ${angka(capped.reduce((n, i) => n + i.stockCap!, 0))} terjual` : `${angka(sold)} terjual, ${capped.length ? "sebagian tanpa batas" : "tanpa batas stok"}`;
                  return (
                    <TableRow key={s.id} current={s.id === editing?.id} data-testid="flash-row">
                      <TableCell place="name" className="w-full max-w-0 align-top">
                        <details className="group min-w-0">
                          {/* Two lines whatever the number of variants; the prices are inside. */}
                          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                            <span className="flex min-w-0 items-center gap-1.5"><ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" /><span className="truncate font-medium">{s.title}</span><span className="shrink-0 text-xs text-muted-foreground max-sm:hidden">sampai {tanggal(s.endsAt)}</span></span>
                            <span className="block truncate pl-5.5 text-xs text-muted-foreground tabular-nums" title={names.join(", ")}>{cap} · {names.slice(0, 2).join(", ")}{names.length > 2 && ` +${names.length - 2}`}</span>
                          </summary>
                          <p className="mt-3 pl-5.5 text-xs text-muted-foreground">{tanggal(s.startsAt)} sampai {tanggal(s.endsAt)}</p>
                          <ul className="mt-1 grid gap-2 pl-5.5 whitespace-normal" aria-label={`Varian ${s.title}`}>
                            {rows.map((i) => (
                              <li key={i.variantId} className="flex flex-wrap items-baseline justify-between gap-x-4 tabular-nums">
                                <span className="min-w-0 break-words">{(i.variant && title.get(i.variant.productId)) ?? "Produk"} · {i.variant?.title ?? `Varian ${i.variantId}`}</span>
                                <span className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{rupiah(i.salePriceIdr)}</span>{i.variant && <> dari {rupiah(i.variant.price)}</>} · {angka(i.soldCount)}{i.stockCap !== null ? ` dari ${angka(i.stockCap)}` : ""} terjual</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </TableCell>
                      <TableCell place="state" className="align-top"><RunBadge rule={s} /></TableCell>
                      <TableCell place="menu" className="text-right align-top">
                        {(writable || (stoppable && s.status === "active")) && <SwitchMenu kind="flash" rule={s} name={s.title} back={toPage(list.page)} more={writable ? [{ label: "Ubah", icon: <PencilIcon />, href: listHref(PATH, tabs.current.value, list.page, `edit-${s.id}`) }] : []} />}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            );
          })}
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="flash sale" href={toPage} />
      {editing && (
        <SidePanel name={`edit-${editing.id}`} title={`Ubah ${editing.title}`} wide>
          <PromotionEditor key={editing.id} type="flash" id={editing.id} {...choices} items={data.items.filter((i) => i.flashSaleId === editing.id).map((i) => ({ variantId: i.variantId, salePriceIdr: i.salePriceIdr, stockCap: i.stockCap }))} initial={{ title: editing.title, startsAt: wib(editing.startsAt), endsAt: wib(editing.endsAt), status: editing.status }} />
        </SidePanel>
      )}
    </section>
  );
}
