import { and, eq, like, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setRequoteAdapter } from "../src/ledger/booking.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeMengantar } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { job, ledgerEntry, order, shipment } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { bookShipments, orderFulfilment } from "../src/shipping/batch.ts";
import {
  ASK_FIRST_MESSAGE, bookShipment, CLOSED_DESTINATION_MESSAGE, COURIER_REFUSED_MESSAGE, DROP_OFF_NOTE, fakeMengantarBooking, KEY_REFUSED_MESSAGE, NO_PICKUP_MESSAGE, ORDER_GONE_MESSAGE, OWN_REFUSED_NEXT_STEP, OWN_UNCERTAIN_MESSAGE, PAY_KEY_REFUSED_MESSAGE,
  PAY_NOTHING_DUE_MESSAGE, PAY_REFUSED_MESSAGE, PAY_UNCERTAIN_MESSAGE, PICKUP_TIME_MISSING_MESSAGE, PICKUP_TIME_REFUSED_MESSAGE, PICKUP_TIME_WAIT_MESSAGE, pickupTimes, REBOOK_CLOSED_MESSAGE, REFUSED_MESSAGE, REFUSED_NEXT_STEP, releaseUnknownBooking, RESI_PENDING_MESSAGE, setBookingAdapter, SHIPMENT_BOOK, SHIPMENT_TRACK, UNCERTAIN_MESSAGE, UNPAID_MESSAGE,
  type BookingInput,
} from "../src/shipping/fulfillment.ts";
import { pickupWindowsOf } from "../src/shipping/mengantar/adapter.ts";
import { openPickupTimes } from "../src/shipping/pickup-slots.ts";
import { mengantarBooking, writeOutcome } from "../src/shipping/mengantar/booking.ts";
import { MengantarClient, MengantarError } from "../src/shipping/mengantar/client.ts";
import { CREATE_ERRORS, DOCUMENTED_ORDER, documentedBatch, PAY_ERRORS, type DocumentedAnswer } from "../src/shipping/mengantar/fake.ts";
import { codFits, goodsValueFits, parcelRefusal, parsePickupAt, pickupRefusal, weightFits } from "../src/shipping/courier-rules.ts";
import { formatShippingQuote, saveCourierRules, saveShippingSettings } from "../src/shipping/rules.ts";
import { withShippingDispatch } from "../src/shipping/dispatch.ts";
import { shipmentStatusEvent, shippingForeignParcel } from "../src/shipping/schema-fulfillment.ts";
import { LABEL_LIMIT, printCourierLabel } from "../src/shipping/label.ts";
import { fakeSellerMengantar, setSellerMengantarFetch } from "../src/shipping/seller.ts";
import { setPickupAddress, setPickupArea, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount, scanAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeStore, PICKUP_AREA, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-162: a store's own Mengantar account against the official public API documentation 2.4.0. Every answer below is a documented example of the
// page named beside it (the field lists are shortened, the values are the documentation's own). The real client and adapter run over a
// scripted fetch: no request leaves the process.

const KEY = "API-T162-canary-0123456789";
type Answer = DocumentedAnswer | "timeout" | "dropped";
type Sent = { method: string; path: string; key: string | undefined; body: unknown };

// The documented answers live beside the local fake, which gives the same ones.
const { NOT_ALLOWED, CONCURRENT_BATCH: CONCURRENT, IDEMPOTENCY_REQUEST_IN_PROGRESS: IN_PROGRESS, IDEMPOTENCY_REQUEST_UNRESOLVED: UNRESOLVED, IDEMPOTENCY_KEY_REUSED: KEY_REUSED, IDEMPOTENCY_KEY_INVALID: KEY_INVALID } = CREATE_ERRORS;
const { IDEMPOTENCY_UNAVAILABLE: KEY_UNAVAILABLE, REPLAYED_ERROR: REPLAYED_500, CLOSED_DESTINATION: CLOSED, ORDER_ERRORS, COURIER_REFUSED } = CREATE_ERRORS;
const { INSUFFICIENT_BALANCE: BALANCE, NO_UNPAID_ORDERS: NOTHING_UNPAID, PAY_UNPAID_FAILED: PAY_FAILED, BATCH_NOT_FOUND: BATCH_GONE } = PAY_ERRORS;
/** The documented SiCepat answer for an order that was not made: HTTP 200, no order in `data`, its position and the reason in `errors`. */
const SICEPAT_ERRORS = [{ error: "The order could not be created. Send it again.", order: 1 }];
const NOT_CREATED: Answer = { body: { ...documentedBatch().body, courier: "SiCepat", errors: SICEPAT_ERRORS } };
/** A created order; `over` changes its fields. */
const created = (over: Record<string, unknown> = {}) => documentedBatch({ ...DOCUMENTED_ORDER, ...over });
const UNPAID = created({ cnote_no: null, isPaid: false });
const PAID: Answer = { body: { success: true, data: 1, cnote_no: ["JJ6000001923"] } };

/** The real client over scripted answers, in order (the last one repeats), with every request recorded. */
function provider(answers: Answer[]) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = answers[Math.min(sent.length, answers.length - 1)]!;
    sent.push({ method: init?.method ?? "GET", path: new URL(String(url)).pathname.replace(/^\/api\/public\/[^/]+/, ""), key: new Headers(init?.headers).get("idempotencyKey") ?? undefined, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (a === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (a === "dropped") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: a.headers });
  }) as typeof fetch;
  const client = new MengantarClient({ apiKey: KEY, fetchImpl, writeEnabled: true, partnerGate: false });
  return { sent, client, fetchImpl, adapter: mengantarBooking(client, { pickupAddressId: "6af555fc8109274a92d72fb3" }) };
}
/** From here on the store's own client talks to these answers, over the same transport choice as in production. */
const script = (answers: Answer[]) => {
  vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", "https://sandbox.example.test");
  const p = provider(answers);
  setSellerMengantarFetch(p.fetchImpl);
  return p.sent;
};
const refused = (status: number, message: string): Answer => ({ status, body: { success: false, message } });
const INPUT: BookingInput = {
  orderId: 7, storeId: 1, shippingAccountKind: "seller_owned", pickupType: "drop_off", idempotencyKey: "bk-1-7-0", courierCode: "JT", destinationAreaId: "5fc62f60f8f44b34aa4c0dc9", weightKg: 1, codAmount: 100_000, goodsValue: 90_000, quantity: 1,
  parcelContent: "Kaos polos", buyerName: "Siti", buyerPhone: "081234567890", shippingAddress: "Jalan Melati No. 5",
};
const failure = (p: Promise<unknown>) => p.then(() => { throw new Error("expected an error"); }, (e: MengantarError) => e);

describe("what a provider answer proves (create-order.md, pay-unpaid.md)", () => {
  it.each([
    ["the concurrent-batch 409 has no code: nothing was created, the same request may go again", CONCURRENT, "retry"],
    ["503 IDEMPOTENCY_UNAVAILABLE: nothing was created, retry with the same key", KEY_UNAVAILABLE, "retry"],
    ["429: refused before anything ran", { status: 429, body: { success: false, message: "Too many requests" } }, "retry"],
    ["409 IDEMPOTENCY_REQUEST_IN_PROGRESS: the first request may still create the order", IN_PROGRESS, "unknown"],
    ["409 IDEMPOTENCY_REQUEST_UNRESOLVED: the first request may have created orders", UNRESOLVED, "unknown"],
    ["422 IDEMPOTENCY_KEY_REUSED: an earlier request under this key may have created the order", KEY_REUSED, "unknown"],
    ["a replayed 5xx: the first request may have created a part", REPLAYED_500, "unknown"],
    ["a replayed 4xx: stored only when the first request got past validation", { status: 400, headers: { "Idempotent-Replayed": "true" }, body: { success: false, message: "Error in orders", idempotentReplayed: true } }, "unknown"],
    ["a plain 500", { status: 500, body: { success: false, message: "Error on createOrderFunction" } }, "unknown"],
    ["400 IDEMPOTENCY_KEY_INVALID: no batch was created", KEY_INVALID, "refused"],
    ["400 Error in orders", ORDER_ERRORS, "refused"],
    ["400 for a closed destination", CLOSED, "refused"],
    ["a closed destination in a success without a created order", { body: { ...documentedBatch().body, ordersClosedDestination: [{ ORDER_ID: "not-created", message: "Tujuan tidak dilayani kurir" }] } }, "refused"],
    ["an order the courier refused", COURIER_REFUSED, "refused"],
    ["a SiCepat order that could not be created, in a 200 answer", NOT_CREATED, "refused"],
    ["an order with an error and a waybill contradicts itself", created({ status: "error", error: "buyer address not support delivery" }), "unknown"],
    ["403 Not allowed", NOT_ALLOWED, "refused"],
    ["a code that proves nothing, in a 200 answer", { body: { success: false, code: "IDEMPOTENCY_REQUEST_UNRESOLVED", message: "unresolved" } }, "unknown"],
    ["an order with an error that is paid all the same", created({ cnote_no: null, isPaid: true, error: "Courier error" }), "unknown"],
    ["a success that names neither an order nor a reason", documentedBatch(), "unknown"],
  ] as [string, Answer, string][])("%s", async (_, answer, outcome) => {
    const p = provider([answer]);
    const { idempotencyKey: _key, ...unkeyed } = INPUT; // one request, so only this answer is judged
    expect(writeOutcome(await failure(p.adapter.createOrder(unkeyed)))).toBe(outcome);
    expect(p.sent).toHaveLength(1);
  });

  it.each([
    ["PAY_UNPAID_FAILED may have paid a part", PAY_FAILED, "unknown"],
    ["INSUFFICIENT_BALANCE paid nothing", BALANCE, "refused"],
    ["BATCH_NOT_FOUND paid nothing", BATCH_GONE, "refused"],
    ["500 INTERNAL_ERROR", { status: 500, body: { success: false, code: "INTERNAL_ERROR", message: "Internal server error" } }, "unknown"],
    ["a success in neither documented shape", { body: { success: true, data: { paid: "yes" } } }, "unknown"],
  ] as [string, Answer, string][])("paying: %s", async (_, answer, outcome) => {
    expect(writeOutcome(await failure(provider([answer]).adapter.payUnpaid("6af68854ce96b86fe95825ef", "JT")))).toBe(outcome);
  });

  it("the Indonesian reasons of a refused request are joined, whatever their shape, and `message` is never lost", async () => {
    const said = async (body: Record<string, unknown>) => (await failure(provider([{ status: 400, body: { success: false, ...body } }]).adapter.createOrder(INPUT))).message;
    expect(await said(ORDER_ERRORS.body)).toBe("Mengantar: Berat maksimal 50 kg; Nomor HP Siti tidak valid");
    expect(await said({ message: "Error in orders", errorsFront: [{ message: "Nomor HP Siti tidak valid" }, { field: "weight" }] })).toBe("Mengantar: Nomor HP Siti tidak valid");
    expect(await said({ message: "Error in orders", errorsFront: "Alamat tidak lengkap" })).toBe("Mengantar: Alamat tidak lengkap");
    expect(await said({ message: "pickup.time_id is invalid", errorsFront: [] })).toBe("Mengantar: pickup.time_id is invalid");
    expect(await said({ message: "Pickup address not found", errorsFront: { unexpected: true } })).toBe("Mengantar: Pickup address not found");
    expect(await said({})).toBe("Mengantar: HTTP 400");
  });
});

