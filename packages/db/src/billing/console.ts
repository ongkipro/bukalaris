import { and, asc, desc, eq, getTableColumns, ilike, inArray, ne, or, sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { z } from "zod";
import { approvedRequest, consumeApproval, liveApproval, payloadHash, requestApproval, type LiveApproval } from "../ops/capabilities-approvals.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import { notifyOwners } from "../ops/jobs/notify.ts";
import { approvalRequest, type FourEyesAction } from "../ops/schema-ops.ts";
import { normaliseEvidenceRef, normalisedEvidenceRef } from "../ledger/transfer.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { platformOperator, store, user } from "../schema.ts";
import { withStore } from "../platform/tenant.ts";
import { resolveTaxPolicy, TaxRefusal } from "../tax/compute.ts";
import { PRICE_STEP_IDR } from "./breakdown.ts";
import { failUnknownAttempt, type SubscriptionAttempt } from "./attempts.ts";
import { billingControls } from "./cycle.ts";
import { invoiceVoidedMail, transferRecordedMail } from "./dunning.ts";
import { CLAIM_OPEN, ensureSubscriptionInvoice, getInvoice, lapsedInvoice, newReference, nextInvoice, openInvoices, type Invoice, type NextInvoice } from "./invoices.ts";
import { coveredThrough, jakartaDate, jakartaMidnight, periodBounds, periodIndexAt, vipRuns, type DerivedState } from "./period.ts";
import { effectivePlan, planPrice, type Plan } from "./plan.ts";
import { appendPlan, applyPrice, lockPlan, pricePayload, priceStart, scheduledPrice, withdrawWaiting, type PlanPriceInput, type ScheduledPrice } from "./price-schedule.ts";
import { billingControl, storeSubscription, subscriptionEvent, subscriptionInvoice, subscriptionPaymentAttempt, subscriptionPlan, subscriptionTransferClaim } from "./schema-billing.ts";
import { PLAN_CODE, GRACE_DAYS_MAX, SUBSCRIPTION_TERMS, TRIAL_DAYS_MAX } from "./settings.ts";
import { applyCoverage, lockSubscription, recordEvent } from "./state.ts";
import { effectiveVatPolicies } from "./vat.ts";
import { billingStateSql, coveredUntilSql, endsFirstSql, latestVip, lockedAtSql } from "./access.ts";
import { pageAt } from "../platform/page.ts";
import { containing, searchText } from "../seller/commerce/search.ts";

// Owner console billing services (SA-09, SA-10, UX-17, T-50). Every function takes the OperatorScope and checks its capability first
// (`billing.read` to read, `billing.manage` to change, `tax.manage` for the PPN switch, IAM-15). The sensitive actions are four-eyes (T-60):
// comp, mark-paid and a price change need an approved request for exactly that payload, consumed in the mutation's own transaction.

const note = z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500);

// ── Reads ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The plan now, its earlier versions, the price that waits for its date and the switches of the billing jobs (tab Paket). */
export async function billingOverview(op: OperatorScope) {
  await requirePlatformCap(op, "billing.read");
  const [plans, waiting, controls] = await Promise.all([op.exec.select().from(subscriptionPlan).orderBy(desc(subscriptionPlan.version)), scheduledPrice(op.exec), billingControls(op.exec)]);
  return { plans, plan: plans[0]!, waiting, controls, now: new Date() };
}

export const BILLING_STORES_PAGE_SIZE = 25;
export const BILLING_STORE_SORTS = ["ends", "name", "id"] as const;
export type BillingStoreSort = (typeof BILLING_STORE_SORTS)[number];
/** One page of the subscriptions (tab Toko; `coveredUntil` null: VIP without an end), with the count of every state under the same search. `ends`: `endsFirstSql`. */
export async function billingStores(op: OperatorScope, { q = "", state, sort = "ends", page = 1, size = BILLING_STORES_PAGE_SIZE }: { q?: string; state?: DerivedState["state"] | undefined; sort?: BillingStoreSort; page?: number; size?: number } = {}) {
  await requirePlatformCap(op, "billing.read");
  const text = searchText(q);
  const found = text ? or(ilike(store.name, containing(text)), ilike(store.slug, containing(text)), /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? eq(store.id, Number(text)) : undefined) : undefined;
  const groups = await op.exec.select({ state: billingStateSql, n: sql<number>`count(*)::int` }).from(storeSubscription).innerJoin(store, eq(store.id, storeSubscription.storeId)).where(found).groupBy(sql`1`);
  const of = (s: DerivedState["state"]) => groups.find((g) => g.state === s)?.n ?? 0;
  const counts = { all: groups.reduce((n, g) => n + g.n, 0), active: of("active"), trial: of("trial"), past_due: of("past_due"), suspended: of("suspended"), vip: of("vip") };
  const total = counts[state ?? "all"];
  const at = pageAt(total, page, size);
  const by = sort === "name" ? [asc(sql`lower(${store.name})`)] : sort === "ends" ? endsFirstSql : [];
  const rows = await op.exec
    .select({ storeId: store.id, name: store.name, slug: store.slug, suspendedAt: store.suspendedAt, state: billingStateSql, coveredUntil: sql<Date | string | null>`${coveredUntilSql}`, lockedAt: sql<Date | string | null>`${lockedAtSql}` })
    .from(storeSubscription)
    .innerJoin(store, eq(store.id, storeSubscription.storeId))
    .where(and(found, state && sql`${billingStateSql} = ${state}`))
    .orderBy(...by, asc(store.id))
    .limit(size)
    .offset(at.offset);
  return { stores: rows.map((r) => ({ ...r, coveredUntil: r.coveredUntil && new Date(r.coveredUntil), lockedAt: r.lockedAt && new Date(r.lockedAt) })), counts, total, page: at.page, pages: at.pages };
}

