import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { paySubscription, recordSubscriptionInquiry } from "../src/billing/attempts.ts";
import { billingInvoiceDetail, billingOverview, billingStores, changeApprovedPlanPrice, markApprovedInvoicePaid, markPaidRequest, operatorNextInvoice, planPriceRequest, changePlanDays, changePlanPrice, createInvoiceAsOperator, grantComp, markInvoicePaidByTransfer, requestCompApproval, requestMarkPaidApproval, requestPlanPriceApproval, setBillingControls, setPpnSwitch, voidInvoiceAsOperator } from "../src/billing/console.ts";
import { exportSellerInvoices, invoiceExportDefaults } from "../src/billing/export.ts";
import { ensureSubscriptionInvoice, getInvoice, newReference } from "../src/billing/invoices.ts";
import { jakartaDate, jakartaMidnight } from "../src/billing/period.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { subscriptionInvoice } from "../src/billing/schema-billing.ts";
import { effectivePlan } from "../src/billing/plan.ts";
import { setStoreStatus } from "../src/platform/platform.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { setPaymentAdapter } from "../src/payments/jobs.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { PLATFORM_CAPABILITIES } from "../src/ops/capabilities.ts";
import { subscriptionFigures } from "../src/ops/console-figures.ts";
import { TaxRefusal } from "../src/tax/compute.ts";
import { taxPolicyVersion } from "../src/tax/schema-tax.ts";
import { paymentAttempt } from "../src/payments/schema-payments.ts";
import { job } from "../src/schema.ts";
import { admin, db, platform } from "./helpers.ts";
import { approved, attemptsOf, billingStore, billingTestSetup, confirmedVat, resetBilling, drain, eventsOf, invoicesOf, operatorWith, providersOf, setSubscription, subscriptionOf, today } from "./t50-fixtures.ts";

// T-50 Owner console services (SA-09, SA-10): capability checks, four-eyes for comp / mark-paid / price, the PPN switch and its refusals, controls.

/** The four prices of a request, without a discount. */
const priced = (month: number) => ({ monthlyDppIdr: month, dpp3mIdr: 3 * month, dpp6mIdr: 6 * month, dpp12mIdr: 12 * month });
billingTestSetup();
const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string; cause?: { code?: string }; message?: string }) => e.code ?? e.cause?.code ?? e.message);

async function manager() {
  return { requester: await operatorWith("billing.read", "billing.manage"), approver: await operatorWith("billing.manage") };
}
async function pendingInvoice(storeId: number, index = 0) {
  const r = await ensureSubscriptionInvoice(platform, { storeId, source: "operator", actor: "op", periodIndex: index, now: new Date(Date.now() + index * 31 * 86_400_000) }); // each period at a clock inside its own lead window
  if (r.kind !== "invoice") throw new Error("expected invoice");
  return r.invoice;
}

describe("capabilities: every billing operation checks its own capability first, and nothing is written when it is missing", () => {
  it("reads need billing.read; changes need billing.manage; the PPN switch needs tax.manage and billing.manage is not enough; a seller membership grants nothing here", async () => {
    const s = await billingStore("toko-a");
    const invoice = await pendingInvoice(s.storeId);
    const nothing = await operatorWith("tenants.read", "tenants.manage", "audit.read");
    const reader = await operatorWith("billing.read");
    const managerOnly = await operatorWith("billing.manage");
    const tax = await operatorWith("tax.manage");
    await confirmedVat();
    expect(await code(billingOverview(nothing))).toBe("forbidden");
    expect(await code(billingInvoiceDetail(nothing, invoice.id))).toBe("forbidden");
    expect(await code(billingOverview(reader))).toBe("allowed");
    expect(await code(billingInvoiceDetail(reader, invoice.id))).toBe("allowed");
    expect(await code(createInvoiceAsOperator(reader, { storeId: s.storeId, reason: "tanpa izin kelola" }))).toBe("forbidden");
    expect(await code(setBillingControls(reader, { jobsFrozen: true, reason: "tanpa izin kelola" }))).toBe("forbidden");
    expect(await code(changePlanDays(reader, { trialDays: 5, graceDays: 5, reason: "tanpa izin kelola" }))).toBe("forbidden");
    expect(await code(setPpnSwitch(managerOnly, { enabled: true, confirmed: true, reason: "tanpa izin pajak" }))).toBe("forbidden");
    expect(await code(setPpnSwitch(reader, { enabled: true, confirmed: true, reason: "tanpa izin pajak" }))).toBe("forbidden");
    expect(await code(voidInvoiceAsOperator(reader, { invoiceId: invoice.id, storeId: s.storeId, reason: "tanpa izin kelola" }))).toBe("forbidden");
    expect((await effectivePlan(platform, new Date())).ppnEnabled).toBe(false);
    expect((await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, invoice.id)))[0]!.status).toBe("pending");
    expect(await code(setPpnSwitch(tax, { enabled: true, confirmed: true, reason: "tarif sudah dikonfirmasi pemilik" }))).toBe("allowed"); // tax.manage alone is the whole gate: no PKP gate, no four-eyes
    // every refusal left a denial audit row
    expect((await platform.execute(sql`select count(*)::int as n from audit_log where action = 'operator.denied'`))[0]!.n).toBeGreaterThanOrEqual(7);
  });

  it("there is no billing.ppn_toggle capability in the catalogue (D-17): the switch is tax.manage", async () => {
    expect(PLATFORM_CAPABILITIES).not.toContain("billing.ppn_toggle");
    expect(PLATFORM_CAPABILITIES).toEqual(expect.arrayContaining(["billing.read", "billing.manage", "tax.manage"]));
  });
});

