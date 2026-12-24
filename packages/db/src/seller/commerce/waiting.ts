import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { affiliateMembership } from "../../affiliate/schema-affiliate.ts";
import { can, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, orderReturnLine, paymentProof, type OrderStatus } from "../../schema.ts";

/** Orders that wait for a bank transfer, whether the buyer sent a proof or not. */
export const TRANSFER_UNPAID = and(eq(order.status, "awaiting_payment"), eq(order.paymentMethod, "bank_transfer"))!;
/** The ones the seller can check now: a proof was sent and not decided yet. The one rule for the count on the overview, the menu badge and the list behind `?bukti=1`. */
export const TRANSFER_TO_CHECK = and(TRANSFER_UNPAID, sql`exists (select 1 from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${paymentProof.status} = 'sent')`)!;

/** T-194: a returned order whose goods still wait for "Layak jual" or "Rusak". The one rule for the count on the overview and the list behind `?retur=1`. */
export const RETURN_TO_CHECK = sql<boolean>`exists (select 1 from ${orderReturnLine} where ${orderReturnLine.storeId} = ${order.storeId} and ${orderReturnLine.orderId} = ${order.id} and ${orderReturnLine.sellable} is null)`;

/** Orders whose next step is the seller's: confirm, pack, ship. A bank transfer with a proof to check is one too (`TRANSFER_TO_CHECK`). */
export const ORDERS_TO_ACT = ["awaiting_confirmation", "on_hold", "placed", "processing"] as const satisfies readonly OrderStatus[];

/**
 * The work waiting in this store, as the menu counts it; asked again every minute by an open console, so it holds counts and no buyer data.
 * A part the member may not act on is absent, not zero. Test orders count, as in
 * `orderStatusCounts` and the order list; `orders` is the sum of the order tiles on the overview.
 */
export type SellerWaiting = { orders?: number; affiliates?: number };

export async function sellerWaiting(scope: SellerScope): Promise<SellerWaiting> {
  return inStore(scope, async ({ exec, storeId }) => {
    const waiting: SellerWaiting = {};
    if (can(scope, "orders.read")) {
      const [r] = await exec.select({ n: count() }).from(order).where(and(eq(order.storeId, storeId), or(inArray(order.status, ORDERS_TO_ACT), TRANSFER_TO_CHECK)));
      waiting.orders = r!.n;
    }
    if (can(scope, "affiliate.blocks.manage")) { // the capability that approves an application
      const [r] = await exec.select({ n: count() }).from(affiliateMembership).where(and(eq(affiliateMembership.storeId, storeId), eq(affiliateMembership.status, "pending")));
      waiting.affiliates = r!.n;
    }
    return waiting;
  });
}
