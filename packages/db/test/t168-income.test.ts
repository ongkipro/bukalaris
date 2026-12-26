import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { setPaymentAdapter } from "../src/payments/jobs.ts";
import { FakeProviderCheck, saveProviderKey, setPaymentAccountDetails, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders, type Providers } from "../src/payments/providers.ts";
import { paymentAttempt } from "../src/payments/schema-payments.ts";
import { confirmPaymentByHand, FakeAutoLarisAccounts, setPaymentPreferences, setSellerPaymentTransport } from "../src/payments/seller.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { auditLog, cart, membership, order } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { collectedIn, periodRange, startOfJakartaDay } from "../src/seller/commerce/dashboard.ts";
import { INCOME_CSV_COLUMNS, INCOME_CSV_MAX_ROWS, INCOME_PAGE_SIZE, incomeLines, sellerIncome, sellerIncomeCsv, sellerMoneyIn } from "../src/seller/commerce/income.ts";
import { applyProviderTransition, orderMoney, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { formatShippingQuote, saveCourierRules, saveShippingSettings, sellerShippingRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";

// T-168: per-order seller income read service and formula-safe CSV export (owner-only `finance.read`).

let accounts: FakeAutoLarisAccounts;
let platformFake: FakeAutoLaris;
const providers = (): Providers => ({ ...fakeProviders, payment: platformFake });
let seq = 0;

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const wibDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const at = (orderId: number, when: Date) => platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
const markReal = (ids: number[]) =>
  withoutGuard(`"order"`, "order_test_marker_guard", async () => {
    for (const id of ids) await admin.execute(sql`update "order" set test_order = false where id = ${id}`);
  });
const drain = async () => {
  for (let i = 0; i < 6; i++) if ((await runOnce(platform, { workerId: "t168", providers: providers() })).length === 0) break;
};
const parseCsv = (csv: string) =>
  csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replaceAll('""', '"')));

type OwnStore = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope };

