import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import type { Executor, Tx } from "../client.ts";
import { store } from "../schema.ts";
import { DomainError } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { latestVip } from "./access.ts";
import { coveredThrough, invoiceLapsed, jakartaDate, jakartaMidnight, nextPeriod, periodBounds, vipRuns } from "./period.ts";
import { effectivePlan, planPrice, termOffers, type TermOffer } from "./plan.ts";
import { storeSubscription, subscriptionInvoice } from "./schema-billing.ts";
import { INVOICE_LEAD_MS, type SubscriptionTerm } from "./settings.ts";
import { vatSnapshot } from "./vat.ts";

export type Invoice = typeof subscriptionInvoice.$inferSelect;
export type InvoiceSource = "cron" | "seller" | "operator";

/** `SUB-<ts9><hex3>`: nine base-36 characters of the millisecond clock and three hex characters of entropy, so two stores in one millisecond differ. */
export function newReference(at: Date = new Date()): string {
  return `SUB-${at.getTime().toString(36).toUpperCase().padStart(9, "0")}${randomBytes(2).toString("hex").slice(0, 3).toUpperCase()}`;
}

/**
 * Whether the platform suspended the store (T-209). The row stays shared to the end of the caller's transaction, so a suspension comes wholly before what the
 * billing cycle writes there (then it writes nothing) or wholly after it.
 */
export async function platformSuspended(tx: Executor, storeId: number): Promise<boolean> {
  const [s] = await tx.select({ status: store.status }).from(store).where(eq(store.id, storeId)).for("share");
  return s?.status === "suspended";
}

export type EnsureInvoiceInput = {
  storeId: number;
  source: InvoiceSource;
  /** `system:billing` for the cron, the seller's user id or the operator's user id: stored on the invoice and its creation event. */
  actor: string;
  /** Explicit period; it must be the next one to invoice. Default: that one, when it is due. */
  periodIndex?: number;
  /** Months to pay for. Another term than the unpaid invoice has replaces that invoice. Default: the unpaid invoice as it is, or the term of the last paid one. */
  termMonths?: SubscriptionTerm;
  /** A person asks: the first period may be invoiced before the trial ends (BILL-7), the cron waits for the lead. */
  early?: boolean;
  now?: Date;
};
export type EnsureInvoiceResult = { kind: "invoice"; invoice: Invoice; created: boolean } | { kind: "covered" } | { kind: "not_due" } | { kind: "vip" } | { kind: "store_suspended" };

const MAX_REFERENCE_TRIES = 5;

/**
 * Void the unpaid invoices of the store (T-197: another term; T-198: VIP, longer trial), except those that already have `keepTerm`. The database function takes
 * the subscription lock and refuses while money may be on its way: an online payment that still runs, or a recorded transfer that waits for its second person, or one the seller says was sent (T-204).
 */
export async function voidPendingInvoices(tx: Executor, reason: "term_changed" | "vip" | "trial_extended" | "lapsed" | "transfer_corrected", actor: string, keepTerm: SubscriptionTerm | null = null): Promise<void> {
  const [row] = (await tx.execute(sql`select subscription_void_pending(${reason}, ${actor}, ${keepTerm}::integer) as result`)) as unknown as { result: string }[];
  if (row!.result === "attempt_live") throw new DomainError("attempt_live", "Instruksi pembayaran masih berlaku. Tunggu kedaluwarsa atau selesaikan percobaannya dulu.");
  if (row!.result === "approval_open") throw new DomainError("approval_open", "Transfer untuk tagihan ini sedang dicatat dan menunggu persetujuan. Tunggu sampai selesai.");
  if (row!.result === "claim_open") throw new DomainError("claim_open", CLAIM_OPEN);
}
/** T-204: said to the seller and to the team alike. */
export const CLAIM_OPEN = "Transfer untuk tagihan ini sedang dicek tim. Tunggu hasilnya dulu.";

