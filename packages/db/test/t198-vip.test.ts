import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { chooseTerm, paySubscription } from "../src/billing/attempts.ts";
import { billingStores, compState, createInvoiceAsOperator, grantApprovedComp, markApprovedInvoicePaid, requestCompApproval, requestMarkPaidApproval, requestNextComp } from "../src/billing/console.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { ensureSubscriptionInvoice, nextInvoice } from "../src/billing/invoices.ts";
import { DAY_MS, jakartaDate, jakartaMidnight, periodBounds, vipResume } from "../src/billing/period.ts";
import { storeSubscription, storeVip, subscriptionInvoice } from "../src/billing/schema-billing.ts";
import { endVip, extendTrial, grantApprovedVip, requestVip, vipState } from "../src/billing/vip.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { subscriptionFigures } from "../src/ops/console-figures.ts";
import { FakeAutoLaris } from "../src/payments/fake.ts";
import { withStore } from "../src/platform/tenant.ts";
import { listStores } from "../src/platform/platform.ts";
import { sellerContext } from "../src/platform/scoped.ts";
import { admin, db, platform } from "./helpers.ts";
import { billingStore, billingTestSetup, eventsOf, invoicesOf, operatorWith, providersOf, sellerAs, setSubscription, subscriptionOf } from "./t50-fixtures.ts";

// T-198: a store free of charge ("VIP"), and a longer trial for one store.
billingTestSetup();
const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string; cause?: { code?: string }; message?: string }) => e.code ?? e.cause?.code ?? e.message);
const later = (days: number) => new Date(Date.now() + days * DAY_MS);
const day = (days: number) => jakartaDate(later(days));
const team = async () => ({ op: await operatorWith("billing.read", "billing.manage", "tenants.read", "tenants.manage", "dashboard.read"), second: await operatorWith("billing.manage") });
type Team = Awaited<ReturnType<typeof team>>;
async function vip(t: Team, storeId: number, endsOn: string | null = null) {
  const { id } = await requestVip(t.op, { storeId, endsOn, reason: "mitra peluncuran" });
  await decideApproval(t.second, id, "approve");
  return grantApprovedVip(t.op, { storeId, approvalId: id });
}
/** Superuser time travel on a grant (its guard writes the end once only): as if it was given `days` ago, with this end. */
async function shiftVip(storeId: number, patch: { grantedAt: Date; endsAt: Date; resumeUntil: Date }) {
  await admin.execute(sql`alter table store_vip disable trigger user`);
  await admin.update(storeVip).set(patch).where(eq(storeVip.storeId, storeId));
  await admin.execute(sql`alter table store_vip enable trigger user`);
}

