import { and, eq, sql, type SQL } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { verifyLedger } from "../src/ledger/verify.ts";
import { enqueue, enqueuePlatform, runOnce } from "../src/ops/jobs/jobs.ts";
import { getOrderForLink, signOrderLink } from "../src/ops/jobs/notify.ts";
import { cancelByBuyer } from "../src/seller/commerce/buyer-cancel.ts";
import { PAYMENT_VERIFY, recordPaymentInquiry } from "../src/payments/attempts.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP } from "../src/payments/bank-transfer.ts";
import { acceptPaymentCallback } from "../src/payments/callback.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { checkSellerPayments, expireUnpaidPrepaidOrders, PAYMENT_ORDER_EXPIRE, setPaymentAdapter } from "../src/payments/jobs.ts";
import { FakeProviderCheck, removeProviderKey, saveProviderKey, setPaymentAccountDetails, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders, type Providers } from "../src/payments/providers.ts";
import { paymentAnomaly, paymentAttempt, paymentObservation } from "../src/payments/schema-payments.ts";
import { confirmPaymentByHand, FakeAutoLarisAccounts, retryOrderPayment, setSellerPaymentTransport } from "../src/payments/seller.ts";
import { PAYMENT_EXPIRY_ACTOR, UNPAID_EXPIRY_MAX_CHECKS } from "../src/payments/settings.ts";
import { callbackToken } from "../src/payments/signature.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { withStore } from "../src/platform/tenant.ts";
import { saveFlashSale, saveVoucher } from "../src/promotions/manage.ts";
import { discount, flashSaleItem } from "../src/promotions/schema-promotions.ts";
import { ledgerEntry, mailOutbox, order, orderSellerRefund, orderStatusHistory, stockAdjustment, variant } from "../src/schema.ts";
import { createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { sellerCollected } from "../src/seller/commerce/dashboard.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { getOrder, listOrders, recordSellerRefund, transitionOrder, wibToday } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-88 (PR-4, Q-10): unpaid orders on the store's own AutoLaris account expire 24 hours after their newest bill, on a fresh "not paid" from the
// provider only, and give their stock back once. Fake accounts, no network. Races are held at a gate or a database lock, never timed.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? String(e));
const KEY = (slug: string) => `CANARY-T88-AUTOLARIS-${slug}-0123456789abcdef`;
let accounts: FakeAutoLarisAccounts;
let platformFake: FakeAutoLaris;
const providers = (): Providers => ({ ...fakeProviders, payment: platformFake });
// mail_outbox has no FK to the truncated tables, so the shared helper's cascade does not reach it.
beforeEach(() => admin.execute("truncate mail_outbox restart identity"));
beforeEach(() => {
  setSellerPaymentTransport((accounts = new FakeAutoLarisAccounts()));
  setPaymentAdapter((platformFake = new FakeAutoLaris()));
  setProviderCheckTransport(new FakeProviderCheck());
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  setSellerPaymentTransport(null);
  setPaymentAdapter(null);
  setProviderCheckTransport(null);
  vi.restoreAllMocks();
});

type Own = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope; fake: FakeAutoLaris };
async function ownStore(slug: string): Promise<Own> {
  const s = await makeStore(slug);
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T88-MENGANTAR-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await saveProviderKey(me, { provider: "autolaris", environment: "sandbox", apiKey: KEY(slug), proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
  await setPaymentAccountDetails(me, { originAreaId: "3517100", destinationAreaId: "3518010", shipperEmail: `${slug}@example.invalid`, senderAddress: "Jl. Braga No. 1, Bandung 40111", paymentOnlyConfirmed: true });
  return { ...s, me, fake: accounts.account(KEY(slug)) };
}
let phone = 0;
async function submit(s: Pick<Own, "sf" | "variantId">, over: Record<string, unknown> = {}, quantity = 1, cart?: string) {
  const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity, weightGrams: 1000 }], subtotal: 100_000 * quantity });
  const cartId = await setCartLine(s.sf, cart, { variantId: s.variantId, quantity }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer", shippingQuote: formatShippingQuote(quote.options), buyerPhone: `0817${String(++phone).padStart(8, "0")}`, ...over }), providers());
  for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t88", providers: providers() })).length === 0) break;
  return orderId;
}
const attemptsOf = (orderId: number) => admin.select().from(paymentAttempt).where(eq(paymentAttempt.orderId, orderId)).orderBy(paymentAttempt.attemptNo);
const orderOf = async (orderId: number) => (await admin.select().from(order).where(eq(order.id, orderId)))[0]!;
const statusOf = async (orderId: number) => (await orderOf(orderId)).status;
const stockOf = async (id: number) => (await admin.select({ n: variant.stock }).from(variant).where(eq(variant.id, id)))[0]!.n;
const restocks = (orderId: number) => admin.select().from(stockAdjustment).where(eq(stockAdjustment.orderId, orderId));
const paid = (a: { totalIdr: number }) => ({ rc: "00", ket: "Sukses", data: { status: "PAID", amount: a.totalIdr } });
/** Superuser time travel past the guards: every bill of the order expired `hours` ago, and it is due for a check. */
const age = (orderId: number, hours = 25) => admin.transaction(async (tx) => {
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(sql`update payment_attempt set expires_at = now() - ${hours} * interval '1 hour', next_advice_at = now() - interval '1 second' where order_id = ${orderId}`);
  await tx.execute(sql`update "order" set created_at = now() - ${hours + 24} * interval '1 hour' where id = ${orderId}`);
});
const dueNow = (orderId: number) => admin.execute(sql`update payment_attempt set next_advice_at = now() - interval '1 second' where order_id = ${orderId}`);
const dropBills = (id: number) => admin.transaction(async (tx) => {
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(sql`delete from payment_attempt_event where attempt_id in (select id from payment_attempt where order_id = ${id})`);
  await tx.execute(sql`delete from payment_attempt where order_id = ${id}`);
});
const sweep = () => expireUnpaidPrepaidOrders(platform, platformFake);
/** An overdue unpaid order with its one accepted bill. */
async function overdue(s: Own, over: Record<string, unknown> = {}, quantity = 1, cart?: string) {
  const orderId = await submit(s, over, quantity, cart);
  await age(orderId);
  return { orderId, a: (await attemptsOf(orderId))[0]! };
}
/** An overdue order with two accepted bills; the sweep stops at the provider call for the last bill it asks about until `release`. */
async function heldAtSecondBill(s: Own) {
  const orderId = await submit(s);
  await age(orderId);
  await retryOrderPayment(db, { storeId: s.storeId, orderId }, platformFake);
  for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t88", providers: providers() })).length === 0) break;
  await age(orderId);
  const advice = s.fake.advice.bind(s.fake);
  let release!: () => void, reached!: () => void;
  const released = new Promise<void>((r) => (release = r)), atGate = new Promise<void>((r) => (reached = r));
  const asked: string[] = [];
  s.fake.advice = async (i) => {
    asked.push(i.transactionId);
    if (asked.length === 2) { reached(); await released; }
    return advice(i);
  };
  const run = sweep();
  await atGate;
  const first = (await attemptsOf(orderId)).find((a) => a.transactionId === asked[0])!;
  return { orderId, first, finish: async () => { release(); return run; } };
}