describe("the dispatch lease", () => {
  it("a release that fails does not replace the provider's answer", async () => {
    const account = { id: 987_654, kind: "seller_owned" } as Parameters<typeof withShippingDispatch>[1];
    let calls = 0;
    const flaky = { execute: (q: Parameters<typeof db.execute>[0]) => (++calls === 1 ? admin.execute(q) : Promise.reject(new Error("connection lost"))) } as unknown as typeof db;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await withShippingDispatch(flaky, account, async () => "MGT-99")).toBe("MGT-99");
    expect(calls).toBe(2);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    await admin.execute(sql`delete from shipping_dispatch_lease where key = 'seller:987654'`);
  });
});

describe("the documented retry flow of one request", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** Runs the call to its end on the fake clock and reports how long it took. */
  async function timed<T>(call: () => Promise<T>) {
    const start = Date.now();
    let took = -1;
    const done = call().then((ok) => ({ ok }), (err: MengantarError) => ({ err })).finally(() => (took = Date.now() - start));
    await vi.advanceTimersByTimeAsync(120_000);
    return { ...((await done) as { ok?: T; err?: MengantarError }), took };
  }

  it("an unanswered request goes once more, the exact same body under the same key, and the replay is the booking", async () => {
    for (const lost of ["timeout", "dropped"] as const) {
      const p = provider([lost, { headers: { "Idempotent-Replayed": "true" }, body: { ...created().body, idempotentReplayed: true } }]);
      const r = await timed(() => p.adapter.createOrder(INPUT));
      expect(r.ok).toMatchObject({ providerOrderId: "261113IBBQ4K", providerBatchId: "6af68834ce96b86fe95821d1", trackingNumber: "JJ6000001911", paid: true });
      expect(p.sent).toHaveLength(2);
      expect(p.sent[1]).toEqual(p.sent[0]);
      expect(p.sent[0]!.key).toBe("bk-1-7-0");
    }
  });

  it("while the first request is still being processed it waits the Retry-After it was given, and gives up inside the dispatch lease", async () => {
    const p = provider(["timeout", IN_PROGRESS, IN_PROGRESS, created()]);
    const r = await timed(() => p.adapter.createOrder(INPUT));
    expect(r.ok).toMatchObject({ trackingNumber: "JJ6000001911" });
    expect(r.took).toBe(1_000 + 10_000 + 10_000);
    const never = provider([IN_PROGRESS]);
    const gaveUp = await timed(() => never.adapter.createOrder(INPUT));
    expect(writeOutcome(gaveUp.err)).toBe("unknown");
    expect(never.sent).toHaveLength(4); // at 0, 10, 20 and 30 s
    expect(gaveUp.took).toBe(30_000);
    const long = provider([{ ...IN_PROGRESS, headers: { "Retry-After": "600" } }]);
    expect(writeOutcome((await timed(() => long.adapter.createOrder(INPUT))).err)).toBe("unknown");
    expect(long.sent).toHaveLength(1); // never earlier than told
  });

  it("after an unanswered request only a booking ends the doubt: a refusal, a busy account or an unresolved key stays unknown", async () => {
    for (const next of [ORDER_ERRORS, NOT_ALLOWED, CONCURRENT, KEY_UNAVAILABLE, UNRESOLVED, KEY_REUSED, "timeout"] as Answer[]) {
      const p = provider(["timeout", next]);
      const r = await timed(() => p.adapter.createOrder(INPUT));
      expect(writeOutcome(r.err), JSON.stringify(next)).toBe("unknown");
      expect(new Set(p.sent.map((s) => JSON.stringify(s))).size, "only identical requests").toBe(1);
    }
  });

  it("without a key nothing is ever sent twice, and a first answer that proves nothing was made is not repeated here", async () => {
    const { idempotencyKey: _key, ...unkeyed } = INPUT;
    const p = provider(["timeout", created()]);
    expect(writeOutcome((await timed(() => p.adapter.createOrder(unkeyed))).err)).toBe("unknown");
    expect(p.sent).toHaveLength(1);
    const busy = provider([CONCURRENT, created()]);
    expect(writeOutcome((await timed(() => busy.adapter.createOrder(INPUT))).err)).toBe("retry");
    expect(busy.sent).toHaveLength(1);
  });

  it("paying keeps one key per batch; both documented shapes count, and nothing left to pay is its own answer", async () => {
    const batch = "6af68854ce96b86fe95825ef";
    const order = { providerOrderId: "261113IBBQ4K", attempt: 3 };
    for (const answer of [PAID, { body: { success: true, data: { cnote_no: ["C15DQQW7"], count: 1 } } }] as Answer[]) {
      const p = provider([answer]);
      expect((await timed(() => p.adapter.payUnpaid(batch, "JT", order))).err).toBeUndefined();
      expect(p.sent).toEqual([{ method: "POST", path: "/order/pay-unpaid", key: `pay-${batch}`, body: { batch_id: batch, courier: "JT" } }]);
    }
    for (const answer of [{ body: { success: true, data: 0, cnote_no: [] } }, NOTHING_UNPAID] as Answer[]) {
      expect((await timed(() => provider([answer]).adapter.payUnpaid(batch, "JT", order))).err).toMatchObject({ providerCode: "NO_UNPAID_ORDERS" });
    }
  });

  it("a payment that never finished is read first and only an unpaid order is paid again, with a new key", async () => {
    const batch = "6af68854ce96b86fe95825ef";
    const order = { providerOrderId: "261113IBBQ4K", attempt: 3 };
    const read = (cnote_no: string): Answer => ({ body: { success: true, data: [{ ORDER_ID: "261113IBBQ4K", cnote_no, isPaid: cnote_no !== "" }] } });
    const pays = (p: ReturnType<typeof provider>) => p.sent.filter((s) => s.method === "POST").map((s) => s.key);
    for (const ended of [UNRESOLVED, REPLAYED_500]) {
      const unpaid = provider([ended, read(""), PAID]);
      expect((await timed(() => unpaid.adapter.payUnpaid(batch, "JT", order))).err).toBeUndefined();
      expect(pays(unpaid)).toEqual([`pay-${batch}`, `pay-${batch}-3`]);
      const paid = provider([ended, read("JJ6000001923"), PAID]);
      expect((await timed(() => paid.adapter.payUnpaid(batch, "JT", order))).err).toBeUndefined();
      expect(pays(paid)).toEqual([`pay-${batch}`]);
      const unreadable = provider([ended, { body: { success: true, data: [] } }, PAID]);
      expect(writeOutcome((await timed(() => unreadable.adapter.payUnpaid(batch, "JT", order))).err)).toBe("unknown");
      expect(pays(unreadable)).toEqual([`pay-${batch}`]);
    }
  });
});

