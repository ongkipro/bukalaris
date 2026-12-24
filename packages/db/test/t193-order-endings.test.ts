import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { affiliateCommission } from "../src/affiliate/schema-affiliate.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, ledgerEntry, membership, order, orderOwnWaybillEnd, orderReturnLine, orderStatusHistory, shipment, stockAdjustment, variant } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { sellerWork } from "../src/seller/commerce/insights.ts";
import { checkReturn, endOwnWaybill } from "../src/seller/commerce/order-endings.ts";
import { applyProviderTransition, getOrder, inventoryPage, listOrders, orderTotals, transitionOrder, wibDay, wibToday } from "../src/seller/commerce/orders.ts";
import { cancelBooking, CANCELLED_OWN_WAYBILL_MESSAGE, refreshTracking, setBookingAdapter } from "../src/shipping/fulfillment.ts";
import type { BookingAdapter } from "../src/shipping/mengantar/booking.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, addVariant, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { paidPrepaid, withoutGuard } from "./t37-fixtures.ts";
import { buy, code as affiliateCode, makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";
import { booked, codOrder, ownStore, run, type Own } from "./w3-own-store.ts";

// T-193: the owner ends an order shipped with an own waybill. T-194: the goods of a returned order wait for "Layak jual" or "Rusak".

const DAY = 86_400_000;
const adapter: BookingAdapter = {
  pickupTime: async () => "TIME-1",
  createOrder: async (input) => ({ providerOrderId: `ORD-${input.orderId}`, providerBatchId: null, trackingNumber: `RESI-${input.orderId}`, paid: true, providerStatus: "PENDING PICKUP" }),
  async payUnpaid() {},
  async cancelOrder() {},
  track: async () => ({ trackingNumber: null, providerStatus: "PENDING PICKUP", paid: null, history: [] }),
};
beforeEach(async () => { await resetFixtures(); setProviderCheckTransport(new FakeProviderCheck()); setBookingAdapter(adapter); });
afterEach(() => { setProviderCheckTransport(null); setBookingAdapter(null); });

/** "ok", the service's code, or the database's. */
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? e.name ?? String(e));
const orderOf = async (id: number) => (await admin.select().from(order).where(eq(order.id, id)))[0]!;
const stockOf = async (id: number) => (await admin.select({ stock: variant.stock }).from(variant).where(eq(variant.id, id)))[0]!.stock;
const recordOf = (id: number) => admin.select().from(orderOwnWaybillEnd).where(eq(orderOwnWaybillEnd.orderId, id));
const returnOf = (id: number) => admin.select().from(orderReturnLine).where(eq(orderReturnLine.orderId, id)).orderBy(orderReturnLine.variantId);
const movesOf = (id: number) => admin.select({ variantId: stockAdjustment.variantId, delta: stockAdjustment.delta, actor: stockAdjustment.actorUserId }).from(stockAdjustment).where(eq(stockAdjustment.orderId, id)).orderBy(stockAdjustment.variantId);
const auditOf = (id: number, action: string) => admin.select().from(auditLog).where(and(eq(auditLog.action, action), eq(auditLog.subjectId, String(id))));
const byHand = async (scope: SellerScope, id: number) => {
  await transitionOrder(scope, id, "confirm");
  await transitionOrder(scope, id, "process");
  await transitionOrder(scope, id, "ship", { trackingNumber: `HAND-${id}` });
  return id;
};
const shipped = async (s: Own) => byHand(s.owner, await codOrder(s));
const staffOf = async (s: Own) => {
  const userId = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId, role: "staff" });
  return seller(userId, s.storeId);
};
const end = (outcome: "completed" | "returned", over: Record<string, unknown> = {}) => ({ outcome, happenedOn: wibToday(), reason: "Pembeli kabari lewat WhatsApp", ...over });
const rts = (s: { storeId: number }, id: number) => withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, id, "returned", { source: "provider", note: "RTS uji" }));
/** The seller login writing past the service. */
const raw = (s: Own, id: number, over: Partial<typeof orderOwnWaybillEnd.$inferInsert> = {}, move?: "completed" | "returned") =>
  code(withStore(db, s.storeId, async (tx) => {
    await tx.insert(orderOwnWaybillEnd).values({ storeId: s.storeId, orderId: id, outcome: "completed", happenedOn: wibToday(), reason: "langsung ke database", actorUserId: s.ownerId, ...over });
    if (move) await tx.update(order).set({ status: move }).where(eq(order.id, id));
  }));

