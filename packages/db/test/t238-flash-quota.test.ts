import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, expireBankTransferOrders } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { withStore } from "../src/platform/tenant.ts";
import { saveFlashSale, saveVoucher, setPromotionStatus } from "../src/promotions/manage.ts";
import { discount, flashSale, flashSaleItem, flashSaleRedemption } from "../src/promotions/schema-promotions.ts";
import { order, variant } from "../src/schema.ts";
import { cancelByBuyer } from "../src/seller/commerce/buyer-cancel.ts";
import { placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { applyProviderTransition, transitionOrder, type ProviderTransition } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote } from "../src/shipping/rules.ts";
import { shippingOptions } from "../src/shipping/shipping.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { ownStore } from "./w3-own-store.ts";

// T-238 (D-133): the flash sale quota comes back when an order is cancelled before delivery. The expiry of an unpaid gateway order is in t88-unpaid-expiry.test.ts.

billingTestSetup();
process.env.INTEGRATION_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const HOUR = 3_600_000;
const window = () => ({ startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
let phones = 0;
const phone = () => `0819${String(++phones).padStart(8, "0")}`;
const cart = async (s: Store, lines: [variantId: number, quantity: number][]) => {
  let id: string | undefined;
  for (const [variantId, quantity] of lines) id = await setCartLine(s.sf, id, { variantId, quantity }, "add");
  return id;
};
const place = async (s: Store, quantity: number, over: Record<string, unknown> = {}) => (await placeOrder(db, await cart(s, [[s.variantId, quantity]]), buyer({ buyerPhone: phone(), ...over }), fakeProviders)).orderId;
const flash = (s: Store, stockCap: number | null, items: { variantId: number }[] = [s]) =>
  saveFlashSale(s.owner, { title: "Kilat", ...window(), items: items.map(({ variantId }) => ({ variantId, salePriceIdr: 60_000, stockCap })) });
const sold = async (s: Store) => (await platform.select().from(flashSaleItem).where(eq(flashSaleItem.storeId, s.storeId)).orderBy(flashSaleItem.id)).map((i) => i.soldCount);
const orderOf = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!;
const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;
const buyerCancels = (s: Store, orderId: number) => cancelByBuyer(db, { storeId: s.storeId, orderId }, "mind");
const courier = (s: Store, orderId: number, to: ProviderTransition) => withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, orderId, to, { source: "provider" }));
const ship = async (s: Store, orderId: number) => {
  for (const a of ["confirm", "process"] as const) await transitionOrder(s.owner, orderId, a);
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `RESI-${orderId}` });
};

