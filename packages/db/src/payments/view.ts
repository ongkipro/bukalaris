import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../client.ts";
import type { ProviderEnvironment } from "../shipping/schema-accounts.ts";
import { paymentAttempt } from "./schema-payments.ts";
import { BANK_TRANSFER_SYSTEM_ACTOR, BUYER_ACTOR, PAYMENT_EXPIRY_ACTOR } from "./settings.ts";

/** What a buyer or the owning seller may see of a payment attempt: never the provider transaction id, provider fee or callback data. */
export type OrderPaymentView = {
  channelCode: string;
  requestState: "in_progress" | "accepted" | "failed" | "unknown";
  status: "pending" | "paid" | "unknown";
  amountIdr: number;
  adminFeeIdr: number;
  totalIdr: number;
  expiresAt: Date;
  instruction: { virtualAccount: string | null; qr: string | null; paymentCode: string | null; url: string | null; expiresAt: string } | null;
  /** T-106: the attempt number (a retry adds one), whether it runs on the store's own AutoLaris account, and that account's environment (sandbox = test order). */
  attemptNo: number;
  sellerAccount: boolean;
  environment: ProviderEnvironment | null;
  /** The buyer may ask for a new instruction: store's own account, and the latest attempt failed or expired (the order state is checked by the caller and the service). */
  retryable: boolean;
};

/** The order's latest attempt. Caller supplies an executor that already carries the store context (`withStore`/`inStore`). */
export async function orderPaymentView(tx: Executor, storeId: number, orderId: number, now = new Date()): Promise<OrderPaymentView | null> {
  const [a] = await tx.select().from(paymentAttempt).where(and(eq(paymentAttempt.storeId, storeId), eq(paymentAttempt.orderId, orderId))).orderBy(desc(paymentAttempt.attemptNo)).limit(1);
  if (!a) return null;
  const i = a.instruction;
  return {
    channelCode: a.channelCode, requestState: a.requestState, status: a.status,
    amountIdr: a.amountIdr, adminFeeIdr: a.adminFeeIdr, totalIdr: a.totalIdr, expiresAt: a.expiresAt,
    instruction: i ? { virtualAccount: i.virtualAccount, qr: i.qr, paymentCode: i.paymentCode, url: i.url, expiresAt: i.expiresAt } : null,
    attemptNo: a.attemptNo, sellerAccount: a.paymentAccountId !== null, environment: a.environment,
    retryable: a.paymentAccountId !== null && a.status !== "paid" && (a.requestState === "failed" || (a.requestState === "accepted" && a.expiresAt <= now)),
  };
}

/** A bill on the store's own account was settled for this order, by the provider or by hand. */
export const settledBill = (storeId: SQL, orderId: SQL) => sql`(exists (select 1 from public.payment_attempt a where a.store_id = ${storeId} and a.order_id = ${orderId} and a.payment_account_id is not null and a.status = 'paid')
             or exists (select 1 from public.payment_manual_confirmation m where m.store_id = ${storeId} and m.order_id = ${orderId}))`;

/**
 * T-88: why a closed order is closed, and whether money still came in for it. `paymentExpired`: an expiry sweep cancelled it, nobody else. `cancelledByBuyer`: the buyer did (D-124).
 * `paidAfterClose`: a bill on the store's own account settled (by the provider or by hand) but the order never became paid, so the seller owes the
 * buyer a refund. `refundRecorded`: the seller recorded one. Caller carries the store context.
 */
export async function orderPaymentOutcome(tx: Executor, storeId: number, orderId: number): Promise<{ paymentExpired: boolean; cancelledByBuyer: boolean; paidAfterClose: boolean; refundRecorded: boolean }> {
  const [r] = await tx.execute<{ expired: boolean; by_buyer: boolean; late: boolean; refunded: boolean }>(sql`
    select exists (select 1 from public.order_status_history h where h.store_id = o.store_id and h.order_id = o.id and h.to_status = 'cancelled' and h.actor_user_id in (${PAYMENT_EXPIRY_ACTOR}, ${BANK_TRANSFER_SYSTEM_ACTOR})) as expired,
           exists (select 1 from public.order_status_history h where h.store_id = o.store_id and h.order_id = o.id and h.to_status = 'cancelled' and h.actor_user_id = ${BUYER_ACTOR}) as by_buyer,
           o.paid_at is null and ${settledBill(sql`o.store_id`, sql`o.id`)} as late,
           exists (select 1 from public.order_seller_refund r where r.store_id = o.store_id and r.order_id = o.id) as refunded
      from public."order" o where o.store_id = ${storeId} and o.id = ${orderId}`);
  return { paymentExpired: r?.expired ?? false, cancelledByBuyer: r?.by_buyer ?? false, paidAfterClose: r?.late ?? false, refundRecorded: r?.refunded ?? false };
}