export type InvoiceDetail = { invoice: Invoice; store: { name: string; slug: string }; attempts: SubscriptionAttempt[]; /** `actorName`: the staff member by name; null for the seller and the jobs. */ events: (typeof subscriptionEvent.$inferSelect & { actorName: string | null })[] };
export async function billingInvoiceDetail(op: OperatorScope, invoiceId: string): Promise<InvoiceDetail> {
  await requirePlatformCap(op, "billing.read");
  if (!z.uuid().safeParse(invoiceId).success) throw new DomainError("not_found", "Tagihan tidak ditemukan.");
  const [invoice] = await op.exec.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, invoiceId));
  if (!invoice) throw new DomainError("not_found", "Tagihan tidak ditemukan.");
  const [shop] = await op.exec.select({ name: store.name, slug: store.slug }).from(store).where(eq(store.id, invoice.storeId));
  const attempts = await op.exec.select().from(subscriptionPaymentAttempt).where(eq(subscriptionPaymentAttempt.invoiceId, invoiceId)).orderBy(desc(subscriptionPaymentAttempt.createdAt));
  const events = await op.exec.select({ ...getTableColumns(subscriptionEvent), actorName: user.name }).from(subscriptionEvent)
    .leftJoin(platformOperator, eq(platformOperator.userId, subscriptionEvent.actor)).leftJoin(user, eq(user.id, platformOperator.userId)).where(eq(subscriptionEvent.invoiceId, invoiceId)).orderBy(asc(subscriptionEvent.id));
  return { invoice, store: shop!, attempts, events };
}

// ── Four-eyes requests (the requester holds `billing.manage`, the approver is another operator) ────────────────────────────────────────────

export type CompInput = { storeId: number; periodIndex: number; requestKey: string };
export type MarkPaidInput = { invoiceId: string; storeId: number; evidence: string; transferDate: string };
const compPayload = (i: CompInput) => ({ storeId: i.storeId, periodIndex: i.periodIndex, requestKey: i.requestKey });
/** What the second person approves: the transfer, and the amount and the period taken from the invoice row, never from the caller. */
const markPaidPayload = (i: MarkPaidInput, invoice: Pick<Invoice, "totalIdr" | "periodStart" | "periodEnd">) => ({
  invoiceId: i.invoiceId, storeId: i.storeId, evidence: i.evidence, transferDate: i.transferDate, amountIdr: invoice.totalIdr, coverageStart: invoice.periodStart, coverageEnd: invoice.periodEnd,
});
/** What the second person approves: the prices, the day they start (null: at once) and the start day of the waiting price they would take the place of. */
const priceRequestPayload = (i: PlanPriceInput & { startsOn: string | null; replacesStart: string | null }) => ({ ...pricePayload(i), startsOn: i.startsOn, replacesStart: i.replacesStart });
const startDay = (p: ScheduledPrice | null) => p && jakartaDate(p.startsAt);

const compInput = z.strictObject({ storeId: z.number().int().positive(), periodIndex: z.number().int().min(0).max(1200), requestKey: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_.:-]+$/), reason: note });
const markPaidInput = z.strictObject({
  invoiceId: z.uuid(), storeId: z.number().int().positive(), evidence: z.string().trim().min(5, "Bukti transfer minimal 5 karakter.").max(200),
  transferDate: z.iso.date("Tanggal transfer tidak valid.").refine((d) => d <= jakartaDate(new Date()), "Tanggal transfer tidak boleh di masa depan."), reason: note,
});
/** T-202: whole hundreds only, or the written 12% x 11/12 could differ by a rupiah from the stored 11% of the price. */
const price = z.number().int().min(1).max(100_000_000).multipleOf(PRICE_STEP_IDR, `Harga harus kelipatan Rp${PRICE_STEP_IDR}.`);
const prices = z.strictObject({ monthlyDppIdr: price, dpp3mIdr: price, dpp6mIdr: price, dpp12mIdr: price });
const priceInput = prices.extend({ startsOn: z.iso.date("Tanggal mulai tidak valid.").nullable().default(null), reason: note });
const storedPrice = prices.extend({ startsOn: z.iso.date().nullable(), replacesStart: z.iso.date().nullable() });
/** T-197: a longer term never costs more per month than the shorter one before it (also a CHECK of `subscription_plan`). */
function refuseDearerTerm(i: PlanPriceInput) {
  SUBSCRIPTION_TERMS.forEach((term, n) => {
    const shorter = SUBSCRIPTION_TERMS[n - 1];
    if (shorter && planPrice(i, term) * shorter > planPrice(i, shorter) * term) throw new DomainError("term_dearer", `Harga ${term} bulan per bulannya lebih mahal dari ${shorter} bulan. Turunkan harganya.`);
  });
}

