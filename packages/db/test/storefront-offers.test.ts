import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, bankTransferReady, sellerBankTransfer, setBankTransferSettings } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { bindSession } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { saveFlashSale, savePromoHub } from "../src/promotions/manage.ts";
import { cardFlashPrices, freeShippingFrom, freeShippingLeft } from "../src/promotions/storefront.ts";
import { product, store, variant } from "../src/schema.ts";
import { addVariant, createProduct } from "../src/seller/commerce/catalog.ts";
import { checkoutShippingOptions, checkoutSummary, checkoutTotals, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { updateProductFeedAttributes } from "../src/seller/commerce/taxonomy.ts";
import { PROVINCE_CODES } from "../src/shipping/provinces.ts";
import { saveCourierRules, saveShippingSettings, sellerShippingRules, storeTakesCod } from "../src/shipping/rules.ts";
import { setPickupAddress } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { createCollection, createPage, listPublishedProductPage, type ProductFilter, searchPublishedProducts, storefrontSitemap, toProductFilter } from "../src/storefront/content.ts";
import { getPublishedProduct, setCartLine } from "../src/storefront/storefront.ts";
import { admin, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// What the storefront says before checkout must be what checkout does: "Bisa COD", the free-shipping amount (C10) and the price a list is narrowed by (C39).
// Also the sitemap (C38) and the specifications (C37).

const HOUR = 3_600_000;
const window = () => ({ startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) });
const TEE = { kind: "physical" as const, price: 100_000, weightGrams: 1000 };

beforeEach(async () => {
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute("truncate shipping_area, provider_live_setting");
});
afterEach(() => {
  setProviderCheckTransport(null);
  vi.unstubAllEnvs();
});

/** A store on its own courier account, ready to ship. JNE takes COD, SiCepat does not. */
async function readyStore(slug: string) {
  const s = await makeStore(slug, { stock: 50 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-OFFERS-${slug}-0123456789ab`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  const couriers = (jne: { enabled: boolean; codEnabled: boolean }) => saveCourierRules(me, { couriers: [{ courierCode: "JNE", ...jne }, { courierCode: "SiCepat", enabled: true, codEnabled: false }] });
  const cod = async (codEnabled: boolean, codBlockedProvinces: string[] = []) =>
    saveShippingSettings(me, { codEnabled, codFeeBearer: "seller", codBlockedProvinces, revision: (await sellerShippingRules(me)).settings.revision });
  await couriers({ enabled: true, codEnabled: true });
  await searchDestinationAreas("menteng", undefined, s.sf);
  /** The same question asked at checkout, for the fixture's address. */
  const checkoutTakesCod = async (price = TEE.price) =>
    (await checkoutShippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: TEE.weightGrams }], subtotal: price })).options.some((o) => o.cod);
  return { ...s, me, couriers, cod, checkoutTakesCod };
}

describe("'Bisa COD' before checkout (C10)", () => {
  it("is said only while checkout offers COD: every rule that closes COD there closes it here", async () => {
    const s = await readyStore("toko-a");
    const both = async (price = TEE.price) => [await storeTakesCod(s.sf, { ...TEE, price }), await s.checkoutTakesCod(price)];
    expect(await both()).toEqual([true, true]);
    // Near JNE's COD limit of 5 million: the courier collects shipping and, as here, the buyer's COD fee on top of the goods.
    expect(await both(4_500_000)).toEqual([true, true]);
    for (const price of [4_900_000, 4_980_000, 5_000_000]) expect(await both(price), String(price)).toEqual([false, false]);

    await s.cod(false); // the store switch
    expect(await both()).toEqual([false, false]);
    await s.cod(true); // from here the seller bears the COD fee: only shipping comes on top
    expect(await both(4_900_000)).toEqual([true, true]);
    expect(await both(4_999_000)).toEqual([false, false]);
    await s.couriers({ enabled: true, codEnabled: false }); // couriers on, none with COD
    expect(await both()).toEqual([false, false]);
    await s.couriers({ enabled: true, codEnabled: true });
    await admin.execute("update store_courier_rule set enabled = false where courier_code = 'JNE'"); // the COD courier itself is off, as rows saved before the rule can be
    expect(await both()).toEqual([false, false]);
    await s.couriers({ enabled: true, codEnabled: true });
    await s.cod(true, [...PROVINCE_CODES]); // nowhere left to send COD to
    expect(await both()).toEqual([false, false]);
    await s.cod(true);
    await admin.execute("update courier_service_policy set cod_allowed = false where courier_code = 'JNE'"); // the platform's own limit
    expect(await both()).toEqual([false, false]);
    await admin.execute("update courier_service_policy set cod_allowed = true where courier_code = 'JNE'");
    expect(await both(6_000_000)).toEqual([false, false]); // more than JNE collects
    expect(await both()).toEqual([true, true]);
  });

  it("is never said for a digital product, for a store whose shipping is not ready, or while this server opens no courier calls", async () => {
    const s = await readyStore("toko-a");
    expect(await storeTakesCod(s.sf, { ...TEE, kind: "digital" })).toBe(false);
    expect(await storeTakesCod(s.sf, { kind: "digital", price: 100_000, weightGrams: null })).toBe(false);
    expect(await storeTakesCod((await makeStore("toko-b")).sf, TEE)).toBe(false);
    const unready = await readyStore("toko-c");
    expect(await storeTakesCod(unready.sf, TEE)).toBe(true);
    await admin.execute(sql`delete from store_pickup_area where store_id = ${unready.storeId}`); // rules and account still say COD, but nothing can be sent
    expect(await storeTakesCod(unready.sf, TEE)).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PROVIDER_CHECK_FAKE", "");
    expect(await storeTakesCod(s.sf, TEE)).toBe(false);
  });

  it("bank transfer follows the store's switch and its listed account", async () => {
    const s = await readyStore("toko-a");
    expect(await bankTransferReady(db, s.storeId)).toBe(false);
    await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    expect(await bankTransferReady(db, s.storeId)).toBe(true);
    const { paymentWindowHours, revision } = await sellerBankTransfer(s.me);
    await setBankTransferSettings(s.me, { enabled: false, paymentWindowHours, revision });
    expect(await bankTransferReady(db, s.storeId)).toBe(false);
  });
});

describe("the free-shipping amount before checkout (C10)", () => {
  const hub = (threshold: number, over: Record<string, unknown> = {}) => ({ enabled: false, title: "Promo", subtitle: "", bannerMediaId: null, bannerCtaLabel: "", bannerCtaHref: "", freeShipEnabled: true, freeShipThresholdIdr: threshold, percentRounding: "floor", featuredCollectionIds: [], ...over });

  it("nothing is missing exactly when checkout grants it: after flash prices, also with the promo page off", async () => {
    const s = await makeStore("toko-a", { price: 100_000, stock: 20 });
    expect(await freeShippingFrom(s.sf)).toBeNull();
    await saveFlashSale(s.owner, { title: "Kilat", ...window(), items: [{ variantId: s.variantId, salePriceIdr: 60_000, stockCap: null }] });
    for (const [threshold, missing] of [[120_000, 0], [120_001, 1]] as const) {
      await savePromoHub(s.owner, hub(threshold));
      const from = await freeShippingFrom(s.sf);
      expect(from).toBe(threshold);
      const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add");
      const summary = (await checkoutSummary(db, cartId))!;
      const flash = await cardFlashPrices(s.sf, [s.productId]);
      const left = freeShippingLeft(from!, summary.lines.map((l) => ({ ...l, price: flash.get(l.productId)!.salePrice })));
      expect(left).toBe(missing);
      const { options } = await checkoutShippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: summary.lines, subtotal: summary.subtotal });
      const { couriers } = await checkoutTotals(s.sf, summary.lines, options);
      expect(couriers.JNE!.prepaid.shippingDiscount > 0).toBe(left === 0);
    }
    await savePromoHub(s.owner, hub(120_000, { freeShipEnabled: false }));
    expect(await freeShippingFrom(s.sf)).toBeNull();
    expect(await freeShippingFrom((await makeStore("toko-b")).sf)).toBeNull();
  });

  it("counts physical lines only, and says nothing for a cart without one", () => {
    const digital = { productKind: "digital" as const, price: 500_000, quantity: 1 };
    expect(freeShippingLeft(250_000, [digital, { productKind: "physical", price: 70_000, quantity: 3 }])).toBe(40_000);
    expect(freeShippingLeft(250_000, [digital])).toBeNull();
    expect(freeShippingLeft(250_000, [])).toBeNull();
  });
});

describe("narrowing a collection or a search (C39)", () => {
  it("reads the address strictly: whole rupiah amounts, with or without dots; anything else is ignored", () => {
    expect(toProductFilter({ min: "50000", maks: " 150.000 ", tersedia: "1" })).toEqual({ min: 50_000, max: 150_000, available: true });
    for (const bad of ["", "0", "abc", "-5", "1e5", "15.00", "1,5", "99999999999", ["1", "2"], undefined]) expect(toProductFilter({ min: bad, maks: bad, tersedia: "ya" })).toEqual({});
  });

  async function shelf() {
    const s = await makeStore("toko-a", { price: 100_000, stock: 10 });
    const mk = (title: string, price: number, stock = 5) => createProduct(s.owner, { title, status: "active", variant: { title: "U", price, stock, weightGrams: 100 } });
    const cheap = await mk("Kaos murah", 50_000);
    const dear = await mk("Kaos mahal", 300_000);
    const gone = await mk("Kaos habis", 80_000, 0);
    const all = [s.productId, cheap, dear, gone];
    await createCollection(s.owner, { title: "Semua", slug: "semua", status: "published", productIds: all });
    const variantOf = async (id: number) => (await platform.query.variant.findFirst({ where: eq(variant.productId, id) }))!.id;
    const flash = async (id: number, salePriceIdr: number, over: Record<string, unknown> = {}, stockCap: number | null = null) =>
      saveFlashSale(s.owner, { title: "Kilat", ...window(), ...over, items: [{ variantId: await variantOf(id), salePriceIdr, stockCap }] });
    const inCollection = async (f: ProductFilter) => (await listPublishedProductPage(s.sf, { collection: "semua" }, "default", f)).products.map((p) => p.id);
    const inSearch = async (f: ProductFilter) => (await searchPublishedProducts(s.sf, "kaos", "price_asc", 24, f)).products.map((p) => p.id);
    return { ...s, cheap, dear, gone, all, flash, inCollection, inSearch };
  }

  it("compares the price the card shows now: a running flash price counts, one that has not started, or on a sold-out variant, does not", async () => {
    const s = await shelf();
    expect(await s.inCollection({})).toEqual(s.all);
    expect(await s.inCollection({ max: 100_000 })).toEqual([s.productId, s.cheap, s.gone]);
    expect(await s.inCollection({ min: 80_000, max: 100_000 })).toEqual([s.productId, s.gone]); // both ends included
    expect(await s.inCollection({ max: 100_000, available: true })).toEqual([s.productId, s.cheap]);
    expect(await s.inSearch({ min: 80_000 })).toEqual([s.gone, s.productId, s.dear]);

    await s.flash(s.dear, 60_000, { startsAt: new Date(Date.now() + HOUR), endsAt: new Date(Date.now() + 2 * HOUR) });
    await s.flash(s.gone, 10_000);
    expect(await s.inCollection({ max: 70_000 })).toEqual([s.cheap]);
    await s.flash(s.dear, 70_000); // the oldest running sale is the one that applies
    await s.flash(s.dear, 40_000);
    expect(await s.inCollection({ max: 70_000 })).toEqual([s.cheap, s.dear]);
    expect(await s.inCollection({ max: 69_999 })).toEqual([s.cheap]);
    expect(await s.inCollection({ min: 200_000 })).toEqual([]);
    expect(await s.inSearch({ max: 70_000 })).toEqual([s.cheap, s.dear]);

    // The rule in one line: a list narrowed to exactly the card's price holds that card.
    const cards = (await listPublishedProductPage(s.sf, { collection: "semua" }, "default")).products;
    const sale = await cardFlashPrices(s.sf, s.all);
    for (const c of cards) {
      const shown = Math.min(c.minPrice!, sale.get(c.id)?.salePrice ?? Infinity);
      expect(await s.inCollection({ min: shown, max: shown }), c.title).toContain(c.id);
    }
  });

  it("stays bounded: pages follow each other inside the filter, and a cursor of another filter is refused", async () => {
    const s = await shelf();
    const page = (f: ProductFilter, cursor?: string) => listPublishedProductPage(s.sf, { collection: "semua", limit: 1, cursor }, "price_asc", f);
    const f = { min: 80_000 };
    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const p = await page(f, cursor);
      expect(p.products).toHaveLength(1);
      seen.push(p.products[0]!.id);
      cursor = p.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual([s.gone, s.productId, s.dear]);

    const first = (await page(f)).nextCursor!;
    for (const other of [{}, { min: 80_001 }, { max: 80_000 }, { min: 80_000, available: true }]) await expect(page(other, first)).rejects.toMatchObject({ name: "ZodError" });
    await expect(page(f, (await page({})).nextCursor!)).rejects.toMatchObject({ name: "ZodError" });
    const many = await searchPublishedProducts(s.sf, "kaos", "default", 2, f);
    expect([many.products.length, many.more]).toEqual([2, true]);
  });
});

describe("sitemap (C38)", () => {
  it("holds only this store's published addresses, and never more than the limit", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    for (const s of [a, b]) {
      await createCollection(s.owner, { title: "Pilihan", slug: `pilihan-${s.sf.storeSlug}`, status: "published", productIds: [s.productId] });
      await createPage(s.owner, { title: "Tentang", slug: `tentang-${s.sf.storeSlug}`, body: "Halo", status: "published" });
    }
    await createProduct(a.owner, { title: "Belum dijual", status: "draft", variant: { title: "U", price: 1_000, stock: 1, weightGrams: 100 } });
    await createCollection(a.owner, { title: "Konsep", slug: "konsep", status: "draft", productIds: [] });
    await createPage(a.owner, { title: "Konsep", slug: "konsep-halaman", body: "Rahasia", status: "draft" });
    const [p] = await platform.select({ slug: product.slug, catalogId: product.catalogId }).from(product).where(eq(product.id, a.productId));
    const paths = (await storefrontSitemap(a.sf)).map((u) => u.path);
    expect(paths).toEqual(["", "/collections/pilihan-toko-a", "/pages/tentang-toko-a", `/products/${p!.slug ?? p!.catalogId}`]);
    expect(await storefrontSitemap(a.sf, 2)).toHaveLength(2);
    await platform.update(store).set({ status: "suspended" }).where(eq(store.id, a.storeId));
    expect((await storefrontSitemap(b.sf)).some((u) => u.path.includes("toko-a"))).toBe(false);
  });
});

describe("product specifications (C37)", () => {
  it("reads what the seller filled in, and nothing for a product without it", async () => {
    const s = await makeStore("toko-a");
    const bare = (await getPublishedProduct(s.sf, String(s.productId)))!;
    expect(bare).toMatchObject({ brand: null, gender: null, ageGroup: null });
    expect(bare.variants[0]).toMatchObject({ color: null, size: null, weightGrams: 1000 });
    await updateProductFeedAttributes(s.owner, s.productId, { googleCategoryId: null, brand: "Kapas", gender: "unisex", ageGroup: "adult" });
    await addVariant(s.owner, s.productId, { title: "L", price: 110_000, stock: 1, weightGrams: 1200, color: "Hitam", size: "L" });
    const full = (await getPublishedProduct(s.sf, String(s.productId)))!;
    expect(full).toMatchObject({ brand: "Kapas", gender: "unisex", ageGroup: "adult" });
    expect(full.variants.map((v) => [v.color, v.size, v.weightGrams])).toEqual([[null, null, 1000], ["Hitam", "L", 1200]]);
  });
});