describe("comp: an audited Rp0 grant with explicit coverage (four-eyes), never revenue, never a provider instruction", () => {
  it("needs an approved request for exactly this payload, consumed once; creates a Rp0 kind=comp invoice, covers the period, grants no provider instruction and touches no buyer payment row", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const input = { storeId: s.storeId, periodIndex: 0, requestKey: "comp-toko-a-0", reason: "kompensasi gangguan layanan" };
    expect(await code(grantComp(requester, { ...input, approvalId: 1 }))).toBe("approval_invalid"); // no such approval
    const req = await requestCompApproval(requester, input);
    expect(await code(grantComp(requester, { ...input, approvalId: req.id }))).toBe("approval_invalid"); // not decided yet
    await decideApproval(approver, req.id, "approve");
    // an approval for another period or another store is not an approval for this one
    expect(await code(grantComp(requester, { ...input, periodIndex: 1, requestKey: "comp-toko-a-1", approvalId: req.id }))).toBe("approval_invalid");
    expect(await code(grantComp(approver, { ...input, approvalId: req.id }))).toBe("approval_invalid"); // only the requester executes
    const comp = await grantComp(requester, { ...input, approvalId: req.id });
    expect(comp).toMatchObject({ kind: "comp", status: "paid", source: "comp", settlementSource: "comp", dppIdr: 0, ppnIdr: 0, totalIdr: 0, periodIndex: 0 });
    expect(comp.coverageAppliedAt).not.toBeNull();
    expect(await code(grantComp(requester, { ...input, approvalId: req.id }))).toBe("allowed"); // replay with the same request key returns the same invoice (no second approval consumed)
    expect((await invoicesOf(s.storeId)).filter((i) => i.kind === "comp")).toHaveLength(1);
    const sub = await subscriptionOf(s.storeId);
    expect(sub.status).toBe("active");
    expect(sub.currentPeriodEnd!.toISOString()).toBe(new Date(Date.parse(`${comp.periodEnd}T00:00:00Z`) - 7 * 3_600_000).toISOString());
    // no revenue, no provider instruction, no job, no buyer payment attempt
    expect(await attemptsOf(comp.id)).toHaveLength(0);
    expect((await platform.select().from(job).where(eq(job.kind, "subscription.instruction")))).toHaveLength(0);
    expect(await platform.select().from(paymentAttempt)).toHaveLength(0);
    expect((await eventsOf(s.storeId, "coverage_applied")).map((e) => (e.detail as { source: string }).source)).toEqual(["comp"]);
    // audited: the console audit row carries the actor and the reason
    const audit = await platform.execute(sql`select actor_user_id, reason from audit_log where action = 'billing.comp.grant'`);
    expect(audit[0]).toMatchObject({ actor_user_id: requester.userId, reason: "kompensasi gangguan layanan" });
  });

  it("voids a conflicting UNPAID invoice of the period first, refuses a period that is already paid, and refuses a lapsed period", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const pending = await pendingInvoice(s.storeId, 0);
    const input = { storeId: s.storeId, periodIndex: 0, requestKey: "comp-voids-pending", reason: "kompensasi gangguan layanan" };
    const req = await requestCompApproval(requester, input);
    await decideApproval(approver, req.id, "approve");
    await grantComp(requester, { ...input, approvalId: req.id });
    const rows = await invoicesOf(s.storeId);
    expect(rows.map((r) => [r.kind, r.status, r.voidReason])).toEqual([["subscription", "void", "comp_replaced"], ["comp", "paid", null]]);
    expect(rows.find((r) => r.id === pending.id)!.status).toBe("void");
    // the comp'd period is now paid history: a second comp, or a transfer, cannot rewrite it
    const again = { ...input, requestKey: "comp-twice-0000" };
    const req2 = await requestCompApproval(requester, again);
    await decideApproval(approver, req2.id, "approve");
    expect(await code(grantComp(requester, { ...again, approvalId: req2.id }))).toBe("already_paid");
  });
});

describe("T-50 review P3: one live invoice per (store, period) across kinds, and a comp never voids an invoice that is being paid", () => {
  it("refuses the comp while the period's invoice has a live payment instruction; once that instruction expired the comp voids it", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    const r = await paySubscription(await s.sellerAt(), { channel: "VABCA" }, providersOf(p));
    await drain(p);
    expect((await attemptsOf(r.invoice.id))[0]).toMatchObject({ status: "pending", requestState: "accepted" });
    const input = { storeId: s.storeId, periodIndex: r.invoice.periodIndex, requestKey: "comp-while-paying", reason: "kompensasi gangguan layanan" };
    const req = await requestCompApproval(requester, input);
    await decideApproval(approver, req.id, "approve");
    expect(await code(grantComp(requester, { ...input, approvalId: req.id }))).toBe("attempt_live");
    expect((await invoicesOf(s.storeId)).map((i) => [i.kind, i.status])).toEqual([["subscription", "pending"]]); // nothing voided, approval not consumed
    await admin.execute(sql`alter table subscription_payment_attempt disable trigger subscription_attempt_guard`);
    try { await admin.execute(sql`update subscription_payment_attempt set expires_at = now() - interval '1 minute' where invoice_id = ${r.invoice.id}`); }
    finally { await admin.execute(sql`alter table subscription_payment_attempt enable trigger subscription_attempt_guard`); }
    await grantComp(requester, { ...input, approvalId: req.id });
    expect((await invoicesOf(s.storeId)).map((i) => [i.kind, i.status])).toEqual([["subscription", "void"], ["comp", "paid"]]);
  });

  it("the database refuses a second live invoice of any kind for a comp'd period", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const input = { storeId: s.storeId, periodIndex: 0, requestKey: "comp-db-unique", reason: "kompensasi gangguan layanan" };
    const req = await requestCompApproval(requester, input);
    await decideApproval(approver, req.id, "approve");
    const comp = await grantComp(requester, { ...input, approvalId: req.id });
    const planId = (await platform.execute(sql`select id from subscription_plan limit 1`))[0]!.id as number;
    const err = await admin.execute(sql`insert into subscription_invoice (store_id, number, period_index, period_start, period_end, kind, status, plan_id, dpp_idr, total_idr, due_at, source, created_by)
      values (${s.storeId}, ${newReference(new Date())}, 0, ${comp.periodStart}, ${comp.periodEnd}, 'subscription', 'pending', ${planId}, 125000, 125000, now(), 'cron', 'raw')`).then(() => "allowed", (e: { cause?: { code?: string; constraint_name?: string } }) => `${e.cause?.code}:${e.cause?.constraint_name}`);
    expect(err).toBe("23505:subscription_invoice_period_uq");
  });
});