describe("T-193 the owner ends an order shipped with an own waybill", () => {
  it("received: completed and COD paid now, whatever day was typed; history, audit and record name the owner, no platform credit; a second submit changes nothing", async () => {
    const s = await ownStore("end-ok");
    const id = await shipped(s);
    await admin.update(orderStatusHistory).set({ createdAt: new Date(Date.now() - 5 * DAY) }).where(and(eq(orderStatusHistory.orderId, id), eq(orderStatusHistory.toStatus, "shipped")));
    const typed = wibDay(new Date(Date.now() - 3 * DAY));
    const from = Date.now();
    await endOwnWaybill(s.owner, id, end("completed", { happenedOn: typed }));
    const o = await orderOf(id);
    expect(o.status).toBe("completed");
    expect(o.paidAt!.getTime()).toBeGreaterThan(from - 5_000);
    expect(await recordOf(id)).toMatchObject([{ outcome: "completed", happenedOn: typed, actorUserId: s.ownerId }]);
    const last = (await getOrder(s.owner, id))!.history.at(-1)!;
    expect(last).toMatchObject({ fromStatus: "shipped", toStatus: "completed", actorName: "end-ok-owner" });
    expect(last.note).toContain("Pembeli kabari lewat WhatsApp");
    expect(await auditOf(id, "order.own_waybill.end")).toMatchObject([{ storeId: s.storeId, actorUserId: s.ownerId, actorCapability: "finance.confirm_payment", reason: `completed on:${typed}` }]); // what the owner typed stays out of the audit
    expect(await admin.select().from(ledgerEntry).where(eq(ledgerEntry.storeId, s.storeId))).toEqual([]);
    expect(await returnOf(id)).toEqual([]);
    expect(await code(endOwnWaybill(s.owner, id, end("completed")))).toBe("ok");
    expect(await code(endOwnWaybill(s.owner, id, end("returned")))).toBe("invalid_transition");
    expect(await recordOf(id)).toHaveLength(1);
    expect(await auditOf(id, "order.own_waybill.end")).toHaveLength(1);
  });

  it("back at the store: returned, unpaid, and the goods wait for the check", async () => {
    const s = await ownStore("end-back");
    const id = await shipped(s);
    const before = await stockOf(s.variantId);
    await endOwnWaybill(s.owner, id, end("returned"));
    expect(await orderOf(id)).toMatchObject({ status: "returned", paidAt: null });
    expect(await returnOf(id)).toMatchObject([{ variantId: s.variantId, quantity: 1, sellable: null }]);
    expect(await stockOf(s.variantId)).toBe(before);
  });

  it("the affiliate's waiting time starts at the record, and a return voids the commission", async () => {
    // A sandbox test order earns no commission, so a real order is frozen as `seller_owned` here.
    const s = await makeStore("end-aff");
    await openStore(s, 1_000);
    await optIn(s);
    const a = await makeAffiliate();
    await affiliateCode(a, "HEMAT10");
    await member(a, s);
    const sold = async () => {
      const { orderId } = await buy(s, { code: "HEMAT10" });
      await withoutGuard("order_financials", "order_financials_guard", () => withoutGuard("order_financials", "order_financials_money_guard", () => admin.execute(sql`update order_financials set money_mode = 'seller_owned', payment_fee_bearer = 'seller', cod_fee_bearer = 'seller', fee_rate_version = 1 where order_id = ${orderId}`)));
      return byHand(s.owner, orderId);
    };
    const [done, back] = [await sold(), await sold()];
    const of = async (id: number) => (await admin.select().from(affiliateCommission).where(eq(affiliateCommission.orderId, id)))[0]!;
    expect(await of(done)).toMatchObject({ status: "pending", deliveredAt: null });
    await endOwnWaybill(s.owner, done, end("completed"));
    await endOwnWaybill(s.owner, back, end("returned"));
    const c = await of(done);
    expect(c.payableAt!.getTime() - c.deliveredAt!.getTime()).toBe(c.holdDays * DAY);
    expect(Math.abs(c.deliveredAt!.getTime() - Date.now())).toBeLessThan(60_000);
    expect(await of(back)).toMatchObject({ status: "void", voidReason: "order_returned" });
  });

  it("staff cannot, neither through the service nor as the actor of a row written past it; another store's owner neither", async () => {
    const [s, other] = [await ownStore("end-staff"), await ownStore("end-other")];
    const id = await shipped(s);
    const staff = await staffOf(s);
    expect(await code(endOwnWaybill(staff, id, end("completed")))).toBe("forbidden");
    expect(await code(endOwnWaybill(other.owner, id, end("completed")))).toBe("not_found");
    expect(await raw(s, id, { actorUserId: staff.userId }, "completed")).toBe("42501");
    expect(await raw(s, id, { actorUserId: other.ownerId }, "completed")).toBe("42501");
    expect(await raw(other, id, {}, "completed")).not.toBe("ok"); // store B naming store A's order
    expect((await orderOf(id)).status).toBe("shipped");
  });

  it("the day lies between the day it was shipped and today, for the service and the database", async () => {
    const s = await ownStore("end-day");
    const id = await shipped(s);
    const [yesterday, tomorrow] = [wibDay(new Date(Date.now() - DAY)), wibDay(new Date(Date.now() + DAY))];
    for (const happenedOn of [yesterday, tomorrow]) {
      expect(await code(endOwnWaybill(s.owner, id, end("completed", { happenedOn })))).toBe("end_date");
      expect(await raw(s, id, { happenedOn })).toBe("23514");
    }
    expect(await code(endOwnWaybill(s.owner, id, end("completed", { reason: "ok" })))).toBe("ZodError");
    expect(await recordOf(id)).toEqual([]);
  });

  it("an order whose money Bukalaris holds keeps the four-eyes completion: the owner's record is refused by the service and the database", async () => {
    const s = await makeStore("end-platform");
    const { orderId } = await paidPrepaid(s);
    await transitionOrder(s.owner, orderId, "process");
    await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `HAND-${orderId}` });
    expect(await code(endOwnWaybill(s.owner, orderId, end("completed")))).toBe("platform_held_order");
    expect(await raw(s as unknown as Own, orderId, {}, "completed")).toBe("42501");
    expect((await orderOf(orderId)).status).toBe("shipped");
  });

  it("a parcel booked on the courier account follows the courier in every state; once the booking ended, the own waybill can be ended by the owner", async () => {
    const s = await ownStore("end-booked");
    const id = await booked(s);
    expect((await orderOf(id)).status).toBe("shipped");
    for (const status of ["queued", "booking", "unknown", "awaiting_balance", "awaiting_account", "booked", "in_transit", "problem", "delivered", "returned", "failed", "cancelled"] as const) {
      await admin.update(shipment).set({ status }).where(eq(shipment.orderId, id)); // the order still carries this booking's waybill
      expect({ status, service: await code(endOwnWaybill(s.owner, id, end("completed"))), database: await raw(s, id, {}, "completed") }).toEqual({ status, service: "courier_decides", database: "42501" });
    }
    await admin.update(shipment).set({ status: "booked" }).where(eq(shipment.orderId, id));
    await cancelBooking(s.me, id);
    await run();
    expect((await orderOf(id)).status).toBe("processing");
    await transitionOrder(s.owner, id, "ship", { trackingNumber: `HAND-${id}` });
    for (const status of ["booked", "unknown", "awaiting_balance"] as const) { // a second parcel may still be out there
      await admin.update(shipment).set({ status }).where(eq(shipment.orderId, id));
      expect({ status, service: await code(endOwnWaybill(s.owner, id, end("completed"))), database: await raw(s, id, {}, "completed") }).toEqual({ status, service: "courier_decides", database: "42501" });
    }
    await admin.update(shipment).set({ status: "cancelled" }).where(eq(shipment.orderId, id));
    await endOwnWaybill(s.owner, id, end("completed"));
    expect((await orderOf(id)).status).toBe("completed");
  });

  it("an unpaid booking left behind: once the courier account says it is cancelled, the parcel sent with an own waybill stays sent and the owner can end it", async () => {
    const s = await ownStore("end-leftover");
    let gone = false;
    setBookingAdapter({
      ...adapter,
      createOrder: async (input) => ({ providerOrderId: `ORD-${input.orderId}`, providerBatchId: null, trackingNumber: null, paid: false, providerStatus: null }),
      track: async () => ({ trackingNumber: null, providerStatus: gone ? "CANCELLED" : null, paid: false, history: [] }),
    });
    const id = await booked(s);
    await transitionOrder(s.owner, id, "process");
    await transitionOrder(s.owner, id, "ship", { trackingNumber: `HAND-${id}` });
    expect(await code(endOwnWaybill(s.owner, id, end("completed")))).toBe("courier_decides"); // it may still be paid and sent
    gone = true;
    await refreshTracking(s.owner, id);
    await run();
    const [left] = await admin.select().from(shipment).where(eq(shipment.orderId, id));
    expect(left).toMatchObject({ status: "cancelled", lastError: CANCELLED_OWN_WAYBILL_MESSAGE });
    expect(await orderOf(id)).toMatchObject({ status: "shipped", trackingNumber: `HAND-${id}` });
    await endOwnWaybill(s.owner, id, end("completed"));
    expect((await orderOf(id)).status).toBe("completed");
  });

  it("the database lets the seller login end an order only with the record of that outcome in the same transaction, and nobody rewrites a record", async () => {
    const s = await ownStore("end-guard");
    const id = await shipped(s);
    const move = (status: "completed" | "returned") => code(withStore(db, s.storeId, (tx) => tx.update(order).set({ status }).where(eq(order.id, id))));
    expect(await move("completed")).toBe("42501");
    expect(await move("returned")).toBe("42501");
    expect(await raw(s, id, { outcome: "returned" }, "completed")).toBe("42501"); // the record of the other outcome
    expect(await raw(s, id, { createdAt: new Date(Date.now() + DAY) })).toBe("ok"); // a record alone, dated ahead by the caller
    expect((await recordOf(id))[0]!.createdAt.getTime()).toBeLessThan(Date.now() + 5_000);
    expect(await move("completed")).toBe("42501"); // the record of an earlier transaction
    expect(await code(withStore(db, s.storeId, (tx) => tx.update(orderOwnWaybillEnd).set({ outcome: "returned" }).where(eq(orderOwnWaybillEnd.orderId, id))))).toBe("42501");
    expect(await code(withStore(db, s.storeId, (tx) => tx.delete(orderOwnWaybillEnd).where(eq(orderOwnWaybillEnd.orderId, id))))).toBe("42501");
    expect(await code(admin.update(orderOwnWaybillEnd).set({ reason: "diubah belakangan" }).where(eq(orderOwnWaybillEnd.orderId, id)))).toBe("42501");
    expect((await orderOf(id)).status).toBe("shipped");
  });

  it("received and returned at once: one wins, with one record", async () => {
    const s = await ownStore("end-race");
    for (let round = 0; round < 3; round++) {
      const id = await shipped(s);
      const out = await Promise.all([code(endOwnWaybill(s.owner, id, end("completed"))), code(endOwnWaybill(s.owner, id, end("returned")))]);
      expect(out.sort()).toEqual(["invalid_transition", "ok"]);
      const [r] = await recordOf(id);
      expect((await orderOf(id)).status).toBe(r!.outcome);
    }
  });
});

