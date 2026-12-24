import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { Facts, Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { refundStatusLabel } from "@/lib/finance";
import { rupiah, tanggal } from "@/lib/format";
import { orderStatusLabel, orderStatusTone } from "@/lib/status";
import { PAYMENT_ANOMALY_KINDS, paymentAnomalies, type PaymentAnomalyKind, type PaymentAnomalyRow, type PlatformCapability } from "@bukalaris/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "../../access-denied";

export const metadata = { title: "Anomali pembayaran" };

const KIND_LABEL: Record<PaymentAnomalyKind, string> = {
  second_settled: "Dibayar dua kali",
  paid_after_close: "Dibayar setelah pesanan ditutup",
  amount_mismatch: "Nominal atau kode tidak cocok",
};
const link = "font-medium underline underline-offset-4";
const can = (caps: readonly PlatformCapability[], ...any: PlatformCapability[]) => any.some((c) => caps.includes(c));

/** What may happen next, in the existing screens only: this page has no action of its own. */
function NextStep({ row, caps }: { row: PaymentAnomalyRow; caps: readonly PlatformCapability[] }): ReactNode {
  if (row.moneyMode === "platform_held" && row.kind !== "amount_mismatch") {
    if (!row.refund) return <>Tunggu refund terbuka otomatis, atau cek <Link href="/admin/money" className={link}>Ringkasan keuangan</Link>.</>;
    const label = `refund #${row.refund.id}`;
    return <>Lanjutkan {can(caps, "payouts.process", "refunds.process") ? <Link href={`/admin/payouts/refund/${row.refund.id}`} className={link}>{label}</Link> : label} ({refundStatusLabel[row.refund.status] ?? row.refund.status}).</>;
  }
  if (row.kind === "amount_mismatch") {
    if (row.confirmedByHand) return "Penjual mengonfirmasi manual. Cocokkan nominalnya bila perlu.";
    return row.moneyMode === "seller_owned"
      ? "Belum lunas. Penjual perlu mencocokkan mutasi, lalu mengonfirmasi dengan bukti."
      : <>Belum lunas. Cocokkan dengan mutasi penyedia{can(caps, "providers.read") && <>; lihat <Link href="/admin/settings/providers" className={link}>Kesehatan provider</Link></>}.</>;
  }
  if (row.sellerRefundedIdr > 0) return `Penjual mencatat refund ${rupiah(row.sellerRefundedIdr)} dari tagihan ${rupiah(row.totalIdr)}.`;
  // Says where a recorded refund shows, not which orders accept one: `recordSellerRefund` and its database guard own that rule.
  return <>Uangnya di penjual, jadi penjual yang mengembalikan {row.kind === "second_settled" ? "kelebihannya" : "dananya"}. Catat di {can(caps, "cases.read") ? <Link href="/admin/cases" className={link}>Kasus</Link> : "Kasus"}.</>;
}

/** SA-56 (T-91): read-only queue of buyer payments that need a person. No buyer data, no status change, no retry. */
export default async function PaymentAnomaliesPage({ searchParams }: PageProps<"/admin/money/anomalies">) {
  const g = await consoleGate("/admin/money/anomalies");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { kind: raw, page: rawPage } = await searchParams;
  const kind = PAYMENT_ANOMALY_KINDS.find((k) => k === raw);
  const queue = await allowed(paymentAnomalies(g.op, kind ? { kind } : {}));
  if (!queue) return <AccessDenied capability="finance.read" />;
  const list = pageOf(queue.rows, parsePage(rawPage));
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Anomali pembayaran"
      />
      <FilterTabs
        label="Jenis anomali"
        current={kind ?? ""}
        items={[
          { value: "", label: "Semua", href: "/admin/money/anomalies" },
          ...PAYMENT_ANOMALY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k], href: `/admin/money/anomalies?kind=${k}` })),
        ]}
      />
      {queue.rows.length === 0 ? (
        <EmptyState filtered={Boolean(kind)} title={kind ? "Tidak ada anomali jenis ini" : "Tidak ada anomali"} />
      ) : (
        <Panel>
          <ul className="divide-y" aria-label="Daftar anomali pembayaran" data-testid="payment-anomalies">
            {list.rows.map((r) => (
              <li key={`${r.kind}-${r.attemptId}`} className="grid gap-3.5 py-5 text-sm first:pt-0 last:pb-0" data-testid={`anomaly-${r.kind}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <StatusBadge label={KIND_LABEL[r.kind]} tone="warning" />
                    <span className="font-medium [overflow-wrap:anywhere]">
                      {can(g.caps, "tenants.read") ? <Link href={`/admin/stores/${r.storeId}`} className={`inline-flex min-h-6 items-center ${link}`}>{r.storeName}</Link> : r.storeName} · pesanan #{r.orderId}
                    </span>
                    <StatusBadge label={orderStatusLabel[r.orderStatus]} tone={orderStatusTone[r.orderStatus]} />
                    {r.testOrder && <StatusBadge label="Pesanan uji" tone="outline" />}
                  </span>
                  <time dateTime={r.at.toISOString()} className="text-xs text-muted-foreground">{tanggal(r.at)}</time>
                </div>
                <Facts
                  columns={3}
                  items={[
                    ["Tagihan", <span key="t" className="font-medium tabular-nums">{rupiah(r.totalIdr)}</span>],
                    ["Percobaan", <span key="a">#{r.attemptNo} · {r.channelCode} · <span className="font-mono text-xs">{r.attemptId}</span></span>],
                    ["Akun pembayaran", r.moneyMode === "seller_owned" ? "AutoLaris milik penjual" : "AutoLaris milik Bukalaris"],
                    r.otherSettledNos.length > 0 && ["Percobaan lain yang lunas", r.otherSettledNos.map((n) => `#${n}`).join(", ")],
                  ]}
                />
                <p className="text-pretty text-muted-foreground">
                  <span className="font-medium text-foreground">Selanjutnya:</span> <NextStep row={r} caps={g.caps} />
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="anomali" href={(n) => { const query = new URLSearchParams({ ...(kind && { kind }), ...(n > 1 && { page: String(n) }) }); return `/admin/money/anomalies${query.size ? `?${query}` : ""}`; }} />
      {queue.more && <p role="note" className="text-sm text-muted-foreground">Hanya {queue.rows.length} anomali terbaru yang tampil.</p>}
    </section>
  );
}
