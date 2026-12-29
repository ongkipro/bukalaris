import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { saveFlashSale, saveVoucher } from "../src/promotions/manage.ts";
import { catalogAudit, checkoutSession, orderFinancials, orderLine, variant } from "../src/schema.ts";
import { captureCheckoutSession } from "../src/seller/commerce/abandoned.ts";
import { addVariant, createProduct, duplicateProduct, saveVariantPrices, updateVariant } from "../src/seller/commerce/catalog.ts";
import { chatOrderDraft, placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { checkoutSummary, placeOrder } from "../src/seller/commerce/checkout.ts";
import { correctVariant, variantChoices } from "../src/seller/commerce/order-corrections.ts";
import { bulkOffer, unitPriceAt } from "../src/seller/commerce/quantity-price.ts";
import { getCart, setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, platform } from "./helpers.ts";

// T-213 (D-112): "harga grosir", one step per variant. The money rule: the order charges the price of the quantity, the lowest price wins, nothing stacks.
type S = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? String(e));
let phones = 0;
const phone = () => `0817${String(++phones).padStart(8, "0")}`;
const window = () => ({ startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
const cart = (s: S, quantity: number, variantId = s.variantId) => setCartLine(s.sf, undefined, { variantId, quantity }, "add");
const buy = async (s: S, quantity: number, over: Record<string, unknown> = {}) => (await placeOrder(db, await cart(s, quantity), buyer({ buyerPhone: phone(), ...over }))).orderId;
const lineOf = async (orderId: number) => (await platform.select().from(orderLine).where(eq(orderLine.orderId, orderId)))[0]!;
const finOf = async (orderId: number) => (await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, orderId)))[0]!;
const row = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!;
const fields = { title: "Default", price: 100_000, weightGrams: 500 };
/** 100.000 each, 80.000 each from 3 pieces. */
async function store(slug = "toko-a") {
  const s = await makeStore(slug, { price: 100_000, stock: 60 });
  await updateVariant(s.owner, s.variantId, { ...fields, bulkMinQuantity: "3", bulkPrice: "80000" });
  return s;
}

describe("T-213 the price of a quantity", () => {
  it("cart, checkout, order, abandoned cart and chat order all charge it from the first piece of the step", async () => {
    const s = await store();
    for (const [quantity, price] of [[2, 100_000], [3, 80_000], [4, 80_000]] as const) {
      const id = await cart(s, quantity);
      expect((await getCart(s.sf, id))).toMatchObject({ subtotal: price * quantity, lines: [{ price, normalPrice: 100_000, bulk: { min: 3, price: 80_000 } }] });
      expect((await checkoutSummary(db, id))).toMatchObject({ subtotal: price * quantity, lines: [{ price }] });
      await captureCheckoutSession(db, id, { buyerName: "Budi", buyerPhone: phone() });
      expect((await platform.select().from(checkoutSession).where(eq(checkoutSession.cartId, id)))[0]!.subtotalIdr).toBe(price * quantity);
      const orderId = (await placeOrder(db, id, buyer({ buyerPhone: phone() }))).orderId;
      expect(await lineOf(orderId)).toMatchObject({ unitPrice: price, quantity, lineTotal: price * quantity });
      expect(await finOf(orderId)).toMatchObject({ goodsDiscountIdr: 0 });
    }
    expect(await chatOrderDraft(s.owner, [{ variantId: s.variantId, quantity: 3 }])).toMatchObject({ subtotal: 240_000, lines: [{ price: 80_000 }] });
    const { paymentChannel: _online, ...details } = buyer();
    const { orderId } = await placeChatOrder(s.owner, { ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items: [{ variantId: s.variantId, quantity: 3 }] });
    expect((await lineOf(orderId)).unitPrice).toBe(80_000);
  });

  it("adding pieces to the cart reaches the step, and taking them out loses it; another variant does not count", async () => {
    const s = await store();
    const other = await addVariant(s.owner, s.productId, { ...fields, title: "L", stock: 9 });
    const id = await cart(s, 2);
    await setCartLine(s.sf, id, { variantId: other, quantity: 5 }, "add");
    expect((await getCart(s.sf, id)).subtotal).toBe(700_000);
    await setCartLine(s.sf, id, { variantId: s.variantId, quantity: 1 }, "add");
    expect((await getCart(s.sf, id)).subtotal).toBe(3 * 80_000 + 500_000);
    await setCartLine(s.sf, id, { variantId: s.variantId, quantity: 2 }, "set");
    expect((await getCart(s.sf, id)).subtotal).toBe(700_000);
  });

  it("the lowest price wins and never stacks: a cheaper flash sale over the step, a dearer one under it; a voucher works on what remains", async () => {
    const s = await store();
    await saveFlashSale(s.owner, { title: "Tipis", ...window(), items: [{ variantId: s.variantId, salePriceIdr: 90_000, stockCap: null }] });
    expect(await finOf(await buy(s, 2))).toMatchObject({ goodsDiscountIdr: 20_000 }); // one of 100.000 at 90.000
    const bulk = await buy(s, 3);
    expect((await lineOf(bulk)).unitPrice).toBe(80_000);
    expect(await finOf(bulk)).toMatchObject({ goodsDiscountIdr: 0 }); // 90.000 is no longer a discount
    await saveFlashSale(s.owner, { title: "Dalam", ...window(), items: [{ variantId: s.variantId, salePriceIdr: 70_000, stockCap: null }] });
    expect(await finOf(await buy(s, 3))).toMatchObject({ goodsDiscountIdr: 30_000 }); // 80.000 to 70.000, so 70.000 each
    const t = await store("toko-b");
    const v = await saveVoucher(t.owner, { kind: "percent", scope: "all", value: 1_000, ...window() });
    expect(await finOf(await buy(t, 3, { voucherCode: v.code }))).toMatchObject({ goodsDiscountIdr: 24_000 });
  });

  it("a normal price lowered under the step takes the step away instead of charging more", async () => {
    const s = await store();
    await saveVariantPrices(s.owner, s.productId, [{ variantId: s.variantId, seen: 100_000, price: 75_000 }]);
    expect((await lineOf(await buy(s, 3))).unitPrice).toBe(75_000);
    expect(bulkOffer(await row(s.variantId))).toBeNull();
    expect(unitPriceAt({ price: 5, bulkMinQuantity: 2, bulkPrice: 5 }, 9)).toBe(5);
  });
});

