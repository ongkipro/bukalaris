import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { getOrderForLink, signOrderLink } from "../src/ops/jobs/notify.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { type SellerScope } from "../src/platform/scoped.ts";
import { saveFlashSale, saveVoucher } from "../src/promotions/manage.ts";
import { affiliateCommission, discount, flashSaleItem, mailOutbox, membership, order, orderStatusHistory, signalEvent, stockAdjustment, variant } from "../src/schema.ts";
import { sellerAnalytics } from "../src/seller/commerce/analytics.ts";
import { buyerStatusLink } from "../src/seller/commerce/buyer-contact.ts";
import { chatOrderChoices, chatOrderDraft, chatOrderFrom, orderToReplace, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { correctRecipient } from "../src/seller/commerce/order-corrections.ts";
import { customerIdOfOrder, getCustomer, listCustomers } from "../src/seller/commerce/customers.ts";
import { sellerDashboard } from "../src/seller/commerce/dashboard.ts";
import { sellerIncome } from "../src/seller/commerce/income.ts";
import { sellerTrend } from "../src/seller/commerce/insights.ts";
import { codRisks, getOrder, listOrders, orderStatusCounts, orderTotals, transitionOrder } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote } from "../src/shipping/rules.ts";
import { shippingOptions } from "../src/shipping/shipping.ts";
import { saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { buy, code as affiliateCode, makeAffiliate, member, openStore } from "./t52-fixtures.ts";
import { ownStore, type Own } from "./w3-own-store.ts";

// T-222 "Ubah pesanan": an open order is ended and another takes its place, in one transaction.

process.env.INTEGRATION_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
const { paymentChannel: _online, ...details } = buyer();
let phones = 0;
const phone = () => `0818${String(++phones).padStart(8, "0")}`;
const change = (items: { variantId: number; quantity: number }[], over: Record<string, unknown> = {}) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items, ...over });
const replace = async (scope: SellerScope, id: number, raw: unknown, shownTotal?: number, seenAt?: number) => placeChatOrder(scope, raw, fakeProviders, {}, { replaces: { id, seenAt: seenAt ?? (await orderOf(id))?.updatedAt.getTime() ?? 0 }, shownTotal });
const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;
const orders = () => platform.select().from(order).orderBy(order.id);
const orderOf = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!;
async function place(s: Store, quantity: number, over: Record<string, unknown> = {}, variantId = s.variantId) {
  return (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId, quantity }, "add"), buyer({ buyerPhone: phone(), ...over }), fakeProviders)).orderId;
}
/** A store that takes bank transfers, and an unpaid transfer order in it. */
async function bankStore(slug: string): Promise<Own> {
  const s = await ownStore(slug);
  await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
  return s;
}
const quoteFor = async (s: Store, quantity: number) => formatShippingQuote((await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity, weightGrams: 1000 }], subtotal: 100_000 * quantity })).options);
const transfer = async (s: Store, quantity = 1, over: Record<string, unknown> = {}) => place(s, quantity, { paymentMethod: "bank_transfer", shippingQuote: await quoteFor(s, quantity), ...over });
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const proof = (s: Store, orderId: number) => uploadPaymentProof(db, { storeId: s.storeId, orderId }, [PNG], async () => undefined);
/** Everything the old order could lose, to compare before and after a refused change. */
const snapshot = async (id: number) => ({
  order: await orderOf(id), history: await platform.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id)), moves: await platform.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, id)),
  stock: await platform.select({ id: variant.id, stock: variant.stock }).from(variant).orderBy(variant.id), orders: (await orders()).length,
});