describe("making a store VIP", () => {
  it("needs billing.manage, a reason and a second person, and runs exactly what was approved, once", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const ask = { storeId: a.storeId, endsOn: day(30), reason: "mitra peluncuran" };
    expect(await code(requestVip(await operatorWith("billing.read", "tenants.manage"), ask))).not.toBe("allowed");
    expect(await code(vipState(await operatorWith("billing.read"), a.storeId))).not.toBe("allowed");
    expect(await code(requestVip(t.op, { ...ask, reason: "x" }))).not.toBe("allowed");
    expect(await code(requestVip(t.op, { ...ask, endsOn: day(-1) }))).not.toBe("allowed");
    expect(await code(requestVip(t.op, { ...ask, endsOn: "9999-12-31" }))).toContain("tanpa batas waktu"); // refused when asked, not after the second person approved
    const { id } = await requestVip(t.op, ask);
    expect(await vipState(t.op, a.storeId)).toMatchObject({ active: null, request: { id, endsOn: day(30) } });
    expect(await code(grantApprovedVip(t.op, { storeId: a.storeId, approvalId: id }))).toBe("approval_invalid");
    expect(await code(decideApproval(t.op, id, "approve"))).not.toBe("allowed");
    await decideApproval(t.second, id, "approve");
    expect(await code(grantApprovedVip(t.op, { storeId: b.storeId, approvalId: id }))).toBe("approval_invalid");
    expect(await grantApprovedVip(t.op, { storeId: a.storeId, approvalId: id })).toEqual({ until: jakartaMidnight(day(31)) }); // the last day is free as a whole
    expect(await code(grantApprovedVip(t.op, { storeId: a.storeId, approvalId: id }))).not.toBe("allowed");
    expect(await code(requestVip(t.op, ask))).toBe("already_vip");
    expect((await subscriptionOf(a.storeId)).status).toBe("vip");
    expect((await subscriptionOf(b.storeId)).status).toBe("trial");
    expect(await platform.execute(sql`select reason from audit_log where action = 'billing.vip.grant'`)).toMatchObject([{ reason: "mitra peluncuran" }]);
  });

  it("the unpaid invoice is voided as `vip`; under a payment or an open transfer request nothing changes", async () => {
    const t = await team();
    const [a, b, c] = [await billingStore("toko-a"), await billingStore("toko-b"), await billingStore("toko-c")];
    await chooseTerm(await a.sellerAt(), { termMonths: 12 });
    await vip(t, a.storeId);
    expect(await invoicesOf(a.storeId)).toMatchObject([{ status: "void", voidReason: "vip" }]);
    const online = await chooseTerm(await b.sellerAt(), { termMonths: 1 });
    await paySubscription(await b.sellerAt(), { channel: "VABCA", invoiceId: online.id }, providersOf(new FakeAutoLaris()));
    expect(await code(vip(t, b.storeId))).toBe("attempt_live");
    const wired = await chooseTerm(await c.sellerAt(), { termMonths: 1 });
    await requestMarkPaidApproval(t.op, { invoiceId: wired.id, storeId: c.storeId, evidence: "mutasi bank", transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
    expect(await code(vip(t, c.storeId))).toBe("approval_open");
    for (const s of [b, c]) {
      expect((await invoicesOf(s.storeId)).map((i) => i.status)).toEqual(["pending"]);
      expect((await subscriptionOf(s.storeId)).status).toBe("trial");
    }
    expect(await platform.select().from(storeVip)).toHaveLength(1);
  });

  it("the database: one open grant per store, only the platform role writes, history is append-only, and a seller reads the fact and the dates of its own store only", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await vip(t, a.storeId);
    await vip(t, b.storeId, day(9));
    const row = { storeId: a.storeId, reason: "dua kali", grantedBy: "x", grantedAt: new Date() };
    expect(await code(platform.insert(storeVip).values(row))).toBe("23505");
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`insert into store_vip (store_id, reason, granted_by, granted_at) values (${a.storeId}, 'gratis sendiri', 'x', now())`)))).toBe("42501");
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`select reason from store_vip`)))).toBe("42501");
    expect(await withStore(db, a.storeId, (tx) => tx.execute(sql`select store_id, ends_at from store_vip`))).toEqual([{ store_id: expect.anything(), ends_at: null }]);
    expect(await code(platform.execute(sql`delete from store_vip`))).not.toBe("allowed");
    expect(await code(admin.execute(sql`delete from store_vip`))).not.toBe("allowed");
    expect(await code(admin.execute(sql`update store_vip set reason = 'diganti'`))).toBe("23514");
    await endVip(t.op, { storeId: a.storeId, reason: "kerja sama selesai" });
    expect(await code(admin.execute(sql`update store_vip set ended_at = null, ended_by = null, end_reason = null where store_id = ${a.storeId}`))).toBe("23514");
    await vip(t, a.storeId); // again, as a second row
    expect(await platform.select().from(storeVip).where(eq(storeVip.storeId, a.storeId))).toHaveLength(2);
  });
});

