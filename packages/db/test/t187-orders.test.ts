import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyProviderTransition, codRisks, getOrder, listOrders, orderNeighbours, orderStatusCounts, transitionOrder } from "../src/seller/commerce/orders.ts";
import { correctRecipient, correctWaybill } from "../src/seller/commerce/order-corrections.ts";
import { chatOrderDraft, chatOrderFrom, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { listCustomers } from "../src/seller/commerce/customers.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { updateProduct } from "../src/seller/commerce/catalog.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { ORDER_LIST_MAX, pastedNumbers } from "../src/seller/commerce/search.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, membership, order, orderStatusHistory, shipment, variant } from "../src/schema.ts";
import { bookShipment } from "../src/shipping/fulfillment.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-187 and T-190, orders: risk marks, proofs first, corrections before booking, a repeat order, a pasted list.

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
let phones = 0;
const freshPhone = () => `0815${String(++phones).padStart(8, "0")}`;
async function place(s: Store, over: Record<string, unknown> = {}, variantId = s.variantId) {
  const cartId = await setCartLine(s.sf, undefined, { variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ buyerPhone: freshPhone(), ...over }))).orderId;
}
const ids = async (scope: SellerScope, opts: Parameters<typeof listOrders>[1]) => (await listOrders(scope, opts)).orders.map((o) => o.id);
const rowOf = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!;
const audits = (id: number, action: string) => platform.select().from(auditLog).where(and(eq(auditLog.subjectId, String(id)), eq(auditLog.action, action)));
const fixed = { buyerName: "Budi Santosa", buyerPhone: "081298765432", shippingAddress: "Jl. Merdeka No. 12 RT 03, Bandung 40111" };
async function shipByHand(s: Store, id: number, trackingNumber: string) {
  await transitionOrder(s.owner, id, "confirm");
  await transitionOrder(s.owner, id, "process");
  await transitionOrder(s.owner, id, "ship", { trackingNumber });
}
async function staffOf(s: Store) {
  const id = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return seller(id, s.storeId);
}

describe("COD risk", () => {
  it("counts returned parcels of the phone in this store only, for a whole page at once, and only while the order waits", async () => {
    const a = await makeStore("toko-a", { stock: 50 }), b = await makeStore("toko-b", { stock: 50 });
    const returned = await place(a, { buyerPhone: "081299990000" });
    await shipByHand(a, returned, "RESI-R1");
    await withStore(platform, a.storeId, (tx) => applyProviderTransition(tx, a.storeId, returned, "returned", { source: "provider" }));
    const risky = await place(a, { buyerPhone: "+6281299990000" }), twin = await place(a, { buyerPhone: "6281299990000" }), clean = await place(a);
    const elsewhere = await place(b, { buyerPhone: "081299990000" });
    const risks = await codRisks(a.owner, [returned, risky, twin, clean, elsewhere]);
    expect([...risks.keys()].sort((x, y) => x - y)).toEqual([risky, twin, clean]); // neither the closed order nor another store's
    expect(risks.get(risky)!.map((r) => r.code)).toEqual(["repeat_returned", "repeat_unconfirmed"]);
    expect(risks.get(clean)).toEqual([]);
    expect((await getOrder(a.owner, risky))!.risk).toEqual(risks.get(risky)); // the row and the order say the same
    expect((await getOrder(b.owner, elsewhere))!.risk).toEqual([]);

    // The link behind "pesanan lain" opens exactly the orders it counted.
    const same = { status: ["awaiting_confirmation", "on_hold"], sameBuyer: risky };
    expect(await ids(a.owner, same)).toEqual([twin]);
    const counts = await orderStatusCounts(a.owner, { sameBuyer: risky });
    expect([counts.awaiting_confirmation, counts.returned]).toEqual([1, 1]);
    expect(await ids(b.owner, { sameBuyer: risky })).toEqual([]); // another store's order id selects nothing
    await transitionOrder(a.owner, risky, "confirm");
    expect((await codRisks(a.owner, [risky])).size).toBe(0);
  });
});

