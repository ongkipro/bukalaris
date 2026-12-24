import { Facts } from "@/components/console-section";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { commissionStatusTone, portalCommissionLabel, portalOutcomeLabel } from "@/lib/affiliate";
import { rupiah, tanggal } from "@/lib/format";
import { db, ownAffiliateOverview, ownCommissionLedger, type LedgerLine, type StatementPayment } from "@bukalaris/db";
import { cn } from "cn";
import { PaymentAnswer } from "./_payment-answer";

/** The amount of one commission. A cancelled one is quiet, struck through, and said to be cancelled: it is no income. */
export const CommissionAmount = ({ line, className }: { line: Pick<LedgerLine, "status" | "commissionIdr">; className?: string }) =>
  line.status === "void" ? <><span className="sr-only">batal, </span><s className={cn("text-muted-foreground", className)}>{rupiah(line.commissionIdr)}</s></> : <span className={cn("font-medium", className)}>{rupiah(line.commissionIdr)}</span>;

/** What a page says after the answer to a payment. */
export const ANSWERED = { payment_confirmed: "Penerimaan pembayaran dikonfirmasi.", payment_disputed: "Sengketa tercatat dan bisa dilihat penjual." };

/** A payment the seller recorded that the affiliate has neither confirmed nor disputed (D-55). */
export const awaitsAnswer = (p: StatementPayment) => p.kind === "payment" && p.reversedBy === null && !p.response;

/** The commission `?panel=komisi-<id>` names, beside the list: its state, dates and payment, and the answer to that payment while it waits for one. `back`: the list as it stands. Nothing for a number that is not the affiliate's own. */
export async function CommissionPanel({ affiliateId, panel, rows, back }: { affiliateId: number; panel: unknown; back: string; rows: readonly LedgerLine[] }) {
  const id = Number(/^komisi-([1-9][0-9]{0,14})$/.exec(typeof panel === "string" ? panel : "")?.[1]);
  if (!id) return null;
  const l = rows.find((x) => x.commissionId === id) ?? (await ownCommissionLedger(db(), affiliateId, {}, { before: id + 1, limit: 1 })).rows.find((x) => x.commissionId === id);
  if (!l) return null;
  const p = l.paymentId === null ? undefined : (await ownAffiliateOverview(db(), affiliateId)).payments.find((x) => x.paymentId === l.paymentId);
  return (
    <SidePanel name={`komisi-${id}`} title={`Komisi #${id}`} description={l.storeName}>
      <PanelBody className="text-sm" data-testid="commission-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="tabular-nums"><CommissionAmount line={l} className="text-xl" /></span>
          <StatusBadge label={portalCommissionLabel[l.status] ?? l.status} tone={commissionStatusTone[l.status] ?? "outline"} />
        </div>
        <Facts
          items={[
            ["Dari harga barang", rupiah(l.commissionBaseIdr)],
            ["Tercatat", tanggal(l.createdAt)],
            l.deliveredAt && ["Pesanan diterima pembeli", tanggal(l.deliveredAt)],
            l.payableAt && l.status !== "void" && ["Siap dibayar", tanggal(l.payableAt)],
            p && ["Pembayaran", `#${p.paymentId} · ${rupiah(p.amountIdr)}`],
            !!p?.bankReference && ["Referensi bank", <span key="r" className="font-mono">{p.bankReference}</span>],
            !!p?.payerAccountName && ["Pengirim", `${p.payerBankCode} · ${p.payerAccountName}`],
            !!p?.payeeAccountMasked && ["Rekening tujuan", <span key="t" className="font-mono">{p.payeeBankCode} {p.payeeAccountMasked}</span>],
            p?.transferredAt && ["Ditransfer", tanggal(p.transferredAt)],
            p?.response && ["Tanggapanmu", `${portalOutcomeLabel[p.response.outcome]}, ${tanggal(p.response.at)}`],
          ]}
        />
      </PanelBody>
      {p && awaitsAnswer(p) && <PanelFooter><PaymentAnswer p={p} back={back} /></PanelFooter>}
    </SidePanel>
  );
}
