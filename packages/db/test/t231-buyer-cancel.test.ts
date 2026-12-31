import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { getOrderForLink, signOrderLink } from "../src/ops/jobs/notify.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, uploadPaymentProof } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { BUYER_ACTOR } from "../src/payments/settings.ts";
import { saveVoucher } from "../src/promotions/manage.ts";
import { discount, discountBuyerUsage, discountRedemption } from "../src/promotions/schema-promotions.ts";
import { mailOutbox, order, orderStatusHistory, shipment, stockAdjustment, variant } from "../src/schema.ts";
import { BUYER_CANCEL_LIMIT, buyerCanCancel, cancelByBuyer } from "../src/seller/commerce/buyer-cancel.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { correctRecipient } from "../src/seller/commerce/order-corrections.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote } from "../src/shipping/rules.ts";
import { shippingOptions } from "../src/shipping/shipping.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { withStore } from "../src/platform/tenant.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { ownStore, type Own } from "./w3-own-store.ts";

// T-231 (D-124): the buyer ends an order nobody confirmed or paid yet, through the signed link.

billingTestSetup();
process.env.INTEGRATION_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string }) => e.code ?? e.name ?? String(e));
const place = async (s: Store, quantity: number, over: Record<string, unknown> = {}) => (await placeOrder(db, await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity }, "add"), buyer(over), fakeProviders)).orderId;
const stockOf = async (id: number) => (await platform.select().from(variant).where(eq(variant.id, id)))[0]!.stock;
const statusOf = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!.status;
const cancels = async (id: number) => (await platform.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id))).filter((h) => h.toStatus === "cancelled");
async function bankStore(slug: string): Promise<Own> {
  const s = await ownStore(slug);
  await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
  return s;
}
const transfer = async (s: Store) => place(s, 1, { paymentMethod: "bank_transfer", shippingQuote: formatShippingQuote((await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 })).options) });
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

