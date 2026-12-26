import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paySubscription, SUBSCRIPTION_INSTRUCTION, SUBSCRIPTION_VERIFY, subscriptionChannels } from "../src/billing/attempts.ts";
import { acceptAutoLarisCallback, acceptSubscriptionCallback } from "../src/billing/callback.ts";
import { createInvoiceAsOperator, grantComp, markInvoicePaidByTransfer, requestCompApproval, requestMarkPaidApproval } from "../src/billing/console.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import "../src/billing/jobs.ts";
import { subscriptionPaymentAttempt } from "../src/billing/schema-billing.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleProviderHealth, consoleWebhookHealth } from "../src/ops/console.ts";
import { enqueue, enqueuePlatform, runOnce } from "../src/ops/jobs/jobs.ts";
import { schedulerTick } from "../src/ops/jobs/scheduler.ts";
import { PAYMENT_ADVICE_POLL, PAYMENT_INSTRUCTION, PAYMENT_VERIFY, redactPaymentCallbacks } from "../src/payments/attempts.ts";
import { setRetentionPeriod } from "../src/ops/jobs/retention.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, BANK_TRANSFER_EXPIRE } from "../src/payments/bank-transfer.ts";
import { acceptPaymentCallback } from "../src/payments/callback.ts";
import { PaymentContractError } from "../src/payments/contract.ts";
import { gatewayEnabled, paymentGateway } from "../src/payments/gateway.ts";
import { checkSellerPayments, PAYMENT_CALLBACK_REDACT, PAYMENT_CREDENTIAL_RESEAL, PAYMENT_ORDER_EXPIRE, PAYMENT_STATUS_CHECK, pollAdvice, setPaymentAdapter } from "../src/payments/jobs.ts";
import { checkProviderNow, FakeProviderCheck, paymentReadiness, removeProviderKey, saveProviderKey, sellerProviderAccounts, setPaymentAccountDetails, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders, type PaymentAdapter, type Providers } from "../src/payments/providers.ts";
import { paymentAttempt, paymentCallback } from "../src/payments/schema-payments.ts";
import {
  FakeAutoLarisAccounts, recordAutoLarisSandboxPass, requestAutoLarisProduction, requestPaymentCheck, resealPaymentCredentials,
  retryOrderPayment, setAutoLarisProduction, setPaymentChannelLock, setPaymentPreferences, setSellerPaymentTransport, storeAutoLaris,
} from "../src/payments/seller.ts";
import { assertProductionSecrets } from "../src/platform/boot-secrets.ts";
import { productionConfigProblems } from "../src/platform/production-config.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { job, order, orderFinancials } from "../src/schema.ts";
import { createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { buyerCodFee, checkoutPaymentChannels, codFeeLabel, orderBill, placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { formatShippingQuote, saveCourierRules, saveShippingSettings, sellerShippingRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeOperator, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";
import { billingStore } from "./t50-fixtures.ts";

// T-161 (D-79): with PAYMENT_GATEWAY absent or "none", no payment gateway is offered, queried, accepted or required at boot,
// while COD, bank transfer, subscription billing cycle/comp/mark-paid and callback-body PII redaction keep working.

const codeOf = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; message?: string }) => e.code ?? e.message ?? String(e));

function throwingPaymentAdapter(): { adapter: PaymentAdapter; calls: string[] } {
  const calls: string[] = [];
  const boom = (name: string) => {
    calls.push(name);
    throw new Error(`gateway adapter must not be called (${name})`);
  };
  return {
    calls,
    adapter: {
      mode: "fake",
      listChannels: async () => boom("listChannels"),
      submit: async () => boom("submit"),
      advice: async () => boom("advice"),
      recoverCreate: async () => boom("recoverCreate"),
    },
  };
}

const textSecret = () => randomBytes(36).toString("base64url");
const ringSecret = (id = "k1") => `${id}:${randomBytes(32).toString("base64")}`;
const baseSecrets = (): Record<string, string> => ({
  BETTER_AUTH_SECRET: textSecret(),
  ORDER_LINK_SECRET: textSecret(),
  ACCOUNT_SEARCH_FINGERPRINT_KEY: textSecret(),
  KEYRING_BUYER_FINGERPRINT: ringSecret("bf1"),
  KEYRING_SHIPPING_CREDENTIALS: ringSecret("sh1"),
  KEYRING_INTEGRATION_TOKENS: ringSecret("it1"),
});