describe("T-195: a subscription invoice paid by bank transfer extends coverage by exactly its own period, once, with a second person", () => {
  const DAY = 86_400_000;
  const paidUntil = (invoice: { periodEnd: string }) => new Date(`${invoice.periodEnd}T00:00:00+07:00`);
  const transfer = (storeId: number, invoiceId: string) => ({ invoiceId, storeId, evidence: "transfer BCA ref 123", transferDate: today(), reason: "dibayar lewat transfer" });
  /** Ask, have a second person approve, and return what the requester runs. */
  async function approvedTransfer(m: Awaited<ReturnType<typeof manager>>, storeId: number, invoiceId: string, over: Partial<ReturnType<typeof transfer>> = {}) {
    const input = { ...transfer(storeId, invoiceId), ...over };
    const req = await requestMarkPaidApproval(m.requester, input);
    await decideApproval(m.approver, req.id, "approve");
    return { ...input, approvalId: req.id };
  }

  it("a suspended store becomes active until the invoice's stored end; the approval names the amount and the period; money received, never a comp; the operator lock stays", async () => {
    const s = await billingStore("toko-a");
    await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - 10 * DAY), status: "trial" });
    const locker = await operatorWith("tenants.manage");
    await runBillingCycle(platform, {}); // before the operator's lock: a locked store gets no new invoice (T-209)
    await setStoreStatus(locker, s.storeId, { status: "suspended", reason: "uji penangguhan" });
    expect((await subscriptionOf(s.storeId)).status).toBe("suspended");
    const [invoice] = await invoicesOf(s.storeId);
    const { requester, approver } = await manager();
    const input = transfer(s.storeId, invoice!.id);
    const req = await requestMarkPaidApproval(requester, input);
    expect((await markPaidRequest(requester, invoice!.id))!.payload).toEqual({
      invoiceId: invoice!.id, storeId: s.storeId, evidence: input.evidence, transferDate: input.transferDate, amountIdr: 125_000, coverageStart: invoice!.periodStart, coverageEnd: invoice!.periodEnd,
    });
    expect(await code(markInvoicePaidByTransfer(requester, { ...input, approvalId: req.id }))).toBe("approval_invalid"); // not decided yet
    expect(await code(decideApproval(requester, req.id, "approve"))).toBe("self_approval");
    await decideApproval(approver, req.id, "approve");
    expect(await code(markInvoicePaidByTransfer(approver, { ...input, approvalId: req.id }))).toBe("approval_invalid"); // only the requester runs it
    const row = await markInvoicePaidByTransfer(requester, { ...input, approvalId: req.id });
    expect(row).toMatchObject({ kind: "subscription", status: "paid", settlementSource: "bookkeeping", settlementRef: input.evidence, settledBy: requester.userId, totalIdr: 125_000 });
    expect(row.coverageAppliedAt).not.toBeNull();
    expect(await subscriptionOf(s.storeId)).toMatchObject({ status: "active", currentPeriodStart: new Date(`${invoice!.periodStart}T00:00:00+07:00`), currentPeriodEnd: paidUntil(invoice!), pastDueAt: null, graceEndsAt: null });
    expect((await platform.execute(sql`select suspended_at from store where id = ${s.storeId}`))[0]!.suspended_at).not.toBeNull();
    expect((await eventsOf(s.storeId, "invoice_marked_paid")).map((e) => e.detail)).toEqual([{ source: "bookkeeping", entitlement: true, transferDate: input.transferDate }]);
    expect((await eventsOf(s.storeId, "coverage_applied")).map((e) => (e.detail as { source: string }).source)).toEqual(["bookkeeping"]);
    // The owner is told, once, although the reminders are switched off.
    const told = async () => (await platform.execute(sql`select text_body from mail_outbox where subject like 'Pembayaran langganan%'`)) as unknown as { text_body: string }[];
    expect(await told()).toHaveLength(1);
    expect((await told())[0]!.text_body).toMatch(new RegExp(`^Transfer Rp\\s125\\.000 tanggal \\d+ \\w+ \\d{4} untuk tagihan ${invoice!.number} sudah dicatat\\.`));
    expect((await told())[0]!.text_body).toContain(`aktif sampai ${new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" }).format(paidUntil(invoice!))}.`);
    expect(await code(markInvoicePaidByTransfer(requester, { ...input, approvalId: req.id }))).toBe("not_found"); // paid: nothing to run again
    expect(await told()).toHaveLength(1);
    await setStoreStatus(locker, s.storeId, { status: "active", reason: "uji penangguhan selesai" });
    // Readers: a paying store with money received, not a comp; the seller's file says the same.
    expect(await subscriptionFigures(requester)).toMatchObject({ recurringIdr: 125_000, paying: 1, comped: 0, pending: { count: 0 }, received: { count: 1, dppIdr: 125_000 } });
    const { csv } = await exportSellerInvoices(await s.sellerAt(), invoiceExportDefaults());
    expect(csv).toMatch(/"subscription","paid",.*"bookkeeping"/);
    expect(csv).not.toContain('"comp"');
  });

  it("one transfer reference pays one invoice, of any store and however it is spelled; both the request and the run refuse, and the approval is kept", async () => {
    const [a, b, c] = [await billingStore("toko-a"), await billingStore("toko-b"), await billingStore("toko-c")];
    const m = await manager();
    const [first, next, other] = [await pendingInvoice(a.storeId), await pendingInvoice(c.storeId), await pendingInvoice(b.storeId)];
    const early = await approvedTransfer(m, b.storeId, other.id, { evidence: "TRANSFER bca-ref 123" }); // approved before the first one was paid
    await markInvoicePaidByTransfer(m.requester, await approvedTransfer(m, a.storeId, first.id));
    expect(await code(requestMarkPaidApproval(m.requester, transfer(c.storeId, next.id)))).toBe("transfer_used");
    await expect(requestMarkPaidApproval(m.requester, { ...transfer(b.storeId, other.id), evidence: "transfer  BCA ref. 123" })).rejects.toThrow(first.number);
    expect(await code(markInvoicePaidByTransfer(m.requester, early))).toBe("transfer_used");
    expect((await invoicesOf(b.storeId))[0]!.status).toBe("pending");
    expect((await platform.execute(sql`select status from approval_request where id = ${early.approvalId}`))[0]!.status).toBe("approved");
    expect((await markInvoicePaidByTransfer(m.requester, await approvedTransfer(m, c.storeId, next.id, { evidence: "transfer BCA ref 123 bagian 2" }))).status).toBe("paid");
  });

  it("two invoices run at once with the same reference: one is paid", async () => {
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const m = await manager();
    const runs = [];
    for (const s of [a, b]) runs.push(await approvedTransfer(m, s.storeId, (await pendingInvoice(s.storeId)).id));
    expect((await Promise.all(runs.map((r) => code(markInvoicePaidByTransfer(m.requester, r))))).sort()).toEqual(["allowed", "transfer_used"]);
  });

  it("dunning stops for the store that paid by transfer and goes on for the one that did not", async () => {
    const [paid, unpaid] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const m = await manager();
    await setBillingControls(m.requester, { dunningEnabled: true, reason: "uji pengingat" });
    for (const s of [paid, unpaid]) await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - DAY), status: "trial" });
    await runBillingCycle(platform, {});
    const notices = async (storeId: number) => (await platform.execute(sql`select kind from subscription_notice where store_id = ${storeId} order by kind`)).map((n) => n.kind);
    expect(await notices(paid.storeId)).toEqual(await notices(unpaid.storeId));
    const before = await notices(paid.storeId);
    expect(before).toContain("past_due");
    await markInvoicePaidByTransfer(m.requester, await approvedTransfer(m, paid.storeId, (await invoicesOf(paid.storeId))[0]!.id));
    await runBillingCycle(platform, { now: new Date(Date.now() + 5 * DAY) });
    expect(await notices(paid.storeId)).toEqual(before);
    expect(await notices(unpaid.storeId)).toContain("suspended");
  });

  it("a request that does not name this invoice's amount and period cannot run: the bookkeeping-only text of before, another amount, a longer period", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const invoice = await pendingInvoice(s.storeId);
    const before = await subscriptionOf(s.storeId);
    const input = transfer(s.storeId, invoice.id);
    const { reason: _reason, ...said } = input;
    const { transferDate: _date, ...old } = said;
    const right = { ...said, amountIdr: invoice.totalIdr, coverageStart: invoice.periodStart, coverageEnd: invoice.periodEnd };
    for (const payload of [old, said, { ...right, amountIdr: 1 }, { ...right, coverageEnd: "2099-01-01" }]) {
      const approvalId = await approved(requester, approver, { actionKey: "billing.mark_paid", targetKind: "invoice", targetId: invoice.id, payload });
      expect(await code(markInvoicePaidByTransfer(requester, { ...input, approvalId }))).toBe("approval_invalid");
      expect(await code(markApprovedInvoicePaid(requester, { invoiceId: invoice.id, approvalId }))).toBe("approval_invalid");
      if (payload === old) expect(await markPaidRequest(requester, invoice.id)).toBeNull(); // the page offers to ask again
    }
    expect(await subscriptionOf(s.storeId)).toEqual(before);
    expect((await invoicesOf(s.storeId))[0]!.status).toBe("pending");
  });

  it("refuses while an online payment of the invoice is live or its outcome unknown, without using up the approval; a late provider payment then extends nothing more", async () => {
    const s = await billingStore("toko-a");
    const m = await manager();
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    const { invoice, attempt } = await paySubscription(await s.sellerAt(), { channel: "VABCA" }, providersOf(p));
    const run = await approvedTransfer(m, s.storeId, invoice.id);
    expect(await code(markInvoicePaidByTransfer(m.requester, run))).toBe("attempt_live"); // instruction being made
    const patch = async (set: ReturnType<typeof sql>) => {
      await admin.execute(sql`alter table subscription_payment_attempt disable trigger subscription_attempt_guard`);
      try { await admin.execute(sql`update subscription_payment_attempt set ${set} where id = ${attempt.id}`); }
      finally { await admin.execute(sql`alter table subscription_payment_attempt enable trigger subscription_attempt_guard`); }
    };
    await patch(sql`request_state = 'unknown'`);
    expect(await code(markInvoicePaidByTransfer(m.requester, run))).toBe("attempt_live"); // outcome unknown
    await patch(sql`request_state = 'in_progress'`);
    await drain(p);
    expect((await attemptsOf(invoice.id))[0]!.requestState).toBe("accepted");
    expect(await code(markInvoicePaidByTransfer(m.requester, run))).toBe("attempt_live"); // instruction live
    expect((await invoicesOf(s.storeId))[0]!.status).toBe("pending");
    await patch(sql`expires_at = now() - interval '1 minute'`);
    await markInvoicePaidByTransfer(m.requester, run);
    const covered = await subscriptionOf(s.storeId);
    await recordSubscriptionInquiry({ exec: platform, storeId: s.storeId }, attempt.id, { rc: "00", data: { status: "PAID", amount: attempt.totalIdr } }, { source: "callback", mode: "fake" });
    expect(await eventsOf(s.storeId, "payment_on_covered_invoice")).toHaveLength(1); // money for a refund decision
    expect(await eventsOf(s.storeId, "coverage_applied")).toHaveLength(1);
    expect((await subscriptionOf(s.storeId)).currentPeriodEnd).toEqual(covered.currentPeriodEnd);
  });

  it("never for a void, comp, lapsed or foreign invoice, nor for a transfer dated in the future", async () => {
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const m = await manager();
    const invoice = await pendingInvoice(a.storeId);
    const ask = (storeId: number, invoiceId: string, over = {}) => code(requestMarkPaidApproval(m.requester, { ...transfer(storeId, invoiceId), ...over }));
    expect(await ask(b.storeId, invoice.id)).toBe("not_found"); // another store's invoice
    await expect(requestMarkPaidApproval(m.requester, { ...transfer(a.storeId, invoice.id), transferDate: jakartaDate(new Date(Date.now() + DAY)) })).rejects.toThrow("masa depan");
    await expect(requestMarkPaidApproval(m.requester, { ...transfer(a.storeId, invoice.id), evidence: " " })).rejects.toThrow("Bukti transfer");
    const run = await approvedTransfer(m, a.storeId, invoice.id);
    // An approved request holds the invoice (T-221). One that is void all the same, by a void in the same instant, is never recorded as paid.
    expect(await code(voidInvoiceAsOperator(m.requester, { invoiceId: invoice.id, storeId: a.storeId, reason: "nominal salah" }))).toBe("approval_open");
    await admin.update(subscriptionInvoice).set({ status: "void", voidedAt: new Date(), voidReason: "nominal salah" }).where(eq(subscriptionInvoice.id, invoice.id));
    expect(await code(markInvoicePaidByTransfer(m.requester, run))).toBe("not_found");
    expect(await ask(a.storeId, invoice.id)).toBe("not_found");
    const compReq = await requestCompApproval(m.requester, { storeId: a.storeId, periodIndex: 0, requestKey: "comp-t195-a", reason: "kompensasi gangguan" });
    await decideApproval(m.approver, compReq.id, "approve");
    const comp = await grantComp(m.requester, { storeId: a.storeId, periodIndex: 0, requestKey: "comp-t195-a", reason: "kompensasi gangguan", approvalId: compReq.id });
    expect(await ask(a.storeId, comp.id)).toBe("not_found");
    // Approved while the period ran, run after it ended and before the cycle voided it.
    const late = await pendingInvoice(b.storeId);
    const lateRun = await approvedTransfer(m, b.storeId, late.id);
    const before = await subscriptionOf(b.storeId);
    vi.useFakeTimers({ toFake: ["Date"], now: paidUntil(late) });
    try { expect(await code(markInvoicePaidByTransfer(m.requester, lateRun))).toBe("period_lapsed"); }
    finally { vi.useRealTimers(); }
    expect(await subscriptionOf(b.storeId)).toEqual(before);
  });

  it("two approved requests run at once pay once and extend once; paying an older period never shortens a longer cover", async () => {
    const s = await billingStore("toko-a");
    const m = await manager();
    const invoice = await pendingInvoice(s.storeId);
    const runs = [await approvedTransfer(m, s.storeId, invoice.id), await approvedTransfer(m, s.storeId, invoice.id, { evidence: "transfer BCA ref 456" })];
    expect((await Promise.all(runs.map((r) => code(markInvoicePaidByTransfer(m.requester, r))))).sort()).toEqual(["allowed", "not_found"]);
    expect(await eventsOf(s.storeId, "coverage_applied")).toHaveLength(1);
    expect((await subscriptionOf(s.storeId)).currentPeriodEnd).toEqual(paidUntil(invoice));

    const other = await billingStore("toko-b");
    const older = await pendingInvoice(other.storeId);
    const input = { storeId: other.storeId, periodIndex: 1, requestKey: "comp-t195-next", reason: "kompensasi gangguan" };
    const compReq = await requestCompApproval(m.requester, input);
    await decideApproval(m.approver, compReq.id, "approve");
    const comp = await grantComp(m.requester, { ...input, approvalId: compReq.id });
    await markInvoicePaidByTransfer(m.requester, await approvedTransfer(m, other.storeId, older.id, { evidence: "transfer BCA ref 789" }));
    expect((await subscriptionOf(other.storeId)).currentPeriodEnd).toEqual(paidUntil(comp));
  });

  it("a seller's Pay that starts while the transfer is being recorded gets no payment instruction for the paid invoice", async () => {
    const s = await billingStore("toko-a");
    const m = await manager();
    const invoice = await pendingInvoice(s.storeId);
    const run = await approvedTransfer(m, s.storeId, invoice.id);
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    const scope = await s.sellerAt();
    const blocked = (n: number) => vi.waitFor(async () => {
      const [r] = await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
      expect(r!.n).toBe(n);
    }, { timeout: 5000 });
    // Holding the approval row stops the recording after it locked the invoice; the seller then reads "pending" and waits on the invoice.
    const [mark, pay] = await admin.transaction(async (tx) => {
      await tx.execute(sql`select 1 from approval_request where id = ${run.approvalId} for update`);
      const marking = code(markInvoicePaidByTransfer(m.requester, run));
      await blocked(1);
      const paying = code(paySubscription(scope, { channel: "VABCA", invoiceId: invoice.id }, providersOf(p)));
      await blocked(2);
      return [marking, paying].map((r) => () => r);
    });
    expect([await mark!(), await pay!()]).toEqual(["allowed", "already_paid"]);
    expect(await attemptsOf(invoice.id)).toHaveLength(0);
  });

  it("a void and a comp wait for a Pay that is being written and are then refused: the seller never holds an instruction for a void invoice", async () => {
    const m = await manager();
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    for (const [slug, act] of [
      ["toko-a", async (storeId: number, invoiceId: string) => () => voidInvoiceAsOperator(m.requester, { storeId, invoiceId, reason: "salah nominal" })],
      ["toko-b", async (storeId: number) => {
        const input = { storeId, periodIndex: 0, requestKey: "comp-t203-race", reason: "kompensasi gangguan" };
        const req = await requestCompApproval(m.requester, input);
        await decideApproval(m.approver, req.id, "approve");
        return () => grantComp(m.requester, { ...input, approvalId: req.id });
      }],
    ] as const) {
      const s = await billingStore(slug);
      const invoice = await pendingInvoice(s.storeId);
      const run = await act(s.storeId, invoice.id);
      const scope = await s.sellerAt();
      const done = await db.transaction(async (tx) => {
        await paySubscription({ ...scope, exec: tx }, { channel: "VABCA", invoiceId: invoice.id }, providersOf(p));
        const acting = code(run());
        await Promise.race([acting, new Promise((r) => setTimeout(r, 1000))]); // it waits for this transaction, or (the defect) has already finished
        return () => acting;
      });
      expect(await done(), slug).toBe("attempt_live");
      expect((await getInvoice(admin, s.storeId, invoice.id))!.status, slug).toBe("pending");
      expect(await attemptsOf(invoice.id), slug).toHaveLength(1);
    }
  });

  it("never for a later period while an older one is unpaid: that would cover the older one for free", async () => {
    const s = await billingStore("toko-a");
    const m = await manager();
    const before = await subscriptionOf(s.storeId);
    const older = await pendingInvoice(s.storeId);
    // T-197: the creator no longer puts a later invoice beside an unpaid one, so this one is made while the store counts as covered
    await setSubscription(s.storeId, { currentPeriodStart: new Date(), currentPeriodEnd: jakartaMidnight(older.periodEnd) });
    const later = await pendingInvoice(s.storeId, 1);
    await setSubscription(s.storeId, { currentPeriodStart: before.currentPeriodStart, currentPeriodEnd: before.currentPeriodEnd });
    expect(await code(requestMarkPaidApproval(m.requester, transfer(s.storeId, later.id)))).toBe("older_unpaid");
    const { reason: _reason, ...said } = { ...transfer(s.storeId, later.id), evidence: "transfer BCA ref 456" };
    const approvalId = await approved(m.requester, m.approver, { actionKey: "billing.mark_paid", targetKind: "invoice", targetId: later.id, payload: { ...said, amountIdr: later.totalIdr, coverageStart: later.periodStart, coverageEnd: later.periodEnd } });
    expect(await code(markApprovedInvoicePaid(m.requester, { invoiceId: later.id, approvalId }))).toBe("older_unpaid");
    expect(await subscriptionOf(s.storeId)).toEqual(before);
    await markInvoicePaidByTransfer(m.requester, await approvedTransfer(m, s.storeId, older.id));
    await markApprovedInvoicePaid(m.requester, { invoiceId: later.id, approvalId }); // the refusal did not use up the approval
    expect((await subscriptionOf(s.storeId)).currentPeriodEnd).toEqual(paidUntil(later));
  });

  it("C-11: an invoice is marked paid only from its own approved request, with the approved evidence and reason", async () => {
    const { requester, approver } = await manager();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const [mine, other] = [await pendingInvoice(a.storeId), await pendingInvoice(b.storeId)];
    const r = await requestMarkPaidApproval(requester, { invoiceId: mine.id, storeId: a.storeId, evidence: "mutasi bank 28 Okt", transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
    expect(await code(markApprovedInvoicePaid(requester, { invoiceId: mine.id, approvalId: r.id }))).toBe("approval_invalid"); // not approved yet
    await decideApproval(approver, r.id, "approve");
    expect(await markPaidRequest(requester, mine.id)).toMatchObject({ id: r.id, step: "ready", payload: { evidence: "mutasi bank 28 Okt", transferDate: "2026-10-28" } });
    expect(await code(markApprovedInvoicePaid(requester, { invoiceId: other.id, approvalId: r.id }))).toBe("approval_invalid");
    expect(await code(markApprovedInvoicePaid(approver, { invoiceId: mine.id, approvalId: r.id }))).toBe("approval_invalid");
    // A payload that differs from the approved one is refused.
    expect(await code(markInvoicePaidByTransfer(requester, { invoiceId: mine.id, storeId: a.storeId, evidence: "mutasi bank lain", transferDate: "2026-10-28", reason: "dibayar lewat transfer", approvalId: r.id }))).toBe("approval_invalid");
    expect((await invoicesOf(b.storeId))[0]!.status).toBe("pending");
    expect(await markApprovedInvoicePaid(requester, { invoiceId: mine.id, approvalId: r.id })).toMatchObject({ status: "paid", settlementSource: "bookkeeping" });
  });

  it("T-164: a period paid by transfer can no longer get a comp; the store is active at once and a comp for the next period extends it", async () => {
    const s = await billingStore("toko-a");
    await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - 86_400_000), status: "trial" });
    const { requester, approver } = await manager();
    const paid = { invoiceId: (await pendingInvoice(s.storeId)).id, storeId: s.storeId, evidence: "transfer bank ref 123", transferDate: today(), reason: "dibayar di luar sistem" };
    const req = await requestMarkPaidApproval(requester, paid);
    await decideApproval(approver, req.id, "approve");
    await markInvoicePaidByTransfer(requester, { ...paid, approvalId: req.id });
    const comp = async (periodIndex: number) => {
      const input = { storeId: s.storeId, periodIndex, requestKey: `comp-after-paid-${periodIndex}`, reason: "toko tetap berjualan" };
      const asked = await requestCompApproval(requester, input);
      await decideApproval(approver, asked.id, "approve");
      return code(grantComp(requester, { ...input, approvalId: asked.id }));
    };
    const state = async () => (await s.sellerAt()).billing.state;
    expect([await comp(0), await state()]).toEqual(["already_paid", "active"]);
    expect([await comp(1), await state()]).toEqual(["allowed", "active"]);
  });

  it("a voided invoice can be re-issued for the same period, but only while no live instruction could still take money for it", async () => {
    const s = await billingStore("toko-a");
    const op = await operatorWith("billing.manage");
    const p = new FakeAutoLaris();
    setPaymentAdapter(p);
    const r = await paySubscription(await s.sellerAt(), { channel: "VABCA" }, providersOf(p));
    await drain(p);
    expect(await code(voidInvoiceAsOperator(op, { invoiceId: r.invoice.id, storeId: s.storeId, reason: "nominal salah" }))).toBe("attempt_live");
    const idle = await billingStore("toko-b");
    const inv = await pendingInvoice(idle.storeId);
    await voidInvoiceAsOperator(op, { invoiceId: inv.id, storeId: idle.storeId, reason: "nominal salah" });
    const reissued = await createInvoiceAsOperator(op, { storeId: idle.storeId, reason: "terbit ulang" });
    expect(reissued.kind === "invoice" && reissued.created && reissued.invoice.id !== inv.id).toBe(true);
  });
});

