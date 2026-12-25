import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { approveForTransfer, claimTransfer, completeTransfer, requestTransferApproval } from "../src/ledger/transfer.ts";
import { submitRefundDestination } from "../src/ledger/refunds.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { signOrderLink } from "../src/ops/jobs/notify.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { order, refund } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { MONEY_STATES, periodRange, sellerDashboard, startOfJakartaDay } from "../src/seller/commerce/dashboard.ts";
import { applyProviderTransition, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, DESTINATION, makeOperator, makeStore, platform } from "./helpers.ts";
import { operatorSession, paidPrepaid, place, receipt, sessionOf, toShipped, withoutGuard, type S } from "./t37-fixtures.ts";

// T-89 (PR-22): every money figure of the overview against its own, separately written SQL statement on mixed data: every order state, orders on
// both sides of WIB midnight, test orders and a second store. The witness runs as the superuser and buckets by the WIB calendar date.

const DAY = 86_400_000;
const at = (orderId: number, when: Date) => platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
const reason = { reason: "uji pembatalan pesanan" };
const returned = (s: S, orderId: number) => withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, orderId, "returned", { source: "provider", note: "uji" }));
const wibDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** One statement per figure, each with its own literal condition; the period is given as WIB calendar days, both inclusive. */
async function witness(storeId: number, first: string, last: string) {
  const sum = async (condition: string) => {
    const [r] = await admin.execute<{ n: number; idr: string }>(sql`
      select count(*)::int as n, coalesce(sum((select payable_idr + buyer_fee_idr from order_financials where order_id = "order".id)), 0)::text as idr from "order"
       where store_id = ${storeId} and test_order = false and date(created_at at time zone 'Asia/Jakarta') between ${first}::date and ${last}::date and (${sql.raw(condition)})`);
    return { orders: r!.n, amountIdr: Number(r!.idr) };
  };
  const [own] = await admin.execute<{ n: number; idr: string }>(sql`select count(*)::int as n, coalesce(sum(amount_idr), 0)::text as idr from order_seller_refund where store_id = ${storeId} and refunded_on between ${first}::date and ${last}::date
    and order_id in (select id from "order" where test_order = false)`);
  const [plat] = await admin.execute<{ n: number; idr: string }>(sql`select count(*)::int as n, coalesce(sum(amount_idr), 0)::text as idr from refund where store_id = ${storeId} and status = 'completed' and date(updated_at at time zone 'Asia/Jakarta') between ${first}::date and ${last}::date`);
  const live = "status not in ('cancelled', 'returned')";
  return {
    orderValue: await sum("true"),
    states: {
      prepaid_paid: await sum(`${live} and payment_method in ('manual_transfer', 'bank_transfer') and paid_at is not null`),
      prepaid_unpaid: await sum(`${live} and payment_method in ('manual_transfer', 'bank_transfer') and paid_at is null`),
      cod_collected: await sum("payment_method = 'cod' and status = 'completed'"),
      cod_paid_out: { orders: 0, amountIdr: 0 }, // T-204: no store of this file notes a payout
      cod_outstanding: await sum("payment_method = 'cod' and status in ('awaiting_confirmation', 'on_hold', 'placed', 'processing', 'shipped')"),
      cancelled: await sum("status = 'cancelled'"),
      returned: await sum("status = 'returned'"),
    },
    refunded: { refunds: own!.n + plat!.n, amountIdr: Number(own!.idr) + Number(plat!.idr) },
  };
}

/** A platform refund completed through the real four-eyes path. */
async function completeRefund(orderId: number, ref: string) {
  const [r] = await platform.select().from(refund).where(eq(refund.orderId, orderId));
  await submitRefundDestination(db, signOrderLink(orderId), { bank: "BCA", account: "1234567890", holder: "Budi Santoso" });
  const [a, b] = [await makeOperator(["refunds.process"]), await makeOperator(["refunds.process"])];
  const { approvalId } = await requestTransferApproval(a, "refund", r!.id, "refund pembatalan");
  await decideApproval(b, approvalId, "approve");
  await approveForTransfer(a, "refund", r!.id);
  await claimTransfer(a, await operatorSession(a), "refund", r!.id);
  await completeTransfer(a, "refund", r!.id, { evidenceRef: ref, receipt: receipt() });
  return r!;
}

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