/** Only a pending subscription invoice whose first period still runs or is still to come: void, paid and comp invoices never, a lapsed period neither (no back-billing). */
async function payableByTransfer(exec: Executor, invoice: Invoice | undefined, now: Date): Promise<Invoice> {
  if (!invoice || invoice.kind !== "subscription" || invoice.status !== "pending") throw new DomainError("not_found", "Tagihan yang menunggu pembayaran tidak ditemukan.");
  if (await lapsedInvoice(exec, invoice, now)) throw new DomainError("period_lapsed", "Periode ini sudah lewat dan tidak ditagih mundur.");
  return invoice;
}

/** Periods are paid oldest first (BILL-7): coverage runs from now to the paid period's end, so a later invoice would give the older unpaid period away. */
async function refuseOlderUnpaid(exec: Executor, invoice: Invoice, now: Date) {
  const [oldest] = await openInvoices(exec, invoice.storeId, now);
  if (oldest && oldest.periodIndex < invoice.periodIndex) throw new DomainError("older_unpaid", `Tagihan ${oldest.number} untuk periode sebelumnya belum dibayar. Catat atau batalkan yang itu dulu.`);
}

/**
 * One bank transfer settles one invoice: the reference may not stand on another paid one, of any store, however it is spelled. Runs outside a store's
 * context. In the paying transaction the lock makes a second invoice with the same reference wait for the first.
 */
async function refuseUsedTransfer(exec: Executor, i: Pick<MarkPaidInput, "invoiceId" | "evidence">, lock = false) {
  const ref = normaliseEvidenceRef(i.evidence);
  if (lock) await exec.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing.transfer:${ref}`}, 0))`);
  const [used] = await exec.select({ number: subscriptionInvoice.number }).from(subscriptionInvoice)
    .where(and(eq(subscriptionInvoice.settlementSource, "bookkeeping"), ne(subscriptionInvoice.id, i.invoiceId), eq(normalisedEvidenceRef(subscriptionInvoice.settlementRef), ref))).limit(1);
  if (used) throw new DomainError("transfer_used", `Rujukan transfer ini sudah dipakai untuk tagihan ${used.number}. Bila satu transfer memang untuk dua periode, tambahkan keterangan seperti "bagian 2".`);
}

async function request(op: OperatorScope, actionKey: FourEyesAction, targetKind: string, targetId: string, payload: unknown, reason: string) {
  await requirePlatformCap(op, "billing.manage");
  return requestApproval(op, { actionKey, targetKind, targetId, payload, reason });
}
export async function requestCompApproval(op: OperatorScope, raw: unknown) {
  const i = compInput.parse(raw);
  return request(op, "billing.comp", "store", String(i.storeId), compPayload(i), i.reason);
}
export async function requestMarkPaidApproval(op: OperatorScope, raw: unknown) {
  const i = markPaidInput.parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const [invoice] = await op.exec.select().from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, i.storeId), eq(subscriptionInvoice.id, i.invoiceId)));
  const now = new Date();
  const payable = await payableByTransfer(op.exec, invoice, now);
  await refuseOlderUnpaid(op.exec, payable, now);
  await refuseUsedTransfer(op.exec, i);
  return request(op, "billing.mark_paid", "invoice", i.invoiceId, markPaidPayload(i, payable), i.reason);
}
export async function requestPlanPriceApproval(op: OperatorScope, raw: unknown) {
  const i = priceInput.parse(raw);
  refuseDearerTerm(i);
  await requirePlatformCap(op, "billing.manage");
  const now = new Date();
  priceStart(await effectivePlan(op.exec, now), i, i.startsOn, now); // said now already; what counts is the same check when it is run
  return request(op, "billing.plan_price", "plan", PLAN_CODE, priceRequestPayload({ ...i, replacesStart: startDay(await scheduledPrice(op.exec)) }), i.reason);
}

