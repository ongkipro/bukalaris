import { and, eq, like, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setRequoteAdapter } from "../src/ledger/booking.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeMengantar } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { job, ledgerEntry, order, orderStatusHistory, shipment } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { advanceOrders, BATCH_MAX, bookShipments, orderFulfilment, packingSlips } from "../src/shipping/batch.ts";
import { bookShipment, DROP_OFF_NOTE, KEY_REFUSED_MESSAGE, OWN_UNCERTAIN_MESSAGE, OWN_REFUSED_NEXT_STEP, PICKUP_SLOT_NOTE, pickupTimes, PLATFORM_BOOKING_CLOSED_MESSAGE, REFUSED_MESSAGE, setBookingAdapter, SHIPMENT_BOOK, UNCERTAIN_MESSAGE, type BookingAdapter } from "../src/shipping/fulfillment.ts";
import { MengantarError } from "../src/shipping/mengantar/client.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";

// Fulfilment of several COD parcels: truthful booking errors on the store's own courier account, bulk booking and packing slips. Every provider
// call goes to a scripted adapter; nothing reaches a network.

type Own = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope };
async function ownStore(slug: string): Promise<Own> {
  const s = await makeStore(slug);
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `T16X-${slug}-key-0123456789abcdef`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf); // the buyer's area search records the province the COD filter needs
  return { ...s, me };
}
const run = (batch = 50) => runOnce(platform, { workerId: "W", batch });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
/** A COD order on the store's own account; `confirm: false` leaves it waiting for the seller. */
async function codOrder(s: Own, opts: { confirm?: boolean } = {}) {
  const { options } = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ shippingQuote: formatShippingQuote(options), buyerEmail: "budi@example.com" }));
  if (opts.confirm !== false) await transitionOrder(s.owner, orderId, "confirm");
  return orderId;
}
/** Books with a resi; `fail` may throw per order. Records every order sent to the provider. */
function scripted(fail: (orderId: number) => unknown = () => undefined) {
  const sent: number[] = [];
  const a: BookingAdapter = {
    pickupTime: async () => "TIME-1",
    async createOrder(input) {
      sent.push(input.orderId);
      const err = fail(input.orderId);
      if (err) throw err;
      return { providerOrderId: `ORD-${input.orderId}`, providerBatchId: null, trackingNumber: `RESI-${input.orderId}`, paid: true, providerStatus: "PENDING PICKUP" };
    },
    async payUnpaid() {},
    async cancelOrder() {},
    track: async () => ({ trackingNumber: null, providerStatus: "PENDING PICKUP", paid: true, history: [] }),
  };
  setBookingAdapter(a);
  return sent;
}
const ship = async (orderId: number) => (await platform.select().from(shipment).where(eq(shipment.orderId, orderId)))[0] ?? null;
const bookJobs = async (orderId: number) => (await platform.select({ id: job.id }).from(job).where(and(eq(job.kind, SHIPMENT_BOOK), sql`${job.payload}->>'orderId' = ${String(orderId)}`))).length;

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => {
  setProviderCheckTransport(null);
  setBookingAdapter(null);
  setRequoteAdapter(null);
  delete process.env.ALLOW_COD_BOOKING;
  vi.restoreAllMocks();
});