describe("while a store is VIP", () => {
  it("it is covered and writable long after its trial, and gets no invoice, reminder, past due or suspension", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await admin.execute(sql`update billing_control set dunning_enabled = true`);
    await vip(t, s.storeId);
    const at = later(100);
    const summary = await runBillingCycle(platform, { now: at });
    expect(summary).toMatchObject({ transitions: 0, invoicesCreated: 0, notices: 0, errors: [] });
    expect(await invoicesOf(s.storeId)).toEqual([]);
    expect(await subscriptionOf(s.storeId)).toMatchObject({ status: "vip", pastDueAt: null, graceEndsAt: null });
    const scope = await sellerAs(s.ownerId, s.storeId, at);
    expect(scope.billing).toMatchObject({ state: "vip", writable: true, vip: { until: null } });
    expect(await nextInvoice(db, s.storeId, at)).toEqual({ kind: "vip" });
    expect(await ensureSubscriptionInvoice(platform, { storeId: s.storeId, source: "cron", actor: "cron", now: at })).toEqual({ kind: "vip" });
    expect(await code(chooseTerm(scope, { termMonths: 1, now: at }))).toBe("vip");
    expect(await createInvoiceAsOperator(t.op, { storeId: s.storeId, termMonths: 1, reason: "coba ditagih" })).toEqual({ kind: "vip" });
    const { id } = await requestCompApproval(t.op, { storeId: s.storeId, periodIndex: 0, requestKey: "comp-test-0", reason: "bonus toko" });
    await decideApproval(t.second, id, "approve");
    expect(await code(grantApprovedComp(t.op, { storeId: s.storeId, approvalId: id }))).toBe("vip");
    expect(await invoicesOf(s.storeId)).toEqual([]);
  });

  it("the database refuses an invoice for a VIP store, whoever writes it", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    const { id: _id, ...old } = await chooseTerm(await s.sellerAt(), { termMonths: 1 });
    await vip(t, s.storeId);
    const again = { ...old, number: old.number.slice(0, -1) + (old.number.endsWith("A") ? "B" : "A") };
    expect(await code(platform.insert(subscriptionInvoice).values(again))).toBe("23514");
    await endVip(t.op, { storeId: s.storeId, reason: "kerja sama selesai" });
    expect(await code(platform.insert(subscriptionInvoice).values(again))).toBe("allowed"); // the VIP was the only thing in its way
  });

  it("the operator's own suspension still closes the store", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await vip(t, s.storeId);
    await admin.execute(sql`update store set status = 'suspended', suspended_at = now() where id = ${s.storeId}`);
    expect(await sellerContext(db, s.ownerId, s.storeId)).toMatchObject({ ok: false, reason: "suspended" });
  });

  it("a store that paid and became VIP counts as VIP, not as paying: what it paid was received, but brings in nothing while it is free", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await setSubscription(s.storeId, { trialEndsAt: later(-1) });
    const invoice = await chooseTerm(await s.sellerAt(), { termMonths: 3 });
    const { id } = await requestMarkPaidApproval(t.op, { invoiceId: invoice.id, storeId: s.storeId, evidence: "mutasi bank", transferDate: "2026-10-28", reason: "dibayar lewat transfer" });
    await decideApproval(t.second, id, "approve");
    await markApprovedInvoicePaid(t.op, { invoiceId: invoice.id, approvalId: id });
    expect(await subscriptionFigures(t.op)).toMatchObject({ vip: 0, paying: 1, recurringIdr: 120_000 });
    await vip(t, s.storeId);
    expect(await subscriptionFigures(t.op)).toMatchObject({ vip: 1, paying: 0, recurringIdr: 0, received: { count: 1, dppIdr: 360_000 } });
    expect((await listStores(t.op, { group: "paying" })).stores).toEqual([]);
  });

  it("it is no paying store, no free period, no revenue and no churn; it has its own count, list filter and state", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    await chooseTerm(await b.sellerAt(), { termMonths: 1 });
    await vip(t, a.storeId, day(5));
    expect(await subscriptionFigures(t.op)).toMatchObject({ vip: 1, paying: 0, comped: 0, recurringIdr: 0, received: { count: 0 } });
    expect((await listStores(t.op, { billing: "vip" })).stores).toMatchObject([{ id: a.storeId, subscription: { state: "vip", until: jakartaMidnight(day(6)) } }]);
    expect((await listStores(t.op, { billing: "trial" })).stores.map((s) => s.id)).toEqual([b.storeId]);
    for (const group of ["comp", "paying"] as const) expect((await listStores(t.op, { group })).stores).toEqual([]);
    const all = await billingStores(t.op, { state: "vip" });
    expect(all).toMatchObject({ counts: { vip: 1, trial: 1 }, stores: [{ state: "vip", coveredUntil: jakartaMidnight(day(6)) }] });
  });
});

