import { KeepForm } from "@/components/keep-form";
import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { ApprovalStep } from "@/components/approval-step";
import { ConsoleSection } from "@/components/console-section";
import { MoneyRows } from "@/components/money-rows";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StorePicker } from "@/components/store-picker";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { adjustmentRequests, CONSOLE_QUEUE_LIMIT, consoleMoneyPosition, latePaymentObligations, moneyPositionStores, paymentAnomalies, unknownTransfers, type StoreShare } from "@bukalaris/db";
import { cn } from "cn";
import { ChevronRightIcon, SlidersHorizontalIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "../access-denied";
import { applyAdjustmentAction, requestAdjustmentAction } from "./actions";

export const metadata = { title: "Ringkasan keuangan" };

// Liability classes of `platform_money_position` (DATA-7): a float owed to others is never shown as revenue.
const CLASS_LABEL: Record<string, [string, "owed" | "platform"]> = {
  seller_pending: ["Dana penjual dalam proses", "owed"],
  seller_available: ["Saldo penjual tersedia", "owed"],
  payouts_requested: ["Penarikan menunggu persetujuan", "owed"],
  payouts_processing: ["Penarikan sedang ditransfer", "owed"],
  refunds_open: ["Refund pembeli terbuka", "owed"],
  refunds_failed: ["Refund gagal (masih terutang ke pembeli)", "owed"],
  platform_shipping_margin: ["Margin ongkir platform", "platform"],
  platform_shipping_cashback: ["Cashback ongkir platform", "platform"],
  platform_cod_fee: ["Biaya COD platform", "platform"],
  platform_cod_fee_vat: ["PPN biaya COD", "platform"],
  platform_payment_fee_margin: ["Margin biaya pembayaran", "platform"],
};
const SAVED: Record<string, string> = {
  adjust_requested: "Permintaan dikirim. Terapkan di sini setelah orang kedua menyetujui.",
  adjust_applied: "Penyesuaian masuk ke buku besar.",
};

export default async function MoneyPage({ searchParams }: PageProps<"/admin/money">) {
  const g = await consoleGate("/admin/money");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
  const canAdjust = g.caps.includes("ledger.adjust");
  const [position, parts, unknown, late, anomalies, adjustments] = await Promise.all([
    allowed(consoleMoneyPosition(g.op)),
    allowed(moneyPositionStores(g.op)),
    allowed(unknownTransfers(g.op)),
    allowed(latePaymentObligations(g.op)),
    allowed(paymentAnomalies(g.op)),
    canAdjust ? adjustmentRequests(g.op) : [],
  ]);
  if (!position || !parts || !unknown || !late || !anomalies) return <AccessDenied capability="finance.read" />;
  const at = listPages("/admin/money", ["transfer", "terlambat"], sp);
  const unknownPage = at("transfer", unknown, "unknown");
  const latePage = at("terlambat", late, "late");
  const owed = position.filter((p) => (CLASS_LABEL[p.class]?.[1] ?? "owed") === "owed");
  const platform = position.filter((p) => CLASS_LABEL[p.class]?.[1] === "platform");
  const nothing = !unknown.length && !late.length && !anomalies.rows.length && !adjustments.length;
  const balances = (rows: typeof position) => rows.map((p) => <Balance flat={!rows.some((r) => parts[r.class])} key={p.class} name={p.class} label={CLASS_LABEL[p.class]?.[0] ?? p.class} amountIdr={p.amountIdr} parts={parts[p.class]} />);

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Ringkasan keuangan"
        description={<span data-testid="platform-held-only">Hanya uang yang dipegang Bukalaris, tanpa toko yang dibayar langsung.</span>}
        action={canAdjust && (
          <SidePanel
            name="penyesuaian"
            title="Penyesuaian manual"
            description="Orang kedua harus menyetujui jumlahnya dulu."
            triggerVariant="outline"
            trigger={<><SlidersHorizontalIcon data-icon="inline-start" aria-hidden />Penyesuaian manual</>}
          >
            <PanelBody>
              <StorePicker op={g.op} capability="ledger.adjust" action="/admin/money" params={sp} keep={{ panel: "penyesuaian" }}>
                {(store) => (
                  <KeepForm action={requestAdjustmentAction.bind(null, store.id)} className="grid gap-5" aria-label="Penyesuaian manual">
                    <div className="grid gap-1.5"><Label htmlFor="adj-amount">Jumlah (Rp, minus untuk mengurangi)</Label><Input id="adj-amount" name="amountIdr" type="number" step={1} required /></div>
                    <div className="grid gap-1.5"><Label htmlFor="adj-ref">Referensi bisnis (unik)</Label><Input id="adj-ref" name="businessRef" required minLength={4} maxLength={80} /></div>
                    <div className="grid gap-1.5"><Label htmlFor="adj-reason">Alasan</Label><Input id="adj-reason" name="reason" required minLength={5} maxLength={500} /></div>
                    <div><SubmitButton pendingText="Mengirim…">Minta persetujuan</SubmitButton></div>
                  </KeepForm>
                )}
              </StorePicker>
            </PanelBody>
          </SidePanel>
        )}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      <nav aria-label="Keuangan" className="flex flex-wrap gap-2">
        <Link href="/admin/payouts" className={buttonVariants({ variant: "outline" })}>Pencairan dan refund</Link>
        <Link href="/admin/money/cod-reconciliation" className={buttonVariants({ variant: "outline" })}>Rekonsiliasi COD</Link>
        <Link href="/admin/money/anomalies" className={buttonVariants({ variant: "outline" })}>Anomali pembayaran</Link>
      </nav>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ConsoleSection id="owed" title="Milik penjual dan pembeli" description="Kewajiban, bukan pendapatan." data-testid="money-owed">
          <div className="text-sm">{balances(owed)}</div>
        </ConsoleSection>
        <ConsoleSection id="platform" title="Milik platform" description="Belum termasuk saldo di penyedia pembayaran dan pengiriman.">
          <div className="text-sm">{balances(platform)}</div>
        </ConsoleSection>
      </div>

      <ConsoleSection id="perlu" title="Perlu diselesaikan" empty={nothing && "Beres. Tidak ada yang menunggu."} data-testid="money-todo">
        <div className="grid gap-7">
          {adjustments.length > 0 && (
            <Part title="Penyesuaian manual" testId="adjustments">
              <ul className="divide-y">
                {adjustments.map((a) => (
                  <li key={a.id} className="py-3">
                    <ApprovalStep
                      request={a}
                      ask={null}
                      facts={[["Toko", a.storeName], ["Jumlah", rupiah(a.payload.amountIdr)], ["Referensi", a.payload.businessRef], ["Alasan", a.reason]]}
                      run={applyAdjustmentAction.bind(null, a.payload.storeId, a.payload.businessRef)}
                      runLabel="Terapkan penyesuaian"
                      confirm={{ title: "Terapkan penyesuaian?", message: `${a.storeName}, ${rupiah(a.payload.amountIdr)}. Masuk ke buku besar dan tidak bisa dihapus.` }}
                    />
                  </li>
                ))}
              </ul>
            </Part>
          )}
          {unknown.length > 0 && (
            <Part title="Transfer yang hasilnya belum pasti" note="Jangan kirim ulang; selesaikan dengan bukti bank." id="unknown" testId="unknown-transfers">
              <ul className="divide-y text-sm">
                {unknownPage.rows.map((u) => (
                  <li key={`${u.kind}-${u.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <Link href={`/admin/payouts/${u.kind}/${u.id}`} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">
                      {u.kind === "payout" ? "Penarikan" : "Refund"} #{u.id} · {u.storeName}
                    </Link>
                    <span className="tabular-nums">{rupiah(u.amountIdr)} · sejak {tanggal(new Date(u.unknownAt))}</span>
                  </li>
                ))}
              </ul>
              <Pager page={unknownPage.page} pages={unknownPage.pages} total={unknownPage.total} noun="transfer" href={unknownPage.href} />
              {unknown.length === CONSOLE_QUEUE_LIMIT && <p role="note" className="text-xs text-muted-foreground">Hanya 100 transfer terlama yang tampil.</p>}
            </Part>
          )}
          {late.length > 0 && (
            <Part title="Pembayaran terlambat, wajib refund" id="late" testId="late-payments">
              <ul className="divide-y text-sm">
                {latePage.rows.map((l) => (
                  <li key={l.attemptId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span>{l.storeName} · pesanan #{l.orderId} · {tanggal(new Date(l.createdAt))}</span>
                    <span className="tabular-nums">
                      {rupiah(l.amountIdr)} · {l.refundId ? <Link href={`/admin/payouts/refund/${l.refundId}`} className="underline underline-offset-4">refund #{l.refundId}</Link> : <strong className="text-destructive">Belum ada refund, periksa</strong>}
                    </span>
                  </li>
                ))}
              </ul>
              <Pager page={latePage.page} pages={latePage.pages} total={latePage.total} noun="pembayaran terlambat" href={latePage.href} />
              {late.length === CONSOLE_QUEUE_LIMIT && <p role="note" className="text-xs text-muted-foreground">Hanya 100 pembayaran terbaru yang tampil.</p>}
            </Part>
          )}
          {anomalies.rows.length > 0 && (
            <Link href="/admin/money/anomalies" className="flex min-h-9 items-center justify-between gap-4 text-sm font-medium underline-offset-4 hover:underline">
              <span>Anomali pembayaran</span><span className="tabular-nums">{angka(anomalies.rows.length)}{anomalies.more && "+"}</span>
            </Link>
          )}
        </div>
      </ConsoleSection>
    </section>
  );
}

const Part = ({ id, title, note, testId, children }: { id?: string; title: string; note?: string; testId: string; children: ReactNode }) => (
  <section id={id} className="grid scroll-mt-20 gap-2 text-sm" data-testid={testId}>
    <h3 className="font-medium">{title}</h3>
    {note && <p className="text-muted-foreground">{note}</p>}
    {children}
  </section>
);

/** One class of the position. It opens into the stores it is made of, which add up to it. */
function Balance({ flat, name, label, amountIdr, parts }: { /** No line of this panel opens, so nothing has to line up with a chevron. */ flat: boolean; name: string; label: string; amountIdr: number; parts: { stores: StoreShare[]; others: { count: number; amountIdr: number } } | undefined }) {
  const line = "flex min-h-10 items-center justify-between gap-4";
  const amount = <span className={cn("shrink-0 tabular-nums", amountIdr === 0 ? "font-normal text-muted-foreground" : "font-semibold")} data-testid={`class-${name}`}>{rupiah(amountIdr)}</span>;
  if (!parts) return <div className={cn(line, "text-muted-foreground")}><span className={flat ? undefined : "pl-6"}>{label}</span>{amount}</div>;
  return (
    <details className="group">
      <summary className={cn(line, "-mx-2 cursor-pointer list-none rounded-lg px-2 hover:bg-muted [&::-webkit-details-marker]:hidden")}>
        <span className="flex min-w-0 items-center gap-2"><ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" />{label}</span>
        {amount}
      </summary>
      <div className="pb-3 pl-6">
        <MoneyRows rows={[
          ...parts.stores.map((s) => ({ key: String(s.storeId), label: s.storeName, value: rupiah(s.amountIdr), href: `/admin/stores/${s.storeId}/ledger` })),
          ...(parts.others.count ? [{ key: "others", label: `${angka(parts.others.count)} toko lain`, value: rupiah(parts.others.amountIdr) }] : []),
        ]} />
      </div>
    </details>
  );
}
