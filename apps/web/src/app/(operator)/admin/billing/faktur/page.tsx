import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { NoticeMessage } from "@/components/notice-message";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fakturStateLabel, fakturStateTone, termLabel } from "@/lib/billing";
import { consoleGate } from "@/lib/console-gate";
import { angka, rupiah, tanggalIso } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { DAY_MS, FAKTUR_VIEWS, fakturRegister, INVOICE_EXPORT_MAX_DAYS, jakartaDate } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import { invoiceFrom } from "../list-filter";
import { FakturExportForm } from "./export-form";

export const metadata = { title: "Faktur pajak" };

const PAGE = "/admin/billing/faktur";
const VIEW_LABEL = { todo: "Perlu dibuat", due: "Mendesak", done: "Sudah dibuat", all: "Semua" } as const;

/** SA-58 (T-202): the paid subscription invoices with PPN and whether their faktur was made in Coretax. Recording happens on the invoice itself. */
export default async function AdminFakturPage({ searchParams }: PageProps<"/admin/billing/faktur">) {
  const g = await consoleGate("/admin/billing/faktur");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const params = await searchParams;
  const view = FAKTUR_VIEWS.find((v) => v === params.view) ?? "todo";
  const r = await fakturRegister(g.op, { view, page: parsePage(params.page) });
  const href = (v: string, n = 1) => {
    const p = new URLSearchParams({ ...(v !== "todo" && { view: v }), ...(n > 1 && { page: String(n) }) });
    return `${PAGE}${p.size ? `?${p}` : ""}`;
  };
  const from = invoiceFrom(href(view, r.page));
  // From the oldest money still without a faktur, so a late one is in the file. A download holds at most 366 days; the panel says when that leaves an older one out.
  const now = new Date();
  const yearAgo = jakartaDate(new Date(now.getTime() - (INVOICE_EXPORT_MAX_DAYS - 1) * DAY_MS));
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Faktur pajak"
        description="Tagihan langganan lunas yang memuat PPN. Fakturnya dibuat tim di Coretax, lalu nomornya dicatat di tagihannya."
        action={g.caps.includes("tax.manage") && (
          <SidePanel name="unduh" title="Unduh daftar untuk Coretax" description="Tagihan yang fakturnya belum dibuat, lengkap dengan data pajak pembeli." trigger={<><DownloadIcon data-icon="inline-start" aria-hidden />Unduh daftar</>}>
            <FakturExportForm from={r.oldest === null ? jakartaDate(now) : r.oldest > yearAgo ? r.oldest : yearAgo} to={jakartaDate(now)} older={r.oldest !== null && r.oldest < yearAgo} />
          </SidePanel>
        )}
      />
      <Notice error={params.error} />
      {r.late > 0 && <NoticeMessage tone="warning">{angka(r.late)} faktur lewat batas unggah. Buat yang ini dulu.</NoticeMessage>}
      <FilterTabs label="Keadaan faktur" current={view} items={FAKTUR_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v], href: href(v), count: r.counts[v] }))} />
      {r.rows.length === 0 ? (
        r.counts.all === 0 ? <EmptyState pose="money" title="Belum ada tagihan yang butuh faktur">Tagihan langganan dengan PPN muncul di sini setelah lunas.</EmptyState>
          : view === "todo" ? <EmptyState kind="done" title="Beres. Semua faktur sudah dicatat." /> : view === "due" ? <EmptyState kind="done" title="Beres. Tidak ada yang jatuh batas dalam 7 hari." /> : <EmptyState filtered title="Belum ada faktur yang dicatat" />
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Faktur pajak langganan, yang lewat batas di atas</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Tagihan</TableHead>
              <TableHead>Toko</TableHead>
              <TableHead>Uang masuk</TableHead>
              <TableHead>Batas unggah</TableHead>
              <TableHead numeric>PPN</TableHead>
              <TableHead>Faktur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.rows.map((x) => {
              const link = from.to(`/admin/billing/invoices/${x.invoiceId}`);
              return (
                <TableRow key={x.invoiceId} href={link} data-testid="faktur-row">
                  <TableCell place="name"><Link href={link} className="inline-flex min-h-6 items-center font-mono text-xs [overflow-wrap:anywhere] underline-offset-4 hover:underline">{x.number}</Link></TableCell>
                  <TableCell place="fact" className="whitespace-normal [overflow-wrap:anywhere]">{x.storeName} · {termLabel(x.termMonths)}{x.state !== "issued" && <span className={cn("block text-xs sm:hidden", x.late ? "font-medium text-destructive" : "text-muted-foreground")}>{x.late ? "Lewat batas unggah" : "Batas unggah"} {tanggalIso(x.dueOn)}</span>}{x.state !== "issued" && x.identityId === null && <span className="block text-xs text-muted-foreground">Data pajak belum diisi penjual</span>}</TableCell>
                  <TableCell>{tanggalIso(x.paidOn)}</TableCell>
                  <TableCell>{x.state === "issued" ? "—" : <>{tanggalIso(x.dueOn)}{x.late && <span className="block text-xs font-medium text-destructive">Lewat batas</span>}</>}</TableCell>
                  <TableCell numeric place="amount">{rupiah(x.ppnIdr)}</TableCell>
                  <TableCell place="state"><StatusBadge label={fakturStateLabel[x.state]} tone={fakturStateTone[x.state]} />{x.state === "issued" && <span className="block font-mono text-xs text-muted-foreground">{x.fakturNumber}</span>}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={r.page} pages={r.pages} total={r.total} noun="tagihan" href={(n) => href(view, n)} />
    </section>
  );
}