/** The open price request, with what was asked. A request from before the terms (T-197) or the start date (T-206) cannot run and counts as none. */
export async function planPriceRequest(op: OperatorScope) {
  const found = await liveApproval(op, priceSubject);
  const payload = storedPrice.safeParse(found?.payload);
  return found && payload.success ? { ...found, payload: payload.data } : null;
}
const priceSubject = { actionKey: "billing.plan_price", targetKind: "plan", targetId: PLAN_CODE } as const;
/** Run an approved price with exactly the price and the reason that were approved. */
export async function changeApprovedPlanPrice(op: OperatorScope, raw: unknown): Promise<Plan | ScheduledPrice> {
  const { approvalId } = z.strictObject({ approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, approvalId, priceSubject, storedPrice);
  const { replacesStart: _, ...asked } = payload; // read again under the lock: another waiting price than the approved one fails the hash
  return changePlanPrice(op, { ...asked, reason, approvalId });
}

/** The open mark-paid request of one invoice, with what was asked. A request from before a transfer extended the period (T-195) cannot run and counts as none. */
export async function markPaidRequest(op: OperatorScope, invoiceId: string) {
  const found = await liveApproval(op, markPaidSubject(invoiceId));
  const payload = storedMarkPaid.safeParse(found?.payload);
  return found && payload.success ? { ...found, payload: payload.data } : null;
}
const storedMarkPaid = markPaidInput.omit({ reason: true }).extend({ amountIdr: z.number(), coverageStart: z.string(), coverageEnd: z.string() });
const markPaidSubject = (invoiceId: string) => ({ actionKey: "billing.mark_paid", targetKind: "invoice", targetId: invoiceId }) as const;
/** Run an approved mark-paid of THIS invoice with exactly the transfer and the reason that were approved; nothing is read from a form. */
export async function markApprovedInvoicePaid(op: OperatorScope, raw: unknown): Promise<Invoice> {
  const i = z.strictObject({ invoiceId: z.uuid(), approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, i.approvalId, markPaidSubject(i.invoiceId), storedMarkPaid);
  if (payload.invoiceId !== i.invoiceId) throw new DomainError("approval_invalid", "Persetujuan ini bukan untuk tagihan ini.");
  const { invoiceId, storeId, evidence, transferDate } = payload; // the amount and the period come from the invoice again, under the lock
  return markInvoicePaidByTransfer(op, { invoiceId, storeId, evidence, transferDate, reason, approvalId: i.approvalId });
}

// ── Manual create (one invoice creator, the Owner console entry point) ──────────────────────────────────────────────────────────────────────

/** The next invoice of a store through the same creator the cron and seller Pay use: an existing one is returned, one of another term is replaced, never duplicated. */
export async function createInvoiceAsOperator(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ storeId: z.number().int().positive(), termMonths: z.literal([...SUBSCRIPTION_TERMS]).optional(), reason: note }).parse(raw);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.invoice.create", targetKind: "store", targetId: String(i.storeId), reason: i.reason, reasonCode: "manual_invoice" }, (tx) =>
    ensureSubscriptionInvoice(tx, { storeId: i.storeId, source: "operator", actor: op.userId, early: true, ...(i.termMonths ? { termMonths: i.termMonths } : {}) }),
  );
}
/** What `createInvoiceAsOperator` can be asked for now: the period, the four terms with their price and the unpaid invoice that stands. */
export async function operatorNextInvoice(op: OperatorScope, storeId: number): Promise<NextInvoice> {
  await requirePlatformCap(op, "billing.manage");
  return nextInvoice(op.exec, storeId);
}

/**
 * Comp grant (four-eyes `billing.comp`): an audited Rp0 `kind=comp` invoice with explicit covered period. It voids a conflicting UNPAID invoice that
 * contains the period first and refuses a period that is already paid (paid history is not rewritten); it creates no revenue, no provider instruction and no
 * seller ledger entry. Replaying the same `requestKey` returns the same invoice without consuming another approval.
 */
/** Refuses while any of these invoices has a payment instruction that could still take money (pending or unknown, not failed, not expired). */
async function refuseLiveAttempt(stx: Executor, invoiceIds: string[]) {
  if (invoiceIds.length === 0) return;
  // The row lock waits for a Pay that is being written (its foreign key holds the invoice), so the check sees that attempt; a later Pay waits here and reads the new status.
  await stx.select({ id: subscriptionInvoice.id }).from(subscriptionInvoice).where(inArray(subscriptionInvoice.id, invoiceIds)).orderBy(subscriptionInvoice.id).for("update");
  const [live] = await stx
    .select({ id: subscriptionPaymentAttempt.id })
    .from(subscriptionPaymentAttempt)
    .where(and(inArray(subscriptionPaymentAttempt.invoiceId, invoiceIds), sql`${subscriptionPaymentAttempt.status} in ('pending','unknown') and ${subscriptionPaymentAttempt.requestState} <> 'failed' and (${subscriptionPaymentAttempt.requestState} <> 'accepted' or ${subscriptionPaymentAttempt.expiresAt} > now())`))
    .limit(1);
  if (live) throw new DomainError("attempt_live", "Instruksi pembayaran masih berlaku. Tunggu kedaluwarsa atau selesaikan percobaannya dulu.");
}

/** T-197: a comp gives one month, the unpaid invoice it replaces may be a year that is already transferred: refuses while that transfer waits for its second person or its run. */
export async function refuseOpenTransfer(stx: Executor, invoiceIds: string[], message = "Transfer untuk tagihan ini sedang dicatat dan menunggu persetujuan. Tunggu sampai selesai.") {
  if (invoiceIds.length === 0) return;
  const [open] = await stx.select({ id: approvalRequest.id }).from(approvalRequest).where(and(eq(approvalRequest.actionKey, "billing.mark_paid"), inArray(approvalRequest.targetId, invoiceIds), inArray(approvalRequest.status, ["pending", "approved"]), sql`${approvalRequest.expiresAt} > now()`)).limit(1);
  if (open) throw new DomainError("approval_open", message);
}

