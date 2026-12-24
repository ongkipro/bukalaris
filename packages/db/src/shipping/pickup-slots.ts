import { and, eq, inArray } from "drizzle-orm";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { order, storePickupArea } from "../schema.ts";
import { orderIds } from "./batch.ts";
import { pickupHasSlots, pickupTimes, type PickupTimes } from "./courier-rules.ts";
import { BOOKABLE } from "./fulfillment.ts";
import { pickupWindowsOf } from "./mengantar/adapter.ts";
import { MengantarError } from "./mengantar/client.ts";
import { limitSellerProviderUse, sellerAccount } from "./rules.ts";
import { sellerMengantar } from "./seller.ts";

/**
 * C48: the pickup times for a booking form of these orders, narrowed to the slots the courier has open now. Null when there is nothing to narrow (no
 * courier with slots, no answer, no schedule in it): the form then keeps the times of the fixed rules. A read; the booking job checks every parcel again.
 */
export async function openPickupTimes(scope: SellerScope, rawOrderIds: unknown): Promise<PickupTimes | null> {
  requireCap(scope, "orders.fulfill");
  const ids = orderIds.parse(rawOrderIds);
  const { parcels, account, pickup } = await inStore(scope, async ({ exec }) => ({
    parcels: await exec
      .select({ courierCode: order.courierCode, destinationAreaId: order.destinationAreaId, weightKg: order.weightKg })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), inArray(order.id, ids), inArray(order.status, BOOKABLE), eq(order.hasPhysical, true), eq(order.shippingAccountKind, "seller_owned"))),
    account: await sellerAccount(exec, scope.storeId),
    pickup: (await exec.select({ areaId: storePickupArea.areaId }).from(storePickupArea).where(eq(storePickupArea.storeId, scope.storeId)))[0], // where the courier collects now, not the area the order was priced from
  }));
  // lazy: one estimate stands for all ticked parcels, since they leave from the store's one pickup address; estimate per route if slots turn out to differ.
  const slotted = parcels.find((p) => p.courierCode && pickupHasSlots(p.courierCode));
  if (!slotted?.destinationAreaId || !pickup || !slotted.weightKg || account?.status !== "active") return null;
  try {
    await limitSellerProviderUse(scope.exec, "pickup", scope.storeId);
    const { openProviderKey } = await import("../payments/provider-accounts.ts"); // loaded on use, as in rules.ts
    const client = await sellerMengantar(scope.exec, await openProviderKey(scope, "mengantar"), account.environment);
    const rates = await client.estimate({ originAreaId: pickup.areaId, destinationAreaId: slotted.destinationAreaId, weightKg: slotted.weightKg });
    const open = pickupWindowsOf(rates[slotted.courierCode!]);
    return open ? pickupTimes(parcels.flatMap((p) => p.courierCode ?? []), new Date(), open) : null;
  } catch (err) {
    if (err instanceof MengantarError || err instanceof DomainError) return null;
    throw err;
  }
}