describe("T-238: the quota comes back with a cancellation before delivery", () => {
  it("the buyer cancels: all 3 pieces come back once, and the sold-out sale sells again at its price", async () => {
    const s = await makeStore("kilat-a", { stock: 20 });
    await flash(s, 3);
    const id = await place(s, 3);
    expect([await sold(s), (await orderOf(await place(s, 1))).goodsDiscount]).toEqual([[3], 0]); // sold out: the normal price
    await Promise.all([buyerCancels(s, id), buyerCancels(s, id)]); // a double click
    expect(await sold(s)).toEqual([0]);
    expect((await platform.select().from(flashSaleRedemption).where(eq(flashSaleRedemption.orderId, id)))[0]).toMatchObject({ quantity: 3, releasedAt: expect.any(Date) });
    expect((await orderOf(await place(s, 3))).goodsDiscount).toBe(120_000);
    await buyerCancels(s, id);
    expect(await sold(s)).toEqual([3]);
  });

  it("the seller rejects or cancels, also a confirmed order: the exact quantity comes back and the voucher use stays used (D-124)", async () => {
    const s = await makeStore("kilat-b", { stock: 20 });
    await flash(s, 10);
    const v = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, usageLimit: 5, ...window() });
    const [rejected, confirmed, kept] = [await place(s, 2, { voucherCode: v.code }), await place(s, 3), await place(s, 1)];
    await transitionOrder(s.owner, confirmed, "confirm");
    expect(await sold(s)).toEqual([6]);
    await transitionOrder(s.owner, rejected, "reject", { reason: "di luar jangkauan" });
    expect(await sold(s)).toEqual([4]);
    await transitionOrder(s.owner, confirmed, "cancel", { reason: "stok rusak" });
    expect([await sold(s), (await orderOf(kept)).status]).toEqual([[1], "awaiting_confirmation"]);
    expect((await platform.select().from(discount).where(eq(discount.id, v.id)))[0]!.usedCount).toBe(1);
  });

  it("an unpaid bank transfer expires on the platform login of the worker: the quota comes back with the stock", async () => {
    const s = await ownStore("kilat-c");
    await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    await flash(s, 5);
    const { options } = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 2, weightGrams: 1000 }], subtotal: 200_000 });
    const before = await stockOf(s.variantId);
    const id = await place(s, 2, { paymentMethod: "bank_transfer", shippingQuote: formatShippingQuote(options) });
    expect(await sold(s)).toEqual([2]);
    await withoutGuard("order_bank_transfer", "order_bank_transfer_append_only", () => admin.execute(sql`update order_bank_transfer set expires_at = created_at + interval '1 millisecond' where order_id = ${id}`));
    expect(await expireBankTransferOrders(platform)).toBe(1);
    expect([(await orderOf(id)).status, await sold(s), await stockOf(s.variantId)]).toEqual(["cancelled", [0], before]);
    expect([await expireBankTransferOrders(platform), await sold(s)]).toEqual([0, [0]]);
  });

  it("the courier cancels and that ends the order: the quota comes back; a return keeps it", async () => {
    const s = await makeStore("kilat-d", { stock: 20 });
    await flash(s, 10);
    const [ended, returned] = [await place(s, 2), await place(s, 3)];
    for (const id of [ended, returned]) await ship(s, id);
    await courier(s, returned, "returned");
    expect([(await orderOf(returned)).status, await sold(s)]).toEqual(["returned", [5]]);
    for (const login of [db, platform]) expect(await code(withStore(login, s.storeId, (tx) => tx.update(flashSaleRedemption).set({ releasedAt: new Date() }).where(eq(flashSaleRedemption.orderId, returned))))).toBe("42501");
    await courier(s, ended, "cancelled");
    await courier(s, ended, "cancelled"); // the same answer again
    expect([(await orderOf(ended)).status, await sold(s)]).toEqual(["cancelled", [3]]);
  });

  it("a failed delivery and a courier booking that is only released end no order, so the quota stays used", async () => {
    const own = await ownStore("kilat-l");
    const s = { ...own, owner: own.me };
    await flash(s, 10);
    // A failed attempt has no step of its own in ProviderTransition: the order stays `shipped` until the courier says returned or delivered.
    const quoted = async (quantity: number) => place(s, quantity, { shippingQuote: formatShippingQuote((await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity, weightGrams: 1000 }], subtotal: quantity * 100_000 })).options) });
    const [undelivered, booked] = [await quoted(1), await quoted(2)];
    for (const id of [undelivered, booked]) await ship(s, id);
    expect(await courier(s, booked, "released")).toMatchObject({ outcome: "applied", status: "processing" });
    expect([(await orderOf(undelivered)).status, await sold(s)]).toEqual(["shipped", [3]]);
    for (const id of [undelivered, booked]) for (const login of [db, platform]) expect(await code(withStore(login, s.storeId, (tx) => tx.update(flashSaleRedemption).set({ releasedAt: new Date() }).where(eq(flashSaleRedemption.orderId, id))))).toBe("42501");
  });

  it("a replaced order keeps its quota (D-117); only the new order's own comes back when that one is cancelled", async () => {
    const s = await makeStore("kilat-e", { stock: 20 });
    await flash(s, 10);
    const old = await place(s, 2);
    const { paymentChannel: _online, ...details } = buyer();
    const { orderId } = await placeChatOrder(s.owner, { ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items: [{ variantId: s.variantId, quantity: 1 }] }, fakeProviders, {}, { replaces: { id: old, seenAt: (await orderOf(old)).updatedAt.getTime() } });
    expect([(await orderOf(old)).status, await sold(s)]).toEqual(["cancelled", [3]]);
    expect(await code(withStore(db, s.storeId, (tx) => tx.update(flashSaleRedemption).set({ releasedAt: new Date() }).where(eq(flashSaleRedemption.orderId, old))))).toBe("42501");
    await buyerCancels(s, orderId);
    expect(await sold(s)).toEqual([2]);
  });

  it("each line goes back to the sale it was taken from, also with two sales on one variant and two variants in one order", async () => {
    const s = await makeStore("kilat-f", { stock: 20 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 20, weightGrams: 500 });
    await flash(s, 2, [{ variantId: second }, s]);
    await flash(s, 5);
    const first = (await placeOrder(db, await cart(s, [[s.variantId, 2], [second, 1]]), buyer({ buyerPhone: phone() }), fakeProviders)).orderId;
    const later = await place(s, 3); // the first sale has no piece of it left
    expect(await sold(s)).toEqual([1, 2, 3]);
    await buyerCancels(s, first);
    expect(await sold(s)).toEqual([0, 0, 3]);
    await buyerCancels(s, later);
    expect(await sold(s)).toEqual([0, 0, 0]);
  });
});

