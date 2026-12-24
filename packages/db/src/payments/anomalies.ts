import { sql } from "drizzle-orm";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { CONSOLE_QUEUE_LIMIT } from "../ledger/settings.ts";
import type { MoneyMode } from "../ledger/schema-ledger.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import type { OrderStatus } from "../schema.ts";
import { AUTOLARIS_PAID } from "./settings.ts";

// SA-56 (T-91, ADR-0013 decision 27): the operator's read-only queue of buyer payments that need a person. It derives from what the payment
// services already recorded and writes nothing: no status override, no retry, no resolution flag. Recovery stays where it lives today (the
// seller's own refund and hand confirmation for money on the seller's account, SA-08 refunds for money Bukalaris holds).
//
// Categories:
//   second_settled   = `payment_anomaly`: another attempt of the same order was already settled (the buyer paid twice)
//   paid_after_close = `payment_anomaly` (seller-owned money) or `late_payment_obligation` (platform-held money): settled after the order was
//                      cancelled (an expired order is cancelled too) or returned
//   amount_mismatch  = a status check answered with a paid status word, but the answer was not accepted as paid because its amount or response
//                      code did not match the attempt (`classifyAdvice`); it leaves the queue when a later check settles the attempt

export const PAYMENT_ANOMALY_KINDS = ["second_settled", "paid_after_close", "amount_mismatch"] as const;
export type PaymentAnomalyKind = (typeof PAYMENT_ANOMALY_KINDS)[number];
export type PaymentAnomalyRow = {
  kind: PaymentAnomalyKind; at: Date; storeId: number; storeName: string; orderId: number; orderStatus: OrderStatus; testOrder: boolean;
  moneyMode: MoneyMode; attemptId: string; attemptNo: number; channelCode: string;
  /** What the buyer was asked to pay on this attempt. The provider's own amount is not stored, only the digest of its answer. */
  totalIdr: number;
  /** Other attempts of the order that are settled too (paid by the provider or confirmed by hand). */
  otherSettledNos: number[];
  confirmedByHand: boolean;
  /** Seller-owned money: refunds the seller recorded on the order. */
  sellerRefundedIdr: number;
  /** Platform-held money: the order's live refund, else its last failed one (still owed, to be reopened); null when none was ever opened. */
  refund: { id: number; status: string } | null;
};

/** Newest first, at most `CONSOLE_QUEUE_LIMIT` rows; `more` says older ones were left out. No buyer, bank or provider identifier is selected. `finance.read`. */
export async function paymentAnomalies(op: OperatorScope, opts: { kind?: PaymentAnomalyKind } = {}): Promise<{ rows: PaymentAnomalyRow[]; more: boolean }> {
  await requirePlatformCap(op, "finance.read");
  type Raw = { kind: PaymentAnomalyKind; at: string; store_id: string; store_name: string; order_id: string; order_status: OrderStatus; test_order: boolean; money_mode: MoneyMode; attempt_id: string; attempt_no: number; channel_code: string; total_idr: string; others: number[] | null; by_hand: boolean; seller_refunded: string; refund_id: string | null; refund_status: string | null };
  // lazy: the mismatch branch scans payment_observation (append-only, no index on the attempt); index (attempt_id) when the table outgrows a console read.
  const rows = await op.exec.execute<Raw>(sql`
    select q.kind, q.at, q.store_id, s.name as store_name, a.order_id, o.status as order_status, o.test_order, coalesce(f.money_mode, 'platform_held') as money_mode,
           a.id as attempt_id, a.attempt_no, a.channel_code, a.total_idr,
           (select array_agg(b.attempt_no order by b.attempt_no) from payment_attempt b where b.store_id = a.store_id and b.order_id = a.order_id and b.id <> a.id
              and (b.status = 'paid' or exists (select 1 from payment_manual_confirmation m where m.attempt_id = b.id))) as others,
           exists (select 1 from payment_manual_confirmation m where m.attempt_id = a.id) as by_hand,
           (select coalesce(sum(r.amount_idr), 0) from order_seller_refund r where r.store_id = a.store_id and r.order_id = a.order_id) as seller_refunded,
           r.id as refund_id, r.status as refund_status
      from (
        select kind, created_at as at, store_id, attempt_id from payment_anomaly
        union all
        select 'paid_after_close', created_at, store_id, attempt_id from late_payment_obligation
        union all
        select 'amount_mismatch', max(v.created_at), v.store_id, v.attempt_id
          from payment_observation v join payment_attempt p on p.store_id = v.store_id and p.id = v.attempt_id and p.status <> 'paid'
         where v.classification = 'unknown' and v.status_word in (${sql.join(AUTOLARIS_PAID.words.map((w) => sql`${w}`), sql`, `)})
         group by v.store_id, v.attempt_id
      ) q
      join payment_attempt a on a.store_id = q.store_id and a.id = q.attempt_id
      join "order" o on o.store_id = a.store_id and o.id = a.order_id
      join store s on s.id = q.store_id
      left join order_financials f on f.store_id = a.store_id and f.order_id = a.order_id
      left join lateral (select x.id, x.status from refund x where x.store_id = a.store_id and x.order_id = a.order_id order by (x.status <> 'failed') desc, x.id desc limit 1) r on true
     where ${opts.kind ? sql`q.kind = ${opts.kind}` : sql`true`}
     order by q.at desc, a.id, q.kind limit ${CONSOLE_QUEUE_LIMIT + 1}`);
  return {
    more: rows.length > CONSOLE_QUEUE_LIMIT,
    rows: rows.slice(0, CONSOLE_QUEUE_LIMIT).map((r) => ({
      kind: r.kind, at: new Date(r.at), storeId: Number(r.store_id), storeName: r.store_name, orderId: Number(r.order_id), orderStatus: r.order_status, testOrder: r.test_order,
      moneyMode: r.money_mode, attemptId: r.attempt_id, attemptNo: r.attempt_no, channelCode: r.channel_code, totalIdr: Number(r.total_idr), otherSettledNos: r.others ?? [],
      confirmedByHand: r.by_hand, sellerRefundedIdr: Number(r.seller_refunded), refund: r.refund_id === null ? null : { id: Number(r.refund_id), status: r.refund_status! },
    })),
  };
}
