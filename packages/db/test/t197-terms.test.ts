import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addMonthsClamped, nextPeriod, periodBounds, jakartaMidnight, DAY_MS } from "../src/billing/period.ts";
import { termOffers, planPrice } from "../src/billing/plan.ts";
import { chooseTerm, paySubscription } from "../src/billing/attempts.ts";
import { trialSchedule } from "../src/billing/period.ts";
import { changeApprovedPlanPrice, changePlanPrice, compState, createInvoiceAsOperator, grantApprovedComp, markApprovedInvoicePaid, operatorNextInvoice, requestCompApproval, requestMarkPaidApproval, requestPlanPriceApproval, setPpnSwitch } from "../src/billing/console.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { ensureSubscriptionInvoice, getInvoice, nextInvoice } from "../src/billing/invoices.ts";
import { requestTransferAccount, setApprovedTransferAccount, transferAccount, transferAccountRequest } from "../src/billing/transfer-account.ts";
import { subscriptionInvoice, subscriptionPlan } from "../src/billing/schema-billing.ts";
import { taxPolicyVersion } from "../src/tax/schema-tax.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { subscriptionFigures } from "../src/ops/console-figures.ts";
import { listStores } from "../src/platform/platform.ts";
import { admin, db, platform } from "./helpers.ts";
import { approved, billingStore, billingTestSetup, confirmedVat, eventsOf, invoicesOf, operatorWith, providersOf, setSubscription, subscriptionOf } from "./t50-fixtures.ts";