describe("T-238: what changed since the order was placed", () => {
  it("a normal price that fell to or below the flash price does not block the cancellation", async () => {
    const s = await makeStore("kilat-g", { stock: 20 });
    await flash(s, 5);
    const ids = [await place(s, 1), await place(s, 1)];
    for (const [i, price] of [60_000, 40_000].entries()) {
      await admin.update(variant).set({ price }).where(eq(variant.id, s.variantId));
      await buyerCancels(s, ids[i]!);
      expect([(await orderOf(ids[i]!)).status, await sold(s)]).toEqual(["cancelled", [1 - i]]);
    }
  });

  it("an ended or disabled sale only counts down: nobody gets its price again", async () => {
    const s = await makeStore("kilat-h", { stock: 20 });
    const sale = await flash(s, 2);
    const ids = [await place(s, 1), await place(s, 1)];
    await admin.update(flashSale).set({ endsAt: new Date(Date.now() - 1_000) }).where(eq(flashSale.id, sale.id));
    await buyerCancels(s, ids[0]!);
    expect([(await orderOf(await place(s, 1))).goodsDiscount, await sold(s)]).toEqual([0, [1]]);
    await admin.update(flashSale).set(window()).where(eq(flashSale.id, sale.id));
    await setPromotionStatus(s.owner, "flash", sale.id, "disabled");
    await buyerCancels(s, ids[1]!);
    expect([(await orderOf(await place(s, 1))).goodsDiscount, await sold(s)]).toEqual([0, [0]]);
  });
});