describe("one step for several orders (S1-07)", () => {
  const statusOf = async (id: number) => (await platform.select({ s: order.status }).from(order).where(eq(order.id, id)))[0]!.s;

  it("takes the step of every order it can, names the one it cannot, and leaves another store's order alone", async () => {
    const [s, other] = [await makeStore("t163-steps"), await makeStore("t163-steps-b")];
    const place = async (x: typeof s) => (await placeOrder(db, await setCartLine(x.sf, undefined, { variantId: x.variantId, quantity: 1 }, "add"), buyer())).orderId;
    const [one, rejected, two, foreign] = [await place(s), await place(s), await place(s), await place(other)];
    await transitionOrder(s.owner, rejected, "reject", { reason: "nomor tidak aktif" });
    const confirmed = await advanceOrders(s.owner, { orderIds: [one, rejected, foreign, two, one].map(String), step: "confirm" });
    expect(confirmed).toEqual([
      { orderId: one, outcome: "done", message: 'Sekarang berstatus "Baru".' },
      { orderId: rejected, outcome: "refused", message: expect.stringContaining("Dibatalkan") },
      { orderId: foreign, outcome: "refused", message: "Pesanan tidak ditemukan." },
      { orderId: two, outcome: "done", message: 'Sekarang berstatus "Baru".' },
    ]);
    expect([await statusOf(one), await statusOf(rejected), await statusOf(two), await statusOf(foreign)]).toEqual(["placed", "cancelled", "placed", "awaiting_confirmation"]);
    // Each through the single writer: one history row per step, by this member. A repeat changes nothing.
    expect((await advanceOrders(s.owner, { orderIds: [one, two], step: "confirm" })).map((r) => r.outcome)).toEqual(["refused", "refused"]);
    expect((await advanceOrders(s.owner, { orderIds: [one, two], step: "process" })).map((r) => r.outcome)).toEqual(["done", "done"]);
    const history = await platform.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, one)).orderBy(orderStatusHistory.id);
    expect(history.map((h) => [h.toStatus, h.actorUserId])).toEqual([["placed", s.ownerId], ["processing", s.ownerId]]);
  });

  it("leaves an order on hold that a colleague held after the list was loaded; the order itself can still be confirmed", async () => {
    const s = await makeStore("t163-steps-held");
    const place = async () => (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer())).orderId;
    const ids = [await place(), await place(), await place()] as const;
    await transitionOrder(s.owner, ids[1], "hold", { reason: "alamat mencurigakan" });
    const results = await advanceOrders(s.owner, { orderIds: ids, step: "confirm" });
    expect(results.map((r) => r.outcome)).toEqual(["done", "refused", "done"]);
    expect(results[1]!.message).toBe("Pesanan sedang ditahan. Buka pesanannya dulu.");
    expect(await Promise.all(ids.map(statusOf))).toEqual(["placed", "on_hold", "placed"]);
    expect(await transitionOrder(s.owner, ids[1], "confirm")).toBe("placed");
  });

  it("refuses any other step, an empty or too long selection, and a member who may not fulfil, before touching an order", async () => {
    const s = await makeStore("t163-steps-no");
    const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer());
    for (const step of ["cancel", "reject", "hold", "pay", "ship", ""]) await expect(advanceOrders(s.owner, { orderIds: [orderId], step }), step).rejects.toMatchObject({ name: "ZodError" });
    for (const ids of [[], Array.from({ length: BATCH_MAX + 1 }, (_, i) => orderId + i)]) await expect(advanceOrders(s.owner, { orderIds: ids, step: "confirm" })).rejects.toMatchObject({ name: "ZodError" });
    expect(await code(advanceOrders({ ...s.owner, role: "viewer" as never }, { orderIds: [orderId], step: "confirm" }))).toBe("forbidden");
    expect(await statusOf(orderId)).toBe("awaiting_confirmation");
  });
});

