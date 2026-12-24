import { and, desc, eq, lte } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { subscriptionPlan } from "./schema-billing.ts";
import { TaxRefusal } from "../tax/compute.ts";
import { PLAN_CODE, SUBSCRIPTION_TERMS, TERM_PRICE, type SubscriptionTerm } from "./settings.ts";
import { vatSnapshot } from "./vat.ts";

export type Plan = typeof subscriptionPlan.$inferSelect;

/** The plan/config version in force at `at` (the latest version whose `effective_from` has passed). The seed row is in force for every instant. */
export async function effectivePlan(exec: Executor, at: Date): Promise<Plan> {
  const [row] = await exec
    .select()
    .from(subscriptionPlan)
    .where(and(eq(subscriptionPlan.planCode, PLAN_CODE), lte(subscriptionPlan.effectiveFrom, at)))
    .orderBy(desc(subscriptionPlan.effectiveFrom))
    .limit(1);
  if (!row) throw new Error("no subscription plan is in force");
  return row;
}

/** The price (DPP) of a whole term under a plan version. */
export const planPrice = (plan: Pick<Plan, (typeof TERM_PRICE)[SubscriptionTerm]>, term: SubscriptionTerm): number => plan[TERM_PRICE[term]];

/** What a term costs now. `savedIdr`: against paying month by month, before PPN like the price. */
export type TermOffer = { termMonths: SubscriptionTerm; dppIdr: number; perMonthIdr: number; ppnIdr: number; totalIdr: number; savedIdr: number };
/** The four terms at the plan and the PPN in force at `at`, as `ensureSubscriptionInvoice` would write them; empty when PPN is on without a policy (then no invoice can be made either). */
export async function termOffers(exec: Executor, at: Date): Promise<TermOffer[]> {
  const plan = await effectivePlan(exec, at);
  const offers: TermOffer[] = [];
  try {
    for (const termMonths of SUBSCRIPTION_TERMS) {
      const dppIdr = planPrice(plan, termMonths);
      const ppnIdr = plan.ppnEnabled ? (await vatSnapshot(exec, dppIdr, at)).ppnIdr : 0;
      offers.push({ termMonths, dppIdr, perMonthIdr: Math.round(dppIdr / termMonths), ppnIdr, totalIdr: dppIdr + ppnIdr, savedIdr: plan.monthlyDppIdr * termMonths - dppIdr });
    }
  } catch (err) {
    if (err instanceof TaxRefusal) return [];
    throw err;
  }
  return offers;
}