type Own = S & { me: SellerScope };
/** A store on its own accounts: its own Mengantar account and a listed bank account. */
async function ownStore(slug: string): Promise<Own> {
  const s = await makeStore(slug, { stock: 50 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T89-MENGANTAR-${slug}-0123456789`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  return { ...s, me };
}
let phone = 0;
async function submit(s: Own, paymentMethod: "cod" | "bank_transfer") {
  const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ paymentMethod, shippingQuote: formatShippingQuote(quote.options), buyerPhone: `0817${String(++phone).padStart(8, "0")}` }), fakeProviders)).orderId;
}
/** Superuser time travel: orders of a sandbox account counted as real (the marker guard is under test in T-105). */
const markReal = (ids: number[]) => withoutGuard(`"order"`, "order_test_marker_guard", async () => { for (const id of ids) await admin.execute(sql`update "order" set test_order = false where id = ${id}`); });

describe("T-89 order money by state", () => {
  it("platform-held store: each figure equals its own SQL on mixed data, the states add up to the order value, WIB midnight splits the days, another store never counts", async () => {
    const s = await makeStore("toko-a", { price: 100_000, stock: 100 });
    const other = await makeStore("toko-b", { price: 777_000, stock: 100 });
    const now = new Date();
    const today = startOfJakartaDay(now);

    await paidPrepaid(s); // paid prepaid
    await paidPrepaid(s, 2);
    await place(s, { paymentMethod: "manual_transfer" }, 3); // unpaid prepaid
    const cod = await place(s, {}, 4);
    await toShipped(s, cod, true);
    await deliver(s.storeId, cod); // COD collected
    await place(s, {}, 1); // COD waiting for confirmation
    const onTheWay = await place(s, {}, 2);
    await toShipped(s, onTheWay, true); // COD outstanding in transit
    await transitionOrder(s.owner, await place(s, {}, 5), "reject", reason);
    const paidThenCancelled = await paidPrepaid(s, 6);
    await transitionOrder(s.owner, paidThenCancelled.orderId, "cancel", reason); // paid, then cancelled: a refund is owed
    const back = await place(s, {}, 7);
    await toShipped(s, back, true);
    await returned(s, back);
    const refundedAt = (id: number, when: Date) => withoutGuard("refund", "refund_guard", () => admin.execute(sql`update refund set updated_at = ${when.toISOString()}::timestamptz where id = ${id}`));
    // The refund of an order created 3 days ago is completed at exactly 00:00 WIB today; another one a second before.
    const old = await paidPrepaid(s, 2);
    await transitionOrder(s.owner, old.orderId, "cancel", reason);
    await refundedAt((await completeRefund(old.orderId, "BCA-T89-0001")).id, today);
    await at(old.orderId, new Date(today.getTime() - 3 * DAY));
    await refundedAt((await completeRefund(paidThenCancelled.orderId, "BCA-T89-0002")).id, new Date(today.getTime() - 1000));
    // A refund that is still open (owed, not paid back yet) is no refund figure.
    const owed = await paidPrepaid(s);
    await transitionOrder(s.owner, owed.orderId, "cancel", reason);
    expect((await platform.select().from(refund).where(eq(refund.orderId, owed.orderId)))[0]!.status).toBe("pending");
    // WIB midnight: the first instant of today counts, the last one of yesterday and the first one of tomorrow do not.
    await at(await place(s, {}, 1), today);
    await at(await place(s, {}, 8), new Date(today.getTime() - 1));
    await at(await place(s, {}, 9), new Date(today.getTime() + DAY));
    // The other store has every kind of money too.
    await paidPrepaid(other);
    await place(other, {}, 1);
    const otherCod = await place(other, {}, 1);
    await toShipped(other, otherCod, true);
    await deliver(other.storeId, otherCod);

    const yesterday = new Date(today.getTime() - DAY);
    const cases = [
      { period: "today" as const, first: wibDay(today), last: wibDay(today) },
      { period: "7d" as const, first: wibDay(new Date(today.getTime() - 6 * DAY)), last: wibDay(today) },
      { period: { from: yesterday, to: today }, first: wibDay(yesterday), last: wibDay(yesterday) },
    ];
    for (const store of [s, other])
      for (const c of cases) {
        const { money, collected } = await sellerDashboard(store.owner, c.period, now);
        const { platformHeldOrders, ...figures } = money;
        expect(figures, `${store.sf.storeSlug} ${c.first}`).toEqual(await witness(store.storeId, c.first, c.last));
        expect(MONEY_STATES.reduce((a, k) => a + money.states[k].amountIdr, 0)).toBe(money.orderValue.amountIdr);
        expect(platformHeldOrders).toBe(money.orderValue.orders);
        expect(collected).toBeNull();
      }
    // Literal counts, so an empty or one-sided fixture cannot pass by agreeing with an empty witness.
    const m = (await sellerDashboard(s.owner, "today", now)).money;
    expect(Object.fromEntries(MONEY_STATES.map((k) => [k, m.states[k].orders]))).toEqual({ prepaid_paid: 2, prepaid_unpaid: 1, cod_collected: 1, cod_paid_out: 0, cod_outstanding: 3, cancelled: 3, returned: 1 });
    expect(m.orderValue.orders).toBe(11);
    expect(m.refunded).toEqual({ refunds: 1, amountIdr: old.attempt.totalIdr });
    const before = (await sellerDashboard(s.owner, { from: yesterday, to: today }, now)).money;
    expect(before.orderValue.orders).toBe(1); // 23:59:59.999 WIB yesterday
    expect(before.refunded).toEqual({ refunds: 1, amountIdr: paidThenCancelled.attempt.totalIdr });
  });

  it("store on its own accounts: the bill includes the fee the buyer bears, test orders never count, bank transfer is its own method, recorded refunds count by the day they were paid", async () => {
    const s = await ownStore("toko-own");
    const now = new Date();
    const today = startOfJakartaDay(now);
    const paid = await submit(s, "bank_transfer");
    await confirmBankTransfer(s.me, { orderId: paid, reason: "dana masuk di mutasi BCA" });
    const unpaid = await submit(s, "bank_transfer");
    const cod = await submit(s, "cod");
    await toShipped(s, cod, true);
    await deliver(s.storeId, cod);
    const open = await submit(s, "cod");
    const sandbox = await submit(s, "bank_transfer"); // stays a test order, paid and refunded
    await confirmBankTransfer(s.me, { orderId: sandbox, reason: "dana masuk di mutasi BCA" });
    await markReal([paid, unpaid, cod, open]);
    const refundOn = (orderId: number, amountIdr: number, day: Date) => recordSellerRefund(s.me, orderId, { amountIdr, refundedOn: wibDay(day), method: "bank_transfer", reason: "barang kurang satu" });
    await at(paid, new Date(today.getTime() - DAY)); // created yesterday, paid today
    await refundOn(paid, 7_000, today);
    await refundOn(paid, 3_000, new Date(today.getTime() - DAY));
    await refundOn(sandbox, 1_000, today);

    for (const [period, first] of [["today", today], ["7d", periodRange("7d", now).from]] as const) {
      const { platformHeldOrders, ...figures } = (await sellerDashboard(s.me, period, now)).money;
      expect(figures, period).toEqual(await witness(s.storeId, wibDay(first), wibDay(today)));
      expect(platformHeldOrders).toBe(0);
    }
    const yesterday = new Date(today.getTime() - DAY);
    const before = (await sellerDashboard(s.me, { from: yesterday, to: today }, now)).money;
    expect(before).toMatchObject(await witness(s.storeId, wibDay(yesterday), wibDay(yesterday)));
    expect([before.orderValue.orders, before.refunded]).toEqual([1, { refunds: 1, amountIdr: 3_000 }]); // the refund paid today is not in it
    const d = await sellerDashboard(s.me, "today", now);
    expect(Object.fromEntries(MONEY_STATES.map((k) => [k, d.money.states[k].orders]))).toEqual({ prepaid_paid: 0, prepaid_unpaid: 1, cod_collected: 1, cod_paid_out: 0, cod_outstanding: 1, cancelled: 0, returned: 0 });
    expect(d.money.refunded).toEqual({ refunds: 1, amountIdr: 7_000 });
    const [codRow] = await admin.select({ total: order.total }).from(order).where(eq(order.id, cod));
    expect(d.money.states.cod_collected.amountIdr).toBeGreaterThan(codRow!.total); // the COD fee is on the buyer's bill
    // Collected counts by the day the money came in: yesterday's order paid today is in it, as a bank transfer and never as AutoLaris money.
    expect(d.collected!.byMethod.map((x) => [x.method, x.orders])).toEqual([["cod", 1], ["bank", 1]]);
    expect(d.collected).toMatchObject({ refunds: 1, refundedIdr: 7_000 });
  });

  it("an order money figure never crosses the tenant boundary under row-level security", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await place(b);
    const gone = await paidPrepaid(b);
    await transitionOrder(b.owner, gone.orderId, "cancel", reason);
    await completeRefund(gone.orderId, "BCA-T89-0003");
    expect((await sellerDashboard(b.owner, "30d")).money).toMatchObject({ orderValue: { orders: 2 }, refunded: { refunds: 1 } });
    expect((await sellerDashboard(a.owner, "30d")).money).toMatchObject({ orderValue: { orders: 0, amountIdr: 0 }, refunded: { refunds: 0, amountIdr: 0 }, platformHeldOrders: 0 });
    // The store filter alone holds where row-level security does not apply.
    expect((await sellerDashboard({ ...a.owner, exec: platform }, "30d")).money).toMatchObject({ orderValue: { orders: 0 }, refunded: { refunds: 0 } });
  });
});