describe("T-213 the seller's form", () => {
  it("saves both or neither, below the normal price, from 2 to 99 pieces; blank clears and omitted keeps", async () => {
    const s = await store();
    const save = (over: Record<string, unknown>) => updateVariant(s.owner, s.variantId, { ...fields, ...over });
    expect(await code(save({ bulkMinQuantity: "3", bulkPrice: "" }))).toBe("bulk_price");
    expect(await code(save({ bulkMinQuantity: "", bulkPrice: "80000" }))).toBe("bulk_price");
    expect(await code(save({ bulkMinQuantity: "3", bulkPrice: "100000" }))).toBe("bulk_price");
    for (const bad of [{ bulkMinQuantity: "1", bulkPrice: "5" }, { bulkMinQuantity: "100", bulkPrice: "5" }, { bulkMinQuantity: "3", bulkPrice: "0" }, { bulkMinQuantity: "2.5", bulkPrice: "5" }]) await expect(save(bad)).rejects.toThrow();
    await save({ price: 90_000 });
    expect(await row(s.variantId)).toMatchObject({ price: 90_000, bulkMinQuantity: 3, bulkPrice: 80_000 });
    await save({ bulkMinQuantity: "", bulkPrice: "" });
    expect(await row(s.variantId)).toMatchObject({ bulkMinQuantity: null, bulkPrice: null });
    const last = (await platform.select().from(catalogAudit).where(eq(catalogAudit.variantId, s.variantId)).orderBy(catalogAudit.id)).at(-1)!;
    expect([last.before!.bulkPrice, last.after!.bulkPrice]).toEqual([80_000, null]);
    // The database holds the pair as well.
    expect(await code(platform.execute(sql`update variant set bulk_min_quantity = 3 where id = ${s.variantId}`))).toBe("23514");
    expect(await code(platform.execute(sql`update variant set bulk_min_quantity = 1, bulk_price_idr = 5 where id = ${s.variantId}`))).toBe("23514");
  });

  it("comes with a new product and with its copy, and another store cannot set it", async () => {
    const [a, b] = [await store(), await makeStore("toko-b")];
    const id = await createProduct(a.owner, { title: "Topi", status: "draft", variant: { ...fields, stock: 1, bulkMinQuantity: "6", bulkPrice: "60000" } });
    const of = async (productId: number) => (await platform.select().from(variant).where(eq(variant.productId, productId)))[0]!;
    expect(await of(id)).toMatchObject({ bulkMinQuantity: 6, bulkPrice: 60_000 });
    expect(await of(await duplicateProduct(a.owner, id))).toMatchObject({ bulkMinQuantity: 6, bulkPrice: 60_000 });
    expect(await code(updateVariant(b.owner, a.variantId, { ...fields, bulkMinQuantity: "2", bulkPrice: "1" }))).toBe("not_found");
  });
});

describe("T-213 another variant on an order", () => {
  it("is offered at the price of the line's quantity, and the database agrees", async () => {
    const s = await store();
    const same = await addVariant(s.owner, s.productId, { ...fields, title: "L", stock: 9, bulkMinQuantity: "2", bulkPrice: "80000" });
    const flat = await addVariant(s.owner, s.productId, { ...fields, title: "XL", stock: 9 });
    const eighty = await addVariant(s.owner, s.productId, { ...fields, title: "S", price: 80_000, stock: 9 });
    const id = await buy(s, 3);
    expect((await variantChoices(s.owner, id)).get(s.variantId)!.map((v) => v.id)).toEqual([same, eighty]);
    expect(await code(correctVariant(s.owner, id, { from: s.variantId, to: flat }))).toBe("variant_price");
    await correctVariant(s.owner, id, { from: s.variantId, to: same });
    expect(await lineOf(id)).toMatchObject({ variantId: same, unitPrice: 80_000, lineTotal: 240_000 });
    await correctVariant(s.owner, id, { from: same, to: eighty });
    // Two pieces: the first variant costs 100.000 there, the second already 80.000.
    const two = await buy(s, 2);
    expect((await variantChoices(s.owner, two)).get(s.variantId)!.map((v) => v.id)).toEqual([flat]);
  });
});
