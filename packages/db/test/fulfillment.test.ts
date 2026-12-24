import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import {
  BOOKABLE,
  bookShipment,
  COD_BOOKING_MESSAGE,
  getShipment,
  getShipmentForLink,
  isRetryableBookingError,
  mapProviderStatus,
  MAX_TRACK_POLLS,
  providerStatusLabel,
  refreshTracking,
  REFUSED_MESSAGE,
  REFUSED_NEXT_STEP,
  setBookingAdapter,
  SHIPMENT_BOOK,
  SHIPMENT_TRACK,
  shipmentTimeline,
  trackDelayMs,
  PAID_WAITING_MESSAGE,
  UNCERTAIN_MESSAGE,
  UNPAID_MESSAGE,
  WRITE_DISABLED_MESSAGE,
  type BookingAdapter,
  type BookingInput,
  type BookingResult,
  type TrackingResult,
} from "../src/shipping/fulfillment.ts";
import { enqueue, runOnce } from "../src/ops/jobs/jobs.ts";
import { firstOrder, mengantarBooking, toBookingResult, toCreateOrderCourier, toTrackingResult } from "../src/shipping/mengantar/booking.ts";
import { MengantarClient, MengantarError } from "../src/shipping/mengantar/client.ts";
import { ORDER_NOTIFY, signOrderLink } from "../src/ops/jobs/notify.ts";
import { PROVIDER_ACTOR, transitionOrder } from "../src/seller/commerce/orders.ts";
import { job, ledgerEntry, order, orderStatusHistory, shipment } from "../src/schema.ts";
import { setRequoteAdapter } from "../src/ledger/booking.ts";
import { fakeMengantar, type ProviderQuote } from "../src/payments/providers.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { withStore } from "../src/platform/tenant.ts";
import { admin, buyer, db, makeStore, makeUser, openMengantarGate, platform, seller } from "./helpers.ts";
import { REDACTED, redactOrders } from "../src/seller/commerce/privacy.ts";

// Shipment booking + tracking through the outbox (T-39). Every provider call goes to a
// scripted adapter injected with `setBookingAdapter`; nothing reaches the network.

type Store = Awaited<ReturnType<typeof makeStore>>;
const KINDS = [SHIPMENT_BOOK, SHIPMENT_TRACK];
const shipmentJobs = (orderId: number) =>
  platform
    .select({ kind: job.kind, key: job.key, status: job.status, attempts: job.attempts, nextAttemptAt: job.nextAttemptAt, lastError: job.lastError })
    .from(job)
    .where(and(inArray(job.kind, KINDS), like(job.key, `%:${orderId}:%`)))
    .orderBy(job.id);
const run = async (workerId = "W") => (await runOnce(platform, { workerId })).filter((o) => KINDS.includes(o.kind));
/** Time travel: make every shipment job of the order due (and any lease stale). */
const makeDue = (orderId: number) =>
  platform
    .update(job)
    .set({ nextAttemptAt: sql`now() - interval '1 second'`, lockedUntil: sql`case when ${job.lockedUntil} is null then null else now() - interval '1 second' end` })
    .where(and(inArray(job.kind, KINDS), like(job.key, `%:${orderId}:%`)));
