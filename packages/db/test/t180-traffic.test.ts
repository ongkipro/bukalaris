import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { trafficSourceOf } from "../../../apps/web/src/components/traffic-source.mts";
import { cart, order, product } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { createEmptyCart } from "../src/storefront/channels.ts";
import { withStore } from "../src/platform/tenant.ts";
import { productTrafficDaily, storeTrafficDaily } from "../src/storefront/schema-traffic.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { isBot, recordTraffic, trafficDevice } from "../src/storefront/traffic.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { admin, buyer, db, makeStore } from "./helpers.ts";

const at = new Date("2026-12-20T05:00:00Z"); // noon in Jakarta
const base = { source: "direct", device: "phone" } as const;
const totals = () => admin.select().from(storeTrafficDaily).orderBy(storeTrafficDaily.storeId, storeTrafficDaily.day);
const products = () => admin.select().from(productTrafficDaily).orderBy(productTrafficDaily.storeId);
const catalogId = async (id: number) => (await admin.select({ c: product.catalogId }).from(product).where(eq(product.id, id)))[0]!.c;

describe("T-180 visit counters", () => {
  it("one call adds exactly one, to its own step, source, device and Jakarta day", async () => {
    const s = await makeStore("traffic-a");
    await recordTraffic(s.sf, { ...base, step: "visit" }, at);
    expect(await totals()).toMatchObject([{ storeId: s.storeId, day: "2026-12-20", source: "direct", device: "phone", visits: 1, productVisits: 0, cartVisits: 0, checkoutVisits: 0 }]);
    await recordTraffic(s.sf, { ...base, step: "visit" }, at);
    await recordTraffic(s.sf, { ...base, step: "checkout" }, at);
    expect(await totals()).toMatchObject([{ visits: 2, checkoutVisits: 1 }]);
    await recordTraffic(s.sf, { ...base, step: "visit" }, new Date("2026-12-20T17:00:00Z")); // midnight in Jakarta: the next day
    await recordTraffic(s.sf, { ...base, step: "visit", source: "search", device: "desktop" }, at);
    expect((await totals()).map((r) => [r.day, r.source, r.visits]).sort()).toEqual([["2026-12-20", "direct", 2], ["2026-12-20", "search", 1], ["2026-12-21", "direct", 1]]);
  });

  it("parallel calls lose nothing", async () => {
    const s = await makeStore("traffic-p");
    await Promise.all(Array.from({ length: 12 }, () => recordTraffic(s.sf, { ...base, step: "visit" }, at)));
    expect(await totals()).toMatchObject([{ visits: 12 }]);
  });

  it("a second product of the same visit raises only that product's total", async () => {
    const s = await makeStore("traffic-b");
    const p = await catalogId(s.productId);
    expect(await recordTraffic(s.sf, { ...base, step: "product", product: p }, at)).toBe(true);
    await recordTraffic(s.sf, { ...base, step: "product", product: p, again: true }, at);
    await recordTraffic(s.sf, { ...base, step: "cart", product: p }, at);
    expect(await totals()).toMatchObject([{ visits: 0, productVisits: 1, cartVisits: 1 }]);
    expect(await products()).toMatchObject([{ productId: s.productId, views: 2, cartAdds: 1 }]);
  });

  it("two stores never count into or read each other's totals", async () => {
    const a = await makeStore("traffic-c");
    const b = await makeStore("traffic-d");
    const foreign = await catalogId(b.productId);
    expect(await recordTraffic(a.sf, { ...base, step: "product", product: foreign }, at)).toBe(false);
    expect([await totals(), await products()]).toEqual([[], []]);
    await recordTraffic(a.sf, { ...base, step: "visit" }, at);
    await recordTraffic(b.sf, { ...base, step: "product", product: foreign }, at);
    expect((await totals()).map((r) => [r.storeId, r.visits, r.productVisits])).toEqual([[a.storeId, 1, 0], [b.storeId, 0, 1]]);
    // the database itself, without a store filter
    expect((await withStore(db, a.storeId, (tx) => tx.select().from(storeTrafficDaily))).map((r) => r.storeId)).toEqual([a.storeId]);
    expect(await withStore(db, a.storeId, (tx) => tx.select().from(productTrafficDaily))).toEqual([]);
    await expect(withStore(db, a.storeId, (tx) => tx.insert(storeTrafficDaily).values({ storeId: b.storeId, day: "2026-12-20", ...base, visits: 9 }))).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("refuses words outside the lists, extra keys, and a step without its product; an unpublished product counts nothing", async () => {
    const s = await makeStore("traffic-e");
    const p = await catalogId(s.productId);
    const bad = [{ step: "purchase" }, { step: "visit", source: "newsletter" }, { step: "visit", device: "tv" }, { step: "visit", url: "https://x" }, { step: "product" }, { step: "visit", product: p }, { step: "visit", again: true }, { step: "product", product: "1 or 1=1" }];
    for (const b of bad) await expect(recordTraffic(s.sf, { ...base, ...b }, at), JSON.stringify(b)).rejects.toThrow(ZodError); // the endpoint answers 400, never a database error
    await admin.update(product).set({ status: "archived" }).where(eq(product.id, s.productId));
    expect(await recordTraffic(s.sf, { ...base, step: "product", product: p }, at)).toBe(false);
    expect([await totals(), await products()]).toEqual([[], []]);
    // the database refuses the word too
    await expect(admin.insert(storeTrafficDaily).values({ storeId: s.storeId, day: "2026-12-20", source: "newsletter" as never, device: "phone" })).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});

describe("T-180 the source of a cart and its order", () => {
  it("the order copies the word of its cart; an unknown word is stored as not known; an existing cart keeps its first word", async () => {
    const s = await makeStore("traffic-f");
    const line = { variantId: s.variantId, quantity: 1 };
    const place = async (cartId: string) => (await admin.select({ source: order.source }).from(order).where(eq(order.id, (await placeOrder(db, cartId, buyer({ idempotencyKey: randomUUID() }), fakeProviders)).orderId)))[0]!.source;
    const ad = await setCartLine(s.sf, undefined, line, "add", "tiktok_ads");
    expect(await setCartLine(s.sf, ad, line, "add", "search")).toBe(ad);
    expect(await place(ad)).toBe("tiktok_ads");
    expect(await place(await setCartLine(s.sf, undefined, line, "add", "<script>"))).toBeNull();
    expect(await place(await setCartLine(s.sf, undefined, line, "add"))).toBeNull();
    const handed = await createEmptyCart(s.sf, "whatsapp");
    await setCartLine(s.sf, handed, line, "add");
    expect(await place(handed)).toBe("whatsapp");
    expect((await admin.select({ source: cart.source }).from(cart).where(eq(cart.id, await createEmptyCart(s.sf, "nope"))))[0]!.source).toBeNull();
  });
});

describe("T-180 reading a visit", () => {
  it.each([
    ["", "", "direct"],
    ["", "https://toko.example/keranjang", "direct"],
    ["?gclid=a", "https://www.google.com/", "google_ads"],
    ["?ttclid=a", "", "tiktok_ads"],
    ["?fbclid=a&utm_source=ig&utm_medium=paid", "", "meta_ads"],
    ["?utm_source=facebook&utm_medium=cpc", "", "meta_ads"],
    ["?utm_source=tiktok&utm_medium=paid_social", "", "tiktok_ads"],
    ["?fbclid=a", "https://l.facebook.com/", "social"], // Facebook adds it to every link
    ["?utm_source=instagram&utm_medium=bio", "", "social"],
    ["?utm_source=wa", "", "whatsapp"],
    ["?utm_source=mitra&utm_medium=affiliate", "", "affiliate"],
    ["?utm_source=newsletter", "https://www.google.com/", "other"],
    ["", "https://www.google.co.id/", "search"],
    ["", "https://mail.google.com/", "other"],
    ["", "https://api.whatsapp.com/", "whatsapp"],
    ["", "https://t.co/x", "social"],
    ["", "https://notx.com/", "other"],
    ["", "android-app://com.google.android.googlequicksearchbox/", "search"],
  ])("%s from %s is %s", (query, referrer, source) => {
    expect(trafficSourceOf(query, referrer, "toko.example")).toBe(source);
  });
  it("a referral link wins over everything else in the address", () => expect(trafficSourceOf("?gclid=a", "", "toko.example", true)).toBe("affiliate"));
  it("device classes and robots", () => {
    const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
    expect([android, android.replace(" Mobile", ""), "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", "Mozilla/5.0 (iPad; CPU OS 16_0)", mac].map(trafficDevice)).toEqual(["phone", "tablet", "phone", "tablet", "desktop"]);
    expect(["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "facebookexternalhit/1.1", "WhatsApp/2.23.20 A", "curl/8.5.0", null].map(isBot)).toEqual([true, true, true, true, true]);
    // the browsers inside apps are people
    expect([android, mac, `${android} Instagram 300.0`, `${android} [FBAN/FB4A]`, "Mozilla/5.0 (Linux; Android 13; CUBOT X50) Chrome/140.0 Mobile"].map(isBot)).toEqual([false, false, false, false, false]);
  });
});