describe("booking errors on the store's own account say what is known", () => {
  it("a refused scheduled pickup names the provider's reason and points to the time; a refused JNE drop-off to its activation; a refused key to the key", async () => {
    const s = await ownStore("t163-refused");
    const errors: Record<number, unknown> = {};
    scripted((id) => errors[id]);
    const [pickup, drop, key, silent] = [await codOrder(s), await codOrder(s), await codOrder(s), await codOrder(s)];
    errors[pickup] = new MengantarError("http", "Mengantar: time_id is required", 400);
    errors[drop] = new MengantarError("provider", "Mengantar: alamat tidak valid", 200);
    errors[key] = new MengantarError("http", "Mengantar: Not allowed", 403);
    errors[silent] = new MengantarError("http", "Mengantar: HTTP 422", 422);
    await bookShipment(s.me, pickup, { pickupType: "scheduled_pickup", pickupAt: pickupTimes(["JNE"]).first, pickupVolume: "motor" });
    for (const id of [drop, key, silent]) await bookShipment(s.me, id, { pickupType: "drop_off" });
    await run();
    expect(await ship(pickup)).toMatchObject({ status: "failed", lastError: `${REFUSED_MESSAGE} Alasan dari penyedia: "time_id is required". ${PICKUP_SLOT_NOTE} ${OWN_REFUSED_NEXT_STEP}` });
    expect(await ship(drop)).toMatchObject({ status: "failed", lastError: `${REFUSED_MESSAGE} Alasan dari penyedia: "alamat tidak valid". ${DROP_OFF_NOTE} ${OWN_REFUSED_NEXT_STEP}` });
    expect(await ship(key)).toMatchObject({ status: "failed", lastError: KEY_REFUSED_MESSAGE });
    expect(await ship(silent)).toMatchObject({ status: "failed", lastError: `${REFUSED_MESSAGE} Penyedia tidak menyebut alasannya (HTTP 422). ${DROP_OFF_NOTE} ${OWN_REFUSED_NEXT_STEP}` });
  });

  it("an outcome nobody can prove is unknown and blocks a new booking: a plain error, HTTP 408, an error answer that names an order", async () => {
    const s = await ownStore("t163-unknown");
    const errors: Record<number, unknown> = {};
    const sent = scripted((id) => errors[id]);
    const ids = [await codOrder(s), await codOrder(s), await codOrder(s)];
    errors[ids[0]!] = new Error("terminated");
    errors[ids[1]!] = new MengantarError("http", "Mengantar: HTTP 408", 408);
    errors[ids[2]!] = new MengantarError("provider", "Mengantar: gagal", 200, { success: false, data: [{ ORDER_ID: "ORD-X" }] });
    for (const id of ids) await bookShipment(s.me, id, { pickupType: "drop_off" });
    await run();
    for (const id of ids) {
      const row = (await ship(id))!;
      expect(row).toMatchObject({ status: "unknown", lastError: expect.stringContaining(OWN_UNCERTAIN_MESSAGE) });
      expect(row.lastError).not.toContain(REFUSED_MESSAGE);
      expect(await code(bookShipment(s.me, id, { pickupType: "drop_off" }))).toBe("booking_unknown");
    }
    expect((await bookShipments(s.me, { orderIds: ids, pickupType: "drop_off" })).map((r) => r.outcome)).toEqual(["refused", "refused", "refused"]);
    await run();
    expect(sent).toHaveLength(3);
  });

  it("on a platform account an unreadable answer tells the seller to ask first and keeps the reserved debit; a proven refusal returns it", async () => {
    const s = await makeStore("t163-platform");
    // A COD parcel whose courier now costs Rp 3.000 more than the buyer pays: the reservation debits the seller (ADR-0006 decision 7).
    process.env.ALLOW_COD_BOOKING = "1";
    setRequoteAdapter({ ...fakeMengantar, estimate: async (input) => (await fakeMengantar.estimate(input)).map((q) => ({ ...q, providerCost: q.providerCost + 3_000, providerCostCod: q.providerCostCod + 3_000 })) });
    let err: MengantarError;
    scripted(() => err);
    const book = async () => {
      const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer());
      await transitionOrder(s.owner, orderId, "confirm");
      await bookShipment(s.owner, orderId);
      await run();
      const debits = await platform.select({ kind: ledgerEntry.kind }).from(ledgerEntry).where(and(eq(ledgerEntry.orderId, orderId), like(ledgerEntry.kind, "shipping_debit%"))).orderBy(ledgerEntry.id);
      return { row: await ship(orderId), debits: debits.map((d) => d.kind) };
    };
    err = new MengantarError("invalid_shape", "Mengantar create-order response shape mismatch", 200);
    expect(await book()).toMatchObject({ row: { status: "failed", lastError: expect.stringContaining(UNCERTAIN_MESSAGE) }, debits: ["shipping_debit"] });
    err = new MengantarError("http", "Mengantar: alamat tidak valid", 422);
    expect(await book()).toMatchObject({ row: { status: "failed", lastError: expect.stringContaining(REFUSED_MESSAGE) }, debits: ["shipping_debit", "shipping_debit_reversal"] });
  });
});