// T-197: the four terms and their prices, PPN on top, coverage of N months, one live invoice per period, another term, the account to transfer to.
billingTestSetup();
const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string; cause?: { code?: string }; message?: string }) => e.code ?? e.cause?.code ?? e.message);
const team = async () => ({ op: await operatorWith("billing.read", "billing.manage", "dashboard.read", "tax.manage"), second: await operatorWith("billing.manage") });
const pay = async (t: Awaited<ReturnType<typeof team>>, storeId: number, invoiceId: string) => {
  const r = await requestMarkPaidApproval(t.op, { invoiceId, storeId, evidence: `mutasi bank ${invoiceId}`, transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
  await decideApproval(t.second, r.id, "approve");
  return markApprovedInvoicePaid(t.op, { invoiceId, approvalId: r.id });
};
const prices = { monthlyDppIdr: 125_000, dpp3mIdr: 360_000, dpp6mIdr: 690_000, dpp12mIdr: 1_250_000 };

describe("the prices of the owner's decision", () => {
  /** The last two statements of migration 0054, as they are: other tests truncate what the migration itself wrote. */
  const decide = async () => {
    const statements = readFileSync(new URL("../drizzle/0054_t197_t198_terms_vip.sql", import.meta.url), "utf8").split("--> statement-breakpoint").filter((x) => x.includes("Keputusan pemilik 2026-12-25"));
    expect(statements).toHaveLength(2);
    for (const text of statements) await admin.execute(sql.raw(text));
  };

  it("migration 0054 writes them: the four prices before PPN, PPN on at 11% as the owner's decision, trial 14 days and grace 3 days; the seller pays 138.750 / 399.600 / 765.900 / 1.387.500 and each offer states what is saved", async () => {
    await decide();
    const [plan] = await platform.select().from(subscriptionPlan).orderBy(sql`version desc`).limit(1);
    expect(plan).toMatchObject({ ...prices, ppnEnabled: true, trialDays: 14, graceDays: 3, version: 2 });
    expect(await platform.select().from(taxPolicyVersion)).toMatchObject([{ taxTypeCode: "vat_output", categoryCode: "subscription", status: "confirmed", confirmationBasis: "owner_decision", confirmedBy: "system:migration", brackets: [{ up_to_idr: null, rate_bps: 1100 }] }]);
    expect(await termOffers(platform, new Date())).toEqual([
      { termMonths: 1, dppIdr: 125_000, perMonthIdr: 125_000, ppnIdr: 13_750, totalIdr: 138_750, savedIdr: 0 },
      { termMonths: 3, dppIdr: 360_000, perMonthIdr: 120_000, ppnIdr: 39_600, totalIdr: 399_600, savedIdr: 15_000 },
      { termMonths: 6, dppIdr: 690_000, perMonthIdr: 115_000, ppnIdr: 75_900, totalIdr: 765_900, savedIdr: 60_000 },
      { termMonths: 12, dppIdr: 1_250_000, perMonthIdr: 104_167, ppnIdr: 137_500, totalIdr: 1_387_500, savedIdr: 250_000 },
    ]);
    for (const [i, [term, total]] of ([[1, 138_750], [3, 399_600], [6, 765_900], [12, 1_387_500]] as const).entries()) {
      const s = await billingStore(`toko-${i}`);
      const sub = await subscriptionOf(s.storeId);
      expect(sub.trialEndsAt).toEqual(trialSchedule(sub.createdAt, 14).trialEndsAt);
      const invoice = await chooseTerm(await s.sellerAt(), { termMonths: term }); // on the first day of the trial already
      expect(invoice).toMatchObject({ termMonths: term, periodIndex: 0, dppIdr: total - invoice.ppnIdr, totalIdr: total, ppnRateBps: 1100, ppnEnabled: true });
      expect(invoice.periodEnd).toBe(periodBounds((await subscriptionOf(s.storeId)).billingAnchorDate, 0, term).end);
    }
  });

  it("the switch off and on again changes later invoices only", async () => {
    const op = await operatorWith("tax.manage");
    await confirmedVat({ rateBps: 1100 });
    await setPpnSwitch(op, { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const [a, b, c] = [await billingStore("toko-a"), await billingStore("toko-b"), await billingStore("toko-c")];
    const taxed = await chooseTerm(await a.sellerAt(), { termMonths: 3 });
    await setPpnSwitch(op, { enabled: false, confirmed: true, reason: "berhenti memungut" });
    expect(await chooseTerm(await b.sellerAt(), { termMonths: 3 })).toMatchObject({ ppnIdr: 0, totalIdr: 360_000, ppnEnabled: false });
    await setPpnSwitch(op, { enabled: true, confirmed: true, reason: "memungut lagi" });
    expect(await chooseTerm(await c.sellerAt(), { termMonths: 3 })).toMatchObject({ ppnIdr: 39_600, totalIdr: 399_600 });
    expect((await invoicesOf(a.storeId))[0]).toEqual(taxed);
  });

  it("a price change covers all four terms with a second person, and a term that costs more per month than a shorter one is refused by the service and by the database", async () => {
    const { op, second } = await team();
    const next = { monthlyDppIdr: 120_000, dpp3mIdr: 345_000, dpp6mIdr: 660_000, dpp12mIdr: 1_200_000 };
    const s = await billingStore("toko-a");
    const issued = await chooseTerm(await s.sellerAt(), { termMonths: 12 });
    for (const bad of [{ dpp3mIdr: 360_100 }, { dpp6mIdr: 690_100 }, { dpp12mIdr: 1_320_100 }]) expect([bad, await code(requestPlanPriceApproval(op, { ...next, ...bad, reason: "harga baru" }))]).toEqual([bad, "term_dearer"]);
    const { id } = await requestPlanPriceApproval(op, { ...next, reason: "harga baru" });
    expect(await code(changeApprovedPlanPrice(op, { approvalId: id }))).toBe("approval_invalid");
    await decideApproval(second, id, "approve");
    expect(await changeApprovedPlanPrice(op, { approvalId: id })).toMatchObject({ ...next, version: 2 });
    expect((await invoicesOf(s.storeId))[0]).toEqual(issued); // a snapshot
    const row = (m3: number) => admin.insert(subscriptionPlan).values({ planCode: "all_feature", version: 9, effectiveFrom: new Date(), ...prices, dpp3mIdr: m3, trialDays: 3, graceDays: 3, ppnEnabled: false, reason: "langsung", createdBy: "x" });
    expect(await code(row(375_001))).toBe("23514");
    // an approval for other amounts than the ones run
    const other = await approved(op, second, { actionKey: "billing.plan_price", targetKind: "plan", targetId: "all_feature", payload: { ...next, startsOn: null, replacesStart: null } });
    expect(await code(changePlanPrice(op, { ...next, dpp3mIdr: 340_000, reason: "harga lain", approvalId: other }))).toBe("approval_invalid");
  });
});

describe("an invoice of N months covers exactly N billing periods, and no period has two live invoices", () => {
  it("runs from the first period not yet covered, counted from the anchor, so a month end never drifts; the next one starts where it ends", async () => {
    expect(periodBounds("2026-10-31", 1, 3)).toEqual({ start: "2026-11-30", end: "2027-02-28" });
    expect(periodBounds("2026-10-31", 4, 1)).toEqual({ start: "2027-02-28", end: "2027-03-31" });
    const at = new Date("2026-11-02T00:00:00Z");
    expect(nextPeriod("2026-10-31", null, at, 3 * DAY_MS)).toMatchObject({ index: 0, due: true });
    expect(nextPeriod("2026-10-31", jakartaMidnight("2027-01-31"), at, 3 * DAY_MS)).toMatchObject({ index: 3, due: false, opensAt: jakartaMidnight("2027-01-28") });
    const t = await team();
    const s = await billingStore("toko-a");
    const first = await chooseTerm(await s.sellerAt(), { termMonths: 6 });
    await pay(t, s.storeId, first.id);
    const sub = await subscriptionOf(s.storeId);
    expect(sub.currentPeriodEnd).toEqual(jakartaMidnight(first.periodEnd)); // all six at once
    expect(await code(chooseTerm(await s.sellerAt(), { termMonths: 1 }))).toBe("already_covered");
    const soon = new Date(sub.currentPeriodEnd!.getTime() - DAY_MS);
    await runBillingCycle(platform, { now: soon });
    const [, second] = await invoicesOf(s.storeId);
    expect(second).toMatchObject({ periodIndex: 6, periodStart: first.periodEnd, termMonths: 6, dppIdr: 690_000 }); // renewed with the term of the last paid invoice
  });

  it("the period formula is the database's for every anchor day of a leap year, five years on", async () => {
    const rows = await admin.execute<{ anchor: string; k: number; at: string }>(sql`select a::date::text as anchor, k, (a::date + k * interval '1 month')::date::text as at from generate_series('2028-01-01'::date, '2028-12-31'::date, interval '1 day') a, generate_series(0, 60) k`);
    expect(rows).toHaveLength(366 * 61);
    expect(rows.filter((r) => addMonthsClamped(r.anchor, r.k) !== r.at)).toEqual([]);
  });

  it("the cron makes a first invoice of one month", async () => {
    const s = await billingStore("toko-a");
    await runBillingCycle(platform);
    expect(await invoicesOf(s.storeId)).toMatchObject([{ termMonths: 1, dppIdr: 125_000, source: "cron" }]);
  });

  it("the database refuses a second live invoice on any covered period, a wrong number of months and a price that is not the plan's", async () => {
    const s = await billingStore("toko-a");
    const three = await chooseTerm(await s.sellerAt(), { termMonths: 3 });
    const { billingAnchorDate: anchor } = await subscriptionOf(s.storeId);
    const raw = (n: number, over: Partial<typeof subscriptionInvoice.$inferInsert>) => {
      const { id: _id, ...rest } = three;
      return platform.insert(subscriptionInvoice).values({ ...rest, number: `BKL-SUB-2026${n}TESTTEST`.slice(0, 20), ...over });
    };
    const two = periodBounds(anchor, 2, 1);
    const four = periodBounds(anchor, 3, 1);
    const number = three.number.slice(0, -1);
    const last = three.number.at(-1) === "A" ? "B" : "A";
    expect(await code(raw(1, { number: number + last, periodIndex: 2, termMonths: 1, periodStart: two.start, periodEnd: two.end, dppIdr: 125_000, totalIdr: 125_000, dueAt: jakartaMidnight(two.start) }))).toBe("23P01");
    expect(await code(raw(2, { number: number + last, periodIndex: 3, termMonths: 3, periodStart: four.start, periodEnd: four.end, dueAt: jakartaMidnight(four.start) }))).toBe("23514"); // one month of dates at the price of three
    expect(await code(raw(3, { number: number + last, periodIndex: 3, termMonths: 12, periodStart: four.start, periodEnd: periodBounds(anchor, 3, 12).end, dueAt: jakartaMidnight(four.start), dppIdr: 360_000 }))).toBe("23514"); // a year at the price of three months
    expect(await code(raw(4, { number: number + last, periodIndex: 3, termMonths: 2, periodStart: four.start, periodEnd: periodBounds(anchor, 3, 2).end, dueAt: jakartaMidnight(four.start) }))).toBe("23514"); // no such term
  });

  it("a call that ends without an invoice of the new term leaves the unpaid one standing", async () => {
    const s = await billingStore("toko-a");
    const first = await ensureSubscriptionInvoice(admin, { storeId: s.storeId, source: "seller", actor: "u", early: true, termMonths: 1 });
    if (first.kind !== "invoice") throw new Error(first.kind);
    await setSubscription(s.storeId, { currentPeriodStart: new Date(), currentPeriodEnd: jakartaMidnight(first.invoice.periodEnd) });
    expect((await ensureSubscriptionInvoice(admin, { storeId: s.storeId, source: "operator", actor: "u", periodIndex: 0, termMonths: 3 })).kind).toBe("covered");
    expect((await getInvoice(admin, s.storeId, first.invoice.id))!.status).toBe("pending");
  });

  it("concurrent creators with different terms leave one live invoice", async () => {
    const s = await billingStore("toko-a");
    const scope = await s.sellerAt();
    const results = await Promise.allSettled([chooseTerm(scope, { termMonths: 12 }), chooseTerm(scope, { termMonths: 3 }), ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "cron" }), chooseTerm(scope, { termMonths: 6 })]);
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect((await invoicesOf(s.storeId)).filter((i) => i.status === "pending")).toHaveLength(1);
  });

  it("an unpaid invoice of twelve months ends with its first period: void, nothing billed backwards, and the running period is offered again", async () => {
    const s = await billingStore("toko-a");
    const year = await chooseTerm(await s.sellerAt(), { termMonths: 12 });
    const { billingAnchorDate: anchor } = await subscriptionOf(s.storeId);
    const later = new Date(jakartaMidnight(periodBounds(anchor, 1).start).getTime() + DAY_MS);
    await runBillingCycle(platform, { now: later });
    expect(await invoicesOf(s.storeId)).toMatchObject([{ id: year.id, status: "void", voidReason: "lapsed" }, { periodIndex: 1, termMonths: 1, status: "pending" }]);
  });

  it("before the cron closes it, a lapsed invoice of twelve months cannot be paid any more and does not stand in the way of the running period", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    const year = await chooseTerm(await s.sellerAt(), { termMonths: 12 });
    await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - 40 * DAY_MS) }); // its first period is over, the second runs
    const transfer = { invoiceId: year.id, storeId: s.storeId, evidence: "mutasi bank", transferDate: "2026-10-28", reason: "dibayar lewat transfer" };
    expect(await code(requestMarkPaidApproval(t.op, transfer))).toBe("period_lapsed");
    expect(await code(paySubscription(await s.sellerAt(), { channel: "VABCA", invoiceId: year.id }, providersOf(new FakeAutoLaris())))).toBe("period_lapsed");
    expect(await ensureSubscriptionInvoice(db, { storeId: s.storeId, source: "seller", actor: s.ownerId })).toMatchObject({ kind: "invoice", created: true, invoice: { periodIndex: 1, termMonths: 1 } });
    expect(await invoicesOf(s.storeId)).toMatchObject([{ id: year.id, status: "void", voidReason: "lapsed" }, { status: "pending" }]);
  });

  it("payers at the same moment over a lapsed invoice of twelve months all get the one new invoice, none a deadlock", async () => {
    for (const slug of ["toko-a", "toko-b", "toko-c"]) {
      const s = await billingStore(slug);
      await chooseTerm(await s.sellerAt(), { termMonths: 12 });
      await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - 40 * DAY_MS) });
      const scope = await s.sellerAt();
      const paid = await Promise.all([1, 2, 3, 4].map(() => paySubscription(scope, { channel: "VABCA" }, providersOf(new FakeAutoLaris()))));
      expect(new Set(paid.map((p) => p.attempt.id)).size).toBe(1);
      expect(await invoicesOf(s.storeId)).toMatchObject([{ status: "void", voidReason: "lapsed" }, { status: "pending", periodIndex: 1 }]);
    }
  });

  it("sellers who pay while the cron creates the same first invoice all get one instruction, none a deadlock", async () => {
    for (let round = 0; round < 12; round++) {
      const s = await billingStore(`toko-${round}`);
      const scope = await s.sellerAt();
      const pay = async (n: number) => {
        await new Promise((go) => setTimeout(go, n * 4)); // some find the invoice, some create it
        return paySubscription(scope, { channel: "VABCA" }, providersOf(new FakeAutoLaris()));
      };
      const [cron, ...paid] = await Promise.all([ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "cron" }), ...[0, 1, 2, 3, 4].map(pay)]);
      expect(cron.kind).toBe("invoice");
      expect(new Set(paid.map((p) => p.attempt.id)).size).toBe(1);
      expect(await invoicesOf(s.storeId)).toHaveLength(1);
    }
  });

  it("a comp never voids an invoice whose transfer is recorded and waits: the year is booked, not swapped for a free month", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    const year = await chooseTerm(await s.sellerAt(), { termMonths: 12 });
    const comp = await requestCompApproval(t.op, { storeId: s.storeId, periodIndex: 0, requestKey: "comp-test-0", reason: "bonus toko" });
    await decideApproval(t.second, comp.id, "approve");
    const transfer = await requestMarkPaidApproval(t.op, { invoiceId: year.id, storeId: s.storeId, evidence: "mutasi bank", transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
    expect(await code(grantApprovedComp(t.op, { storeId: s.storeId, approvalId: comp.id }))).toBe("approval_open");
    await decideApproval(t.second, transfer.id, "approve");
    expect(await code(grantApprovedComp(t.op, { storeId: s.storeId, approvalId: comp.id }))).toBe("approval_open");
    await markApprovedInvoicePaid(t.op, { invoiceId: year.id, approvalId: transfer.id });
    expect(await invoicesOf(s.storeId)).toMatchObject([{ id: year.id, status: "paid", termMonths: 12 }]);
  });

  it("a comp is refused for a period a longer invoice already covers", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await pay(t, s.storeId, (await chooseTerm(await s.sellerAt(), { termMonths: 3 })).id);
    const { id } = await requestCompApproval(t.op, { storeId: s.storeId, periodIndex: 2, requestKey: "comp-test-2", reason: "bonus toko" });
    await decideApproval(t.second, id, "approve");
    expect(await code(grantApprovedComp(t.op, { storeId: s.storeId, approvalId: id }))).toBe("already_paid");
    expect((await compState(t.op, s.storeId)).next.periodIndex).toBe(3);
  });
});

