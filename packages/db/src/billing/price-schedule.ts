import { and, desc, eq, getTableColumns, isNull, lte, sql } from "drizzle-orm";
import type { Db, Executor, Tx } from "../client.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { DAY_MS, jakartaDate, jakartaMidnight } from "./period.ts";
import { effectivePlan, planPrice, type Plan } from "./plan.ts";
import { subscriptionPlan, subscriptionPriceSchedule } from "./schema-billing.ts";
import { PLAN_CODE, PRICE_NOTICE_DAYS, SUBSCRIPTION_TERMS, type TERM_PRICE } from "./settings.ts";

// T-206: the plan versions and the one price that waits for its date. A price with a date is NOT a plan version yet: it stands in
// `subscription_price_schedule` and becomes a version in the first billing run after its date. Every reader of the plan (invoices, access, the trial
// trigger, the invoice guard) therefore knows only the price in force, and a change of days or PPN made in between cannot start, copy or lose the waiting one.

export type PlanPriceInput = Pick<Plan, (typeof TERM_PRICE)[keyof typeof TERM_PRICE]>;
export const pricePayload = (i: PlanPriceInput) => ({ monthlyDppIdr: i.monthlyDppIdr, dpp3mIdr: i.dpp3mIdr, dpp6mIdr: i.dpp6mIdr, dpp12mIdr: i.dpp12mIdr });

/** Whether any of the four terms gets dearer. */
export const raisesPrice = (now: PlanPriceInput, next: PlanPriceInput) => SUBSCRIPTION_TERMS.some((t) => planPrice(next, t) > planPrice(now, t));

export type ScheduledPrice = PlanPriceInput & { id: number; startsAt: Date };
const waiting = and(isNull(subscriptionPriceSchedule.planId), isNull(subscriptionPriceSchedule.withdrawnAt))!;
/** The price that waits for its date, if any (the database allows one). Every store may read it. */
export async function scheduledPrice(exec: Executor): Promise<ScheduledPrice | null> {
  const { id, startsAt, monthlyDppIdr, dpp3mIdr, dpp6mIdr, dpp12mIdr } = getTableColumns(subscriptionPriceSchedule);
  const [row] = await exec.select({ id, startsAt, monthlyDppIdr, dpp3mIdr, dpp6mIdr, dpp12mIdr }).from(subscriptionPriceSchedule).where(waiting).limit(1);
  return row ?? null;
}

/** The first start day an increase made at `now` may have. */
export const earliestIncrease = (now: Date): string => jakartaDate(new Date(now.getTime() + (PRICE_NOTICE_DAYS + 1) * DAY_MS - 1));

/** When a price starts (null: at once), or the refusal. An increase starts at 00:00 WIB of a day at least `PRICE_NOTICE_DAYS` full days after `now`. */
export function priceStart(current: PlanPriceInput, next: PlanPriceInput, startsOn: string | null, now: Date): Date | null {
  const at = startsOn === null ? null : jakartaMidnight(startsOn);
  if (raisesPrice(current, next) && (!at || at.getTime() < now.getTime() + PRICE_NOTICE_DAYS * DAY_MS)) throw new DomainError("price_notice", `Harga yang naik baru boleh berlaku ${PRICE_NOTICE_DAYS} hari penuh setelah dijalankan. Isi tanggal mulai yang lebih jauh.`);
  if (at && at <= now) throw new DomainError("price_start", "Tanggal mulai harus setelah hari ini. Kosongkan supaya langsung berlaku.");
  return at;
}

/** One writer of plan versions and of the waiting price at a time. */
export const lockPlan = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('bukalaris.billing.plan'))`);

/** The next version, in force from now: the present one with `change` on top. */
export async function appendPlan(tx: Tx, change: Partial<PlanPriceInput & Pick<Plan, "trialDays" | "graceDays" | "ppnEnabled">>, by: { reason: string; createdBy: string }): Promise<Plan> {
  await lockPlan(tx);
  const [latest] = await tx.select().from(subscriptionPlan).where(eq(subscriptionPlan.planCode, PLAN_CODE)).orderBy(desc(subscriptionPlan.version)).limit(1);
  if (!latest) throw new Error("no subscription plan exists");
  const [row] = await tx
    .insert(subscriptionPlan)
    .values({ planCode: PLAN_CODE, version: latest.version + 1, effectiveFrom: sql`now()` as unknown as Date, ...pricePayload({ ...latest, ...change }), trialDays: change.trialDays ?? latest.trialDays, graceDays: change.graceDays ?? latest.graceDays, ppnEnabled: change.ppnEnabled ?? latest.ppnEnabled, ...by })
    .returning();
  return row!;
}

/** Takes the waiting price back; false when none waits (any more). */
export async function withdrawWaiting(tx: Tx, op: OperatorScope): Promise<boolean> {
  return (await tx.update(subscriptionPriceSchedule).set({ withdrawnAt: sql`now()`, withdrawnBy: op.userId }).where(waiting).returning({ id: subscriptionPriceSchedule.id })).length > 0;
}

/**
 * An approved price, in the caller's transaction and under `lockPlan`: at once, or waiting for its date. It takes the place of a price that waits. What is dearer is read against
 * the price in force and the database clock of this moment, so neither the time the approval took nor another change can shorten the notice.
 */
export async function applyPrice(tx: Tx, op: OperatorScope, i: PlanPriceInput & { startsOn: string | null; reason: string }): Promise<Plan | ScheduledPrice> {
  const [clock] = await tx.execute<{ now: Date | string }>(sql`select clock_timestamp() as now`);
  const now = new Date(clock!.now);
  const startsAt = priceStart(await effectivePlan(tx, now), i, i.startsOn, now);
  await withdrawWaiting(tx, op);
  const by = { reason: i.reason, createdBy: op.userId };
  if (!startsAt) return appendPlan(tx, pricePayload(i), by);
  const [row] = await tx.insert(subscriptionPriceSchedule).values({ ...pricePayload(i), startsAt, ...by }).returning();
  return row!;
}

/** The first billing run after the date makes the waiting price a plan version, before it writes any invoice. The database clock decides; a run too many finds nothing. */
export async function startDuePrice(db: Db): Promise<Plan | null> {
  return db.transaction(async (tx) => {
    await lockPlan(tx);
    const [due] = await tx.select().from(subscriptionPriceSchedule).where(and(waiting, lte(subscriptionPriceSchedule.startsAt, sql`now()`)));
    if (!due) return null;
    const plan = await appendPlan(tx, pricePayload(due), { reason: due.reason, createdBy: due.createdBy });
    await tx.update(subscriptionPriceSchedule).set({ planId: plan.id }).where(eq(subscriptionPriceSchedule.id, due.id));
    return plan;
  });
}
