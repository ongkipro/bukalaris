import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SidePanel } from "@/components/side-panel";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bpsPercent } from "@/lib/billing";
import { undoAction } from "../undo";
import { angka, rupiah, tanggal } from "@/lib/format";
import { CopyPlusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { PromotionEditor } from "./editor";
import { byRunState, listHref, promotionPage, ReadOnly, RunBadge, runState, SwitchMenu, wib, Window } from "./shared";

export const metadata = { title: "Voucher — Bukalaris" };
const PATH = "/seller/promotions";
const scopeLabel = { collection: "koleksi tertentu", product: "produk tertentu" } as const;

const fieldsOf = (v: Awaited<ReturnType<typeof promotionPage>>["data"]["vouchers"][number]) => ({
  kind: v.kind,
  value: String(v.kind === "percent" ? v.value / 100 : v.value),
  scope: v.scope,
  productId: String(v.productId ?? ""),
  collectionId: String(v.collectionId ?? ""),
  minPurchaseIdr: String(v.minPurchaseIdr),
  maxDiscountIdr: String(v.maxDiscountIdr ?? ""),
  usageLimit: String(v.usageLimit ?? ""),
  buyerUsageLimit: String(v.buyerUsageLimit ?? ""),
  public: String(v.public),
  startsAt: wib(v.startsAt),
  endsAt: wib(v.endsAt),
  status: v.status,
});

export default async function VouchersPage({ searchParams }: PageProps<"/seller/promotions">) {
  const sp = await searchParams;
  const { data, writable, stoppable, readOnly, choices } = await promotionPage();
  const tabs = byRunState(data.vouchers, sp.tab, PATH);
  const list = pageOf(tabs.shown, parsePage(sp.page));
  const toPage = (n: number) => listHref(PATH, tabs.current.value, n);
  const panel = (name: string) => listHref(PATH, tabs.current.value, list.page, name);
  const [, what, id] = (writable && typeof sp.panel === "string" && /^(edit|salin)-(\d+)$/.exec(sp.panel)) || [];
  const chosen = data.vouchers.find((v) => String(v.id) === id);
  const editing = what === "edit" ? chosen : undefined;
  const copied = what === "salin" ? chosen : undefined;
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Voucher"
        action={writable && (
          <SidePanel name="baru" title="Voucher baru" wide trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Tambah voucher</>}>
            <PromotionEditor type="voucher" {...choices} initial={{ kind: "percent", value: "10", scope: "all", minPurchaseIdr: "0", public: "true", status: "active" }} />
          </SidePanel>
        )}
      />
      <Notice error={sp.error} saved={sp.saved} savedText={sp.saved === "urung" ? "Perubahan diurungkan." : undefined} undo={undoAction} />
      {readOnly && <ReadOnly>{readOnly}</ReadOnly>}
      {data.vouchers.length > 0 && <FilterTabs label="Filter status voucher" current={tabs.current.value} items={tabs.items} />}
      {data.vouchers.length === 0 ? (
        <EmptyState title="Belum ada voucher">Beri potongan saat checkout, lengkap dengan kuota dan jadwal.</EmptyState>
      ) : tabs.shown.length === 0 ? (
        <EmptyState filtered title={`Tidak ada voucher berstatus “${tabs.current.label}”`} action={<Link href={PATH} className={buttonVariants({ variant: "outline" })}>Lihat semua</Link>}>Coba tab lain.</EmptyState>
      ) : (
        <Table stickyHeader cards>
          <caption className="sr-only">Daftar voucher</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Voucher</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Dipakai</TableHead>
              <TableHead numeric className="sm:max-xl:hidden">Penjualan</TableHead>
              <TableHead numeric className="sm:max-xl:hidden">Total diskon</TableHead>
              <TableHead>Jadwal</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.rows.map((v) => {
              const edit = panel(`edit-${v.id}`);
              // The uses that count towards the limit; an order its buyer ended is still among the orders behind the link (D-124).
              const uses = (
                <>
                  {v.orders ? <Link href={`/seller/orders?voucher=${v.id}`} aria-label={`Buka ${angka(v.orders)} pesanan dengan voucher ${v.code}`} className="font-medium text-foreground underline underline-offset-4">{angka(v.usedCount)}</Link> : 0}
                  {v.usageLimit ? ` dari ${angka(v.usageLimit)}` : ""}
                </>
              );
              return (
                <TableRow key={v.id} {...(writable && { href: edit })} current={v.id === editing?.id} data-testid="voucher-row">
                  <TableCell place="name" className="w-full max-w-0 sm:min-w-40 xl:min-w-56">
                    {writable ? <Link href={edit} scroll={false} aria-label={`Ubah ${v.code}`} className="block truncate font-semibold underline-offset-4 hover:underline">{v.code}</Link> : <strong className="block truncate font-semibold">{v.code}</strong>}
                    <span className="block truncate text-xs text-muted-foreground">
                      <span>{v.kind === "percent" ? `Diskon ${bpsPercent(v.value)}` : v.kind === "fixed" ? `Potongan ${rupiah(v.value)}` : "Gratis ongkir kurir"}</span>
                      {[v.scope !== "all" && scopeLabel[v.scope], v.minPurchaseIdr > 0 && `min. ${rupiah(v.minPurchaseIdr)}`, v.kind === "percent" && v.maxDiscountIdr && `maks. ${rupiah(v.maxDiscountIdr)}`, v.public && "tampil di halaman promo"].filter(Boolean).map((t) => ` · ${t}`)}
                    </span>
                  </TableCell>
                  <TableCell place="state"><RunBadge rule={v} /></TableCell>
                  <TableCell numeric>
                    {uses}
                    {v.usageLimit ? <svg aria-hidden viewBox="0 0 64 4" className="mt-1.5 ml-auto block h-1 w-16 rounded-full bg-muted"><rect width={Math.min(64, (v.usedCount / v.usageLimit) * 64)} height="4" rx="2" className={v.usedCount >= v.usageLimit ? "fill-warning" : "fill-primary"} /></svg> : null}
                  </TableCell>
                  <TableCell place="amount" numeric className="sm:max-xl:hidden" data-testid="voucher-sales"><span className="text-xs text-muted-foreground sm:hidden">Penjualan </span>{rupiah(v.salesIdr)}</TableCell>
                  <TableCell numeric className="text-muted-foreground sm:max-xl:hidden" data-testid="voucher-given">{rupiah(v.discountGivenIdr)}</TableCell>
                  <TableCell className="text-xs"><Window from={v.startsAt} to={v.endsAt} /></TableCell>
                  <TableCell place="step" className="text-xs whitespace-normal text-muted-foreground tabular-nums sm:hidden">Dipakai {uses} · diskon {rupiah(v.discountGivenIdr)} · sampai {tanggal(v.endsAt)}</TableCell>
                  <TableCell place="menu" className="text-right">
                    <span className="inline-flex items-center">
                      <CopyButton value={v.code} label={`kode voucher ${v.code}`} />
                      {(writable || (stoppable && v.status === "active")) && <SwitchMenu kind="voucher" rule={v} name={`voucher ${v.code}`} back={toPage(list.page)} more={writable ? [{ label: "Duplikat", icon: <CopyPlusIcon />, href: panel(`salin-${v.id}`) }] : []} />}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="voucher" href={toPage} />
      <p className="max-w-prose text-xs text-muted-foreground">Pesanan batal tidak masuk penjualan dan total diskon. <Link href="/seller/promotions/hub#ongkir" className="underline underline-offset-4">Gratis ongkir dan pembulatan</Link></p>
      {editing && (
        <SidePanel name={`edit-${editing.id}`} title={`Ubah voucher ${editing.code}`} wide>
          <PromotionEditor key={editing.id} type="voucher" id={editing.id} {...choices} initial={fieldsOf(editing)} />
        </SidePanel>
      )}
      {copied && (
        <SidePanel name={`salin-${copied.id}`} title={`Salinan ${copied.code}`} wide>
          {/* Nothing is stored until it is saved; the code and a window that is over have to be chosen anew. */}
          <PromotionEditor key={`salin-${copied.id}`} type="voucher" {...choices} initial={{ ...fieldsOf(copied), status: "active", ...(runState(copied) === "ended" && { startsAt: "", endsAt: "" }) }} />
        </SidePanel>
      )}
    </section>
  );
}
