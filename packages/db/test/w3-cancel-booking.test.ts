import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { auditLog, job, membership, order } from "../src/schema.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import {
  bookShipment, CANCELLED_OWN_WAYBILL_MESSAGE, CANCEL_NOT_DONE_MESSAGE, CANCEL_UNKNOWN_MESSAGE, cancelBooking, linkUnknownBooking, refreshTracking, RELEASED_BY_PROVIDER_MESSAGE, releaseUnknownBooking, setBookingAdapter, SHIPMENT_CANCEL, SHIPMENT_TRACK,
} from "../src/shipping/fulfillment.ts";
import { cancelOutcome, mengantarBooking, ORDER_NOT_FOUND, type BookingAdapter, type TrackingResult } from "../src/shipping/mengantar/booking.ts";
import { MengantarClient, MengantarError } from "../src/shipping/mengantar/client.ts";
import { printCourierLabel } from "../src/shipping/label.ts";
import { sweepParcels } from "../src/shipping/sync.ts";
import { admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { booked, codOrder, makeDue, ownStore, run, saveKey, ship } from "./w3-own-store.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { setCartLine } from "../src/storefront/storefront.ts";

// C45: cancelling a booking on the store's own courier account. The rule under test: only the courier account's own answer, or a later read of it, opens
// the order for a new booking; an outcome nobody knows keeps it blocked.

const TIMEOUT = () => new MengantarError("timeout", "Mengantar: request timed out", 0);
const NOT_FOUND = () => new MengantarError("invalid_shape", "Mengantar: order not found in tracking response", 200, undefined, ORDER_NOT_FOUND);
const listed = (providerStatus = "PENDING PICKUP"): TrackingResult => ({ trackingNumber: null, providerStatus, paid: null, history: [] });
/** A courier account that books at once; what a cancellation and a read answer is set per test. */
const account = { created: 0, cancels: [] as string[], cancel: async () => {}, track: async (): Promise<TrackingResult> => listed() };
const adapter: BookingAdapter = {
  pickupTime: async () => "TIME-1",
  async createOrder(input) { account.created++; return { providerOrderId: `ORD-${input.orderId}-${account.created}`, providerBatchId: null, trackingNumber: `RESI-${input.orderId}-${account.created}`, paid: true, providerStatus: "PENDING PICKUP" }; },
  async payUnpaid() {},
  async cancelOrder({ providerOrderId }) { account.cancels.push(providerOrderId); await account.cancel(); },
  track: () => account.track(),
};
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const orderOf = async (id: number) => (await platform.select({ status: order.status, trackingNumber: order.trackingNumber }).from(order).where(eq(order.id, id)))[0]!;
const jobs = (kind: string, orderId: number) => platform.select().from(job).where(and(eq(job.kind, kind), sql`${job.payload}->>'orderId' = ${String(orderId)}`)).orderBy(job.id);
const again = (s: Awaited<ReturnType<typeof ownStore>>, id: number) => refusal(bookShipment(s.me, id, { pickupType: "drop_off" }));

beforeEach(() => {
  setProviderCheckTransport(new FakeProviderCheck());
  setBookingAdapter(adapter);
  Object.assign(account, { created: 0, cancels: [], cancel: async () => {}, track: async () => listed() });
});
afterEach(() => { setProviderCheckTransport(null); setBookingAdapter(null); });

describe("what a delete answer proves", () => {
  const ask = async (status: number, body: unknown) => {
    const sent: { method?: string | undefined; body: unknown }[] = [];
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => { sent.push({ method: init?.method, body: JSON.parse(String(init?.body)) }); return new Response(JSON.stringify(body), { status }); }) as typeof fetch;
    const client = new MengantarClient({ apiKey: "API-W3-0123456789", fetchImpl, writeEnabled: true, partnerGate: false });
    const out = await mengantarBooking(client, { pickupAddressId: "x" }).cancelOrder({ providerOrderId: "ORD-1", courierCode: "JT" }).then(() => "gone", cancelOutcome);
    return { out, sent };
  };
  it("names the order by its number and courier, and believes only the count", async () => {
    const ok = await ask(200, { success: true, deletedCount: 1, deletedOrderIds: ["a"] });
    expect(ok).toEqual({ out: "gone", sent: [{ method: "DELETE", body: { orderIds: ["ORD-1"], courier: "JT" } }] });
  });
  it.each([
    ["a success that deleted nothing and gives no reason", 200, { success: true, deletedCount: 0, deletedOrderIds: [] }, "unknown"],
    ["the courier's own refusal", 200, { success: true, deletedCount: 0, errorMessages: ["1: tunggu 5 menit"] }, "refused"],
    ["a refused key", 403, { success: false, message: "Not allowed" }, "refused"],
    ["nothing matched, answered with 200", 200, { success: false, message: "nothing there" }, "unknown"],
    ["nothing matched, answered with 400", 400, { success: false, message: "nothing there" }, "unknown"],
    ["a success without a count", 200, { success: true, message: "ok" }, "unknown"],
    ["a server error", 500, { success: false, message: "x" }, "unknown"],
    ["too many calls", 429, { success: false, message: "x" }, "retry"],
  ])("%s", async (_n, status, body, outcome) => { expect((await ask(status, body)).out).toBe(outcome); });
});

