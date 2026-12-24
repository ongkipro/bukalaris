import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { affiliateAttribution, affiliateCommission } from "../src/affiliate/schema-affiliate.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { saveFlashSale, saveVoucher } from "../src/promotions/manage.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer, expireBankTransferOrders } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { cart, checkoutSession, digitalGrant, mailOutbox, membership, order, orderFinancials, orderLine, orderSignalContext, orderStatusHistory, signalEvent, variant } from "../src/schema.ts";
import { createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { chatOrderChoices, chatOrderDraft, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { checkoutTotals, placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { sellerProducts, sellerTraffic, sellerTrend } from "../src/seller/commerce/insights.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { getOrder, orderMails, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { recordTraffic } from "../src/storefront/traffic.ts";
import { addVariant, admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";

// T-182, C49: an order the buyer placed by chat, entered by a store member through the checkout's own calculation and transaction. C50: its mails.

process.env.INTEGRATION_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
const { paymentChannel: _online, ...details } = buyer();
let phones = 0;
/** What the member's form sends; a fresh buyer each time, so no per-phone limit decides a test. */
const chat = (items: { variantId: number; quantity: number }[], over: Record<string, unknown> = {}) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: `0817${String(++phones).padStart(8, "0")}`, items, ...over });
const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;
const orders = () => platform.select().from(order).orderBy(order.id);
async function staffOf(s: Store) {
  const id = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return seller(id, s.storeId);
}
/** A store on its own courier account with a bank account listed: how an invited store sells at launch. */
async function ownStore(slug: string) {
  const s = await makeStore(slug, { price: 125_000 });
  const me: SellerScope = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T182-MENGANTAR-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  return { ...s, me };
}
/** Everything an order froze except what must differ between two orders. */
async function frozen(orderId: number) {
  const [o] = await platform.select().from(order).where(eq(order.id, orderId));
  const [f] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, orderId));
  const lines = (await platform.select().from(orderLine).where(eq(orderLine.orderId, orderId)).orderBy(orderLine.variantId)).map(({ orderId: _o, ...l }) => l);
  const { id: _i, cartId: _c, idempotencyKey: _k, requestHash: _h, source: _s, createdAt: _a, updatedAt: _u, ...rest } = o!;
  return { order: rest, lines, financials: Object.fromEntries(Object.entries(f!).filter(([k]) => !["id", "orderId", "createdAt"].includes(k))) };
}