describe("another term replaces the unpaid invoice, once, and never under a payment", () => {
  it("void with its reason and a new one in one transaction; the same term again changes nothing; only the owner chooses", async () => {
    const s = await billingStore("toko-a");
    const scope = await s.sellerAt();
    const month = await chooseTerm(scope, { termMonths: 1 });
    const year = await chooseTerm(scope, { termMonths: 12 });
    expect(await chooseTerm(scope, { termMonths: 12 })).toEqual(year);
    expect(await invoicesOf(s.storeId)).toMatchObject([{ id: month.id, status: "void", voidReason: "term_changed" }, { id: year.id, status: "pending", termMonths: 12 }]);
    expect(await eventsOf(s.storeId, "invoice_voided")).toHaveLength(1);
    expect(await code(chooseTerm(scope, { termMonths: 2 }))).toBe("term_invalid");
    expect(await code(chooseTerm({ ...scope, role: "staff" } as never, { termMonths: 1 }))).not.toBe("allowed");
    expect(await nextInvoice(db, s.storeId)).toMatchObject({ kind: "open", start: year.periodStart, pending: { id: year.id }, offers: [{ termMonths: 1 }, { termMonths: 3 }, { termMonths: 6 }, { termMonths: 12, end: year.periodEnd }] });
  });

  it("the term of the unpaid invoice is offered at what that invoice says, also after PPN or the price changed; the other terms at today's price", async () => {
    const op = await operatorWith("tax.manage");
    await confirmedVat({ rateBps: 1100 });
    await setPpnSwitch(op, { enabled: true, confirmed: true, reason: "keputusan pemilik" });
    const s = await billingStore("toko-a");
    const invoice = await chooseTerm(await s.sellerAt(), { termMonths: 3 });
    await setPpnSwitch(op, { enabled: false, confirmed: true, reason: "berhenti memungut" });
    expect(await nextInvoice(db, s.storeId)).toMatchObject({ kind: "open", offers: [{ totalIdr: 125_000 }, { dppIdr: 360_000, ppnIdr: 39_600, totalIdr: 399_600, savedIdr: 15_000 }, { totalIdr: 690_000 }, { totalIdr: 1_250_000 }] });
    expect(await chooseTerm(await s.sellerAt(), { termMonths: 3 })).toEqual(invoice); // what was offered is what stands
    expect((await chooseTerm(await s.sellerAt(), { termMonths: 6 })).totalIdr).toBe(690_000);
  });

  it("refused while an online attempt can still be paid, and while a transfer waits for its second person or its run", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const online = await a.sellerAt();
    const first = await chooseTerm(online, { termMonths: 1 });
    await paySubscription(online, { channel: "VABCA", invoiceId: first.id }, providersOf(new FakeAutoLaris()));
    expect(await code(chooseTerm(online, { termMonths: 12 }))).toBe("attempt_live");
    expect((await invoicesOf(a.storeId)).map((i) => i.status)).toEqual(["pending"]);

    const invoice = await chooseTerm(await b.sellerAt(), { termMonths: 1 });
    const r = await requestMarkPaidApproval(t.op, { invoiceId: invoice.id, storeId: b.storeId, evidence: "mutasi bank", transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
    expect(await code(chooseTerm(await b.sellerAt(), { termMonths: 12 }))).toBe("approval_open");
    expect(await code(createInvoiceAsOperator(t.op, { storeId: b.storeId, termMonths: 12, reason: "diminta penjual" }))).toBe("approval_open");
    await decideApproval(t.second, r.id, "approve");
    expect(await code(chooseTerm(await b.sellerAt(), { termMonths: 12 }))).toBe("approval_open");
    await markApprovedInvoicePaid(t.op, { invoiceId: invoice.id, approvalId: r.id });
    expect((await invoicesOf(b.storeId)).map((i) => i.status)).toEqual(["paid"]);
  });

  it("a seller cannot void an invoice of its own except by choosing a term, and never one of another store", async () => {
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await chooseTerm(await a.sellerAt(), { termMonths: 1 });
    const { withStore } = await import("../src/platform/tenant.ts");
    for (const reason of ["vip", "trial_extended", "operator"]) expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`select subscription_void_pending(${reason}, 'penjual', null)`)))).not.toBe("allowed");
    await withStore(db, b.storeId, (tx) => tx.execute(sql`select subscription_void_pending('term_changed', 'penjual', null)`));
    expect((await invoicesOf(a.storeId)).map((i) => i.status)).toEqual(["pending"]);
  });

  it("the console makes an invoice of any term for the next period", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await createInvoiceAsOperator(t.op, { storeId: s.storeId, termMonths: 6, reason: "diminta penjual" });
    expect(await invoicesOf(s.storeId)).toMatchObject([{ termMonths: 6, dppIdr: planPrice(prices, 6), source: "operator" }]);
    expect(await operatorNextInvoice(t.op, s.storeId)).toMatchObject({ kind: "open", pending: { termMonths: 6 } });
  });
});