/** T-204: the team answers a seller who says the money was sent before that invoice is taken away. */
async function refuseOpenClaim(stx: Executor, invoiceIds: string[]) {
  if (invoiceIds.length === 0) return;
  const [open] = await stx.select({ id: subscriptionTransferClaim.id }).from(subscriptionTransferClaim).where(and(inArray(subscriptionTransferClaim.invoiceId, invoiceIds), eq(subscriptionTransferClaim.status, "open"))).limit(1);
  if (open) throw new DomainError("claim_open", CLAIM_OPEN);
}

export async function grantComp(op: OperatorScope, raw: unknown): Promise<Invoice> {
  const { approvalId, ...rest } = z.looseObject({ approvalId: z.number().int().positive() }).parse(raw);
  const i = compInput.parse(rest);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.comp.grant", targetKind: "store", targetId: String(i.storeId), reason: i.reason, reasonCode: "comp_grant" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      const sub = await lockSubscription(stx, i.storeId);
      const [again] = await stx.select().from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, i.storeId), eq(subscriptionInvoice.compRequestKey, i.requestKey)));
      if (again) return again;
      await consumeApproval(tx, op, { approvalId, actionKey: "billing.comp", targetKind: "store", targetId: String(i.storeId), payloadSha256: payloadHash(compPayload(i)) });
      const { open: vip } = await latestVip(stx, i.storeId);
      if (vipRuns(vip, now)) throw new DomainError("vip", "Toko ini VIP, sudah gratis. Tidak perlu comp.");
      const { start, end } = periodBounds(sub.billingAnchorDate, i.periodIndex);
      if (jakartaMidnight(end) <= now) throw new DomainError("period_lapsed", "Periode ini sudah lewat dan tidak ditagih mundur.");
      const existing = await stx.select().from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, i.storeId), sql`${subscriptionInvoice.periodIndex} <= ${i.periodIndex} and ${subscriptionInvoice.periodIndex} + ${subscriptionInvoice.termMonths} > ${i.periodIndex}`, sql`${subscriptionInvoice.status} <> 'void'`));
      if (existing.some((e) => e.status === "paid")) throw new DomainError("already_paid", "Periode ini sudah dibayar atau sudah diberi comp; riwayat pembayaran tidak diubah. Untuk memperpanjang masa aktif, ajukan comp untuk periode berikutnya.");
      // Covered without an invoice: the time given back after a VIP (T-198). A comp there would add nothing.
      if (jakartaMidnight(end) <= (coveredThrough(sub.currentPeriodEnd, vip, now) ?? 0)) throw new DomainError("already_covered", "Masa aktif toko ini sudah mencakup periode itu. Ajukan masa gratis untuk periode berikutnya.");
      await refuseLiveAttempt(stx, existing.map((e) => e.id)); // T-50 review: a comp must not void an invoice the seller may be paying right now
      await refuseOpenTransfer(stx, existing.map((e) => e.id));
      await refuseOpenClaim(stx, existing.map((e) => e.id));
      for (const e of existing) {
        await stx.update(subscriptionInvoice).set({ status: "void", voidedAt: now, voidReason: "comp_replaced" }).where(eq(subscriptionInvoice.id, e.id));
        await recordEvent(stx, { storeId: i.storeId, kind: "invoice_voided", actor: op.userId, invoiceId: e.id, fromStatus: "pending", toStatus: "void", detail: { reason: "comp_replaced" } });
      }
      const plan = await effectivePlan(stx, now);
      const [comp] = await stx
        .insert(subscriptionInvoice)
        .values({
          storeId: i.storeId, number: newReference(now), periodIndex: i.periodIndex, periodStart: start, periodEnd: end, kind: "comp", status: "paid", planId: plan.id, dppIdr: 0, ppnEnabled: false, ppnIdr: 0, totalIdr: 0,
          dueAt: jakartaMidnight(start), paidAt: now, source: "comp", createdBy: op.userId, reason: i.reason, settlementSource: "comp", settlementRef: i.requestKey, settledBy: op.userId, compRequestKey: i.requestKey,
        })
        .returning();
      await applyCoverage(stx, { storeId: i.storeId, invoice: comp!, source: "comp", ref: i.requestKey, actor: op.userId, now });
      return (await getInvoice(stx, i.storeId, comp!.id))!;
    }),
  );
}

// ── The same grant from the store's own page (C18) ───────────────────────────────────────────────────────────────────────────────────────────
// Only what the operator used to type is filled in: the store is the page, the period is derived here, the approval number is found by the store.
// The request, the second person, the payload hash, the audit and every refusal are the functions above, unchanged.