describe("when the VIP ends", () => {
  it("the time that was left runs again after it, at least the grace, to the end of that billing period: no VIP day is billed and writes never stop on the day", () => {
    const anchor = "2026-10-15";
    const end = jakartaMidnight("2027-01-01");
    expect(vipResume(anchor, end, 0, 3)).toEqual(jakartaMidnight("2027-01-15")); // nothing left: the grace, to the end of the period
    expect(vipResume(anchor, end, 20 * DAY_MS, 3)).toEqual(jakartaMidnight("2027-02-15")); // twenty paid days left
    expect(vipResume(anchor, jakartaMidnight("2027-01-12"), 0, 3)).toEqual(jakartaMidnight("2027-01-15")); // exactly on a boundary
    expect(vipResume(anchor, jakartaMidnight("2027-01-14"), 0, 3)).toEqual(jakartaMidnight("2027-02-15")); // one day to the boundary is less than the grace
    expect(vipResume(anchor, jakartaMidnight("2026-10-01"), 0, 3)).toEqual(jakartaMidnight("2026-10-15")); // before the first period
  });

  it("ended early by one person with a reason: the seller keeps writing, is told so, and the next invoice starts where the time given back ends", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await vip(t, s.storeId);
    await shiftVipStart(s.storeId, later(-60));
    await setSubscription(s.storeId, { trialEndsAt: later(-57), status: "vip" }); // three days of trial were left when it became VIP
    expect(await code(endVip(await operatorWith("billing.read"), { storeId: s.storeId, reason: "kerja sama selesai" }))).not.toBe("allowed");
    expect(await code(endVip(t.op, { storeId: s.storeId, reason: "x" }))).not.toBe("allowed");
    const planned = (await vipState(t.op, s.storeId)).resumeIfEnded!;
    const { resumeUntil } = await endVip(t.op, { storeId: s.storeId, reason: "kerja sama selesai" });
    expect(resumeUntil).toEqual(planned);
    expect(resumeUntil.getTime()).toBeGreaterThanOrEqual(later(3).getTime() - 5_000);
    const scope = await s.sellerAt();
    expect(scope.billing).toMatchObject({ state: "active", writable: true, vip: null, afterVip: true, coveredUntil: resumeUntil });
    expect(await code(endVip(t.op, { storeId: s.storeId, reason: "sekali lagi" }))).toBe("not_vip");
    await runBillingCycle(platform, { now: new Date(resumeUntil.getTime() - DAY_MS) });
    const invoices = await invoicesOf(s.storeId);
    expect(invoices).toMatchObject([{ status: "pending", termMonths: 1, periodStart: jakartaDate(resumeUntil) }]); // no VIP month is billed
    expect(await eventsOf(s.storeId, "vip_ended")).toHaveLength(1);
  });

  it("a dated VIP runs out by itself, with the same answer before and after the cron closes it", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    const { billingAnchorDate: anchor } = await subscriptionOf(s.storeId);
    await setSubscription(s.storeId, { currentPeriodStart: new Date(), currentPeriodEnd: jakartaMidnight(periodBounds(anchor, 0).end) });
    const leftMs = jakartaMidnight(periodBounds(anchor, 0).end).getTime() - Date.now();
    await vip(t, s.storeId, day(10));
    const [grant] = await platform.select().from(storeVip);
    expect(grant!.resumeUntil!.getTime()).toBeGreaterThanOrEqual(grant!.endsAt!.getTime() + leftMs - 5_000); // paid time is not lost
    const at = new Date(grant!.endsAt!.getTime() + 60_000);
    const before = (await sellerAs(s.ownerId, s.storeId, at)).billing;
    expect(before).toMatchObject({ state: "active", writable: true, vip: null, afterVip: true, coveredUntil: grant!.resumeUntil });
    await runBillingCycle(platform, { now: at });
    const { state, writable, coveredUntil, afterVip } = before;
    expect((await sellerAs(s.ownerId, s.storeId, at)).billing).toMatchObject({ state, writable, coveredUntil, afterVip, vip: null });
    expect((await platform.select().from(storeVip))[0]).toMatchObject({ endedAt: grant!.endsAt, resumeUntil: grant!.resumeUntil });
    expect(await subscriptionOf(s.storeId)).toMatchObject({ status: "active", currentPeriodEnd: grant!.resumeUntil });
    // unpaid after that: the ordinary grace, then read-only
    const end = grant!.resumeUntil!;
    expect((await sellerAs(s.ownerId, s.storeId, new Date(end.getTime() + DAY_MS))).billing.state).toBe("past_due");
    expect((await sellerAs(s.ownerId, s.storeId, new Date(end.getTime() + 4 * DAY_MS))).billing.state).toBe("suspended");
  });

  it("the list and the figures agree with the seller's own state for a VIP that ran out and is not closed yet", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await vip(t, s.storeId, day(1));
    const resumeUntil = jakartaMidnight(day(6));
    await shiftVip(s.storeId, { grantedAt: later(-20), endsAt: later(-1), resumeUntil });
    await setSubscription(s.storeId, { trialEndsAt: later(-18), status: "vip" });
    expect((await s.sellerAt()).billing).toMatchObject({ state: "active", coveredUntil: resumeUntil });
    expect((await listStores(t.op, { billing: "active" })).stores).toMatchObject([{ id: s.storeId, subscription: { state: "active", until: resumeUntil } }]);
    expect((await subscriptionFigures(t.op)).vip).toBe(0);
  });
});

