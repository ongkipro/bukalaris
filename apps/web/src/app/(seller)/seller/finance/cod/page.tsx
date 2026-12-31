import { ConsoleSection } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { RowMenu } from "@/components/row-menu";
import { SubmitButton } from "@/components/submit-button";
import { TickAll, TickedCount, TickedSum } from "@/components/ticked";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggalIso, tanggalSaja } from "@/lib/format";
import { parsePage } from "@/lib/paging";
import { can, codPayouts, jakartaDate, type CodPayoutRow, type CodPayoutView } from "@bukalaris/db";
import { Undo2Icon } from "lucide-react";
import Link from "next/link";
import { markCodPaidOutAction, undoCodPayoutAction } from "./actions";

export const metadata = { title: "COD di kurir — Bukalaris" };

const BACK = "/seller/finance/cod";
const savedText: Record<string, string> = {
  marked: "Pesanan ditandai sudah cair.",
  already: "Pesanan itu sudah ditandai cair sebelumnya.",
  undone: "Catatan cair dibatalkan. Pesanan kembali menunggu cair.",
};

/** T-204 S-03: delivered COD the courier still has to pay out to the store, oldest first, and the store's own note that it arrived. Nothing here moves money. */
export default async function CodPayoutPage({ searchParams }: PageProps<"/seller/finance/cod">) {
  const scope = await sellerScope();
  if (!can(scope, "finance.read")) {
    return (
      <section className="grid max-w-3xl gap-6">
        <PageHeader title="COD di kurir" />
        <p role="note" data-testid="cod-payout-denied" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa melihat data keuangan.</p>
      </section>
    );
  }
  const sp = await searchParams;
  const view: CodPayoutView = sp.view === "received" ? "received" : "waiting";
  const { rows, page, pages, waiting, received } = await codPayouts(scope, { view, page: parsePage(sp.page) });
  const mayWrite = can(scope, "finance.confirm_payment");
  const href = (v: CodPayoutView, n = 1) => {
    const q = new URLSearchParams([...(v === "received" ? [["view", v]] : []), ...(n > 1 ? [["page", String(n)]] : [])]);
    return q.size ? `${BACK}?${q}` : BACK;
  };
  const sum = view === "waiting" ? waiting : received;
  const ticking = view === "waiting" && mayWrite;
  const list = rows.length > 0 && <Orders rows={rows} view={view} ticking={ticking} mayWrite={mayWrite} />;
  const today = jakartaDate(new Date());
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="COD di kurir" back={{ href: "/seller/finance", label: "Keuangan" }} description="Kurir mencairkan COD langsung ke akunmu. Yang kamu tandai di sini hanya catatan toko." />
      <Notice error={sp.error} saved={sp.saved} savedText={typeof sp.saved === "string" ? savedText[sp.saved] : undefined} />
      <FilterTabs<CodPayoutView>
        label="Status pencairan"
        current={view}
        items={[
          { value: "waiting", label: "Belum cair", href: href("waiting"), count: waiting.orders },
          { value: "received", label: "Sudah cair", href: href("received"), count: received.orders },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState pose="money" title={view === "waiting" ? "Tidak ada COD yang menunggu cair" : "Belum ada COD yang ditandai cair"}>
          {view === "waiting" ? "Pesanan COD muncul di sini setelah diterima pembeli." : "Tandai dari tab Belum cair setelah uangnya masuk."}
        </EmptyState>
      ) : (
        <ConsoleSection
          id="daftar"
          title={view === "waiting" ? "Terlama dulu" : "Terbaru dulu"}
          description={<><strong className="font-semibold text-foreground tabular-nums" data-testid="cod-payout-sum">{rupiah(sum.amountIdr)}</strong> dari {angka(sum.orders)} pesanan. Tagihan ke pembeli, sebelum potongan ongkir dan biaya COD.</>}
        >
          {ticking ? (
            <KeepForm action={markCodPaidOutAction} className="flex min-w-0 flex-col gap-4" aria-label="Tandai COD sudah cair">
              {list}
              <TickedSum name="order" note="Tagihan ke pembeli, sebelum potongan kurir" jumpHref="#tandai-cair" jumpLabel="Isi tanggal cair" />
              <div id="tandai-cair" className="grid scroll-mt-24 gap-4 border-t pt-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end">
                <div className="grid gap-1.5">
                  <Label htmlFor="receivedOn">Tanggal cair</Label>
                  <Input id="receivedOn" name="receivedOn" type="date" required max={today} defaultValue={today} className="max-sm:h-11" />
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor="courierRef">Nomor referensi kurir (opsional)</Label>
                  <Input id="courierRef" name="courierRef" maxLength={100} autoComplete="off" className="max-sm:h-11" />
                </div>
                <SubmitButton className="max-sm:h-11 max-sm:w-full" pendingText="Menyimpan…">Tandai sudah cair<TickedCount name="order" /></SubmitButton>
              </div>
            </KeepForm>
          ) : list}
        </ConsoleSection>
      )}
      <Pager page={page} pages={pages} total={sum.orders} noun="pesanan" href={(n) => href(view, n)} />
    </section>
  );
}

