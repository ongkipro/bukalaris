import { KeepForm } from "@/components/keep-form";
import { Facts } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { PanelBody } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { StorePicker } from "@/components/store-picker";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invoiceStatusLabel, invoiceStatusTone, termLabel } from "@/lib/billing";
import { consoleGate } from "@/lib/console-gate";
import { rupiah, tanggalIso, tanggalSaja } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { compState, consoleInvoices, operatorNextInvoice, type OperatorScope, type StoreChoice } from "@bukalaris/db";
import { GiftIcon, PlusIcon, ReceiptIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { FreePeriod } from "../stores/free-period";
import { openedAt } from "../opened-from";
import { createInvoiceAction } from "./actions";
import { INVOICE_STATUS, invoiceListFilter } from "./list-filter";
import { HashTab } from "./hash-tab";
import { PlanTab } from "./plan-tab";
import { StoresTab } from "./stores-tab";

export const metadata = { title: "Langganan" };

const TABS = [["tagihan", "Tagihan"], ["toko", "Toko"], ["paket", "Paket"]] as const;
const PLAN_PANELS = ["harga", "batal-harga", "hari", "ppn", "perusahaan", "rekening", "cron"];
const SAVED: Record<string, string> = { comp_asked: "Masa gratis diajukan. Orang kedua memutuskannya di Persetujuan.", comp_granted: "Masa gratis berjalan." };

async function CompFor({ op, store }: { op: OperatorScope; store: StoreChoice }) {
  if ((await operatorNextInvoice(op, store.id)).kind === "vip") return <p data-testid="comp-vip" className="text-sm">Toko ini VIP, sudah gratis.</p>;
  return <FreePeriod from="billing" storeId={store.id} storeName={store.name} comp={await compState(op, store.id)} />;
}

async function InvoiceFor({ op, store }: { op: OperatorScope; store: StoreChoice }) {
  const next = await operatorNextInvoice(op, store.id);
  if (next.kind === "vip") return <p data-testid="period-taken">Toko ini VIP, jadi tidak ditagih.</p>;
  if (next.kind === "covered") return <p data-testid="period-taken">Masa aktif toko ini masih berjalan. Tagihan berikutnya mulai {tanggalIso(next.start)} dan bisa dibuat sejak {tanggalSaja(next.opensAt)}.</p>;
  const { pending } = next;
  return (
    <>
      {pending && (
        <p data-testid="period-taken">
          <Link href={`/admin/billing/invoices/${pending.id}`} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">Sudah ada tagihan {termLabel(pending.termMonths)}, {rupiah(pending.totalIdr)}</Link>. Pilihan lain menggantikannya.
        </p>
      )}
      {next.offers.length === 0 ? <p>PPN menyala tanpa kebijakan yang berlaku, jadi tagihan belum bisa dibuat.</p> : (
        <KeepForm action={createInvoiceAction.bind(null, store.id)} className="grid gap-5" aria-label="Buat tagihan manual">
          <div className="grid gap-1.5">
            <Label htmlFor="termMonths">Lama langganan</Label>
            <NativeSelect id="termMonths" name="termMonths" defaultValue={next.term}>{next.offers.map((o) => <option key={o.termMonths} value={o.termMonths}>{termLabel(o.termMonths)} · {rupiah(o.totalIdr)}</option>)}</NativeSelect>
          </div>
          <Facts items={[["Mulai", tanggalIso(next.start)]]} />
          <div className="grid gap-1.5"><Label htmlFor="reason">Alasan</Label><Input id="reason" name="reason" required minLength={5} maxLength={500} /></div>
          <div><SubmitButton>Buat tagihan</SubmitButton></div>
        </KeepForm>
      )}
    </>
  );
}

export default async function AdminBillingPage({ searchParams }: PageProps<"/admin/billing">) {
  const g = await consoleGate("/admin/billing");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const params = await searchParams;
  const { error, saved, created } = params;
  // `?after=` paged the store list before it had numbered pages.
  const tab = TABS.find(([t]) => t === params.tab)?.[0] ?? (params.after !== undefined ? "toko" : PLAN_PANELS.includes(String(params.panel)) ? "paket" : "tagihan");
  // Echoed into a link only in the shape the action writes (a UUID invoice id): never a link's own text.
  const invoice = typeof params.invoice === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.invoice) ? params.invoice : undefined;
  const manage = g.caps.includes("billing.manage");
  const picker = { op: g.op, capability: "billing.manage", action: "/admin/billing", params } as const;

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Langganan dan tagihan"
        action={manage && (
          <>
            <SidePanel name="comp" title="Beri masa gratis" description="Bukan pendapatan. Butuh persetujuan orang kedua." triggerVariant="outline" trigger={<><GiftIcon data-icon="inline-start" aria-hidden />Beri masa gratis</>}>
              <PanelBody><StorePicker {...picker} keep={{ tab, panel: "comp" }}>{(s) => <CompFor op={g.op} store={s} />}</StorePicker></PanelBody>
            </SidePanel>
            <SidePanel name="tagihan" title="Buat tagihan manual" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Buat tagihan</>}>
              <PanelBody className="text-sm"><StorePicker {...picker} keep={{ tab, panel: "tagihan" }}>{(s) => <InvoiceFor op={g.op} store={s} />}</StorePicker></PanelBody>
            </SidePanel>
          </>
        )}
      />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      {invoice && (
        <p role="note" className="text-sm text-muted-foreground" data-testid="billing-created">
          {created === "1" ? "Tagihan dibuat." : "Tagihan periode ini sudah ada; tidak dibuat ganda."}{" "}
          <Link href={`/admin/billing/invoices/${invoice}`} className="font-medium underline underline-offset-4">Buka tagihan</Link>
        </p>
      )}
      <FilterTabs label="Bagian langganan" current={tab} items={TABS.map(([value, label]) => ({ value, label, href: value === "tagihan" ? "/admin/billing" : `/admin/billing?tab=${value}` }))} />
      <HashTab />
      {tab === "paket" ? <PlanTab op={g.op} manage={manage} tax={g.caps.includes("tax.manage")} /> : tab === "toko" ? <StoresTab op={g.op} params={params} /> : <InvoicesTab op={g.op} params={params} />}
    </section>
  );
}