describe("plan configuration versions: prospective, append-only, snapshots survive", () => {
  it("a price change is four-eyes and prospective: the issued invoice keeps its snapshot and a re-issued one carries the new price", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const first = await pendingInvoice(s.storeId);
    const req = await requestPlanPriceApproval(requester, { ...priced(100_000), reason: "penyesuaian harga paket" });
    expect(await code(changePlanPrice(requester, { ...priced(100_000), reason: "penyesuaian harga paket", approvalId: req.id }))).toBe("approval_invalid");
    await decideApproval(approver, req.id, "approve");
    expect(await code(changePlanPrice(requester, { ...priced(110_000), reason: "penyesuaian harga paket", approvalId: req.id }))).toBe("approval_invalid"); // another payload
    const v2 = await changePlanPrice(requester, { ...priced(100_000), reason: "penyesuaian harga paket", approvalId: req.id });
    expect(v2).toMatchObject({ version: 2, monthlyDppIdr: 100_000, trialDays: 3, graceDays: 3, ppnEnabled: false });
    expect((await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, first.id)))[0]).toMatchObject({ dppIdr: 125_000, totalIdr: 125_000, planId: first.planId }); // snapshot survives
    await voidInvoiceAsOperator(requester, { invoiceId: first.id, storeId: s.storeId, reason: "terbit ulang dengan harga baru" });
    const second = await pendingInvoice(s.storeId);
    expect([second.dppIdr, second.totalIdr, second.planId]).toEqual([100_000, 100_000, v2.id]);
    // the table is append-only for everyone, including the platform role and a superuser's UPDATE
    expect(await code(platform.execute(sql`update subscription_plan set monthly_dpp_idr = 1 where id = ${v2.id}`))).toBe("42501");
    expect(await code(platform.execute(sql`delete from subscription_plan`))).toBe("42501");
  });

  it("C-10: the page names only the request: the approved price runs, and nobody but the requester, before approval, or twice", async () => {
    const { requester, approver } = await manager();
    const r = await requestPlanPriceApproval(requester, { ...priced(87_000), reason: "penyesuaian harga uji" });
    expect(await planPriceRequest(requester)).toMatchObject({ id: r.id, step: "waiting", payload: priced(87_000) });
    expect(await code(changeApprovedPlanPrice(requester, { approvalId: r.id }))).toBe("approval_invalid");
    await decideApproval(approver, r.id, "approve");
    expect(await code(changeApprovedPlanPrice(approver, { approvalId: r.id }))).toBe("approval_invalid");
    expect(await code(changeApprovedPlanPrice(requester, { approvalId: r.id, monthlyDppIdr: 1 }))).not.toBe("allowed"); // no price can be handed in
    expect(await changeApprovedPlanPrice(requester, { approvalId: r.id })).toMatchObject({ monthlyDppIdr: 87_000 });
    expect(await code(changeApprovedPlanPrice(requester, { approvalId: r.id }))).toBe("approval_invalid");
  });

  it("an invoice at the old price cannot be created once a newer plan version is in force (the guard pins the version)", async () => {
    const s = await billingStore("toko-a");
    const { requester, approver } = await manager();
    const old = await effectivePlan(platform, new Date());
    const req = await requestPlanPriceApproval(requester, { ...priced(90_000), reason: "penyesuaian harga paket" });
    await decideApproval(approver, req.id, "approve");
    await changePlanPrice(requester, { ...priced(90_000), reason: "penyesuaian harga paket", approvalId: req.id });
    const sub = await subscriptionOf(s.storeId);
    const stale = platform.execute(sql`insert into subscription_invoice (store_id, number, period_index, period_start, period_end, plan_id, dpp_idr, total_idr, due_at, source, created_by)
      values (${s.storeId}, 'SUB-000000000ABC', 0, ${sub.billingAnchorDate}::date, (${sub.billingAnchorDate}::date + interval '1 month')::date, ${old.id}, ${old.monthlyDppIdr}, ${old.monthlyDppIdr}, now(), 'cron', 'raw')`);
    expect(await code(stale)).toBe("23514");
  });

  it("trial and grace days are adjustable (billing.manage, audited) with their bounds; they apply to stores created afterwards and to coverage that ends afterwards", async () => {
    const op = await operatorWith("billing.manage");
    expect(await code(changePlanDays(op, { trialDays: 61, graceDays: 3, reason: "terlalu panjang" }))).toBeTypeOf("string");
    expect(await code(changePlanDays(op, { trialDays: -1, graceDays: 3, reason: "terlalu pendek" }))).toBeTypeOf("string");
    const v2 = await changePlanDays(op, { trialDays: 7, graceDays: 5, reason: "kebijakan baru" });
    expect([v2.trialDays, v2.graceDays, v2.monthlyDppIdr]).toEqual([7, 5, 125_000]);
    const s = await billingStore("toko-a");
    const sub = await subscriptionOf(s.storeId);
    expect(Math.round((sub.trialEndsAt.getTime() - sub.createdAt.getTime()) / 86_400_000)).toBe(7);
  });
});