describe("what each courier takes (create-order.md, get-time.md, check-shipping-fee.md)", () => {
  const wib = (v: string) => parsePickupAt(v)!;
  const monday = new Date("2026-11-30T11:30:00+07:00"); // the documented slot day; 29 November is a Sunday

  it("a pickup is at least 90 minutes ahead, on the hour from 09:00 to 20:00 WIB, and follows the courier's own days and hours", () => {
    const refused = (courier: string, at: string, now = monday) => pickupRefusal(courier, wib(at), now);
    expect(refused("SiCepat", "2026-11-30T13:00")).toBeNull(); // exactly 90 minutes
    expect(refused("SiCepat", "2026-11-30T13:00", new Date(monday.getTime() + 1))).toContain("paling lambat 90 menit sebelumnya");
    expect(refused("SiCepat", "2026-11-30T09:00")).toContain("sudah lewat");
    for (const hour of ["08:00", "21:00"]) expect(refused("SiCepat", `2026-12-01T${hour}`)).toContain("dari 09.00 sampai 20.00");
    expect(pickupRefusal("SiCepat", new Date("2026-12-01T13:30:00+07:00"), monday)).toContain("dari 09.00 sampai 20.00");
    // Get Time, "courier rules": JNE no Sunday, no 19:00 or 20:00; anteraja no Sunday; iDexpress no 20:00.
    const sunday = "2026-12-06T10:00";
    for (const [courier, at, text] of [["JNE", sunday, "hari Minggu"], ["JNE", "2026-12-01T19:00", "pukul 18.00"], ["anteraja", sunday, "hari Minggu"], ["iDexpress", "2026-12-01T20:00", "pukul 19.00"]] as const) expect(refused(courier, at), `${courier} ${at}`).toContain(text);
    for (const [courier, at] of [["JNE", "2026-12-01T18:00"], ["anteraja", "2026-12-01T20:00"], ["iDexpress", "2026-12-01T19:00"], ["iDexpress", sunday], ["SiCepat", sunday], ["SiCepat", "2026-12-01T20:00"]] as const) expect(refused(courier, at), `${courier} ${at}`).toBeNull();
    // SPX opens its slots for today, tomorrow and the day after; for the others the form offers a week.
    expect(refused("spx", "2026-12-02T10:00")).toBeNull();
    expect(refused("spx", "2026-12-03T10:00")).toContain("3 hari");
    expect(refused("SiCepat", "2026-12-07T10:00")).toContain("7 hari");
    for (const bad of ["", "besok", "2026-11-30T13:30", "2026-11-30 13:00", "2026-13-01T13:00", "2026-02-30T13:00", "2026-11-30T24:00:00"]) expect(parsePickupAt(bad), bad).toBeNull();
  });

  it("the form offers only times a courier takes and starts at the nearest one that every courier takes", () => {
    const saturdayNight = new Date("2026-12-05T18:10:00+07:00");
    const jne = pickupTimes(["JNE"], saturdayNight);
    expect(jne.first).toBe("2026-12-07T09:00"); // too late for today, no Sunday
    expect(jne.days.map((d) => d.label)).not.toContain("Minggu, 6 Desember");
    expect(jne.days[0]!.times.map((t) => t.value.slice(11))).toEqual(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"]);
    expect(jne.days[0]!.times[0]!.label).toBe("Sen, 7 Des, 09.00");
    // Minutes before midnight the queue margin falls on the next day: a time offered is still one the server accepts now.
    const late = wib("2026-12-01T23:00").getTime() + 50 * 60_000;
    for (const { times } of pickupTimes(["spx"], new Date(late)).days) for (const t of times) expect(pickupRefusal("spx", wib(t.value), new Date(late)), t.value).toBeNull();
    const mixed = pickupTimes(["JNE", "SiCepat"], saturdayNight);
    expect(mixed.days[0]!.times.map((t) => t.value)).toEqual(["2026-12-05T20:00"]); // SiCepat takes it, JNE does not
    expect(mixed.first).toBe("2026-12-07T09:00");
    for (const day of mixed.days) for (const t of day.times) expect(["JNE", "SiCepat"].some((c) => pickupRefusal(c, wib(t.value), saturdayNight) === null)).toBe(true);
  });

  it("SPX is offered only in the slots its estimate names; no readable schedule leaves the fixed rules (check-shipping-fee.md, `pickupSchedule`)", () => {
    const slot = (start: string, end: string) => [{ timeRangeId: 1, start, end, timeEpoch: 1 }];
    const open = pickupWindowsOf({ pickupSchedule: { "2026-11-30": slot("14:00", "16:00"), "2026-12-01": slot("18:00", "00:00") } })!;
    const offered = (couriers: string[], windows?: typeof open) => pickupTimes(couriers, monday, windows).days.flatMap((d) => d.times.map((t) => t.value));
    expect(offered(["spx"], open)).toEqual(["2026-11-30T14:00", "2026-11-30T15:00", "2026-12-01T18:00", "2026-12-01T19:00", "2026-12-01T20:00"]);
    expect(pickupRefusal("spx", wib("2026-11-30T14:00"), monday, open)).toBeNull();
    for (const closed of ["2026-11-30T13:00", "2026-11-30T16:00", "2026-12-02T14:00"]) expect(pickupRefusal("spx", wib(closed), monday, open), closed).toBe("SPX Express tidak membuka penjemputan pada jam itu. Pilih jam lain.");
    // The slots are SPX's own: another courier keeps its hours, and a batch starts at the first hour that suits both.
    expect(offered(["JNE"], open)).toEqual(offered(["JNE"]));
    expect(pickupTimes(["JNE", "spx"], monday, open).first).toBe("2026-11-30T14:00");
    // Nothing open is an answer; nothing readable is none.
    expect(pickupTimes(["spx"], monday, pickupWindowsOf({ pickupSchedule: {} }))).toEqual({ days: [], first: undefined });
    for (const pickupSchedule of [undefined, null, [], "tutup", { besok: [] }, { "2026-11-30": [{ start: 14 }] }]) expect(pickupWindowsOf({ pickupSchedule }), JSON.stringify(pickupSchedule)).toBeUndefined();
    expect(offered(["spx"], undefined)).toContain("2026-12-01T10:00");
  });

  it("COD, weight, goods value and phone limits per courier, with a sentence the seller can act on", () => {
    // Check Shipping Fee, "Courier limits".
    for (const [courier, max] of [["JNE", 5_000_000], ["SiCepat", 5_000_000], ["SAP", 2_000_000], ["iDexpress", 5_000_000], ["JT", 5_000_000], ["lion", 5_000_000], ["anteraja", 2_000_000], ["pos", 2_000_000], ["spx", 5_000_000]] as const) {
      const min = courier === "lion" ? 10_000 : 1_000;
      expect([min - 1, min, max, max + 1].map((n) => codFits(courier, n)), courier).toEqual([false, true, true, false]);
      const small = ["anteraja", "pos", "spx"].includes(courier);
      expect([50, 51].map((kg) => weightFits(courier, kg)), courier).toEqual([true, !small && courier !== "JT"]);
      expect([999, 1_000, 10_000_000, 10_000_001].map((n) => goodsValueFits(courier, n)), courier).toEqual([!small, true, true, !small]);
    }
    const parcel = { courierCode: "anteraja", buyerPhone: "081234567890", weightKg: 1, codAmount: 0, goodsValue: 100_000 };
    expect(parcelRefusal(parcel)).toBeNull();
    for (const buyerPhone of ["0812345678", "+628123456789012", "0812-3456-7890"]) expect(parcelRefusal({ ...parcel, buyerPhone }), buyerPhone).toBeNull();
    for (const [buyerPhone, digits] of [["081234567", 9], ["+6281234567890123", 16]] as const) expect(parcelRefusal({ ...parcel, buyerPhone })).toContain(`terdiri dari ${digits} digit`);
    expect(parcelRefusal({ ...parcel, codAmount: 2_000_001 })).toBe("Nilai COD Rp 2.000.001 melebihi batas Anteraja (Rp 2.000.000 per paket). Kirim dengan kurir lain yang batasnya cukup, atau batalkan pesanan ini dan minta pembeli memesan ulang dengan transfer.");
    expect(parcelRefusal({ ...parcel, codAmount: 900 })).toContain("di bawah batas Anteraja");
    expect(parcelRefusal({ ...parcel, weightKg: 51 })).toContain("Berat paket 51 kg melebihi batas Anteraja (50 kg)");
    expect(parcelRefusal({ ...parcel, goodsValue: 10_000_001 })).toContain("Nilai barang Rp 10.000.001 di luar batas Anteraja");
  });
});

describe("the pickup time at the provider (get-time.md, add-time.md)", () => {
  const TIMES: Answer = { body: { success: true, data: [{ _id: "6af583fb9708e74dced0799e", date: 1796043600000, time: "13:00" }, { _id: "6af583fc9708e74dced079b0", date: 1796115600000, time: "09:00" }, { _id: "6af583fc9708e74dced079bb", date: 1795982400000, time: "20:00" }] } };
  const ADDED: Answer = { body: { success: true, data: { isSunday: false, _id: "6af583fb9708e74dced0799f", date: "2026-11-30T00:00:00.000Z", time: "14:00" } } };

  it("an existing time of the address is reused, a missing one is added in the documented form", async () => {
    const reused = provider([TIMES]);
    expect(await reused.adapter.pickupTime(parsePickupAt("2026-11-30T13:00")!)).toBe("6af583fb9708e74dced0799e");
    expect(reused.sent.map((s) => [s.method, s.path])).toEqual([["GET", "/time"]]);
    const added = provider([TIMES, ADDED]);
    expect(await added.adapter.pickupTime(parsePickupAt("2026-11-30T14:00")!)).toBe("6af583fb9708e74dced0799f");
    expect(added.sent[1]).toMatchObject({ method: "POST", path: "/time", body: { address_id: "6af555fc8109274a92d72fb3", date: "11-30-2026", time: "14:00" } });
  });

  it("a scheduled pickup carries the time and the vehicle; a drop-off carries neither", async () => {
    const pickup = async (input: BookingInput) => {
      const p = provider([created()]);
      await p.adapter.createOrder(input);
      return (p.sent[0]!.body as { pickup: unknown }).pickup;
    };
    for (const [pickupVolume, volume] of [["motor", "volumeMotor"], ["mobil", "volumeMobil"], ["truck", "volumeTruck"]] as const)
      expect(await pickup({ ...INPUT, pickupType: "scheduled_pickup", pickupTimeId: "6af583fb9708e74dced0799e", pickupVolume })).toEqual({ type: "scheduledPickup", address_id: "6af555fc8109274a92d72fb3", time_id: "6af583fb9708e74dced0799e", volume });
    expect(await pickup(INPUT)).toEqual({ type: "dropOff", address_id: "6af555fc8109274a92d72fb3" });
  });

  it("the local fake refuses what the documentation refuses, and answers every documented error on request", async () => {
    const own = { ...INPUT, orderId: 90_001 };
    const said = async (input: BookingInput) => (await failure(fakeMengantarBooking.createOrder(input))).message;
    expect(await said({ ...own, pickupType: "scheduled_pickup" })).toBe("Mengantar: pickup.time_id is invalid");
    expect(await said({ ...own, pickupType: "scheduled_pickup", pickupTimeId: "T" })).toBe("Mengantar: pickup.time_id is invalid");
    expect(await said({ ...own, courierCode: "anteraja" })).toBe("Mengantar: pickup.type is invalid");
    expect(await fakeMengantarBooking.createOrder({ ...own, pickupType: "scheduled_pickup", pickupTimeId: "T", pickupVolume: "motor" })).toMatchObject({ paid: true });
    expect(await fakeMengantarBooking.createOrder(own)).toMatchObject({ paid: true });
    for (const name of Object.keys(CREATE_ERRORS).filter((n) => n !== "IDEMPOTENCY_REQUEST_IN_PROGRESS")) await failure(fakeMengantarBooking.createOrder({ ...own, shippingAddress: `Jalan Melati No. 5 [simulasi ${name}]` }));
    for (const name of Object.keys(PAY_ERRORS)) {
      expect(await fakeMengantarBooking.createOrder({ ...own, shippingAddress: `Jalan Melati No. 5 [simulasi ${name}]` })).toMatchObject({ paid: false, trackingNumber: null });
      expect(await failure(fakeMengantarBooking.payUnpaid(`BATCH-FAKE-${own.orderId}`, "JT")), name).toMatchObject({ providerCode: name });
    }
  });
});

// ── Through the booking job: what is stored and what the seller reads ─────────────────────────────────────────

type Own = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope };
async function ownStore(slug: string): Promise<Own> {
  const s = await makeStore(slug);
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `${KEY}-${slug}`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  return { ...s, me };
}
/** A confirmed COD order on the store's own account. */
async function codOrder(s: Own, over: Record<string, unknown> = {}) {
  const { options } = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ shippingQuote: formatShippingQuote(options), buyerEmail: "budi@example.com", ...over }));
  await transitionOrder(s.owner, orderId, "confirm");
  return orderId;
}
/** A confirmed COD order on a platform account whose courier now costs Rp 3.000 more than the buyer pays, so a booking reserves a debit (ADR-0006 decision 7). */
async function platformOrder(s: Awaited<ReturnType<typeof makeStore>>) {
  process.env.ALLOW_COD_BOOKING = "1";
  setRequoteAdapter({ ...fakeMengantar, estimate: async (input) => (await fakeMengantar.estimate(input)).map((q) => ({ ...q, providerCost: q.providerCost + 3_000, providerCostCod: q.providerCostCod + 3_000 })) });
  const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer());
  await transitionOrder(s.owner, orderId, "confirm");
  return orderId;
}
const run = () => runOnce(platform, { workerId: "W", batch: 50 });
const ship = async (orderId: number) => (await platform.select().from(shipment).where(eq(shipment.orderId, orderId)))[0]!;
const jobsOf = async (orderId: number, kind: string) => platform.select({ key: job.key, status: job.status, nextAttemptAt: job.nextAttemptAt, lastError: job.lastError }).from(job).where(and(eq(job.kind, kind), sql`${job.payload}->>'orderId' = ${String(orderId)}`)).orderBy(job.id);
const makeDue = (orderId: number) => platform.update(job).set({ nextAttemptAt: sql`now() - interval '1 second'` }).where(sql`${job.payload}->>'orderId' = ${String(orderId)}`);
/** Books the order against these answers of the provider and runs the worker once. */
async function book(scope: SellerScope, orderId: number, answers: Answer[]) {
  const p = provider(answers);
  setBookingAdapter(p.adapter);
  await bookShipment(scope, orderId, { pickupType: "drop_off" });
  await run();
  return p;
}
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; message: string }) => `${e.code}: ${e.message}`);

