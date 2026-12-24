import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { authorizeConsole } from "../src/ops/console.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { PAYMENT_ANOMALY_KINDS, paymentAnomalies } from "../src/payments/anomalies.ts";
import { recordPaymentInquiry } from "../src/payments/attempts.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { setPaymentAdapter } from "../src/payments/jobs.ts";
import { FakeProviderCheck, saveProviderKey, setPaymentAccountDetails, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders, type Providers } from "../src/payments/providers.ts";
import { paymentAttempt } from "../src/payments/schema-payments.ts";
import { confirmPaymentByHand, FakeAutoLarisAccounts, resolveBuyerOrder, retryOrderPayment, setSellerPaymentTransport } from "../src/payments/seller.ts";
import { bindSession } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { auditLog, order, refund } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeOperator, makeStore, platform } from "./helpers.ts";
import { paidPrepaid, sessionOf, withoutGuard, type S } from "./t37-fixtures.ts";

// T-91 (SA-56, ADR-0013 decision 27): the operator's read-only payment-anomaly queue. The anomalies come from the real payment services on fakes.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const reason = { reason: "uji pembatalan pesanan" };
let platformFake: FakeAutoLaris;
const providers = (): Providers => ({ ...fakeProviders, payment: platformFake });
beforeEach(() => {
  setSellerPaymentTransport(new FakeAutoLarisAccounts());
  platformFake = new FakeAutoLaris();
  setPaymentAdapter(platformFake);
  setProviderCheckTransport(new FakeProviderCheck());
});
afterEach(() => {
  setSellerPaymentTransport(null);
  setPaymentAdapter(null);
  setProviderCheckTransport(null);
});