describe("money figures", () => {
  it("the monthly income counts the monthly share of a longer invoice, what was received counts the whole", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    for (const [s, term] of [[a, 12], [b, 1]] as const) {
      await setSubscription(s.storeId, { trialEndsAt: new Date(Date.now() - 60_000) }); // the trial is over, the paid time runs
      const invoice = await chooseTerm(await s.sellerAt(), { termMonths: term });
      await pay(t, s.storeId, invoice.id);
    }
    const f = await subscriptionFigures(t.op);
    expect(f).toMatchObject({ paying: 2, recurringIdr: Math.round(1_250_000 / 12) + 125_000, received: { count: 2, dppIdr: 1_375_000 } });
  });

  it("a store that paid ahead in its trial is a paying store, and one with two paid periods counts one month of the running one (T-218)", async () => {
    const t = { ...(await team()), op: await operatorWith("billing.read", "billing.manage", "tenants.read") };
    const [ahead, twice] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await setSubscription(ahead.storeId, { trialEndsAt: new Date(Date.now() + 10 * DAY_MS) });
    await pay(t, ahead.storeId, (await chooseTerm(await ahead.sellerAt(), { termMonths: 12 })).id);
    expect(await subscriptionFigures(t.op)).toMatchObject({ paying: 1, recurringIdr: Math.round(planPrice(prices, 12) / 12) });
    await setSubscription(twice.storeId, { trialEndsAt: new Date(Date.now() - 60_000) });
    await pay(t, twice.storeId, (await chooseTerm(await twice.sellerAt(), { termMonths: 1 })).id);
    const end = (await subscriptionOf(twice.storeId)).currentPeriodEnd!;
    const next = await ensureSubscriptionInvoice(platform, { storeId: twice.storeId, source: "cron", actor: "system:billing", termMonths: 3, now: new Date(end.getTime() - DAY_MS) });
    if (next.kind !== "invoice") throw new Error(next.kind);
    await pay(t, twice.storeId, next.invoice.id);
    expect(await subscriptionFigures(t.op)).toMatchObject({ paying: 2, recurringIdr: Math.round(planPrice(prices, 12) / 12) + planPrice(prices, 1) });
    expect((await listStores(t.op, { group: "paying" })).stores.map((s) => s.id).sort()).toEqual([ahead.storeId, twice.storeId].sort());
  });
});