describe("the booking job on the store's own account", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setBookingAdapter(null);
    setRequoteAdapter(null);
    fakeSellerMengantar.accounts.clear();
    delete process.env.ALLOW_COD_BOOKING;
  });

  it("403 Not allowed is the refused key: named when booking, and when paying without claiming that no order exists", async () => {
    const s = await ownStore("t162-key");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [NOT_ALLOWED]);
    expect(await ship(orderId)).toMatchObject({ status: "failed", lastError: KEY_REFUSED_MESSAGE });
    expect(KEY_REFUSED_MESSAGE).toMatch(/Create order.*alamat IP/);
    await book(s.me, orderId, [UNPAID]);
    expect(await ship(orderId)).toMatchObject({ status: "awaiting_balance", lastError: UNPAID_MESSAGE, providerBatchId: "6af68834ce96b86fe95821d1", trackingNumber: null });
    const pay = await book(s.me, orderId, [{ status: 403, body: { success: false, code: "NOT_ALLOWED", message: "Not allowed" } }]);
    expect(pay.sent.map((r) => r.path)).toEqual(["/order/pay-unpaid"]);
    const row = await ship(orderId);
    expect(row).toMatchObject({ status: "awaiting_balance", lastError: PAY_KEY_REFUSED_MESSAGE, providerOrderId: "261113IBBQ4K" });
    expect(row.lastError).not.toContain("tidak ada order");
  });

  it("a 200 answer that made no order is a failed booking with the courier's reason; an order it did make is booked, whatever `errors` says of others", async () => {
    const s = await ownStore("t162-sicepat");
    const [a, b] = [await codOrder(s), await codOrder(s)];
    await book(s.me, a, [NOT_CREATED]);
    expect(await ship(a)).toMatchObject({ status: "failed", providerOrderId: null, trackingNumber: null, bookedAt: null, lastError: expect.stringContaining(`${REFUSED_MESSAGE} Alasan dari penyedia: "The order could not be created. Send it again."`) });
    // Sent again as a new request, as the documentation asks.
    const again = await book(s.me, a, [created()]);
    expect(again.sent[0]!.key).toBe(`bk-${s.storeId}-${a}-1`);
    expect(await ship(a)).toMatchObject({ status: "booked", trackingNumber: "JJ6000001911" });
    const partly: Answer = { body: { ...created({ ORDER_ID: "261218QMYWX1", cnote_no: "900000000644" }).body, errors: [{ ...SICEPAT_ERRORS[0], order: 2 }] } };
    await book(s.me, b, [partly]);
    expect(await ship(b)).toMatchObject({ status: "booked", providerOrderId: "261218QMYWX1", trackingNumber: "900000000644" });
  });

  it("a refused request shows every reason in Indonesian and advice the seller can follow; a closed destination says so", async () => {
    const s = await ownStore("t162-reasons");
    const [a, b] = [await codOrder(s), await codOrder(s)];
    await book(s.me, a, [ORDER_ERRORS]);
    expect(await ship(a)).toMatchObject({ status: "failed", lastError: `${REFUSED_MESSAGE} Alasan dari penyedia: "Berat maksimal 50 kg; Nomor HP Siti tidak valid". ${DROP_OFF_NOTE} ${OWN_REFUSED_NEXT_STEP}` });
    // The provider's text names the receiver, so it stays on the shipment row only (T-142).
    expect((await jobsOf(a, SHIPMENT_BOOK)).map((j) => j.lastError)).toEqual([null]);
    await book(s.me, b, [CLOSED]);
    expect(await ship(b)).toMatchObject({ status: "failed", providerOrderId: null, lastError: `${CLOSED_DESTINATION_MESSAGE} Alasan dari penyedia: "Tujuan tidak dilayani kurir".` });
    expect(await refusal(bookShipment(s.me, b, { pickupType: "drop_off" }))).toBe("ok"); // nothing exists at the provider
  });

  it("an order the courier refused is no booking: named with its id, known to the account scan, never paid, and booked again under a new key", async () => {
    const s = await ownStore("t162-courier-error");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [COURIER_REFUSED]);
    const row = await ship(orderId);
    expect(row).toMatchObject({ status: "failed", providerOrderId: null, providerBatchId: null, trackingNumber: null });
    expect(row.lastError).toContain(`${COURIER_REFUSED_MESSAGE} Alasan dari penyedia: "buyer address not support delivery". Order 261113IBBQ4K tercatat gagal di akun kurir toko`);
    expect(await platform.select({ id: shipmentStatusEvent.providerOrderId, category: shipmentStatusEvent.category, state: shipmentStatusEvent.parcelState }).from(shipmentStatusEvent).where(eq(shipmentStatusEvent.shipmentId, row.id))).toEqual([{ id: "261113IBBQ4K", category: "error", state: "error" }]);
    fakeSellerMengantar.accounts.set(`${KEY}-t162-courier-error`, [{ providerOrderId: "261113IBBQ4K", trackingNumber: null, status: "error", createdAt: "2026-11-13T03:47:00.448Z" }]);
    expect(await scanAccount(platform, s.storeId)).toMatchObject({ foreign: 0, read: 1 });
    expect(await platform.select().from(shippingForeignParcel).where(eq(shippingForeignParcel.storeId, s.storeId))).toEqual([]);
    const again = await book(s.me, orderId, [created()]);
    expect(again.sent.map((r) => [r.path, r.key])).toEqual([["/order", `bk-${s.storeId}-${orderId}-1`]]);
    expect(await ship(orderId)).toMatchObject({ status: "booked", trackingNumber: "JJ6000001911" });
  });

  it("a paid order without a waybill waits for the waybill, not for the balance", async () => {
    const s = await ownStore("t162-resi");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [created({ cnote_no: "" })]);
    expect(await ship(orderId)).toMatchObject({ status: "awaiting_balance", paid: true, trackingNumber: null, lastError: RESI_PENDING_MESSAGE });
    expect((await jobsOf(orderId, SHIPMENT_TRACK)).map((j) => [j.key, j.status])).toEqual([[`track:${orderId}:0`, "pending"]]);
    // A read says which of the two the order waits for.
    const read = (isPaid: boolean): Answer => ({ body: { success: true, data: [{ ORDER_ID: "261113IBBQ4K", cnote_no: "", isPaid, status: "active" }] } });
    for (const [isPaid, text] of [[false, UNPAID_MESSAGE], [true, RESI_PENDING_MESSAGE]] as const) {
      setBookingAdapter(provider([read(isPaid)]).adapter);
      await makeDue(orderId);
      await run();
      expect(await ship(orderId)).toMatchObject({ status: "awaiting_balance", lastError: text });
    }
  });

  it("answers that prove nothing block the booking until a person looked; none of them reads as a refusal", async () => {
    const s = await ownStore("t162-unknown");
    // The seller reads the provider's code where it sends one, not the English sentence beside it.
    for (const [answer, note] of [[UNRESOLVED, "kode IDEMPOTENCY_REQUEST_UNRESOLVED"], [KEY_REUSED, "kode IDEMPOTENCY_KEY_REUSED"], [REPLAYED_500, "MengantarError: Mengantar: Error on createOrderFunction"]] as const) {
      const orderId = await codOrder(s);
      await book(s.me, orderId, [answer]);
      const row = await ship(orderId);
      expect(row).toMatchObject({ status: "unknown", lastError: `${OWN_UNCERTAIN_MESSAGE} (${note})` });
      expect(row.lastError).not.toContain(REFUSED_MESSAGE);
      expect(await refusal(bookShipment(s.me, orderId, { pickupType: "drop_off" }))).toContain("booking_unknown");
    }
  });

  it("an unavailable key service is retried by the outbox with the same key, never earlier than the provider asked", async () => {
    const s = await ownStore("t162-retry");
    const orderId = await codOrder(s);
    const p = await book(s.me, orderId, [{ ...KEY_UNAVAILABLE, headers: { "Retry-After": "120" } }, created()]);
    expect(await ship(orderId)).toMatchObject({ status: "queued", providerOrderId: null, lastError: expect.stringContaining("Dicoba lagi otomatis. (kode IDEMPOTENCY_UNAVAILABLE)") });
    const [j] = await jobsOf(orderId, SHIPMENT_BOOK);
    expect(j).toMatchObject({ status: "pending", lastError: "Error: Booking deferred: HTTP 503, nothing created; retried with backoff." });
    expect(j!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 110_000);
    await makeDue(orderId);
    await run();
    expect(p.sent).toHaveLength(2);
    expect(p.sent[1]).toEqual(p.sent[0]);
    expect(await ship(orderId)).toMatchObject({ status: "booked", bookingAttempts: 0 });
  });

  it("couriers that number waybills per account get a pause after an unknown outcome; other couriers do not", async () => {
    const s = await ownStore("t162-numbered");
    for (const [courier, next] of [["JNE", "booked"], ["SiCepat", "queued"], ["JT", "queued"]] as const) {
      await admin.execute(sql`delete from shipping_dispatch_lease`);
      const [first, second] = [await codOrder(s), await codOrder(s)];
      const p = provider([UNRESOLVED, created({ ORDER_ID: `ORD-${courier}`, cnote_no: `RESI-${courier}` })]);
      setBookingAdapter(p.adapter);
      for (const id of [first, second]) {
        await bookShipment(s.me, id, { pickupType: "drop_off" });
        await platform.update(shipment).set({ courierCode: courier }).where(eq(shipment.orderId, id));
        await run();
      }
      expect((await ship(first)).status, courier).toBe("unknown");
      expect((await ship(second)).status, courier).toBe(next);
      expect(p.sent, courier).toHaveLength(next === "booked" ? 2 : 1);
    }
  });

  it("paying: a short balance, a payment in doubt, nothing left to pay and a deleted order each say what they mean", async () => {
    const s = await ownStore("t162-pay");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [UNPAID]);
    await book(s.me, orderId, [BALANCE]);
    expect(await ship(orderId)).toMatchObject({ status: "awaiting_balance", lastError: UNPAID_MESSAGE });
    expect(await jobsOf(orderId, SHIPMENT_TRACK)).toEqual([]);
    // Review finding 9: both answers mean that the parcel may already be paid, so a tracking read looks for the waybill.
    await book(s.me, orderId, [PAY_FAILED]);
    let row = await ship(orderId);
    expect(row).toMatchObject({ status: "awaiting_balance", lastError: expect.stringContaining(PAY_UNCERTAIN_MESSAGE) });
    expect(row.lastError).not.toContain(PAY_REFUSED_MESSAGE);
    expect((await jobsOf(orderId, SHIPMENT_TRACK)).map((j) => j.key)).toEqual([`track:${orderId}:pay:2`]);
    const paid = provider([NOTHING_UNPAID, { body: { success: true, data: [{ ORDER_ID: "261113IBBQ4K", cnote_no: "JJ6000001923", isPaid: true, status: "active" }] } }]);
    setBookingAdapter(paid.adapter);
    await bookShipment(s.me, orderId, { pickupType: "drop_off" });
    await run();
    expect(await ship(orderId)).toMatchObject({ status: "awaiting_balance", lastError: PAY_NOTHING_DUE_MESSAGE });
    expect((await jobsOf(orderId, SHIPMENT_TRACK)).map((j) => j.key)).toContain(`track:${orderId}:pay:3`);
    await run(); // the read of that payment
    row = await ship(orderId);
    expect(row).toMatchObject({ status: "booked", trackingNumber: "JJ6000001923", paid: true, lastError: null });

    // The unpaid order is not in the account of this key: deleted there, or the key now belongs to another account. Never booked again before the seller has looked.
    const deleted = await codOrder(s);
    await book(s.me, deleted, [created({ ORDER_ID: "261113DELETED", cnote_no: null, isPaid: false })]);
    await book(s.me, deleted, [BATCH_GONE]);
    expect(await ship(deleted)).toMatchObject({ status: "unknown", providerOrderId: null, providerBatchId: null, lastError: `${ORDER_GONE_MESSAGE} ID order: 261113DELETED.` });
    await expect(bookShipment(s.me, deleted, { pickupType: "drop_off" })).rejects.toMatchObject({ code: "booking_unknown" });
    await releaseUnknownBooking(s.me, deleted, { reason: "Order sudah saya hapus di akun kurir" });
    const again = await book(s.me, deleted, [created({ ORDER_ID: "261113NEWONE", cnote_no: "JJ6000001999" })]);
    expect(again.sent.map((r) => r.path)).toEqual(["/order"]);
    expect(await ship(deleted)).toMatchObject({ status: "booked", providerOrderId: "261113NEWONE" });
  });
});