async function ownStoreWithMengantar(slug: string, opts: { codBearer?: "buyer" | "seller"; withBank?: boolean; withAutoLaris?: boolean } = {}) {
  const s = await makeStore(slug);
  const me: SellerScope = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, {
    provider: "mengantar",
    environment: "sandbox",
    apiKey: `CANARY-T161-MENGANTAR-${slug}-0123456789`,
    proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }),
  });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  if (opts.codBearer) {
    const rev = (await sellerShippingRules(me)).settings.revision;
    await saveShippingSettings(me, { codEnabled: true, codFeeBearer: opts.codBearer, codBlockedProvinces: [], revision: rev });
  }
  if (opts.withBank) {
    await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Toko Uji", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  }
  if (opts.withAutoLaris) {
    // Seed a pre-existing ready AutoLaris account under PAYMENT_GATEWAY=autolaris, then switch back off.
    vi.stubEnv("PAYMENT_GATEWAY", "autolaris");
    await saveProviderKey(me, {
      provider: "autolaris",
      environment: "sandbox",
      apiKey: `CANARY-T161-AUTOLARIS-${slug}-0123456789`,
      proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "autolaris" }),
    });
    await setPaymentAccountDetails(me, {
      originAreaId: "3517100",
      destinationAreaId: "3518010",
      shipperEmail: `${slug}@example.invalid`,
      senderAddress: "Jl. Braga No. 1, Bandung 40111",
      paymentOnlyConfirmed: true,
    });
    vi.stubEnv("PAYMENT_GATEWAY", "");
  }
  return { ...s, me };
}

beforeEach(() => {
  vi.stubEnv("PAYMENT_GATEWAY", "");
  setProviderCheckTransport(new FakeProviderCheck());
  setSellerPaymentTransport(new FakeAutoLarisAccounts());
});

afterEach(() => {
  setProviderCheckTransport(null);
  setSellerPaymentTransport(null);
  setPaymentAdapter(null);
  vi.restoreAllMocks();
});

describe("T-161 gateway switch (D-79)", () => {
  it("resolves absent/none/autolaris at run time and rejects any other value naming PAYMENT_GATEWAY", () => {
    expect(paymentGateway({})).toBe("none");
    expect(gatewayEnabled({})).toBe(false);
    expect(paymentGateway({ PAYMENT_GATEWAY: "" })).toBe("none");
    expect(paymentGateway({ PAYMENT_GATEWAY: "none" })).toBe("none");
    expect(gatewayEnabled({ PAYMENT_GATEWAY: "none" })).toBe(false);
    expect(paymentGateway({ PAYMENT_GATEWAY: "autolaris" })).toBe("autolaris");
    expect(gatewayEnabled({ PAYMENT_GATEWAY: "autolaris" })).toBe(true);
    expect(() => gatewayEnabled({ PAYMENT_GATEWAY: "unknown-gw" })).toThrow(/PAYMENT_GATEWAY/);
    expect(() => paymentGateway({ PAYMENT_GATEWAY: "midtrans" })).toThrow(/PAYMENT_GATEWAY must be none or autolaris/);

    // Read per call, not cached at module load.
    expect(gatewayEnabled()).toBe(false);
    vi.stubEnv("PAYMENT_GATEWAY", "autolaris");
    expect(gatewayEnabled()).toBe(true);
    vi.stubEnv("PAYMENT_GATEWAY", "");
    expect(gatewayEnabled()).toBe(false);
  });
});

