import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { membership, order, shipment } from "../src/schema.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { startOfJakartaDay } from "../src/seller/commerce/dashboard.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { applyProviderTransition, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { SHIP_QUEUE_PAGE_SIZE, SHIP_QUEUE_STATE_LABEL, SHIP_QUEUE_STATES, shipQueue } from "../src/seller/commerce/ship-queue.ts";
import { BATCH_MAX, orderFulfilment, packingSlips } from "../src/shipping/batch.ts";
import { ASK_FIRST, bookShipment, setBookingAdapter, type BookingAdapter } from "../src/shipping/fulfillment.ts";
import { MengantarError } from "../src/shipping/mengantar/client.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-169: bulk shipping work-queue read service (needs_booking, booking, awaiting_pickup, problem).

type OwnStore = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope };

let seq = 0;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const at = (orderId: number, when: Date) => platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
const runWorker = () => runOnce(platform, { workerId: "t169", batch: 50 });

async function ownStore(slug: string): Promise<OwnStore> {
  const s = await makeStore(slug, { stock: 200 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T169-${slug}-0123456789abcdef`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, {
    couriers: [
      { courierCode: "JNE", enabled: true, codEnabled: true },
      { courierCode: "SiCepat", enabled: true, codEnabled: false },
    ],
  });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  return { ...s, me };
}

async function submitOwn(s: OwnStore, opts: { qty?: number; paymentMethod?: "cod" | "bank_transfer"; courier?: string; confirm?: boolean } = {}) {
  const qty = opts.qty ?? 1;
  const paymentMethod = opts.paymentMethod ?? "cod";
  const courier = opts.courier ?? "JNE";
  const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: qty, weightGrams: 1000 }], subtotal: 100_000 * qty });
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: qty }, "add");
  const { orderId } = await placeOrder(
    db,
    cartId,
    buyer({
      paymentMethod,
      courier,
      shippingQuote: formatShippingQuote(quote.options),
      buyerPhone: `0815${String(++seq).padStart(8, "0")}`,
    }),
    fakeProviders,
  );
  if (opts.confirm !== false) {
    if (paymentMethod === "cod") await transitionOrder(s.owner, orderId, "confirm");
    else await confirmBankTransfer(s.me, { orderId, reason: "mutasi BCA cocok" });
  }
  return orderId;
}

function scripted(fail: (orderId: number) => unknown = () => undefined) {
  const a: BookingAdapter = {
    async createOrder(input) {
      const err = fail(input.orderId);
      if (err) throw err;
      return { providerOrderId: `MGT-${input.orderId}`, providerBatchId: null, trackingNumber: `RESI-${input.orderId}`, paid: true, providerStatus: "PENDING PICKUP" };
    },
    pickupTime: async () => "TIME-1",
    async payUnpaid() {},
    async cancelOrder() {},
    track: async () => ({ trackingNumber: null, providerStatus: "PENDING PICKUP", paid: true, history: [] }),
  };
  setBookingAdapter(a);
}

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => {
  setProviderCheckTransport(null);
  setBookingAdapter(null);
});

describe("T-169 shipQueue", () => {
  it("a parcel sent with an own waybill after its booking failed leaves the queue; one whose booking may still exist at the courier stays", async () => {
    const s = await ownStore("t169-own");
    scripted(() => new MengantarError("http", "Mengantar: alamat tidak valid", 400));
    const id = await submitOwn(s);
    await bookShipment(s.me, id, { pickupType: "drop_off" });
    await runWorker();
    const problems = async () => (await shipQueue(s.me, { state: "problem" })).rows.map((r) => r.orderId);
    expect(await problems()).toEqual([id]);
    await platform.update(order).set({ status: "shipped", trackingNumber: `HAND-${id}` }).where(eq(order.id, id));
    expect([await problems(), (await shipQueue(s.me)).counts.all]).toEqual([[], 0]);
    await platform.update(shipment).set({ lastError: `Hasilnya belum pasti, ${ASK_FIRST}.` }).where(eq(shipment.orderId, id));
    expect(await problems()).toEqual([id]);
    await platform.update(shipment).set({ status: "awaiting_balance", providerOrderId: "MGT-1", bookedAt: new Date(), lastError: null }).where(eq(shipment.orderId, id));
    expect(await problems()).toEqual([id]);
  });

  it("classifies the queue states, counts them in one query, reuses orderFulfilment, matches packingSlips COD amount, keeps test orders, and excludes redacted/digital/in-transit/closed orders", async () => {
    const s = await ownStore("t169-states");
    const errors: Record<number, unknown> = {};
    scripted((id) => errors[id]);

    expect(SHIP_QUEUE_PAGE_SIZE).toBe(BATCH_MAX);
    expect(SHIP_QUEUE_STATES).toEqual(["needs_booking", "booking", "awaiting_pickup", "problem", "returning", "stuck"]);
    for (const st of SHIP_QUEUE_STATES) expect(SHIP_QUEUE_STATE_LABEL[st].length).toBeGreaterThan(0);

    // 1. needs_booking: fresh confirmed COD with qty 3 (3 kg).
    const needsFresh = await submitOwn(s, { qty: 3 });
    // 2. needs_booking: previously booked then released by provider (`cancelled` shipment, order back to `processing`).
    const needsReleased = await submitOwn(s);
    await bookShipment(s.me, needsReleased, { pickupType: "drop_off" });
    await runWorker();
    await withStore(platform, s.storeId, async (tx) => {
      await tx.update(shipment).set({ status: "cancelled" }).where(eq(shipment.orderId, needsReleased));
      await applyProviderTransition(tx, s.storeId, needsReleased, "released", { source: "provider", note: "paket dibatalkan di kurir" });
    });
    // 3. awaiting_pickup: booked and waiting for courier pickup.
    const pickup = await submitOwn(s);
    await bookShipment(s.me, pickup, { pickupType: "drop_off" });
    await runWorker();
    // 4. problem (failed): provider refused booking.
    const failed = await submitOwn(s);
    errors[failed] = new MengantarError("http", "Mengantar: alamat tidak valid", 400);
    await bookShipment(s.me, failed, { pickupType: "drop_off" });
    await runWorker();
    // 5. problem (unknown): uncertain write outcome.
    const unknown = await submitOwn(s);
    errors[unknown] = new Error("socket closed");
    await bookShipment(s.me, unknown, { pickupType: "drop_off" });
    await runWorker();

    // Excluded orders:
    // a. Unconfirmed COD (awaiting_confirmation)
    await submitOwn(s, { confirm: false });
    // b. Manually shipped without a shipment row
    const manualShip = await submitOwn(s);
    await transitionOrder(s.owner, manualShip, "process");
    await transitionOrder(s.owner, manualShip, "ship", { trackingNumber: "MANUAL-1" });
    // c. Already in_transit (picked up by courier)
    const transit = await submitOwn(s);
    await bookShipment(s.me, transit, { pickupType: "drop_off" });
    await runWorker();
    await platform.update(shipment).set({ status: "in_transit" }).where(eq(shipment.orderId, transit));
    // d. Delivered (completed)
    const done = await submitOwn(s);
    await bookShipment(s.me, done, { pickupType: "drop_off" });
    await runWorker();
    await deliver(s.storeId, done);
    // 6. booking: queued AFTER the last worker run so its shipment stays in `queued`.
    const queued = await submitOwn(s);
    await bookShipment(s.me, queued, { pickupType: "drop_off" });
    // e. Redacted open order (erased buyer must never enter shipping queue)
    const redacted = await submitOwn(s);
    await redactOrders(s.owner, { orderIds: [redacted], override: true, reason: "permintaan hapus data pembeli" });
    // f. Digital-only order (no physical parcel)
    const digitalPid = await createProduct(s.owner, {
      title: "Ebook Panduan",
      kind: "digital",
      status: "draft",
      variant: { title: "PDF", price: 50_000, stock: 0, trackStock: false },
    });
    await addAccessLink(s.owner, digitalPid, { label: "Unduh PDF", url: "https://example.com/ebook.pdf" });
    const [digVar] = await platform.query.variant.findMany({ where: (v, { eq }) => eq(v.productId, digitalPid) });
    await admin.execute(sql`update product set status = 'active' where id = ${digitalPid}`);
    const digCart = await setCartLine(s.sf, undefined, { variantId: digVar!.id, quantity: 1 }, "add");
    const { orderId: digitalOrder } = await placeOrder(
      db,
      digCart,
      buyer({
        paymentMethod: "bank_transfer",
        buyerEmail: "pembeli.digital@example.com",
        buyerPhone: `0815${String(++seq).padStart(8, "0")}`,
        shippingAddress: undefined,
        destinationAreaId: undefined,
        destinationAreaLabel: undefined,
        courier: undefined,
      }),
      fakeProviders,
    );
    await confirmBankTransfer(s.me, { orderId: digitalOrder, reason: "mutasi digital cocok" });

    const all = await shipQueue(s.me);
    expect(all.counts).toEqual({
      all: 6,
      needs_booking: 2,
      booking: 1,
      awaiting_pickup: 1,
      problem: 2,
      returning: 0,
      stuck: 0,
    });
    expect(all.total).toBe(6);
    expect(all.rows.map((r) => r.orderId).sort((a, b) => a - b)).toEqual(
      [needsFresh, needsReleased, pickup, failed, unknown, queued].sort((a, b) => a - b),
    );

    // Every row's fulfilment fields agree with `orderFulfilment` (reused, not duplicated).
    const fulf = await orderFulfilment(s.me, all.rows.map((r) => r.orderId));
    for (const r of all.rows) {
      const f = fulf.get(r.orderId)!;
      expect({ selectable: r.selectable, ownAccount: r.ownAccount, shipmentStatus: r.shipmentStatus, trackingNumber: r.trackingNumber, reason: r.reason, handOverCourier: r.handOverCourier, hasNote: r.hasNote }).toEqual(f);
      expect(r.testOrder).toBe(true); // sandbox orders stay visible in the work queue
      expect("labelPrinted" in r).toBe(false); // label print state is not tracked by Bukalaris
    }

    // COD amount matches `packingSlips`, itemCount & weightKg match multi-unit physical order.
    const byId = new Map(all.rows.map((r) => [r.orderId, r]));
    const { slips } = await packingSlips(s.me, [needsFresh, pickup]);
    const slipById = new Map(slips.map((x) => [x.orderId, x]));
    expect(byId.get(needsFresh)).toMatchObject({
      queueState: "needs_booking",
      itemCount: 3,
      weightKg: 3,
      codAmountIdr: slipById.get(needsFresh)!.codAmountIdr,
      trackingNumber: null,
    });
    expect(byId.get(needsReleased)).toMatchObject({ queueState: "needs_booking", shipmentStatus: "cancelled" });
    expect(byId.get(pickup)).toMatchObject({
      queueState: "awaiting_pickup",
      trackingNumber: `RESI-${pickup}`,
      codAmountIdr: slipById.get(pickup)!.codAmountIdr,
    });
    expect(byId.get(pickup)!.bookedAt).toBeInstanceOf(Date);
    expect(byId.get(queued)).toMatchObject({ queueState: "booking", shipmentStatus: "queued" });
    expect(byId.get(failed)).toMatchObject({ queueState: "problem", shipmentStatus: "failed" });
    expect(byId.get(failed)!.lastError).toBeTruthy();
    expect(byId.get(unknown)).toMatchObject({ queueState: "problem", shipmentStatus: "unknown" });

    // Filtering by each state returns exact rows while keeping full tab counts.
    for (const st of SHIP_QUEUE_STATES) {
      const filtered = await shipQueue(s.me, { state: st });
      expect(filtered.counts).toEqual(all.counts);
      expect(filtered.total).toBe(all.counts[st]);
      expect(filtered.rows.every((r) => r.queueState === st)).toBe(true);
    }
  });

  it("a parcel in trouble says what the courier reported and since when; the problem tab starts with the longest wait, an unknown time last", async () => {
    const s = await ownStore("t169-problem");
    const errors: Record<number, unknown> = {};
    scripted((id) => errors[id]);
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) ids.push(await submitOwn(s));
    const [noTime, undelivered, pickup, raw, free, failed] = ids as [number, number, number, number, number, number];
    errors[failed] = new MengantarError("http", "Mengantar: alamat tidak valid", 400);
    for (const id of ids) await bookShipment(s.me, id, { pickupType: "drop_off" });
    await runWorker();
    const t = (hour: number) => new Date(Date.UTC(2026, 11, 20, hour));
    const report = (id: number, providerStatus: string, providerStatusAt: Date | null) => platform.update(shipment).set({ status: "problem", providerStatus, providerStatusAt }).where(eq(shipment.orderId, id));
    await report(noTime, "UNDELIVERED", null);
    await report(undelivered, "UNDELIVERED", t(5));
    await report(pickup, "PICKUP FAILED", t(3));
    await report(raw, "ON HOLD", t(4));
    await report(free, "Diterima oleh Budi", t(6));
    // A failed booking keeps its own words, also when an older report left a time behind.
    await platform.update(shipment).set({ providerStatus: "UNDELIVERED", providerStatusAt: t(1) }).where(eq(shipment.orderId, failed));

    const { rows } = await shipQueue(s.me, { state: "problem" });
    expect(rows.map((r) => [r.orderId, r.shipmentStatus, r.courierProblem, r.courierProblemAt])).toEqual([
      [pickup, "problem", "Pickup gagal", t(3)],
      [raw, "problem", "ON HOLD", t(4)],
      [undelivered, "problem", "Gagal diantar, kurir akan mencoba lagi", t(5)],
      [free, "problem", null, t(6)], // free text can name the receiver: never shown
      [noTime, "problem", "Gagal diantar, kurir akan mencoba lagi", null],
      [failed, "failed", null, null],
    ]);
    // Typed text narrows the rows and the tab counts alike.
    const one = await shipQueue(s.me, { q: `#${raw}` });
    expect([one.rows.map((r) => r.orderId), one.counts.all, one.counts.problem]).toEqual([[raw], 1, 1]);
    expect((await shipQueue(s.me, { q: "tidak ada" })).counts.all).toBe(0);
    // The whole queue keeps its own order: the oldest order first.
    expect((await shipQueue(s.me)).rows.map((r) => r.orderId)).toEqual(ids);
  });

  it("filters by courier, orders FIFO across WIB midnight, and paginates by BATCH_MAX (20)", async () => {
    const s = await ownStore("t169-page");
    const today = startOfJakartaDay(new Date());

    // 2 SiCepat prepaid orders around WIB midnight + 20 JNE COD orders -> 22 total.
    const s1 = await submitOwn(s, { paymentMethod: "bank_transfer", courier: "SiCepat" });
    const s2 = await submitOwn(s, { paymentMethod: "bank_transfer", courier: "SiCepat" });
    await at(s1, new Date(today.getTime() - 1)); // 23:59:59.999 WIB yesterday
    await at(s2, today); // 00:00:00.000 WIB today

    for (let i = 0; i < 20; i++) {
      if (i % 5 === 0) await admin.execute(sql`truncate rate_limit`);
      const id = await submitOwn(s, { paymentMethod: "cod", courier: "JNE" });
      await at(id, new Date(today.getTime() + (i + 1) * 1_000));
    }

    const p1 = await shipQueue(s.me, { page: 1 });
    const p2 = await shipQueue(s.me, { page: 2 });
    expect([p1.rows.length, p1.total, p1.pageSize, p1.totalPages]).toEqual([20, 22, 20, 2]);
    expect([p2.rows.length, p2.total]).toEqual([2, 22]);
    // FIFO across WIB midnight: s1 (23:59:59.999 WIB) comes before s2 (00:00:00 WIB).
    expect(p1.rows[0]!.orderId).toBe(s1);
    expect(p1.rows[1]!.orderId).toBe(s2);
    expect(p1.couriers).toEqual([
      { code: "JNE", label: "JNE Express", count: 20 },
      { code: "SiCepat", label: "SiCepat Ekspres", count: 2 },
    ]);

    // Filter by courier SiCepat: prepaid orders have codAmountIdr = 0.
    const onlySicepat = await shipQueue(s.me, { courier: "SiCepat" });
    expect(onlySicepat.total).toBe(2);
    expect(onlySicepat.counts).toEqual({ all: 2, needs_booking: 2, booking: 0, awaiting_pickup: 0, problem: 0, returning: 0, stuck: 0 });
    expect(onlySicepat.rows.map((r) => [r.orderId, r.codAmountIdr])).toEqual([[s1, 0], [s2, 0]]);
  });

  it("handles empty store, two-store isolation (RLS and explicit store filter), and staff/owner orders.read capability", async () => {
    const a = await makeStore("t169-iso-a");
    const b = await ownStore("t169-iso-b");

    // Empty store A.
    expect(await shipQueue(a.owner)).toEqual({
      rows: [],
      counts: { all: 0, needs_booking: 0, booking: 0, awaiting_pickup: 0, problem: 0, returning: 0, stuck: 0 },
      oldest: { returning: null, stuck: null },
      couriers: [],
      total: 0,
      page: 1,
      pageSize: BATCH_MAX,
      totalPages: 0,
    });

    await submitOwn(b);

    // Store A sees nothing under RLS (`db`) or under `platform` (explicit storeId filter).
    expect((await shipQueue(a.owner)).total).toBe(0);
    expect((await shipQueue({ ...a.owner, exec: platform })).total).toBe(0);
    expect((await shipQueue({ ...a.owner, exec: platform })).counts.all).toBe(0);

    // Staff has `orders.read` (including while billing is read-only).
    const staffId = await makeUser("t169-staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    const staffB = await seller(staffId, b.storeId);
    expect((await shipQueue(staffB)).total).toBe(1);
    expect((await shipQueue({ ...staffB, billing: { ...staffB.billing, writable: false } })).total).toBe(1);

    // Unauthorized role is denied before DB.
    expect(await code(shipQueue({ ...b.owner, role: "viewer" as never }))).toBe("forbidden");
  });
});