describe("the pickup the seller chooses, on the store's own account", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setBookingAdapter(null);
    setRequoteAdapter(null);
    delete process.env.ALLOW_COD_BOOKING;
  });
  const slot = (courier = "JNE") => ({ pickupType: "scheduled_pickup", pickupAt: pickupTimes([courier]).first!, pickupVolume: "mobil" }) as const;
  const wall = (value: string) => Date.parse(`${value}:00.000Z`); // the provider's form of a WIB hour
  const NO_TIMES: Answer = { body: { success: true, data: [] } };
  const TIME_ADDED: Answer = { body: { success: true, data: { _id: "6af583fb9708e74dced0799e" } } };

  it("a scheduled pickup without a day, hour or vehicle is refused at once; a chosen one is kept, sent, and its time shared by the next order", async () => {
    const s = await ownStore("t162-slot");
    const [a, b] = [await codOrder(s), await codOrder(s)];
    const { pickupAt, pickupVolume } = slot();
    for (const input of [{}, { pickupType: "scheduled_pickup" }, { pickupType: "scheduled_pickup", pickupAt }, { pickupType: "scheduled_pickup", pickupVolume }, { ...slot(), pickupAt: "besok" }]) expect(await refusal(bookShipment(s.me, a, input))).toBe(`pickup_time: ${PICKUP_TIME_MISSING_MESSAGE}`);
    expect(await refusal(bookShipment(s.me, a, { ...slot(), pickupAt: "2026-01-05T10:00" }))).toContain("pickup_time: Jam jemput itu sudah lewat");
    expect(await platform.select().from(shipment).where(eq(shipment.orderId, a))).toEqual([]);
    const p = provider([NO_TIMES, TIME_ADDED, created(), { body: { success: true, data: [{ _id: "6af583fb9708e74dced0799e", date: wall(pickupAt), time: pickupAt.slice(11) }] } }, created({ ORDER_ID: "261113SECOND", cnote_no: "JJ6000001912" })]);
    setBookingAdapter(p.adapter);
    await bookShipment(s.me, a, slot());
    expect(await ship(a)).toMatchObject({ status: "queued", pickupType: "scheduled_pickup", pickupAt: parsePickupAt(pickupAt), pickupVolume: "mobil" });
    await run();
    await bookShipment(s.me, b, slot());
    await run();
    expect(p.sent.map((r) => [r.method, r.path])).toEqual([["GET", "/time"], ["POST", "/time"], ["POST", "/order"], ["GET", "/time"], ["POST", "/order"]]);
    for (const i of [2, 4]) expect(p.sent[i]!.body).toMatchObject({ pickup: { type: "scheduledPickup", time_id: "6af583fb9708e74dced0799e", volume: "volumeMobil" } });
    expect(await ship(b)).toMatchObject({ status: "booked", trackingNumber: "JJ6000001912" });
  });

  it("a time that came too close while the booking waited is a refusal that asks for a new one: nothing is sent, nothing is unknown", async () => {
    const s = await ownStore("t162-late");
    const orderId = await codOrder(s);
    const p = provider([NO_TIMES, TIME_ADDED, created()]);
    setBookingAdapter(p.adapter);
    await bookShipment(s.me, orderId, slot());
    const lastHour = sql`(date_trunc('day', now() at time zone 'Asia/Jakarta') - interval '1 day' + interval '10 hours') at time zone 'Asia/Jakarta'`; // yesterday 10:00 WIB
    await platform.update(shipment).set({ pickupAt: lastHour as unknown as Date }).where(eq(shipment.orderId, orderId));
    await run();
    const row = await ship(orderId);
    expect(row).toMatchObject({ status: "failed", lastError: expect.stringMatching(/^Belum dibooking, jadi tidak ada order yang terbit\. Jam jemput itu sudah lewat .*Pilih jam lain, lalu klik Coba lagi\.$/) });
    expect(p.sent).toEqual([]);
    // A request older than this rule has no time at all: the same way out.
    await bookShipment(s.me, orderId, slot());
    await platform.update(shipment).set({ pickupAt: null, pickupVolume: null }).where(eq(shipment.orderId, orderId));
    await run();
    expect(await ship(orderId)).toMatchObject({ status: "failed", lastError: expect.stringContaining("Pilih hari, jam, dan kendaraan jemput, lalu klik Coba lagi.") });
    expect(p.sent).toEqual([]);
    await bookShipment(s.me, orderId, slot());
    await run();
    expect(await ship(orderId)).toMatchObject({ status: "booked", bookingAttempts: 2 });
  });

  it("C48: the SPX form gets the hours open now, and the booking asks again: a slot closed meanwhile books nothing, no schedule changes nothing", async () => {
    const schedule = fakeSellerMengantar.spxSchedule;
    try {
      const s = await ownStore("t162-spx");
      await saveCourierRules(s.me, { couriers: ["JNE", "spx"].map((courierCode) => ({ courierCode, enabled: true, codEnabled: true })) });
      const [jne, spx] = [await codOrder(s), await codOrder(s, { courier: "spx" })];
      const hours = (t: Awaited<ReturnType<typeof openPickupTimes>>) => new Set(t!.days.flatMap((d) => d.times.map((x) => x.value.slice(11))));
      const times = await openPickupTimes(s.me, [spx]);
      expect([...hours(times)].sort()).toEqual(["14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"]);
      expect(hours(await openPickupTimes(s.me, [jne, spx]))).toContain("09:00"); // JNE takes it; SPX is refused by name if it is chosen
      expect(await openPickupTimes(s.me, [jne])).toBeNull();
      expect(await openPickupTimes((await makeStore("t162-spx-other")).owner, [spx])).toBeNull(); // never another store's order

      const p = provider([NO_TIMES, TIME_ADDED, created()]);
      setBookingAdapter(p.adapter);
      const choice = { pickupType: "scheduled_pickup", pickupAt: times!.days.at(-1)!.times[0]!.value, pickupVolume: "motor" } as const;
      fakeSellerMengantar.spxSchedule = () => ({});
      expect(await openPickupTimes(s.me, [spx])).toEqual({ days: [], first: undefined });
      await bookShipment(s.me, spx, choice);
      await run();
      expect(await ship(spx)).toMatchObject({ status: "failed", lastError: "Belum dibooking, jadi tidak ada order yang terbit. SPX Express tidak membuka penjemputan pada jam itu. Pilih jam lain, lalu klik Coba lagi." });
      expect(p.sent).toEqual([]);

      fakeSellerMengantar.spxSchedule = schedule;
      await bookShipment(s.me, spx, choice);
      await run();
      expect(await ship(spx)).toMatchObject({ status: "booked", bookingAttempts: 1 });

      fakeSellerMengantar.spxSchedule = () => undefined;
      const later = await codOrder(s, { courier: "spx" });
      expect(await openPickupTimes(s.me, [later])).toBeNull();
      setBookingAdapter(provider([NO_TIMES, TIME_ADDED, created({ ORDER_ID: "261113NOSCHED", cnote_no: "JJ6000001955" })]).adapter);
      await bookShipment(s.me, later, { ...choice, pickupAt: `${choice.pickupAt.slice(0, 11)}10:00` });
      await run();
      expect(await ship(later)).toMatchObject({ status: "booked", trackingNumber: "JJ6000001955" });

      // The store moved after the order: the form and the booking ask from where the courier collects now, not from the area the order was priced from.
      const moved = await codOrder(s, { courier: "spx" });
      const area = { areaId: "a2a2a2a2a2a2a2a2a2a2a2a2", areaLabel: "Cihapit, Bandung Wetan, Bandung, Jawa Barat 40114" };
      await setPickupArea(s.me, area);
      await setPickupAddress(s.me, { addressText: "Jl. Baru No. 1", contactName: "Budi Pemilik", contactPhone: "081234567890" });
      const asked: string[] = [];
      fakeSellerMengantar.spxSchedule = (origin) => (asked.push(origin), schedule(origin));
      await openPickupTimes(s.me, [moved]);
      setBookingAdapter(provider([NO_TIMES, TIME_ADDED, created({ ORDER_ID: "261113MOVED", cnote_no: "JJ6000001956" })]).adapter);
      await bookShipment(s.me, moved, choice);
      await run();
      expect(await ship(moved)).toMatchObject({ status: "booked", originAreaId: PICKUP_AREA.areaId });
      expect(asked).toEqual([area.areaId, area.areaId]);
    } finally {
      fakeSellerMengantar.spxSchedule = schedule;
    }
  });

  it("trouble while finding the time never leaves an unknown outcome: silence is repeated, a refusal names its cause, ten failures end the booking", async () => {
    const s = await ownStore("t162-slot-error");
    const silent = await codOrder(s);
    let p = provider(["timeout"]); // every read; the job repeats it, the client does not
    setBookingAdapter(p.adapter);
    await bookShipment(s.me, silent, slot());
    await run();
    expect(await ship(silent)).toMatchObject({ status: "queued", lastError: `${PICKUP_TIME_WAIT_MESSAGE} Dicoba lagi otomatis.` });
    expect(await jobsOf(silent, SHIPMENT_BOOK)).toMatchObject([{ status: "pending", lastError: "Error: Pickup time deferred: timeout, nothing booked; retried with backoff." }]);
    for (let i = 0; i < 9; i++) {
      await makeDue(silent);
      await run();
    }
    expect(await ship(silent)).toMatchObject({ status: "failed", providerOrderId: null, lastError: expect.stringContaining(PICKUP_TIME_WAIT_MESSAGE) });
    expect(p.sent.every((r) => r.path === "/time")).toBe(true);
    for (const [answers, text] of [
      [[NOT_ALLOWED], KEY_REFUSED_MESSAGE],
      [[NO_TIMES, { status: 404, body: { success: false, message: "address not found" } }], NO_PICKUP_MESSAGE],
      [[NO_TIMES, { status: 400, body: { success: false, message: "Error on add time" } }], PICKUP_TIME_REFUSED_MESSAGE],
    ] as [Answer[], string][]) {
      const orderId = await codOrder(s);
      p = provider(answers);
      setBookingAdapter(p.adapter);
      await bookShipment(s.me, orderId, slot());
      await run();
      expect(await ship(orderId)).toMatchObject({ status: "failed", lastError: text });
      expect(p.sent.some((r) => r.path === "/order"), text).toBe(false);
    }
  });

  it("drop-off: refused for a courier that only collects, allowed elsewhere; bulk uses one choice and names the orders that cannot follow it", async () => {
    const s = await ownStore("t162-drop");
    await saveCourierRules(s.me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }, { courierCode: "anteraja", enabled: true, codEnabled: true }] });
    const [jne, anteraja] = [await codOrder(s), await codOrder(s, { courier: "anteraja" })];
    const sentence = "Anteraja tidak menerima paket yang diantar sendiri. Pilih dijemput kurir.";
    expect(await refusal(bookShipment(s.me, anteraja, { pickupType: "drop_off" }))).toBe(`drop_off_unsupported: ${sentence}`);
    setBookingAdapter(fakeMengantarBooking);
    expect(await bookShipments(s.me, { orderIds: [jne, anteraja], pickupType: "drop_off" })).toEqual([{ orderId: jne, outcome: "queued", message: "Booking masuk antrean." }, { orderId: anteraja, outcome: "refused", message: sentence }]);
    expect(await platform.select().from(shipment).where(eq(shipment.orderId, anteraja))).toEqual([]);
    expect(await bookShipments(s.me, { orderIds: [anteraja], ...slot("anteraja") })).toMatchObject([{ outcome: "queued" }]);
    await run();
    for (const id of [jne, anteraja]) expect(await ship(id)).toMatchObject({ status: "booked" });
  });

  it("the list names the courier of every order it can book for the first time on the store's own account, and of no other", async () => {
    const s = await ownStore("t162-couriers");
    await saveCourierRules(s.me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }, { courierCode: "anteraja", enabled: true, codEnabled: true }] });
    const ids = [await codOrder(s), await codOrder(s, { courier: "anteraja" }), await codOrder(s), await codOrder(s)];
    await book(s.me, ids[2]!, [ORDER_ERRORS]);
    await book(s.me, ids[3]!, [created()]);
    const list = await orderFulfilment(s.me, ids);
    expect(ids.map((id) => list.get(id)!.handOverCourier)).toEqual(["JNE", "anteraja", null, null]);
    const legacy = await makeStore("t162-couriers-p");
    const onPlatform = await platformOrder(legacy);
    expect((await orderFulfilment(legacy.owner, [onPlatform])).get(onPlatform)).toMatchObject({ selectable: true, handOverCourier: null });
  });

  it("the database keeps a time and a vehicle together, on a full hour between 09:00 and 20:00 WIB, for a scheduled pickup only", async () => {
    const s = await ownStore("t162-check");
    const orderId = await codOrder(s);
    await bookShipment(s.me, orderId, slot());
    const set = (assignment: ReturnType<typeof sql>) => admin.execute(sql`update shipment set ${assignment} where order_id = ${orderId}`).then(() => "ok", (e: { cause?: { constraint_name?: string } }) => e.cause?.constraint_name);
    for (const bad of [sql`pickup_volume = null`, sql`pickup_at = null`, sql`pickup_volume = 'pesawat'`, sql`pickup_type = 'drop_off'`, sql`pickup_at = '2026-11-30T08:00+07'`, sql`pickup_at = '2026-11-30T21:00+07'`, sql`pickup_at = '2026-11-30T13:30+07'`]) expect(await set(bad)).toBe("shipment_pickup_slot_chk");
    for (const good of [sql`pickup_at = '2026-11-30T09:00+07'`, sql`pickup_at = '2026-11-30T20:00+07'`, sql`pickup_type = 'drop_off', pickup_at = null, pickup_volume = null`]) expect(await set(good)).toBe("ok");
  });
});