describe("T-161 1a/1b: checkout channels, placeOrder refusal and COD parity", () => {
  it("checkoutPaymentChannels returns no gateway channel and calls no adapter, even with a stored AutoLaris account", async () => {
    const legacy = await makeStore("t161-ch-legacy");
    const own = await ownStoreWithMengantar("t161-ch-own", { withBank: true, withAutoLaris: true });
    const spy = throwingPaymentAdapter();
    const resLegacy = await checkoutPaymentChannels(db, legacy.storeId, spy.adapter);
    expect(resLegacy.channels).toEqual([]);
    expect(resLegacy.account).toBeNull();
    const resOwn = await checkoutPaymentChannels(db, own.storeId, spy.adapter);
    expect(resOwn.channels).toEqual([]);
    expect(resOwn.account).toBeNull();
    expect(resOwn.bankTransfer).toBe(true);
    expect(resOwn.codFee).not.toBeNull();
    expect(spy.calls).toEqual([]);
  });

  it("placeOrder refuses manual_transfer with payment_channel even when the browser submits one, while COD and bank transfer succeed", async () => {
    const legacy = await makeStore("t161-po-legacy");
    const own = await ownStoreWithMengantar("t161-po-own", { withBank: true, withAutoLaris: true });
    const spy = throwingPaymentAdapter();
    const providers: Providers = { ...fakeProviders, payment: spy.adapter };

    // Legacy (platform_held) store direct submit of manual_transfer -> refused with payment_channel.
    const cartLegacy = await setCartLine(legacy.sf, undefined, { variantId: legacy.variantId, quantity: 1 }, "add");
    await expect(placeOrder(db, cartLegacy, buyer({ paymentMethod: "manual_transfer", paymentChannel: "VABCA" }), providers))
      .rejects.toMatchObject({ code: "payment_channel" });

    // Seller-owned store with a ready AutoLaris row -> refused with payment_channel without calling any adapter.
    const quote = await shippingOptions(own.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
    const shippingQuote = formatShippingQuote(quote.options);
    const cartOwn = await setCartLine(own.sf, undefined, { variantId: own.variantId, quantity: 1 }, "add");
    await expect(placeOrder(db, cartOwn, buyer({ paymentMethod: "manual_transfer", paymentChannel: "QRIS", shippingQuote }), providers))
      .rejects.toMatchObject({ code: "payment_channel" });
    expect(spy.calls).toEqual([]);

    // COD and bank transfer both succeed on the same store without a gateway.
    const cod = await placeOrder(db, cartOwn, buyer({ paymentMethod: "cod", shippingQuote }), providers);
    expect(cod.orderId).toBeGreaterThan(0);

    const cartBank = await setCartLine(own.sf, undefined, { variantId: own.variantId, quantity: 1 }, "add");
    const bank = await placeOrder(db, cartBank, buyer({ paymentMethod: "bank_transfer", shippingQuote }), providers);
    expect(bank.orderId).toBeGreaterThan(0);
    expect(spy.calls).toEqual([]);
  });

  it("COD label, COD amount and frozen order money are identical with and without a gateway (both fee bearers)", async () => {
    for (const codBearer of ["buyer", "seller"] as const) {
      const s = await ownStoreWithMengantar(`t161-cod-${codBearer}`, { codBearer });
      const quote = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
      const shippingQuote = formatShippingQuote(quote.options);

      const snapshot = async (gateway: "" | "autolaris") => {
        vi.stubEnv("PAYMENT_GATEWAY", gateway);
        const ch = await checkoutPaymentChannels(db, s.storeId);
        const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
        const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "cod", shippingQuote }));
        const [o] = await platform.select().from(order).where(eq(order.id, orderId));
        const [fin] = await platform.select().from(orderFinancials).where(eq(orderFinancials.orderId, orderId));
        const bill = await orderBill(platform, s.storeId, orderId);
        return {
          codFee: ch.codFee,
          label: ch.codFee ? codFeeLabel(ch.codFee) : null,
          previewCodFee: buyerCodFee(ch.codFee, o!.subtotal - o!.goodsDiscount, o!.total),
          orderTotals: { subtotal: o!.subtotal, shippingFee: o!.shippingFee, total: o!.total },
          financials: {
            moneyMode: fin!.moneyMode,
            feeRateVersion: fin!.feeRateVersion,
            expectedCodFeeIdr: fin!.expectedCodFeeIdr,
            codFeeBearer: fin!.codFeeBearer,
            buyerFeeIdr: fin!.buyerFeeIdr,
            payableIdr: fin!.payableIdr,
          },
          bill,
        };
      };

      const off = await snapshot("");
      const on = await snapshot("autolaris");
      expect(off.codFee, `${codBearer}: codFee`).toEqual(on.codFee);
      expect(off.label, `${codBearer}: codFeeLabel`).toBe(on.label);
      expect(off.previewCodFee, `${codBearer}: buyerCodFee`).toBe(on.previewCodFee);
      expect(off.orderTotals, `${codBearer}: order totals`).toEqual(on.orderTotals);
      expect(off.financials, `${codBearer}: order_financials`).toEqual(on.financials);
      expect(off.bill, `${codBearer}: orderBill`).toEqual(on.bill);
      if (codBearer === "buyer") expect(off.financials.buyerFeeIdr).toBeGreaterThan(0);
      else expect(off.financials.buyerFeeIdr).toBe(0);
    }
  });
});