describe("a free period and a new VIP after a VIP", () => {
  it("a comp starts where the time given back ends, never inside it, and is not asked for a VIP store", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await vip(t, s.storeId);
    await shiftVipStart(s.storeId, later(-60));
    await setSubscription(s.storeId, { trialEndsAt: later(-57), status: "vip" });
    const shown = (await compState(t.op, s.storeId)).next.periodIndex;
    expect(await code(requestNextComp(t.op, { storeId: s.storeId, shownPeriod: shown, reason: "bonus toko" }))).toBe("vip");
    const inside = await requestCompApproval(t.op, { storeId: s.storeId, periodIndex: shown, requestKey: "comp-test-in", reason: "bonus toko" });
    await decideApproval(t.second, inside.id, "approve");
    const { resumeUntil } = await endVip(t.op, { storeId: s.storeId, reason: "kerja sama selesai" });
    expect(await code(grantApprovedComp(t.op, { storeId: s.storeId, approvalId: inside.id }))).toBe("already_covered"); // it would have added no day
    const { next, request } = await compState(t.op, s.storeId);
    expect(next.start).toBe(jakartaDate(resumeUntil));
    expect(request).toBeNull(); // the approved one can no longer run
    const { id } = await requestNextComp(t.op, { storeId: s.storeId, shownPeriod: next.periodIndex, reason: "bonus toko" });
    await decideApproval(t.second, id, "approve");
    await grantApprovedComp(t.op, { storeId: s.storeId, approvalId: id });
    expect((await subscriptionOf(s.storeId)).currentPeriodEnd).toEqual(jakartaMidnight(next.end));
  });

  it("before a VIP that ran out is closed, the console already shows the time a new grant keeps", async () => {
    const t = await team();
    const s = await billingStore("toko-a");
    await vip(t, s.storeId, day(1));
    const resumeUntil = jakartaMidnight(day(20));
    await shiftVip(s.storeId, { grantedAt: later(-20), endsAt: new Date(Date.now() - 60_000), resumeUntil });
    await setSubscription(s.storeId, { trialEndsAt: later(-18), status: "vip" });
    const shown = await vipState(t.op, s.storeId);
    expect(shown).toMatchObject({ active: null, trialExtendable: 0 });
    expect(Math.abs(shown.leftMs - (resumeUntil.getTime() - Date.now()))).toBeLessThan(5_000);
    await vip(t, s.storeId);
    expect(Math.abs((await vipState(t.op, s.storeId)).leftMs - shown.leftMs)).toBeLessThan(5_000);
  });
});

