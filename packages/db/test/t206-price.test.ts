import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { changeApprovedPlanPrice, changePlanDays, planPriceRequest, requestPlanPriceApproval, setPpnSwitch, withdrawScheduledPrice, billingOverview } from "../src/billing/console.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { nextInvoice } from "../src/billing/invoices.ts";
import { chooseTerm } from "../src/billing/attempts.ts";
import { DAY_MS, jakartaDate, jakartaMidnight } from "../src/billing/period.ts";
import { effectivePlan, termOffers } from "../src/billing/plan.ts";
import { earliestIncrease, priceStart, scheduledPrice, startDuePrice } from "../src/billing/price-schedule.ts";
import { subscriptionPlan, subscriptionPriceSchedule } from "../src/billing/schema-billing.ts";
import { approvalInbox } from "../src/ops/console-approvals.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { admin, db, platform } from "./helpers.ts";
import { billingStore, billingTestSetup, confirmedVat, invoicesOf, operatorWith } from "./t50-fixtures.ts";

// T-206: a dearer price starts 14 full days after it is run, never earlier, never lost, and never by another change.
billingTestSetup();
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? e.name);
const now = { monthlyDppIdr: 125_000, dpp3mIdr: 360_000, dpp6mIdr: 690_000, dpp12mIdr: 1_250_000 };
const dearer = { monthlyDppIdr: 150_000, dpp3mIdr: 430_000, dpp6mIdr: 800_000, dpp12mIdr: 1_500_000 };
const cheaper = { monthlyDppIdr: 100_000, dpp3mIdr: 290_000, dpp6mIdr: 560_000, dpp12mIdr: 1_100_000 };
const day = (n: number) => jakartaDate(new Date(Date.now() + n * DAY_MS));
const team = async () => ({ op: await operatorWith("billing.manage", "billing.read", "tax.manage"), second: await operatorWith("billing.manage") });
type Team = { op: OperatorScope; second: OperatorScope };
const ask = async ({ op, second }: Team, price: typeof now, startsOn: string | null) => {
  const { id } = await requestPlanPriceApproval(op, { ...price, startsOn, reason: "harga uji baru" });
  await decideApproval(second, id, "approve");
  return id;
};
const run = async (t: Team, price: typeof now, startsOn: string | null) => changeApprovedPlanPrice(t.op, { approvalId: await ask(t, price, startsOn) });
/** The waiting price as if it was made `days` earlier. */
const age = (days: number) => admin.execute(sql`update subscription_price_schedule set starts_at = starts_at - ${days} * interval '1 day', created_at = created_at - ${days} * interval '1 day' where plan_id is null and withdrawn_at is null`);
const versions = () => platform.select().from(subscriptionPlan).orderBy(subscriptionPlan.version);