describe("T-161 1c/1d: seller, operator and callback refusals", () => {
  it("seller AutoLaris account, data, preference, recheck and retry actions refuse, while Mengantar and bank transfer still work", async () => {
    const s = await ownStoreWithMengantar("t161-seller-refuse", { withAutoLaris: true });
    expect(await paymentReadiness({ exec: platform, storeId: s.storeId })).toEqual({ ready: false, missing: [] });
    const accounts = await sellerProviderAccounts(s.me);
    expect(accounts.readiness.qrisVa).toEqual({ ready: false, missing: [] });

    expect(await codeOf(saveProviderKey(s.me, {
      provider: "autolaris", environment: "sandbox", apiKey: "CANARY-REFUSE-0123456789",
      proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }),
    }))).toBe("gateway_disabled");
    expect(await codeOf(removeProviderKey(s.me, {
      provider: "autolaris",
      proofId: await issueSellerStepUp(s.me, { action: "integrations.provider_key", subjectId: "autolaris" }),
    }))).toBe("gateway_disabled");
    expect(await codeOf(checkProviderNow(s.me, "autolaris"))).toBe("gateway_disabled");
    expect(await codeOf(setPaymentAccountDetails(s.me, {
      originAreaId: "3517100", destinationAreaId: "3518010", shipperEmail: "a@example.invalid", senderAddress: "Jl. Braga 1, Bandung", paymentOnlyConfirmed: true,
    }))).toBe("gateway_disabled");
    expect(await codeOf(setPaymentPreferences(s.me, { enabled: true, excludedChannels: [], feeBearer: "buyer" }))).toBe("gateway_disabled");
    expect(await codeOf(storeAutoLaris(platform, s.storeId))).toBe("gateway_disabled");
    expect(await codeOf(requestPaymentCheck(db, { storeId: s.storeId, orderId: 1 }))).toBe("gateway_disabled");
    expect(await codeOf(retryOrderPayment(db, { storeId: s.storeId, orderId: 1 }, fakeProviders.payment))).toBe("gateway_disabled");

    // Mengantar check and bank account addition keep working without a gateway.
    const mengantarCheck = await checkProviderNow(s.me, "mengantar");
    expect(mengantarCheck.ok).toBe(true);
    const bank = await addBankAccount(s.me, { bankCode: "BRI", accountNumber: "9876543210", holderName: "Toko Uji", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    expect(bank.id).toBeGreaterThan(0);
  });

  it("operator AutoLaris production and channel-lock actions refuse", async () => {
    const op = await makeOperator(["providers.read", "settings.manage", "ops.read"]);
    expect(await codeOf(recordAutoLarisSandboxPass(op, { evidence: "sandbox-evidence-12345", reason: "sandbox passed" }))).toBe("gateway_disabled");
    expect(await codeOf(requestAutoLarisProduction(op, { enabled: true, reason: "enable production" }))).toBe("gateway_disabled");
    expect(await codeOf(setAutoLarisProduction(op, { enabled: true, approvalId: 1, reason: "enable production" }))).toBe("gateway_disabled");
    expect(await codeOf(setPaymentChannelLock(op, { channelCode: "QRIS", locked: true, reason: "lock channel" }))).toBe("gateway_disabled");
  });

  it("callback services refuse with not_found even without AUTOLARIS_CALLBACK_SECRET", async () => {
    vi.stubEnv("AUTOLARIS_CALLBACK_SECRET", "");
    for (const fn of [acceptAutoLarisCallback, acceptPaymentCallback, acceptSubscriptionCallback]) {
      const err = await fn(db, { token: "anything", rawBody: "{}" }).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(PaymentContractError);
      expect((err as PaymentContractError).code).toBe("not_found");
    }
  });
});

