import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { updateProduct, updateVariant } from "../src/seller/commerce/catalog.ts";
import { getBuyerOrder, orderForIdempotentReplay, placeOrder } from "../src/seller/commerce/checkout.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { order, variant } from "../src/schema.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, makeStore, platform } from "./helpers.ts";

const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;

describe("checkout (PR-4, DATA-2, NFR-2)", () => {
  it("rejects client-supplied prices or totals and derives money server-side", async () => {
    const s = await makeStore("toko-a", { price: 125_000 });
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add");
    for (const tamper of [{ total: 1 }, { unitPrice: 1 }, { shippingFee: 0 }, { lines: [{ variantId: s.variantId, price: 1 }] }]) {
      await expect(placeOrder(db, cartId, buyer(tamper))).rejects.toMatchObject({ name: "ZodError" });
    }
    await expect(placeOrder(db, cartId, buyer({ courier: "free-shipping" }))).rejects.toMatchObject({ code: "courier" });

    const { orderId } = await placeOrder(db, cartId, buyer());
    const o = await getBuyerOrder(db, orderId, cartId);
    // 2 units × 1 kg → 2 kg. Fee from the server-side quote with margin (fake JNE COD 15_494 + 5_000 + Rp 2.006 → 22_500), not the client.
    expect(o).toMatchObject({ subtotal: 250_000, shippingFee: 22_500, total: 272_500 });
    expect(o!.lines[0]).toMatchObject({ unitPrice: 125_000, quantity: 2, lineTotal: 250_000 });
    expect(await stockOf(s.variantId)).toBe(8);

    // Later catalog edits do not rewrite the snapshot (DATA-2).
    await updateVariant(s.owner, s.variantId, { title: "M", price: 1, stock: 8, weightGrams: 1000 });
    expect((await getBuyerOrder(db, orderId, cartId))!.total).toBe(272_500);
  });

  it("an order id alone does not reveal the order", async () => {
    const s = await makeStore("toko-a");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, cartId, buyer());
    expect(await getBuyerOrder(db, orderId, randomUUID())).toBeNull();
    expect(await getBuyerOrder(db, orderId, undefined)).toBeNull();
  });

  it("T-97: an idempotent replay is found only for this store, this cart and this exact key", async () => {
    const a = await makeStore("toko-a", { stock: 10 });
    const b = await makeStore("toko-b", { stock: 10 });
    const cartId = await setCartLine(a.sf, undefined, { variantId: a.variantId, quantity: 1 }, "add");
    const input = buyer();
    expect(await orderForIdempotentReplay(a.sf, cartId, input.idempotencyKey), "no order yet").toBeNull();
    const { orderId } = await placeOrder(db, cartId, input);
    expect(await orderForIdempotentReplay(a.sf, cartId, input.idempotencyKey), "same store, cart and key").toBe(orderId);
    expect(await orderForIdempotentReplay(a.sf, cartId, randomUUID()), "another key").toBeNull();
    expect(await orderForIdempotentReplay(a.sf, randomUUID(), input.idempotencyKey), "another cart").toBeNull();
    expect(await orderForIdempotentReplay(b.sf, cartId, input.idempotencyKey), "another store").toBeNull();
    for (const bad of [undefined, "", "not-a-uuid", 42]) expect(await orderForIdempotentReplay(a.sf, cartId, bad)).toBeNull();
    expect(await orderForIdempotentReplay(a.sf, "not-a-uuid", input.idempotencyKey)).toBeNull();
  });

  it("is idempotent for sequential and concurrent duplicate submits", async () => {
    const s = await makeStore("toko-a", { stock: 10 });
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 3 }, "add");
    const input = buyer();
    const results = await Promise.all(Array.from({ length: 5 }, () => placeOrder(db, cartId, input)));
    expect(new Set(results.map((r) => r.orderId)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    const again = await placeOrder(db, cartId, input);
    expect(again).toEqual({ orderId: results[0]!.orderId, replayed: true });
    expect(await platform.select().from(order)).toHaveLength(1);
    expect(await stockOf(s.variantId)).toBe(7);
  });

  it("rejects the same idempotency key with a different payload", async () => {
    const s = await makeStore("toko-a");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const input = buyer();
    await placeOrder(db, cartId, input);
    await expect(placeOrder(db, cartId, { ...input, buyerName: "Orang Lain" })).rejects.toMatchObject({ code: "idempotency_conflict" });
  });

  it("never oversells or goes negative under concurrent checkout", async () => {
    // 12 placeOrder calls in parallel; each runs its own transaction on its own pooled
    // connection (postgres.js pool, max 10), so they genuinely contend on the row.
    const initial = 3;
    const s = await makeStore("toko-a", { stock: initial });
    const carts = await Promise.all(
      Array.from({ length: 12 }, () => setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add")),
    );
    // Twelve different buyers (phones), so only stock — not the per-phone abuse limit — decides.
    const settled = await Promise.allSettled(carts.map((c, i) => placeOrder(db, c, buyer({ buyerPhone: `0812000000${String(i).padStart(2, "0")}` }))));
    const ok = settled.filter((r) => r.status === "fulfilled");
    const failed = settled.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok.length).toBeLessThanOrEqual(initial);
    expect(ok).toHaveLength(initial); // and no false rejections
    expect(failed.every((r) => r.reason.code === "out_of_stock")).toBe(true);
    expect(await stockOf(s.variantId)).toBeGreaterThanOrEqual(0);
    expect(await stockOf(s.variantId)).toBe(0);
    expect(await platform.select().from(order)).toHaveLength(3);
  });

  it("rolls back the whole order when one line is out of stock", async () => {
    const s = await makeStore("toko-a", { stock: 5 });
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 6 }, "add");
    // D-53: the refusal is sealed into ?error= and replayable on any page, so it names no seller-written product or variant title.
    await expect(placeOrder(db, cartId, buyer())).rejects.toMatchObject({ code: "out_of_stock", message: "Stok salah satu produk di keranjang tidak cukup. Periksa jumlahnya di keranjang." });
    expect(await stockOf(s.variantId)).toBe(5);
    expect(await platform.select().from(order)).toHaveLength(0);
  });

  it("refuses a line whose product is no longer sold, without naming the seller's title (D-53)", async () => {
    const s = await makeStore("toko-a");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await updateProduct(s.owner, s.productId, { title: "Kaos toko-a", status: "archived" });
    await expect(placeOrder(db, cartId, buyer())).rejects.toMatchObject({ code: "unavailable", message: "Salah satu produk di keranjang tidak lagi dijual. Periksa keranjang kamu." });
    expect(await platform.select().from(order)).toHaveLength(0);
  });

  it("transfer orders get a structured payment instruction from the outbox worker; a provider failure leaves an explicit unknown state, never a second bill", async () => {
    // T-32/T-49: the attempt (stable reff_id, amounts) commits with the order; the worker asks the provider after commit.
    const s = await makeStore("toko-a");
    const c1 = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, c1, buyer({ paymentMethod: "manual_transfer", paymentChannel: "VABCA" }));
    expect((await getBuyerOrder(db, orderId, c1))!.payment).toMatchObject({ channelCode: "VABCA", requestState: "in_progress", status: "pending", adminFeeIdr: 6_500, instruction: null });
    const provider = new FakeAutoLaris();
    await runOnce(platform, { workerId: "test", providers: { ...fakeProviders, payment: provider } });
    const paid = (await getBuyerOrder(db, orderId, c1))!;
    expect(paid).toMatchObject({ status: "awaiting_payment", payment: { requestState: "accepted", totalIdr: paid.total + 6_500, instruction: { virtualAccount: expect.stringMatching(/^SIM-VA-/) } } });

    const down = new FakeAutoLaris();
    down.down = true;
    const c2 = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const r2 = await placeOrder(db, c2, buyer({ paymentMethod: "manual_transfer", paymentChannel: "VABCA" }));
    await runOnce(platform, { workerId: "test", providers: { ...fakeProviders, payment: down } });
    expect((await getBuyerOrder(db, r2.orderId, c2))!.payment).toMatchObject({ requestState: "unknown", status: "pending", instruction: null });
  });

  it("a checked-out cart is not reused for new items", async () => {
    const s = await makeStore("toko-a");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await placeOrder(db, cartId, buyer());
    const next = await setCartLine(s.sf, cartId, { variantId: s.variantId, quantity: 1 }, "add");
    expect(next).not.toBe(cartId);
    await expect(placeOrder(db, cartId, buyer())).rejects.toMatchObject({ code: "empty" });
  });
});
