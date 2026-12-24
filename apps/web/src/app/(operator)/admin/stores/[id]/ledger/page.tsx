import { OlderPager } from "@/components/pager";
import { AmountRow } from "@/components/amount-row";
import { KpiStrip, Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { ledgerStatusLabel, ledgerStatusTone, releaseBasisLabel } from "@/lib/finance";
import { rupiah, tanggal } from "@/lib/format";
import { SELLER_KIND_LABEL, storeLedger } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "../../../access-denied";

export const metadata = { title: "Buku besar toko" };

export default async function StoreLedgerPage({ params, searchParams }: PageProps<"/admin/stores/[id]/ledger">) {
  const g = await consoleGate("/admin/stores/[id]/ledger");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { cursor: rawCursor } = await searchParams;
  const storeId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  if (!Number.isSafeInteger(storeId)) notFound();
  const cursor = typeof rawCursor === "string" && /^[0-9]{1,15}$/.test(rawCursor) ? Number(rawCursor) : undefined;
  const v = await allowed(storeLedger(g.op, storeId, { ...(cursor ? { cursor } : {}) }));
  if (v === undefined) return <AccessDenied capability="finance.read" />;
  if (!v) notFound();
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: `/admin/stores/${v.store.id}`, label: v.store.name }}
        title={`Buku besar · ${v.store.name}`}
        description="Hanya baca. Penyesuaian dibuat di Ringkasan keuangan."
      />
      <KpiStrip
        label="Saldo toko"
        items={[
          { label: "Saldo Tersedia", value: <span data-testid="ledger-available">{rupiah(v.balance.availableIdr)}</span> },
          { label: "Dana dalam Proses", value: <span data-testid="ledger-pending">{rupiah(v.balance.pendingIdr)}</span> },
        ]}
      />
      {v.rows.length === 0 ? (
        <EmptyState title="Belum ada mutasi" />
      ) : (
        <Panel>
          <ul className="divide-y" aria-label="Mutasi buku besar" data-testid="store-ledger">
            {v.rows.map((e) => (
              <AmountRow
                key={e.id}
                data-testid={`entry-${e.kind}`}
                title={
                  <>
                    #{e.id} · {SELLER_KIND_LABEL[e.kind]}
                    {e.orderId ? <> · pesanan #{e.orderId}</> : null}
                    {e.payoutId ? <> · <Link href={`/admin/payouts/payout/${e.payoutId}`} className="underline underline-offset-4">penarikan #{e.payoutId}</Link></> : null}
                  </>
                }
                amount={<span className={e.amountIdr < 0 ? "text-destructive" : undefined}>{rupiah(e.amountIdr)}</span>}
                badge={<StatusBadge label={ledgerStatusLabel[e.status] ?? e.status} tone={ledgerStatusTone[e.status] ?? "secondary"} />}
              >
                <time dateTime={e.createdAt.toISOString()}>{tanggal(e.createdAt)}</time>
                {e.releaseBasis ? <> · {releaseBasisLabel[e.releaseBasis]}</> : null}
                {e.note ? <> · {e.note}</> : null}
              </AmountRow>
            ))}
          </ul>
        </Panel>
      )}
      <OlderPager newest={cursor ? `/admin/stores/${v.store.id}/ledger` : undefined} older={v.next ? `/admin/stores/${v.store.id}/ledger?cursor=${v.next}` : undefined} noun="mutasi" />
    </section>
  );
}