/** The term of the last paid subscription invoice: what the cron renews with, 1 month for a first invoice. */
async function lastPaidTerm(tx: Executor, storeId: number): Promise<SubscriptionTerm> {
  const [row] = await tx.select({ term: subscriptionInvoice.termMonths }).from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, storeId), eq(subscriptionInvoice.kind, "subscription"), eq(subscriptionInvoice.status, "paid"))).orderBy(desc(subscriptionInvoice.periodIndex)).limit(1);
  return (row?.term ?? 1) as SubscriptionTerm;
}

/** What the next invoice of a store would be, for the page that offers it. The creator below decides again. */
export type NextInvoice =
  | { kind: "vip" }
  | { kind: "covered"; opensAt: Date; start: string; term: SubscriptionTerm }
  | { kind: "open"; start: string; term: SubscriptionTerm; pending: Invoice | null; offers: (TermOffer & { end: string })[] };
export async function nextInvoice(exec: Executor, storeId: number, now: Date = new Date()): Promise<NextInvoice> {
  return withStore(exec, storeId, async (tx) => {
    const [sub] = await tx.select().from(storeSubscription).where(eq(storeSubscription.storeId, storeId));
    if (!sub) throw new DomainError("not_found", "Toko tidak ditemukan.");
    const { open: vip } = await latestVip(tx, storeId);
    if (vipRuns(vip, now)) return { kind: "vip" as const };
    const anchor = sub.billingAnchorDate;
    const next = nextPeriod(anchor, coveredThrough(sub.currentPeriodEnd, vip, now), now, INVOICE_LEAD_MS);
    const { start } = periodBounds(anchor, next.index);
    const [pending] = await openInvoices(tx, storeId, now);
    const term = (pending?.termMonths ?? (await lastPaidTerm(tx, storeId))) as SubscriptionTerm;
    if (!pending && !next.due && next.index > 0) return { kind: "covered" as const, opensAt: next.opensAt, start, term };
    // The term of the unpaid invoice costs what that invoice says: choosing it again keeps it, also after a price or PPN change.
    const standing = pending && { dppIdr: pending.dppIdr, perMonthIdr: Math.round(pending.dppIdr / pending.termMonths), ppnIdr: pending.ppnIdr, totalIdr: pending.totalIdr };
    const offers = (await termOffers(tx, now)).map((o) => ({ ...o, ...(standing && o.termMonths === pending.termMonths ? { ...standing, savedIdr: o.savedIdr + o.dppIdr - standing.dppIdr } : {}), end: periodBounds(anchor, next.index, o.termMonths).end }));
    return { kind: "open" as const, start: pending?.periodStart ?? start, term, pending: pending ?? null, offers };
  });
}

/**
 * THE invoice creator. The cron, the seller Pay action and the Owner console manual-create all come through here for the
 * first period that is not covered yet, for `termMonths` periods from there, and concurrent calls (any mix of the three, any number) return the same invoice id and the same payment
 * reference: the insert is one `INSERT ... ON CONFLICT DO NOTHING` whose uniqueness is the partial unique indexes of
 * `subscription_invoice` (one non-void invoice per `(store, period_index)`, per `(store, period dates)`, one pending per period) and the exclusion constraint that keeps every period on one invoice whatever the terms, so
 * there is no check-then-insert. A call that loses the race reads the winner's committed row.
 * A collision of the reference alone (12 bits of entropy per millisecond) leaves no row to read and retries with a new reference.
 *
 * The period, the plan snapshot (DPP) and the PPN snapshot are computed here and checked again by the `subscription_invoice_guard`
 * trigger. A period whose end has passed is never invoiced (OPEN-B1, D-20: no back-billing).
 * `exec` may be the app pool (seller Pay) or the platform pool (cron, Owner console); the store context is set here.
 */