describe("PPN: off by default, the switch needs an effective vat_output policy, the rate is only ever the policy's, snapshots are never rewritten", () => {
  it("with no effective policy the switch REFUSES (and so does a database insert of a PPN-on plan); no invoice is taxed", async () => {
    const s = await billingStore("toko-a");
    const op = await operatorWith("tax.manage");
    expect((await effectivePlan(platform, new Date())).ppnEnabled).toBe(false); // default OFF
    expect(await code(setPpnSwitch(op, { enabled: true, confirmed: true, reason: "tarif belum ada" }))).toBe("ppn_no_policy");
    expect(await code(platform.execute(sql`insert into subscription_plan (plan_code, version, effective_from, monthly_dpp_idr, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, trial_days, grace_days, ppn_enabled, reason, created_by) values ('all_feature', 2, now(), 125000, 360000, 690000, 1250000, 3, 3, true, 'x', 'raw')`))).toBe("23514");
    const inv = await pendingInvoice(s.storeId);
    expect([inv.ppnEnabled, inv.ppnIdr, inv.ppnRateBps, inv.taxPolicyVersionId, inv.totalIdr]).toEqual([false, 0, null, null, 125_000]);
  });

  it("the switch needs the confirmation and a reason; a retired or future policy does not count; ON then shows DPP, PPN and total separately from the policy's rate; OFF is prospective", async () => {
    const s = await billingStore("toko-a");
    const op = await operatorWith("tax.manage");
    expect(await code(setPpnSwitch(op, { enabled: true, confirmed: false, reason: "tanpa konfirmasi" }))).toBeTypeOf("string");
    expect(await code(setPpnSwitch(op, { enabled: true, confirmed: true, reason: "x" }))).toBeTypeOf("string"); // reason too short
    await confirmedVat({ effectiveFrom: "2999-01-01" }); // not yet effective
    expect(await code(setPpnSwitch(op, { enabled: true, confirmed: true, reason: "tarif belum berlaku" }))).toBe("ppn_no_policy");
    await confirmedVat({ version: 2, rateBps: 1234, effectiveTo: "2999-01-01" });
    const on = await setPpnSwitch(op, { enabled: true, confirmed: true, reason: "pemilik memilih memungut PPN" });
    expect(on).toMatchObject({ ppnEnabled: true, version: 2 });
    // the existing pending invoice (issued while OFF) keeps its snapshot; a re-issued one is taxed from the policy only
    const before = await pendingInvoice(s.storeId);
    expect(before.ppnEnabled).toBe(true); // created after the switch
    const taxed = before;
    expect(taxed.ppnRateBps).toBe(1234);
    expect(taxed.taxTypeCode).toBe("vat_output");
    expect(taxed.taxCategoryCode).toBe("subscription");
    expect([taxed.dppIdr, taxed.ppnIdr, taxed.totalIdr]).toEqual([125_000, 15_425, 140_425]); // 125000 * 1234 / 10000 = 15425 exactly
    const off = await setPpnSwitch(op, { enabled: false, confirmed: true, reason: "pemilik berhenti memungut PPN" });
    expect(off.ppnEnabled).toBe(false);
    expect((await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, taxed.id)))[0]).toMatchObject({ ppnEnabled: true, ppnIdr: 15_425, totalIdr: 140_425 }); // issued invoices are never rewritten
    expect(await code(platform.execute(sql`update subscription_invoice set ppn_idr = 0, total_idr = dpp_idr where id = ${taxed.id}`))).toBe("23514");
    expect(await code(setPpnSwitch(op, { enabled: false, confirmed: true, reason: "sudah mati" }))).toBe("unchanged");
  });

  it("the rate is read from the policy at invoice time: a new policy version changes the next invoice, never an issued one; with the policy gone (retired) invoice creation refuses instead of guessing", async () => {
    const s = await billingStore("toko-a");
    const op = await operatorWith("tax.manage", "billing.manage");
    const p1 = await confirmedVat({ version: 1, rateBps: 700, effectiveTo: "2999-01-01" });
    await setPpnSwitch(op, { enabled: true, confirmed: true, reason: "pemilik memilih memungut PPN" });
    const first = await pendingInvoice(s.storeId, 0);
    expect([first.ppnRateBps, first.ppnIdr, first.taxPolicyVersionId]).toEqual([700, 8_750, p1.id]);
    await platform.update(taxPolicyVersion).set({ status: "retired" }).where(eq(taxPolicyVersion.id, p1.id));
    // T-197: the next period is invoiced once this one is covered, never beside an unpaid one
    await setSubscription(s.storeId, { currentPeriodStart: new Date(), currentPeriodEnd: jakartaMidnight(first.periodEnd) });
    await expect(ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "operator", actor: "op", periodIndex: 1, now: new Date(Date.now() + 32 * 86_400_000) })).rejects.toBeInstanceOf(TaxRefusal);
    expect(await invoicesOf(s.storeId)).toHaveLength(1); // nothing untaxed or guessed was created
    const cycle = await runBillingCycle(platform, { now: new Date(Date.now() + 32 * 86_400_000) });
    expect(cycle.errors.some((e) => e.error.startsWith("tax:"))).toBe(true); // surfaced, not swallowed
    const p2 = await confirmedVat({ version: 2, rateBps: 900 });
    const second = await pendingInvoice(s.storeId, 1);
    expect([second.ppnRateBps, second.ppnIdr, second.taxPolicyVersionId]).toEqual([900, 11_250, p2.id]);
    expect((await platform.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, first.id)))[0]!.ppnRateBps).toBe(700);
  });

  it("the TypeScript tax engine and the database guard agree for every rounding and a fractional base (a mismatch would refuse the insert)", async () => {
    const cases: { rounding: "floor" | "half_up" | "ceil"; baseFractionBps: number; rateBps: number; ppn: number }[] = [
      // dpp 125000: base = 125000 * 9001 / 10000 = 112512.5 ; tax = base * 1234 / 10000
      { rounding: "floor", baseFractionBps: 9001, rateBps: 1234, ppn: Math.floor((112_512 * 1234) / 10_000) },
      { rounding: "half_up", baseFractionBps: 9001, rateBps: 1234, ppn: Math.floor((112_513 * 1234) / 10_000 + 0.5) },
      { rounding: "ceil", baseFractionBps: 9001, rateBps: 1234, ppn: Math.ceil((112_513 * 1234) / 10_000) },
      { rounding: "half_up", baseFractionBps: 10_000, rateBps: 1, ppn: 13 }, // 12.5 rounds half up
      { rounding: "floor", baseFractionBps: 10_000, rateBps: 1, ppn: 12 },
    ];
    for (const [i, c] of cases.entries()) {
      await resetBilling(); // plan v1 (PPN off) and no policies
      await confirmedVat({ version: 1, rateBps: c.rateBps, baseFractionBps: c.baseFractionBps, rounding: c.rounding });
      await admin.execute(sql`insert into subscription_plan (plan_code, version, effective_from, monthly_dpp_idr, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, trial_days, grace_days, ppn_enabled, reason, created_by) values ('all_feature', 2, now(), 125000, 360000, 690000, 1250000, 3, 3, true, 'fixture', 'system:test')`);
      const s = await billingStore(`toko-${i}`);
      const inv = await pendingInvoice(s.storeId);
      expect([c.rounding, c.baseFractionBps, c.rateBps, inv.ppnIdr]).toEqual([c.rounding, c.baseFractionBps, c.rateBps, c.ppn]);
      expect(inv.totalIdr).toBe(125_000 + c.ppn);
      // and the database refuses an amount that is one rupiah off
      const sub = await subscriptionOf(s.storeId);
      const off = platform.execute(sql`insert into subscription_invoice (store_id, number, period_index, period_start, period_end, plan_id, dpp_idr, ppn_enabled, ppn_rate_bps, tax_policy_version_id, tax_type_code, tax_category_code, ppn_idr, total_idr, due_at, source, created_by)
        values (${s.storeId}, 'SUB-000000000ABD', 1, (${sub.billingAnchorDate}::date + interval '1 month')::date, (${sub.billingAnchorDate}::date + interval '2 month')::date, ${inv.planId}, 125000, true, ${c.rateBps}, ${inv.taxPolicyVersionId}, 'vat_output', 'subscription', ${c.ppn + 1}, ${125_000 + c.ppn + 1}, now(), 'cron', 'raw')`);
      expect(await code(off)).toBe("23514");
    }
  });
});