describe("T-194 the goods of a returned order", () => {
  /** A returned platform order: 3 of one variant, 2 of another. */
  async function returned(slug: string) {
    const s = await makeStore(slug, { stock: 10 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 90_000, stock: 10, weightGrams: 500 });
    const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 3 }, "add");
    await setCartLine(s.sf, cart, { variantId: second, quantity: 2 }, "add");
    const { orderId } = await placeOrder(db, cart, buyer({ paymentMethod: "cod" }));
    await byHand(s.owner, orderId);
    await rts(s, orderId);
    return { ...s, second, orderId };
  }

  it("nothing goes back to stock before the check; then only the sellable units do, with one history row per variant, an audit row and who decided", async () => {
    const s = await returned("retur-a");
    expect([await stockOf(s.variantId), await stockOf(s.second)]).toEqual([7, 8]);
    expect(await movesOf(s.orderId)).toEqual([]);
    const staff = await staffOf(s as unknown as Own);
    expect(await checkReturn(staff, s.orderId, { lines: [{ variantId: s.second, sellable: 0 }, { variantId: s.variantId, sellable: 2 }] })).toEqual({ sellable: 2, damaged: 3 });
    expect([await stockOf(s.variantId), await stockOf(s.second)]).toEqual([9, 8]);
    expect(await movesOf(s.orderId)).toEqual([{ variantId: s.variantId, delta: 2, actor: staff.userId }]);
    expect(await returnOf(s.orderId)).toMatchObject([{ variantId: s.variantId, sellable: 2, decidedBy: staff.userId }, { variantId: s.second, sellable: 0, decidedBy: staff.userId }]);
    expect(await auditOf(s.orderId, "order.return.check")).toMatchObject([{ storeId: s.storeId, actorCapability: "inventory.write", reason: "sellable:2 damaged:3" }]);
    expect((await getOrder(s.owner, s.orderId))!.lines.map((l) => l.returned)).toEqual(expect.arrayContaining([{ quantity: 3, sellable: 2 }, { quantity: 2, sellable: 0 }]));
  });

  it("the stock list names the pieces that wait for the check, so a count does not add them twice", async () => {
    const s = await returned("retur-hitung-stok");
    await returned("retur-hitung-stok-b");
    const row = async () => (await inventoryPage(s.owner, {})).rows.find((r) => r.variantId === s.variantId)!;
    expect(await row()).toMatchObject({ stock: 7, reserved: 0, unchecked: 3 });
    await checkReturn(s.owner, s.orderId, { lines: [{ variantId: s.variantId, sellable: 3 }, { variantId: s.second, sellable: 2 }] });
    expect(await row()).toMatchObject({ stock: 10, unchecked: 0 });
  });

  it("two submits at once restock once; a decided line never changes, not even for the seller login writing past the service", async () => {
    const s = await returned("retur-twice");
    const all = { lines: [{ variantId: s.variantId, sellable: 3 }, { variantId: s.second, sellable: 2 }] };
    const out = await Promise.all([code(checkReturn(s.owner, s.orderId, all)), code(checkReturn(s.owner, s.orderId, all))]);
    expect(out.sort()).toEqual(["nothing_to_check", "ok"]);
    expect([await stockOf(s.variantId), await stockOf(s.second)]).toEqual([10, 10]);
    expect(await movesOf(s.orderId)).toHaveLength(2);
    const again = (set: Record<string, unknown>) => code(withStore(db, s.storeId, (tx) => tx.update(orderReturnLine).set(set).where(eq(orderReturnLine.orderId, s.orderId))));
    expect(await again({ sellable: 0 })).toBe("23514");
    expect(await again({ sellable: null, decidedBy: null, decidedAt: null })).toBe("23514");
    expect(await again({ quantity: 99 })).toBe("42501");
  });

  it("an answer that is not about exactly these goods is refused as a whole", async () => {
    const s = await returned("retur-input");
    const other = await returned("retur-input-b");
    const both = (a: number, b: number) => ({ lines: [{ variantId: s.variantId, sellable: a }, { variantId: s.second, sellable: b }] });
    expect(await code(checkReturn(s.owner, s.orderId, { lines: [{ variantId: s.variantId, sellable: 3 }] }))).toBe("validation");
    expect(await code(checkReturn(s.owner, s.orderId, { lines: [{ variantId: s.variantId, sellable: 3 }, { variantId: other.second, sellable: 2 }] }))).toBe("validation");
    expect(await code(checkReturn(s.owner, s.orderId, both(4, 2)))).toBe("validation");
    expect(await code(checkReturn(s.owner, s.orderId, both(-1, 2)))).toBe("ZodError");
    expect(await code(checkReturn(s.owner, other.orderId, both(3, 2)))).toBe("nothing_to_check"); // another store's return is not there
    expect(await code(withStore(db, s.storeId, (tx) => tx.insert(orderReturnLine).values({ storeId: s.storeId, orderId: s.orderId, variantId: s.variantId, quantity: 5 })))).toBe("42501");
    expect(await code(withStore(db, s.storeId, (tx) => tx.update(orderReturnLine).set({ sellable: 4, decidedBy: "x", decidedAt: new Date() }).where(and(eq(orderReturnLine.orderId, s.orderId), eq(orderReturnLine.variantId, s.variantId)))))).toBe("23514");
    expect([await stockOf(s.variantId), await stockOf(s.second)]).toEqual([7, 8]);
  });

  it("a variant that was archived since still takes its goods back", async () => {
    const s = await returned("retur-arsip");
    await admin.execute(sql`update product set status = 'archived' where id = ${s.productId}`);
    expect(await checkReturn(s.owner, s.orderId, { lines: [{ variantId: s.variantId, sellable: 3 }, { variantId: s.second, sellable: 2 }] })).toEqual({ sellable: 5, damaged: 0 });
  });

  it("a cancellation still restocks at once and asks nothing; an order returned before the rule has nothing to check", async () => {
    const s = await makeStore("retur-batal", { stock: 10 });
    const { orderId } = await buy(s);
    await transitionOrder(s.owner, orderId, "reject", { reason: "Stok habis" });
    expect(await stockOf(s.variantId)).toBe(10);
    expect(await returnOf(orderId)).toEqual([]);
    const { orderId: old } = await buy(s);
    await byHand(s.owner, old);
    await rts(s, old);
    await admin.delete(orderReturnLine).where(eq(orderReturnLine.orderId, old)); // as the migration finds it
    expect(await code(checkReturn(s.owner, old, { lines: [{ variantId: s.variantId, sellable: 1 }] }))).toBe("nothing_to_check");
    expect((await sellerWork(s.owner)).returnsOpen).toBe(0);
  });

  it("an order becomes returned only inside the context of its store, so its goods are never lost from view", async () => {
    const s = await makeStore("retur-konteks", { stock: 10 });
    const { orderId } = await buy(s);
    await byHand(s.owner, orderId);
    expect(await code(platform.update(order).set({ status: "returned" }).where(eq(order.id, orderId)))).toBe("42501");
  });

  it("the count on the overview is the list it opens, per store, and empties with the check", async () => {
    const s = await returned("retur-hitung");
    const other = await returned("retur-hitung-b");
    expect((await sellerWork(s.owner)).returnsOpen).toBe(1);
    expect((await listOrders(s.owner, { status: "returned", retur: true })).orders.map((o) => o.id)).toEqual([s.orderId]);
    expect((await orderTotals(s.owner, { period: "7d", retur: true })).orders).toBe(1);
    await checkReturn(s.owner, s.orderId, { lines: [{ variantId: s.variantId, sellable: 0 }, { variantId: s.second, sellable: 0 }] });
    expect((await sellerWork(s.owner)).returnsOpen).toBe(0);
    expect((await listOrders(s.owner, { status: "returned", retur: true })).orders).toEqual([]);
    expect((await sellerWork(other.owner)).returnsOpen).toBe(1);
  });
});