export type CompPeriod = { periodIndex: number; start: string; end: string };
export type CompState = {
  /** The first period, from the one running now, that is neither paid nor comped nor covered by the time given back after a VIP. */
  next: CompPeriod;
  /** The open request about this store. `step` says what the reader can do with it. */
  request: (CompPeriod & Omit<LiveApproval, "payload">) | null;
};

/** One key per store and period, so a repeated request or grant of a period stays one. */
export const compRequestKey = (storeId: number, periodIndex: number) => `comp-${storeId}-p${periodIndex}`;

export async function compState(op: OperatorScope, storeId: number): Promise<CompState> {
  await requirePlatformCap(op, "billing.manage");
  const [sub] = await op.exec.select({ anchor: storeSubscription.billingAnchorDate, currentPeriodEnd: storeSubscription.currentPeriodEnd }).from(storeSubscription).where(eq(storeSubscription.storeId, storeId));
  if (!sub) throw new DomainError("not_found", "Toko tidak ditemukan.");
  const settled = new Set((await op.exec.select({ k: subscriptionInvoice.periodIndex, months: subscriptionInvoice.termMonths }).from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, storeId), eq(subscriptionInvoice.status, "paid")))).flatMap((r) => Array.from({ length: r.months }, (_, n) => r.k + n)));
  const now = new Date();
  const covered = coveredThrough(sub.currentPeriodEnd, (await latestVip(op.exec, storeId)).open, now) ?? 0;
  const taken = (k: number) => settled.has(k) || jakartaMidnight(periodBounds(sub.anchor, k).end) <= covered;
  let k = Math.max(0, periodIndexAt(sub.anchor, jakartaDate(now)));
  while (taken(k)) k++;
  const found = await liveApproval(op, compSubject(storeId));
  const asked = found ? storedComp.parse(found.payload).periodIndex : 0;
  const live = found && !taken(asked) ? found : null; // paid or covered meanwhile: that request can no longer run
  return {
    next: { periodIndex: k, ...periodBounds(sub.anchor, k) },
    request: live && { id: live.id, step: live.step, status: live.status, reason: live.reason, expiresAt: live.expiresAt, periodIndex: asked, ...periodBounds(sub.anchor, asked) },
  };
}
const storedComp = compInput.omit({ reason: true });
const compSubject = (storeId: number) => ({ actionKey: "billing.comp", targetKind: "store", targetId: String(storeId) }) as const;

/** Ask for the next free period of a store. `shownPeriod` is the one the operator read on the page: when another became the next one meanwhile, nothing is asked. */
export async function requestNextComp(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ storeId: z.number().int().positive(), shownPeriod: z.number().int().min(0).max(1200), reason: note }).parse(raw);
  const { next } = await compState(op, i.storeId);
  if (vipRuns((await latestVip(op.exec, i.storeId)).open, new Date())) throw new DomainError("vip", "Toko ini VIP, sudah gratis. Tidak perlu masa gratis.");
  if (next.periodIndex !== i.shownPeriod) throw new DomainError("conflict", "Periode berikutnya sudah berubah. Muat ulang halaman, lalu ajukan lagi.");
  return requestCompApproval(op, { storeId: i.storeId, periodIndex: next.periodIndex, requestKey: compRequestKey(i.storeId, next.periodIndex), reason: i.reason });
}