/** A store on its own courier account with a bank account. */
async function ownStore(slug: string) {
  const s = await makeStore(slug, { stock: 50 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T187-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  return { ...s, me, shippingQuote: formatShippingQuote(quote.options) };
}
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

describe("Bukti masuk", () => {
  it("unpaid transfers with a proof stand first over every page and in the neighbours, and are the rows of the filter", async () => {
    const s = await ownStore("bukti");
    const at = (n: number) => o[n]!;
    const o: number[] = [];
    for (let i = 0; i < 5; i++) o.push(await place(s, { paymentMethod: "bank_transfer", shippingQuote: s.shippingQuote }));
    for (const id of [at(0), at(2)]) await uploadPaymentProof(db, { storeId: s.storeId, orderId: id }, [PNG], async () => {});
    const unpaid = { status: "awaiting_payment" } as const;
    const expected = [at(2), at(0), at(4), at(3), at(1)];
    const seen: number[] = [];
    for (let cursor: number | undefined; ;) {
      const page = await listOrders(s.me, { ...unpaid, limit: 1, cursor });
      seen.push(...page.orders.map((r) => r.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(expected);
    expect(await ids(s.me, { ...unpaid, sort: "oldest" })).toEqual([at(0), at(2), at(1), at(3), at(4)]);
    for (const [i, id] of expected.entries()) expect(await orderNeighbours(s.me, id, unpaid)).toEqual({ previous: expected[i - 1] ?? null, next: expected[i + 1] ?? null });
    expect(await ids(s.me, { status: [] })).toEqual([...o].reverse()); // every other list keeps its order

    expect(await ids(s.me, { bukti: true })).toEqual([at(2), at(0)]);
    expect((await orderStatusCounts(s.me, { bukti: true })).awaiting_payment).toBe(2);
    // Decided: no longer waiting, and the next one to check follows.
    await confirmBankTransfer(s.me, { orderId: at(2), reason: "Dana masuk di mutasi" });
    expect(await ids(s.me, { bukti: true })).toEqual([at(0)]);
    await uploadPaymentProof(db, { storeId: s.storeId, orderId: at(1) }, [PNG], async () => {});
    const [proof] = (await admin.execute(sql`select id from payment_proof where order_id = ${at(1)}`)) as unknown as { id: string }[];
    await confirmBankTransfer(s.me, { orderId: at(1), reason: "Dana masuk di mutasi", proofId: proof!.id });
    expect(await orderNeighbours(s.me, at(1), unpaid)).toEqual({ previous: null, next: at(0) });
  });
});

describe("Ubah data penerima", () => {
  it("changes name, phone and street by the checkout's rules, nothing else, and the records hold no value", async () => {
    const s = await makeStore("toko-a");
    const id = await place(s);
    const before = await rowOf(id);
    expect(await code(correctRecipient(s.owner, id, { ...fixed, buyerPhone: "0812-345" }))).toBe("ZodError");
    expect(await code(correctRecipient(s.owner, id, { ...fixed, destinationAreaId: DESTINATION.destinationAreaId }))).toBe("ZodError");
    await correctRecipient(await staffOf(s), id, { ...fixed, buyerName: `  ${fixed.buyerName} ` });
    const { updatedAt: _u, ...after } = await rowOf(id);
    const { updatedAt: _v, ...old } = before;
    expect(after).toEqual({ ...old, ...fixed });
    const [entry, ...more] = await audits(id, "order.recipient.correct");
    expect([entry!.storeId, entry!.reason, more.length]).toEqual([s.storeId, "fields:buyerName,buyerPhone,shippingAddress", 0]);
    const notes = JSON.stringify([entry, await platform.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id))]);
    for (const value of [...Object.values(fixed), before.buyerPhone, before.shippingAddress!]) expect(notes).not.toContain(value);
    await correctRecipient(s.owner, id, fixed); // the same values again leave no record
    expect(await audits(id, "order.recipient.correct")).toHaveLength(1);
  });

  it("is refused for another store, once booked, shipped, closed or erased; open again after a cancelled booking or a proven refusal", async () => {
    const a = await makeStore("toko-a", { stock: 50 }), b = await makeStore("toko-b");
    const id = await place(a);
    expect(await code(correctRecipient(b.owner, id, fixed))).toBe("not_found");
    await transitionOrder(a.owner, id, "confirm");
    const booking = (status: typeof shipment.$inferInsert.status, over: Partial<typeof shipment.$inferInsert> = {}) =>
      platform.insert(shipment).values({ storeId: a.storeId, orderId: id, requestedBy: a.ownerId, courierCode: "JNE", originAreaId: "a", destinationAreaId: "b", weightKg: 1, status, ...over })
        .onConflictDoUpdate({ target: [shipment.storeId, shipment.orderId], set: { status, providerOrderId: null, lastError: null, ...over } });
    const held = { providerOrderId: "MGT-1" };
    for (const [status, over] of [["queued", {}], ["booking", {}], ["unknown", {}], ["unknown", held], ["awaiting_account", {}], ["awaiting_balance", held], ["booked", held], ["in_transit", held], ["problem", held], ["failed", held], ["failed", { lastError: "Hubungi Bukalaris sebelum mencoba lagi" }]] as const) {
      await booking(status, over);
      expect([status, await code(correctRecipient(a.owner, id, fixed))]).toEqual([status, "recipient_closed"]);
    }
    await booking("failed", { lastError: "Penyedia menolak" });
    expect(await code(correctRecipient(a.owner, id, fixed))).toBe("ok");
    await booking("cancelled", held);
    expect(await code(correctRecipient(a.owner, id, { ...fixed, buyerName: "Budi" }))).toBe("ok");

    const shipped = await place(a), rejected = await place(a), erased = await place(a);
    await shipByHand(a, shipped, "RESI-1");
    await transitionOrder(a.owner, rejected, "reject", { reason: "Pesanan ganda" });
    await redactOrders(a.owner, { orderIds: [erased], override: true, reason: "Permintaan pembeli" });
    for (const closed of [shipped, rejected, erased]) expect(await code(correctRecipient(a.owner, closed, fixed))).toBe("recipient_closed");
    expect((await rowOf(erased)).buyerName).not.toBe(fixed.buyerName);
  });

  it("waits for a booking that is being made and is then refused", async () => {
    const s = await makeStore("toko-a");
    const id = await place(s, { paymentMethod: "manual_transfer", buyerEmail: "budi@example.com" });
    await transitionOrder(s.owner, id, "pay");
    let release!: () => void, holding!: () => void;
    const go = new Promise<void>((r) => (release = r)), held = new Promise<void>((r) => (holding = r));
    const booking = db.transaction(async (tx) => {
      await bookShipment({ ...s.owner, exec: tx }, id);
      holding();
      await go;
    });
    await held;
    const correction = code(correctRecipient(s.owner, id, fixed));
    try {
      await vi.waitFor(async () => {
        const [w] = (await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%for update%' and query like '%buyer_name%'`)) as unknown as { n: number }[];
        expect(w!.n).toBe(1);
      }, { timeout: 5_000, interval: 20 });
    } finally {
      release();
      await booking;
    }
    expect(await correction).toBe("recipient_closed");
    expect((await rowOf(id)).buyerName).toBe("Budi Santoso");
  });
});

describe("Ubah resi", () => {
  it("only on a shipped order without a courier booking, in the own store, with a record", async () => {
    const a = await makeStore("toko-a", { stock: 50 }), b = await makeStore("toko-b");
    const id = await place(a);
    const next = { trackingNumber: "JNE-BENAR-1" };
    expect(await code(correctWaybill(a.owner, id, next))).toBe("waybill_closed");
    await shipByHand(a, id, "JNE-SALAH-1");
    expect(await code(correctWaybill(b.owner, id, next))).toBe("not_found");
    expect(await code(correctWaybill(a.owner, id, { trackingNumber: "1" }))).toBe("ZodError");
    await correctWaybill(a.owner, id, next);
    expect(await rowOf(id)).toMatchObject({ status: "shipped", trackingNumber: "JNE-BENAR-1" });
    expect(await audits(id, "order.waybill.correct")).toHaveLength(1);
    await platform.insert(shipment).values({ storeId: a.storeId, orderId: id, requestedBy: a.ownerId, courierCode: "JNE", originAreaId: "a", destinationAreaId: "b", weightKg: 1, status: "in_transit", providerOrderId: "MGT-1", paid: true, trackingNumber: "JNE-KURIR" });
    expect(await code(correctWaybill(a.owner, id, { trackingNumber: "JNE-LAIN" }))).toBe("waybill_closed");
    expect((await rowOf(id)).trackingNumber).toBe("JNE-BENAR-1");
  });

  it("a booking that ended does not close it, and its waybill is not taken", async () => {
    const s = await makeStore("toko-a", { stock: 50 });
    const id = await place(s);
    await shipByHand(s, id, "JNE-SALAH-1");
    await platform.insert(shipment).values({ storeId: s.storeId, orderId: id, requestedBy: s.ownerId, courierCode: "JNE", originAreaId: "a", destinationAreaId: "b", weightKg: 1, status: "cancelled", providerOrderId: "MGT-1", paid: true, trackingNumber: "JNE-KURIR" });
    expect(await code(correctWaybill(s.owner, id, { trackingNumber: "JNE-KURIR" }))).toBe("validation");
    await correctWaybill(s.owner, id, { trackingNumber: "JNE-BENAR-1" });
    expect((await rowOf(id)).trackingNumber).toBe("JNE-BENAR-1");
  });
});

describe("Pesan lagi", () => {
  it("gives the recipient and the items still for sale at today's price, names the rest, and stays in the store", async () => {
    const a = await makeStore("toko-a", { price: 100_000 }), b = await makeStore("toko-b");
    const gone = await addVariant(a.owner, a.productId, { title: "XL", price: 90_000, stock: 1, weightGrams: 500 });
    const { paymentChannel: _p, ...details } = buyer({ buyerPhone: freshPhone(), buyerEmail: "budi@example.com" });
    const { orderId } = await placeChatOrder(a.owner, { ...details, idempotencyKey: randomUUID(), items: [{ variantId: a.variantId, quantity: 2 }, { variantId: gone, quantity: 1 }] });
    await platform.update(variant).set({ price: 120_000 }).where(eq(variant.id, a.variantId));
    const from = (await chatOrderFrom(a.owner, orderId))!;
    expect(from).toEqual({
      recipient: { buyerName: details.buyerName, buyerPhone: details.buyerPhone, buyerEmail: "budi@example.com", shippingAddress: details.shippingAddress },
      area: { id: DESTINATION.destinationAreaId, label: DESTINATION.destinationAreaLabel },
      items: [{ variantId: a.variantId, quantity: 2 }],
      missing: ["Kaos toko-a · XL"],
    });
    expect((await chatOrderDraft(a.owner, from.items)).subtotal).toBe(240_000);
    expect(await chatOrderFrom(b.owner, orderId)).toBeNull();
    const later = await place(a, { buyerPhone: details.buyerPhone });
    expect((await listCustomers(a.owner)).customers[0]).toMatchObject({ id: orderId, lastOrderId: later });

    await updateProduct(a.owner, a.productId, { title: "Kaos toko-a", status: "archived" });
    expect(await chatOrderFrom(a.owner, orderId)).toMatchObject({ items: [], missing: ["Kaos toko-a · M", "Kaos toko-a · XL"] });
    await redactOrders(a.owner, { orderIds: [orderId], override: true, reason: "Permintaan pembeli" });
    expect(await chatOrderFrom(a.owner, orderId)).toMatchObject({ recipient: null, area: null });
  });
});

it("a member who may not process orders corrects nothing and starts no repeat order; a store that is read-only neither corrects", async () => {
  const s = await makeStore("toko-a");
  const id = await place(s);
  const without = { ...s.owner, role: "viewer" as unknown as "staff" };
  const unpaid = { ...s.owner, billing: { ...s.owner.billing, writable: false } };
  expect([await code(correctRecipient(without, id, fixed)), await code(correctWaybill(without, id, { trackingNumber: "JNE-1" })), await code(chatOrderFrom(without, id))]).toEqual(["forbidden", "forbidden", "forbidden"]);
  expect([await code(correctRecipient(unpaid, id, fixed)), await code(correctWaybill(unpaid, id, { trackingNumber: "JNE-1" }))]).toEqual(["billing_read_only", "billing_read_only"]);
});

it("each service names the store itself, so another store's order stays closed even on a connection without row level security", async () => {
  const a = await makeStore("toko-a"), b = await makeStore("toko-b");
  const id = await place(a);
  const other = { ...b.owner, exec: platform };
  expect([await code(correctRecipient(other, id, fixed)), await code(correctWaybill(other, id, { trackingNumber: "JNE-1" }))]).toEqual(["not_found", "not_found"]);
  expect(await chatOrderFrom(other, id)).toBeNull();
  expect([(await codRisks(other, [id])).size, await ids(other, { sameBuyer: id }), await ids(other, { q: `${id} JNE-1` })]).toEqual([0, [], []]);
});

describe("Pencarian pesanan", () => {
  it("reads a pasted list, and keeps names, products and phone numbers as text", () => {
    expect(pastedNumbers("#12 13,JNE-001\nspxid9 12")).toEqual({ numbers: ["12", "13", "JNE-001", "SPXID9"], total: 4 });
    for (const text of ["12", "budi 12", "0812 3456 7890", "62 812-3456-7890", "+62 812 3456 7890"]) expect(pastedNumbers(text)).toBeNull();
    const many = pastedNumbers(Array.from({ length: 60 }, (_, i) => i + 1).join("\n"))!;
    expect([many.numbers.length, many.total]).toEqual([ORDER_LIST_MAX, 60]);
  });

  it("finds a SKU and several orders at once, in the own store", async () => {
    const a = await makeStore("toko-a", { stock: 50 }), b = await makeStore("toko-b");
    const withSku = await addVariant(a.owner, a.productId, { title: "L", price: 90_000, stock: 5, weightGrams: 500, sku: "KAOS-L-HTM" });
    const [one, two, three, foreign] = [await place(a), await place(a), await place(a, {}, withSku), await place(b)];
    await shipByHand(a, two, "JNE-0042-X");
    expect(await ids(a.owner, { q: "kaos-l" })).toEqual([three]);
    expect(await ids(a.owner, { q: `#${one}\njne-0042-x, ${foreign}` })).toEqual([two, one]);
    expect((await orderStatusCounts(a.owner, { q: `${one} jne-0042-x` })).shipped).toBe(1);
    // Further than the first hundred characters.
    expect(await ids(a.owner, { q: `${Array.from({ length: 30 }, (_, i) => 900_000 + i).join(" ")} ${one}` })).toEqual([one]);
  });
});