describe("T-222: changing an open order", () => {
  it("ends the old order, places the new one at present prices and links both; stock moves by the difference and each side is written down", async () => {
    const s = await makeStore("ubah-a", { stock: 10 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 50_000, stock: 4, weightGrams: 500 });
    const old = await place(s, 3);
    await admin.update(variant).set({ price: 120_000 }).where(eq(variant.id, s.variantId)); // the new order costs what the goods cost now
    const { orderId, replayed } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }, { variantId: second, quantity: 2 }]));
    expect(replayed).toBe(false);
    expect([await stockOf(s.variantId), await stockOf(second)]).toEqual([9, 2]);
    expect(await getOrder(s.owner, old)).toMatchObject({ status: "cancelled", replacedBy: orderId, replacesOrderId: null, subtotal: 300_000 });
    const made = (await getOrder(s.owner, orderId))!;
    expect(made).toMatchObject({ status: "awaiting_confirmation", replacesOrderId: old, replacedBy: null, source: "chat", subtotal: 220_000 });
    expect(made.history.map((h) => h.note)).toEqual([`Pengganti pesanan #${old}`]);
    expect((await getOrder(s.owner, old))!.history.map((h) => [h.fromStatus, h.toStatus, h.note])).toEqual([["awaiting_confirmation", "cancelled", "Diubah menjadi pesanan baru"]]);
    expect((await platform.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, old))).map((a) => [a.variantId, a.delta, a.reason])).toEqual([[s.variantId, 3, `Pesanan diubah #${old}: Diubah menjadi pesanan baru`]]);
    expect((await listOrders(s.owner)).orders.map((o) => [o.id, o.replacedBy])).toEqual([[orderId, null], [old, orderId]]);
  });

  it("the pieces the old order holds count as stock, in the form and at the save; one more than that is refused", async () => {
    const s = await makeStore("ubah-a", { stock: 5 });
    const old = await place(s, 5);
    expect(await stockOf(s.variantId)).toBe(0);
    const r = (await orderToReplace(s.owner, old))!;
    expect(r).toMatchObject({ closed: null, replacedBy: null, paymentMethod: "cod", courierCode: "JNE", voucherCode: null, affiliate: false });
    expect([...r.held]).toEqual([[s.variantId, 5]]);
    expect(await chatOrderFrom(s.owner, old)).toMatchObject({ items: [], missing: ["Kaos ubah-a · M"] }); // "Pesan lagi", as before
    expect(await chatOrderFrom(s.owner, old, r.held)).toMatchObject({ items: [{ variantId: s.variantId, quantity: 5 }], missing: [] });
    expect((await chatOrderDraft(s.owner, [{ variantId: s.variantId, quantity: 5 }], r.held)).lines[0]!.stock).toBe(5);
    expect((await chatOrderChoices(s.owner, "", r.held))[0]!.stock).toBe(5);
    const before = await snapshot(old);
    expect(await code(replace(s.owner, old, change([{ variantId: s.variantId, quantity: 6 }])))).toBe("out_of_stock");
    expect(await snapshot(old)).toEqual(before);
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 5 }], { shippingAddress: "Jl. Pindah No. 2, Bandung" }));
    expect(await stockOf(s.variantId)).toBe(0);
    expect((await orderOf(orderId)).shippingAddress).toBe("Jl. Pindah No. 2, Bandung");
  });

  it("a refusal at any later step leaves the old order exactly as it was", async () => {
    const s = await makeStore("ubah-a", { stock: 10 });
    const old = await place(s, 2, { buyerEmail: "budi@contoh.example" });
    const before = await snapshot(old);
    const jobs = async () => (await admin.execute(sql`select count(*)::int as n from job`) as unknown as { n: number }[])[0]!.n;
    const queued = await jobs();
    const two = [{ variantId: s.variantId, quantity: 2 }];
    expect(await code(replace(s.owner, old, change(two), 1))).toBe("total_changed"); // thrown after the old order was ended and the stock taken
    expect(await code(replace(s.owner, old, change(two, { voucherCode: "TIDAKADA" })))).toBe("voucher_unavailable");
    expect(await code(replace(s.owner, old, change(two, { courier: "TIDAKADA" })))).not.toBe("ok");
    expect(await code(replace(s.owner, old, change([{ variantId: 999_999, quantity: 1 }])))).toBe("not_found");
    expect(await snapshot(old)).toEqual(before);
    expect(await jobs()).toBe(queued); // no mail either
  });

  it("a double submit gives one order, at once or later; two tabs give one order and one refusal that names it", async () => {
    const s = await makeStore("ubah-a", { stock: 10 });
    const old = await place(s, 2);
    const raw = change([{ variantId: s.variantId, quantity: 3 }]);
    const all = await Promise.all(Array.from({ length: 4 }, () => replace(s.owner, old, structuredClone(raw))));
    expect(new Set(all.map((r) => r.orderId)).size).toBe(1);
    expect(await replace(s.owner, old, structuredClone(raw))).toEqual({ orderId: all[0]!.orderId, replayed: true });
    expect(await code(placeChatOrder(s.owner, structuredClone(raw), fakeProviders))).toBe("idempotency_conflict"); // the same form without its order is another request
    expect(await orders()).toHaveLength(2);
    expect(await stockOf(s.variantId)).toBe(7);

    const tabs = await Promise.all([2, 4].map((quantity) => replace(s.owner, all[0]!.orderId, change([{ variantId: s.variantId, quantity }])).then((r) => r.orderId, (e: { code: string; message: string }) => e)));
    const made = tabs.find((t) => typeof t === "number") as number;
    expect(tabs.find((t) => typeof t !== "number")).toMatchObject({ code: "order_closed", message: `Pesanan #${all[0]!.orderId} sudah diganti pesanan #${made}.` });
    expect(await orders()).toHaveLength(3);
    const [now] = (await getOrder(s.owner, made))!.lines;
    expect(await stockOf(s.variantId)).toBe(10 - now!.quantity);
  });

  it("only an order nobody confirmed, paid or ended: COD waiting or on hold, a transfer without a proof to check", async () => {
    const s = await bankStore("ubah-bank");
    const one = async () => change([{ variantId: s.variantId, quantity: 1 }], { shippingQuote: await quoteFor(s, 1) });
    const held = await transfer(s, 1, { paymentMethod: "cod" });
    await transitionOrder(s.me, held, "hold", { reason: "Belum bisa dihubungi" });
    expect(await code(replace(s.me, held, await one()))).toBe("ok");

    const cod = await transfer(s, 1, { paymentMethod: "cod" });
    await transitionOrder(s.me, cod, "confirm");
    expect(await code(replace(s.me, cod, await one()))).toBe("order_closed");
    expect((await orderToReplace(s.me, cod))!.closed).toContain("tidak bisa diubah lagi");
    await transitionOrder(s.me, cod, "cancel", { reason: "Pembeli berubah pikiran" });
    expect(await code(replace(s.me, cod, await one()))).toBe("order_closed");

    const unpaid = await transfer(s);
    await proof(s, unpaid);
    const before = await snapshot(unpaid);
    expect(await code(replace(s.me, unpaid, await one()))).toBe("proof_waiting"); // the owner too: the money may be there
    expect(await snapshot(unpaid)).toEqual(before);
    expect((await orderToReplace(s.me, unpaid))!.closed).toContain("bukti transfer");

    const open = await transfer(s);
    const { orderId } = await replace(s.me, open, await one());
    expect([(await orderOf(open)).status, (await orderOf(orderId)).replacesOrderId]).toEqual(["cancelled", open]);
  });

  it("a confirmation under way makes the change wait and then lose, without a deadlock", async () => {
    const s = await makeStore("ubah-a", { stock: 10 });
    const old = await place(s, 2);
    const waiting = (n: number) => vi.waitFor(async () => expect(((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[])[0]!.n).toBe(n), { timeout: 5_000, interval: 20 });
    let member!: Promise<string>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`update "order" set status = 'placed', confirmed_at = now() where id = ${old}`);
      member = code(replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }])));
      await waiting(1);
    });
    expect(await member).toBe("order_closed");
    expect((await orderOf(old)).status).toBe("placed");
    expect([await orders().then((o) => o.length), await stockOf(s.variantId)]).toEqual([1, 8]);
  });

  it("changes crossing storefront orders of the same goods never deadlock and never lose a piece", async () => {
    const s = await makeStore("ubah-a", { stock: 100 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 50_000, stock: 100, weightGrams: 500 });
    const olds = [];
    for (let i = 0; i < 4; i++) olds.push(await place(s, 1, {}, second));
    const both = async () => { let c = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add"); c = await setCartLine(s.sf, c, { variantId: second, quantity: 1 }, "add"); return c; };
    const carts = await Promise.all(Array.from({ length: 6 }, both));
    const results = await Promise.all([...olds.map((id) => code(replace(s.owner, id, change([{ variantId: s.variantId, quantity: 1 }, { variantId: second, quantity: 1 }])))), ...carts.map((c) => code(placeOrder(db, c, buyer({ buyerPhone: phone() }), fakeProviders)))]);
    expect(results).toEqual(Array(10).fill("ok"));
    expect([await stockOf(s.variantId), await stockOf(second)]).toEqual([90, 90]);
  });

  it("another store reads nothing and changes nothing, also past row-level security; a member without the capability and an unknown order are refused", async () => {
    const [a, b] = [await makeStore("ubah-a"), await makeStore("ubah-b")];
    const old = await place(a, 1);
    const before = await snapshot(old);
    const mine = () => change([{ variantId: b.variantId, quantity: 1 }]);
    for (const scope of [b.owner, { ...b.owner, exec: platform }]) {
      expect(await orderToReplace(scope, old)).toBeNull();
      expect(await code(replace(scope, old, mine()))).toBe("not_found");
    }
    expect(await code(replace(b.owner, 999_999, mine()))).toBe("not_found");
    const without = { ...a.owner, role: "viewer" } as unknown as SellerScope;
    expect(await code(orderToReplace(without, old))).toBe("forbidden");
    expect(await code(replace(without, old, change([{ variantId: a.variantId, quantity: 1 }])))).toBe("forbidden");
    expect(await snapshot(old)).toEqual(before);
    expect(await stockOf(b.variantId)).toBe(10);
    const staffId = await makeUser("staf");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    expect(await code(replace(await seller(staffId, a.storeId), old, change([{ variantId: a.variantId, quantity: 1 }])))).toBe("ok");
  });

  it("the database refuses a link to an open order, a second link, and any later change of one", async () => {
    const s = await makeStore("ubah-a");
    const [open, old] = [await place(s, 1), await place(s, 1)];
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }]));
    await expect(admin.update(order).set({ replacesOrderId: null }).where(eq(order.id, orderId))).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(admin.update(order).set({ replacesOrderId: old }).where(eq(order.id, open))).rejects.toMatchObject({ cause: { code: "42501" } });
    const copy = (replaces: number) => {
      const { id: _id, ...row } = { ...base };
      return admin.insert(order).values({ ...row, cartId: other, idempotencyKey: randomUUID(), replacesOrderId: replaces });
    };
    const base = await orderOf(orderId);
    const other = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await expect(copy(open)).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(copy(old)).rejects.toMatchObject({ cause: { code: "23505" } });
  });
});

