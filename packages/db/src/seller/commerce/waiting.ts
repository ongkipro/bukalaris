import { and, count, eq, inArray, or } from "drizzle-orm";
import { affiliateMembership } from "../../affiliate/schema-affiliate.ts";
import { can, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { order, type OrderStatus } from "../../schema.ts";

/** Orders whose next step is the seller's: confirm, pack, ship. A bank transfer that waits to be checked is one too (`sellerWork.transferToCheck`). */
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
      const [r] = await exec.select({ n: count() }).from(order).where(and(eq(order.storeId, storeId), or(inArray(order.status, ORDERS_TO_ACT), and(eq(order.status, "awaiting_payment"), eq(order.paymentMethod, "bank_transfer")))));
      waiting.orders = r!.n;
    }
    if (can(scope, "affiliate.blocks.manage")) { // the capability that approves an application
      const [r] = await exec.select({ n: count() }).from(affiliateMembership).where(and(eq(affiliateMembership.storeId, storeId), eq(affiliateMembership.status, "pending")));
      waiting.affiliates = r!.n;
    }
    return waiting;
  });
}