describe("controls and the overview", () => {
  it("the post-restore freeze stops the cycle before it reads any store; dunning is off until switched on; both are billing.manage and audited", async () => {
    const s = await billingStore("toko-a");
    const op = await operatorWith("billing.manage");
    expect(await code(setBillingControls(op, { jobsFrozen: true, reason: "x" }))).toBeTypeOf("string"); // reason required
    const row = await setBillingControls(op, { jobsFrozen: true, reason: "pemulihan basis data dari cadangan" });
    expect(row).toMatchObject({ jobsFrozen: true, dunningEnabled: false, changedBy: op.userId });
    expect(await runBillingCycle(platform)).toMatchObject({ frozen: true, stores: 0, invoicesCreated: 0 });
    expect(await invoicesOf(s.storeId)).toHaveLength(0);
    await setBillingControls(op, { jobsFrozen: false, reason: "pemulihan selesai diperiksa" });
    expect(await runBillingCycle(platform)).toMatchObject({ frozen: false, stores: 1, invoicesCreated: 1 });
    expect((await platform.execute(sql`select count(*)::int as n from audit_log where action = 'billing.controls'`))[0]!.n).toBe(2);
  });

  it("C-09, C-10: one search finds a store, the counts follow it; the terms on offer are those the creator accepts, with their price and end", async () => {
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await setSubscription(b.storeId, { trialEndsAt: new Date(Date.now() - 86_400_000) });
    const op = await operatorWith("billing.read", "billing.manage");
    const found = await billingStores(op, { q: "toko-b" });
    expect([found.stores.map((s) => s.storeId), found.total, found.counts.all, found.counts.past_due]).toEqual([[b.storeId], 1, 1, 1]);
    expect((await billingStores(op, { state: "trial" })).stores.map((s) => s.storeId)).toEqual([a.storeId]);
    const pages = await Promise.all([1, 2].map((page) => billingStores(op, { sort: "id", page, size: 1 })));
    expect(pages.flatMap((p) => p.stores.map((s) => s.storeId))).toEqual([a.storeId, b.storeId]);
    const next = await operatorNextInvoice(op, b.storeId);
    if (next.kind !== "open") throw new Error("expected an open period");
    expect([next.pending, next.term]).toEqual([null, 1]);
    for (const offer of next.offers) {
      const made = await createInvoiceAsOperator(op, { storeId: b.storeId, termMonths: offer.termMonths, reason: "tagihan uji manual" });
      expect(made).toMatchObject({ kind: "invoice", invoice: { totalIdr: offer.totalIdr, periodStart: next.start, periodEnd: offer.end } });
      expect(await operatorNextInvoice(op, b.storeId)).toMatchObject({ kind: "open", term: offer.termMonths, pending: { termMonths: offer.termMonths } });
    }
  });

  it("the overview lists each store's derived state, plan versions and controls for a billing.read operator", async () => {
    await billingStore("toko-a");
    await billingStore("toko-b");
    const reader = await operatorWith("billing.read");
    const o = await billingOverview(reader);
    const list = await billingStores(reader, { sort: "id" });
    expect(list.stores.map((r) => [r.slug, r.state])).toEqual([["toko-a", "trial"], ["toko-b", "trial"]]);
    expect(o.plan).toMatchObject({ monthlyDppIdr: 125_000, trialDays: 3, graceDays: 3, ppnEnabled: false });
    expect(o.controls).toMatchObject({ jobsFrozen: false, dunningEnabled: false });
  });
});