async function InvoicesTab({ op, params }: { op: OperatorScope; params: Record<string, string | string[] | undefined> }) {
  const filter = invoiceListFilter(params);
  const { status, q, storeId } = filter;
  const bills = await consoleInvoices(op, { ...filter, page: parsePage(params.page) });
  const href = (n: number) => {
    const p = new URLSearchParams({ ...(status && { status }), ...(storeId && { store: String(storeId) }), ...(q && { q }), ...(n > 1 && { page: String(n) }) });
    return `/admin/billing${p.size ? `?${p}` : ""}`;
  };
  return (
    <div className="grid gap-4" id="tagihan">
      {storeId && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Tagihan {bills.invoices[0]?.storeName ?? "satu toko"}</h2>
          <Link href="/admin/billing" className={buttonVariants({ variant: "outline", size: "sm" })}>Tagihan semua toko</Link>
        </div>
      )}
      {(bills.counts.all > 0 || q || status) && (
        <ListToolbar
          key={storeId ?? "all"}
          action="/admin/billing"
          keep={{ store: storeId ? String(storeId) : undefined }}
          search={{ value: q, label: "Cari tagihan", placeholder: "Cari nomor tagihan atau nama toko" }}
          filters={[{ name: "status", label: "Status", icon: <ReceiptIcon />, value: status ?? "", options: INVOICE_STATUS.map(([value, label]) => ({ value, label, count: bills.counts[value] })) }]}
          found={{ count: bills.total, noun: "tagihan" }}
        />
      )}
      {bills.invoices.length === 0 ? (
        <EmptyState
          filtered={!!(q || status)}
          title={q || status ? "Tidak ada tagihan yang cocok" : "Belum ada tagihan"}
          action={(q || status) && <Link href={storeId ? `/admin/billing?store=${storeId}` : "/admin/billing"} className={buttonVariants({ variant: "outline" })}>Lihat semua tagihan</Link>}
        />
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Tagihan langganan, terbaru di atas</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Nomor</TableHead>
              <TableHead className="sm:max-xl:hidden">Toko</TableHead>
              <TableHead>Mulai dan lama</TableHead>
              <TableHead numeric>Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="sm:max-xl:hidden">Dibuat</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bills.invoices.map((i) => (
              <TableRow key={i.id} href={openedAt(`/admin/billing/invoices/${i.id}`, href(bills.page))} data-testid="invoice-row">
                <TableCell place="name" className="sm:max-xl:whitespace-normal"><span className="hidden font-medium [overflow-wrap:anywhere] sm:max-xl:block">{i.storeName}</span><Link href={openedAt(`/admin/billing/invoices/${i.id}`, href(bills.page))} className="inline-flex min-h-6 items-center font-mono text-xs [overflow-wrap:anywhere] underline-offset-4 hover:underline">{i.number}</Link></TableCell>
                <TableCell place="fact" className="sm:max-xl:hidden whitespace-normal [overflow-wrap:anywhere]">{i.storeName}</TableCell>
                <TableCell>{tanggalIso(i.periodStart)} · {termLabel(i.termMonths)}</TableCell>
                <TableCell numeric place="amount">{rupiah(i.totalIdr)}</TableCell>
                <TableCell place="state"><StatusBadge label={i.kind === "comp" ? "Masa gratis" : invoiceStatusLabel[i.status]} tone={i.kind === "comp" ? "secondary" : invoiceStatusTone[i.status]} />{(i.paidRequest || i.claimed) && <span className="block text-xs text-muted-foreground" data-testid={i.paidRequest ? "row-asked" : "row-claimed"}>{i.paidRequest === "approved" ? "Disetujui, tinggal dijalankan" : i.paidRequest ? "Menunggu orang kedua" : "Kata penjual sudah transfer"}</span>}</TableCell>
                <TableCell className="sm:max-xl:hidden"><time dateTime={i.createdAt.toISOString()}>{tanggalSaja(i.createdAt)}</time></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={bills.page} pages={bills.pages} total={bills.total} noun="tagihan" href={href} />
    </div>
  );
}