describe("T-161 1e: gateway jobs, periodic enqueuer and callback PII redaction", () => {
  it("schedulerTick skips gateway schedules and keeps callback_redact, bank_transfer.expire and billing.cycle", async () => {
    await admin.execute(sql`truncate job, scheduler_cursor, scheduler_heartbeat restart identity`);
    try {
      const tick = await schedulerTick(platform, { now: new Date("2026-10-28T10:00:00Z"), tickIntervalMs: 60_000 });
      const kinds = tick.enqueued.map((e) => e.kind);
      expect(kinds).not.toContain(PAYMENT_STATUS_CHECK);
      expect(kinds).not.toContain(PAYMENT_CREDENTIAL_RESEAL);
      expect(kinds).not.toContain(PAYMENT_ADVICE_POLL);
      expect(kinds).not.toContain(PAYMENT_ORDER_EXPIRE);
      expect(kinds).toContain(PAYMENT_CALLBACK_REDACT);
      expect(kinds).toContain(BANK_TRANSFER_EXPIRE);
      expect(kinds).toContain("billing.cycle");
    } finally {
      await admin.execute(sql`truncate job, scheduler_cursor, scheduler_heartbeat restart identity`);
    }
  });

  it("gateway job handlers and helpers do nothing, log no error and call no adapter without KEYRING_PAYMENT_CREDENTIALS", async () => {
    vi.stubEnv("KEYRING_PAYMENT_CREDENTIALS", "");
    vi.stubEnv("AUTOLARIS_CALLBACK_SECRET", "");
    const s = await makeStore("t161-jobs");
    const spy = throwingPaymentAdapter();
    setPaymentAdapter(spy.adapter);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const attemptId = randomUUID();
    await enqueue(platform, { kind: PAYMENT_INSTRUCTION, storeId: s.storeId, key: `t161:pi:${attemptId}`, payload: { orderId: 1, attemptId } });
    await enqueue(platform, { kind: PAYMENT_VERIFY, storeId: s.storeId, key: `t161:pv:${attemptId}`, payload: { attemptId } });
    await enqueuePlatform(platform, { kind: PAYMENT_STATUS_CHECK, key: "t161:psc", payload: {} });
    await enqueuePlatform(platform, { kind: PAYMENT_CREDENTIAL_RESEAL, key: "t161:pcr", payload: {} });
    await enqueuePlatform(platform, { kind: PAYMENT_ADVICE_POLL, key: "t161:pap", payload: {} });
    await enqueuePlatform(platform, { kind: PAYMENT_ORDER_EXPIRE, key: "t161:poe", payload: {} });
    await enqueue(platform, { kind: SUBSCRIPTION_INSTRUCTION, storeId: s.storeId, key: `t161:si:${attemptId}`, payload: { attemptId } });
    await enqueue(platform, { kind: SUBSCRIPTION_VERIFY, storeId: s.storeId, key: `t161:sv:${attemptId}`, payload: { attemptId } });

    const ran = await runOnce(platform, { workerId: "t161", batch: 20, providers: { ...fakeProviders, payment: spy.adapter } });
    expect(ran.length).toBe(8);
    expect(ran.every((r) => r.status === "done")).toBe(true);
    expect(await pollAdvice(platform, spy.adapter)).toBe(0);
    expect(await checkSellerPayments(platform, spy.adapter)).toBe(0);
    expect(await resealPaymentCredentials(platform)).toEqual({ changed: 0, failed: 0 });
    expect(spy.calls).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    const failedJobs = await platform.select().from(job).where(eq(job.status, "dead"));
    expect(failedJobs).toEqual([]);
  });

  it("payment.callback_redact keeps redacting stored callback raw_body while gateway is off", async () => {
    const s = await makeStore("t161-redact");
    // Seed a historical gateway order while gateway is enabled, then disable the gateway.
    vi.stubEnv("PAYMENT_GATEWAY", "autolaris");
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer", paymentChannel: "VABCA" }));
    vi.stubEnv("PAYMENT_GATEWAY", "");

    const [attempt] = await platform.select().from(paymentAttempt).where(eq(paymentAttempt.orderId, orderId));
    expect(attempt).toBeDefined();
    // `payment_callback` is owned by bukalaris_restricted; seed the historical row via superuser (as t49-payments does).
    const [cb] = await admin.insert(paymentCallback).values({
      storeId: s.storeId, attemptId: attempt!.id, bodySha256: "a".repeat(64), bodyShape: { status: "string" },
      rawBody: JSON.stringify({ reff_id: attempt!.reffId, phone: "081234567890" }),
      createdAt: new Date("2020-01-01T00:00:00Z"),
    }).returning({ id: paymentCallback.id });

    const op = await makeOperator(["ops.jobs.manage"]);
    await setRetentionPeriod(op, { dataClass: "payment_callback", days: 1, reason: "t161 callback redaction check" });
    try {
      const n = await redactPaymentCallbacks(platform);
      expect(n).toBe(1);
      const [after] = await admin.select({ rawBody: paymentCallback.rawBody, redactedAt: paymentCallback.redactedAt }).from(paymentCallback).where(eq(paymentCallback.id, cb!.id));
      expect(after!.rawBody).toBeNull();
      expect(after!.redactedAt).not.toBeNull();
      expect((await platform.select().from(subscriptionPaymentAttempt)).length).toBe(0);
    } finally {
      await setRetentionPeriod(op, { dataClass: "payment_callback", days: null, reason: "t161 reset" });
    }
  });
});