export async function ensureSubscriptionInvoice(exec: Executor, input: EnsureInvoiceInput): Promise<EnsureInvoiceResult> {
  const now = input.now ?? new Date();
  return withStore(exec, input.storeId, async (tx) => {
    // First, for every caller: it takes the subscription lock everything below reads under (a later lock upgrade deadlocks two callers), and a lapsed invoice of several
    // months the cron has not closed yet no longer stands on the running period.
    await voidPendingInvoices(tx, "lapsed", input.actor);
    const [sub] = await tx.select().from(storeSubscription).where(eq(storeSubscription.storeId, input.storeId));
    if (!sub) throw new DomainError("not_found", "Langganan toko tidak ditemukan.");
    const { open: vip } = await latestVip(tx, input.storeId);
    if (vipRuns(vip, now)) return { kind: "vip" as const };
    if (input.source === "cron" && (await platformSuspended(tx, input.storeId))) return { kind: "store_suspended" as const };
    const anchor = sub.billingAnchorDate;
    const next = nextPeriod(anchor, coveredThrough(sub.currentPeriodEnd, vip, now), now, INVOICE_LEAD_MS);
    const index = input.periodIndex ?? next.index;
    if (!Number.isInteger(index) || index < 0) throw new DomainError("invalid_period", "Periode tidak valid.");
    if (invoiceLapsed(anchor, index, now)) throw new DomainError("period_lapsed", "Periode ini sudah lewat dan tidak ditagih mundur.");
    if (index < next.index) return { kind: "covered" as const };
    // Wave 3 review: a later period than the next one is never invoiced (it bought years of coverage at the monthly price, a comp without four-eyes).
    if (index > next.index || (input.periodIndex !== undefined && index > 0 && !next.due)) throw new DomainError("period_not_due", "Periode ini belum waktunya ditagih.");
    if (!next.due && index > 0) return { kind: "covered" as const };
    if (!next.due && !input.early && input.periodIndex === undefined) return { kind: "not_due" as const };
    // Only here, past every answer without an invoice: the unpaid one is replaced, never just voided.
    if (input.termMonths) await voidPendingInvoices(tx, "term_changed", input.actor, input.termMonths);
    const term = input.termMonths ?? (await lastPaidTerm(tx, input.storeId));
    const { start, end } = periodBounds(anchor, index, term);
    const [{ now: dbNowText }] = (await tx.execute(sql`select now()::text as now`)) as unknown as { now: string }[];
    const dbNow = new Date(dbNowText!);
    const plan = await effectivePlan(tx, dbNow);
    const dppIdr = planPrice(plan, term);
    const vat = plan.ppnEnabled ? await vatSnapshot(tx, dppIdr, dbNow) : null; // throws TaxRefusal without an effective policy: never an untaxed or guessed invoice
    for (let tries = 0; tries < MAX_REFERENCE_TRIES; tries++) {
      const [row] = await tx
        .insert(subscriptionInvoice)
        .values({
          storeId: input.storeId, number: newReference(now), periodIndex: index, termMonths: term, periodStart: start, periodEnd: end, kind: "subscription", status: "pending", planId: plan.id,
          dppIdr, ppnEnabled: vat !== null, ppnRateBps: vat?.rateBps ?? null, taxPolicyVersionId: vat?.taxPolicyVersionId ?? null,
          taxTypeCode: vat ? "vat_output" : null, taxCategoryCode: vat ? "subscription" : null, ppnIdr: vat?.ppnIdr ?? 0, totalIdr: dppIdr + (vat?.ppnIdr ?? 0),
          dueAt: new Date(Math.max(jakartaMidnight(start).getTime(), now.getTime())), source: input.source, createdBy: input.actor,
        })
        .onConflictDoNothing()
        .returning();
      if (row) return { kind: "invoice" as const, invoice: row, created: true };
      // Conflict: one of the periods already has its invoice (committed by the winner). A conflict on `number` alone finds no row and loops with a new reference.
      const [existing] = await tx
        .select()
        .from(subscriptionInvoice)
        .where(and(eq(subscriptionInvoice.storeId, input.storeId), ne(subscriptionInvoice.status, "void"), sql`${subscriptionInvoice.periodIndex} < ${index + term} and ${subscriptionInvoice.periodIndex} + ${subscriptionInvoice.termMonths} > ${index}`))
        .orderBy(asc(subscriptionInvoice.periodIndex))
        .limit(1);
      if (existing && existing.periodIndex > index) throw new DomainError("conflict", `Tagihan ${existing.number} sudah memuat periode sesudahnya. Batalkan yang itu dulu.`);
      // One live invoice per (store, period) across kinds (`subscription_invoice_period_uq`): a comp'd period is never billed again.
      if (existing?.kind === "comp") return { kind: "covered" as const };
      if (existing) return { kind: "invoice" as const, invoice: existing, created: false };
    }
    throw new Error("could not allocate an invoice reference");
  });
}

