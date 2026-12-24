import { Pager } from "@/components/pager";
import { parsePage } from "@/lib/paging";
import { DateRange } from "@/components/date-range";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { payoutStatusLabel, payoutStatusTone, refundStatusLabel, refundStatusTone } from "@/lib/finance";
import { menunggu, rupiah, tanggal } from "@/lib/format";
import { CUSTOM_RANGE_MAX_DAYS, customRange, jakartaDate, openTransferCounts, payoutFreeze, transferQueue, type TransferKind } from "@bukalaris/db";
import { cn } from "cn";
import { CalendarIcon, EyeIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { setFreezeAction } from "./actions";

export const metadata = { title: "Pencairan dan refund" };

const OPEN = { payout: ["requested", "processing"], refund: ["pending", "processing"] } as const;
const DONE = { payout: ["paid", "rejected"], refund: ["completed", "failed"] } as const;
const SAVED: Record<string, string> = { frozen: "Pembekuan penarikan dinyalakan.", unfrozen: "Pembekuan penarikan dicabut." };

export default async function PayoutsPage({ searchParams }: PageProps<"/admin/payouts">) {
  const g = await consoleGate("/admin/payouts");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, kind: rawKind, view: rawView, q: rawQ, page: rawPage, from: rawFrom, to: rawTo } = await searchParams;
  const canPayout = g.caps.includes("payouts.process");
  const canRefund = g.caps.includes("refunds.process");
  const kind: TransferKind = rawKind === "refund" ? (canRefund ? "refund" : "payout") : canPayout ? "payout" : "refund";
  const view = rawView === "done" ? "done" : "open";
  const q = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";

  // The money of finished transfers is only added up inside a period that was chosen.
  const period = view === "done" ? customRange(rawFrom, rawTo) : null;
  const days = period && { from: String(rawFrom), to: String(rawTo) };
  const [queue, counts, freeze] = await Promise.all([
    allowed(transferQueue(g.op, kind, (view === "open" ? OPEN : DONE)[kind], { q, page: parsePage(rawPage), oldestFirst: view === "open", finished: period ?? undefined })),
    openTransferCounts(g.op),
    canPayout ? payoutFreeze(g.op.exec) : null,
  ]);
  const shown = queue?.items;
  const label = kind === "payout" ? payoutStatusLabel : refundStatusLabel;
  const tone = kind === "payout" ? payoutStatusTone : refundStatusTone;
  const href = (over: Record<string, string | undefined> = {}) =>
    `/admin/payouts?${new URLSearchParams(Object.entries({ kind, view, q, ...days, ...over }).filter((e): e is [string, string] => !!e[1]))}`;
  const now = new Date();
  const today = jakartaDate(now);
  const last = (n: number) => jakartaDate(new Date(now.getTime() - (n - 1) * 86_400_000));
  const presets = [["", "Semua"], ["7", "7 hari"], ["30", "30 hari"], ["90", "90 hari"]].map(([value, text]) => ({ value: value!, label: text!, href: href({ from: value ? last(Number(value)) : undefined, to: value ? today : undefined }) }));
  const preset = !days ? "" : days.to === today ? presets.find((p) => p.value && last(Number(p.value)) === days.from)?.value ?? "custom" : "custom";
  const total = queue && queue.total > 0 && (view === "open" || days) ? queue.sumIdr : null;

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pencairan dan refund"
        description={<span data-testid="platform-held-only">Hanya uang yang dipegang Bukalaris. Toko yang dibayar langsung mengurus refund sendiri.</span>}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      {freeze && (
        <div id="freeze-heading" role={freeze.frozen ? "alert" : undefined} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 text-sm", freeze.frozen && "rounded-xl bg-danger-soft px-4 py-3")} data-testid="payout-freeze">
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            Penarikan <strong data-testid="freeze-state" className={freeze.frozen ? "text-destructive" : undefined}>{freeze.frozen ? "dibekukan" : "berjalan"}</strong>
            {freeze.frozen && freeze.changedAt && <> sejak {tanggal(freeze.changedAt)}</>}
            {freeze.reason && freeze.reason !== "initial" && <span className="text-muted-foreground"> · {freeze.reason}</span>}
          </p>
          <SidePanel
            name="beku"
            title={freeze.frozen ? "Cabut pembekuan" : "Bekukan penarikan"}
            description={freeze.frozen ? "Cabut hanya setelah data cocok dengan bukti bank." : "Semua penarikan, transfer dan pelepasan dana COD berhenti sampai dicabut."}
            triggerVariant="outline"
            triggerSize="sm"
            trigger={freeze.frozen ? "Cabut pembekuan" : "Bekukan"}
          >
            <form action={setFreezeAction} className={panelFormClass} aria-label="Pembekuan penarikan">
              <PanelBody>
                <CsrfField />
                <input type="hidden" name="frozen" value={freeze.frozen ? "0" : "1"} />
                <div className="grid gap-1.5">
                  <Label htmlFor="freeze-reason">Alasan ({freeze.frozen ? "pencabutan" : "pembekuan"})</Label>
                  <Input id="freeze-reason" name="reason" required minLength={5} maxLength={500} />
                </div>
              </PanelBody>
              <PanelFooter><SubmitButton variant={freeze.frozen ? "default" : "destructive"} pendingText="Menyimpan…">{freeze.frozen ? "Cabut pembekuan" : "Bekukan penarikan"}</SubmitButton></PanelFooter>
            </form>
          </SidePanel>
        </div>
      )}
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterTabs label="Jenis" current={kind} items={[...(canPayout ? [{ value: "payout" as const, label: "Penarikan", href: "/admin/payouts?kind=payout", count: counts.payout! }] : []), ...(canRefund ? [{ value: "refund" as const, label: "Refund", href: "/admin/payouts?kind=refund", count: counts.refund! }] : [])]} />
          <Link href={`/admin/payouts?kind=${kind}&view=${view === "open" ? "done" : "open"}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>{view === "open" ? "Lihat yang selesai" : "Kembali ke antrean"}</Link>
        </div>
        {queue && (queue.total > 0 || q || days) && (
          <ListToolbar
            key={`${kind}:${view}`}
            action="/admin/payouts"
            keep={{ kind, view, ...days }}
            search={{ value: q, label: "Cari pencairan atau refund", placeholder: "Cari ID, nama toko, pesanan, bank, atau 4 digit terakhir" }}
          />
        )}
        {view === "done" && (days
          ? <DateRange action="/admin/payouts" presets={presets} current={preset} {...days} today={today} maxDays={CUSTOM_RANGE_MAX_DAYS} keep={[["kind", kind], ["view", view], ...(q ? [["q", q] as const] : [])]} />
          : <Link href={href({ from: last(30), to: today })} className={buttonVariants({ variant: "outline", className: "w-fit" })}><CalendarIcon data-icon="inline-start" aria-hidden />Pilih periode</Link>)}
      </div>
      {shown === undefined ? (
        <AccessDenied capability={kind === "payout" ? "payouts.process" : "refunds.process"} />
      ) : shown.length === 0 ? (
        q || days ? (
          <EmptyState filtered title={q ? `Tidak ada permintaan yang cocok dengan “${q}”` : "Tidak ada yang selesai di periode ini"} action={<Link href={`/admin/payouts?kind=${kind}&view=${view}`} className={buttonVariants({ variant: "outline" })}>Hapus filter</Link>} />
        ) : (
          <EmptyState kind="done" title={view === "open" ? "Tidak ada yang menunggu" : "Belum ada yang selesai"} />
        )
      ) : (
        <Table stickyHeader className="max-md:block" aria-label="Antrean" data-testid="transfer-queue">
          <caption className="sr-only">Antrean pencairan dan refund</caption>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead className="w-[45%]">Permintaan</TableHead>
              <TableHead numeric>Jumlah</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {shown.map((r) => (
              <TableRow
                key={r.id}
                href={`/admin/payouts/${kind}/${r.id}`}
                data-testid={`${kind}-${r.id}`}
                className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1.5 max-md:py-3 max-md:*:px-3 max-md:*:py-0"
              >
                <TableCell className="whitespace-normal max-md:col-start-1">
                  <Link href={`/admin/payouts/${kind}/${r.id}`} className="font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline">
                    {kind === "payout" ? "Penarikan" : "Refund"} #{r.id} · {r.storeName}
                  </Link>
                  <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {r.orderId ? <>pesanan #{r.orderId} · </> : null}
                    {r.accountLast4 ? <>{r.bank} ••••{r.accountLast4}</> : <>belum ada rekening tujuan</>}
                    {" · "}<time dateTime={new Date(r.createdAt).toISOString()}>{tanggal(new Date(r.createdAt))}</time>
                    {view === "open" && <span className="font-medium text-foreground"> · {menunggu(new Date(r.createdAt))}</span>}
                  </span>
                </TableCell>
                <TableCell numeric className="font-medium max-md:col-start-1 max-md:text-left">
                  {rupiah(r.amountIdr)}
                </TableCell>
                <TableCell className="max-md:col-start-1">
                  <span className="flex flex-wrap gap-1.5">
                    {r.holderCheck === "mismatch" && <StatusBadge label="Nama berbeda" tone="warning" />}
                    {r.transferUnknownAt && <StatusBadge label="Hasil belum diketahui" tone="destructive" />}
                    <StatusBadge label={label[r.status] ?? r.status} tone={tone[r.status] ?? "secondary"} />
                  </span>
                </TableCell>
                <TableCell className="text-right max-md:col-start-2 max-md:row-start-1">
                  <RowMenu label={`Aksi untuk ${kind === "payout" ? "penarikan" : "refund"} #${r.id}`} items={[{ label: "Buka rincian", icon: <EyeIcon />, href: `/admin/payouts/${kind}/${r.id}` }]} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          {total !== null && (
            <TableFooter className="max-md:block">
              <TableRow className="max-md:flex max-md:justify-between">
                <TableCell>Total filter ini</TableCell>
                <TableCell numeric data-testid="transfer-total">{rupiah(total)}</TableCell>
                <TableCell colSpan={2} className="max-md:hidden" />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      )}
      {queue && <Pager page={queue.page} pages={queue.pages} total={queue.total} noun="permintaan" href={(n) => href({ page: n > 1 ? String(n) : undefined })} />}
    </section>
  );
}