describe("T-161 1f: subscription billing without a gateway", () => {
  it("offers no gateway channel and refuses paySubscription, while billing cycle, comp and mark-paid still work", async () => {
    const spy = throwingPaymentAdapter();
    expect(await subscriptionChannels(spy.adapter)).toEqual([]);
    const b = await billingStore("t161-bill");
    await expect(paySubscription(b.owner, { channel: "VABCA" }, { ...fakeProviders, payment: spy.adapter }))
      .rejects.toMatchObject({ code: "payment_channel" });
    expect(spy.calls).toEqual([]);

    // Billing cycle still runs.
    const cycle = await runBillingCycle(platform, { now: new Date() });
    expect(cycle.errors).toEqual([]);
    expect(cycle.stores).toBeGreaterThanOrEqual(1);

    // Operator comp and mark-paid need no gateway: the transfer is how a store pays, and it extends the period (T-195).
    const op1 = await makeOperator(["billing.read", "billing.manage"]);
    const op2 = await makeOperator(["billing.read", "billing.manage"]);
    const compReq = await requestCompApproval(op1, { storeId: b.storeId, periodIndex: 0, requestKey: "t161-comp-001", reason: "Launch free period" });
    await decideApproval(op2, compReq.id, "approve");
    const compInv = await grantComp(op1, { approvalId: compReq.id, storeId: b.storeId, periodIndex: 0, requestKey: "t161-comp-001", reason: "Launch free period" });
    expect(compInv.kind).toBe("comp");
    expect(compInv.status).toBe("paid");

    const b2 = await billingStore("t161-bill-mp");
    const created = await createInvoiceAsOperator(op1, { storeId: b2.storeId, reason: "Manual invoice for transfer" });
    if (created.kind !== "invoice") throw new Error(`expected invoice, got ${created.kind}`);
    const mpReq = await requestMarkPaidApproval(op1, { invoiceId: created.invoice.id, storeId: b2.storeId, evidence: "Transfer bank BCA ref 12345", transferDate: "2026-10-28", reason: "Settled with team" });
    await decideApproval(op2, mpReq.id, "approve");
    const marked = await markInvoicePaidByTransfer(op1, { approvalId: mpReq.id, invoiceId: created.invoice.id, storeId: b2.storeId, evidence: "Transfer bank BCA ref 12345", transferDate: "2026-10-28", reason: "Settled with team" });
    expect(marked.status).toBe("paid");
    expect(marked.settlementSource).toBe("bookkeeping");
    expect(marked.coverageAppliedAt).not.toBeNull();
  });
});