describe("T-231: the buyer cancels", () => {
  it("a COD order that waits for confirmation: stock returns once, the seller reads why, both are told, and asking twice changes nothing", async () => {
    const s = await makeStore("batal-a", { stock: 10 });
    const id = await place(s, 3, { buyerEmail: "pembeli@example.test" });
    const ref = { storeId: s.storeId, orderId: id };
    expect([await stockOf(s.variantId), await buyerCanCancel(db, ref)]).toEqual([7, true]);
    await Promise.all([cancelByBuyer(db, ref, "mind"), cancelByBuyer(db, ref, "change")]); // a double click
    expect([await statusOf(id), await stockOf(s.variantId), await buyerCanCancel(db, ref)]).toEqual(["cancelled", 10, false]);
    const [h, ...more] = await cancels(id);
    expect(more).toEqual([]);
    expect(h).toMatchObject({ fromStatus: "awaiting_confirmation", actorUserId: BUYER_ACTOR, note: expect.stringMatching(/^Dibatalkan pembeli: /) });
    expect((await platform.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, id))).map((a) => [a.delta, a.reason.startsWith("Pembatalan pesanan")])).toEqual([[3, true]]);
    expect(await getOrderForLink(db, signOrderLink(id))).toMatchObject({ status: "cancelled", cancelledByBuyer: true, paymentExpired: false });
    for (let i = 0; i < 4; i++) await runOnce(platform, { workerId: "t231", batch: 100, providers: fakeProviders });
    const mails = (await platform.select().from(mailOutbox)).filter((m) => /dibatalkan/.test(m.subject)).map((m) => m.textBody).join("\n");
    expect(mails).toContain("sesuai permintaanmu");
    expect(mails).toContain("dibatalkan pembelinya sendiri. Jangan dikirim");
  });

  it("an order on hold too, but never one the seller confirmed; the seller's own cancellation is not called the buyer's", async () => {
    const s = await makeStore("batal-b", { stock: 10 });
    const [held, confirmed, refused] = [await place(s, 1), await place(s, 1), await place(s, 1)];
    await transitionOrder(s.owner, held, "hold", { reason: "menunggu kabar" });
    await cancelByBuyer(db, { storeId: s.storeId, orderId: held }, "double");
    await transitionOrder(s.owner, confirmed, "confirm");
    await transitionOrder(s.owner, refused, "reject", { reason: "di luar jangkauan" });
    expect(await code(cancelByBuyer(db, { storeId: s.storeId, orderId: confirmed }, "mind"))).toBe("not_cancellable");
    expect(await code(cancelByBuyer(db, { storeId: s.storeId, orderId: refused }, "mind"))).toBe("not_cancellable");
    expect([await statusOf(held), await statusOf(confirmed), await stockOf(s.variantId)]).toEqual(["cancelled", "placed", 9]);
    expect(await getOrderForLink(db, signOrderLink(refused))).toMatchObject({ cancelledByBuyer: false });
  });

  it("confirm and cancel at the same moment: exactly one wins and the stock follows it", async () => {
    const s = await makeStore("batal-c", { stock: 10 });
    for (let i = 0; i < 5; i++) {
      const id = await place(s, 1), before = await stockOf(s.variantId);
      const answers = await Promise.all([code(transitionOrder(s.owner, id, "confirm")), code(cancelByBuyer(db, { storeId: s.storeId, orderId: id }, "mind"))]);
      expect(answers.filter((a) => a === "ok")).toHaveLength(1);
      expect([await statusOf(id), await stockOf(s.variantId)]).toEqual(answers[1] === "ok" ? ["cancelled", before + 1] : ["placed", before]);
    }
  });

  it("a bank transfer without a proof; with a proof waiting only the seller can", async () => {
    const s = await bankStore("batal-d");
    const [open, sent] = [await transfer(s), await transfer(s)];
    await uploadPaymentProof(db, { storeId: s.storeId, orderId: sent }, [PNG], async () => undefined);
    await cancelByBuyer(db, { storeId: s.storeId, orderId: open }, "address");
    const ref = { storeId: s.storeId, orderId: sent };
    expect([await statusOf(open), await buyerCanCancel(db, ref), await code(cancelByBuyer(db, ref, "mind")), await statusOf(sent)]).toEqual(["cancelled", false, "not_cancellable", "awaiting_payment"]);
  });

  it("another store's id finds nothing, a reason outside the list is refused, and the limit holds", async () => {
    const a = await makeStore("batal-e"), b = await makeStore("batal-f");
    const id = await place(a, 1);
    expect(await code(cancelByBuyer(db, { storeId: b.storeId, orderId: id }, "mind"))).toBe("not_found");
    expect(await code(cancelByBuyer(db, { storeId: a.storeId, orderId: id }, "<b>x</b>"))).toBe("ZodError");
    // The try from the other store counted there, not here.
    for (let i = 1; i < BUYER_CANCEL_LIMIT.limit - 1; i++) await code(cancelByBuyer(db, { storeId: a.storeId, orderId: id }, randomUUID()));
    expect(await code(cancelByBuyer(db, { storeId: a.storeId, orderId: id }, "x"))).toBe("ZodError"); // the last one inside the limit
    expect(await code(cancelByBuyer(db, { storeId: a.storeId, orderId: id }, "mind"))).toBe("rate_limited");
    expect(await statusOf(id)).toBe("awaiting_confirmation");
  });

  it("never an order that was paid, that a courier holds, or that is past the seller's confirmation, whatever its status says", async () => {
    const s = await makeStore("batal-g", { stock: 10 });
    const [paid, atCourier, shipped] = [await place(s, 1), await place(s, 1), await place(s, 1)];
    await platform.update(order).set({ paidAt: new Date() }).where(eq(order.id, paid));
    await platform.insert(shipment).values({ storeId: s.storeId, orderId: atCourier, requestedBy: s.ownerId, courierCode: "JNE", originAreaId: "a", destinationAreaId: "b", weightKg: 1, status: "queued" });
    await transitionOrder(s.owner, shipped, "confirm");
    await transitionOrder(s.owner, shipped, "process");
    for (const orderId of [paid, atCourier, shipped]) {
      const ref = { storeId: s.storeId, orderId };
      expect([orderId, await buyerCanCancel(db, ref), await code(cancelByBuyer(db, ref, "mind"))]).toEqual([orderId, false, "not_cancellable"]);
    }
    expect(await stockOf(s.variantId)).toBe(7);
  });
});