const row = async (orderId: number) => (await platform.select().from(shipment).where(eq(shipment.orderId, orderId)))[0] ?? null;
/** Backends of this database waiting on a lock in a statement that matches `re` (as the superuser, who sees every role's wait). */
const waitingIn = async (re: string) =>
  Number((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ~* ${re}`))[0]!.n);
/** The order's shipping debit and its reversal (ADR-0006 decision 7), in order. */
const debits = async (orderId: number) =>
  (await admin.select({ kind: ledgerEntry.kind }).from(ledgerEntry).where(and(eq(ledgerEntry.orderId, orderId), like(ledgerEntry.kind, "shipping_debit%"))).orderBy(ledgerEntry.id)).map((r) => r.kind);
const orderRow = async (orderId: number) => (await platform.select({ status: order.status, trackingNumber: order.trackingNumber }).from(order).where(eq(order.id, orderId)))[0]!;
const history = async (orderId: number) =>
  (await platform.select({ from: orderStatusHistory.fromStatus, to: orderStatusHistory.toStatus, actor: orderStatusHistory.actorUserId, note: orderStatusHistory.note }).from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId)).orderBy(orderStatusHistory.id));
const minutesFromNow = (d: Date) => (d.getTime() - Date.now()) / 60_000;

/** A confirmed order: transfer paid by the seller (`placed`), or COD confirmed. */
async function placed(s: Store, over: Record<string, unknown> = {}) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer", buyerEmail: "budi@example.com", ...over }));
  await runOnce(platform, { workerId: "setup" }); // payment instruction + created mails
  await transitionOrder(s.owner, orderId, over.paymentMethod === "cod" ? "confirm" : "pay");
  return orderId;
}

type Scripted = BookingAdapter & { calls: { createOrder: number; payUnpaid: number; track: number }; inputs: BookingInput[]; tracks: TrackingResult[] };
/** Books instantly with a resi; `track` replays `tracks` in order (last one repeats). */
function scripted(over: Partial<BookingAdapter> = {}, tracks: TrackingResult[] = []): Scripted {
  const a: Scripted = {
    calls: { createOrder: 0, payUnpaid: 0, track: 0 },
    inputs: [],
    tracks,
    pickupTime: async () => "TIME-1",
    async createOrder(input) {
      a.calls.createOrder++;
      a.inputs.push(input);
      return { providerOrderId: `MGT-${input.orderId}`, providerBatchId: `B-${input.orderId}`, trackingNumber: `RESI-${input.orderId}`, paid: true, providerStatus: "PENDING PICKUP" };
    },
    async cancelOrder() {},
    async payUnpaid() {
      a.calls.payUnpaid++;
    },
    async track() {
      const t = a.tracks[Math.min(a.calls.track, a.tracks.length - 1)] ?? { trackingNumber: null, providerStatus: "PENDING PICKUP", paid: null, history: [] };
      a.calls.track++;
      return t;
    },
    ...over,
  };
  return a;
}
const status = (providerStatus: string, desc = providerStatus, trackingNumber: string | null = null): TrackingResult => ({ trackingNumber, providerStatus, paid: trackingNumber ? true : null, history: [{ at: "07-10-2026 10:00", desc }] });

afterEach(() => {
  setBookingAdapter(null);
  delete process.env.ALLOW_COD_BOOKING;
});

describe("booking through the outbox (T-39, PR-5)", () => {
  it("concurrent requests and duplicate clicks create one shipment and one job; the worker books once; a re-run after a lost lease books nothing more", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted();
    setBookingAdapter(adapter);
    const orderId = await placed(s);

    const outcomes = await Promise.all([bookShipment(s.owner, orderId), bookShipment(s.owner, orderId), bookShipment(s.owner, orderId)]);
    expect(outcomes.filter((o) => o.created)).toHaveLength(1);
    expect(new Set(outcomes.map((o) => o.shipmentId)).size).toBe(1);
    expect(await shipmentJobs(orderId)).toMatchObject([{ kind: SHIPMENT_BOOK, key: `shipment:${orderId}:0`, status: "pending" }]);
    expect(await row(orderId)).toMatchObject({ status: "queued", courierCode: "JNE", weightKg: 1, codAmount: 0, requestedBy: s.ownerId, trackingNumber: null });
    expect(await orderRow(orderId)).toMatchObject({ status: "placed" });

    expect(await run()).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(adapter.calls.createOrder).toBe(1);
    expect(adapter.inputs[0]).toMatchObject({ orderId, courierCode: "JNE", destinationAreaId: "b1b1b1b1b1b1b1b1b1b1b1b1", codAmount: 0, goodsValue: 100_000, quantity: 1, buyerName: "Budi Santoso", parcelContent: "Kaos toko-a" });
    const booked = (await row(orderId))!;
    expect(booked).toMatchObject({ status: "booked", providerOrderId: `MGT-${orderId}`, providerBatchId: `B-${orderId}`, trackingNumber: `RESI-${orderId}`, paid: true, providerStatus: "PENDING PICKUP", lastError: null });
    expect(booked.bookedAt).toBeInstanceOf(Date);
    // The order moved placed → processing → shipped through the one transition, actor = requester, resi stored.
    expect(await orderRow(orderId)).toEqual({ status: "shipped", trackingNumber: `RESI-${orderId}` });
    expect(await history(orderId)).toMatchObject([
      { from: "awaiting_payment", to: "placed" },
      { from: "placed", to: "processing", actor: s.ownerId },
      { from: "processing", to: "shipped", actor: s.ownerId, note: `RESI-${orderId}` },
    ]);
    // Exactly one "shipped" mail intent (T-36), and the first tracking poll is scheduled ~15 min out.
    const shipped = await platform.select({ key: job.key }).from(job).where(and(eq(job.kind, ORDER_NOTIFY), like(job.key, `notify:${orderId}:shipped:%`)));
    expect(shipped).toEqual([{ key: `notify:${orderId}:shipped:buyer` }]);
    const [, track] = await shipmentJobs(orderId);
    expect(track).toMatchObject({ kind: SHIPMENT_TRACK, key: `track:${orderId}:0`, status: "pending" });
    expect(minutesFromNow(track!.nextAttemptAt)).toBeGreaterThan(14);

    // Lost lease: the booking job is claimed again — the handler sees `booked` and does nothing.
    await platform.update(job).set({ status: "running", lockedBy: "dead", lockedUntil: sql`now() - interval '1 second'`, nextAttemptAt: sql`now() - interval '1 second'` }).where(eq(job.key, `shipment:${orderId}:0`));
    expect(await run("B")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done", attempts: 2 }]);
    expect(adapter.calls.createOrder).toBe(1);
    await expect(bookShipment(s.owner, orderId)).rejects.toMatchObject({ code: "already_booked" });
    // Seller view carries the same record.
    expect(await getShipment(s.owner, orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}` });
  });

  it("a worker lost mid-booking fails closed (no blind second provider order); the seller can retry", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted();
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    await platform.update(shipment).set({ status: "booking" }).where(eq(shipment.orderId, orderId)); // as left by a crashed worker
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(adapter.calls.createOrder).toBe(0);
    expect(await row(orderId)).toMatchObject({ status: "failed", lastError: expect.stringContaining("Booking terputus") });
    expect(await orderRow(orderId)).toMatchObject({ status: "placed" });

    expect(await bookShipment(s.owner, orderId)).toMatchObject({ attempt: 1, created: true });
    expect(await row(orderId)).toMatchObject({ status: "queued", bookingAttempts: 1, lastError: null });
    expect(await run()).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(adapter.calls.createOrder).toBe(1);
    expect(await row(orderId)).toMatchObject({ status: "booked" });
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped" });
  });

  it("insufficient balance → awaiting_balance with an explicit message; retry pays the batch once and a tracking read fetches the resi", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted({
      async createOrder(input) {
        adapter.calls.createOrder++;
        return { providerOrderId: `MGT-${input.orderId}`, providerBatchId: `B-${input.orderId}`, trackingNumber: null, paid: false, providerStatus: null };
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run()).toMatchObject([{ status: "done" }]); // not a retry: a human must top up first
    expect(await row(orderId)).toMatchObject({ status: "awaiting_balance", providerOrderId: `MGT-${orderId}`, trackingNumber: null, paid: false, lastError: UNPAID_MESSAGE });
    expect(await orderRow(orderId)).toMatchObject({ status: "placed", trackingNumber: null });
    expect(await shipmentJobs(orderId)).toHaveLength(1); // no tracking poll without a resi

    // Topped up: the retry pays the unpaid batch, then tracking returns the resi.
    adapter.tracks.push(status("PENDING PICKUP", "Order dibayar", `RESI-${orderId}`));
    expect(await bookShipment(s.owner, orderId)).toMatchObject({ attempt: 1, created: true });
    expect(await bookShipment(s.owner, orderId)).toMatchObject({ attempt: 1, created: false }); // duplicate click
    expect(await row(orderId)).toMatchObject({ status: "queued", bookingAttempts: 1 });
    // A stale attempt-0 job re-run (lost lease) is ignored: only the current attempt acts.
    await platform.update(job).set({ status: "pending", nextAttemptAt: sql`now() - interval '1 second'` }).where(eq(job.key, `shipment:${orderId}:0`));
    expect(await run()).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }, { kind: SHIPMENT_BOOK, status: "done" }]);
    expect(adapter.calls).toEqual({ createOrder: 1, payUnpaid: 1, track: 0 });
    expect(await row(orderId)).toMatchObject({ status: "awaiting_balance", lastError: PAID_WAITING_MESSAGE });
    expect(await run()).toMatchObject([{ kind: SHIPMENT_TRACK, status: "done" }]);
    expect(adapter.calls).toEqual({ createOrder: 1, payUnpaid: 1, track: 1 });
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, paid: true, lastError: null, trackingHistory: [{ at: "07-10-2026 10:00", desc: "Order dibayar" }] });
    expect(await orderRow(orderId)).toEqual({ status: "shipped", trackingNumber: `RESI-${orderId}` });
    expect((await shipmentJobs(orderId)).map((j) => j.key)).toEqual([`shipment:${orderId}:0`, `shipment:${orderId}:1`, `track:${orderId}:pay:1`, `track:${orderId}:b1:1`]);
  });

  it("409 (concurrent batch) retries with backoff and books exactly one provider order; a timeout fails closed instead of risking a second order", async () => {
    const s = await makeStore("toko-a");
    let fail: unknown = new MengantarError("http", "Mengantar: Sedang ada proses pembuatan order", 409);
    const base = scripted();
    const adapter = scripted({
      async createOrder(input) {
        if (fail) {
          const err = fail;
          fail = null;
          throw err;
        }
        return base.createOrder(input);
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    // T-142 review finding 3: the job keeps the status only; the courier's text is on the shipment row, where a redaction finds it.
    expect(await run()).toMatchObject([{ status: "pending", attempts: 1, error: "Error: Booking deferred: HTTP 409, nothing created; retried with backoff." }]);
    expect(await row(orderId)).toMatchObject({ status: "queued", providerOrderId: null, lastError: expect.stringContaining("Sedang ada proses") });
    const [j] = await shipmentJobs(orderId);
    expect(j!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 3_000); // backoff, not immediately due
    expect(await run()).toEqual([]);
    await makeDue(orderId);
    expect(await run()).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done", attempts: 2 }]);
    expect(base.calls.createOrder).toBe(1);
    expect(await row(orderId)).toMatchObject({ status: "booked", lastError: null });

    // Timeout / network / 5xx: the provider may have created the order — never retried.
    for (const err of [new MengantarError("timeout", "Mengantar timed out after 8000 ms"), new MengantarError("http", "Mengantar: HTTP 502", 502)]) {
      fail = err;
      const other = await placed(s);
      await bookShipment(s.owner, other);
      expect(await run()).toMatchObject([{ status: "done", attempts: 1 }]);
      expect(await row(other)).toMatchObject({ status: "failed", providerOrderId: null, lastError: expect.stringContaining(UNCERTAIN_MESSAGE) });
      expect(await orderRow(other)).toMatchObject({ status: "placed" });
    }
    expect(base.calls.createOrder).toBe(1);
  });

  it("permanent provider errors and the write lock mark the shipment failed without retries; the real client never calls fetch without the flag", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted({
      async createOrder() {
        throw new MengantarError("http", "Mengantar: customerAddressDataId tidak valid", 400, undefined, "X000");
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(await row(orderId)).toMatchObject({ status: "failed", lastError: `${REFUSED_MESSAGE} Alasan dari penyedia: "customerAddressDataId tidak valid". ${REFUSED_NEXT_STEP}` }); // no drop-off advice: a platform account has no choice of pickup
    expect(await orderRow(orderId)).toMatchObject({ status: "placed" });

    // Real adapter over a client without MENGANTAR_WRITE_ENABLED: refused before any request.
    const fetchImpl = async () => {
      throw new Error("fetch must not be called");
    };
    const real = mengantarBooking(new MengantarClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch, writeEnabled: false }), { pickupAddressId: "a0a0a0a0a0a0a0a0a0a0a0a0" });
    setBookingAdapter(real);
    const second = await placed(s);
    await bookShipment(s.owner, second);
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(await row(second)).toMatchObject({ status: "failed", lastError: WRITE_DISABLED_MESSAGE });
    await expect(real.payUnpaid("b", "JNE")).rejects.toMatchObject({ code: "write_disabled" });
  });

  it("COD bookings are refused while Q-17 is open unless ALLOW_COD_BOOKING=1; the worker re-checks the flag", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted();
    setBookingAdapter(adapter);
    const orderId = await placed(s, { paymentMethod: "cod" });
    await expect(bookShipment(s.owner, orderId)).rejects.toMatchObject({ code: "cod_booking_disabled", message: COD_BOOKING_MESSAGE });
    expect(await row(orderId)).toBeNull();

    process.env.ALLOW_COD_BOOKING = "1";
    await bookShipment(s.owner, orderId);
    expect(await row(orderId)).toMatchObject({ status: "queued", codAmount: 100_000 + 17_500 }); // goods + COD ongkir (fake JNE 15 494 + Rp 2 000 margin, rounded to 500)
    // Flag withdrawn before the worker ran: refused there too, with the same message.
    delete process.env.ALLOW_COD_BOOKING;
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(adapter.calls.createOrder).toBe(0);
    expect(await row(orderId)).toMatchObject({ status: "failed", lastError: COD_BOOKING_MESSAGE });

    process.env.ALLOW_COD_BOOKING = "1";
    await bookShipment(s.owner, orderId);
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(adapter.inputs[0]).toMatchObject({ codAmount: 117_500, goodsValue: 100_000 });
    expect(await row(orderId)).toMatchObject({ status: "booked" });
  });

  it("only confirmed/processing orders of the seller's own store can be booked; an order cancelled before the worker ran is not booked", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    const adapter = scripted();
    setBookingAdapter(adapter);
    const cartId = await setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 1 }, "add");
    const { orderId: unpaid } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer" }));
    await expect(bookShipment(a.owner, unpaid)).rejects.toMatchObject({ code: "not_bookable" });
    await expect(bookShipment(b.owner, unpaid)).rejects.toMatchObject({ code: "not_found" });
    expect(BOOKABLE).toEqual(["placed", "processing"]);

    const orderId = await placed(a);
    await transitionOrder(a.owner, orderId, "process");
    await bookShipment(a.owner, orderId);
    await transitionOrder(a.owner, orderId, "cancel", { reason: "pembeli membatalkan" });
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(adapter.calls.createOrder).toBe(0);
    expect(await row(orderId)).toMatchObject({ status: "failed", lastError: expect.stringContaining('"Dibatalkan"') });
    expect(await getShipment(b.owner, orderId)).toBeNull();
    await expect(refreshTracking(b.owner, orderId)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("T-142: booking writes after a redaction (SEC-19)", () => {
  /** A booking adapter that stops in `createOrder` until released, then answers (or throws) with `answer`. */
  function paused(answer: (input: BookingInput) => BookingResult) {
    let called!: () => void;
    const calling = new Promise<void>((r) => (called = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const adapter = scripted({
      async createOrder(input) {
        adapter.calls.createOrder++;
        called();
        await released;
        return answer(input);
      },
    });
    return { adapter, calling, release };
  }
  /** Free text from the courier that names the buyer: not a documented category (T-147). */
  const NAMED = "Diterima oleh Budi Santoso";
  /** A courier answer: with a resi (paid), or an unpaid order without one yet. */
  const answer =
    (resi: boolean, providerStatus: string | null) =>
    (input: BookingInput): BookingResult => ({ providerOrderId: `MGT-${input.orderId}`, providerBatchId: `B-${input.orderId}`, trackingNumber: resi ? `RESI-${input.orderId}` : null, paid: resi, providerStatus });
  const answered = answer(true, NAMED);
  const reason = "pembeli minta datanya dihapus";
  /** Backends of this database waiting on a lock in a statement that matches `re` (as the superuser, who sees every role's wait). */
  /** The buyer asks for erasure while the courier books: the seller redacts the open order (with an override) while the courier call is open. */
  async function redactWhileBooking(courier: (input: BookingInput) => BookingResult) {
    const s = await makeStore("toko-a");
    const p = paused(courier);
    setBookingAdapter(p.adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    const worker = run();
    try {
      await p.calling;
      expect((await redactOrders(s.owner, { orderIds: [orderId], override: true, reason })).orders).toBe(1);
    } finally {
      p.release();
      await Promise.allSettled([worker]);
    }
    return { orderId, outcomes: await worker };
  }

  it.each([
    ["with a resi", true, NAMED, { status: "booked", providerStatus: REDACTED }],
    ["unpaid, without a resi yet", false, NAMED, { status: "awaiting_balance", providerStatus: REDACTED }],
    ["whose status is a code", true, "PENDING PICKUP", { status: "booked", providerStatus: "PENDING PICKUP" }],
    // T-147 (D-71): upper case passes any shape rule; only a documented category stays.
    ["whose status is upper-case free text", true, NAMED.toUpperCase(), { status: "booked", providerStatus: REDACTED }],
    ["whose status is an undocumented code", true, "WAREHOUSE HOLD", { status: "booked", providerStatus: REDACTED }],
  ] as const)("a booking %s, answered after a redaction committed, keeps no courier text: a documented category stays, anything else is [dihapus]", async (_, resi, status, expected) => {
    const { orderId, outcomes } = await redactWhileBooking(answer(resi, status));
    expect(outcomes).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(await row(orderId)).toMatchObject({ ...expected, trackingNumber: resi ? `RESI-${orderId}` : null });
  });

  it.each([
    [422, "failed", "done"],
    [429, "queued", "pending"],
  ] as const)("a courier error %i that names the buyer, answered after a redaction, is kept as [dihapus], and its job keeps no courier text", async (code, status, jobStatus) => {
    const { orderId, outcomes } = await redactWhileBooking(() => {
      throw new MengantarError("http", "Mengantar: penerima Budi Santoso 081234567890 tidak valid", code);
    });
    expect(outcomes).toMatchObject([{ kind: SHIPMENT_BOOK, status: jobStatus }]);
    expect(await row(orderId)).toMatchObject({ status, lastError: REDACTED });
    // Review finding 3: a retried job's error (the job list in the Owner console, the worker's log line) carries the HTTP status only.
    expect([outcomes[0]!.error, ...(await shipmentJobs(orderId)).map((j) => j.lastError)].join(" ")).not.toMatch(/Budi|0812/);
  });

  // T-148 (T-147 review): a failed tracking read's job, like a booking's, keeps the error kind and HTTP status only: its `last_error`, the worker's
  // log line and the Owner console's job list are never redacted.
  it.each([
    ["an HTTP refusal naming the buyer", new MengantarError("http", "Mengantar: paket untuk Budi Santoso 081234567890 tidak ditemukan", 404), "Tracking read failed: http, HTTP 404."],
    ["a refusal naming the buyer inside a 200 answer", new MengantarError("provider", "Mengantar: penerima Budi Santoso 081234567890 belum valid", 200), "Tracking read failed: provider, HTTP 200."],
    ["a network failure, which has no HTTP status", new MengantarError("network", "Mengantar request failed: socket hang up"), "Tracking read failed: network."],
  ] as const)("a tracking read that fails with %s keeps no courier text in its job (T-148)", async (_, error, kept) => {
    const s = await makeStore("toko-a");
    setBookingAdapter(scripted({ async track() { throw error; } }));
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    await run("book");
    await refreshTracking(s.owner, orderId);
    const outcomes = (await run("track")).filter((o) => o.kind === SHIPMENT_TRACK);
    expect(outcomes).toMatchObject([{ status: "pending", error: `Error: ${kept}` }]);
    expect([outcomes[0]!.error, ...(await shipmentJobs(orderId)).map((j) => j.lastError)].join(" ")).not.toMatch(/Budi|0812/);
  });

  it("a courier answer that arrives while a redaction runs waits for it, then keeps no courier text", async () => {
    const s = await makeStore("toko-a");
    const p = paused(answered);
    setBookingAdapter(p.adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    // Pause the redaction after it locked the order and ran its shipment scrub (nothing to scrub yet): hold the buyer's "created" mail row, which it overwrites last.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let holding!: () => void;
    let holdFailed!: (e: unknown) => void;
    const held = new Promise<void>((res, rej) => ((holding = res), (holdFailed = rej)));
    const holder = platform.transaction(async (tx) => {
      const rows = await tx.execute(sql`select 1 from order_notification where order_id = ${orderId} and event = 'created' and recipient = 'buyer' for update`);
      expect(rows, "the buyer's created-mail row is held").toHaveLength(1);
      holding();
      await released;
    });
    void holder.catch(holdFailed);
    const worker = run();
    let redaction: ReturnType<typeof redactOrders> | undefined;
    try {
      await held;
      await p.calling;
      redaction = redactOrders(s.owner, { orderIds: [orderId], override: true, reason });
      void redaction.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('^update "order_notification"'), "the redaction waits at the buyer's rows").toBe(1), { timeout: 5_000, interval: 20 });
      // The courier answers while the redaction holds the order: the booking's write waits for it (before T-142 it wrote the courier's text first).
      p.release();
      await vi.waitFor(async () => expect(await waitingIn('"order" '), "the booking waits for the redaction").toBe(1), { timeout: 5_000, interval: 20 });
      release();
      expect((await redaction).orders).toBe(1);
      expect(await worker).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    } finally {
      p.release();
      release();
      await Promise.allSettled([holder, redaction, worker]);
    }
    expect(await row(orderId)).toMatchObject({ status: "booked", providerStatus: REDACTED });
  });
});

/** An unpaid courier order: the shipment waits in `awaiting_balance` with the courier's order id and no resi. */
const unpaid = (input: BookingInput): BookingResult => ({ providerOrderId: `MGT-${input.orderId}`, providerBatchId: `B-${input.orderId}`, trackingNumber: null, paid: false, providerStatus: null });
/** The courier's read once the order is paid: the resi appears. */
const paidRead = (orderId: number): TrackingResult => ({ trackingNumber: `RESI-${orderId}`, providerStatus: "PENDING PICKUP", paid: true, history: [{ at: "07-10-2026 10:00", desc: "Order dibayar" }] });
const trackJob = (storeId: number, orderId: number, key: string) => enqueue(platform, { kind: SHIPMENT_TRACK, storeId, key: `track:${orderId}:${key}`, payload: { orderId } });

describe("T-142 review finding 2: booking and tracking writes on one order wait in turn", () => {
  /** Holds `shipment_status_event` in SHARE mode until released: a tracking read then waits at its status-event insert, inside its transaction. */
  function holdStatusEvents() {
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const tx = admin.transaction(async (t) => {
      await t.execute(sql`lock table shipment_status_event in share mode`);
      held();
      await released;
    });
    return { holding, release, tx };
  }
  const deadlocks = (outcomes: { error?: string }[]) => outcomes.filter((o) => /deadlock/i.test(o.error ?? ""));

  it("a booking error written while a tracking read holds the order and the shipment waits for the read", async () => {
    const s = await makeStore("toko-a");
    let failPay!: () => void;
    const payFails = new Promise<void>((r) => (failPay = r));
    let paying!: () => void;
    const payCalled = new Promise<void>((r) => (paying = r));
    const adapter = scripted({
      createOrder: async (input) => unpaid(input),
      async payUnpaid() {
        paying();
        await payFails;
        throw new MengantarError("http", "Mengantar: saldo tidak cukup", 422);
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run("W0")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(await row(orderId)).toMatchObject({ status: "awaiting_balance", providerOrderId: `MGT-${orderId}` });
    adapter.tracks.push(paidRead(orderId));
    await bookShipment(s.owner, orderId); // the seller topped up: the retry pays the courier's unpaid order

    const h = holdStatusEvents();
    const booking = run("W1");
    let reading: ReturnType<typeof run> | undefined;
    try {
      await payCalled;
      await h.holding;
      // A webhook enqueues a read while the pay call is open; a second worker runs it and stops at its status-event insert.
      await trackJob(s.storeId, orderId, "wh");
      reading = run("W2");
      await vi.waitFor(async () => expect(await waitingIn('^insert into "shipment_status_event"'), "the read holds the shipment").toBe(1), { timeout: 5_000, interval: 20 });
      failPay(); // the pay call fails: the booking job writes its error, and waits for the read
      await vi.waitFor(async () => expect(await waitingIn('^select "shipping_account_kind" from "order"|^update "shipment"'), "the error write waits").toBe(1), { timeout: 5_000, interval: 20 });
      h.release(); // the read goes on and ships the order, taking the order FOR UPDATE
    } finally {
      failPay();
      h.release();
      await Promise.allSettled([h.tx, booking, reading]);
    }
    const outcomes = [...(await booking), ...(await reading!)];
    expect(deadlocks(outcomes), "no job was aborted as a deadlock").toEqual([]);
    expect(outcomes.map((o) => [o.kind, o.status]).sort()).toEqual([
      [SHIPMENT_BOOK, "done"],
      [SHIPMENT_TRACK, "done"],
    ]);
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped", trackingNumber: `RESI-${orderId}` });
    // T-144: the error write found the parcel booked by the read and kept it.
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, lastError: null });
  });

  it("two tracking reads of one parcel, the first finding the resi, wait in turn instead of deadlocking", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted({ createOrder: async (input) => unpaid(input) });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run("W0")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    adapter.tracks.push(paidRead(orderId));

    // A webhook read and the parcel sweep's read of the same parcel, each on its own worker.
    const h = holdStatusEvents();
    let first: ReturnType<typeof run> | undefined;
    let second: ReturnType<typeof run> | undefined;
    try {
      await h.holding;
      await trackJob(s.storeId, orderId, "wh");
      first = run("W1");
      await vi.waitFor(async () => expect(await waitingIn('^insert into "shipment_status_event"'), "the first read holds the shipment").toBe(1), { timeout: 5_000, interval: 20 });
      await trackJob(s.storeId, orderId, "sweep");
      second = run("W2");
      await vi.waitFor(async () => expect(await waitingIn('^select .*from "(order|shipment)"'), "the second read waits").toBe(1), { timeout: 5_000, interval: 20 });
      h.release(); // the first read ships the order, taking the order FOR UPDATE
    } finally {
      h.release();
      await Promise.allSettled([h.tx, first, second]);
    }
    const outcomes = [...(await first!), ...(await second!)];
    expect(deadlocks(outcomes), "no read was aborted as a deadlock").toEqual([]);
    expect(outcomes.map((o) => [o.kind, o.status])).toEqual([
      [SHIPMENT_TRACK, "done"],
      [SHIPMENT_TRACK, "done"],
    ]);
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}` });
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped", trackingNumber: `RESI-${orderId}` });
  });
});

describe("T-144: a booking write keeps a shipment that moved on while the provider call was open", () => {
  /** A gate: `wait()` inside an adapter call blocks until `open()`; `entered` resolves once the call is inside. */
  function gate() {
    let open!: () => void;
    const opened = new Promise<void>((r) => (open = r));
    let enter!: () => void;
    const entered = new Promise<void>((r) => (enter = r));
    return { open, entered, wait: () => (enter(), opened) };
  }

  // "busy": a 409 from the courier would retry the pay; the parcel is already booked, so the job ends without the retry.
  it.each(["paid", "busy"] as const)("a pay answered (%s) after a tracking read found the resi keeps the read's booked parcel and adds no second read", async (answer) => {
    const s = await makeStore("toko-a");
    const pay = gate();
    const adapter = scripted({
      createOrder: async (input) => unpaid(input),
      async payUnpaid() {
        await pay.wait();
        if (answer === "busy") throw new MengantarError("http", "Mengantar: Sedang ada proses pembuatan order", 409);
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run("W0")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    adapter.tracks.push(paidRead(orderId));
    const { attempt } = await bookShipment(s.owner, orderId); // the seller topped up: the retry pays the courier's unpaid order

    const booking = run("W1");
    try {
      await pay.entered;
      // The courier was paid; a webhook read finds the resi while the pay call is still open, books the parcel and ships the order.
      await trackJob(s.storeId, orderId, "wh");
      expect(await run("W2")).toMatchObject([{ kind: SHIPMENT_TRACK, status: "done" }]);
      expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}` });
    } finally {
      pay.open();
    }
    expect(await booking).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, lastError: null });
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped", trackingNumber: `RESI-${orderId}` });
    // The read's own poll chain goes on; the pay's read-back was not added.
    expect((await shipmentJobs(orderId)).map((j) => j.key)).not.toContain(`track:${orderId}:pay:${attempt}`);
  });

  /** A courier whose create call waits at `create`, then answers with an order and a resi, or throws `fail()`. */
  function gatedCreate(create: ReturnType<typeof gate>, fail?: () => Error) {
    const adapter: Scripted = scripted({
      async createOrder(input) {
        adapter.calls.createOrder++;
        await create.wait();
        if (fail) throw fail();
        return { providerOrderId: `MGT-${input.orderId}`, providerBatchId: `B-${input.orderId}`, trackingNumber: `RESI-${input.orderId}`, paid: true, providerStatus: "PENDING PICKUP" };
      },
    });
    return adapter;
  }
  /** The live re-quote before the reservation (ADR-0006 decision 7); `wait(n)` may hold or replace the n-th estimate. */
  function requotes(wait: (n: number) => Promise<ProviderQuote[] | void>) {
    let n = 0;
    setRequoteAdapter({ ...fakeMengantar, async estimate(input) { return (await wait(++n)) ?? fakeMengantar.estimate(input); } });
  }
  afterEach(() => setRequoteAdapter(null));

  it("a worker whose lease ran out before it claimed the booking stops there; the worker that claimed it records the resi (review finding 1)", async () => {
    const s = await makeStore("toko-a");
    const create = gate();
    const adapter = gatedCreate(create);
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    const quote = gate();
    requotes(async (n) => (n === 1 ? quote.wait() : undefined));

    const w1 = run("W1");
    let w2: ReturnType<typeof run> | undefined;
    try {
      await quote.entered; // W1 re-quotes, before the move to `booking`
      await makeDue(orderId); // and its lease runs out
      w2 = run("W2");
      await create.entered; // W2 claimed the booking and is inside the provider call
      quote.open();
      await w1;
      // W1 found the booking claimed and stopped before the provider call. Unclaimed, it called the provider, met the account's dispatch
      // lease (409) and put the shipment back to `queued`, so W2's resi was skipped and no job was left to book it.
      expect(await row(orderId)).toMatchObject({ status: "booking", lastError: null });
    } finally {
      quote.open();
      create.open();
    }
    expect(await w2!).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    expect(adapter.calls.createOrder).toBe(1);
    expect(await row(orderId)).toMatchObject({ status: "booked", providerOrderId: `MGT-${orderId}`, trackingNumber: `RESI-${orderId}` });
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped", trackingNumber: `RESI-${orderId}` });
  });

  it("a worker that took the job after a lost lease writes nothing over the booking the first worker claimed meanwhile", async () => {
    const s = await makeStore("toko-a");
    const create = gate();
    const adapter = gatedCreate(create);
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    const q1 = gate();
    const q2 = gate();
    // The second re-quote finds no rate for the courier any more: its worker would mark the shipment failed (`quote_unavailable`).
    requotes(async (n) => (n === 1 ? q1.wait() : n === 2 ? q2.wait().then(() => []) : undefined));

    const w1 = run("W1");
    try {
      await q1.entered; // W1 re-quotes
      await makeDue(orderId);
      const w2 = run("W2");
      await q2.entered; // W2 read the shipment `queued` and re-quotes too
      q1.open();
      await create.entered; // W1 reserved, claimed the booking and is inside the provider call
      q2.open();
      expect(await w2).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
      expect(await row(orderId)).toMatchObject({ status: "booking", lastError: null });
    } finally {
      q1.open();
      q2.open();
      create.open();
    }
    await w1;
    expect(adapter.calls.createOrder).toBe(1);
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, lastError: null });
  });

  it("a resi answered after a second worker blocked the shipment replaces the block: the courier's order is kept and never booked twice (review finding 2)", async () => {
    const s = await makeStore("toko-a");
    const create = gate();
    const adapter = gatedCreate(create);
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);

    const booking = run("W1");
    try {
      await create.entered;
      // The first worker's lease is lost while its call is open: a second worker finds the shipment in `booking` and blocks it (T-39).
      await makeDue(orderId);
      expect(await run("W2")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
      expect(await row(orderId)).toMatchObject({ status: "failed", lastError: expect.stringContaining("Booking terputus") });
    } finally {
      create.open();
    }
    await booking;
    // The late answer is this attempt's courier order: it replaces the block, ships the order and starts the tracking reads.
    expect(await row(orderId)).toMatchObject({ status: "booked", providerOrderId: `MGT-${orderId}`, trackingNumber: `RESI-${orderId}`, lastError: null });
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped", trackingNumber: `RESI-${orderId}` });
    expect((await shipmentJobs(orderId)).map((j) => j.key)).toEqual([`shipment:${orderId}:0`, `track:${orderId}:0`]);
    await expect(bookShipment(s.owner, orderId)).rejects.toMatchObject({ code: "already_booked" });
    expect(adapter.calls.createOrder).toBe(1);
  });

  it.each([
    ["refused (422): the refusal replaces the block and the reserved debit comes back", () => new MengantarError("http", "Mengantar: alamat penerima tidak dikenal", 422), true],
    ["timed out: the block stays, and so does the debit", () => new MengantarError("timeout", "Mengantar timed out after 8000 ms"), false],
    ["busy (409): the block stays, and nothing is queued again", () => new MengantarError("http", "Mengantar: Sedang ada proses pembuatan order", 409), false],
  ] as const)("an answer after a second worker blocked the shipment: %s (review finding 2)", async (_, fail, definite) => {
    const s = await makeStore("toko-a");
    const create = gate();
    setBookingAdapter(gatedCreate(create, fail));
    // A COD order whose courier now costs Rp 3.000 more than the buyer pays: the reservation debits the seller against the COD remittance
    // (ADR-0006 decision 7), so a refusal must give the debit back.
    process.env.ALLOW_COD_BOOKING = "1";
    const orderId = await placed(s, { paymentMethod: "cod" });
    setRequoteAdapter({
      ...fakeMengantar,
      async estimate(input) {
        return (await fakeMengantar.estimate(input)).map((q) => ({ ...q, providerCost: q.providerCost + 3_000, providerCostCod: q.providerCostCod + 3_000 }));
      },
    });
    await bookShipment(s.owner, orderId);

    const booking = run("W1");
    try {
      await create.entered;
      await makeDue(orderId);
      expect(await run("W2")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    } finally {
      create.open();
    }
    await booking;
    const r = (await row(orderId))!;
    expect(r).toMatchObject({ status: "failed", providerOrderId: null, bookingAttempts: 0 });
    if (definite) {
      expect(r.lastError).not.toContain("Booking terputus");
      expect(await debits(orderId)).toEqual(["shipping_debit", "shipping_debit_reversal"]);
    } else {
      expect(r.lastError).toContain("Booking terputus");
      expect(await debits(orderId)).toEqual(["shipping_debit"]);
    }
    expect((await shipmentJobs(orderId)).map((j) => `${j.key} ${j.status}`)).toEqual([`shipment:${orderId}:0 done`]);
  });

  it("a second worker's block is not written over an answer recorded after it read the shipment (review finding 4)", async () => {
    const s = await makeStore("toko-a");
    const create = gate();
    setBookingAdapter(gatedCreate(create));
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);

    const booking = run("W1");
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let holding!: () => void;
    const held = new Promise<void>((r) => (holding = r));
    let recorded: Promise<void> | undefined;
    try {
      await create.entered;
      await makeDue(orderId);
      // A stand-in for an answer that commits between the second worker's read and its write: a transaction holds the shipment row, the
      // second worker reads `booking` and waits at its write, then the transaction records the parcel and commits.
      recorded = admin.transaction(async (t) => {
        await t.execute(sql`select 1 from shipment where order_id = ${orderId} for update`);
        holding();
        await released;
        await t.update(shipment).set({ status: "booked", providerOrderId: `MGT-${orderId}`, trackingNumber: `RESI-${orderId}`, paid: true, bookedAt: new Date() }).where(eq(shipment.orderId, orderId));
      });
      await held;
      const w2 = run("W2");
      await vi.waitFor(async () => expect(await waitingIn('^update "shipment"'), "the block waits at its write").toBe(1), { timeout: 5_000, interval: 20 });
      release();
      await recorded;
      expect(await w2).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
      expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, lastError: null });
    } finally {
      release();
      create.open();
      await recorded?.catch(() => undefined);
    }
    await booking;
    expect(await row(orderId)).toMatchObject({ status: "booked", trackingNumber: `RESI-${orderId}`, lastError: null });
  });

  it("an error answered for an attempt that was replaced is not written over the new attempt", async () => {
    const s = await makeStore("toko-a");
    const pay = gate();
    const adapter = scripted({
      createOrder: async (input) => unpaid(input),
      async payUnpaid() {
        await pay.wait();
        throw new MengantarError("http", "Mengantar: saldo tidak cukup", 422);
      },
    });
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    expect(await run("W0")).toMatchObject([{ kind: SHIPMENT_BOOK, status: "done" }]);
    const { attempt } = await bookShipment(s.owner, orderId);

    const booking = run("W1");
    try {
      await pay.entered;
      // The attempt is replaced while its call is open (as after a lost lease and a new click): the shipment is queued for the next one.
      await admin.update(shipment).set({ bookingAttempts: attempt + 1 }).where(eq(shipment.orderId, orderId));
    } finally {
      pay.open();
    }
    await booking;
    expect(await row(orderId)).toMatchObject({ status: "queued", bookingAttempts: attempt + 1, lastError: null });
  });
});