describe("the notice before a dearer price", () => {
  it("counts 14 full days to 00:00 WIB of the start day, for an increase of any single term", () => {
    const at = new Date("2027-01-01T03:00:00Z"); // 10:00 WIB
    const refused = (next: typeof now, startsOn: string | null) => { try { priceStart(now, next, startsOn, at); return "ok"; } catch (e) { return (e as { code: string }).code; } };
    expect(refused(dearer, null)).toBe("price_notice");
    expect(refused(dearer, "2027-01-15")).toBe("price_notice"); // 13 days and 14 hours
    expect(priceStart(now, dearer, "2027-01-16", at)).toEqual(jakartaMidnight("2027-01-16"));
    expect(priceStart(now, dearer, "2027-01-15", jakartaMidnight("2027-01-01"))).toEqual(jakartaMidnight("2027-01-15")); // exactly 14
    expect([earliestIncrease(at), earliestIncrease(jakartaMidnight("2027-01-01"))]).toEqual(["2027-01-16", "2027-01-15"]);
    for (const one of [{ monthlyDppIdr: 125_100 }, { dpp3mIdr: 360_100 }, { dpp6mIdr: 690_100 }, { dpp12mIdr: 1_250_100 }]) expect([one, refused({ ...cheaper, ...one }, "2027-01-15")]).toEqual([one, "price_notice"]);
    expect(priceStart(now, now, null, at)).toBeNull();
    expect(priceStart(now, cheaper, "2027-01-02", at)).toEqual(jakartaMidnight("2027-01-02"));
    expect(refused(cheaper, "2027-01-01")).toBe("price_start");
  });

  it("is refused at the request and again when it is run: the days the approval took do not count", async () => {
    const t = await team();
    expect(await code(requestPlanPriceApproval(t.op, { ...dearer, reason: "harga uji baru" }))).toBe("price_notice");
    expect(await code(requestPlanPriceApproval(t.op, { ...dearer, startsOn: day(14), reason: "harga uji baru" }))).toBe("price_notice");
    expect(await code(requestPlanPriceApproval(t.op, { ...dearer, startsOn: "2027-02-30", reason: "harga uji baru" }))).toBe("ZodError");
    // Cheaper on the day of the request, dearer on the day of the run: the price in force is read when it is run.
    const id = await ask(t, now, null);
    await platform.insert(subscriptionPlan).values({ ...cheaper, planCode: "all_feature", version: 2, effectiveFrom: new Date(), trialDays: 3, graceDays: 3, reason: "uji", createdBy: "x" });
    expect(await code(changeApprovedPlanPrice(t.op, { approvalId: id }))).toBe("price_notice");
    expect(await scheduledPrice(platform)).toBeNull();
    expect((await versions()).length).toBe(2);
  });

  it("the second person reads the start day and the waiting price that would be replaced", async () => {
    const t = await team();
    await requestPlanPriceApproval(t.op, { ...dearer, startsOn: day(20), reason: "harga uji baru" });
    const [item] = (await approvalInbox(t.second)).items;
    expect(JSON.parse(item!.payloadCanonical)).toEqual({ ...dearer, startsOn: day(20), replacesStart: null });
    expect(item!.before).toEqual(now);
    expect((await planPriceRequest(t.op))?.payload).toMatchObject({ startsOn: day(20) });
  });
});