const firstPeriodEnd = sql`((select s.billing_anchor_date from store_subscription s where s.store_id = ${subscriptionInvoice.storeId}) + (${subscriptionInvoice.periodIndex} + 1) * interval '1 month')::date`;
/** Whether one invoice lapsed: its own store's anchor decides. */
export async function lapsedInvoice(tx: Executor, invoice: Pick<Invoice, "storeId" | "periodIndex">, now: Date): Promise<boolean> {
  const [sub] = await tx.select({ anchor: storeSubscription.billingAnchorDate }).from(storeSubscription).where(eq(storeSubscription.storeId, invoice.storeId));
  return !sub || invoiceLapsed(sub.anchor, invoice.periodIndex, now);
}

/** Pending, not-yet-lapsed subscription invoices of a store, oldest period first (periods are paid oldest first). */
export async function openInvoices(tx: Executor, storeId: number, now: Date): Promise<Invoice[]> {
  return tx
    .select()
    .from(subscriptionInvoice)
    .where(and(eq(subscriptionInvoice.storeId, storeId), eq(subscriptionInvoice.kind, "subscription"), eq(subscriptionInvoice.status, "pending"), sql`${firstPeriodEnd} > ${jakartaDate(now)}::date`))
    .orderBy(asc(subscriptionInvoice.periodIndex));
}

/**
 * Close every unpaid invoice whose period already ended: `void`, reason `lapsed`. Nothing is back-billed; billing resumes at the first period
 * whose end is in the future and the anchor is kept (OPEN-B1, D-20). An invoice of several months ends here with its first one (`invoiceLapsed`).
 */
export async function closeLapsedInvoices(tx: Tx, storeId: number, now: Date): Promise<Invoice[]> {
  const rows = await tx
    .update(subscriptionInvoice)
    .set({ status: "void", voidedAt: now, voidReason: "lapsed" })
    .where(and(eq(subscriptionInvoice.storeId, storeId), eq(subscriptionInvoice.kind, "subscription"), eq(subscriptionInvoice.status, "pending"), sql`${firstPeriodEnd} <= ${jakartaDate(now)}::date`))
    .returning();
  return rows;
}

export async function listInvoices(exec: Executor, storeId: number, opts: { status?: Invoice["status"]; limit?: number } = {}): Promise<Invoice[]> {
  return withStore(exec, storeId, (tx) =>
    tx
      .select()
      .from(subscriptionInvoice)
      .where(and(eq(subscriptionInvoice.storeId, storeId), ...(opts.status ? [eq(subscriptionInvoice.status, opts.status)] : [])))
      .orderBy(desc(subscriptionInvoice.periodIndex), desc(subscriptionInvoice.createdAt))
      .limit(Math.min(opts.limit ?? 100, 200)),
  );
}

/** One invoice of this store, or null: another store's id is invisible under RLS and filtered again here. */
export async function getInvoice(exec: Executor, storeId: number, invoiceId: string): Promise<Invoice | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(invoiceId)) return null;
  return withStore(exec, storeId, async (tx) => (await tx.select().from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, storeId), eq(subscriptionInvoice.id, invoiceId))))[0] ?? null);
}