/** Run an approved request of THIS store with exactly the payload and the reason that were approved; `grantComp` checks the hash, the requester and the period again. */
export async function grantApprovedComp(op: OperatorScope, raw: unknown): Promise<Invoice> {
  const i = z.strictObject({ storeId: z.number().int().positive(), approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload: approved, reason } = await approvedRequest(op.exec, op, i.approvalId, compSubject(i.storeId), storedComp);
  if (approved.storeId !== i.storeId) throw new DomainError("approval_invalid", "Persetujuan ini bukan untuk toko ini.");
  return grantComp(op, { ...approved, approvalId: i.approvalId, reason });
}

/**
 * A subscription invoice paid by bank transfer (four-eyes `billing.mark_paid`, T-195): records who, why, the transfer reference and its date, and extends
 * coverage by exactly the invoice's stored period, once, through `applyCoverage` with settlement source `bookkeeping`. The approved text must match the
 * amount and the period of the invoice as it stands now. Refused while the reference stands on another paid invoice, an older period is unpaid or an online payment of the invoice could still take money. No provider evidence is made up
 * and `store.suspended_at` is untouched.
 */
export async function markInvoicePaidByTransfer(op: OperatorScope, raw: unknown): Promise<Invoice> {
  const { approvalId, ...rest } = z.looseObject({ approvalId: z.number().int().positive() }).parse(raw);
  const i = markPaidInput.parse(rest);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.invoice.mark_paid", targetKind: "invoice", targetId: i.invoiceId, reason: i.reason, reasonCode: "bookkeeping_paid" }, async (tx) => {
    await refuseUsedTransfer(tx, i, true);
    return withStore(tx, i.storeId, async (stx) => {
      await lockSubscription(stx, i.storeId);
      // The row lock also waits for a payment attempt that is being inserted, so the check below sees it, and a later one is refused (`ensureLiveAttempt`).
      const [row] = await stx.select().from(subscriptionInvoice).where(and(eq(subscriptionInvoice.storeId, i.storeId), eq(subscriptionInvoice.id, i.invoiceId))).for("update");
      const invoice = await payableByTransfer(stx, row, now);
      await refuseOlderUnpaid(stx, invoice, now);
      await consumeApproval(tx, op, { approvalId, actionKey: "billing.mark_paid", targetKind: "invoice", targetId: i.invoiceId, payloadSha256: payloadHash(markPaidPayload(i, invoice)) });
      await refuseLiveAttempt(stx, [invoice.id]);
      await recordEvent(stx, { storeId: i.storeId, kind: "invoice_marked_paid", actor: op.userId, invoiceId: invoice.id, fromStatus: "pending", toStatus: "paid", detail: { source: "bookkeeping", entitlement: true, transferDate: i.transferDate } });
      await applyCoverage(stx, { storeId: i.storeId, invoice, source: "bookkeeping", ref: i.evidence, actor: op.userId, now });
      await stx.update(subscriptionTransferClaim).set({ status: "recorded", endedBy: op.userId, endedAt: now }).where(and(eq(subscriptionTransferClaim.invoiceId, invoice.id), eq(subscriptionTransferClaim.status, "open")));
      const [paid] = await stx.select({ name: store.name, until: storeSubscription.currentPeriodEnd }).from(store).innerJoin(storeSubscription, eq(storeSubscription.storeId, store.id)).where(eq(store.id, i.storeId));
      const mail = transferRecordedMail({ storeName: paid!.name, invoice, transferDate: i.transferDate, activeUntil: paid!.until! });
      await notifyOwners(stx, i.storeId, mail.subject, mail.text); // an answer to the seller's own payment, not a reminder: the dunning switch does not stop it
      return (await getInvoice(stx, i.storeId, invoice.id))!;
    });
  });
}

/**
 * Void a PENDING invoice (a wrong amount can then be re-issued for the same period, DATA-10). Refused while its payment instruction is still live
 * (an accepted, unexpired attempt): taking money for a void invoice is the failure this prevents. The owners get a mail with the reason, which also stands on the invoice.
 */
export async function voidInvoiceAsOperator(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ invoiceId: z.uuid(), storeId: z.number().int().positive(), reason: note }).parse(raw);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.invoice.void", targetKind: "invoice", targetId: i.invoiceId, reason: i.reason, reasonCode: "invoice_void" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      await lockSubscription(stx, i.storeId);
      await refuseLiveAttempt(stx, [i.invoiceId]);
      await refuseOpenTransfer(stx, [i.invoiceId]);
      await refuseOpenClaim(stx, [i.invoiceId]);
      const [row] = await stx
        .update(subscriptionInvoice)
        .set({ status: "void", voidedAt: now, voidReason: i.reason })
        .where(and(eq(subscriptionInvoice.storeId, i.storeId), eq(subscriptionInvoice.id, i.invoiceId), eq(subscriptionInvoice.kind, "subscription"), eq(subscriptionInvoice.status, "pending")))
        .returning();
      if (!row) throw new DomainError("not_found", "Tagihan yang menunggu pembayaran tidak ditemukan.");
      await recordEvent(stx, { storeId: i.storeId, kind: "invoice_voided", actor: op.userId, invoiceId: row.id, fromStatus: "pending", toStatus: "void", detail: { reason: i.reason } });
      const [shop] = await stx.select({ name: store.name }).from(store).where(eq(store.id, i.storeId));
      const mail = invoiceVoidedMail({ storeName: shop!.name, invoice: row, reason: i.reason });
      await notifyOwners(stx, i.storeId, mail.subject, mail.text);
      return row;
    }),
  );
}

/** An attempt stuck `unknown` (the provider could not be asked) leaves the live set only by an operator's decision (`billing.manage`, audited). */
export async function failUnknownAttemptAsOperator(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ attemptId: z.uuid(), storeId: z.number().int().positive(), reason: note }).parse(raw);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.attempt.fail_unknown", targetKind: "attempt", targetId: i.attemptId, reason: i.reason, reasonCode: "attempt_unknown_resolved" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      await lockSubscription(stx, i.storeId);
      return failUnknownAttempt(stx, i.storeId, i.attemptId, op.userId);
    }),
  );
}

// ── Plan / configuration versions ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * New DPP prices of the four terms: four-eyes `billing.plan_price`. Prospective: only invoices created after the new version's instant carry it; issued invoices keep their snapshot.
 * T-206: a dearer term needs a start day (`applyPrice`); the price then waits and the present one stays.
 */