describe("tracking (read-only polls)", () => {
  it("maps provider statuses, schedules bounded polls with backoff, and completes the order on delivery through the transition", async () => {
    const s = await makeStore("toko-a");
    const onDelivery = status("ON DELIVERY", "Paket dibawa kurir");
    // The provider returns the whole history on every read; the stored copy is replaced, not appended.
    const adapter = scripted({}, [onDelivery, { ...status("DELIVERED", "Diterima oleh Budi"), history: [...onDelivery.history, { at: "07-10-2026 14:00", desc: "Diterima oleh Budi" }] }]);
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    await run();
    expect(await orderRow(orderId)).toMatchObject({ status: "shipped" });

    await makeDue(orderId); // poll 0 is due
    expect(await run()).toMatchObject([{ kind: SHIPMENT_TRACK, status: "done" }]);
    expect(await row(orderId)).toMatchObject({ status: "in_transit", providerStatus: "ON DELIVERY", trackingHistory: [{ at: "07-10-2026 10:00", desc: "Paket dibawa kurir" }] });
    expect((await row(orderId))!.lastTrackedAt).toBeInstanceOf(Date);
    const polls = (await shipmentJobs(orderId)).filter((j) => j.kind === SHIPMENT_TRACK);
    expect(polls.map((p) => p.key)).toEqual([`track:${orderId}:0`, `track:${orderId}:1`]);
    expect(minutesFromNow(polls[1]!.nextAttemptAt)).toBeGreaterThan(29); // 15 min × 2

    await makeDue(orderId);
    expect(await run()).toMatchObject([{ kind: SHIPMENT_TRACK, status: "done" }]);
    const delivered = (await row(orderId))!;
    expect(delivered).toMatchObject({ status: "delivered", providerStatus: "DELIVERED" });
    expect(delivered.deliveredAt).toBeInstanceOf(Date);
    expect(await orderRow(orderId)).toMatchObject({ status: "completed" });
    expect((await history(orderId)).at(-1)).toMatchObject({ from: "shipped", to: "completed", actor: PROVIDER_ACTOR });
    // Terminal: no further poll, manual refresh refused, nothing happens when a stale poll runs.
    expect((await shipmentJobs(orderId)).filter((j) => j.kind === SHIPMENT_TRACK)).toHaveLength(2);
    await expect(refreshTracking(s.owner, orderId)).rejects.toMatchObject({ code: "tracking_done" });
    expect(adapter.calls.track).toBe(2);
    expect(shipmentTimeline(delivered).map((t) => t.text)).toEqual(["Booking diminta", "Resi terbit dari Bukalaris Kirim", "Paket dibawa kurir", "Diterima oleh Budi", "Terkirim ke pembeli"]);
  });

  it("RTS, cancellation and unknown statuses; manual refresh enqueues one bounded poll; transient read errors retry", async () => {
    const s = await makeStore("toko-a");
    const adapter = scripted({}, [status("WEIRD NEW STATE"), status("RTS", "Dikembalikan ke pengirim")]);
    setBookingAdapter(adapter);
    const orderId = await placed(s);
    await bookShipment(s.owner, orderId);
    await run();

    await refreshTracking(s.owner, orderId);
    expect(await shipmentJobs(orderId)).toMatchObject([{ kind: SHIPMENT_BOOK }, { kind: SHIPMENT_TRACK, key: `track:${orderId}:0` }, { kind: SHIPMENT_TRACK, key: `track:${orderId}:m:1`, status: "pending" }]);
    expect(await run()).toMatchObject([{ kind: SHIPMENT_TRACK, status: "done" }]); // only the manual poll is due
    // Unknown status: state kept, the raw value stored on the row (operator evidence) but never shown to a seller or buyer (T-48 fix 4).
    expect(await row(orderId)).toMatchObject({ status: "booked", providerStatus: "WEIRD NEW STATE", manualPolls: 1 });
    expect(providerStatusLabel("WEIRD NEW STATE")).toBe("Pembaruan terbaru dari kurir");
    expect((await shipmentJobs(orderId)).filter((j) => j.kind === SHIPMENT_TRACK)).toHaveLength(2); // manual polls do not chain

    await refreshTracking(s.owner, orderId);
    expect(await run()).toMatchObject([{ status: "done" }]);
    expect(await row(orderId)).toMatchObject({ status: "returned", providerStatus: "RTS" });
    expect(await orderRow(orderId)).toMatchObject({ status: "returned" }); // RTS from in transit returns the order (stock restored once, ADR-0006 decision 4); it never completes it

    // Transient read error on another shipment: the job retries; the row is untouched.
    const failing = scripted({
      async track() {
        throw new MengantarError("http", "Mengantar: HTTP 503", 503);
      },
    });
    setBookingAdapter(failing);
    const second = await placed(s);
    await bookShipment(s.owner, second);
    await run();
    await makeDue(second);
    expect(await run()).toMatchObject([{ kind: SHIPMENT_TRACK, status: "pending", attempts: 1 }]);
    expect(await row(second)).toMatchObject({ status: "booked", lastError: null });

    expect(mapProviderStatus("canceled")).toMatchObject({ status: "cancelled" });
    expect(mapProviderStatus(" CANCELLED ")).toMatchObject({ status: "cancelled" });
    expect(mapProviderStatus(null)).toBeNull();
    expect([0, 1, 2, 3, 4, 5, 6, 59].map((k) => trackDelayMs(k) / 60_000)).toEqual([15, 30, 60, 120, 240, 360, 360, 360]);
    expect(MAX_TRACK_POLLS).toBe(60);
  });

  it("the signed buyer link exposes status, resi and the courier timeline only; RLS hides shipments outside the store context", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    setBookingAdapter(scripted({}, [status("PICKED UP", "Diambil kurir", "RESI-X")]));
    const orderId = await placed(a);
    await bookShipment(a.owner, orderId);
    await run();
    await makeDue(orderId);
    await run();

    const view = await getShipmentForLink(db, signOrderLink(orderId));
    expect(view).toMatchObject({ status: "in_transit", trackingNumber: `RESI-${orderId}`, providerStatus: "PICKED UP", trackingHistory: [{ desc: "Diambil kurir" }] });
    expect(Object.keys(view!).sort()).toEqual(["bookedAt", "createdAt", "deliveredAt", "lastTrackedAt", "providerStatus", "status", "trackingHistory", "trackingNumber"]);
    expect(await getShipmentForLink(db, signOrderLink(orderId).replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(await getShipmentForLink(db, signOrderLink(orderId + 1))).toBeNull();

    // App role: zero rows without a context, only A's row in A's context, nothing in B's.
    expect(await db.select({ id: shipment.id }).from(shipment)).toEqual([]);
    expect(await withStore(db, a.storeId, (tx) => tx.select({ orderId: shipment.orderId }).from(shipment))).toEqual([{ orderId }]);
    expect(await withStore(db, b.storeId, (tx) => tx.select({ orderId: shipment.orderId }).from(shipment))).toEqual([]);
    expect(await getShipment(b.owner, orderId)).toBeNull();
    // Staff of A fulfil orders too (orders.fulfill), so they may request and read bookings.
    const staffId = await makeUser("staff");
    await platform.execute(sql`insert into membership (store_id, user_id, role) values (${a.storeId}, ${staffId}, 'staff')`);
    expect(await getShipment(await seller(staffId), orderId)).toMatchObject({ trackingNumber: `RESI-${orderId}` });
  });
});

describe("Mengantar booking adapter (pure mapping, UNVERIFIED provider shapes)", () => {
  beforeEach(openMengantarGate); // a stubbed client: no provider is contacted
  it("builds the documented create-order payload and reads the documented response, including the unpaid case", async () => {
    const requests: { url: string; body: unknown }[] = [];
    const respond = (body: unknown) => async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    };
    const client = (body: unknown) => new MengantarClient({ apiKey: "secret-key", fetchImpl: respond(body) as unknown as typeof fetch, writeEnabled: true });
    const input: BookingInput = { orderId: 7, storeId: 1, courierCode: "SAPLite", destinationAreaId: "c2c2c2c2c2c2c2c2c2c2c2c2", weightKg: 2, codAmount: 0, goodsValue: 150_000, quantity: 2, parcelContent: "Kaos", buyerName: "Budi", buyerPhone: "0812", shippingAddress: "Jl. Tebet 45" };
    const paid = await mengantarBooking(client({ success: true, batch_id: "B1", data: [{ ORDER_ID: "ORD-1", cnote_no: "SAP123", isPaid: true, statusCategory: "PENDING PICKUP" }] }), { pickupAddressId: "a0a0a0a0a0a0a0a0a0a0a0a0", pickupTimeId: "t1" }).createOrder(input);
    expect(paid).toEqual({ providerOrderId: "ORD-1", providerBatchId: "B1", trackingNumber: "SAP123", paid: true, providerStatus: "PENDING PICKUP" });
    expect(requests[0]!.url).toBe("https://api-public.mengantar.com/api/public/secret-key/order");
    expect(requests[0]!.body).toEqual({
      courier: "Sap",
      pickup: { type: "scheduledPickup", address_id: "a0a0a0a0a0a0a0a0a0a0a0a0", time_id: "t1" },
      orders: [{ customerAddressDataId: "c2c2c2c2c2c2c2c2c2c2c2c2", customerAddress: "Jl. Tebet 45", customerName: "Budi", customerPhone: "0812", parcelContent: "Kaos", weight: 2, quantity: 2, isDangerousGoods: false, cargo: false, goodsValue: 150_000 }],
    });
    // COD + cargo key, unpaid response (docs 01 §8.3).
    const unpaid = await mengantarBooking(client({ success: true, data: [{ ORDER_ID: "ORD-2", cnote_no: null, isPaid: false, batch_id: "B2" }] }), { pickupAddressId: "p" }).createOrder({ ...input, courierCode: "JNECargo", codAmount: 217_500 });
    expect(unpaid).toEqual({ providerOrderId: "ORD-2", providerBatchId: "B2", trackingNumber: null, paid: false, providerStatus: null });
    expect(requests[1]!.body).toMatchObject({ courier: "JNE", orders: [{ cargo: true, COD: 217_500 }] });
    expect((requests[1]!.body as { orders: Record<string, unknown>[] }).orders[0]).not.toHaveProperty("goodsValue");
    // Per-order error and empty data are provider failures (permanent), never a booked state.
    await expect(mengantarBooking(client({ success: true, data: [{ error: "address invalid" }] }), { pickupAddressId: "p" }).createOrder(input)).rejects.toMatchObject({ code: "provider" });
    await expect(mengantarBooking(client({ success: true, data: [], errors: ["dropshipper invalid"] }), { pickupAddressId: "p" }).createOrder(input)).rejects.toMatchObject({ code: "provider", message: "Mengantar: dropshipper invalid" });
    // The provider's own words are read out of an error object; an answer with neither an order nor an error proves nothing (never a refusal).
    await expect(mengantarBooking(client({ success: true, data: [], errors: [{ message: "time_id wajib diisi" }] }), { pickupAddressId: "p" }).createOrder(input)).rejects.toMatchObject({ code: "provider", message: "Mengantar: time_id wajib diisi" });
    await expect(mengantarBooking(client({ success: true, data: [] }), { pickupAddressId: "p" }).createOrder(input)).rejects.toMatchObject({ code: "invalid_shape" });
    // An answer that breaks off mid-body is a network failure (unknown outcome), not a plain error that would read as a refusal.
    const cut = (async () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) }), { status: 200 })) as unknown as typeof fetch;
    await expect(mengantarBooking(new MengantarClient({ apiKey: "secret-key", fetchImpl: cut, writeEnabled: true }), { pickupAddressId: "p" }).createOrder(input)).rejects.toMatchObject({ code: "network" });
    // Tracking: list, paginated and single-object shapes all normalise to the first order.
    const tracked = await mengantarBooking(client({ success: true, data: [{ ORDER_ID: "ORD-1", cnote_no: "SAP123", statusCategory: "ON DELIVERY", history: [{ date: "07-10-2026 09:00", desc: "Diambil" }, { date: "07-10-2026 10:00" }] }] }), { pickupAddressId: "p" }).track({ providerOrderId: "ORD-1", trackingNumber: null });
    expect(tracked).toEqual({ trackingNumber: "SAP123", providerStatus: "ON DELIVERY", paid: null, history: [{ at: "07-10-2026 09:00", desc: "Diambil" }] });
    expect(requests.at(-1)!.url).toContain("/order?order_id=ORD-1");
    expect(firstOrder({ docs: [{ cnote_no: "X" }] })).toMatchObject({ cnote_no: "X" });
    expect(firstOrder({ ORDER_ID: "Y" })).toMatchObject({ ORDER_ID: "Y" });
    expect(firstOrder({ docs: [{ foo: 1 }] })).toBeNull();
    expect(toTrackingResult({ status: "raw" })).toEqual({ trackingNumber: null, providerStatus: "raw", paid: null, history: [] });
    expect(() => toBookingResult({ cnote_no: "x" }, undefined)).toThrow(/ORDER_ID/);
    expect(toCreateOrderCourier("iDlite")).toEqual({ courier: "iDexpress" });
    expect(toCreateOrderCourier("unknownKey")).toEqual({ courier: "unknownKey" });
  });

  it("classifies booking errors: only 409/429 (nothing created) retry; uncertain and permanent errors do not", () => {
    const http = (status: number) => new MengantarError("http", "x", status);
    expect([409, 429].map(http).map(isRetryableBookingError)).toEqual([true, true]);
    expect([400, 401, 403, 404, 422, 500, 502, 503].map(http).map(isRetryableBookingError)).toEqual(Array(8).fill(false));
    for (const code of ["network", "timeout", "provider", "invalid_shape", "write_disabled"] as const) expect(isRetryableBookingError(new MengantarError(code, "x"))).toBe(false);
    expect(isRetryableBookingError(new Error("ECONNRESET"))).toBe(false);
  });
});
