import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { paySubscription } from "../src/billing/attempts.ts";
import { acceptAutoLarisCallback } from "../src/billing/callback.ts";
import { consoleWebhookHealth } from "../src/ops/console.ts";
import { recordLogEvent } from "../src/ops/ops.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { setPaymentAdapter } from "../src/payments/jobs.ts";
import { paymentAttempt, paymentCallback } from "../src/payments/schema-payments.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { callbackToken } from "../src/payments/signature.ts";
import { shippingWebhookEvent } from "../src/shipping/schema-fulfillment.ts";
import { admin, buyer, db, makeOperator, platform } from "./helpers.ts";
import { attemptsOf, billingStore, billingTestSetup, drain, providersOf } from "./t50-fixtures.ts";

// T-154 (SA-36, docs/17 "webhook receipt and signature-failure counts"): counts for the last 24 hours, refusals with the T-153 skipped events.
billingTestSetup();

const refusal = (module: string, operation: string, code: string, extra: Record<string, unknown> = {}, time?: Date) =>
  recordLogEvent(platform, { level: "warn", module, message: "refused", environment: "test", time, fields: { operation, code, ...extra } });
// The platform role may only read this table, so the fixture rows are written as the superuser.
const webhookEvent = (storeId: number, n: number, receivedAt?: Date) =>
  admin.insert(shippingWebhookEvent).values({ storeId, signature: String(n).padStart(64, "a"), sentAt: new Date(), outcome: "no_parcel", ...(receivedAt ? { receivedAt } : {}) });

describe("SA-36 webhook health (T-154)", () => {
  it("counts accepted deliveries and refusals of the last 24 hours, verification failures apart, with the throttle's skipped events", async () => {
    await admin.execute(sql`truncate system_log, shipping_webhook_event restart identity`);
    const s = await billingStore("toko-a");
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    const r = await paySubscription(await s.sellerAt(), { channel: "VABCA" }, providersOf(p));
    await drain(p);
    const a = (await attemptsOf(r.invoice.id)).at(-1)!;
    await acceptAutoLarisCallback(db, { token: callbackToken(a.reffId), rawBody: JSON.stringify({ reff_id: a.reffId, trx_id: a.transactionId, amount: a.totalIdr, status: "PAID" }) });

    const dayAgo = new Date(Date.now() - 25 * 3_600_000);
    // Order callbacks share the URL: one in the window, one older (rows written as the superuser; the table only guards updates).
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const { orderId } = await placeOrder(db, cartId, buyer({ paymentMethod: "manual_transfer", paymentChannel: "VABCA" }), providersOf(p));
    const [orderAttempt] = await platform.select({ id: paymentAttempt.id }).from(paymentAttempt).where(eq(paymentAttempt.orderId, orderId));
    for (const [n, createdAt] of [[1, new Date()], [2, dayAgo]] as const) {
      await admin.insert(paymentCallback).values({ storeId: s.storeId, attemptId: orderAttempt!.id, bodySha256: String(n).repeat(64), bodyShape: {}, createdAt });
    }
    await webhookEvent(s.storeId, 1);
    await webhookEvent(s.storeId, 2);
    await webhookEvent(s.storeId, 3, dayAgo); // older than the window: not counted

    await refusal("api.payments", "autolaris.callback", "binding", { suppressed: 5 }); // 1 stored + 5 the throttle skipped
    await refusal("api.payments", "autolaris.callback", "malformed");
    await refusal("api.shipping", "mengantar.webhook", "unauthorized");
    await refusal("api.shipping", "mengantar.webhook", "unauthorized", { suppressed: "x" }); // not a number: counts as the row only
    await refusal("api.shipping", "mengantar.webhook", "stale");
    await refusal("api.shipping", "mengantar.webhook", "unauthorized", {}, dayAgo); // older than the window
    await refusal("api.shipping", "other.operation", "unauthorized"); // another operation of the module
    await refusal("checkout", "autolaris.callback", "binding"); // another module

    const h = await consoleWebhookHealth(await makeOperator(["ops.read"]));
    expect(h.rows.map(({ lastReceivedAt: _l, ...row }) => row)).toEqual([
      { source: "autolaris.callback", received: 2, verificationFailures: 6, otherRefusals: 1 },
      { source: "mengantar.webhook", received: 2, verificationFailures: 2, otherRefusals: 1 },
    ]);
    expect(h.rows.every((row) => row.lastReceivedAt instanceof Date && Date.now() - row.lastReceivedAt.getTime() < 60_000)).toBe(true);
  });

  it("needs ops.read", async () => {
    await expect(consoleWebhookHealth(await makeOperator(["logs.read"]))).rejects.toMatchObject({ code: "forbidden" });
  });
});