export async function changePlanPrice(op: OperatorScope, raw: unknown): Promise<Plan | ScheduledPrice> {
  const { approvalId, ...rest } = z.looseObject({ approvalId: z.number().int().positive() }).parse(raw);
  const i = priceInput.parse(rest);
  refuseDearerTerm(i);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.plan.price", targetKind: "plan", targetId: PLAN_CODE, reason: i.reason, reasonCode: "plan_price" }, async (tx) => {
    await lockPlan(tx);
    await consumeApproval(tx, op, { approvalId, actionKey: "billing.plan_price", targetKind: "plan", targetId: PLAN_CODE, payloadSha256: payloadHash(priceRequestPayload({ ...i, replacesStart: startDay(await scheduledPrice(tx)) })) });
    return applyPrice(tx, op, i);
  });
}

/** Takes back the price that waits for its date (`billing.manage`, audited): the present price simply stays, so no second person is asked. */
export async function withdrawScheduledPrice(op: OperatorScope, raw: unknown): Promise<void> {
  const i = z.strictObject({ reason: note }).parse(raw);
  await consoleMutation(op, { capability: "billing.manage", action: "billing.plan.price_withdraw", targetKind: "plan", targetId: PLAN_CODE, reason: i.reason, reasonCode: "plan_price_withdraw" }, async (tx) => {
    await lockPlan(tx);
    if (!(await withdrawWaiting(tx, op))) throw new DomainError("no_scheduled_price", "Tidak ada harga terjadwal. Mungkin sudah berlaku atau sudah dibatalkan.");
  });
}

/** Trial and grace days (`billing.manage`, audited; not a price). Trial days apply to stores created afterwards; grace days to coverage that ends afterwards. */
export async function changePlanDays(op: OperatorScope, raw: unknown): Promise<Plan> {
  const i = z.strictObject({ trialDays: z.number().int().min(0).max(TRIAL_DAYS_MAX), graceDays: z.number().int().min(0).max(GRACE_DAYS_MAX), reason: note }).parse(raw);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.plan.days", targetKind: "plan", targetId: PLAN_CODE, reason: i.reason, reasonCode: "plan_days" }, (tx) => appendPlan(tx, { trialDays: i.trialDays, graceDays: i.graceDays }, { reason: i.reason, createdBy: op.userId }));
}

/**
 * The global PPN switch (D-17): `tax.manage`, a confirmation and a required reason, audited, NOT four-eyes and no PKP gate. It is prospective (a new plan
 * version effective now: issued invoices keep their snapshot). Switching ON needs an effective confirmed `vat_output` policy for the subscription line
 * (T-65); with none the switch REFUSES, and the rate is always that policy's value, never a constant.
 */
export async function setPpnSwitch(op: OperatorScope, raw: unknown): Promise<Plan> {
  const i = z.strictObject({ enabled: z.boolean(), confirmed: z.literal(true, { error: "Konfirmasi wajib dicentang." }), reason: note }).parse(raw);
  return consoleMutation(op, { capability: "tax.manage", action: i.enabled ? "billing.ppn.enable" : "billing.ppn.disable", targetKind: "plan", targetId: PLAN_CODE, reason: i.reason, reasonCode: "ppn_switch" }, async (tx) => {
    const current = await effectivePlan(tx, new Date());
    if (current.ppnEnabled === i.enabled) throw new DomainError("unchanged", `PPN sudah ${i.enabled ? "menyala" : "mati"}.`);
    if (i.enabled) {
      const asOf = jakartaDate(new Date());
      try {
        const policy = resolveTaxPolicy(await effectiveVatPolicies(tx, asOf), "vat_output", "subscription", asOf);
        if (policy.rateMethod !== "per_payment" || policy.brackets.length !== 1 || policy.brackets[0]!.up_to_idr !== null) throw new TaxRefusal("policy_invalid");
      } catch (err) {
        if (err instanceof TaxRefusal) throw new DomainError("ppn_no_policy", err.code === "no_effective_policy" ? "PPN tidak bisa dinyalakan: belum ada kebijakan PPN keluaran (vat_output) yang berlaku dan terkonfirmasi. Masukkan tarif sebagai kebijakan pajak berlaku-tanggal lebih dulu." : "PPN tidak bisa dinyalakan: kebijakan PPN keluaran yang berlaku tidak berbentuk satu tarif tetap.");
        throw err;
      }
    }
    return appendPlan(tx, { ppnEnabled: i.enabled }, { reason: i.reason, createdBy: op.userId });
  });
}

/** Billing controls: the post-restore job freeze and the dunning switch (`billing.manage`, audited). Dunning stays off until real mail delivery has evidence. */
export async function setBillingControls(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ jobsFrozen: z.boolean().optional(), dunningEnabled: z.boolean().optional(), reason: note }).parse(raw);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.controls", targetKind: "billing", targetId: "controls", reason: i.reason, reasonCode: "billing_controls" }, async (tx) => {
    const [row] = await tx
      .update(billingControl)
      .set({ ...(i.jobsFrozen === undefined ? {} : { jobsFrozen: i.jobsFrozen }), ...(i.dunningEnabled === undefined ? {} : { dunningEnabled: i.dunningEnabled }), reason: i.reason, changedBy: op.userId, changedAt: new Date() })
      .where(eq(billingControl.id, 1))
      .returning();
    return row!;
  });
}