function Orders({ rows, view, ticking, mayWrite }: { rows: CodPayoutRow[]; view: CodPayoutView; ticking: boolean; mayWrite: boolean }) {
  return (
    <div className="grid min-w-0 gap-2">
      {ticking && <div className="noscript:hidden"><TickAll name="order" label="Pilih semua di halaman ini" /></div>}
      <Table cards>
        <caption className="sr-only">{view === "waiting" ? "COD yang belum dicairkan kurir" : "COD yang sudah cair"}</caption>
        <TableHeader>
          <TableRow>
            {ticking && <TableHead className="w-8 pr-0"><span className="sr-only">Pilih</span></TableHead>}
            <TableHead className="w-full min-w-40">Pesanan</TableHead>
            <TableHead>{view === "waiting" ? "Menunggu" : "Cair"}</TableHead>
            <TableHead numeric>Tagihan COD</TableHead>
            {view === "received" && mayWrite && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.orderId} data-testid="cod-payout-row">
              {ticking && (
                <TableCell place="tick" className="pr-0">
                  <label className="-m-2 inline-flex p-2 align-middle max-sm:-m-3 max-sm:p-3"><Checkbox name="order" value={r.orderId} data-idr={r.billIdr} aria-label={`Pilih pesanan #${r.orderId}`} /></label>
                </TableCell>
              )}
              <TableCell place="name">
                <div className="grid min-w-0 gap-0.5 sm:w-0 sm:min-w-full">
                  <Link href={`/seller/orders/${r.orderId}`} className="block truncate leading-6 font-medium underline-offset-4 hover:underline"><span className="font-normal text-muted-foreground tabular-nums">#{r.orderId}</span> {r.buyerName}</Link>
                  <span className="truncate text-xs text-muted-foreground">{[r.courier, r.trackingNumber].filter(Boolean).join(" · ")}</span>
                </div>
              </TableCell>
              <TableCell place="state" className="whitespace-normal">
                <span className="block" data-testid="cod-payout-when">{view === "waiting" ? (r.waitingDays === 0 ? "Hari ini" : `${angka(r.waitingDays)} hari`) : r.receivedOn && tanggalIso(r.receivedOn)}</span>
                <span className="block text-xs text-muted-foreground">{view === "waiting" ? <span className="sm:whitespace-nowrap">Diterima {tanggalSaja(r.deliveredAt)}</span> : r.courierRef && <span className="wrap-anywhere">Ref {r.courierRef}</span>}</span>
              </TableCell>
              <TableCell numeric place="amount" className="font-medium">{rupiah(r.billIdr)}</TableCell>
              {view === "received" && mayWrite && (
                <TableCell place="menu" className="pl-0 text-right">
                  <RowMenu
                    label={`Aksi lain untuk pesanan #${r.orderId}`}
                    items={[{ label: "Batalkan catatan cair", icon: <Undo2Icon />, action: undoCodPayoutAction.bind(null, r.orderId), confirm: { title: `Batalkan catatan cair pesanan #${r.orderId}?`, message: "Pesanan kembali ke Belum cair. Catatan lama tetap tersimpan di riwayat.", label: "Batalkan catatan", ask: { name: "reason", label: "Alasan", placeholder: "mis. Salah pilih pesanan", maxLength: 300 } } }]}
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