describe("T-222: two members on one order", () => {
  it("a correction saved after the form was opened is not undone: the change is refused and the order stays", async () => {
    const s = await makeStore("ubah-a");
    const old = await place(s, 1);
    const { seenAt } = (await orderToReplace(s.owner, old))!;
    await correctRecipient(s.owner, old, { buyerName: "Budi Baru", buyerPhone: "081211112222", shippingAddress: "Jl. Kenanga No. 7, RT 02/RW 03" });
    const before = await snapshot(old);
    const raw = change([{ variantId: s.variantId, quantity: 2 }]);
    expect(await code(replace(s.owner, old, raw, undefined, seenAt))).toBe("order_changed");
    expect(await snapshot(old)).toEqual(before);
    expect(await code(replace(s.owner, old, raw, undefined, (await orderToReplace(s.owner, old))!.seenAt))).toBe("ok");
  });
});

describe("T-222: what the buyer is told and what is counted", () => {
  const drain = async () => { for (let i = 0; i < 4; i++) await runOnce(platform, { workerId: "t222", batch: 100, providers: fakeProviders }); };
  const mails = async () => (await admin.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox).orderBy(mailOutbox.id));

  it("the buyer gets one message about the change, with what is due now, and no cancellation; the owner too", async () => {
    const s = await makeStore("ubah-a");
    const email = "budi@contoh.example";
    const old = await place(s, 1, { buyerEmail: email });
    await drain();
    const seen = (await mails()).length;
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 2 }], { buyerEmail: email }));
    await drain();
    const fresh = (await mails()).slice(seen);
    const toBuyer = fresh.filter((m) => m.to === email);
    expect(toBuyer.map((m) => m.subject)).toEqual([`Pesanan #${old} di Toko ubah-a diubah menjadi #${orderId}`]);
    expect(toBuyer[0]!.text).toContain(`menggantikan pesanan #${old}, yang tidak berlaku lagi`);
    expect(toBuyer[0]!.text).toContain("× 2");
    expect(fresh.filter((m) => m.to !== email).map((m) => m.subject)).toEqual([`[Toko ubah-a] Pesanan #${old} diubah menjadi #${orderId}`]);
    expect(await getOrderForLink(db, signOrderLink(old))).toMatchObject({ status: "cancelled", replacedBy: orderId });
    expect(decodeURIComponent((await buyerStatusLink(s.owner, old))!.chat)).toContain(`Diganti pesanan #${orderId}`);
  });

  it("changed before the first mail left: the old order sends none at all", async () => {
    const s = await makeStore("ubah-a");
    const email = "budi@contoh.example";
    const old = await place(s, 1, { buyerEmail: email });
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 2 }], { buyerEmail: email }));
    await drain();
    expect((await mails()).map((m) => m.subject).sort()).toEqual([`Pesanan #${old} di Toko ubah-a diubah menjadi #${orderId}`, `[Toko ubah-a] Pesanan #${old} diubah menjadi #${orderId}`].sort());
  });

  it("changed twice before a mail left: the buyer reads which of the orders they know is void", async () => {
    const s = await makeStore("ubah-a");
    const email = "budi@contoh.example";
    const old = await place(s, 1, { buyerEmail: email });
    await drain();
    const seen = (await mails()).length;
    const again = (quantity: number) => change([{ variantId: s.variantId, quantity }], { buyerEmail: email });
    const second = (await replace(s.owner, old, again(2))).orderId;
    const third = (await replace(s.owner, second, again(3))).orderId;
    await drain();
    expect((await mails()).slice(seen).filter((m) => m.to === email).map((m) => m.subject)).toEqual([`Pesanan #${old} di Toko ubah-a diubah menjadi #${third}`]);
    const fourth = (await replace(s.owner, third, again(1))).orderId;
    await drain();
    expect((await mails()).at(-1)!.text + (await mails()).at(-2)!.text).toContain(`menggantikan pesanan #${third}`);
    expect(fourth).toBeGreaterThan(third);
  });

  it("another or no address on the new order: the old address hears that its order ended, and nothing of the new one", async () => {
    const s = await makeStore("ubah-a", { stock: 50 });
    for (const next of ["baru@contoh.example", undefined]) {
      const old = await place(s, 1, { buyerEmail: "lama@contoh.example" });
      await drain();
      const seen = (await mails()).length;
      const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 2 }], { buyerEmail: next }));
      await drain();
      const fresh = (await mails()).slice(seen);
      const toOld = fresh.filter((m) => m.to === "lama@contoh.example");
      expect(toOld.map((m) => m.subject)).toEqual([`Pesanan #${old} dibatalkan`]);
      expect(toOld[0]!.text).not.toContain(`#${orderId}`);
      expect(fresh.filter((m) => m.to === next)).toHaveLength(next ? 1 : 0);
    }
  });

  it("a replaced order is no COD risk of that phone and no cancellation in any figure; a real one still is", async () => {
    const s = await makeStore("ubah-a", { stock: 50 });
    const same = "081299990001";
    const old = await place(s, 1, { buyerPhone: same });
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 2 }], { buyerPhone: same }));
    const later = new Date(Date.now() + 1000);
    const range = { from: new Date(Date.now() - 86_400_000), to: later };
    expect((await codRisks(s.owner, [orderId])).get(orderId)!.map((r) => r.code)).not.toContain("repeat_cancelled");
    const board = await sellerDashboard(s.owner, "7d", later);
    expect(board.kpi).toMatchObject({ total: 1, orders: 1, cancelled: 0, goodsRevenue: 200_000, cod: { total: 1, cancelled: 0 } });
    expect(board.money.orderValue.orders).toBe(1);
    expect(board.money.states.cancelled.orders).toBe(0);
    expect((await sellerTrend(s.owner, "7d", later)).totals).toMatchObject({ orders: 1, cancelled: 0 });
    expect((await sellerAnalytics(s.owner, "7d", later)).totals).toMatchObject({ orders: 1, cancelled: 0 });
    expect((await sellerIncome(s.owner, { range })).rows.map((r) => r.orderId)).toEqual([orderId]);
    const list = await listCustomers(s.owner);
    expect(list.customers.map((c) => [c.orders, c.cancelled, c.segments])).toEqual([[1, 0, ["new"]]]);
    const id = (await customerIdOfOrder(s.owner, old))!;
    expect((await getCustomer(s.owner, id))!.orders.map((o) => [o.id, o.replacedBy])).toEqual([[orderId, null], [old, orderId]]);
    expect((await orderStatusCounts(s.owner, { real: true })).cancelled).toBe(0); // the list behind the figure
    expect((await orderStatusCounts(s.owner)).cancelled).toBe(1); // the plain list still shows it
    expect((await orderStatusCounts(s.owner, { kept: true })).cancelled).toBe(0); // "Pembatalan & retur" does not
    expect(await orderTotals(s.owner, { period: "today" })).toEqual({ orders: 1, billIdr: (await getOrder(s.owner, orderId))!.billIdr });

    await transitionOrder(s.owner, orderId, "reject", { reason: "Pembeli batal pesan" });
    const next = await place(s, 1, { buyerPhone: same });
    expect((await codRisks(s.owner, [next])).get(next)!.find((r) => r.code === "repeat_cancelled")!.message).toContain("1 pesanan");
    expect((await sellerDashboard(s.owner, "7d", new Date(Date.now() + 1000))).kpi.cancelled).toBe(1);
  });

  it("a replaced order does not count towards the usual COD amount: two sales are too few to call a third one high", async () => {
    const s = await makeStore("ubah-a", { stock: 50 });
    await place(s, 1);
    await replace(s.owner, await place(s, 1), change([{ variantId: s.variantId, quantity: 1 }]));
    const high = async (id: number) => (await codRisks(s.owner, [id])).get(id)!.some((r) => r.code === "high_amount");
    const large = await place(s, 5);
    expect(await high(large)).toBe(false);
    await place(s, 1); // the third sale makes a usual amount
    expect(await high(large)).toBe(true);
  });

  it("nothing of the affiliate or the ad goes along: the commission is void, one Purchase stands, and the form can say so before", async () => {
    const s = await makeStore("ubah-a", { stock: 50 });
    await openStore(s, 1_000);
    const a = await makeAffiliate();
    await member(a, s);
    await affiliateCode(a, "HEMAT10");
    await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "EAAB-tok", enabled: true });
    const { orderId: old } = await buy(s, { code: "HEMAT10" });
    expect((await orderToReplace(s.owner, old))!.affiliate).toBe(true);
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }]));
    expect((await platform.select().from(affiliateCommission)).map((c) => [c.orderId, c.status])).toEqual([[old, "void"]]);
    expect((await platform.select().from(signalEvent)).filter((e) => e.eventName === "Purchase").map((e) => e.orderId)).toEqual([old]);
    expect((await orderToReplace(s.owner, orderId))!.affiliate).toBe(false);
  });

  it("the use of a voucher or a flash sale is not given back (D-117): the form names the voucher, and a use that is gone refuses the change with the old order intact", async () => {
    const s = await makeStore("ubah-a", { stock: 50 });
    const window = { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) };
    await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, code: "SEKALI", usageLimit: 1, ...window });
    const old = await place(s, 1, { voucherCode: "SEKALI" });
    expect((await orderToReplace(s.owner, old))!.voucherCode).toBe("SEKALI");
    const before = await snapshot(old);
    expect(await code(replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }], { voucherCode: "SEKALI" })))).toBe("voucher_unavailable");
    expect(await snapshot(old)).toEqual(before);
    const { orderId } = await replace(s.owner, old, change([{ variantId: s.variantId, quantity: 1 }]));
    expect((await orderOf(orderId)).goodsDiscount).toBe(0);
    expect((await platform.select().from(discount))[0]!.usedCount).toBe(1);

    await saveFlashSale(s.owner, { title: "Kilat", startsAt: window.startsAt.toISOString(), endsAt: window.endsAt.toISOString(), items: [{ variantId: s.variantId, salePriceIdr: 60_000, stockCap: 3 }] });
    const flash = await place(s, 2);
    expect([(await orderToReplace(s.owner, flash))!.flash, (await orderToReplace(s.owner, orderId))!.flash]).toEqual([true, false]);
    expect(await code(replace(s.owner, flash, change([{ variantId: s.variantId, quantity: 2 }])))).toBe("flash_stock");
    expect(await code(replace(s.owner, flash, change([{ variantId: s.variantId, quantity: 1 }])))).toBe("ok");
    expect((await platform.select().from(flashSaleItem))[0]!.soldCount).toBe(3);
  });
});
