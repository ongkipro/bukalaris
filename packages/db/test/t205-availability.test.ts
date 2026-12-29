import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { jakartaDate } from "../src/billing/period.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { saveFlashSale, setPromotionStatus } from "../src/promotions/manage.ts";
import { flashPrices, storefrontPromotions } from "../src/promotions/storefront.ts";
import { flashSale } from "../src/promotions/schema-promotions.ts";
import { auditLog, media, membership, order, orderSignalContext, signalEvent, store, variant } from "../src/schema.ts";
import { captureCheckoutSession, getAbandonedCarts, sweepCheckoutSessions } from "../src/seller/commerce/abandoned.ts";
import { getProduct, listCatalogHistory, productPage, setVariantHidden, updateVariant } from "../src/seller/commerce/catalog.ts";
import { chatOrderChoices, chatOrderFrom, chatOrderFromCart, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { checkoutPromotionPreview, checkoutSummary, placeOrder } from "../src/seller/commerce/checkout.ts";
import { correctVariant, variantChoices } from "../src/seller/commerce/order-corrections.ts";
import { getOrder, transitionOrder } from "../src/seller/commerce/orders.ts";
import { getStorefrontStore, listPublishedProductPage } from "../src/storefront/content.ts";
import { feedItems } from "../src/storefront/feeds.ts";
import { appendBlock, createLandingPage, getLandingPage, getPublishedLandingPage, newBlock, publishLandingPage, saveDraft } from "../src/storefront/landing.ts";
import { PAUSE_MAX_DAYS, PAUSE_MESSAGE_MAX, pausedUntil, pauseStore, reopenStore, reopensOn } from "../src/storefront/pause.ts";
import { saveDestination } from "../src/storefront/signals.ts";
import { getCart, getPublishedProduct, setCartLine } from "../src/storefront/storefront.ts";
import { addVariant, admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";

// T-205, lane g-avail: N-16 a variant can be hidden, R-05 a store can close for a holiday.

type Store = Awaited<ReturnType<typeof makeStore>>;
type Tx = Parameters<Parameters<typeof withStore>[2]>[0];
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? e.name ?? String(e));
const { paymentChannel: _online, ...details } = buyer();
let phones = 0;
const phone = () => `0821${String(++phones).padStart(8, "0")}`;
const cartOf = (s: Store, variantId = s.variantId, quantity = 1) => setCartLine(s.sf, undefined, { variantId, quantity }, "add");
const order1 = (cartId: string) => placeOrder(db, cartId, buyer({ buyerPhone: phone() }));
const chat = (variantId: number) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items: [{ variantId, quantity: 1 }] });
const row = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!;
const orders = () => platform.select().from(order);
const day = (ahead: number) => jakartaDate(new Date(Date.now() + ahead * 86_400_000));
const window = (from = -3_600_000) => ({ startsAt: new Date(Date.now() + from), endsAt: new Date(Date.now() + 7_200_000) });
const waiting = async () => ((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[])[0]!.n;
const queued = (n: number) => expect.poll(waiting, { timeout: 4_000, interval: 20 }).toBe(n);
const as = (s: SellerScope, tx: Tx) => ({ ...s, exec: tx }) as SellerScope;
/** A transaction that did its work and stays open until `release`. */
async function open(storeId: number, work: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let ready!: () => void;
  const done = new Promise<void>((r) => { ready = r; });
  const all = withStore(db, storeId, async (tx) => { await work(tx); ready(); await gate; });
  await Promise.race([done, all]);
  return async () => { release(); await all; };
}
/** The store's shirt in M and a cheaper L. */
async function shirt(slug = "t205-a") {
  const s = await makeStore(slug, { price: 100_000, stock: 10 });
  const l = await addVariant(s.owner, s.productId, { title: "L", price: 60_000, stock: 5, weightGrams: 1000 });
  const id = typeof l === "number" ? l : (await platform.select().from(variant).where(and(eq(variant.productId, s.productId), eq(variant.title, "L"))))[0]!.id;
  return { ...s, l: id };
}

describe("N-16: a hidden variant", () => {
  it("is gone from every place a buyer or the seller could sell it, and comes back whole", async () => {
    const s = await shirt();
    await platform.insert(media).values({ storeId: s.storeId, productId: s.productId, position: 0, alt: "", mime: "image/jpeg", width: 800, height: 800, bytes: 1000 });
    const page = await createLandingPage(s.owner, { title: "Promo", slug: "promo" });
    const draft = (await getLandingPage(s.owner, page))!;
    await publishLandingPage(s.owner, page, await saveDraft(s.owner, page, draft.draftRevisionId!, appendBlock(draft.draft.document, { ...newBlock("order"), productId: s.productId } as never)));
    const catalogId = (await getProduct(s.owner, s.productId))!.catalogId;
    const seen = async () => ({
      product: (await getPublishedProduct(s.sf, catalogId))!.variants.map((v) => v.title),
      landing: (await getPublishedLandingPage(s.sf, "promo"))!.product!.variants.map((v) => v.title),
      feed: (await feedItems(s.sf)).items.length,
      from: (await listPublishedProductPage(s.sf, {}, "newest")).products[0]!.minPrice,
      chat: (await chatOrderChoices(s.owner, "")).map((l) => l.variantTitle),
      list: (await productPage(s.owner)).products.map((p) => [p.stock, p.minPrice])[0],
      cart: await code(cartOf(s, s.l)),
      byChat: await code(placeChatOrder(s.owner, chat(s.l))),
    });
    const all = { product: ["M", "L"], landing: ["M", "L"], feed: 2, from: 60_000, chat: ["M", "L"], list: [15, 60_000], cart: "ok", byChat: "ok" };
    expect(await seen()).toEqual(all);
    await setVariantHidden(s.owner, s.l, true);
    expect(await seen()).toEqual({ product: ["M"], landing: ["M"], feed: 1, from: 100_000, chat: ["M"], list: [10, 100_000], cart: "not_found", byChat: expect.stringMatching(/not_found|unavailable/) });
    await setVariantHidden(s.owner, s.l, false);
    expect(await seen()).toEqual({ ...all, list: [14, 60_000] }); // one was sold by chat above
  });

  it("in an open cart: the line says so, checkout refuses, and the buyer can take it out", async () => {
    const s = await shirt();
    const cartId = await cartOf(s, s.l);
    await setCartLine(s.sf, cartId, { variantId: s.variantId, quantity: 1 }, "add");
    await setVariantHidden(s.owner, s.l, true);
    expect((await getCart(s.sf, cartId)).lines.map((l) => [l.variantTitle, l.available, l.variantHidden])).toEqual([["M", true, false], ["L", false, true]]);
    expect(await code(order1(cartId))).toBe("unavailable");
    expect([await orders(), (await row(s.l)).stock]).toEqual([[], 5]);
    expect(await code(setCartLine(s.sf, cartId, { variantId: s.l, quantity: 2 }, "set"))).toBe("not_found");
    await setCartLine(s.sf, cartId, { variantId: s.l, quantity: 0 }, "set");
    expect(await code(order1(cartId))).toBe("ok");
  });

  it("an abandoned cart and a repeated order leave it out", async () => {
    const s = await shirt();
    const cartId = await cartOf(s, s.l);
    await setCartLine(s.sf, cartId, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeChatOrder(s.owner, chat(s.l));
    await captureCheckoutSession(db, cartId, { buyerName: "Budi", buyerPhone: phone() });
    await admin.execute(sql`update checkout_session set updated_at = now() - interval '2 hours'`);
    await sweepCheckoutSessions(platform);
    const id = (await getAbandonedCarts(s.owner)).queue[0]!.id;
    await setVariantHidden(s.owner, s.l, true);
    expect((await chatOrderFromCart(s.owner, id))!.items.map((i) => i.variantId)).toEqual([s.variantId]);
    expect((await chatOrderFrom(s.owner, orderId))!.items).toEqual([]);
  });

  it("past orders keep it, their return puts it back in stock, and no order can be changed to it", async () => {
    const s = await shirt();
    const old = (await order1(await cartOf(s, s.l))).orderId;
    const same = await addVariant(s.owner, s.productId, { title: "XL", price: 100_000, stock: 5, weightGrams: 1000 });
    const xl = typeof same === "number" ? same : (await platform.select().from(variant).where(eq(variant.title, "XL")))[0]!.id;
    const other = (await order1(await cartOf(s))).orderId;
    expect([...(await variantChoices(s.owner, other)).values()].flat().map((v) => v.id)).toEqual([xl]);
    for (const id of [s.l, xl]) await setVariantHidden(s.owner, id, true);
    expect([...(await variantChoices(s.owner, other)).values()].flat()).toEqual([]);
    expect(await code(correctVariant(s.owner, other, { from: s.variantId, to: xl }))).toBe("variant_hidden");
    expect((await getOrder(s.owner, old))!.lines.map((l) => l.variantTitle)).toEqual(["L"]);
    await transitionOrder(s.owner, old, "reject", { reason: "Batal, stok salah." });
    expect((await row(s.l)).stock).toBe(5);
  });

  it("never the last one that shows, also when two are hidden at once", async () => {
    const s = await shirt();
    const got = await Promise.all([code(setVariantHidden(s.owner, s.variantId, true)), code(setVariantHidden(s.owner, s.l, true))]);
    expect(got.sort()).toEqual(["last_variant", "ok"]);
    expect((await platform.select().from(variant).where(eq(variant.hidden, false))).length).toBe(1);
  });

  it("never one in a running flash sale; one of a planned sale is not sold when it starts, and a new sale cannot take it", async () => {
    const s = await shirt();
    const items = (id: number) => [{ variantId: id, salePriceIdr: 50_000, stockCap: null }];
    await saveFlashSale(s.owner, { title: "Kilat", ...window(), items: items(s.l) });
    expect(await code(setVariantHidden(s.owner, s.l, true))).toBe("variant_in_flash_sale");
    const [sale] = await platform.select().from(flashSale);
    await setPromotionStatus(s.owner, "flash", sale!.id, "disabled");
    await saveFlashSale(s.owner, { title: "Nanti", ...window(3_600_000), items: items(s.l) });
    await setVariantHidden(s.owner, s.l, true);
    await admin.execute(sql`update flash_sale set starts_at = now() - interval '1 minute' where title = 'Nanti'`);
    expect((await flashPrices(s.sf)).size).toBe(0);
    expect(JSON.stringify(await storefrontPromotions(s.sf))).not.toContain("50000");
    expect(await code(saveFlashSale(s.owner, { title: "Baru", ...window(), items: items(s.l) }))).toBe("variant_hidden");
  });

  it("needs the catalog capability, stays in its own store, and is written to the history once", async () => {
    const [s, other] = [await shirt(), await shirt("t205-b")];
    expect(await code(setVariantHidden({ ...s.owner, role: "viewer" } as never, s.l, true))).toBe("forbidden");
    expect(await code(setVariantHidden(other.owner, s.l, true))).toBe("not_found");
    expect((await row(s.l)).hidden).toBe(false);
    await setVariantHidden(s.owner, s.l, true);
    await setVariantHidden(s.owner, s.l, true);
    const history = (await listCatalogHistory(s.owner, s.productId)).filter((h) => h.action === "variant.update");
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ variantId: s.l, before: { hidden: false, stock: 5 }, after: { hidden: true, stock: 5 } });
    await updateVariant(s.owner, s.l, { title: "L besar", price: 60_000, weightGrams: 1000, trackStock: true } as never);
    expect((await row(s.l)).hidden).toBe(true); // another edit does not show it again
  });

  it("race: a hide that commits first refuses the order that waited for it", async () => {
    const s = await shirt();
    const cartId = await cartOf(s, s.l);
    const commit = await open(s.storeId, (tx) => setVariantHidden(as(s.owner, tx), s.l, true));
    const buy = code(order1(cartId));
    await queued(1);
    await commit();
    expect([await buy, (await orders()).length, (await row(s.l)).stock]).toEqual(["unavailable", 0, 5]);
  });

  it("race: an order that has the product first is made, and the hide waits for it", async () => {
    const s = await shirt();
    const cartId = await cartOf(s, s.l);
    // Someone holds the variant row, so the order stands at its stock write with the product already held.
    const free = await open(s.storeId, (tx) => tx.select().from(variant).where(eq(variant.id, s.l)).for("update"));
    const buy = code(order1(cartId));
    await queued(1);
    const hide = code(setVariantHidden(s.owner, s.l, true));
    await queued(2);
    await free();
    expect([await buy, await hide]).toEqual(["ok", "ok"]);
    expect([(await orders()).length, await row(s.l)]).toMatchObject([1, { stock: 4, hidden: true }]);
  });
});