/** A database lock held by the superuser until `release`. */
async function holding(lock: SQL) {
  let open!: () => void, ready!: (pid: number) => void;
  const opened = new Promise<void>((r) => (open = r)), held = new Promise<number>((r) => (ready = r));
  const done = admin.transaction(async (tx) => {
    await tx.execute(lock);
    ready(Number((await tx.execute(sql`select pg_backend_pid() as pid`))[0]!.pid));
    await opened;
  });
  return { pid: await held, release: async () => { open(); await done; } };
}
/** Wait until exactly one session waits on `pid`, and return it. */
async function blockedBy(pid: number) {
  let found = 0;
  await vi.waitFor(async () => {
    const rows = await admin.execute(sql`select pid from pg_stat_activity where datname = current_database() and ${pid}::integer = any(pg_blocking_pids(pid))`);
    expect(rows).toHaveLength(1);
    found = Number(rows[0]!.pid);
  }, { timeout: 5_000 });
  return found;
}

describe("T-88 expiry of unpaid AutoLaris orders", () => {
  it("cancels an order 24 hours after its newest bill expired, on a fresh not-paid answer, gives the stock back once, and a replay changes nothing", async () => {
    const s = await ownStore("expire");
    const start = await stockOf(s.variantId);
    const late = await overdue(s, { buyerEmail: "pembeli@example.com" }, 2);
    const within = await submit(s);
    await age(within, 23);
    expect(await stockOf(s.variantId)).toBe(start - 3);
    // Through the scheduled job: the kind is registered in the database (migration 0043).
    await enqueuePlatform(platform, { kind: PAYMENT_ORDER_EXPIRE, key: "t88" });
    await runOnce(platform, { workerId: "t88", providers: providers() });
    expect(await statusOf(late.orderId)).toBe("cancelled");
    expect(await statusOf(within)).toBe("awaiting_payment");
    expect(s.fake.adviceCalls).toEqual([late.a.transactionId]);
    expect(await stockOf(s.variantId)).toBe(start - 1);
    await dueNow(late.orderId);
    expect(await sweep()).toBe(0);
    expect((await restocks(late.orderId)).map((r) => r.delta)).toEqual([2]);
    expect(await stockOf(s.variantId)).toBe(start - 1);
    const [h] = await admin.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, late.orderId));
    expect(h).toMatchObject({ fromStatus: "awaiting_payment", toStatus: "cancelled", actorUserId: PAYMENT_EXPIRY_ACTOR });
    // The seller, the buyer page and the mails say why.
    expect(await getOrder(s.me, late.orderId)).toMatchObject({ paymentExpired: true, paidAfterClose: false });
    expect(await getOrderForLink(db, signOrderLink(late.orderId))).toMatchObject({ status: "cancelled", paymentExpired: true, paidAfterClose: false });
    for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t88", providers: providers() })).length === 0) break;
    const mails = (await admin.select().from(mailOutbox)).filter((m) => m.subject.includes(`#${late.orderId} dibatalkan`));
    expect(mails.map((m) => m.toEmail).sort()).toEqual([expect.stringMatching(/^expire-owner-/), "pembeli@example.com"]); // one mail each: the owner and the buyer
    for (const m of mails) expect(m.textBody).toContain("otomatis karena pembayarannya belum masuk sampai batas waktu");
    // A cancellation by the seller is not called an expiry.
    await transitionOrder(s.me, within, "cancel", { reason: "Barang rusak" });
    expect(await getOrder(s.me, within)).toMatchObject({ paymentExpired: false });
  });

  it("leaves COD, bank transfer, platform-held orders and another store's running order alone", async () => {
    const s = await ownStore("exclude");
    const other = await ownStore("exclude-b");
    await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    const legacy = await makeStore("exclude-legacy");
    const cod = await submit(s, { paymentMethod: "cod" }), bank = await submit(s, { paymentMethod: "bank_transfer" }), held = await submit(legacy), running = await submit(other);
    for (const id of [cod, bank, held]) await age(id);
    // A platform-held order without a bill, in a store that has its own account by now (legacy orders keep their mode).
    const old = await submit(s);
    await age(old);
    await dropBills(old);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update order_financials set money_mode = 'platform_held', payment_fee_bearer = null, cod_fee_bearer = null, fee_rate_version = null, buyer_fee_idr = 0, expected_cod_fee_idr = 0 where order_id = ${old}`);
    });
    const mine = await overdue(s);
    expect(await sweep()).toBe(1);
    expect(await statusOf(mine.orderId)).toBe("cancelled");
    expect(await statusOf(old)).toBe("awaiting_payment");
    expect(await Promise.all([cod, bank, held, running].map(statusOf))).toEqual(["awaiting_confirmation", "awaiting_payment", "awaiting_payment", "awaiting_payment"]);
    expect(platformFake.adviceCalls).toEqual([]);
    expect(other.fake.adviceCalls).toEqual([]);
  });

  it("an order without any bill expires 24 hours after it was made", async () => {
    const s = await ownStore("nobill");
    const orderId = await submit(s), fresh = await submit(s);
    await age(orderId, 1);
    await dropBills(orderId);
    await dropBills(fresh);
    expect(await sweep()).toBe(1);
    expect(await statusOf(orderId)).toBe("cancelled");
    expect(await statusOf(fresh)).toBe("awaiting_payment");
  });

  it("in a mixed order the tracked line gets its stock back and the line with unlimited stock is not touched", async () => {
    const s = await ownStore("unlimited");
    const productId = await createProduct(s.me, { title: "E-Book", kind: "digital", status: "draft", variant: { title: "PDF", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, productId, { label: "Unduh", url: "https://drive.google.com/file/d/t88-fixture/view" });
    await updateProduct(s.me, productId, { title: "E-Book", description: "", kind: "digital", status: "active", slug: null });
    const [digital] = await admin.select().from(variant).where(eq(variant.productId, productId));
    expect(digital!.trackStock).toBe(false);
    const start = await stockOf(s.variantId);
    const cartId = await setCartLine(s.sf, undefined, { variantId: digital!.id, quantity: 1 }, "add");
    const { orderId } = await overdue(s, { buyerEmail: "pembeli@example.com" }, 2, cartId);
    expect(await stockOf(s.variantId)).toBe(start - 2);
    expect(await sweep()).toBe(1);
    expect(await statusOf(orderId)).toBe("cancelled");
    expect((await restocks(orderId)).map((r) => [r.variantId, r.delta])).toEqual([[s.variantId, 2]]);
    expect([await stockOf(s.variantId), await stockOf(digital!.id)]).toEqual([start, 0]);
  });

  it("an unknown or lost answer keeps the order, waits longer each time and stops asking after the bound; a later clear answer still expires it", async () => {
    const s = await ownStore("unknown");
    const { orderId, a } = await overdue(s);
    s.fake.adviceResults.set(a.transactionId!, { rc: "00", ket: "?", data: { status: "SUCCESS", amount: a.totalIdr } });
    expect(await sweep()).toBe(0);
    const wait = async () => Math.round(((await attemptsOf(orderId))[0]!.nextAdviceAt.getTime() - Date.now()) / 60_000);
    expect(await wait()).toBe(5);
    expect(await sweep()).toBe(0); // not due: no second call
    expect(s.fake.adviceCalls).toHaveLength(1);
    s.fake.crashAdvice = true;
    await dueNow(orderId);
    expect(await sweep()).toBe(0);
    expect(await wait()).toBe(10);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
    expect((await attemptsOf(orderId))[0]!.status).toBe("unknown");
    for (let i = 0; i < UNPAID_EXPIRY_MAX_CHECKS + 3; i++) { await dueNow(orderId); await sweep(); }
    expect(s.fake.adviceCalls).toHaveLength(UNPAID_EXPIRY_MAX_CHECKS);
    expect(vi.mocked(console.log).mock.calls.filter((c) => String(c[0]).includes("payment.order_expire.gave_up"))).toHaveLength(1);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
    // Another order: unknown first, then a clear answer.
    s.fake.crashAdvice = false;
    const b = await overdue(s);
    s.fake.adviceResults.set(b.a.transactionId!, { rc: "99" });
    expect(await sweep()).toBe(0);
    s.fake.adviceResults.delete(b.a.transactionId!);
    await dueNow(b.orderId);
    expect(await sweep()).toBe(1);
    expect(await statusOf(b.orderId)).toBe("cancelled");
  });

  it("a bill whose creation is unresolved, or an account that cannot be opened, keeps the order", async () => {
    const s = await ownStore("unresolved");
    const { orderId: open } = await overdue(s);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update payment_attempt set request_state = 'unknown' where order_id = ${open}`);
    });
    expect(await sweep()).toBe(0);
    const { orderId } = await overdue(s);
    await removeProviderKey(s.me, { provider: "autolaris", proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
    expect(await sweep()).toBe(0);
    expect((await attemptsOf(orderId))[0]!.nextAdviceAt.getTime()).toBeGreaterThan(Date.now() + 5.9 * 3_600_000); // no hot loop on a closed account
    expect([await statusOf(open), await statusOf(orderId)]).toEqual(["awaiting_payment", "awaiting_payment"]);
    expect(s.fake.adviceCalls).toEqual([]);
  });

  it("a \"not paid\" from a key saved after the bill proves nothing and keeps the order; a paid answer on that key still settles it", async () => {
    const s = await ownStore("rekey");
    const { orderId, a } = await overdue(s);
    s.fake.adviceResults.set(a.transactionId!, paid(a)); // the buyer paid on the account that made the bill
    const proof = () => issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" });
    const connect = async (apiKey: string) => saveProviderKey(s.me, { provider: "autolaris", environment: "sandbox", apiKey, proofId: await proof() });
    const [second, third] = [`${KEY("rekey")}-second`, `${KEY("rekey")}-third`];
    await connect(second);
    expect(await sweep()).toBe(0);
    expect(accounts.account(second).adviceCalls).toEqual([a.transactionId]);
    await removeProviderKey(s.me, { provider: "autolaris", proofId: await proof() });
    await connect(third);
    await dueNow(orderId);
    expect(await sweep()).toBe(0);
    expect(accounts.account(third).adviceCalls).toEqual([a.transactionId]);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
    // The same AutoLaris account under a new key knows the bill: its paid answer is as good as before.
    accounts.account(third).adviceResults.set(a.transactionId!, paid(a));
    await dueNow(orderId);
    expect(await sweep()).toBe(0);
    expect(await statusOf(orderId)).toBe("placed");
  });

  it("every order the sweep stops reading is logged once with its id: a notice nobody could check, an account without a key; one found paid on the last check is not", async () => {
    const s = await ownStore("gaveup");
    const lines = (event: string, orderId: number) => vi.mocked(console.log).mock.calls.filter((c) => String(c[0]).includes(`"${event}"`) && String(c[0]).includes(`"orderId":${orderId},`)).length;
    const rounds = async (orderId: number, n: number) => { for (let i = 0; i < n; i++) { await dueNow(orderId); await sweep(); } };
    const notice = await overdue(s);
    await enqueue(platform, { kind: PAYMENT_VERIFY, storeId: s.storeId, key: "t88:dead", payload: { attemptId: notice.a.id } });
    await admin.execute(sql`update job set status = 'dead' where key = 't88:dead'`);
    await rounds(notice.orderId, UNPAID_EXPIRY_MAX_CHECKS + 3);
    expect([s.fake.adviceCalls.length, lines("payment.order_expire.gave_up", notice.orderId)]).toEqual([UNPAID_EXPIRY_MAX_CHECKS, 1]);
    const late = await overdue(s);
    s.fake.adviceResults.set(late.a.transactionId!, { rc: "99" });
    await rounds(late.orderId, UNPAID_EXPIRY_MAX_CHECKS - 1);
    s.fake.adviceResults.set(late.a.transactionId!, paid(late.a));
    await rounds(late.orderId, 1);
    expect([await statusOf(late.orderId), lines("payment.order_expire.gave_up", late.orderId)]).toEqual(["placed", 0]);
    const closed = await overdue(s);
    await removeProviderKey(s.me, { provider: "autolaris", proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
    await rounds(closed.orderId, UNPAID_EXPIRY_MAX_CHECKS + 3);
    expect([lines("payment.order_expire.failed", closed.orderId), lines("payment.order_expire.gave_up", closed.orderId)]).toEqual([UNPAID_EXPIRY_MAX_CHECKS, 1]);
    expect([await statusOf(notice.orderId), await statusOf(closed.orderId)]).toEqual(["awaiting_payment", "awaiting_payment"]);
  });

  it("an expired order keeps its voucher use, like every other cancellation (D-84, D-124)", async () => {
    const s = await ownStore("voucher");
    const v = await saveVoucher(s.me, { kind: "percent", scope: "all", value: 1_000, usageLimit: 1, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
    const { orderId } = await overdue(s, { voucherCode: v.code });
    expect(await sweep()).toBe(1);
    expect(await statusOf(orderId)).toBe("cancelled");
    expect((await admin.select({ used: discount.usedCount }).from(discount).where(eq(discount.id, v.id)))[0]).toEqual({ used: 1 });
  });

  it("an expired order gives its flash sale quota back, on the worker's own login (T-238, D-133)", async () => {
    const s = await ownStore("kilat");
    await saveFlashSale(s.me, { title: "Kilat", startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000), items: [{ variantId: s.variantId, salePriceIdr: 60_000, stockCap: 3 }] });
    const sold = async () => (await admin.select({ n: flashSaleItem.soldCount }).from(flashSaleItem))[0]!.n;
    const { orderId } = await overdue(s, {}, 2);
    expect(await sold()).toBe(2);
    expect([await sweep(), await statusOf(orderId), await sold()]).toEqual([1, "cancelled", 0]);
  });

  it("the buyer cannot end an order that has an online bill: money may be on its way (T-231)", async () => {
    const s = await ownStore("tagihan");
    const { orderId } = await overdue(s);
    expect(await cancelByBuyer(db, { storeId: s.storeId, orderId }, "mind").then(() => "ok", (e: { code?: string }) => e.code)).toBe("not_cancellable");
    expect(await statusOf(orderId)).toBe("awaiting_payment");
  });

  it("in a live provider mode the sweep is off while the paid words are unverified: no call, no cancellation", async () => {
    const s = await ownStore("live");
    const { orderId } = await overdue(s);
    const adapterFor = vi.fn(accounts.adapterFor.bind(accounts));
    setSellerPaymentTransport({ mode: "live", adapterFor });
    expect(await sweep()).toBe(0);
    expect(adapterFor).not.toHaveBeenCalled();
    expect(await statusOf(orderId)).toBe("awaiting_payment");
  });
});

describe("T-88 payment versus expiry", () => {
  it("with the payment gateway switched off (T-161) nobody is asked and nothing is cancelled; switched on again the order expires", async () => {
    const s = await ownStore("gwoff");
    const late = await overdue(s);
    vi.stubEnv("PAYMENT_GATEWAY", "");
    await enqueuePlatform(platform, { kind: PAYMENT_ORDER_EXPIRE, key: "t88-off" });
    await runOnce(platform, { workerId: "t88", providers: providers() });
    expect(await statusOf(late.orderId)).toBe("awaiting_payment");
    expect(s.fake.adviceCalls).toEqual([]);
    vi.stubEnv("PAYMENT_GATEWAY", "autolaris");
    await enqueuePlatform(platform, { kind: PAYMENT_ORDER_EXPIRE, key: "t88-on" });
    await runOnce(platform, { workerId: "t88", providers: providers() });
    expect(await statusOf(late.orderId)).toBe("cancelled");
  });

  it("a bill found paid by the expiry check settles the order instead of cancelling it", async () => {
    const s = await ownStore("foundpaid");
    const { orderId, a } = await overdue(s);
    s.fake.adviceResults.set(a.transactionId!, paid(a));
    expect(await sweep()).toBe(0);
    expect(await statusOf(orderId)).toBe("placed");
    expect(await restocks(orderId)).toEqual([]);
  });

  it("a payment settled between the provider check and the cancellation wins: the order stays paid and keeps its stock", async () => {
    const s = await ownStore("paywins");
    const start = await stockOf(s.variantId);
    const { orderId, first, finish } = await heldAtSecondBill(s);
    await recordPaymentInquiry({ exec: platform, storeId: s.storeId }, first.id, paid(first), { source: "callback", mode: "fake" });
    expect(await finish()).toBe(0);
    expect(await statusOf(orderId)).toBe("placed");
    expect(await stockOf(s.variantId)).toBe(start - 1);
    expect(await admin.select().from(paymentAnomaly)).toEqual([]);
  });

  it("an expiry that waits on a running settlement's order lock reads the paid order, not the unpaid one it saw before", async () => {
    const s = await ownStore("locked");
    const start = await stockOf(s.variantId);
    const { orderId, a } = await overdue(s);
    // The sweep is held at its first transaction after the provider's "not paid" was recorded: the cancelling one.
    let go!: () => void, reached!: () => void;
    const gate = new Promise<void>((r) => (go = r)), atGate = new Promise<void>((r) => (reached = r));
    let held = false;
    const transaction = async (...args: Parameters<typeof platform.transaction>) => {
      if (!held && (await admin.select().from(paymentObservation).where(eq(paymentObservation.source, "expiry_check"))).length > 0) { held = true; reached(); await gate; }
      return platform.transaction(...args);
    };
    const slow = new Proxy(platform, { get: (t, k) => (k === "transaction" ? transaction : Reflect.get(t, k, t)) });
    const run = expireUnpaidPrepaidOrders(slow, platformFake);
    await atGate;
    // The settlement holds the order lock and stops before it writes the history row.
    const barrier = await holding(sql`lock table order_status_history in share mode`);
    const settle = recordPaymentInquiry({ exec: platform, storeId: s.storeId }, a.id, paid(a), { source: "callback", mode: "fake" });
    const settlePid = await blockedBy(barrier.pid);
    go();
    await blockedBy(settlePid);
    await barrier.release();
    expect(await settle).toMatchObject({ classification: "paid", applied: true });
    expect(await run).toBe(0);
    expect(await statusOf(orderId)).toBe("placed");
    expect(await stockOf(s.variantId)).toBe(start - 1);
  });

  it("an unknown answer recorded after the check keeps the order", async () => {
    const s = await ownStore("turnsunknown");
    const { orderId, first, finish } = await heldAtSecondBill(s);
    await recordPaymentInquiry({ exec: platform, storeId: s.storeId }, first.id, { rc: "99" }, { source: "callback", mode: "fake" });
    expect(await finish()).toBe(0);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
  });

  it("a new bill the buyer asked for during the check keeps the order", async () => {
    const s = await ownStore("newbill");
    const { orderId, finish } = await heldAtSecondBill(s);
    await retryOrderPayment(db, { storeId: s.storeId, orderId }, platformFake);
    expect(await finish()).toBe(0);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
    expect(await attemptsOf(orderId)).toHaveLength(3);
  });

  it("a payment notice whose own check has not run yet keeps the order", async () => {
    const s = await ownStore("claim");
    const { orderId, first, finish } = await heldAtSecondBill(s);
    await acceptPaymentCallback(db, { token: callbackToken(first.reffId), rawBody: JSON.stringify({ reff_id: first.reffId, trx_id: first.transactionId, amount: first.totalIdr, status: "PAID" }) });
    expect(await finish()).toBe(0);
    expect(await statusOf(orderId)).toBe("awaiting_payment");
  });

  it("a settlement waiting on the expiry's order lock finds the order cancelled: one restock, one anomaly, never a revived order", async () => {
    const s = await ownStore("expirewins");
    const start = await stockOf(s.variantId);
    const { orderId, a } = await overdue(s);
    // Barrier: the variant row is held, so the expiry stops inside its transaction, after it cancelled and before it restocks.
    const barrier = await holding(sql`select 1 from variant where id = ${s.variantId} for update`);
    const run = sweep();
    const expiryPid = await blockedBy(barrier.pid);
    const settle = recordPaymentInquiry({ exec: platform, storeId: s.storeId }, a.id, paid(a), { source: "callback", mode: "fake" });
    await blockedBy(expiryPid);
    await barrier.release();
    expect(await run).toBe(1);
    expect(await settle).toEqual({ classification: "paid", applied: true, quarantined: true });
    expect(await statusOf(orderId)).toBe("cancelled");
    expect((await orderOf(orderId)).paidAt).toBeNull();
    expect(await stockOf(s.variantId)).toBe(start);
    expect(await restocks(orderId)).toHaveLength(1);
    expect((await admin.select().from(paymentAnomaly)).map((x) => [x.attemptId, x.kind])).toEqual([[a.id, "paid_after_close"]]);
  });

  it("two sweeps at once cancel and restock an order once", async () => {
    const s = await ownStore("twosweeps");
    const start = await stockOf(s.variantId);
    const { orderId } = await overdue(s);
    const n = await Promise.all([sweep(), sweep()]);
    expect(n[0]! + n[1]!).toBe(1);
    expect(await restocks(orderId)).toHaveLength(1);
    expect(await stockOf(s.variantId)).toBe(start);
  });

  it("a payment found after the expiry is recorded, told to the owner and the buyer, and refundable up to the bill; an expired order nobody paid is not", async () => {
    await admin.execute(sql`truncate mail_outbox restart identity`);
    const s = await ownStore("laterefund");
    const start = await stockOf(s.variantId);
    const { orderId, a } = await overdue(s), unpaid = await overdue(s);
    expect(await sweep()).toBe(2);
    const refund = (amountIdr: number) => ({ amountIdr, refundedOn: wibToday(), method: "bank_transfer", reason: "Dibayar setelah pesanan batal" });
    const direct = (id: number, amountIdr: number) => code(withStore(db, s.storeId, (tx) => tx.insert(orderSellerRefund).values({ storeId: s.storeId, orderId: id, ...refund(amountIdr), method: "cash", recordedByUserId: s.ownerId })));
    expect(await code(recordSellerRefund(s.me, orderId, refund(1_000)))).toBe("not_paid");
    expect(await direct(orderId, 1_000)).toBe("BKMB1");
    // No callback: the status check still covers the bills of an order cancelled in the last 24 hours, then hourly.
    s.fake.adviceResults.set(a.transactionId!, paid(a));
    await dueNow(orderId);
    await dueNow(unpaid.orderId);
    expect(await checkSellerPayments(platform, platformFake)).toBe(2);
    expect((await attemptsOf(unpaid.orderId))[0]!.nextAdviceAt.getTime()).toBeGreaterThan(Date.now() + 55 * 60_000);
    expect((await attemptsOf(orderId))[0]!.status).toBe("paid");
    expect(await statusOf(orderId)).toBe("cancelled");
    expect(await stockOf(s.variantId)).toBe(start);
    expect(await admin.select().from(ledgerEntry)).toEqual([]);
    const seen = (await getOrder(s.me, orderId))!;
    expect(seen).toMatchObject({ paymentExpired: true, paidAfterClose: true });
    expect(seen.history.at(-1)!.note).toContain("dana perlu dikembalikan");
    expect(await getOrderForLink(db, signOrderLink(orderId))).toMatchObject({ paidAfterClose: true });
    expect((await admin.select().from(mailOutbox)).filter((m) => m.subject.includes("sudah ditutup"))).toHaveLength(1);
    const bill = seen.money!.billIdr;
    expect(bill).toBe(a.totalIdr);
    // N-03: the queue of refunds holds exactly the order whose money came in after it was closed, until all of it went back.
    const owed = async () => (await listOrders(s.me, { refund: true })).orders.map((o) => o.id);
    expect(await owed()).toEqual([orderId]);
    expect(await code(recordSellerRefund(s.me, orderId, refund(bill + 1)))).toBe("refund_exceeds_bill");
    expect(await code(recordSellerRefund(s.me, orderId, refund(bill - 1)))).toBe("ok");
    expect(await direct(orderId, 2)).toBe("BKMB1");
    expect(await owed()).toEqual([orderId]);
    expect(await direct(orderId, 1)).toBe("ok");
    expect(await owed()).toEqual([]);
    expect(await direct(unpaid.orderId, 1)).toBe("BKMB1");
    // Money that never counted as collected is not refunded out of the collected total either. The sandbox account makes test orders, which that total
    // leaves out anyway, so these two become real orders first (superuser, past the guard).
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update "order" set test_order = false where store_id = ${s.storeId}`);
    });
    expect(await admin.select({ n: orderSellerRefund.amountIdr }).from(orderSellerRefund).where(eq(orderSellerRefund.orderId, orderId))).toHaveLength(2);
    expect((await sellerCollected(s.me))!.allTime).toMatchObject({ orders: 0, totalIdr: 0, refunds: 0, refundedIdr: 0 });
    // The seller sees the money first: a confirmation by hand on the expired order opens the refund the same way.
    expect(await confirmPaymentByHand(s.me, { attemptId: unpaid.a.id, reason: "Uang masuk di mutasi", evidence: "MUT-88" })).toEqual({ outcome: "anomaly" });
    expect(await statusOf(unpaid.orderId)).toBe("cancelled");
    expect(await code(recordSellerRefund(s.me, unpaid.orderId, refund(1_000)))).toBe("ok");
    expect(await admin.select().from(paymentObservation).where(and(eq(paymentObservation.source, "expiry_check"), eq(paymentObservation.classification, "pending")))).toHaveLength(2);
  });

  it("two bills of one expired order that were both paid are both refundable, in the service, in the database and in the ledger check", async () => {
    const s = await ownStore("twice");
    const { orderId } = await overdue(s);
    await retryOrderPayment(db, { storeId: s.storeId, orderId }, platformFake);
    for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t88", providers: providers() })).length === 0) break;
    await age(orderId);
    expect(await sweep()).toBe(1);
    const bills = await attemptsOf(orderId);
    expect(bills).toHaveLength(2);
    for (const b of bills) s.fake.adviceResults.set(b.transactionId!, paid(b));
    await dueNow(orderId);
    await checkSellerPayments(platform, platformFake);
    const came = bills[0]!.totalIdr + bills[1]!.totalIdr;
    expect((await getOrder(s.me, orderId))!.money).toMatchObject({ billIdr: bills[1]!.totalIdr, refundableIdr: came });
    const refund = (amountIdr: number) => ({ amountIdr, refundedOn: wibToday(), method: "bank_transfer", reason: "Dibayar dua kali setelah batal" });
    const direct = (amountIdr: number) => code(withStore(db, s.storeId, (tx) => tx.insert(orderSellerRefund).values({ storeId: s.storeId, orderId, ...refund(amountIdr), method: "cash", recordedByUserId: s.ownerId })));
    expect(await code(recordSellerRefund(s.me, orderId, refund(bills[0]!.totalIdr)))).toBe("ok");
    expect((await listOrders(s.me, { refund: true })).orders).toMatchObject([{ id: orderId }]); // one bill went back, the other is still owed
    expect(await code(recordSellerRefund(s.me, orderId, refund(bills[1]!.totalIdr + 1)))).toBe("refund_exceeds_bill");
    expect(await direct(bills[1]!.totalIdr + 1)).toBe("BKMB1");
    expect(await direct(bills[1]!.totalIdr)).toBe("ok");
    expect((await getOrder(s.me, orderId))!).toMatchObject({ refundRecorded: true, money: { refundableIdr: 0 } });
    expect((await verifyLedger(platform)).violations.filter((x) => x.code === "seller_refund_exceeds_bill")).toEqual([]);
  });
});