describe("a price that waits", () => {
  it("shows nowhere before its day, then the billing run starts it before it writes invoices; issued invoices stay", async () => {
    const t = await team();
    const [a, b] = [await billingStore("toko-a"), await billingStore("toko-b")];
    const issued = await chooseTerm(await a.sellerAt(), { termMonths: 12 });
    expect(await run(t, dearer, day(15))).toMatchObject({ ...dearer, startsAt: jakartaMidnight(day(15)) });
    expect(await effectivePlan(platform, new Date(Date.now() + 60 * DAY_MS))).toMatchObject({ ...now, version: 1 });
    expect((await termOffers(platform, new Date())).map((o) => o.dppIdr)).toEqual([125_000, 360_000, 690_000, 1_250_000]);
    expect(await billingOverview(t.op)).toMatchObject({ plan: { version: 1 }, waiting: dearer });
    // a seller reads it, without the reason
    expect(await withStore(db, a.storeId, (tx) => scheduledPrice(tx))).toMatchObject(dearer);
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`select reason from subscription_price_schedule`)))).toBe("42501");
    expect(await code(withStore(db, a.storeId, (tx) => tx.execute(sql`update subscription_price_schedule set withdrawn_at = now()`)))).toBe("42501");
    await runBillingCycle(platform);
    expect((await invoicesOf(b.storeId))[0]).toMatchObject({ dppIdr: 125_000 });
    expect((await versions()).length).toBe(1);

    await age(16);
    const c = await billingStore("toko-c");
    expect((await runBillingCycle(platform)).errors).toEqual([]);
    expect((await versions()).map((p) => [p.version, p.monthlyDppIdr])).toEqual([[1, 125_000], [2, 150_000]]);
    expect((await invoicesOf(c.storeId))[0]).toMatchObject({ dppIdr: 150_000 });
    expect((await invoicesOf(a.storeId))[0]).toEqual(issued);
    expect((await invoicesOf(b.storeId))[0]).toMatchObject({ dppIdr: 125_000, status: "pending" });
    expect(await scheduledPrice(platform)).toBeNull();
    await Promise.all([startDuePrice(platform), startDuePrice(platform)]);
    expect((await versions()).length).toBe(2); // once
    const next = await nextInvoice(platform, c.storeId);
    expect(next.kind === "open" && next.offers.map((o) => o.dppIdr)).toEqual([150_000, 430_000, 800_000, 1_500_000]);
  });

  it("a change of days or PPN in between neither starts nor loses it, and it keeps those changes when it starts", async () => {
    const t = await team();
    await confirmedVat({ rateBps: 1100 });
    await run(t, dearer, day(15));
    expect(await changePlanDays(t.op, { trialDays: 7, graceDays: 5, reason: "hari baru" })).toMatchObject({ ...now, version: 2 });
    expect(await setPpnSwitch(t.op, { enabled: true, confirmed: true, reason: "keputusan pemilik" })).toMatchObject({ ...now, version: 3 });
    expect(await scheduledPrice(platform)).toMatchObject({ ...dearer, startsAt: jakartaMidnight(day(15)) });
    await age(16);
    await runBillingCycle(platform);
    expect(await effectivePlan(platform, new Date(Date.now() + 1000))).toMatchObject({ ...dearer, version: 4, trialDays: 7, graceDays: 5, ppnEnabled: true });
  });

  it("is replaced by the next approved price, and only by one whose approval named it", async () => {
    const t = await team();
    const blind = await ask(t, cheaper, null); // approved while nothing waited
    const { op, second } = await team();
    await run({ op, second }, dearer, day(15));
    expect(await code(changeApprovedPlanPrice(t.op, { approvalId: blind }))).toBe("approval_invalid");
    const later = await ask({ op, second }, { ...dearer, monthlyDppIdr: 160_000 }, day(30));
    expect((await planPriceRequest(op))?.payload).toMatchObject({ replacesStart: day(15) });
    await changeApprovedPlanPrice(op, { approvalId: later });
    expect(await scheduledPrice(platform)).toMatchObject({ monthlyDppIdr: 160_000, startsAt: jakartaMidnight(day(30)) });
    expect(await run({ op, second }, cheaper, null)).toMatchObject({ ...cheaper, version: 2 });
    expect(await scheduledPrice(platform)).toBeNull();
    expect((await platform.select().from(subscriptionPriceSchedule)).map((p) => [p.withdrawnAt !== null, p.planId])).toEqual([[true, null], [true, null]]);
  });

  it("can be taken back with a reason, once, and then never starts", async () => {
    const t = await team();
    await run(t, dearer, day(15));
    expect(await code(withdrawScheduledPrice(await operatorWith("billing.read"), { reason: "tidak jadi naik" }))).toBe("forbidden");
    expect(await code(withdrawScheduledPrice(t.op, { reason: "" }))).toBe("ZodError");
    await withdrawScheduledPrice(t.op, { reason: "tidak jadi naik" });
    expect(await code(withdrawScheduledPrice(t.op, { reason: "tidak jadi naik" }))).toBe("no_scheduled_price");
    await admin.execute(sql`update subscription_price_schedule set starts_at = now() - interval '1 day', created_at = now() - interval '20 days'`);
    await runBillingCycle(platform);
    expect((await versions()).length).toBe(1);
  });

  it("the database keeps one waiting price and never changes its amount or date; a frozen run does not start it", async () => {
    const t = await team();
    await run(t, dearer, day(15));
    const row = { ...dearer, startsAt: new Date(Date.now() + 20 * DAY_MS), reason: "langsung", createdBy: "x" };
    expect(await code(platform.insert(subscriptionPriceSchedule).values(row))).toBe("23505");
    expect(await code(platform.execute(sql`update subscription_price_schedule set starts_at = now()`))).toBe("42501");
    expect(await code(platform.execute(sql`update subscription_price_schedule set monthly_dpp_idr = 1`))).toBe("42501");
    expect(await code(platform.execute(sql`delete from subscription_price_schedule`))).toBe("42501");
    await age(16);
    await admin.execute(sql`update billing_control set jobs_frozen = true`);
    await runBillingCycle(platform);
    expect((await versions()).length).toBe(1);
  });
});