describe("the pickup address at the provider (add-users-address.md, update-address.md)", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setSellerMengantarFetch(null);
  });

  it("is changed in place, so the map pin set in the account stays; one deleted there is added again; every failure says what is known", async () => {
    const s = await ownStore("t162-address");
    const save = (addressText: string) => setPickupAddress(s.me, { addressText, contactName: "Budi Pemilik", contactPhone: "081234567890" });
    const stored = async () => (await admin.execute(sql`select p.address_text, a.pickup_address_id from store_pickup_area p join store_shipping_account a on a.store_id = p.store_id and a.kind = 'seller_owned' where p.store_id = ${s.storeId}`))[0];
    const first = (await stored())!.pickup_address_id as string;
    const SAVED: Answer = { body: { success: true, data: { _id: "6af555fc8109274a92d72fb3", PICKUP_NAME: "Gudang Utama 2" }, message: "Request successful" } };
    let sent = script([refused(422, "address not found"), SAVED]);
    await save("Jl. Margasuka Raya No. 14, Bandung");
    expect(sent.map((r) => [r.method, r.path])).toEqual([["PUT", `/address/${first}`], ["POST", "/address"]]);
    expect(await stored()).toEqual({ address_text: "Jl. Margasuka Raya No. 14, Bandung", pickup_address_id: "6af555fc8109274a92d72fb3" });
    sent = script([SAVED]);
    await save("Jl. Margasuka Raya No. 15, Bandung");
    expect(sent.map((r) => [r.method, r.path])).toEqual([["PUT", "/address/6af555fc8109274a92d72fb3"]]);
    expect(Object.keys(sent[0]!.body as object).sort()).toEqual(["PICKUP_ADDRESS", "PICKUP_AUTOFILL", "PICKUP_NAME", "PICKUP_PIC", "PICKUP_PIC_PHONE"]); // no pin, so the account keeps its own
    for (const [answer, sentence] of [[NOT_ALLOWED, /menolak kunci toko ini.*izin Create order.*alamat IP/], ["timeout", /belum pasti apakah alamat di sana sudah berubah/], [refused(422, "PIC phone number is invalid"), /Tidak ada yang diubah; periksa alamat dan nomor HP/]] as [Answer, RegExp][]) {
      sent = script([answer]);
      expect(await refusal(save("Jl. Lain No. 1, Bandung"))).toMatch(sentence);
      expect(sent).toHaveLength(1);
      expect(await stored()).toEqual({ address_text: "Jl. Margasuka Raya No. 15, Bandung", pickup_address_id: "6af555fc8109274a92d72fb3" });
    }
  });
});