describe("C49: an order taken by chat", () => {
  it.each(["cod", "bank_transfer"] as const)("%s: every amount, line and frozen figure equals the storefront order with the same input, and the total shown before", async (paymentMethod) => {
    const s = await ownStore(`samakan-${paymentMethod === "cod" ? "cod" : "bank"}`);
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 77_500, stock: 9, weightGrams: 700 });
    const items = [{ variantId: second, quantity: 3 }, { variantId: s.variantId, quantity: 2 }];
    // A price that only the server knows: the flash sale applies to both orders.
    await saveFlashSale(s.owner, { title: "Kilat", startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString(), items: [{ variantId: second, salePriceIdr: 60_000, stockCap: null }] });
    const draft = await chatOrderDraft(s.owner, items);
    const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, draft);
    const shown = (await checkoutTotals(s.sf, draft.lines, quote.options)).couriers.JNE!;
    const same = { paymentMethod, buyerEmail: "budi@example.test", buyerPhone: "081234567890", shippingQuote: formatShippingQuote(quote.options) };

    let cartId: string | undefined;
    for (const i of items) cartId = await setCartLine(s.sf, cartId, i, "add");
    const web = await placeOrder(db, cartId, buyer(same), fakeProviders);
    const byChat = await placeChatOrder(s.me, chat(items, same), fakeProviders);
    expect(byChat.orderId).not.toBe(web.orderId);
    const [a, b] = [await frozen(web.orderId), await frozen(byChat.orderId)];
    expect(b).toEqual(a);
    expect(b.order).toMatchObject({ subtotal: 482_500, goodsDiscount: 52_500, status: paymentMethod === "cod" ? "awaiting_confirmation" : "awaiting_payment" });
    const bill = (await getOrder(s.me, byChat.orderId))!.money!.billIdr;
    expect(bill).toBe((paymentMethod === "cod" ? shown.cod! : shown.prepaid).total);
    if (paymentMethod === "cod") expect(bill).toBeGreaterThan(b.order.total); // the COD fee the buyer bears is part of what was shown
    expect([await stockOf(s.variantId), await stockOf(second)]).toEqual([10 - 4, 9 - 6]);
  });

  it("carries the source `chat` and the member's name; the seller confirms it in the usual step", async () => {
    const s = await makeStore("toko-a");
    const staff = await staffOf(s);
    const { orderId } = await placeChatOrder(staff, chat([{ variantId: s.variantId, quantity: 1 }]));
    expect(await getOrder(s.owner, orderId)).toMatchObject({ source: "chat", status: "awaiting_confirmation", history: [{ fromStatus: "awaiting_confirmation", toStatus: "awaiting_confirmation", actorName: "staf", note: "Pesanan dari chat" }] });
    await transitionOrder(s.owner, orderId, "confirm");
    expect((await getOrder(s.owner, orderId))!.status).toBe("placed");
    // A storefront order names nobody and never becomes a chat order.
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add", "chat");
    const web = await placeOrder(db, cartId, buyer());
    expect(await getOrder(s.owner, web.orderId)).toMatchObject({ source: null, history: [] });
  });

  it("a double submit gives one order, at once or later; the same key with other content is refused", async () => {
    const s = await makeStore("toko-a");
    const input = chat([{ variantId: s.variantId, quantity: 2 }]);
    const all = await Promise.all(Array.from({ length: 5 }, () => placeChatOrder(s.owner, structuredClone(input))));
    expect(new Set(all.map((r) => r.orderId)).size).toBe(1);
    expect(all.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await placeChatOrder(s.owner, structuredClone(input))).toEqual({ orderId: all[0]!.orderId, replayed: true });
    expect(await code(placeChatOrder(s.owner, { ...input, items: [{ variantId: s.variantId, quantity: 3 }] }))).toBe("idempotency_conflict");
    expect(await code(placeChatOrder(s.owner, { ...input, buyerName: "Orang Lain" }))).toBe("idempotency_conflict");
    expect(await orders()).toHaveLength(1);
    expect(await stockOf(s.variantId)).toBe(8);
    expect(await platform.select().from(orderStatusHistory)).toHaveLength(1);
  });

  it("another store's variant is refused, alone or beside an own one, and is never offered or priced", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    for (const items of [[{ variantId: b.variantId, quantity: 1 }], [{ variantId: a.variantId, quantity: 1 }, { variantId: b.variantId, quantity: 1 }]])
      expect(await code(placeChatOrder(a.owner, chat(items)))).toBe("not_found");
    expect(await orders()).toEqual([]);
    expect(await platform.select().from(cart)).toEqual([]);
    expect([await stockOf(a.variantId), await stockOf(b.variantId)]).toEqual([10, 10]);
    expect((await chatOrderDraft(a.owner, [{ variantId: a.variantId, quantity: 1 }, { variantId: b.variantId, quantity: 1 }])).lines.map((l) => l.variantId)).toEqual([a.variantId]);
    expect((await chatOrderChoices(a.owner, "")).map((l) => l.variantId)).toEqual([a.variantId]);
    expect(await chatOrderChoices(a.owner, "toko-b")).toEqual([]);
  });

  it("the choices hold whole products: every variant of one, and none of a product that would be cut at 100", async () => {
    const s = await makeStore("toko-a");
    const add = (productId: number, n: number) => admin.execute(sql`insert into variant (store_id, product_id, title, price, stock, weight_grams) select ${s.storeId}, ${productId}, 'V' || g, 1000, 1, 500 from generate_series(1, ${n}::int) g`);
    await add(s.productId, 11);
    expect((await chatOrderChoices(s.owner, "")).map((l) => l.productId)).toEqual(Array(12).fill(s.productId));
    const [big] = (await admin.execute(sql`insert into product (store_id, slug, title, status) select store_id, 'besar', 'Besar', status from product where id = ${s.productId} returning id`)) as unknown as [{ id: string }];
    await add(Number(big.id), 95);
    const choices = await chatOrderChoices(s.owner, "");
    expect([choices.length, new Set(choices.map((l) => l.productId))]).toEqual([95, new Set([Number(big.id)])]);
  });

  it("a member without the order capability and a store whose console is read-only are refused before anything is written", async () => {
    const s = await makeStore("toko-a");
    const items = [{ variantId: s.variantId, quantity: 1 }];
    const without = { ...(await staffOf(s)), role: "viewer" } as unknown as SellerScope; // no role lacks `orders.fulfill` today
    const readOnly: SellerScope = { ...s.owner, billing: { ...s.owner.billing, writable: false } };
    expect(await code(placeChatOrder(without, chat(items)))).toBe("forbidden");
    expect(await code(chatOrderDraft(without, items))).toBe("forbidden");
    expect(await code(chatOrderChoices(without, ""))).toBe("forbidden");
    expect(await code(placeChatOrder(readOnly, chat(items)))).toBe("billing_read_only");
    expect(await platform.select().from(cart)).toEqual([]);
    expect(await orders()).toEqual([]);
  });

  it("stock never goes below zero, also against storefront buyers at the same moment", async () => {
    const s = await makeStore("toko-a", { stock: 3 });
    expect(await code(placeChatOrder(s.owner, chat([{ variantId: s.variantId, quantity: 4 }])))).toBe("out_of_stock");
    expect([await stockOf(s.variantId), (await orders()).length]).toEqual([3, 0]);
    const carts = await Promise.all(Array.from({ length: 4 }, () => setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add")));
    const done = await Promise.allSettled([
      ...carts.map((c, i) => placeOrder(db, c, buyer({ buyerPhone: `08130000000${i}` }))),
      ...carts.map(() => placeChatOrder(s.owner, chat([{ variantId: s.variantId, quantity: 1 }]))),
    ]);
    expect(done.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(done.flatMap((r) => (r.status === "rejected" ? [r.reason.code] : []))).toEqual(Array(5).fill("out_of_stock"));
    expect([await stockOf(s.variantId), (await orders()).length]).toEqual([0, 3]);
  });

  it("tells the member what to do, never to contact the seller", async () => {
    const s = await makeStore("toko-a");
    // Its own bank account ends shipping on the platform's account; its own courier account is not there yet.
    const me = bindSession(s.owner, await sessionOf(s.ownerId));
    await acceptSellerTerms(me, { version: 1, agreed: true });
    await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
    const refused = await placeChatOrder(me, chat([{ variantId: s.variantId, quantity: 1 }])).catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "shipping_not_ready", message: "Pengiriman toko belum siap. Lengkapi di menu Pengiriman." });
  });

  it("a digital product goes by transfer without an address, and needs the buyer's email", async () => {
    const s = await ownStore("digital");
    const id = await createProduct(s.me, { title: "Kursus", kind: "digital", status: "draft", variant: { title: "Akses", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, id, { url: "https://materi.example/kursus", label: "Materi" });
    await updateProduct(s.me, id, { title: "Kursus", description: "", kind: "digital", status: "active", slug: null });
    const { lines, hasPhysical } = await chatOrderDraft(s.me, [{ variantId: (await chatOrderChoices(s.me, "Kursus"))[0]!.variantId, quantity: 1 }]);
    expect(hasPhysical).toBe(false);
    // What the form sends without a parcel: the shipping fields are there and empty.
    const input = (over: Record<string, unknown>) => chat([{ variantId: lines[0]!.variantId, quantity: 1 }], { shippingAddress: "", destinationAreaId: "", destinationAreaLabel: "", courier: "", shippingQuote: "", paymentMethod: "bank_transfer", ...over });
    expect(await code(placeChatOrder(s.me, input({ buyerEmail: "" }), fakeProviders))).toBe("email_required");
    expect(await code(placeChatOrder(s.me, input({ buyerEmail: "budi@example.test", paymentMethod: "cod" }), fakeProviders))).toBe("cod_unavailable_digital");
    const { orderId } = await placeChatOrder(s.me, input({ buyerEmail: "budi@example.test" }), fakeProviders);
    const shown = (await checkoutTotals(s.sf, lines, [])).digital!.total;
    expect(await getOrder(s.me, orderId)).toMatchObject({ source: "chat", status: "awaiting_payment", total: shown, shippingFee: 0, shippingAddress: null, money: { billIdr: shown } });
  });

  it("a voucher that covers the whole bill settles a transfer order at once: paid, access given, nothing asked and nothing to expire; one rupiah left still waits", async () => {
    const s = await ownStore("gratis");
    const id = await createProduct(s.me, { title: "Kursus", kind: "digital", status: "draft", variant: { title: "Akses", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, id, { url: "https://materi.example/kursus", label: "Materi" });
    await updateProduct(s.me, id, { title: "Kursus", description: "", kind: "digital", status: "active", slug: null });
    const variantId = (await chatOrderChoices(s.me, "Kursus"))[0]!.variantId;
    const during = { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) };
    const all = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 10_000, ...during });
    const most = await saveVoucher(s.owner, { kind: "percent", scope: "all", value: 9_999, ...during });
    const digital = (voucherCode: string) => ({ shippingAddress: "", destinationAreaId: "", destinationAreaLabel: "", courier: "", shippingQuote: "", paymentMethod: "bank_transfer", buyerEmail: "budi@example.test", voucherCode });
    const byChat = await placeChatOrder(s.me, chat([{ variantId, quantity: 1 }], digital(all.code)), fakeProviders);
    const web = await placeOrder(db, await setCartLine(s.sf, undefined, { variantId, quantity: 1 }, "add"), buyer({ ...digital(all.code), buyerPhone: "081700009999" }), fakeProviders);
    const waits = await placeChatOrder(s.me, chat([{ variantId, quantity: 1 }], digital(most.code)), fakeProviders);
    await withoutGuard("order_bank_transfer", "order_bank_transfer_append_only", () => admin.execute(sql`update order_bank_transfer set expires_at = created_at + interval '1 millisecond'`));
    await expireBankTransferOrders(platform);
    for (const { orderId } of [byChat, web]) {
      const o = (await getOrder(s.me, orderId))!;
      expect(o).toMatchObject({ total: 0, status: "completed" });
      expect(o.paidAt).not.toBeNull();
      expect(await platform.select().from(digitalGrant).where(eq(digitalGrant.orderId, orderId))).toHaveLength(1);
    }
    expect((await getOrder(s.me, waits.orderId))!.status).toBe("cancelled");
    await runOnce(platform, { workerId: "t182", batch: 100 });
    const mails = await platform.select().from(mailOutbox);
    const settled = (toBuyer: boolean) => mails.filter((m) => (m.toEmail === "budi@example.test") === toBuyer && m.textBody.includes("Voucher menutup"));
    expect([settled(true).length, settled(false).length]).toEqual([2, 2]); // both orders, to the buyer and to the owner
  });

  it("takes no typed price or discount, affiliate code or online channel, no repeated item, and nothing that is not on sale", async () => {
    const s = await makeStore("toko-a");
    const items = [{ variantId: s.variantId, quantity: 1 }];
    for (const over of [{ total: 1 }, { items: [{ ...items[0]!, price: 1 }] }, { shippingFee: 0 }, { goodsDiscount: 1000 }, { affiliateCode: "BUDI" }, { paymentChannel: "VABCA" }, { source: "direct" }, { paymentMethod: "manual_transfer" }, { items: [] }, { items: [items[0]!, items[0]!] }, { items: [{ variantId: s.variantId, quantity: 0 }] }])
      expect([over, await code(placeChatOrder(s.owner, chat(items, over)))]).toEqual([over, "ZodError"]);
    expect(await code(placeChatOrder(s.owner, chat(items, { courier: "gratis" })))).toBe("courier");
    await updateProduct(s.owner, s.productId, { title: "Kaos", status: "archived" });
    expect(await code(placeChatOrder(s.owner, chat(items)))).toBe("not_found");
    expect(await orders()).toEqual([]);
  });

  it("sends no ad signal, neither at the order nor when the transfer is confirmed, and leaves no commission or abandoned checkout", async () => {
    const s = await ownStore("tanpa-sinyal");
    await saveDestination(s.me, "meta", { pixelId: "123456789012345", token: "EAAB-tok", enabled: true });
    const items = [{ variantId: s.variantId, quantity: 1 }];
    const events = async () => (await platform.select().from(signalEvent)).map((e) => e.orderId);
    const cartId = await setCartLine(s.sf, undefined, items[0]!, "add");
    const shippingQuote = formatShippingQuote((await shippingOptions(s.sf, DESTINATION.destinationAreaId, await chatOrderDraft(s.me, items))).options);
    const web = await placeOrder(db, cartId, buyer({ shippingQuote }), fakeProviders);
    expect(await events()).toEqual([web.orderId]); // the destination works
    await placeChatOrder(s.me, chat(items, { shippingQuote }), fakeProviders);
    const transfer = await placeChatOrder(s.me, chat(items, { paymentMethod: "bank_transfer", shippingQuote }), fakeProviders);
    await confirmBankTransfer(s.me, { orderId: transfer.orderId, reason: "dana masuk di mutasi BCA" });
    expect((await getOrder(s.me, transfer.orderId))!.status).toBe("placed");
    expect(await events()).toEqual([web.orderId]);
    for (const table of [orderSignalContext, affiliateAttribution, affiliateCommission, checkoutSession]) expect(await platform.select().from(table)).toEqual([]);
  });

  it("counts in the sales by source and never in a conversion", async () => {
    const s = await makeStore("toko-a");
    const now = new Date();
    const { orderId } = await placeChatOrder(s.owner, chat([{ variantId: s.variantId, quantity: 2 }]));
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add", "direct");
    await placeOrder(db, cartId, buyer());
    const catalogId = (await platform.query.product.findFirst({ where: (p, { eq }) => eq(p.id, s.productId) }))!.catalogId;
    for (const step of ["visit", "visit", "visit", "visit"]) await recordTraffic(s.sf, { step, source: "direct", device: "phone" }, now);
    for (let i = 0; i < 20; i++) await recordTraffic(s.sf, { step: "product", source: "direct", device: "phone", product: catalogId }, now);
    const later = new Date(Date.now() + 1000);
    const traffic = await sellerTraffic(s.owner, "7d", later);
    expect(traffic.sources).toEqual([
      { source: "chat", visits: null, orders: 1, valueIdr: 200_000, conversionBps: null },
      { source: "direct", visits: 4, orders: 1, valueIdr: 100_000, conversionBps: 2500 },
    ]);
    expect(traffic.funnel!.at(-1)).toEqual({ step: "order", count: 1 });
    const trend = await sellerTrend(s.owner, "7d", later);
    expect(trend.totals).toMatchObject({ orders: 2, visits: 4, conversionBps: 2500 });
    expect(trend.points.at(-1)).toMatchObject({ orders: 2, chatOrders: 1 });
    expect((await sellerProducts(s.owner, "7d", later)).rows[0]).toMatchObject({ orders: 2, conversionBps: 500 });
    expect((await getOrder(s.owner, orderId))!.source).toBe("chat");
  });
});

describe("C50: did the buyer's mails go out", () => {
  it("one row per buyer mail with a plain state; nothing for another store or an erased buyer", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const { orderId } = await placeChatOrder(a.owner, chat([{ variantId: a.variantId, quantity: 1 }], { buyerEmail: "budi@pribadi.example" }));
    expect(await orderMails(a.owner, orderId)).toEqual([]);
    await runOnce(platform, { workerId: "test", providers: fakeProviders });
    const [mail, ...more] = await orderMails(await staffOf(a), orderId);
    expect(more).toEqual([]);
    expect(mail).toMatchObject({ subject: expect.stringContaining(`#${orderId}`), status: "pending" });
    expect(Math.abs(mail!.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
    expect(JSON.stringify(mail)).not.toContain("pribadi");
    await platform.update(mailOutbox).set({ deliveryStatus: "bounced" }).where(eq(mailOutbox.id, mail!.id));
    expect((await orderMails(a.owner, orderId))[0]!.status).toBe("failed");
    expect(await orderMails(b.owner, orderId)).toEqual([]);
    await redactOrders(a.owner, { orderIds: [orderId], override: true, reason: "permintaan pembeli" });
    expect(await orderMails(a.owner, orderId)).toEqual([]);
  });
});