describe("the account to transfer to", () => {
  const account = { bank: "BCA", bankAccountNumber: "1234567890", bankAccountHolder: "CV Contoh" };
  it("starts empty; it is set with billing.manage and a second person, exactly as approved, and a version is never edited; a seller reads the account only", async () => {
    const { op, second } = await team();
    expect(await transferAccount(db)).toBeNull();
    expect(await code(requestTransferAccount(await operatorWith("billing.read"), { ...account, reason: "rekening langganan" }))).not.toBe("allowed");
    expect(await code(requestTransferAccount(op, { ...account, bankAccountNumber: "12-34", reason: "rekening langganan" }))).not.toBe("allowed");
    const { id } = await requestTransferAccount(op, { ...account, reason: "rekening langganan" });
    expect(await transferAccountRequest(op)).toMatchObject({ id, payload: account });
    expect(await code(setApprovedTransferAccount(op, { approvalId: id }))).toBe("approval_invalid");
    expect(await code(decideApproval(op, id, "approve"))).not.toBe("allowed"); // never the one who asked
    await decideApproval(second, id, "approve");
    expect(await setApprovedTransferAccount(op, { approvalId: id })).toEqual({ bank: "BCA", accountNumber: "1234567890", holder: "CV Contoh" });
    expect(await code(setApprovedTransferAccount(op, { approvalId: id }))).not.toBe("allowed"); // used once
    expect(await transferAccount(db)).toEqual({ bank: "BCA", accountNumber: "1234567890", holder: "CV Contoh" });
    expect(await code(platform.execute(sql`update billing_transfer_account set account_number = '999999'`))).not.toBe("allowed");
    expect(await code(admin.execute(sql`update billing_transfer_account set account_number = '999999'`))).not.toBe("allowed");
    expect(await code(db.execute(sql`select created_by from billing_transfer_account`))).toBe("42501");
    expect(await code(db.execute(sql`insert into billing_transfer_account (bank, account_number, holder, reason, created_by) values ('BCA', '99999999', 'Lain', 'coba-coba', 'x')`))).toBe("42501");
  });
});