describe("T-238: the database guards", () => {
  it.each([["app", db], ["worker", platform]] as const)("the %s login cannot lower sold_count, release a live order, release twice or change the evidence", async (name, login) => {
    const s = await makeStore(`kilat-${name}`, { stock: 20 });
    await flash(s, 10);
    const [live, ended] = [await place(s, 2), await place(s, 3)];
    const asApp = (q: ReturnType<typeof sql>) => code(withStore(login, s.storeId, (tx) => tx.execute(q)));
    const release = (id: number) => sql`update flash_sale_redemption set released_at = now() where order_id = ${id}`;
    expect(await asApp(sql`update flash_sale_item set sold_count = sold_count - 1`)).toBe("23514");
    expect(await asApp(release(live))).toBe("42501");
    await buyerCancels(s, ended);
    expect(await asApp(release(ended))).toBe("42501");
    expect(await asApp(sql`update flash_sale_redemption set released_at = null where order_id = ${ended}`)).toBe("42501");
    expect(await asApp(sql`update flash_sale_redemption set quantity = 9 where order_id = ${live}`)).toBe("42501");
    expect(await asApp(sql`create trigger t238_steal after insert on flash_sale_redemption for each row execute function promotion_flash_release()`)).toBe("42501");
    // A trigger of its own runs as the login that made it, whatever its depth.
    expect(await code(withStore(login, s.storeId, async (tx) => {
      await tx.execute(sql`create temp table t238_probe (id bigint) on commit drop`);
      await tx.execute(sql`create function pg_temp.t238_dec() returns trigger language plpgsql as $$ begin update public.flash_sale_item set sold_count = sold_count - 1; return new; end $$`);
      await tx.execute(sql`create trigger t238_dec after insert on t238_probe for each row execute function pg_temp.t238_dec()`);
      await tx.execute(sql`insert into t238_probe values (1)`);
    }))).toBe("23514");
    expect(await sold(s)).toEqual([2]);
  });

  it("another store cannot release the pieces of a cancelled order, not even where they still wait", async () => {
    const s = await makeStore("kilat-i", { stock: 20 }), other = await makeStore("kilat-j");
    await flash(s, 10);
    const id = await place(s, 2);
    // Cancelled without its release: the only thing between the other store and the row is the tenant rule.
    await withoutGuard('"order"', "order_status_guard", () => admin.execute(sql`update "order" set status = 'cancelled' where id = ${id}`));
    const release = sql`update flash_sale_redemption set released_at = now() where order_id = ${id} returning order_id`;
    expect(await withStore(db, other.storeId, (tx) => tx.execute(release))).toHaveLength(0);
    expect(await sold(s)).toEqual([2]);
    expect(await withStore(db, s.storeId, (tx) => tx.execute(release))).toHaveLength(1); // the row was free to take
    expect(await sold(s)).toEqual([0]);
  });

  it("the release counts once by itself, also with the guard of the evidence off", async () => {
    const s = await makeStore("kilat-m", { stock: 20 });
    await flash(s, 10);
    const [ended] = [await place(s, 2), await place(s, 3)];
    await buyerCancels(s, ended);
    const [{ tgname }] = (await admin.execute(sql`select t.tgname from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'flash_sale_redemption'::regclass and p.proname = 'promotion_evidence_guard'`)) as unknown as [{ tgname: string }];
    await withoutGuard("flash_sale_redemption", tgname, async () => {
      await admin.execute(sql`update flash_sale_redemption set released_at = now() + interval '1 second' where order_id = ${ended}`);
      await admin.execute(sql`update flash_sale_redemption set released_at = null where order_id = ${ended}`);
    });
    expect(await sold(s)).toEqual([3]);
  });

  it("cancelling, ordering and saving the sale at once never deadlocks, never sells past the cap and ends with the pieces of the open orders", async () => {
    const s = await makeStore("kilat-k", { stock: 500 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 100_000, stock: 500, weightGrams: 500 });
    // The item ids run against the variant ids, so an order by the wrong one shows.
    const items = [second, s.variantId].map((variantId) => ({ variantId, salePriceIdr: 60_000, stockCap: 6 }));
    const input = { title: "Kilat", ...window(), items };
    const sale = await saveFlashSale(s.owner, input);
    const v = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, ...window() });
    const both = async () => { const id = await cart(s, [[s.variantId, 1], [second, 1]]); return () => placeOrder(db, id, buyer({ buyerPhone: phone(), voucherCode: v.code }), fakeProviders).then((r) => r.orderId); };
    const used = async () => (await platform.select().from(discount).where(eq(discount.id, v.id)))[0]!.usedCount;
    let rejected = 0; // the seller's rejections: their voucher use stays (D-124)
    const failure = (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? String(e);
    for (let i = 0; i < 8; i++) {
      const open: number[] = [];
      for (let n = 0; n < 4; n++) open.push(await (await both())());
      const orders = [await both(), await both(), await both()];
      const [mine, theirs, news, saves] = await Promise.all([
        Promise.all(open.slice(0, 2).map((id) => buyerCancels(s, id).then(() => "ok", failure))),
        Promise.all(open.slice(2).map((id) => transitionOrder(s.owner, id, "reject", { reason: "di luar jangkauan" }).then(() => "ok", failure))),
        Promise.all(orders.map((go) => go().catch(failure))),
        Promise.all([1, 2].map(() => saveFlashSale(s.owner, input, sale.id).then(() => "ok", failure))),
      ]);
      expect([...mine, ...theirs, ...saves]).toEqual(Array(6).fill("ok"));
      const made = news.filter((x): x is number => typeof x === "number");
      expect(news.filter((x) => typeof x !== "number" && x !== "flash_stock")).toEqual([]);
      const held = await platform.execute(sql`select i.id, coalesce(sum(r.quantity) filter (where o.status <> 'cancelled'), 0)::int as n from flash_sale_item i left join flash_sale_redemption r on r.item_id = i.id left join "order" o on o.id = r.order_id where i.store_id = ${s.storeId} group by i.id order by i.id`);
      const now = await sold(s);
      expect(now).toEqual(held.map((h) => h.n));
      expect(Math.max(...now)).toBeLessThanOrEqual(6);
      for (const id of made) await buyerCancels(s, id);
      expect(await sold(s)).toEqual([0, 0]);
      expect(await used()).toBe((rejected += 2)); // every use of a buyer's own cancellation came back, beside the flash pieces
    }
  });
});