describe("T-161 1g: production start-up secrets, config check, worker and env generator", () => {
  const checkConfigScript = fileURLToPath(new URL("../src/check-config.ts", import.meta.url));
  const workerScript = fileURLToPath(new URL("../src/worker.ts", import.meta.url));
  const envGenScript = fileURLToPath(new URL("../../../scripts/production-env.sh", import.meta.url));

  const publicConfig = (dir: string): Record<string, string> => ({
    NODE_ENV: "production",
    DATABASE_URL: "postgres://app@db/app",
    PLATFORM_DATABASE_URL: "postgres://plat@db/app",
    PLATFORM_ROOT_DOMAIN: "platform.test",
    STORE_ROOT_DOMAIN: "stores.test",
    PLATFORM_ORIGIN: "https://platform.test",
    OWNER_ORIGIN: "https://owner.platform.test",
    APP_ORIGIN: "https://app.platform.test",
    CHECKOUT_ORIGIN: "https://checkout.platform.test",
    AFFILIATE_ORIGIN: "https://affiliate.platform.test",
    MAIL_PROVIDER: "cloudflare",
    MAIL_FROM: "no-reply@platform.test",
    CLOUDFLARE_EMAIL_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    CLOUDFLARE_EMAIL_API_TOKEN: "cf-test-token-0123456789",
    CLIENT_IP_HEADER: "cf-connecting-ip",
    KEYRING_CHECKOUT_RESUME: ringSecret("cr1"),
    MEDIA_DIR: dir,
    PRIVATE_MEDIA_DIR: dir,
  });

  it("assertProductionSecrets passes without gateway secrets when off, requires them when autolaris, and rejects reserved/unknown names", () => {
    const stubProd = (vars: Record<string, string | undefined>) => {
      for (const k of [
        "NODE_ENV", "BETTER_AUTH_URL", "PAYMENT_GATEWAY", "AUTOLARIS_CALLBACK_SECRET", "KEYRING_PAYMENT_CREDENTIALS",
        "BETTER_AUTH_SECRET", "ORDER_LINK_SECRET", "ACCOUNT_SEARCH_FINGERPRINT_KEY", "KEYRING_BUYER_FINGERPRINT", "KEYRING_SHIPPING_CREDENTIALS", "KEYRING_INTEGRATION_TOKENS",
        "KEYRING_CHECKOUT_RESUME", "KEYRING_TAX_IDENTITY", "IDENTITY_FINGERPRINT_KEY", "INTEGRATION_TOKEN_KEY",
      ]) vi.stubEnv(k, vars[k]);
    };

    // Absent gateway, absent gateway secrets -> passes web & worker.
    stubProd({ NODE_ENV: "production", BETTER_AUTH_URL: "https://app.bukalaris.test", ...baseSecrets(), PAYMENT_GATEWAY: undefined, AUTOLARIS_CALLBACK_SECRET: undefined, KEYRING_PAYMENT_CREDENTIALS: undefined });
    expect(() => assertProductionSecrets("web")).not.toThrow();
    expect(() => assertProductionSecrets("worker")).not.toThrow();

    // Named gateway without its secrets -> fails naming both.
    stubProd({ NODE_ENV: "production", BETTER_AUTH_URL: "https://app.bukalaris.test", ...baseSecrets(), PAYMENT_GATEWAY: "autolaris", AUTOLARIS_CALLBACK_SECRET: undefined, KEYRING_PAYMENT_CREDENTIALS: undefined });
    expect(() => assertProductionSecrets("web")).toThrow(/AUTOLARIS_CALLBACK_SECRET is not set.*KEYRING_PAYMENT_CREDENTIALS is not set/);
    expect(() => assertProductionSecrets("worker")).toThrow(/AUTOLARIS_CALLBACK_SECRET is not set.*KEYRING_PAYMENT_CREDENTIALS is not set/);

    // A name without an adapter fails naming PAYMENT_GATEWAY.
    stubProd({ NODE_ENV: "production", BETTER_AUTH_URL: "https://app.bukalaris.test", ...baseSecrets(), PAYMENT_GATEWAY: "unknown-gw" });
    expect(() => assertProductionSecrets("web")).toThrow(/PAYMENT_GATEWAY must be none or autolaris/);
    expect(() => assertProductionSecrets("worker")).toThrow(/PAYMENT_GATEWAY must be none or autolaris/);

    const dir = mkdtempSync(join(tmpdir(), "t161-cfg-"));
    try {
      expect(productionConfigProblems("web", { ...publicConfig(dir), PAYMENT_GATEWAY: "unknown-gw" })).toEqual([expect.stringContaining("PAYMENT_GATEWAY must be none or autolaris")]);
      expect(productionConfigProblems("worker", { ...publicConfig(dir), PAYMENT_GATEWAY: "unknown-gw" })).toEqual([expect.stringContaining("PAYMENT_GATEWAY must be none or autolaris")]);
      expect(productionConfigProblems("web", publicConfig(dir))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("check-config and production-env.sh succeed without gateway secrets when off, and fail when autolaris lacks secrets or PAYMENT_GATEWAY is unknown", () => {
    const dir = mkdtempSync(join(tmpdir(), "t161-cli-"));
    try {
      const okEnv = { PATH: process.env.PATH, ...publicConfig(dir), ...baseSecrets() };
      for (const role of ["web", "worker"] as const) {
        const pass = spawnSync(process.execPath, [checkConfigScript, role], { encoding: "utf8", timeout: 20_000, env: okEnv });
        expect(pass.status, pass.stdout + pass.stderr).toBe(0);

        const missingGw = spawnSync(process.execPath, [checkConfigScript, role], { encoding: "utf8", timeout: 20_000, env: { ...okEnv, PAYMENT_GATEWAY: "autolaris" } });
        expect(missingGw.status).toBe(1);
        expect(missingGw.stdout).toContain("AUTOLARIS_CALLBACK_SECRET is not set");
        expect(missingGw.stdout).toContain("KEYRING_PAYMENT_CREDENTIALS is not set");

        const unknown = spawnSync(process.execPath, [checkConfigScript, role], { encoding: "utf8", timeout: 20_000, env: { ...okEnv, PAYMENT_GATEWAY: "unknown-gw" } });
        expect(unknown.status).toBe(1);
        expect(unknown.stdout).toContain("PAYMENT_GATEWAY must be none or autolaris");
      }

      // scripts/production-env.sh omits gateway secrets by default and includes them when PAYMENT_GATEWAY=autolaris.
      const envOff = join(dir, "off.env");
      const genOff = spawnSync("bash", [envGenScript, envOff], { encoding: "utf8", timeout: 15_000, env: { PATH: process.env.PATH } });
      expect(genOff.status, genOff.stderr).toBe(0);
      const textOff = readFileSync(envOff, "utf8");
      expect(textOff).not.toContain("AUTOLARIS_CALLBACK_SECRET");
      expect(textOff).not.toContain("KEYRING_PAYMENT_CREDENTIALS");

      const envOn = join(dir, "on.env");
      const genOn = spawnSync("bash", [envGenScript, envOn], { encoding: "utf8", timeout: 15_000, env: { PATH: process.env.PATH, PAYMENT_GATEWAY: "autolaris" } });
      expect(genOn.status, genOn.stderr).toBe(0);
      const textOn = readFileSync(envOn, "utf8");
      expect(textOn).toContain("PAYMENT_GATEWAY=autolaris");
      expect(textOn).toContain("AUTOLARIS_CALLBACK_SECRET=");
      expect(textOn).toContain("KEYRING_PAYMENT_CREDENTIALS=");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("worker starts without gateway secrets when off, fails when autolaris lacks secrets, and stops on an unknown PAYMENT_GATEWAY", () => {
    const workerBase = {
      PATH: process.env.PATH, NODE_ENV: "production", MAIL_MODE: "local", BETTER_AUTH_URL: "http://localhost:3000",
      PLATFORM_DATABASE_URL: process.env.PLATFORM_DATABASE_URL, ...baseSecrets(),
    };
    const wOk = spawnSync(process.execPath, [workerScript, "--once"], { encoding: "utf8", timeout: 30_000, env: workerBase });
    expect(wOk.status, wOk.stderr).toBe(0);

    // Worker stops on an unknown PAYMENT_GATEWAY even outside production.
    const wUnknown = spawnSync(process.execPath, [workerScript, "--once"], { encoding: "utf8", timeout: 20_000, env: { ...workerBase, NODE_ENV: "development", PAYMENT_GATEWAY: "bogus" } });
    expect(wUnknown.status).not.toBe(0);
    expect(wUnknown.stderr).toContain("PAYMENT_GATEWAY must be none or autolaris");

    // Worker fails when PAYMENT_GATEWAY=autolaris lacks gateway secrets.
    const wMissing = spawnSync(process.execPath, [workerScript, "--once"], { encoding: "utf8", timeout: 20_000, env: { ...workerBase, PAYMENT_GATEWAY: "autolaris" } });
    expect(wMissing.status).not.toBe(0);
    expect(wMissing.stderr).toContain("AUTOLARIS_CALLBACK_SECRET is not set");
    expect(wMissing.stderr).toContain("KEYRING_PAYMENT_CREDENTIALS is not set");
  }, 60_000);
});

describe("T-161 3 & console health: digital product readiness and operator health views", () => {
  it("digital product requires bank transfer when gateway is off even if an old AutoLaris account exists, and activates once bank transfer is ready", async () => {
    const s = await ownStoreWithMengantar("t161-digital", { withAutoLaris: true, withBank: false });
    const digId = await createProduct(s.me, { title: "E-Book Uji", kind: "digital", status: "draft", variant: { title: "PDF", price: 50_000, stock: 0 } });
    await addAccessLink(s.me, digId, { label: "Unduh PDF", url: "https://drive.google.com/file/d/t161/view" });

    const refused = await updateProduct(s.me, digId, { title: "E-Book Uji", description: "", kind: "digital", status: "active", slug: null }).then(() => null, (e: { code?: string; message?: string }) => e);
    expect(refused).toMatchObject({ code: "prepaid_not_ready" });
    expect(refused!.message).toMatch(/transfer bank/i);
    expect(refused!.message).not.toMatch(/autolaris|qris|virtual account/i);

    await addBankAccount(s.me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Toko Digital", proofId: await issueSellerStepUp(s.me, BANK_ACCOUNT_STEP_UP) });
    await updateProduct(s.me, digId, { title: "E-Book Uji", description: "", kind: "digital", status: "active", slug: null });
  });

  it("consoleProviderHealth and consoleWebhookHealth omit autolaris when gateway is off", async () => {
    const op = await makeOperator(["providers.read", "ops.read"]);
    const prov = await consoleProviderHealth(op);
    expect(prov.providers.map((p) => p.provider)).not.toContain("autolaris");
    expect(prov.providers.map((p) => p.provider)).toContain("mengantar");

    const hooks = await consoleWebhookHealth(op);
    expect(hooks.rows.map((r) => r.source)).toEqual(["mengantar.webhook"]);
  });
});
