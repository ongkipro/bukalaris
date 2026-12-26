import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { saveVoucher } from "../src/promotions/manage.ts";
import { auditLog, checkoutSession, discount, membership, order, orderFinancials, orderLine, orderLineCost, orderLineFinancials, orderStatusHistory, shipment, stockAdjustment, variant } from "../src/schema.ts";
import { captureCheckoutSession, getAbandonedCarts, openWhatsAppRecovery, sweepCheckoutSessions } from "../src/seller/commerce/abandoned.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { chatOrderFromCart, placeChatOrder, previewChatOrder } from "../src/seller/commerce/chat-order.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { saveVariantCosts } from "../src/seller/commerce/cost.ts";
import { correctVariant, variantChoices } from "../src/seller/commerce/order-corrections.ts";
import { getOrder, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactCheckoutSessions } from "../src/seller/commerce/privacy.ts";
import { packingSlips } from "../src/shipping/batch.ts";
import { bookShipment } from "../src/shipping/fulfillment.ts";
import { formatShippingQuote } from "../src/shipping/rules.ts";
import { shippingOptions } from "../src/shipping/shipping.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { codOrder, ownStore } from "./w3-own-store.ts";

// T-204, lane g-orders: S-02 hand-over list, S-05 an abandoned cart becomes a chat order, S-06 the total before saving, S-07 another variant before booking.

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
const { paymentChannel: _online, ...details } = buyer();
let phones = 0;
const phone = () => `0819${String(++phones).padStart(8, "0")}`;
const chat = (s: Store, over: Record<string, unknown> = {}) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items: [{ variantId: s.variantId, quantity: 2 }], ...over });
const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;
const orders = () => platform.select().from(order).orderBy(order.id);
const sessionOfCart = async (cartId: string) => (await platform.select().from(checkoutSession).where(eq(checkoutSession.cartId, cartId)))[0]!;
async function place(s: Store, quantity = 2, variantId = s.variantId) {
  return (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId, quantity }, "add"), buyer({ buyerPhone: phone() }))).orderId;
}
async function staffOf(s: Store) {
  const id = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return seller(id, s.storeId);
}
const voucher = (s: Store, code: string) => saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, code, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
/** Runs `second` while `first` holds its locks uncommitted, then lets both finish. */
async function whileOpen(storeId: number, first: (tx: Parameters<Parameters<typeof withStore>[2]>[0]) => Promise<unknown>, second: () => Promise<string>): Promise<string> {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let ready!: () => void;
  const done = new Promise<void>((r) => { ready = r; });
  const a = withStore(db, storeId, async (tx) => { await first(tx); ready(); await gate; });
  await Promise.race([done, a]);
  const b = second();
  try {
    await vi.waitFor(async () => {
      const [w] = (await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[];
      expect(w!.n).toBeGreaterThan(0);
    }, { timeout: 5_000, interval: 20 });
  } finally {
    release();
    await a;
  }
  return b;
}

describe("S-02 hand-over list", () => {
  it("lists per courier only parcels with a waybill, adds up count and COD, and carries no street, phone or other store's order", async () => {
    const [s, other] = [await makeStore("t204-a", { stock: 50 }), await makeStore("t204-b", { stock: 50 })];
    const [a, b, bare, c, foreign] = [await place(s), await place(s, 1), await place(s), await place(s), await place(other)];
    for (const [id, courier] of [[a, "JNE"], [b, "JNE"], [c, "Anteraja"], [foreign, "JNE"]] as const) {
      const sc = id === foreign ? other.owner : s.owner;
      for (const step of ["confirm", "process"] as const) await transitionOrder(sc, id, step);
      await transitionOrder(sc, id, "ship", { trackingNumber: `RESI-${id}` });
      await admin.execute(sql`update "order" set courier = ${courier} where id = ${id}`);
    }
    await transitionOrder(s.owner, bare, "confirm");
    const { slips, handOvers } = await packingSlips(await staffOf(s), [a, b, bare, c, foreign]);
    expect(slips).toHaveLength(4);
    expect(handOvers.map((h) => [h.courier, h.parcels.map((p) => p.trackingNumber)])).toEqual([["Anteraja", [`RESI-${c}`]], ["JNE", [`RESI-${a}`, `RESI-${b}`]]]);
    const due = (id: number) => slips.find((x) => x.orderId === id)!.codAmountIdr;
    expect(due(a)).toBeGreaterThan(0);
    expect(handOvers.map((h) => h.codIdr)).toEqual([due(c), due(a) + due(b)]);
    const text = JSON.stringify(handOvers);
    for (const x of slips) for (const secret of [x.buyerPhone, x.shippingAddress!]) expect(text).not.toContain(secret);
  });
});

describe("S-05 an abandoned cart becomes a chat order", () => {
  const typed = { buyerName: "Budi Santoso", buyerPhone: "081234567890", buyerEmail: "budi@example.com", shippingAddress: "Jl. Merdeka No. 1, Bandung 40111" };
  async function abandoned(s: Store, quantity = 2) {
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity }, "add");
    await captureCheckoutSession(db, cartId, typed);
    const { id } = await sessionOfCart(cartId);
    await admin.execute(sql`update checkout_session set updated_at = now() - interval '61 minutes' where id = ${id}`);
    await sweepCheckoutSessions(platform);
    return { cartId, id };
  }

  it("gives the goods and what the buyer typed; the order recovers the cart, clears its contact and leaves the queue", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const { cartId, id } = await abandoned(s);
    const staff = await staffOf(s);
    expect(await chatOrderFromCart(staff, id)).toEqual({ cartId, recipient: typed, area: null, items: [{ variantId: s.variantId, quantity: 2 }], missing: [] });
    const input = chat(s, { items: [{ variantId: s.variantId, quantity: 3 }] });
    const { orderId } = await placeChatOrder(staff, input, fakeProviders, {}, { cartSession: id });
    expect((await orders()).map((o) => [o.id, o.cartId, o.source])).toEqual([[orderId, cartId, "chat"]]);
    expect(await stockOf(s.variantId)).toBe(17);
    const after = await sessionOfCart(cartId);
    expect(after).toMatchObject({ status: "recovered", buyerName: null, buyerPhone: null, buyerEmail: null, shippingAddress: null });
    expect(after.abandonedAt).not.toBeNull(); // it counts as a rescue
    const view = await getAbandonedCarts(s.owner);
    expect([view.queue.length, view.counts.rescued]).toEqual([0, 1]);
    expect(await code(openWhatsAppRecovery(s.owner, id))).toBe("not_actionable");
    expect(await placeChatOrder(staff, input, fakeProviders, {}, { cartSession: id })).toEqual({ orderId, replayed: true }); // a double click
  });

  it("never makes two orders of one cart: not by a second form, not by the buyer afterwards", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const { cartId, id } = await abandoned(s);
    await placeChatOrder(s.owner, chat(s), fakeProviders, {}, { cartSession: id });
    expect(await code(placeChatOrder(s.owner, chat(s), fakeProviders, {}, { cartSession: id }))).toBe("cart_checked_out");
    expect(await code(placeOrder(db, cartId, buyer({ buyerPhone: phone() })))).not.toBe("ok");
    expect(await orders()).toHaveLength(1);
    expect(await stockOf(s.variantId)).toBe(18);
  });

  it("the buyer and the member at the same moment: one order, one stock move", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const { cartId, id } = await abandoned(s);
    const results = await Promise.all([code(placeOrder(db, cartId, buyer({ buyerPhone: phone() }))), code(placeChatOrder(s.owner, chat(s), fakeProviders, {}, { cartSession: id }))]);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(await orders()).toHaveLength(1);
    expect(await stockOf(s.variantId)).toBe(18);
  });

  it("the same request twice at once gives the same order twice (T-209)", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const { id } = await abandoned(s);
    const raw = chat(s);
    const [a, b] = await Promise.all([1, 2].map(() => placeChatOrder(s.owner, raw, fakeProviders, {}, { cartSession: id })));
    expect(a!.orderId).toBe(b!.orderId);
    expect(await orders()).toHaveLength(1);
  });

  it("a buyer's order under way makes the member wait and then lose, without a deadlock (T-209)", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const { cartId, id } = await abandoned(s);
    const waiting = (n: number) => vi.waitFor(async () => expect(((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[])[0]!.n).toBe(n), { timeout: 5_000, interval: 20 });
    let buy!: Promise<string>, member!: Promise<string>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from variant where id = ${s.variantId} for no key update`); // the buyer stands at the stock write, after the order row
      buy = code(placeOrder(db, cartId, buyer({ buyerPhone: phone() })));
      await waiting(1);
      member = code(placeChatOrder(s.owner, chat(s), fakeProviders, {}, { cartSession: id }));
      await waiting(2);
    });
    expect([await buy, await member]).toEqual(["ok", "cart_checked_out"]);
  });

  it("a buyer who came back, another store, an emptied, unknown or erased cart; a refused order leaves the cart as it was", async () => {
    const [s, other] = [await makeStore("t204-a", { stock: 20 }), await makeStore("t204-b", { stock: 20 })];
    const { cartId, id } = await abandoned(s);
    expect(await chatOrderFromCart(other.owner, id)).toBeNull();
    expect(await chatOrderFromCart({ ...other.owner, exec: platform }, id)).toBeNull(); // the store filter alone
    expect(await code(placeChatOrder(other.owner, chat(other), fakeProviders, {}, { cartSession: id }))).toBe("cart_checked_out");
    expect(await code(placeChatOrder(s.owner, chat(s, { voucherCode: "TIDAKADA" }), fakeProviders, {}, { cartSession: id }))).toBe("voucher_unavailable");
    expect((await sessionOfCart(cartId)).status).toBe("abandoned");
    expect((await chatOrderFromCart(s.owner, id))!.items).toHaveLength(1);

    await captureCheckoutSession(db, cartId, typed); // back at the checkout
    expect(await chatOrderFromCart(s.owner, id)).toBeNull();
    expect(await code(placeChatOrder(s.owner, chat(s), fakeProviders, {}, { cartSession: id }))).toBe("cart_checked_out");
    expect(await orders()).toHaveLength(0);

    const gone = await abandoned(s);
    await redactCheckoutSessions(s.owner, typed.buyerPhone);
    expect(await chatOrderFromCart(s.owner, gone.id)).toMatchObject({ recipient: null, items: [{ variantId: s.variantId, quantity: 2 }] });
    await admin.execute(sql`delete from cart_line where cart_id = ${gone.cartId}`);
    expect(await chatOrderFromCart(s.owner, gone.id)).toBeNull();
    expect(await chatOrderFromCart(s.owner, 999_999)).toBeNull();
  });
});

describe("S-06 the total before saving", () => {
  it("is what the order freezes, voucher and COD fee included, and takes no stock and no use of the voucher", async () => {
    const s = await ownStore("t204-own");
    const v = await voucher(s, "HEMAT10");
    const { options } = await shippingOptions(s.sf, details.destinationAreaId, { lines: [{ quantity: 2, weightGrams: 1000 }], subtotal: 200_000 });
    const input = chat(s, { voucherCode: "hemat10", shippingQuote: formatShippingQuote(options) });
    const before = await stockOf(s.variantId);
    const shown = await previewChatOrder(await staffOf(s), input);
    expect(shown.goodsDiscount).toBe(20_000);
    expect(shown.codFee).toBeGreaterThan(0);
    expect(shown.total).toBe(shown.subtotal - shown.goodsDiscount + shown.shipping + shown.codFee);
    expect([await stockOf(s.variantId), (await platform.select().from(discount).where(eq(discount.id, v.id)))[0]!.usedCount, (await orders()).length]).toEqual([before, 0, 0]);
    const { orderId } = await placeChatOrder(s.owner, input, undefined, {}, { shownTotal: shown.total });
    const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, orderId));
    expect([f!.payableIdr + f!.buyerFeeIdr, f!.goodsDiscountIdr]).toEqual([shown.total, shown.goodsDiscount]);
  });

  it("an order that would now cost something else is not saved; nothing moves, and the new total can be saved", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const input = chat(s);
    const { total } = await previewChatOrder(s.owner, input, fakeProviders);
    await admin.execute(sql`update variant set price = price + 5000 where id = ${s.variantId}`);
    expect(await code(placeChatOrder(s.owner, input, fakeProviders, {}, { shownTotal: total }))).toBe("total_changed");
    expect([(await orders()).length, await stockOf(s.variantId)]).toEqual([0, 20]);
    const now = await previewChatOrder(s.owner, input, fakeProviders);
    expect(now.total).toBe(total + 10_000);
    expect(await code(placeChatOrder(s.owner, input, fakeProviders, {}, { shownTotal: now.total }))).toBe("ok");
  });

  it("needs a phone number for a voucher only, and refuses goods of another store", async () => {
    const [s, other] = [await makeStore("t204-a", { stock: 20 }), await makeStore("t204-b")];
    await voucher(s, "HEMAT10");
    expect((await previewChatOrder(s.owner, chat(s, { buyerPhone: "" }), fakeProviders)).total).toBeGreaterThan(0);
    expect(await code(previewChatOrder(s.owner, chat(s, { buyerPhone: "", voucherCode: "HEMAT10" }), fakeProviders))).toBe("voucher_phone");
    expect(await code(previewChatOrder(s.owner, chat(s, { items: [{ variantId: other.variantId, quantity: 1 }] }), fakeProviders))).toBe("unavailable");
  });
});

describe("S-07 another variant before booking", () => {
  const variantsOf = async (s: Store, ...list: { price?: number; stock?: number; weightGrams?: number }[]) => {
    const [m] = await platform.select().from(variant).where(eq(variant.id, s.variantId));
    const out: number[] = [];
    for (const [i, v] of list.entries()) out.push(await addVariant(s.owner, s.productId, { title: `V${i}`, price: m!.price, stock: 5, weightGrams: m!.weightGrams, ...v } as never));
    return out;
  };
  const snapshot = async (id: number) => ({
    order: (await platform.select().from(order).where(eq(order.id, id))).map(({ updatedAt: _u, ...o }) => o),
    fin: await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, id)),
    lines: (await platform.select().from(orderLineFinancials).where(eq(orderLineFinancials.orderId, id))).map(({ variantId: _v, ...l }) => l),
  });

  it("moves the line, both stocks, the cost and the records; every amount stays; cancelling returns the new variant", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const [l] = await variantsOf(s, {});
    await saveVariantCosts(s.owner, s.productId, [{ variantId: s.variantId, cost: "40000" }, { variantId: l!, cost: "45000" }]);
    const id = await place(s);
    const before = await snapshot(id);
    const staff = await staffOf(s);
    expect((await variantChoices(staff, id)).get(s.variantId)).toEqual([{ id: l, title: "V0", stock: 5 }]);
    await correctVariant(staff, id, { from: String(s.variantId), to: String(l) });

    const [target] = await platform.select().from(variant).where(eq(variant.id, l!));
    expect((await platform.select().from(orderLine).where(eq(orderLine.orderId, id))).map((x) => [x.variantId, x.variantTitle, x.variantCatalogId, x.quantity])).toEqual([[l, "V0", target!.catalogId, 2]]);
    expect(await snapshot(id)).toEqual(before);
    expect((await platform.select().from(orderLineFinancials).where(eq(orderLineFinancials.orderId, id))).map((x) => x.variantId)).toEqual([l]);
    expect((await admin.select().from(orderLineCost).where(eq(orderLineCost.orderId, id))).map((x) => [x.variantId, x.unitCostIdr])).toEqual([[l, 45_000]]);
    expect([await stockOf(s.variantId), await stockOf(l!)]).toEqual([20, 3]);
    const moves = () => admin.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, id)).orderBy(stockAdjustment.id);
    expect((await moves()).map((m) => [m.variantId, m.delta, m.actorUserId])).toEqual([[s.variantId, 2, staff.userId], [l, -2, staff.userId]]);
    expect((await platform.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id))).at(-1)).toMatchObject({ actorUserId: staff.userId, fromStatus: "awaiting_confirmation", toStatus: "awaiting_confirmation", note: expect.stringContaining("→ V0") });
    expect((await platform.select().from(auditLog).where(and(eq(auditLog.subjectId, String(id)), eq(auditLog.action, "order.variant.correct"))))[0]).toMatchObject({ reason: `variant:${s.variantId}->${l}`, storeId: s.storeId });

    await transitionOrder(s.owner, id, "reject", { reason: "Pembeli batal" });
    expect([await stockOf(s.variantId), await stockOf(l!)]).toEqual([20, 5]);
    expect(await code(correctVariant(s.owner, id, { from: l, to: s.variantId }))).toBe("goods_closed");
    expect((await variantChoices(s.owner, id)).size).toBe(0);
  });

  it("refuses another price, product, store or shipping weight, short stock, a variant already there, a digital product and an unknown line", async () => {
    const [s, other] = [await makeStore("t204-a", { stock: 20 }), await makeStore("t204-b", { stock: 20 })];
    const [dear, few, heavy, twin] = await variantsOf(s, { price: 999_000 }, { stock: 1 }, { weightGrams: 9000 }, {});
    const hat = await createProduct(s.owner, { title: "Topi", status: "active", variant: { title: "M", price: 100_000, stock: 5, weightGrams: 1000 } });
    const [cap] = await platform.select().from(variant).where(eq(variant.productId, hat));
    let cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add");
    cart = await setCartLine(s.sf, cart, { variantId: twin!, quantity: 1 }, "add");
    const { orderId: id } = await placeOrder(db, cart, buyer({ buyerPhone: phone() }));
    const before = [await snapshot(id), await stockOf(s.variantId)];
    for (const [to, refusal] of [[dear, "variant_price"], [few, "out_of_stock"], [heavy, "variant_weight"], [twin, "variant_present"], [cap!.id, "not_found"], [other.variantId, "not_found"], [s.variantId, "not_found"]] as const)
      expect([to, await code(correctVariant(s.owner, id, { from: s.variantId, to }))]).toEqual([to, refusal]);
    expect(await code(correctVariant(s.owner, id, { from: cap!.id, to: s.variantId }))).toBe("not_found");
    expect(await code(correctVariant(other.owner, id, { from: s.variantId, to: other.variantId }))).toBe("not_found");
    expect((await variantChoices(s.owner, id)).get(s.variantId)).toEqual([]);
    expect([await snapshot(id), await stockOf(s.variantId)]).toEqual(before);
  });

  it("a parcel that is booked, or being booked at this moment, keeps its goods", async () => {
    const s = await ownStore("t204-own");
    const [l] = await variantsOf(s, {});
    const swap = (id: number) => code(correctVariant(s.me, id, { from: s.variantId, to: l }));
    const id = await codOrder(s);
    await transitionOrder(s.owner, id, "confirm");
    expect(await whileOpen(s.storeId, (tx) => bookShipment({ ...s.me, exec: tx } as SellerScope, id, { pickupType: "drop_off" }), () => swap(id))).toBe("goods_closed");
    expect((await variantChoices(s.me, id)).size).toBe(0);
    for (const [status, providerOrderId, want] of [["booked", "X1", "goods_closed"], ["failed", "X1", "goods_closed"], ["cancelled", "X1", "ok"]] as const) {
      await admin.execute(sql`update shipment set status = ${status}, provider_order_id = ${providerOrderId} where order_id = ${id}`);
      expect([status, await swap(id)]).toEqual([status, want]);
    }
    expect(await platform.select().from(shipment).where(eq(shipment.orderId, id))).toHaveLength(1);
  });

  it("the last unit goes to one of two: a sale that is being made, or the change", async () => {
    const s = await makeStore("t204-a", { stock: 20 });
    const [l] = await variantsOf(s, { stock: 2 });
    const id = await place(s);
    const sale = (tx: Parameters<Parameters<typeof withStore>[2]>[0]) => tx.update(variant).set({ stock: sql`${variant.stock} - 1` }).where(eq(variant.id, l!));
    expect(await whileOpen(s.storeId, sale, () => code(correctVariant(s.owner, id, { from: s.variantId, to: l })))).toBe("out_of_stock");
    expect([await stockOf(s.variantId), await stockOf(l!)]).toEqual([18, 1]);
  });

  it("the database alone: amounts stay locked, and the change function keeps product, price, state and store", async () => {
    const [s, other] = [await makeStore("t204-a", { stock: 20 }), await makeStore("t204-b", { stock: 20 })];
    const [l, dear] = await variantsOf(s, {}, { price: 999_000 });
    const id = await place(s);
    const call = (storeId: number, from: number, to: number) => code(withStore(db, storeId, (tx) => tx.execute(sql`select public.order_line_change_variant(${id}::bigint, ${from}::bigint, ${to}::bigint)`)));
    expect(await call(other.storeId, s.variantId, l!)).toBe("23514");
    expect(await call(s.storeId, s.variantId, dear!)).toBe("23514");
    expect(await call(s.storeId, s.variantId, other.variantId)).toBe("23514");
    const [kaos] = await platform.select().from(variant).where(eq(variant.id, s.variantId));
    const hat = await createProduct(s.owner, { title: "Topi", status: "active", variant: { title: "M", price: kaos!.price, stock: 5, weightGrams: 1000 } });
    const [cap] = await platform.select().from(variant).where(eq(variant.productId, hat));
    expect(await call(s.storeId, s.variantId, cap!.id)).toBe("23514"); // the same price, another product
    const raw = (q: ReturnType<typeof sql>) => code(admin.execute(q));
    expect(await raw(sql`update order_line_financials set commission_rate_bps = 1 where order_id = ${id}`)).toBe("42501");
    expect(await raw(sql`update order_line_financials set variant_id = ${dear} where order_id = ${id}`)).toBe("42501"); // no such order line
    expect(await raw(sql`update order_financials set payable_idr = payable_idr where order_id = ${id}`)).toBe("42501");
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`update order_line_financials set variant_id = ${l} where order_id = ${id}`)))).toBe("42501"); // no right at all
    for (const step of ["confirm", "process"] as const) await transitionOrder(s.owner, id, step);
    await transitionOrder(s.owner, id, "ship", { trackingNumber: "RESI-1" });
    expect(await call(s.storeId, s.variantId, l!)).toBe("23514");
    expect((await getOrder(s.owner, id))!.lines.map((x) => x.variantId)).toEqual([s.variantId]);
  });
});