async function ownStore(slug: string, opts: { payBearer?: "buyer" | "seller"; codBearer?: "buyer" | "seller" } = {}): Promise<OwnStore> {
  const s = await makeStore(slug, { stock: 200 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T168-M-${slug}-0123456789ab`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  if (opts.codBearer) {
    await saveShippingSettings(me, { codEnabled: true, codFeeBearer: opts.codBearer, codBlockedProvinces: [], revision: (await sellerShippingRules(me)).settings.revision });
  }
  await saveProviderKey(me, { provider: "autolaris", environment: "sandbox", apiKey: `CANARY-T168-A-${slug}-0123456789ab`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "autolaris" }) });
  await setPaymentAccountDetails(me, { originAreaId: "3517100", destinationAreaId: "3518010", shipperEmail: `${slug}@example.invalid`, senderAddress: "Jl. Braga No. 1, Bandung 40111", paymentOnlyConfirmed: true });
  if (opts.payBearer) await setPaymentPreferences(me, { enabled: true, excludedChannels: [], feeBearer: opts.payBearer });
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  return { ...s, me };
}

async function submitOwn(s: OwnStore, over: Record<string, unknown> = {}) {
  const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ shippingQuote: formatShippingQuote(quote.options), buyerPhone: `0816${String(++seq).padStart(8, "0")}`, ...over }), providers())).orderId;
}

async function deliverCod(s: OwnStore, orderId: number) {
  await transitionOrder(s.owner, orderId, "confirm");
  await transitionOrder(s.owner, orderId, "process");
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `T168-${orderId}` });
  await deliver(s.storeId, orderId);
}

/** Fast bulk-insert of valid digital-only orders for keyset pagination and 5,000-row CSV truncation tests. */
async function bulkInsertOrders(storeId: number, n: number, createdAt: Date, nameFn: (i: number) => string = (i) => `Pembeli ${i}`) {
  const carts = await admin
    .insert(cart)
    .values(Array.from({ length: n }, () => ({ storeId })))
    .returning({ id: cart.id });
  const chunk = 500;
  for (let i = 0; i < n; i += chunk) {
    const slice = carts.slice(i, i + chunk);
    await admin.insert(order).values(
      slice.map((c, j) => ({
        storeId,
        cartId: c.id,
        idempotencyKey: randomUUID(),
        requestHash: `bulk-${i + j}`,
        status: "completed" as const,
        paymentMethod: "manual_transfer" as const,
        paidAt: createdAt,
        buyerName: nameFn(i + j),
        buyerPhone: `0819${String(i + j).padStart(8, "0")}`,
        buyerEmail: `b${i + j}@example.invalid`,
        hasPhysical: false,
        hasDigital: true,
        subtotal: 50_000,
        shippingFee: 0,
        goodsDiscount: 0,
        shippingDiscount: 0,
        total: 50_000,
        testOrder: false,
        createdAt,
        updatedAt: createdAt,
      })),
    );
  }
}

beforeEach(async () => {
  accounts = new FakeAutoLarisAccounts();
  setSellerPaymentTransport(accounts);
  platformFake = new FakeAutoLaris();
  setPaymentAdapter(platformFake);
  setProviderCheckTransport(new FakeProviderCheck());
  await admin.execute(sql`truncate shipping_area, provider_live_setting`);
});
afterEach(() => {
  setSellerPaymentTransport(null);
  setPaymentAdapter(null);
  setProviderCheckTransport(null);
});

describe("T-168 sellerIncome", () => {
  it("reconciles every order row with orderMoney (order page) and totals with collectedIn across fee bearers, methods, refunds, redacted orders, and test orders", async () => {
    // Store configured with seller bearing payment & COD fees first, then switched mid-test to buyer bearing fees.
    const s = await ownStore("t168-rec", { payBearer: "seller", codBearer: "seller" });
    const now = new Date();
    const today = startOfJakartaDay(now);

    // 1. COD delivered, seller bears COD fee, partial refund recorded.
    const codSellerFee = await submitOwn(s, { paymentMethod: "cod" });
    await deliverCod(s, codSellerFee);
    // 2. QRIS paid, seller bears gateway fee.
    const qrisSellerFee = await submitOwn(s, { paymentMethod: "manual_transfer", paymentChannel: "QRIS" });
    await drain();
    const [attQris] = await admin.select().from(paymentAttempt).where(eq(paymentAttempt.orderId, qrisSellerFee));
    await confirmPaymentByHand(s.me, { attemptId: attQris!.id, reason: "mutasi AutoLaris QRIS cocok", evidence: "MUT-Q1" });
    // 3. Bank transfer paid, then cancelled and fully refunded -> netIdr = 0.
    const bankRefunded = await submitOwn(s, { paymentMethod: "bank_transfer" });
    await confirmBankTransfer(s.me, { orderId: bankRefunded, reason: "mutasi BCA cocok" });
    await transitionOrder(s.owner, bankRefunded, "cancel", { reason: "stok habis, uang dikembalikan penuh" });

    // Switch fee bearers to buyer for orders 4 & 5.
    await saveShippingSettings(s.me, { codEnabled: true, codFeeBearer: "buyer", codBlockedProvinces: [], revision: (await sellerShippingRules(s.me)).settings.revision });
    await setPaymentPreferences(s.me, { enabled: true, excludedChannels: [], feeBearer: "buyer" });

    // 4. COD delivered, buyer bears COD fee, then redacted (financial record stays!).
    const codBuyerFeeRedacted = await submitOwn(s, { paymentMethod: "cod" });
    await deliverCod(s, codBuyerFeeRedacted);
    await redactOrders(s.owner, { orderIds: [codBuyerFeeRedacted] });
    // 5. VA paid, buyer bears gateway fee.
    const vaBuyerFee = await submitOwn(s, { paymentMethod: "manual_transfer", paymentChannel: "VABCA" });
    await drain();
    const [attVa] = await admin.select().from(paymentAttempt).where(eq(paymentAttempt.orderId, vaBuyerFee));
    await confirmPaymentByHand(s.me, { attemptId: attVa!.id, reason: "mutasi VA cocok", evidence: "MUT-VA1" });
    // 6. Unpaid COD (outstanding -> netIdr = 0).
    const codOpen = await submitOwn(s, { paymentMethod: "cod" });
    // 7. Returned COD (RTS, unpaid -> netIdr = 0).
    const codReturned = await submitOwn(s, { paymentMethod: "cod" });
    await transitionOrder(s.owner, codReturned, "confirm");
    await transitionOrder(s.owner, codReturned, "process");
    await transitionOrder(s.owner, codReturned, "ship", { trackingNumber: `RTS-${codReturned}` });
    await withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, codReturned, "returned", { source: "provider", note: "RTS uji" }));
    // 8. Sandbox test order (stays test_order = true -> must NOT appear in income or totals!).
    const testOrderId = await submitOwn(s, { paymentMethod: "bank_transfer" });
    await confirmBankTransfer(s.me, { orderId: testOrderId, reason: "mutasi uji sandbox" });

    const realIds = [codSellerFee, qrisSellerFee, bankRefunded, codBuyerFeeRedacted, vaBuyerFee, codOpen, codReturned];
    await markReal(realIds);

    // Record seller refunds: partial on codSellerFee (12,000) and full bill on bankRefunded.
    await recordSellerRefund(s.me, codSellerFee, { amountIdr: 12_000, refundedOn: wibDay(now), method: "bank_transfer", reason: "kompensasi barang lecet" });
    const bankMoney = (await withStore(platform, s.storeId, (tx) => orderMoney(tx, s.storeId, bankRefunded)))!;
    await recordSellerRefund(s.me, bankRefunded, { amountIdr: bankMoney.billIdr, refundedOn: wibDay(now), method: "bank_transfer", reason: "pengembalian penuh batal" });

    // Set all real orders explicitly inside today WIB.
    for (const [i, id] of realIds.entries()) await at(id, new Date(today.getTime() + (i + 1) * 60_000));

    const res = await sellerIncome(s.me, { range: "today" }, now);
    const collected = await withStore(platform, s.storeId, (tx) => collectedIn(tx, s.storeId, periodRange("today", now)));

    expect(res.rows.map((r) => r.orderId)).not.toContain(testOrderId);
    expect(res.rows).toHaveLength(realIds.length);
    expect(res.nextCursor).toBeNull();

    // Exact reconciliation with `collectedIn` for the same orders!
    expect(res.totals.collectedOrders).toBe(collected.orders);
    expect(res.totals.collectedIdr).toBe(collected.totalIdr);
    expect(res.totals.refundedIdr).toBe(collected.refundedIdr);

    // Exact reconciliation of EVERY row with `orderMoney` (the order page's service)!
    for (const row of res.rows) {
      const m = (await withStore(platform, s.storeId, (tx) => orderMoney(tx, s.storeId, row.orderId)))!;
      expect(row.buyerPaysIdr, `order ${row.orderId} bill`).toBe(m.billIdr);
      expect(row.codFeeIdr, `order ${row.orderId} codFee`).toBe(m.expectedCodFeeIdr);
      expect(row.refundedIdr, `order ${row.orderId} refunded`).toBe(m.refundedIdr);
      const expectedStoreFee =
        (m.codFeeBearer === "seller" ? m.expectedCodFeeIdr : 0) +
        (m.paymentFeeBearer === "seller" ? m.expectedGatewayFeeIdr : 0);
      expect(row.storeFeeIdr, `order ${row.orderId} storeFee`).toBe(expectedStoreFee);
    }

    // T-190: the lines above the table end in the same net, without a rest, on orders with every fee bearer, refund and state.
    expect(incomeLines(res.totals).reduce((n, l) => n + l.idr, 0)).toBe(res.totals.netIdr);
    expect(res.totals.otherIdr).toBe(0);

    const byId = new Map(res.rows.map((r) => [r.orderId, r]));
    // Seller-borne COD fee + 12,000 refund subtracted from goods net.
    const rCodSeller = byId.get(codSellerFee)!;
    expect(rCodSeller.moneyState).toBe("cod_collected");
    expect(rCodSeller.method).toBe("cod");
    expect(rCodSeller.storeFeeIdr).toBeGreaterThan(0);
    expect(rCodSeller.netIdr).toBe(rCodSeller.goodsIdr - rCodSeller.discountIdr - rCodSeller.storeFeeIdr - 12_000);

    // Buyer-borne COD fee (redacted order): storeFee = 0, full goods kept.
    const rCodBuyer = byId.get(codBuyerFeeRedacted)!;
    expect(rCodBuyer.buyerName).toBe("[dihapus]");
    expect(rCodBuyer.storeFeeIdr).toBe(0);
    expect(rCodBuyer.netIdr).toBe(rCodBuyer.goodsIdr);

    // Seller-borne QRIS fee subtracted from goods.
    const rQris = byId.get(qrisSellerFee)!;
    expect(rQris.method).toBe("qris");
    expect(rQris.storeFeeIdr).toBeGreaterThan(0);
    expect(rQris.netIdr).toBe(rQris.goodsIdr - rQris.storeFeeIdr);

    // Buyer-borne VA fee: storeFee = 0.
    const rVa = byId.get(vaBuyerFee)!;
    expect(rVa.method).toBe("va");
    expect(rVa.storeFeeIdr).toBe(0);
    expect(rVa.netIdr).toBe(rVa.goodsIdr);

    // Paid then cancelled and fully refunded: net = 0.
    const rBank = byId.get(bankRefunded)!;
    expect(rBank.moneyState).toBe("cancelled");
    expect(rBank.method).toBe("bank");
    expect(rBank.netIdr).toBe(0);

    // Unpaid COD and returned COD: net = 0.
    expect(byId.get(codOpen)!.netIdr).toBe(0);
    expect(byId.get(codReturned)!.netIdr).toBe(0);

    // State filter narrows both rows and totals.
    const onlyCodCollected = await sellerIncome(s.me, { range: "today", state: "cod_collected" }, now);
    expect(onlyCodCollected.rows.map((r) => r.orderId).sort((a, b) => a - b)).toEqual([codSellerFee, codBuyerFeeRedacted].sort((a, b) => a - b));
    expect(onlyCodCollected.totals.orders).toBe(2);
    expect(onlyCodCollected.totals.netIdr).toBe(rCodSeller.netIdr + rCodBuyer.netIdr);
  });

  it("splits the period by payment method: the methods add up to the page total and to the CSV, and a method filters rows and totals (C42)", async () => {
    const s = await ownStore("t168-method");
    const now = new Date();
    const paidCod = await submitOwn(s, { paymentMethod: "cod" });
    const openCod = await submitOwn(s, { paymentMethod: "cod" });
    const bank = await submitOwn(s, { paymentMethod: "bank_transfer" });
    await deliverCod(s, paidCod);
    await markReal([paidCod, openCod, bank]);
    await bulkInsertOrders(s.storeId, 2, now); // prepaid without a payment attempt: "other"

    const all = await sellerIncome(s.me, { range: "7d" }, now);
    expect(all.byMethod.map((m) => [m.method, m.orders, m.collectedOrders])).toEqual([["cod", 2, 1], ["bank", 1, 0], ["other", 2, 2]]);
    const csv = parseCsv((await sellerIncomeCsv(s.me, "7d", now)).csv);
    for (const [key, column] of [["netIdr", "net_idr"], ["buyerPaysIdr", "buyer_pays_idr"], ["shippingIdr", "shipping_idr"]] as const) {
      const sum = all.byMethod.reduce((n, m) => n + m[key], 0);
      expect(sum, key).toBe(all.totals[key]);
      expect(sum, column).toBe(csv.slice(1).reduce((n, r) => n + Number(r[csv[0]!.indexOf(column)]), 0));
    }
    expect(all.totals.orders).toBe(5);

    const cod = await sellerIncome(s.me, { range: "7d", method: "cod" }, now);
    expect(cod.rows.map((r) => r.orderId)).toEqual([openCod, paidCod]);
    const { method: _m, ...codTotals } = all.byMethod[0]!;
    expect(cod.totals).toEqual(codTotals);
    expect(cod.byMethod).toEqual(all.byMethod); // the other methods stay choosable
    expect((await sellerIncome(s.me, { range: "7d", method: "cod", state: "cod_collected" }, now)).rows.map((r) => r.orderId)).toEqual([paidCod]);
    await expect(sellerIncome(s.me, { range: "7d", method: "cash" as never }, now)).rejects.toMatchObject({ name: "ZodError" });
  });

  it("money in by payment day: total, days, methods and couriers are the same payments, each the total of its list, and the figure of collectedIn (M-01, M-03)", async () => {
    const s = await ownStore("t168-money-in", { codBearer: "seller" });
    const other = await ownStore("t168-money-in-other");
    const now = new Date();
    const day = (n: number) => new Date(now.getTime() - n * 86_400_000);
    const old = await submitOwn(s, { paymentMethod: "cod" }), fresh = await submitOwn(s, { paymentMethod: "cod" }), before = await submitOwn(s, { paymentMethod: "cod" });
    const open = await submitOwn(s, { paymentMethod: "cod" }), unpaid = await submitOwn(s, { paymentMethod: "bank_transfer" }), foreign = await submitOwn(other, { paymentMethod: "cod" });
    for (const id of [old, fresh, before]) await deliverCod(s, id);
    await deliverCod(other, foreign);
    await markReal([old, fresh, before, open, unpaid, foreign]);
    await at(old, day(20)); // placed long ago, its money came in today
    await admin.execute(sql`update "order" set paid_at = ${day(9).toISOString()}::timestamptz where id = ${before}`);

    const money = await sellerMoneyIn(s.me, "7d", now);
    const paidList = await sellerIncome(s.me, { range: "7d", basis: "paid" }, now);
    expect(paidList.rows.map((r) => r.orderId).sort((a, b) => a - b)).toEqual([old, fresh].sort((a, b) => a - b));
    expect(money.total).toEqual({ orders: 2, amountIdr: paidList.totals.buyerPaysIdr });
    expect(money.total.amountIdr).toBe((await collectedIn(admin, s.storeId, periodRange("7d", now))).totalIdr);
    for (const cut of [money.days, money.methods, money.couriers]) expect(cut.reduce((n, p) => n + p.amountIdr, 0)).toBe(money.total.amountIdr);
    expect(money.days).toHaveLength(7);
    expect(money.previous.orders).toBe(1);
    expect(money.days.reduce((n, d) => n + d.previousAmountIdr, 0)).toBe(money.previous.amountIdr);
    for (const c of money.couriers) expect((await sellerIncome(s.me, { range: "7d", basis: "paid", courier: c.code ?? "none" }, now)).totals.buyerPaysIdr).toBe(c.amountIdr);

    // What is still to come stands beside what came, never in it; list, totals and file agree for every filter.
    const waiting = await sellerIncome(s.me, { range: "7d", state: "open" }, now);
    expect(waiting.rows.map((r) => r.orderId)).toEqual([unpaid, open].sort((a, b) => b - a));
    expect([waiting.totals.netIdr, waiting.totals.collectedIdr]).toEqual([0, 0]);
    expect(waiting.totals.expectedNetIdr).toBe(waiting.rows.reduce((n, r) => n + r.expectedNetIdr, 0));
    const cod = waiting.rows.find((r) => r.orderId === open)!;
    expect(cod.expectedNetIdr).toBe(cod.goodsIdr - cod.discountIdr - cod.storeFeeIdr);
    expect(cod.storeFeeIdr).toBeGreaterThan(0);
    expect(paidList.totals.expectedNetIdr).toBe(0);
    expect(waiting.states).toMatchObject({ cod_outstanding: 1, prepaid_unpaid: 1, cod_collected: 2 });
    for (const filter of [{}, { state: "open" }, { state: "cod_outstanding" }, { method: "cod" }, { basis: "paid" }, { basis: "paid", method: "cod", courier: "JNE" }] as const) {
      const { totals } = await sellerIncome(s.me, { range: "7d", ...filter }, now);
      const [head, ...lines] = parseCsv((await sellerIncomeCsv(s.me, "7d", now, filter)).csv);
      expect(lines, JSON.stringify(filter)).toHaveLength(totals.orders);
      for (const [key, column] of [["netIdr", "net_idr"], ["expectedNetIdr", "expected_net_idr"], ["buyerPaysIdr", "buyer_pays_idr"], ["discountIdr", "discount_idr"], ["refundedIdr", "refunded_idr"]] as const)
        expect(lines.reduce((n, r) => n + Number(r[head!.indexOf(column)]), 0), `${JSON.stringify(filter)} ${column}`).toBe(totals[key]);
    }
    const staffId = await makeUser("t168-money-staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await code(sellerMoneyIn(await seller(staffId, s.storeId), "7d", now))).toBe("forbidden");
  });

  it("enforces WIB midnight boundaries and keyset pages with whole-range totals", async () => {
    const s = await makeStore("t168-page");
    const now = new Date("2026-10-15T03:00:00Z"); // 2026-10-15 10:00 WIB
    const todayWib = startOfJakartaDay(now);

    // 1 order 1 ms before today 00:00 WIB (yesterday 23:59:59.999 WIB) -> outside "today", inside "7d".
    await bulkInsertOrders(s.storeId, 1, new Date(todayWib.getTime() - 1));
    // 35 orders at exactly today 00:00:00 WIB -> inside "today" (page 1 = 20, page 2 = 15).
    await bulkInsertOrders(s.storeId, 35, todayWib);

    const p1 = await sellerIncome(s.owner, { range: "today" }, now);
    expect(p1.rows).toHaveLength(INCOME_PAGE_SIZE);
    expect(p1.nextCursor).toBe(p1.rows[INCOME_PAGE_SIZE - 1]!.orderId);
    expect(p1.totals.orders).toBe(35);
    expect(p1.totals.netIdr).toBe(35 * 50_000);

    const p2 = await sellerIncome(s.owner, { range: "today", cursor: p1.nextCursor! }, now);
    expect(p2.rows).toHaveLength(15);
    expect(p2.nextCursor).toBeNull();
    expect(p2.totals).toEqual(p1.totals);
    const allIds = [...p1.rows, ...p2.rows].map((r) => r.orderId);
    expect(new Set(allIds).size).toBe(35);
    expect(allIds).toEqual([...allIds].sort((a, b) => b - a));

    // Yesterday's 23:59:59.999 WIB order appears in 7d.
    const week = await sellerIncome(s.owner, { range: "7d" }, now);
    expect(week.totals.orders).toBe(36);
  });

  it("sellerIncomeCsv neutralises spreadsheet formulas, formats WIB timestamps, and flags truncation at 5,000 orders", async () => {
    const s = await makeStore("t168-csv");
    const now = new Date("2026-10-15T03:00:00Z");
    const todayWib = startOfJakartaDay(now);
    const canaries = ["=cmd|' /C calc'!A0", "+1+1", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"];
    await bulkInsertOrders(s.storeId, canaries.length, todayWib, (i) => canaries[i]!);

    const small = await sellerIncomeCsv(s.owner, "today", now);
    expect(small.truncated).toBe(false);
    expect(small.rows).toBe(canaries.length);
    expect(small.maxRows).toBe(INCOME_CSV_MAX_ROWS);
    expect(small.csv.startsWith('\uFEFF"order_id",')).toBe(true);
    const [header, ...dataRows] = parseCsv(small.csv);
    expect(header).toEqual([...INCOME_CSV_COLUMNS]);
    expect(dataRows).toHaveLength(canaries.length);
    // Descending order_id, so newest canary is first.
    const names = dataRows.map((r) => r[7]);
    for (const c of canaries) expect(names).toContain(`'${c}`);
    expect(dataRows[0]![1]).toBe("2026-10-15T00:00:00+07:00");

    // Push past 5,000 orders (total 5,002) -> truncated = true, capped at 5,000.
    await bulkInsertOrders(s.storeId, INCOME_CSV_MAX_ROWS - canaries.length + 2, new Date(todayWib.getTime() + 1_000));
    const large = await sellerIncomeCsv(s.owner, "today", now);
    expect(large.truncated).toBe(true);
    expect(large.rows).toBe(INCOME_CSV_MAX_ROWS);
    expect(large.csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n")).toHaveLength(INCOME_CSV_MAX_ROWS + 1);
  });

  it("logs every download with its filter and rows, never the typed name, and nothing for a refusal", async () => {
    const s = await makeStore("t168-audit");
    const now = new Date();
    await sellerIncomeCsv(s.owner, "today", now, { method: "cod", q: "Siti Aminah" });
    const staffId = await makeUser("t168-audit-staff");
    await platform.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    expect(await code(sellerIncomeCsv(await seller(staffId, s.storeId), "today", now))).toBe("forbidden");
    const log = await admin.select({ reason: auditLog.reason, level: auditLog.accessLevel, by: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "income.export"))).orderBy(asc(auditLog.id));
    expect(log).toEqual([{ reason: expect.stringMatching(/^rows:0 from:\S+ to:\S+ method:cod q:sha256-[0-9a-f]{16}$/), level: "export", by: s.ownerId }]);
  });

  it("enforces owner-only finance.read (staff denied), two-store isolation (RLS and explicit store filter), and empty store", async () => {
    const a = await makeStore("t168-iso-a");
    const b = await makeStore("t168-iso-b");
    const now = new Date();
    const todayWib = startOfJakartaDay(now);

    // Empty store A.
    const empty = await sellerIncome(a.owner, { range: "today" }, now);
    expect(empty.rows).toEqual([]);
    expect(empty.nextCursor).toBeNull();
    expect(empty.totals).toEqual({
      orders: 0, collectedOrders: 0, buyerPaysIdr: 0, collectedIdr: 0, withCourierOrders: 0, withCourierIdr: 0, goodsIdr: 0,
      goodsDiscountIdr: 0, shippingDiscountIdr: 0, discountIdr: 0, shippingIdr: 0,
      codFeeIdr: 0, storeFeeIdr: 0, refundedIdr: 0, netIdr: 0, expectedNetIdr: 0,
      courierShippingIdr: 0, lostIdr: 0, otherIdr: 0, uniqueCodeIdr: 0, costedOrders: 0, costIdr: 0, marginIdr: 0,
    });
    const emptyCsv = await sellerIncomeCsv(a.owner, "today", now);
    expect(emptyCsv.rows).toBe(0);
    expect(emptyCsv.truncated).toBe(false);

    // Populate store B.
    await bulkInsertOrders(b.storeId, 3, todayWib);

    // Store A sees nothing under RLS (`db`) or under `platform` (explicit storeId filter).
    expect((await sellerIncome(a.owner, { range: "30d" }, now)).totals.orders).toBe(0);
    expect((await sellerIncome({ ...a.owner, exec: platform }, { range: "30d" }, now)).totals.orders).toBe(0);
    expect((await sellerIncomeCsv({ ...a.owner, exec: platform }, "30d", now)).rows).toBe(0);

    // Staff has `orders.read`, NOT `finance.read`: MUST be denied on both functions!
    const staffId = await makeUser("t168-staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    const staffB = await seller(staffId, b.storeId);
    expect(await code(sellerIncome(staffB, { range: "30d" }, now))).toBe("forbidden");
    expect(await code(sellerIncomeCsv(staffB, "30d", now))).toBe("forbidden");

    // Owner still reads while billing is read-only (`finance.read` is in BILLING_READ_ONLY_ALLOWED).
    const readOnlyOwner = { ...b.owner, billing: { ...b.owner.billing, writable: false } };
    expect((await sellerIncome(readOnlyOwner, { range: "30d" }, now)).totals.orders).toBe(3);
    expect((await sellerIncomeCsv(readOnlyOwner, "30d", now)).rows).toBe(3);
  });
});
