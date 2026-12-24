import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { affiliateMembership } from "../../affiliate/schema-affiliate.ts";
import { can, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { bankTransferConfirmation, order, orderReturnLine, paymentProof, shipment, type OrderStatus } from "../../schema.ts";
import { PAID_WAITING_MESSAGE, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE } from "../../shipping/parcel-state.ts";

/** Orders that wait for a bank transfer, whether the buyer sent a proof or not. */
export const TRANSFER_UNPAID = and(eq(order.status, "awaiting_payment"), eq(order.paymentMethod, "bank_transfer"))!;
/** The ones the seller can check now: a proof was sent and not decided yet. The one rule for the count on the overview, the menu badge and the list behind `?bukti=1`. */
export const TRANSFER_TO_CHECK = and(TRANSFER_UNPAID, sql`exists (select 1 from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${paymentProof.status} = 'sent')`)!;

/** T-194: a returned order whose goods still wait for "Layak jual" or "Rusak". The one rule for the count on the overview and the list behind `?retur=1`. */
export const RETURN_TO_CHECK = sql<boolean>`exists (select 1 from ${orderReturnLine} where ${orderReturnLine.storeId} = ${order.storeId} and ${orderReturnLine.orderId} = ${order.id} and ${orderReturnLine.sellable} is null)`;

/** Orders whose next step is the seller's: confirm, pack, ship. A bank transfer with a proof to check is one too (`TRANSFER_TO_CHECK`). */
export const ORDERS_TO_ACT = ["awaiting_confirmation", "on_hold", "placed", "processing"] as const satisfies readonly OrderStatus[];

// T-201: how long an order waits for the store. The one rule for the bar over Seller Admin, the list behind `?telat=`, the age of a row and the mail to the owners.
/** The store gets a calm warning. */
export const LATE_HOURS = 48;
/** The warning turns red. */
export const VERY_LATE_HOURS = 72;
export type LateHours = typeof LATE_HOURS | typeof VERY_LATE_HOURS;

/** Nothing left for the store: the booking runs, the waybill comes by itself, the courier has the parcel, or Bukalaris repairs its own courier account. */
const PARCEL_HANDED_ON = sql`exists (select 1 from ${shipment} where ${shipment.storeId} = ${order.storeId} and ${shipment.orderId} = ${order.id} and (
  ${shipment.status} in ('queued', 'booking', 'booked', 'in_transit', 'delivered', 'returned')
  or (${shipment.status} = 'awaiting_balance' and (${shipment.paid} or ${shipment.lastError} in (${PAID_WAITING_MESSAGE}, ${PAY_NOTHING_DUE_MESSAGE}, ${RESI_PENDING_MESSAGE})))
  or (${shipment.status} = 'awaiting_account' and ${order.shippingAccountKind} <> 'seller_owned')))`;
/** The next step is the store's. Narrower than `ORDERS_TO_ACT`: no test order, and no order the store can only wait for. */
const STORES_TURN = sql`(not ${order.testOrder} and (${order.status} in ('awaiting_confirmation', 'on_hold') or (${order.status} in ('placed', 'processing') and ${order.hasPhysical} and not ${PARCEL_HANDED_ON}) or (${TRANSFER_TO_CHECK})))`;
/**
 * When the order first became the store's turn: COD when it was made; a transfer when the buyer sent the proof that waits or was accepted, without a proof
 * when the payment was confirmed. No step of the store moves it, and neither does a booking that is released: the parcel never left.
 * The accepted proof is found through the confirmation that names it: `payment_proof` has no index by order for decided proofs.
 */
const TURN_SINCE = sql`case when ${order.paymentMethod} = 'cod' then ${order.createdAt} else coalesce(
  (select ${paymentProof.createdAt} from ${paymentProof} where ${paymentProof.storeId} = ${order.storeId} and ${paymentProof.orderId} = ${order.id} and ${paymentProof.status} = 'sent'),
  (select ${paymentProof.createdAt} from ${bankTransferConfirmation} join ${paymentProof} on ${paymentProof.storeId} = ${bankTransferConfirmation.storeId} and ${paymentProof.id} = ${bankTransferConfirmation.proofId}
    where ${bankTransferConfirmation.storeId} = ${order.storeId} and ${bankTransferConfirmation.orderId} = ${order.id}), ${order.paidAt}, ${order.createdAt}) end`;
/** Since when the order waits for the store; null when it does not. */
export const WAITING_SINCE = sql<Date | null>`case when ${STORES_TURN} then ${TURN_SINCE} end`.mapWith(order.createdAt);
/** The order waits for the store for at least this many hours. */
export const lateBy = (hours: LateHours) => sql<boolean>`(${STORES_TURN} and ${TURN_SINCE} <= now() - ${hours}::int * interval '1 hour')`;

/**
 * The work waiting in this store, as the menu counts it; asked again every minute by an open console, so it holds counts and no buyer data.
 * A part the member may not act on is absent, not zero. Test orders count, as in
 * `orderStatusCounts` and the order list; `orders` is the sum of the order tiles on the overview. `late` (T-201)
 * counts what `listOrders` lists with `telat: 48` and `telat: 72`, so `veryLate` is a part of `late`.
 */
export type SellerWaiting = { orders?: number; affiliates?: number; late?: LateOrders };
export type LateOrders = { late: number; veryLate: number };

export async function sellerWaiting(scope: SellerScope): Promise<SellerWaiting> {
  return inStore(scope, async ({ exec, storeId }) => {
    const waiting: SellerWaiting = {};
    if (can(scope, "orders.read")) {
      const [r] = await exec.select({ n: count() }).from(order).where(and(eq(order.storeId, storeId), or(inArray(order.status, ORDERS_TO_ACT), TRANSFER_TO_CHECK)));
      waiting.orders = r!.n;
      waiting.late = { late: 0, veryLate: 0 };
      if (r!.n > 0) {
        const [l] = (await exec.execute(sql`select count(*)::int as late, (count(*) filter (where ${lateBy(VERY_LATE_HOURS)}))::int as "veryLate" from ${order} where ${order.storeId} = ${storeId} and ${order.status} in ('awaiting_payment', 'awaiting_confirmation', 'on_hold', 'placed', 'processing') and ${lateBy(LATE_HOURS)}`)) as unknown as LateOrders[];
        waiting.late = { late: l!.late, veryLate: l!.veryLate };
      }
    }
    if (can(scope, "affiliate.blocks.manage")) { // the capability that approves an application
      const [r] = await exec.select({ n: count() }).from(affiliateMembership).where(and(eq(affiliateMembership.storeId, storeId), eq(affiliateMembership.status, "pending")));
      waiting.affiliates = r!.n;
    }
    return waiting;
  });
}