describe("T-231: the voucher use comes back only when the buyer cancels", () => {
  const PHONE = "081234567890";
  const voucher = (s: Store, over: Record<string, unknown>) => saveVoucher(s.owner, { kind: "percent", scope: "all", value: 1_000, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000), ...over });
  const uses = async (id: number) => {
    const [d] = await platform.select().from(discount).where(eq(discount.id, id));
    return [d!.usedCount, (await platform.select().from(discountBuyerUsage).where(eq(discountBuyerUsage.discountId, id))).reduce((n, u) => n + u.usedCount, 0)];
  };
  const dbCode = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code);

  it("the last use, and the buyer's only one, can be used again; cancelling twice gives it back once", async () => {
    const s = await makeStore("kupon-a", { stock: 10 });
    const v = await voucher(s, { usageLimit: 1, buyerUsageLimit: 1 });
    const id = await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE });
    expect(await code(place(s, 1, { voucherCode: v.code, buyerPhone: PHONE }))).toBe("voucher_unavailable");
    const ref = { storeId: s.storeId, orderId: id };
    await Promise.all([cancelByBuyer(db, ref, "change"), cancelByBuyer(db, ref, "change")]);
    expect(await uses(v.id)).toEqual([0, 0]);
    const again = await place(s, 1, { voucherCode: v.code, buyerPhone: "+6281234567890" });
    expect(await uses(v.id)).toEqual([1, 1]);
    await cancelByBuyer(db, ref, "change");
    expect([await uses(v.id), await statusOf(again)]).toEqual([[1, 1], "awaiting_confirmation"]);
  });

  it("not when the seller ends it, also when the buyer asks afterwards", async () => {
    const s = await makeStore("kupon-b", { stock: 10 });
    const v = await voucher(s, { usageLimit: 5 });
    const id = await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE });
    await transitionOrder(s.owner, id, "reject", { reason: "di luar jangkauan" });
    expect(await code(cancelByBuyer(db, { storeId: s.storeId, orderId: id }, "mind"))).toBe("not_cancellable");
    expect(await uses(v.id)).toEqual([1, 1]);
    await expect(dbCode(withStore(db, s.storeId, (tx) => tx.update(discountRedemption).set({ releasedAt: new Date() }).where(eq(discountRedemption.orderId, id))))).resolves.toBe("42501");
  });

  it("a voucher the seller ended or tightened meanwhile still lets the buyer cancel", async () => {
    const s = await makeStore("kupon-c", { stock: 10 });
    const v = await voucher(s, { usageLimit: 5, buyerUsageLimit: 3 });
    const ids = [await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE }), await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE }), await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE })];
    await platform.update(discount).set({ status: "disabled", buyerUsageLimit: 1 }).where(eq(discount.id, v.id));
    await cancelByBuyer(db, { storeId: s.storeId, orderId: ids[0]! }, "mind");
    expect(await uses(v.id)).toEqual([2, 2]);
  });

  it("after the seller corrected the phone, a use of the other number is never given back in its place", async () => {
    const s = await makeStore("kupon-d", { stock: 10 });
    const v = await voucher(s, { usageLimit: 5, buyerUsageLimit: 1 });
    const [moved] = [await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE }), await place(s, 1, { voucherCode: v.code, buyerPhone: "081298765432" })];
    await correctRecipient(s.owner, moved!, { buyerName: "Budi", buyerPhone: "081298765432", shippingAddress: "Jl. Mawar No. 10, dekat balai desa" });
    await cancelByBuyer(db, { storeId: s.storeId, orderId: moved! }, "address");
    expect(await uses(v.id)).toEqual([1, 2]);
    expect(await code(place(s, 1, { voucherCode: v.code, buyerPhone: "081298765432" }))).toBe("voucher_unavailable");
  });

  it("the app cannot lower a counter itself, nor release a use twice or change the evidence", async () => {
    const s = await makeStore("kupon-e", { stock: 10 });
    const v = await voucher(s, { usageLimit: 5 });
    const id = await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE });
    const asApp = (q: ReturnType<typeof sql>) => dbCode(withStore(db, s.storeId, (tx) => tx.execute(q)));
    expect(await asApp(sql`update discount set used_count = used_count - 1 where id = ${v.id}`)).toBe("23514");
    expect(await asApp(sql`update discount_buyer_usage set used_count = used_count - 1 where discount_id = ${v.id}`)).toBe("23514");
    expect(await asApp(sql`update discount_redemption set released_at = now() where order_id = ${id}`)).toBe("42501");
    await cancelByBuyer(db, { storeId: s.storeId, orderId: id }, "mind");
    expect(await asApp(sql`update discount_redemption set released_at = now() where order_id = ${id}`)).toBe("42501");
    expect(await asApp(sql`update discount_redemption set released_at = null where order_id = ${id}`)).toBe("42501");
    expect(await asApp(sql`update discount_redemption set goods_discount_idr = 0 where order_id = ${id}`)).toBe("42501");
    expect(await uses(v.id)).toEqual([0, 0]);
    // A trigger of its own does not help either, also when the buyers' counters stand above the uses (a corrected phone keeps one).
    const moved = await place(s, 1, { voucherCode: v.code, buyerPhone: PHONE });
    await correctRecipient(s.owner, moved, { buyerName: "Budi", buyerPhone: "081298765432", shippingAddress: "Jl. Mawar No. 10, dekat balai desa" });
    await cancelByBuyer(db, { storeId: s.storeId, orderId: moved }, "address");
    await place(s, 1, { voucherCode: v.code, buyerPhone: "081211112222" });
    expect(await uses(v.id)).toEqual([1, 2]);
    const nested = (table: string, where: string) => dbCode(withStore(db, s.storeId, async (tx) => {
      await tx.execute(sql.raw(`create temp table t231_probe (id bigint) on commit drop`));
      await tx.execute(sql.raw(`create function pg_temp.t231_dec() returns trigger language plpgsql as $$ begin update public.${table} set used_count = used_count - 1 where ${where} = new.id; return new; end $$`));
      await tx.execute(sql.raw(`create trigger t231_dec after insert on t231_probe for each row execute function pg_temp.t231_dec()`));
      await tx.execute(sql`insert into t231_probe values (${v.id})`);
    }));
    expect([await nested("discount", "id"), await nested("discount_buyer_usage", "discount_id"), await uses(v.id)]).toEqual(["23514", "23514", [1, 2]]);
  });

  it("cancelling and ordering with the same voucher at once never deadlocks and never goes over the limit", async () => {
    const s = await makeStore("kupon-f", { stock: 50 });
    const v = await voucher(s, { usageLimit: 5 });
    const phone = (n: number) => `08130000${String(1000 + n)}`;
    for (let i = 0; i < 4; i++) {
      const ids = await Promise.all([0, 1, 2].map((n) => place(s, 1, { voucherCode: v.code, buyerPhone: phone(i * 10 + n) })));
      const got = await Promise.all([...ids.map((orderId) => code(cancelByBuyer(db, { storeId: s.storeId, orderId }, "mind"))), ...[3, 4, 5].map((n) => place(s, 1, { voucherCode: v.code, buyerPhone: phone(i * 10 + n) }).then((x) => x, (e: { code?: string; cause?: { code?: string; message?: string } }) => e.code ?? e.cause?.message ?? String(e)))]);
      expect(got.slice(0, 3)).toEqual(["ok", "ok", "ok"]);
      const extra = got.slice(3).filter((x): x is number => typeof x === "number");
      expect(got.slice(3).filter((x) => typeof x !== "number" && x !== "voucher_unavailable")).toEqual([]);
      expect(await uses(v.id)).toEqual([extra.length, extra.length]);
      for (const orderId of extra) await cancelByBuyer(db, { storeId: s.storeId, orderId }, "mind");
      expect(await uses(v.id)).toEqual([0, 0]);
    }
  });
});