describe("bulk booking", () => {
  it("one refusal or crash never stops or hides the others: every order has its own result", async () => {
    const s = await ownStore("t163-partial");
    const errors: Record<number, unknown> = {};
    scripted((id) => errors[id]);
    const [a, unconfirmed, b, c] = [await codOrder(s), await codOrder(s, { confirm: false }), await codOrder(s), await codOrder(s)];
    errors[b] = new MengantarError("http", "Mengantar: alamat tidak valid", 400);
    const results = await bookShipments(s.me, { orderIds: [a, unconfirmed, 999_999, b, c], pickupType: "drop_off" });
    expect(results.map((r) => [r.orderId, r.outcome])).toEqual([[a, "queued"], [unconfirmed, "refused"], [999_999, "refused"], [b, "queued"], [c, "queued"]]);
    expect(results[1]!.message).toContain("Menunggu konfirmasi");
    expect(results[2]!.message).toBe("Pesanan tidak ditemukan.");
    await run();
    // The worker's refusal of one parcel leaves the parcels after it alone, and the list shows where each one stands.
    const list = await orderFulfilment(s.me, [a, unconfirmed, b, c]);
    expect([a, unconfirmed, b, c].map((id) => [list.get(id)!.shipmentStatus, list.get(id)!.selectable])).toEqual([["booked", true], [null, false], ["failed", true], ["booked", true]]);
    expect(await ship(a)).toMatchObject({ pickupType: "drop_off" });
  });

  it("an unexpected crash of one order is reported on that order without its text, and the rest go on", async () => {
    const s = await ownStore("t163-crash");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b] = [await codOrder(s), await codOrder(s)];
    let n = 0;
    const exec = new Proxy(s.me.exec as object, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r) as unknown;
        if (k !== "transaction") return v;
        return (...args: unknown[]) => (++n === 1 ? Promise.reject(new Error("connection lost: internal detail")) : (v as (...x: unknown[]) => unknown).apply(t, args));
      },
    });
    const results = await bookShipments({ ...s.me, exec: exec as SellerScope["exec"] }, { orderIds: [a, b], pickupType: "drop_off" });
    expect(results.map((r) => [r.orderId, r.outcome])).toEqual([[a, "error"], [b, "queued"]]);
    expect(results[0]!.message).not.toContain("internal detail");
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("an order paid to the store's own payment account is refused on a platform shipping account at once, with the way out", async () => {
    const s = await makeStore("t163-ownmoney");
    const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ paymentMethod: "manual_transfer" }));
    await run();
    await transitionOrder(s.owner, orderId, "pay");
    // Only an order from before the store connected its own courier account looks like this (platform shipping, own money): set by the superuser.
    await withoutGuard("order_financials", "order_financials_guard", () => withoutGuard("order_financials", "order_financials_money_guard", () =>
      admin.execute(sql`update order_financials set money_mode = 'seller_owned', payment_fee_bearer = 'seller', cod_fee_bearer = 'seller', fee_rate_version = 1 where order_id = ${orderId}`)));
    expect(await bookShipments(s.owner, { orderIds: [orderId] })).toEqual([{ orderId, outcome: "refused", message: PLATFORM_BOOKING_CLOSED_MESSAGE }]);
    expect(await ship(orderId)).toBeNull();
  });

  it("a repeated or parallel submit never books twice, also after the first booking failed", async () => {
    const s = await ownStore("t163-replay");
    const errors: Record<number, unknown> = {};
    const sent = scripted((id) => errors[id]);
    const ids = [await codOrder(s), await codOrder(s)];
    errors[ids[1]!] = new MengantarError("http", "Mengantar: alamat tidak valid", 400);
    const input = { orderIds: [...ids, ids[0]!], pickupType: "drop_off" }; // the same order named twice counts once
    const both = await Promise.all([bookShipments(s.me, input), bookShipments(s.me, input)]);
    for (const id of ids) expect(both.flat().filter((r) => r.orderId === id).map((r) => r.outcome).sort()).toEqual(["already_queued", "queued"]);
    await run();
    expect([...sent].sort()).toEqual([...ids].sort());
    // After the worker: the booked one and the failed one are both refused, and no new job exists.
    const again = await bookShipments(s.me, input);
    expect(again.map((r) => r.outcome)).toEqual(["refused", "refused"]);
    expect(again[1]!.message).toContain("Booking gagal");
    await run();
    expect(sent).toHaveLength(2);
    expect(await Promise.all(ids.map(bookJobs))).toEqual([1, 1]);
    // The single-order retry stays open to the seller who read the reason.
    delete errors[ids[1]!];
    expect(await bookShipment(s.me, ids[1]!, { pickupType: "drop_off" })).toMatchObject({ created: true, attempt: 1 });
  });

  it("another store's order, a missing capability, read-only billing and a selection over the limit book nothing", async () => {
    const a = await ownStore("t163-a");
    const b = await ownStore("t163-b");
    const [mine, theirs] = [await codOrder(a), await codOrder(b)];
    expect(await bookShipments(a.me, { orderIds: [theirs, mine], pickupType: "drop_off" })).toMatchObject([{ orderId: theirs, outcome: "refused", message: "Pesanan tidak ditemukan." }, { orderId: mine, outcome: "queued" }]);
    expect(await ship(theirs)).toBeNull();
    expect((await orderFulfilment(a.me, [theirs])).size).toBe(0);
    const noRole = { ...b.me, role: "viewer" as never };
    expect(await code(bookShipments(noRole, { orderIds: [theirs], pickupType: "drop_off" }))).toBe("forbidden");
    expect(await code(packingSlips(noRole, [theirs]))).toBe("forbidden");
    expect(await code(bookShipments({ ...b.me, billing: { ...b.me.billing, writable: false } }, { orderIds: [theirs], pickupType: "drop_off" }))).toBe("billing_read_only");
    await expect(bookShipments(b.me, { orderIds: [theirs, ...Array.from({ length: BATCH_MAX }, (_, i) => 900_000 + i)], pickupType: "drop_off" })).rejects.toThrow(/Maksimal 20 pesanan/);
    await expect(bookShipments(b.me, { orderIds: [], pickupType: "drop_off" })).rejects.toThrow(/Pilih minimal satu/);
    expect(await ship(theirs)).toBeNull();
  });
});

