import { eq, sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { withStore } from "../platform/tenant.ts";
import { coveredThrough, deriveBillingState, vipRuns, type DerivedState, type VipFacts } from "./period.ts";
import { effectivePlan } from "./plan.ts";
import { storeSubscription, storeVip, subscriptionPlan } from "./schema-billing.ts";
import { PLAN_CODE } from "./settings.ts";

/**
 * The seller access policy (BILL-7, UX-18). It is a pure function of the stored subscription facts and the clock, evaluated on every
 * seller request, so a store goes read-only the instant the grace ends whether or not the billing cron has run. The cron only persists
 * the state (status, past-due and grace instants) for dashboards, dunning and the Owner console.
 *
 * Billing debt or billing suspension restricts Seller Admin writes only: the storefront and buyer checkout are untouched, no data is
 * deleted, and billing, payment and the data export stay usable. The independent operator restriction is `store.suspended_at`.
 */
export type BillingAccess = DerivedState & {
  trialEndsAt: Date;
  anchor: string;
  /** The status the cron last stored (may lag the derived `state` by one cron run). */
  storedStatus: DerivedState["state"];
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  planId: number;
  /** T-198: running now; `until` null = without an end date. */
  vip: { until: Date | null } | null;
  /** The store is covered only because its VIP ended a while ago: no bill until then. */
  afterVip: boolean;
};

/** The newest VIP row: the open one when there is one. The app role reads exactly these columns of its own store. */
export async function latestVip(tx: Executor, storeId: number): Promise<{ open: VipFacts | null; endedResume: Date | null }> {
  const [row] = await tx.select({ endsAt: storeVip.endsAt, resumeUntil: storeVip.resumeUntil, endedAt: storeVip.endedAt }).from(storeVip).where(eq(storeVip.storeId, storeId)).orderBy(sql`${storeVip.endedAt} desc nulls first`).limit(1);
  return { open: row && !row.endedAt ? { endsAt: row.endsAt, resumeUntil: row.resumeUntil } : null, endedResume: row?.endedAt ? row.resumeUntil : null };
}

/** The state of a subscription row at `now`: one derivation for the seller's request, the cron and the invoice creator. */
export async function deriveSubscription(tx: Executor, sub: typeof storeSubscription.$inferSelect, vip: VipFacts | null, now: Date) {
  const covered = coveredThrough(sub.currentPeriodEnd, vip, now);
  const coveredUntil = covered && covered > sub.trialEndsAt ? covered : sub.trialEndsAt;
  // The grace length is the plan value in force when coverage ended (or now, while still covered).
  const plan = await effectivePlan(tx, coveredUntil < now ? coveredUntil : now);
  return { covered, graceDays: plan.graceDays, derived: deriveBillingState({ trialEndsAt: sub.trialEndsAt, coveredThrough: covered, graceDays: plan.graceDays, now, vip }) };
}

export async function billingAccess(scope: { exec: Executor; storeId: number }, now: Date = new Date()): Promise<BillingAccess> {
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [sub] = await tx.select().from(storeSubscription).where(eq(storeSubscription.storeId, scope.storeId));
    if (!sub) throw new Error(`store ${scope.storeId} has no subscription row`); // every store gets one from the store insert trigger
    const { open, endedResume } = await latestVip(tx, scope.storeId);
    const { covered, derived } = await deriveSubscription(tx, sub, open, now);
    const running = vipRuns(open, now);
    const resumed = running ? null : (open?.resumeUntil ?? endedResume);
    return {
      ...derived,
      vip: running ? { until: open!.endsAt } : null, afterVip: derived.state === "active" && resumed !== null && covered?.getTime() === resumed.getTime(),
      trialEndsAt: sub.trialEndsAt, anchor: sub.billingAnchorDate, storedStatus: sub.status, currentPeriodStart: sub.currentPeriodStart, currentPeriodEnd: sub.currentPeriodEnd, planId: sub.planId,
    };
  });
}

// The open VIP row, as `latestVip`, `vipRuns` and `coveredThrough` read it. `greatest` ignores nulls.
export const vipNowSql = sql`exists (select 1 from store_vip v where v.store_id = ${storeSubscription.storeId} and v.ended_at is null and (v.ends_at is null or v.ends_at > now()))`;
const resumed = sql`(select v.resume_until from store_vip v where v.store_id = ${storeSubscription.storeId} and v.ended_at is null and v.ends_at <= now())`;
const covered = sql`greatest(${storeSubscription.trialEndsAt}, ${storeSubscription.currentPeriodEnd}, ${resumed})`;
const graceEnd = sql`${covered} + interval '1 day' * (select p.grace_days from ${subscriptionPlan} p where p.plan_code = ${PLAN_CODE} and p.effective_from <= ${covered} order by p.effective_from desc limit 1)`;
/**
 * `deriveBillingState` as SQL over `store_subscription`, so the store list of the Owner console can filter and count by the state the seller
 * lives under now instead of the stored status, which lags the cron. `test/w2-owner-console.test.ts` compares it with `billingAccess`.
 */
export const billingStateSql = sql<DerivedState["state"]>`case
  when ${vipNowSql} then 'vip'
  when greatest(${storeSubscription.currentPeriodEnd}, ${resumed}) > now() then 'active'
  when ${storeSubscription.trialEndsAt} > now() then 'trial'
  when ${graceEnd} > now() then 'past_due'
  else 'suspended' end`;
/** When the store stops being covered; null for a VIP without an end. */
export const coveredUntilSql = sql`case when ${vipNowSql} then (select v.ends_at from store_vip v where v.store_id = ${storeSubscription.storeId} and v.ended_at is null) else ${covered} end`;
/** When a store that is past due becomes read-only, or since when it is; null in every other state. Not the stored `grace_ends_at`, which waits for the hourly job. */
export const lockedAtSql = sql`case when ${vipNowSql} or ${covered} > now() then null else ${graceEnd} end`;
/** What needs a call first: past due by the time it locks, then what is covered by its end, then what is locked already. */
export const endsFirstSql = [sql`case when ${lockedAtSql} > now() then 0 when ${lockedAtSql} is null then 1 else 2 end`, sql`coalesce(${lockedAtSql}, ${coveredUntilSql}) asc nulls last`];