describe("limits before the call: at checkout and before a booking", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setBookingAdapter(null);
  });

  it("a buyer is never offered COD on a courier that would refuse the amount, counted with shipping and the COD fee the buyer bears", async () => {
    const s = await ownStore("t162-cod-limit");
    await saveCourierRules(s.me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }, { courierCode: "anteraja", enabled: true, codEnabled: true }] });
    const offer = async (subtotal: number, weightGrams = 1000) => Object.fromEntries((await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams }], subtotal })).options.map((o) => [o.courier, o.cod !== null]));
    // anteraja ships for 11.000 and collects at most 2.000.000; the buyer's COD fee is 3% of goods and shipping.
    const most = Math.floor(2_000_000 / 1.03) - 11_000;
    expect(await offer(most)).toEqual({ JNE: true, anteraja: true });
    expect(await offer(most + 2)).toEqual({ JNE: true, anteraja: false });
    expect(await offer(1_988_000)).toEqual({ JNE: true, anteraja: false }); // below the limit without the fee
    await saveShippingSettings(s.me, { codEnabled: true, codFeeBearer: "seller", codBlockedProvinces: [], revision: 0 });
    expect(await offer(1_989_000)).toEqual({ JNE: true, anteraja: true });
    expect(await offer(5_000_000)).toEqual({ JNE: false, anteraja: false });
    expect(await offer(10_000_001)).toEqual({ JNE: false }); // anteraja insures goods up to 10 million
    expect(await offer(100_000, 51_000)).toEqual({ JNE: true }); // and carries up to 50 kg
    // The same function answers the submit: a direct COD order beyond the limit is refused.
    await platform.execute(sql`update variant set price = 2100000 where id = ${s.variantId}`);
    expect(await refusal(codOrder(s, { courier: "anteraja" }))).toBe("courier_cod: Anteraja tidak melayani COD untuk pesanan ini. Pilih kurir lain atau bayar transfer.");
  });

  it("a parcel the courier would refuse is stopped at the request with what to change, alone and in bulk; paying an existing order is not", async () => {
    const s = await ownStore("t162-limits");
    const [phone, unpaid] = [await codOrder(s), await codOrder(s)];
    await admin.execute(sql`update "order" set buyer_phone = '08123456' where id = ${phone}`); // an order from before the 10-digit rule
    const sentence = "Nomor HP pembeli terdiri dari 8 digit, sedangkan kurir meminta 10 sampai 15 digit. Minta nomor yang benar ke pembeli, kirim paketnya dengan nomor itu, lalu isi resinya di pesanan ini.";
    const p = provider([UNPAID, PAID]);
    setBookingAdapter(p.adapter);
    expect(await refusal(bookShipment(s.me, phone, { pickupType: "drop_off" }))).toBe(`courier_limit: ${sentence}`);
    expect(await bookShipments(s.me, { orderIds: [phone], pickupType: "drop_off" })).toEqual([{ orderId: phone, outcome: "refused", message: sentence }]);
    expect(await platform.select().from(shipment).where(eq(shipment.orderId, phone))).toEqual([]);
    await bookShipment(s.me, unpaid, { pickupType: "drop_off" });
    await run();
    await admin.execute(sql`update "order" set buyer_phone = '08123456' where id = ${unpaid}`);
    expect(await refusal(bookShipment(s.me, unpaid, { pickupType: "scheduled_pickup" }))).toBe("ok"); // the courier has the order; only the payment is sent
    await run();
    expect(p.sent.map((r) => r.path)).toEqual(["/order", "/order/pay-unpaid"]);
    expect(await ship(unpaid)).toMatchObject({ pickupType: "drop_off" });
    expect(await refusal(placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ buyerPhone: "081234567" })))).toContain("Nomor HP 10–15 digit.");
  });
});

describe("findings of the fulfilment review", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setBookingAdapter(null);
    setRequoteAdapter(null);
    delete process.env.ALLOW_COD_BOOKING;
  });
  const bulk = async (scope: SellerScope, orderId: number) => (await bookShipments(scope, { orderIds: [orderId], pickupType: "drop_off" }))[0]!;
  const listed = async (scope: SellerScope, orderId: number) => (await orderFulfilment(scope, [orderId])).get(orderId)!;

  it("bulk never tells the seller to repeat a booking whose outcome is not known, and the list shows the doubt (finding 3a)", async () => {
    const s = await makeStore("t162-f3a");
    const orderId = await platformOrder(s);
    await book(s.owner, orderId, [UNRESOLVED]);
    expect(await ship(orderId)).toMatchObject({ status: "failed", lastError: expect.stringContaining(UNCERTAIN_MESSAGE) });
    expect(await bulk(s.owner, orderId)).toEqual({ orderId, outcome: "refused", message: ASK_FIRST_MESSAGE });
    expect(ASK_FIRST_MESSAGE).not.toMatch(/ulangi/i);
    expect(await listed(s.owner, orderId)).toMatchObject({ shipmentStatus: "unknown" });
  });

  it("an order shipped by hand after a refused booking shows its waybill and no failed booking, and bulk names its status (finding 3b)", async () => {
    const s = await ownStore("t162-f3b");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [ORDER_ERRORS]);
    expect(await listed(s.me, orderId)).toMatchObject({ shipmentStatus: "failed", trackingNumber: null, reason: expect.stringContaining("Berat maksimal 50 kg") });
    await transitionOrder(s.owner, orderId, "process");
    await transitionOrder(s.owner, orderId, "ship", { trackingNumber: "RESI-TANGAN-1" });
    expect(await listed(s.me, orderId)).toMatchObject({ shipmentStatus: null, trackingNumber: "RESI-TANGAN-1", reason: null });
    const r = await bulk(s.me, orderId);
    expect(r.message).toContain('Pesanan berstatus "Dikirim"');
    expect(r.message).not.toMatch(/ulang/i);
  });

  it("an order shipped by hand keeps showing a booking whose outcome is not known: it may be a second parcel", async () => {
    const s = await ownStore("t162-byhand-unknown");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [UNRESOLVED]);
    await transitionOrder(s.owner, orderId, "process");
    await transitionOrder(s.owner, orderId, "ship", { trackingNumber: "RESI-TANGAN-2" });
    expect(await listed(s.me, orderId)).toMatchObject({ shipmentStatus: "unknown", trackingNumber: "RESI-TANGAN-2" });
  });

  it("an unpaid parcel on the store's own account waits for the balance of that account (finding 3c)", async () => {
    const s = await ownStore("t162-f3c");
    const orderId = await codOrder(s);
    await book(s.me, orderId, [UNPAID]);
    const r = await bulk(s.me, orderId);
    expect(r.message).toContain("Menunggu saldo akun kurir toko");
    expect(r.message).not.toContain("Bukalaris Kirim");
  });

  it("a platform order whose reserved debit was returned is not offered another try, after a refusal and after ten busy answers (finding 7)", async () => {
    const s = await makeStore("t162-f7");
    const refused = await platformOrder(s);
    await book(s.owner, refused, [ORDER_ERRORS]);
    const busy = await platformOrder(s);
    await book(s.owner, busy, [CONCURRENT]);
    for (let i = 0; i < 9; i++) {
      await makeDue(busy);
      await run();
    }
    for (const id of [refused, busy]) {
      const row = await ship(id);
      expect(row).toMatchObject({ status: "failed", lastError: expect.stringContaining(REBOOK_CLOSED_MESSAGE) });
      expect(row.lastError).not.toMatch(/coba lagi/i);
      expect((await platform.select({ kind: ledgerEntry.kind }).from(ledgerEntry).where(and(eq(ledgerEntry.orderId, id), like(ledgerEntry.kind, "shipping_debit%"))).orderBy(ledgerEntry.id)).map((d) => d.kind)).toEqual(["shipping_debit", "shipping_debit_reversal"]);
      expect((await bulk(s.owner, id)).message).toBe(REBOOK_CLOSED_MESSAGE);
    }
  });

  it("a platform refusal without a reserved debit advises a waybill of the seller's own (finding 5)", async () => {
    const s = await makeStore("t162-f5");
    const { orderId } = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"), buyer({ paymentMethod: "manual_transfer" }));
    await run();
    await transitionOrder(s.owner, orderId, "pay");
    await book(s.owner, orderId, [ORDER_ERRORS]);
    expect((await ship(orderId)).lastError).toBe(`${REFUSED_MESSAGE} Alasan dari penyedia: "Berat maksimal 50 kg; Nomor HP Siti tidak valid". ${REFUSED_NEXT_STEP}`);
  });

  it("an order whose buyer data was deleted is not booked, alone or in bulk; paying the order that exists at the courier stays possible (finding 8)", async () => {
    const s = await ownStore("t162-f8");
    const [never, unpaid] = [await codOrder(s), await codOrder(s)];
    await book(s.me, unpaid, [UNPAID]);
    await redactOrders(s.owner, { orderIds: [never, unpaid], override: true, reason: "Permintaan pembeli lewat WhatsApp" });
    expect((await ship(unpaid)).lastError).toBe("[dihapus]");
    expect(await listed(s.me, unpaid)).toMatchObject({ shipmentStatus: "awaiting_balance", reason: null }); // the marker is no reason
    const p = provider([PAID]);
    setBookingAdapter(p.adapter);
    expect(await refusal(bookShipment(s.me, never, { pickupType: "drop_off" }))).toContain("redacted: Data pembeli pesanan ini sudah dihapus");
    expect(await bulk(s.me, never)).toMatchObject({ outcome: "refused", message: expect.stringContaining("sudah dihapus") });
    expect(await platform.select().from(shipment).where(eq(shipment.orderId, never))).toEqual([]);
    expect(await refusal(bookShipment(s.me, unpaid, { pickupType: "drop_off" }))).toBe("ok");
    await run();
    expect(p.sent.map((r) => r.path)).toEqual(["/order/pay-unpaid"]);
    expect(JSON.stringify(p.sent)).not.toContain("[dihapus]");
  });
});