describe("cancelBooking", () => {
  it("a confirmed answer releases the order: back to processing without its waybill, and it can be booked again", async () => {
    const s = await ownStore("w3-ok");
    const id = await booked(s);
    const before = await ship(id);
    expect(await orderOf(id)).toEqual({ status: "shipped", trackingNumber: before.trackingNumber });
    expect(await cancelBooking(s.me, id)).toEqual({ created: true });
    // Blocked from the moment it is asked, before anything is sent.
    expect(await ship(id)).toMatchObject({ status: "unknown", providerOrderId: before.providerOrderId });
    expect(account.cancels).toEqual([]);
    expect(await again(s, id)).toBe("booking_unknown");
    expect(await refusal(printCourierLabel(s.me, id))).toBe("cancel_pending");
    await run();
    expect(account.cancels).toEqual([before.providerOrderId]);
    expect(await ship(id)).toMatchObject({ status: "cancelled", providerStatus: "CANCELLED", lastError: RELEASED_BY_PROVIDER_MESSAGE }); // never "waiting for pickup" beside it
    expect(await orderOf(id)).toEqual({ status: "processing", trackingNumber: null });
    const log = await admin.select({ action: auditLog.action, by: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "shipment.cancel")));
    expect(log).toEqual([{ action: "shipment.cancel", by: s.ownerId }]);
    expect(await again(s, id)).toBe("ok");
    await run();
    expect(account.created).toBe(2);
    expect((await ship(id)).status).toBe("booked");
  });

  it("two clicks at once send one request", async () => {
    const s = await ownStore("w3-double");
    const id = await booked(s);
    const out = await Promise.all([cancelBooking(s.me, id), cancelBooking(s.me, id)]);
    expect(out.map((o) => o.created).sort()).toEqual([false, true]);
    await run();
    expect(await jobs(SHIPMENT_CANCEL, id)).toHaveLength(1);
    expect(account.cancels).toHaveLength(1);
  });

  it("a refusal leaves the booking as it was, with the courier's reason, and still no second booking", async () => {
    const s = await ownStore("w3-refused");
    const id = await booked(s);
    account.cancel = async () => { throw new MengantarError("provider", "Mengantar: Harap tunggu 5 menit", 200, undefined, "ORDER_NOT_DELETED"); };
    await cancelBooking(s.me, id);
    await run();
    const row = await ship(id);
    expect(row).toMatchObject({ status: "booked" });
    expect(row.lastError).toContain("Harap tunggu 5 menit");
    expect((await orderOf(id)).status).toBe("shipped");
    expect(await again(s, id)).toBe("already_booked");
  });

  it("no answer: blocked until a read decides; the order is still there, so the booking stands", async () => {
    const s = await ownStore("w3-listed");
    const id = await booked(s);
    account.cancel = async () => { throw TIMEOUT(); };
    await cancelBooking(s.me, id);
    await run();
    expect(await ship(id)).toMatchObject({ status: "unknown", lastError: CANCEL_UNKNOWN_MESSAGE });
    expect((await orderOf(id)).status).toBe("shipped");
    // Neither a new booking nor a person's word ends it.
    expect(await again(s, id)).toBe("booking_unknown");
    expect(await refusal(releaseUnknownBooking(s.me, id, { reason: "sudah dicek, kosong" }))).toBe("cancel_pending");
    expect(await refusal(linkUnknownBooking(s.me, id, { providerOrderId: "ORD-LAIN" }))).toBe("cancel_pending");
    await platform.update(job).set({ nextAttemptAt: sql`now() - interval '1 second'` }).where(sql`${job.key} like ${`track:${id}:cancel:%`}`);
    await run();
    expect(await ship(id)).toMatchObject({ status: "booked", lastError: CANCEL_NOT_DONE_MESSAGE });
    expect(account.created).toBe(1);
  });

  it("no answer, and the read finds no such order: released", async () => {
    const s = await ownStore("w3-gone");
    const id = await booked(s);
    account.cancel = async () => { throw TIMEOUT(); };
    account.track = async () => { throw NOT_FOUND(); };
    await cancelBooking(s.me, id);
    await run();
    expect((await ship(id)).status).toBe("unknown");
    await makeDue(id);
    await run();
    expect((await ship(id)).status).toBe("cancelled");
    expect(await orderOf(id)).toEqual({ status: "processing", trackingNumber: null });
    expect(await again(s, id)).toBe("ok");
  });

  it("a read that fails decides nothing; the sweep asks again", async () => {
    const s = await ownStore("w3-sweep");
    const id = await booked(s);
    account.cancel = async () => { throw TIMEOUT(); };
    account.track = async () => { throw TIMEOUT(); };
    await cancelBooking(s.me, id);
    await run();
    await makeDue(id);
    await run();
    expect((await ship(id)).status).toBe("unknown");
    expect(await again(s, id)).toBe("booking_unknown");
    // Every queued read is lost: the sweep still finds the parcel.
    await platform.update(job).set({ status: "dead" }).where(sql`${job.kind} = ${SHIPMENT_TRACK} and ${job.status} = 'pending'`);
    await platform.execute(sql`update shipment set last_tracked_at = now() - interval '2 hours', updated_at = now() - interval '2 hours' where order_id = ${id}`);
    account.track = async () => { throw NOT_FOUND(); };
    await sweepParcels(platform);
    await run();
    expect((await ship(id)).status).toBe("cancelled");
  });

  it("a read while the request is still queued does not settle it", async () => {
    const s = await ownStore("w3-race");
    const id = await booked(s);
    await cancelBooking(s.me, id);
    await platform.update(job).set({ nextAttemptAt: sql`now() + interval '1 hour'` }).where(eq(job.kind, SHIPMENT_CANCEL));
    for (const read of [async () => listed(), async (): Promise<TrackingResult> => { throw NOT_FOUND(); }]) {
      account.track = read;
      await platform.execute(sql`update job set next_attempt_at = now() - interval '1 second', status = 'pending', attempts = 0 where kind = ${SHIPMENT_TRACK} and payload->>'orderId' = ${String(id)}`);
      await run();
      expect((await ship(id)).status).toBe("unknown");
    }
  });

  it("an answer read before the cancellation does not bring the parcel back", async () => {
    const s = await ownStore("w3-old-read");
    const id = await booked(s);
    account.cancel = async () => { throw TIMEOUT(); };
    // The read is asked while the parcel is booked; the whole cancellation happens before its answer is applied.
    account.track = async () => {
      account.track = async () => { throw NOT_FOUND(); };
      await cancelBooking(s.me, id);
      await run();
      expect(await ship(id)).toMatchObject({ status: "unknown", lastError: CANCEL_UNKNOWN_MESSAGE });
      return listed();
    };
    await refreshTracking(s.me, id);
    await run();
    expect((await ship(id)).status).toBe("unknown");
    await makeDue(id);
    await run();
    expect((await ship(id)).status).toBe("cancelled");
  });

  it("an order the seller shipped with a waybill of their own keeps it, and the message says so", async () => {
    const s = await ownStore("w3-own-waybill");
    const id = await booked(s);
    await platform.update(order).set({ trackingNumber: "RESI-SENDIRI-1" }).where(eq(order.id, id));
    await cancelBooking(s.me, id);
    await run();
    expect(await ship(id)).toMatchObject({ status: "cancelled", lastError: CANCELLED_OWN_WAYBILL_MESSAGE });
    expect(await orderOf(id)).toEqual({ status: "shipped", trackingNumber: "RESI-SENDIRI-1" });
  });

  it("an empty read under a key saved since the booking proves nothing: the seller checks the account and decides", async () => {
    const s = await ownStore("w3-key");
    const id = await booked(s);
    const { providerOrderId } = await ship(id);
    account.cancel = async () => { throw TIMEOUT(); };
    account.track = async () => { throw NOT_FOUND(); };
    await cancelBooking(s.me, id);
    await run();
    await saveKey(s.me, "API-W3-another-account-0123456789");
    await makeDue(id);
    await run();
    const row = await ship(id);
    expect(row).toMatchObject({ status: "unknown", providerOrderId: null });
    expect(row.lastError).toContain(providerOrderId);
    expect(await again(s, id)).toBe("booking_unknown");
    await releaseUnknownBooking(s.me, id, { reason: "order dihapus di akun lama" });
    expect(await again(s, id)).not.toBe("ok"); // not before the order gave up the waybill
    await run();
    expect(await orderOf(id)).toEqual({ status: "processing", trackingNumber: null });
    expect(await again(s, id)).toBe("ok");
  });

  it("only a parcel that is not picked up, on the store's own account, of this store, by who may ship", async () => {
    const s = await ownStore("w3-rules");
    const id = await booked(s);
    account.track = async () => listed("PICKED UP");
    await refreshTracking(s.me, id);
    await run();
    expect((await ship(id)).status).toBe("in_transit");
    expect(await refusal(cancelBooking(s.me, id))).toBe("not_cancellable");
    const other = await makeStore("w3-other");
    expect(await refusal(cancelBooking(other.owner, id))).toBe("not_found");
    const unbooked = await codOrder(s);
    expect(await refusal(cancelBooking(s.me, unbooked))).toBe("not_found");
    const affiliate = { ...s.me, role: "none" as never, capabilities: new Set() as never };
    expect(await refusal(cancelBooking(affiliate, id))).toBe("forbidden");

    // Staff may: the same work as booking.
    account.track = async () => listed();
    const second = await booked(s);
    const staffId = await makeUser("w3-staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await cancelBooking(await seller(staffId, s.storeId), second)).toEqual({ created: true });

    // A booking on the platform's account belongs to Bukalaris.
    process.env.ALLOW_COD_BOOKING = "1";
    try {
      const { orderId } = await placeOrder(db, await setCartLine(other.sf, undefined, { variantId: other.variantId, quantity: 1 }, "add"), buyer());
      await transitionOrder(other.owner, orderId, "confirm");
      await bookShipment(other.owner, orderId);
      await run();
      expect(await refusal(cancelBooking(other.owner, orderId))).toBe("not_own_account");
    } finally {
      delete process.env.ALLOW_COD_BOOKING;
    }
    expect(account.cancels).not.toContain((await ship(id)).providerOrderId);
  });
});