describe("R-05: a holiday pause", () => {
  it("a second try of an order that was made just before the pause gets that order (T-209)", async () => {
    const s = await shirt();
    const cartId = await cartOf(s);
    const raw = buyer({ buyerPhone: phone() });
    const { orderId } = await placeOrder(db, cartId, raw);
    // The moment between the two: the retry read an open store and a full cart, and finds the first order and the pause when it gets the store row.
    await admin.execute(sql`insert into cart_line (cart_id, store_id, variant_id, quantity) values (${cartId}, ${s.storeId}, ${s.variantId}, 1)`);
    const key = randomUUID();
    let again!: Promise<{ orderId: number; replayed: boolean }>;
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update "order" set idempotency_key = ${key} where id = ${orderId}`);
      await tx.execute(sql`update store set closed_until = ${day(3)} where id = ${s.storeId}`);
      again = placeOrder(db, cartId, { ...raw, idempotencyKey: key });
      await queued(1);
    });
    expect(await again).toEqual({ orderId, replayed: true });
  });

  it("refuses a buyer's order on the server, keeps the cart, and sends no ad event; the same cart orders after reopening", async () => {
    const s = await shirt();
    await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "tok", enabled: true });
    const cartId = await cartOf(s);
    const [events, contexts] = [() => platform.select().from(signalEvent), () => platform.select().from(orderSignalContext)];
    await pauseStore(s.owner, { until: day(3), message: "Libur" });
    const signal = { cookies: {}, clientIp: "203.0.113.7", userAgent: "UA", url: "https://toko.localhost/" };
    const buy = () => placeOrder(db, cartId, buyer({ buyerPhone: phone() }), undefined, { signal });
    await expect(buy()).rejects.toMatchObject({ code: "store_closed", message: expect.not.stringContaining("Libur") });
    expect(await code(checkoutPromotionPreview(db, cartId, { buyerPhone: "081234567890", voucherCode: "", paymentMethod: "cod" }))).toBe("store_closed");
    expect([await orders(), await events(), await contexts(), (await row(s.variantId)).stock]).toEqual([[], [], [], 10]);
    expect((await checkoutSummary(db, cartId))!.store).toMatchObject({ closedUntil: day(3), closedMessage: "Libur" });
    expect(await pausedUntil(s.owner)).toBe(day(3));
    expect((await getPublishedProduct(s.sf, (await getProduct(s.owner, s.productId))!.catalogId))!.variants).toHaveLength(2);
    await reopenStore(s.owner);
    expect(await pausedUntil(s.owner)).toBeNull();
    expect(await code(buy())).toBe("ok");
    expect((await events()).length + (await contexts()).length).toBeGreaterThan(0);
  });

  it("is out of stock in the product feeds until it opens again, and stock is untouched", async () => {
    const s = await shirt();
    await platform.insert(media).values({ storeId: s.storeId, productId: s.productId, position: 0, alt: "", mime: "image/jpeg", width: 800, height: 800, bytes: 1000 });
    const inStock = async () => (await feedItems(s.sf)).items.map((i) => i.inStock);
    expect(await inStock()).toEqual([true, true]);
    await pauseStore(s.owner, { until: day(0), message: "" });
    expect(await inStock()).toEqual([false, false]);
    await platform.update(store).set({ closedUntil: day(-1) }).where(eq(store.id, s.storeId));
    expect(await inStock()).toEqual([true, true]);
    expect((await row(s.variantId)).stock).toBe(10);
  });

  it("opens by itself the day after the last closed day, with nothing run in between", async () => {
    const s = await shirt();
    const cartId = await cartOf(s);
    await pauseStore(s.owner, { until: day(0), message: "" });
    expect(await getStorefrontStore(s.sf)).toMatchObject({ closedUntil: day(0), closedMessage: null });
    expect(await code(order1(cartId))).toBe("store_closed");
    await platform.update(store).set({ closedUntil: day(-1), closedMessage: "Libur" }).where(eq(store.id, s.storeId)); // the night passed
    expect(await getStorefrontStore(s.sf)).toMatchObject({ closedUntil: null, closedMessage: null });
    expect(await code(order1(cartId))).toBe("ok");
    expect([reopensOn("2026-12-31"), reopensOn("2028-02-28")]).toEqual(["2027-01-01", "2028-02-29"]);
  });

  it("an order made before it goes on, and the seller may still enter one from chat", async () => {
    const s = await shirt();
    const { orderId } = await order1(await cartOf(s));
    await pauseStore(s.owner, { until: day(3), message: "" });
    for (const step of ["confirm", "process"] as const) expect(await code(transitionOrder(s.owner, orderId, step))).toBe("ok");
    expect(await code(placeChatOrder(s.owner, chat(s.variantId)))).toBe("ok");
  });

  it("a retry of an order that was made still answers with that order", async () => {
    const s = await shirt();
    const [cartId, input] = [await cartOf(s), buyer({ buyerPhone: phone() })];
    const first = await placeOrder(db, cartId, input);
    await pauseStore(s.owner, { until: day(3), message: "" });
    expect(await placeOrder(db, cartId, input)).toEqual({ orderId: first.orderId, replayed: true });
  });

  it("bounds the day and the message, for the owner of this store only, with an audit line", async () => {
    const [s, other] = [await shirt(), await shirt("t205-b")];
    const at = (until: string, message = "") => code(pauseStore(s.owner, { until, message }));
    expect([await at(day(-1)), await at(day(PAUSE_MAX_DAYS + 1)), await at("besok"), await at("2026-02-31"), await at(day(1), "x".repeat(PAUSE_MESSAGE_MAX + 1))]).toEqual(["pause_window", "pause_window", "ZodError", "ZodError", "ZodError"]);
    // The WIB day counts: 17.30 UTC is the next day in Jakarta.
    expect(await code(pauseStore(s.owner, { until: "2026-12-31", message: "" }, new Date("2026-12-31T17:30:00Z")))).toBe("pause_window");
    expect([await at(day(PAUSE_MAX_DAYS)), await at(day(0), `  Libur \n Lebaran ${"x".repeat(100)}`)]).toEqual(["ok", "ok"]);
    expect((await getStorefrontStore(s.sf)).closedMessage).toBe(`Libur Lebaran ${"x".repeat(100)}`);
    expect((await getStorefrontStore(other.sf)).closedUntil).toBeNull();
    const staffId = await makeUser("staf");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = await seller(staffId, s.storeId);
    expect([await code(pauseStore(staff, { until: day(1), message: "" })), await code(reopenStore(staff))]).toEqual(["forbidden", "forbidden"]);
    await reopenStore(s.owner);
    expect((await platform.select().from(auditLog).where(eq(auditLog.storeId, s.storeId))).map((a) => a.action).filter((a) => /pause|reopen/.test(a))).toEqual([`store.pause:${day(PAUSE_MAX_DAYS)}`, `store.pause:${day(0)}`, "store.reopen"]);
  });

  it("race: a pause that commits first refuses the order that waited for it", async () => {
    const s = await shirt();
    const cartId = await cartOf(s);
    const commit = await open(s.storeId, (tx) => pauseStore(as(s.owner, tx), { until: day(3), message: "" }));
    const buy = code(order1(cartId));
    await queued(1);
    await commit();
    expect([await buy, (await orders()).length]).toEqual(["store_closed", 0]);
  });
});