describe("the courier's own label (print-label-pdf-beta.md)", () => {
  beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
  afterEach(() => {
    setProviderCheckTransport(null);
    setBookingAdapter(null);
    setRequoteAdapter(null);
    setSellerMengantarFetch(null);
    delete process.env.ALLOW_COD_BOOKING;
  });
  const GENERATION = "6af6e184ce96b86fe958b5a7";
  const FILE = "https://storage.googleapis.com/mengantar-bucket/download/user/pdf/label-order-261113IBBQ4K-attempt.pdf?X-Goog-Algorithm=GOOG4-RSA-SHA256";
  const QUICK = { totalMs: 40, everyMs: 5 };
  const label = (status: string, more: Record<string, unknown> = {}): Answer => ({ body: { success: true, data: { labelGenerationId: GENERATION, status, ...more } } });
  const READY = label("COMPLETED", { format: "thermal-10x15", downloadUrl: FILE });
  async function bookedParcel(slug: string) {
    const s = await ownStore(slug);
    const orderId = await codOrder(s);
    await book(s.me, orderId, [created()]);
    return { s, orderId };
  }
  const printed = async (storeId: number) => Number((await admin.execute<{ n: string }>(sql`select coalesce(sum(count), 0) n from rate_limit where key = ${`label:store:${storeId}`}`))[0]!.n);

  it("one request, then reads until the file is there; its address goes to the caller and is stored nowhere", async () => {
    const { s, orderId } = await bookedParcel("t162-label");
    const before = await ship(orderId);
    const sent = script([label("PENDING"), label("PROCESSING"), READY]);
    expect(await printCourierLabel(s.me, orderId, { format: "thermal-10x10" }, QUICK)).toEqual({ url: FILE });
    expect(sent.map((r) => [r.method, r.path, r.body])).toEqual([
      ["POST", "/label-generation", { orderId: "261113IBBQ4K", courier: "JNE", format: "thermal-10x10" }],
      ["GET", `/label-generation/${GENERATION}`, undefined],
      ["GET", `/label-generation/${GENERATION}`, undefined],
    ]);
    expect(await ship(orderId)).toEqual(before);
    for (const table of ["audit_log", "job", "shipment_status_event", "rate_limit"]) expect(JSON.stringify(await admin.execute(sql.raw(`select * from ${table}`))), table).not.toMatch(/X-Goog|label-order|6af6e184/);
  });

  it("a label that takes longer keeps its id: the next click only reads it, uses no Print action, and silence means not ready yet", async () => {
    const { s, orderId } = await bookedParcel("t162-label-slow");
    const sibling = await codOrder(s);
    await book(s.me, sibling, [created({ ORDER_ID: "261113SIBLING", cnote_no: "JJ6000001777" })]);
    const first = script([label("PENDING"), label("PROCESSING")]);
    const waiting = (await printCourierLabel(s.me, orderId, {}, QUICK)) as { generationId: string };
    expect(waiting.generationId).toMatch(new RegExp(`^${GENERATION}\\.[a-f0-9]{32}$`));
    expect(first.filter((r) => r.method === "POST")).toHaveLength(1);
    for (const answer of ["timeout", refused(503, "Service unavailable"), refused(429, "Too many requests")] as Answer[]) {
      script([answer]);
      expect(await printCourierLabel(s.me, orderId, waiting, QUICK)).toEqual(waiting);
    }
    const again = script([READY]);
    expect(await printCourierLabel(s.me, orderId, waiting, QUICK)).toEqual({ url: FILE });
    expect(again.map((r) => r.method)).toEqual(["GET"]);
    expect(await printed(s.storeId)).toBe(1);
    // The id belongs to this order: not a bare provider id, not a changed one, and not for another order of the store.
    const silent = script([READY]);
    for (const [id, generationId] of [[orderId, "../order"], [orderId, GENERATION], [orderId, `${GENERATION}.${"0".repeat(32)}`], [sibling, waiting.generationId]] as const) await expect(printCourierLabel(s.me, id, { generationId }, QUICK)).rejects.toThrow("Label ini tidak dikenal");
    expect(silent).toEqual([]);
  });

  it("every refusal is a sentence the seller can act on, without the key or the address of the file", async () => {
    const { s, orderId } = await bookedParcel("t162-label-refused");
    for (const [answers, sentence] of [
      [[NOT_ALLOWED], /^label_key_refused: .*kunci sudah tidak aktif atau alamat IP server/],
      [[refused(403, "Order does not belong to this account")], /^label_order_unknown: .*kunci toko sudah diganti/],
      [[refused(404, "Order not found")], /^label_order_unknown: /],
      [[label("PENDING"), refused(404, "Data not found")], /^label_order_unknown: /],
      [[refused(429, "Print limit exceeded: maximum 8 Print actions per minute...")], /^rate_limited: .*8 label per menit.*Tunggu satu menit/],
      [[refused(400, "Invalid format")], /^label_refused: .*"Invalid format"/],
      [["timeout"], /^label_unanswered: .*Coba lagi sebentar lagi/],
      [[label("PENDING"), label("FAILED", { errorMessage: `Order is not paid /api/public/${KEY}-t162-label-refused/x` })], /^label_failed: .*"Order is not paid/],
      [[label("PENDING"), label("COMPLETED")], /^label_unreadable: /],
      [[label("PENDING"), label("COMPLETED", { downloadUrl: FILE.replace("https:", "http:") })], /^label_unreadable: /],
      [[{ body: { success: true, data: { status: "PENDING", downloadUrl: FILE } } }], /^label_unreadable: /],
    ] as [Answer[], RegExp][]) {
      await admin.execute(sql`delete from rate_limit`);
      script(answers);
      const err = (await failure(printCourierLabel(s.me, orderId, {}, QUICK))) as Error & { code: string };
      expect(`${err.code}: ${err.message}`).toMatch(sentence);
      expect(JSON.stringify([err, err.message, err.stack, err.cause])).not.toMatch(new RegExp(`${KEY}|X-Goog|storage\\.googleapis`));
    }
  });

  it("the ninth request of a minute stops here, before the provider; a label already asked for can still be opened", async () => {
    const { s, orderId } = await bookedParcel("t162-label-limit");
    // This window and the next one, so the test cannot fall on the edge between two minutes.
    for (const n of [0, 1]) await admin.execute(sql`insert into rate_limit (key, window_start, count) values (${`label:store:${s.storeId}`}, to_timestamp((floor(extract(epoch from now()) / 60) + ${n}) * 60), ${LABEL_LIMIT.limit})`);
    await admin.execute(sql`update rate_limit set count = count - 1`);
    script([label("PENDING"), label("PENDING")]);
    const waiting = await printCourierLabel(s.me, orderId, {}, QUICK);
    const sent = script([READY]);
    expect(await refusal(printCourierLabel(s.me, orderId, {}, QUICK))).toMatch(/^rate_limited: Akun kurir membatasi cetak label: 8 per menit\. Coba lagi dalam \d+ detik\.$/);
    expect(sent).toEqual([]);
    expect(await printCourierLabel(s.me, orderId, waiting, QUICK)).toEqual({ url: FILE });
  });

  it("only for this store's parcel on its own account, with a waybill, on its way, whose buyer data is there; nothing is sent otherwise", async () => {
    const { s, orderId } = await bookedParcel("t162-label-a");
    const other = await bookedParcel("t162-label-b");
    const [waiting, gone, none] = [await codOrder(s), await codOrder(s), await codOrder(s)];
    await book(s.me, waiting, [created({ ORDER_ID: "261113WAITING", cnote_no: "" })]);
    await book(s.me, gone, [created({ ORDER_ID: "261113GONE", cnote_no: "JJ6000001912" })]);
    const legacy = await makeStore("t162-label-p");
    const platformParcel = await platformOrder(legacy);
    await book(legacy.owner, platformParcel, [created({ ORDER_ID: "261113PLATFORM", cnote_no: "JJ6000001913" })]);
    expect(await ship(platformParcel)).toMatchObject({ status: "booked", trackingNumber: "JJ6000001913" });
    await redactOrders(s.owner, { orderIds: [gone], override: true, reason: "Permintaan pembeli lewat WhatsApp" });
    const sent = script([label("PENDING"), READY]);
    const ask = (scope: SellerScope, id: number) => refusal(printCourierLabel(scope, id, {}, QUICK));
    expect(await ask(other.s.me, orderId)).toBe("not_found: Pesanan tidak ditemukan.");
    // The same on a role that row-level security does not bind: the store filter of the query holds on its own.
    expect(await ask({ ...other.s.me, exec: platform }, orderId)).toBe("not_found: Pesanan tidak ditemukan.");
    expect(await ask({ ...s.me, role: "viewer" as never }, orderId)).toMatch(/^forbidden/);
    expect(await ask(s.me, gone)).toBe("redacted: Data pembeli pesanan ini sudah dihapus.");
    for (const [scope, id] of [[s.me, waiting], [s.me, none], [legacy.owner, platformParcel]] as const) expect(await ask(scope, id), String(id)).toMatch(/^no_label: /);
    await platform.update(shipment).set({ status: "cancelled" }).where(eq(shipment.orderId, orderId));
    expect(await ask(s.me, orderId)).toMatch(/^no_label: /);
    expect(sent).toEqual([]);
    expect(await printed(s.storeId)).toBe(0);
    await platform.update(shipment).set({ status: "booked" }).where(eq(shipment.orderId, orderId));
    expect(await ask({ ...s.me, role: "staff" }, orderId)).toBe("ok"); // who packs may print
    expect(sent.map((r) => r.method)).toEqual(["POST", "GET"]);
  });
});