describe("a longer trial for one store", () => {
  it("one person with billing.manage and a reason, at most 30 days at a time and 60 from the start, never after a payment, the end of the trial or on a VIP store", async () => {
    const t = await team();
    const [a, b, c, d] = [await billingStore("toko-a"), await billingStore("toko-b"), await billingStore("toko-c"), await billingStore("toko-d")];
    const more = (storeId: number, days: number) => extendTrial(t.op, { storeId, days, reason: "masih menyiapkan produk" });
    expect(await code(extendTrial(await operatorWith("billing.read"), { storeId: a.storeId, days: 7, reason: "masih menyiapkan produk" }))).not.toBe("allowed");
    expect(await code(extendTrial(t.op, { storeId: a.storeId, days: 7, reason: "" }))).not.toBe("allowed");
    expect(await code(more(a.storeId, 31))).not.toBe("allowed");
    const invoice = await chooseTerm(await a.sellerAt(), { termMonths: 1 });
    const { trialEndsAt } = await subscriptionOf(a.storeId);
    expect(await more(a.storeId, 30)).toEqual({ trialEndsAt: new Date(trialEndsAt.getTime() + 30 * DAY_MS) });
    expect(await subscriptionOf(a.storeId)).toMatchObject({ status: "trial", billingAnchorDate: jakartaDate(new Date(trialEndsAt.getTime() + 30 * DAY_MS)) });
    expect(await invoicesOf(a.storeId)).toMatchObject([{ id: invoice.id, status: "void", voidReason: "trial_extended" }]);
    expect(await code(more(a.storeId, 28))).toBe("trial_max"); // 3 + 30 + 28 = 61
    await more(a.storeId, 27);
    expect(await code(more(a.storeId, 1))).toBe("trial_over");
    await setSubscription(b.storeId, { currentPeriodStart: new Date(), currentPeriodEnd: later(30), status: "active" });
    expect(await code(more(b.storeId, 1))).toBe("trial_over");
    await setSubscription(c.storeId, { trialEndsAt: later(-1) });
    expect(await code(more(c.storeId, 1))).toBe("trial_over");
    await vip(t, d.storeId);
    expect(await code(more(d.storeId, 1))).toBe("trial_over");
  });

  it("the database keeps the bound: no trial beyond 60 days, never shorter, and a seller cannot move it", async () => {
    const s = await billingStore("toko-a");
    const { createdAt, trialEndsAt } = await subscriptionOf(s.storeId);
    const move = (exec: typeof platform, to: Date) => code(withStore(exec, s.storeId, (tx) => tx.update(storeSubscription).set({ trialEndsAt: to, billingAnchorDate: jakartaDate(to) }).where(eq(storeSubscription.storeId, s.storeId))));
    expect(await move(platform, new Date(createdAt.getTime() + 61 * DAY_MS))).not.toBe("allowed");
    expect(await move(platform, new Date(trialEndsAt.getTime() - DAY_MS))).not.toBe("allowed");
    expect(await move(db, new Date(trialEndsAt.getTime() + DAY_MS))).not.toBe("allowed");
  });
});

/** As if the open grant was given at `grantedAt`. */
async function shiftVipStart(storeId: number, grantedAt: Date) {
  await admin.execute(sql`alter table store_vip disable trigger user`);
  await admin.update(storeVip).set({ grantedAt }).where(eq(storeVip.storeId, storeId));
  await admin.execute(sql`alter table store_vip enable trigger user`);
}