/** A store paid on its own AutoLaris account (sandbox fakes). */
async function ownStore(slug: string) {
  const s = await makeStore(slug);
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T91-MENGANTAR-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await saveProviderKey(me, { provider: "autolaris", environment: "sandbox", apiKey: `CANARY-T91-AUTOLARIS-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
  await setPaymentAccountDetails(me, { originAreaId: "3517100", destinationAreaId: "3518010", shipperEmail: `${slug}@example.invalid`, senderAddress: "Jl. Braga No. 1, Bandung 40111", paymentOnlyConfirmed: true });
  return { ...s, me };
}
let phone = 0;
const drain = async () => { for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t91", providers: providers() })).length === 0) break; };
/** A prepaid order with an accepted, unpaid instruction. */
async function openPayment(s: S) {
  const shippingQuote = formatShippingQuote((await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 })).options);
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer", shippingQuote, buyerPhone: `0818${String(++phone).padStart(8, "0")}` }), providers());
  await drain();
  const [a] = await platform.select().from(paymentAttempt).where(eq(paymentAttempt.orderId, orderId));
  return { orderId, cartId, a: a! };
}
const inquire = (s: S, a: { id: string }, data: Record<string, unknown>, rc = "00") => recordPaymentInquiry({ exec: platform, storeId: s.storeId }, a.id, { rc, ket: "Sukses", data }, { source: "status_check", mode: "fake" });
const byHand = { reason: "uang masuk di mutasi", evidence: "MUT-T91" };

describe("T-91 operator payment-anomaly queue", () => {
  it("needs finance.read, in the service and at the route; a refusal is audited", async () => {
    const reader = await makeOperator(["finance.read"]);
    const without = await makeOperator(["tenants.read", "payouts.process", "dashboard.read"]);
    expect(await paymentAnomalies(reader)).toEqual({ rows: [], more: false });
    expect((await authorizeConsole(platform, reader.userId, "/admin/money/anomalies")).caps).toContain("finance.read");
    expect(await code(paymentAnomalies(without))).toBe("forbidden");
    expect(await code(authorizeConsole(platform, without.userId, "/admin/money/anomalies"))).toBe("forbidden");
    expect(await platform.select().from(auditLog).where(and(eq(auditLog.actorUserId, without.userId), eq(auditLog.actorCapability, "finance.read"), eq(auditLog.outcome, "denied")))).toHaveLength(2);
  });

  it("second_settled: two settled attempts of one order on the seller's account, with the other attempt and the seller's refund as evidence", async () => {
    const op = await makeOperator(["finance.read"]);
    const s = await ownStore("toko-a");
    const { orderId, cartId, a: first } = await openPayment(s);
    await withoutGuard("payment_attempt", "payment_attempt_guard", () => admin.execute(sql`update payment_attempt set expires_at = now() - interval '1 hour' where id = ${first.id}`));
    const second = await retryOrderPayment(db, (await resolveBuyerOrder(db, { orderId, cartId }))!, platformFake);
    await drain();
    await confirmPaymentByHand(s.me, { attemptId: second.id, ...byHand });
    expect((await paymentAnomalies(op)).rows).toEqual([]); // one settled attempt is a normal sale
    await confirmPaymentByHand(s.me, { attemptId: first.id, ...byHand });
    const { rows } = await paymentAnomalies(op);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "second_settled", storeId: s.storeId, orderId, orderStatus: "placed", testOrder: true, moneyMode: "seller_owned", attemptId: first.id, attemptNo: 1, totalIdr: first.totalIdr, otherSettledNos: [2], confirmedByHand: true, sellerRefundedIdr: 0, refund: null });
    expect(Math.abs(rows[0]!.at.getTime() - Date.now())).toBeLessThan(60_000); // a real instant, not an unparsed driver string
    await recordSellerRefund(s.me, orderId, { amountIdr: 5_000, refundedOn: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10), method: "bank_transfer", reason: "kelebihan bayar" });
    expect((await paymentAnomalies(op)).rows[0]!.sellerRefundedIdr).toBe(5_000);
  });

  it("paid_after_close: a payment settled after the order was cancelled, on the seller's account and on platform-held money (with its refund)", async () => {
    const op = await makeOperator(["finance.read"]);
    const own = await ownStore("toko-a");
    const x = await openPayment(own);
    await transitionOrder(own.me, x.orderId, "cancel", reason);
    await inquire(own, x.a, { status: "PAID", amount: x.a.totalIdr });
    const held = await makeStore("toko-b");
    const y = await openPayment(held);
    await transitionOrder(held.owner, y.orderId, "cancel", reason);
    await inquire(held, y.a, { status: "PAID", amount: y.a.totalIdr });
    const { rows } = await paymentAnomalies(op, { kind: "paid_after_close" });
    expect(rows.map((r) => [r.orderId, r.moneyMode, r.orderStatus])).toEqual([[y.orderId, "platform_held", "cancelled"], [x.orderId, "seller_owned", "cancelled"]]); // newest first
    const [r] = await platform.select().from(refund).where(eq(refund.orderId, y.orderId));
    expect(rows[0]!.refund).toEqual({ id: r!.id, status: "pending" });
    expect(rows[1]!.refund).toBeNull();
    // A failed refund is still owed, so it stays visible as the refund to reopen instead of reading as "no refund".
    await withoutGuard("refund", "refund_guard", () => admin.execute(sql`update refund set status = 'failed', failure_reason = 'rekening salah' where id = ${r!.id}`));
    expect((await paymentAnomalies(op, { kind: "paid_after_close" })).rows[0]!.refund).toEqual({ id: r!.id, status: "failed" });
    // Reading changed nothing: both orders stay cancelled and unpaid.
    for (const id of [x.orderId, y.orderId]) expect((await platform.select().from(order).where(eq(order.id, id)))[0]).toMatchObject({ status: "cancelled", paidAt: null });
  });

  it("amount_mismatch: a paid status word with another amount is listed once and leaves when a check settles it; pending, unknown words and normal payments are never listed", async () => {
    const op = await makeOperator(["finance.read"]);
    const s = await makeStore("toko-a");
    await paidPrepaid(s); // a normal verified payment
    const waiting = await openPayment(s);
    await inquire(s, waiting.a, { status: "PENDING" }, "02");
    const odd = await openPayment(s);
    await inquire(s, odd.a, { status: "SETTLING", amount: odd.a.totalIdr });
    const short = await openPayment(s);
    await inquire(s, short.a, { status: "PAID", amount: short.a.totalIdr - 1 });
    await inquire(s, short.a, { status: "PAID", amount: short.a.totalIdr - 1 });
    const { rows } = await paymentAnomalies(op);
    expect(rows.map((r) => [r.kind, r.orderId, r.orderStatus, r.totalIdr])).toEqual([["amount_mismatch", short.orderId, "awaiting_payment", short.a.totalIdr]]);
    await inquire(s, short.a, { status: "PAID", amount: short.a.totalIdr });
    expect((await paymentAnomalies(op)).rows).toEqual([]);
  });

  it("filters by category, carries no buyer or provider identifier, and is bounded", async () => {
    const op = await makeOperator(["finance.read"]);
    const s = await ownStore("toko-a");
    const late = await openPayment(s);
    await transitionOrder(s.me, late.orderId, "cancel", reason);
    await inquire(s, late.a, { status: "PAID", amount: late.a.totalIdr });
    const short = await openPayment(s);
    await inquire(s, short.a, { status: "PAID", amount: 1 });
    const counts = await Promise.all(PAYMENT_ANOMALY_KINDS.map(async (kind) => (await paymentAnomalies(op, { kind })).rows.map((r) => r.kind)));
    expect(counts).toEqual([[], ["paid_after_close"], ["amount_mismatch"]]);
    const text = JSON.stringify(await paymentAnomalies(op));
    for (const secret of ["Budi Santoso", late.a.reffId, late.a.transactionId!, "0818", "Jl. Merdeka"]) expect(text).not.toContain(secret);
    // 100 further anomalies (superuser copies of one attempt): the page stays at 100 rows and says that older ones exist.
    await withoutGuard("payment_attempt", "payment_attempt_insert_guard", () => admin.execute(sql`
      insert into payment_attempt (store_id, order_id, owner_id, attempt_no, request_key, reff_id, channel_code, customer, amount_idr, admin_fee_idr, total_idr, expires_at, next_advice_at, payment_account_id, environment)
      select store_id, order_id, owner_id, n, 'bulk-' || n, 'bulk' || n, channel_code, customer, amount_idr, admin_fee_idr, total_idr, expires_at, next_advice_at, payment_account_id, environment
        from payment_attempt, generate_series(2, 101) n where id = ${late.a.id}`));
    await admin.execute(sql`insert into payment_anomaly (store_id, order_id, attempt_id, kind) select store_id, order_id, id, 'second_settled' from payment_attempt where order_id = ${late.orderId} and attempt_no > 1`);
    const full = await paymentAnomalies(op);
    expect([full.rows.length, full.more]).toEqual([100, true]);
  });
});