describe("packing slips", () => {
  it("carry the recipient, courier, real waybill or none, the COD amount the courier collects and the items; no e-mail and no price", async () => {
    const s = await ownStore("t163-slip");
    scripted();
    const [booked, waiting] = [await codOrder(s), await codOrder(s)];
    await bookShipment(s.me, booked, { pickupType: "drop_off" });
    await run();
    const { slips, skipped } = await packingSlips(s.me, [waiting, booked]);
    expect(skipped).toEqual([]);
    expect(slips.map((x) => [x.orderId, x.trackingNumber])).toEqual([[waiting, null], [booked, `RESI-${booked}`]]);
    const cod = (await ship(booked))!.codAmount;
    const [o] = await platform.select({ total: order.total }).from(order).where(eq(order.id, booked));
    expect(cod).toBeGreaterThan(o!.total); // the buyer bears the COD fee
    expect(slips.map((x) => x.codAmountIdr)).toEqual([cod, cod]); // before the booking the slip already names the sum the booking sends
    expect(slips[1]).toMatchObject({ buyerName: "Budi Santoso", buyerPhone: "081234567890", shippingAddress: "Jl. Merdeka No. 1, Bandung 40111", items: [{ variantId: s.variantId, title: "Kaos t163-slip", variantTitle: "M", sku: null, quantity: 1 }] });
    expect(JSON.stringify(slips)).not.toMatch(/budi@example\.com|unitPrice|lineTotal/);
  });

  it("name every order that gets no slip: another store's, not confirmed, redacted", async () => {
    const a = await ownStore("t163-skip-a");
    const b = await ownStore("t163-skip-b");
    const [ok, unconfirmed, redacted, theirs] = [await codOrder(a), await codOrder(a, { confirm: false }), await codOrder(a), await codOrder(b)];
    await redactOrders(a.owner, { orderIds: [redacted], override: true, reason: "Permintaan pembeli lewat WhatsApp" });
    const { slips, skipped } = await packingSlips(a.me, [theirs, ok, unconfirmed, redacted]);
    expect(slips.map((x) => x.orderId)).toEqual([ok]);
    expect(skipped).toEqual([
      { orderId: theirs, reason: "Pesanan tidak ditemukan." },
      { orderId: unconfirmed, reason: expect.stringContaining("Menunggu konfirmasi") },
      { orderId: redacted, reason: "Data pembeli pesanan ini sudah dihapus." },
    ]);
  });
});
