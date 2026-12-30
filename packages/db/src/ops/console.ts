import { and, desc, eq, gte, ilike, inArray, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor, Tx } from "../client.ts";
import { auditLog, mailOutbox, platformOperator, store, storeSubscription, user } from "../schema.ts";
import { containing } from "../platform/page.ts";
import { DomainError, operatorScope, type OperatorScope } from "../platform/scoped.ts";
import { gatewayEnabled } from "../payments/gateway.ts";
import { sellingBlockers } from "../payments/setup-checklist.ts";
import { holdsCapability, operatorCapabilities, requirePlatformCap } from "./capabilities.ts";
import { billingStateSql } from "../billing/access.ts";
import { billingControls } from "../billing/cycle.ts";
import { subscriptionFaktur, subscriptionInvoice } from "../billing/schema-billing.ts";
import { consoleInvoices } from "../billing/console-invoices.ts";
import { fakturRegister, paidOnSql } from "../billing/faktur.ts";
import { openTransferClaims } from "../billing/transfer-claim.ts";
import { card } from "./console-card.ts";
import { consoleNewStores, consoleOrders, subscriptionFigures, type OrderDays } from "./console-figures.ts";
import { consoleRoute } from "./console-routes.ts";
import { withPersonalDataAccess } from "./console-access.ts";
import { maskEmail } from "./accounts-governance.ts";
import { auditOfStore, auditView, isOpaqueId, type AuditEntry } from "./console-redaction.ts";
import { LOGGED_EVENTS, scrubText } from "./ops.ts";
import { approvalRequest, fourEyesRule, FOUR_EYES_MATRIX, PLATFORM_CAPABILITIES, type PlatformCapability } from "./schema-ops.ts";
import { ISSUE_STATUSES, issueReport } from "./schema-console.ts";
import { CASE_STATUSES, supportCase } from "./schema-governance.ts";
import { RISK_RULES, riskQueue } from "./accounts-governance-stores.ts";
import { deadLetters, jobLagByKind, MAIL_KIND, MAIL_KINDS, UNKNOWN_MAILS, type DeadLetterFilter, type DeadLetterPage, type KindLag, type MailKind } from "./jobs/observability.ts";
import { job } from "./jobs/schema-jobs.ts";
import { cleanupHealth, schedulerHealth, type CleanupHealth, type SchedulerHealth } from "./jobs/scheduler.ts";
import { listAffiliateArrears } from "./affiliate-arrears.ts";
import { consoleSellerTerms } from "../platform/terms.ts";

/** Raw driver rows and aggregates return timestamps as text; a Date is what every caller of this module expects. */
const toDate = (v: Date | string | null | undefined) => (v == null ? null : new Date(v));
// Owner console services (T-62). Every function takes the OperatorScope and calls `requirePlatformCap` first.

/**
 * The request boundary of the console. The caller supplies only the user id of a verified session: the operator row and
 * the grant rows are read again here, the route template must be registered and active (P1), and a refusal writes a denial
 * audit row. Nothing in a cookie or a previous request is believed.
 */
export async function authorizeConsole(exec: Executor, userId: string, template: string, capability?: PlatformCapability) {
  const op = await operatorScope(exec, userId);
  if (!op) {
    await exec.insert(auditLog).values({ actorUserId: userId, action: "console.denied", subjectKind: "route", subjectId: template.slice(0, 200), outcome: "denied", reason: "not_operator" });
    throw new DomainError("operator_inactive", "Sesi ini tidak lagi memiliki akses Owner console. Keluar dan masuk kembali.");
  }
  const route = consoleRoute(template);
  if (!route || route.phase !== "P1") {
    await exec.insert(auditLog).values({ actorUserId: userId, action: "console.denied", subjectKind: "route", subjectId: template.slice(0, 200), outcome: "denied", reason: "unlisted_or_dormant_route" });
    throw new DomainError("not_found", "Halaman tidak ditemukan.");
  }
  const caps = await operatorCapabilities(exec, userId);
  // A page names its own capability when its routes accept several (approvals, ops); otherwise the first one the operator holds.
  const needed = capability ?? route.capabilities.find((c) => caps.includes(c)) ?? route.capabilities[0]!;
  // A passive route stamps no use on the grant (SA-39); a refusal is written down like any other.
  if (!route.passive || !caps.includes(needed)) await requirePlatformCap(op, needed);
  return { op, caps, route };
}

/** The store a mutation was about, so the audit of that store holds it: the target itself, or the store of the invoice or faktur. */
async function targetStore(tx: Tx, kind: string, id: string): Promise<number | null> {
  if (kind === "store") return Number(id);
  const [r] = kind === "invoice" ? await tx.select({ storeId: subscriptionInvoice.storeId }).from(subscriptionInvoice).where(eq(subscriptionInvoice.id, id))
    : kind === "subscription_faktur" ? await tx.select({ storeId: subscriptionFaktur.storeId }).from(subscriptionFaktur).where(eq(subscriptionFaktur.id, Number(id))) : [];
  return r?.storeId ?? null;
}
/**
 * The one wrapper of a console mutation (UX-22 slice 4): capability first, a reason code and reason, then the change and its
 * audit row (actor, capability, target, case, reason code, outcome) in the SAME transaction. When the audit row cannot be
 * written the whole mutation rolls back, so no change is ever without its audit row.
 */
export async function consoleMutation<T>(
  op: OperatorScope,
  input: { capability: PlatformCapability; action: string; targetKind: string; /** From the result when the change makes the record. */ targetId: string | ((result: T) => string); reason: string; reasonCode: string; caseId?: string },
  mutate: (tx: Tx) => Promise<T>,
): Promise<T> {
  await requirePlatformCap(op, input.capability);
  if (!input.reason.trim() || !/^[a-z][a-z0-9_.-]{1,63}$/.test(input.reasonCode)) throw new DomainError("reason_required", "Kode alasan dan alasan wajib diisi.");
  return op.exec.transaction(async (tx) => {
    const stillHeld = async () => {
      if (!(await holdsCapability(tx, op.userId, input.capability))) throw new DomainError("forbidden", `Akses ditolak: butuh izin ${input.capability}.`);
    };
    // Checked inside the transaction, and again after the change just before its audit row: a grant revoked meanwhile
    // (another request, committed) aborts the whole mutation instead of letting an already-revoked operator finish.
    await stillHeld();
    const result = await mutate(tx);
    await stillHeld();
    const subjectId = typeof input.targetId === "string" ? input.targetId : input.targetId(result);
    await tx.insert(auditLog).values({
      actorUserId: op.userId,
      actorCapability: input.capability,
      action: input.action,
      subjectKind: input.targetKind,
      subjectId,
      storeId: await targetStore(tx, input.targetKind, subjectId),
      caseId: input.caseId ?? null,
      purposeCode: input.reasonCode,
      reason: scrubText(input.reason),
      accessLevel: "write",
      outcome: "allowed",
    });
    return result;
  });
}

// ── Dashboard SA-14 ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * SA-14 subscription revenue (BILL-7) for the current month in WIB (D-73). Invoiced: subscription invoices created this month that
 * are not void. Paid: subscription invoices whose money arrived this month (`paidOnSql`, as in the faktur register), whenever they were issued. Comp is not revenue: a comp grant is a `comp`
 * invoice, and a subscription invoice cannot be settled by comp (`subscription_invoice_subscription_chk`). DPP and PPN apart; PPN
 * only for a holder of a `tax.*` capability, since no tax KPI appears without one.
 */
async function subscriptionRevenue(op: OperatorScope, withPpn: boolean) {
  // lazy: scans subscription_invoice (one row per store and month, no index on created_at or paid_at); index both when the table outgrows a dashboard read (D-73).
  const [r] = await op.exec.execute<{ since: Date | string; invoiced: number; invoiced_dpp: string; invoiced_ppn: string; paid: number; paid_dpp: string; paid_ppn: string }>(sql`
    with m as (select date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' as since, date_trunc('month', now() at time zone 'Asia/Jakarta')::date as first)
    select m.since,
      count(i.id) filter (where i.created_at >= m.since and i.status <> 'void')::int as invoiced,
      coalesce(sum(i.dpp_idr) filter (where i.created_at >= m.since and i.status <> 'void'), 0)::text as invoiced_dpp,
      coalesce(sum(i.ppn_idr) filter (where i.created_at >= m.since and i.status <> 'void'), 0)::text as invoiced_ppn,
      count(i.id) filter (where i.status = 'paid' and p.paid_on >= m.first)::int as paid,
      coalesce(sum(i.dpp_idr) filter (where i.status = 'paid' and p.paid_on >= m.first), 0)::text as paid_dpp,
      coalesce(sum(i.ppn_idr) filter (where i.status = 'paid' and p.paid_on >= m.first), 0)::text as paid_ppn
    from m left join subscription_invoice i on i.kind = 'subscription' and (i.created_at >= m.since or i.paid_at >= m.since) -- a transfer is recorded on its day or later, never before
    left join lateral (select ${paidOnSql} as paid_on) p on true
    group by m.since`);
  return {
    since: toDate(r!.since)!,
    invoiced: { count: r!.invoiced, dppIdr: Number(r!.invoiced_dpp) },
    paid: { count: r!.paid, dppIdr: Number(r!.paid_dpp) },
    ppn: withPpn ? { invoicedIdr: Number(r!.invoiced_ppn), paidIdr: Number(r!.paid_ppn) } : null,
  };
}

/** Requests that still wait for a decision this operator holds the capability for. */
async function pendingApprovals(op: OperatorScope, caps: readonly PlatformCapability[]) {
  const [row] = await op.exec
    .select({ pending: sql<number>`count(*)::int`, oldest: sql<Date | string | null>`min(${approvalRequest.createdAt})` })
    .from(approvalRequest)
    .innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey))
    .where(and(eq(approvalRequest.status, "pending"), sql`${approvalRequest.expiresAt} > now()`, eq(fourEyesRule.active, true), ne(approvalRequest.requestedBy, op.userId), inArray(fourEyesRule.capability, [...caps])));
  return { pending: row!.pending, oldest: toDate(row!.oldest) };
}
/** The operator's own requests that a second person approved and that they can still run: the "Siap dijalankan" tab of `approvalInbox`. */
async function readyApprovals(op: OperatorScope, caps: readonly PlatformCapability[]) {
  const [row] = await op.exec
    .select({ count: sql<number>`count(*)::int`, oldest: sql<Date | string | null>`min(${approvalRequest.createdAt})` })
    .from(approvalRequest)
    .innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey))
    .where(and(eq(approvalRequest.status, "approved"), sql`${approvalRequest.expiresAt} > now()`, eq(fourEyesRule.active, true), eq(approvalRequest.requestedBy, op.userId), inArray(fourEyesRule.capability, [...caps])));
  return { count: row!.count, oldest: toDate(row!.oldest) };
}
const approvalCapsOf = (caps: readonly PlatformCapability[]) => [...new Set(FOUR_EYES_MATRIX.filter((r) => r.active).map((r) => r.capability))].filter((c) => caps.includes(c));

// T-157: open cases (not resolved or closed) and the age of the oldest (SA-14 "open cases with age of the oldest").
async function openCases(op: OperatorScope) {
  const rows = await op.exec
    .select({ status: supportCase.status, count: sql<number>`count(*)::int`, oldest: sql<Date | string>`min(${supportCase.createdAt})` })
    .from(supportCase)
    .where(notInArray(supportCase.status, ["resolved", "closed"]))
    .groupBy(supportCase.status);
  return byStatus(rows, CASE_STATUSES);
}
/** The open rows of a queue by status in the order of the work, each status being one tab of its list, with their sum and the oldest of all. */
function byStatus<S extends string>(rows: { status: S; count: number; oldest: Date | string }[], order: readonly S[]) {
  const statuses = rows.map((r) => ({ ...r, oldest: toDate(r.oldest)! })).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const oldest = statuses.reduce<Date | null>((min, r) => (!min || r.oldest < min ? r.oldest : min), null);
  return { open: statuses.reduce((n, r) => n + r.count, 0), oldest, statuses };
}

/** The work waiting behind three rows of the menu, the same figures as on the dashboard; a row this operator may not open is left out. */
export async function consoleWaiting(op: OperatorScope): Promise<{ approvals?: number; cases?: number; claims?: number }> {
  const caps = await operatorCapabilities(op.exec, op.userId);
  const approvalCaps = approvalCapsOf(caps);
  const [approvals, cases, claims] = await Promise.all([approvalCaps.length > 0 ? pendingApprovals(op, approvalCaps) : undefined, caps.includes("cases.read") ? openCases(op) : undefined, caps.includes("billing.read") ? openTransferClaims(op) : undefined]);
  return { ...(approvals && { approvals: approvals.pending }), ...(cases && { cases: cases.open }), ...(claims && { claims: claims.count }) };
}

/** Cards whose sources exist today. Each is gated by its own capability and fails on its own; the planned ones are listed by the page as "belum tersedia". */
export async function consoleDashboard(op: OperatorScope, { days = 7 }: { days?: OrderDays } = {}) {
  await requirePlatformCap(op, "dashboard.read");
  const caps = await operatorCapabilities(op.exec, op.userId);
  const asOf = new Date();
  const approvalCaps = approvalCapsOf(caps);
  const [stores, approvals, ready, issues, jobs, cases, risk, revenue, orders, newStores, subscriptions, invoices, unready, claims, fakturs, arrears, terms, dunning] = await Promise.all([
    // Operator status and billing state (the derived one the store list filters by) are two independent slicings of the same stores (PR-18); each sums to the total.
    card(caps.includes("tenants.read"), async () => {
      const rows = await op.exec
        .select({ status: store.status, billing: sql<string>`case when ${storeSubscription.storeId} is null then 'none' else ${billingStateSql} end`, count: sql<number>`count(*)::int` })
        .from(store)
        .leftJoin(storeSubscription, eq(storeSubscription.storeId, store.id))
        .groupBy(store.status, sql`2`);
      const sum = (keep: (r: (typeof rows)[number]) => boolean) => rows.filter(keep).reduce((n, r) => n + r.count, 0);
      const billing = (s: string) => sum((r) => r.billing === s);
      return {
        total: sum(() => true),
        active: sum((r) => r.status === "active"),
        suspended: sum((r) => r.status === "suspended"),
        billing: { trial: billing("trial"), active: billing("active"), pastDue: billing("past_due"), suspended: billing("suspended"), vip: billing("vip"), none: billing("none") },
      };
    }),
    card(approvalCaps.length > 0, () => pendingApprovals(op, approvalCaps)),
    card(approvalCaps.length > 0, () => readyApprovals(op, approvalCaps)),
    card(caps.includes("ops.issues.manage"), async () => {
      const open = inArray(issueReport.status, ["new", "triaged", "in_progress"]);
      const [pages, statuses] = await Promise.all([
        op.exec.select({ pageId: issueReport.pageId, open: sql<number>`count(*)::int` }).from(issueReport).where(open).groupBy(issueReport.pageId).orderBy(desc(sql`count(*)`), issueReport.pageId).limit(5),
        op.exec.select({ status: issueReport.status, count: sql<number>`count(*)::int`, oldest: sql<Date | string>`min(${issueReport.createdAt})` }).from(issueReport).where(open).groupBy(issueReport.status),
      ]);
      return { pages, ...byStatus(statuses, ISSUE_STATUSES) };
    }),
    // Failed jobs and the outbox backlog (pending jobs, and since when the oldest due one waits), from the SA-36 lag source.
    card(caps.includes("ops.read"), async () => {
      // A stopped worker leaves its jobs `pending`, never `dead`: without its heartbeat the card would look healthy (T-205).
      const [lag, scheduler] = await Promise.all([jobLagByKind(op.exec, asOf), schedulerHealth(op.exec, { now: asOf })]);
      const sum = (k: "pending" | "dead" | "unknown") => lag.reduce((n, r) => n + r[k], 0);
      const waited = lag.reduce<number | null>((max, r) => (r.oldestDueAgeMs === null ? max : Math.max(max ?? 0, r.oldestDueAgeMs)), null);
      const [failed] = await op.exec.select({ oldest: sql<Date | string | null>`min(${job.updatedAt})` }).from(job).where(inArray(job.status, ["dead", "unknown"]));
      return { scheduler: { state: scheduler.state, lastTickAt: scheduler.lastTickAt }, dead: sum("dead"), unknown: sum("unknown"), oldestFailedAt: toDate(failed!.oldest), pending: sum("pending"), oldestDueAt: waited === null ? null : new Date(asOf.getTime() - waited) };
    }),
    card(caps.includes("cases.read"), () => openCases(op)),
    // T-157: the SA-18 queue's open (unacknowledged) flags as counts and rule names; no store name, since the dashboard shows no seller data.
    card(caps.includes("tenants.read"), async () => {
      const { flags } = await riskQueue(op);
      const perRule = new Map<string, number>();
      for (const f of flags) perRule.set(f.key, (perRule.get(f.key) ?? 0) + 1);
      const top = [...perRule]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([key, stores]) => ({ key, rule: RISK_RULES.find((r) => r.key === key)?.rule ?? key, stores }));
      return { flags: flags.length, stores: new Set(flags.map((f) => f.storeId)).size, oldest: flags.reduce<Date | null>((min, f) => (f.oldestAt && (!min || f.oldestAt < min) ? f.oldestAt : min), null), top };
    }),
    card(caps.includes("billing.read"), () => subscriptionRevenue(op, caps.some((c) => c.startsWith("tax.")))),
    // C23: named stores may be shown here (D-73 item 2 is lifted for these cards); buyers never.
    card(caps.includes("tenants.read"), () => consoleOrders(op, days, asOf)),
    card(caps.includes("tenants.read"), () => consoleNewStores(op, asOf)),
    card(caps.includes("billing.read"), () => subscriptionFigures(op)),
    card(caps.includes("billing.read"), async () => (await consoleInvoices(op, { size: 5 })).invoices),
    card(caps.includes("tenants.read"), async () => ({ count: (await sellingBlockers(op)).size })),
    // T-204: transfers a seller says were sent, and fakturs that are late or due within a week.
    card(caps.includes("billing.read"), () => openTransferClaims(op)),
    card(caps.includes("billing.read"), async () => { const { counts, late } = await fakturRegister(op, { view: "due", page: 1 }); return { count: counts.due, late }; }),
    card(caps.includes("affiliate.arrears.read"), async () => { const rows = await listAffiliateArrears(op); return { count: rows.length, oldest: rows[0]?.oldestPayableAt ?? null }; }),
    // While the current seller terms are a draft, no store can switch on live shipping (`assertSellerTermsReviewed`).
    card(caps.includes("settings.manage"), async () => ({ draft: (await consoleSellerTerms(op)).isDraft })),
    // The billing mails stay off until the provider took a real mail; once it did, nothing else says that they are still off.
    card(caps.includes("billing.read"), async () => {
      if ((await billingControls(op.exec)).dunningEnabled) return { forgotten: false };
      const [taken] = await op.exec.select({ id: mailOutbox.id }).from(mailOutbox).where(eq(mailOutbox.deliveryStatus, "accepted")).limit(1);
      return { forgotten: taken !== undefined };
    }),
  ]);
  return { asOf, caps, stores, approvals, ready, issues, jobs, cases, risk, revenue, orders, newStores, subscriptions, invoices, unready, claims, fakturs, arrears, terms, dunning };
}

// ── System health SA-36 ─────────────────────────────────────────────────────────────────────────────────────────────

export interface ConsoleJobHealth {
  asOf: Date;
  lag: KindLag[];
  letters: DeadLetterPage;
  scheduler: SchedulerHealth;
  cleanup: CleanupHealth;
}
const scrubbedLetters = async (op: OperatorScope, capability: "ops.read" | "ops.jobs.manage", jobs: DeadLetterFilter): Promise<DeadLetterPage> => {
  const letters = await deadLetters(op.exec, jobs);
  const ids = letters.groups.flatMap((g) => (g.kind === "mail.deliver" ? g.jobs.map((j) => j.id) : []));
  // Whose mail a failed delivery is: the kind and a masked address, a recorded read. The subject and the body are never read.
  const mails = ids.length === 0 ? [] : await withPersonalDataAccess(op, { capability, targetKind: "job", targetId: "mail.deliver", fieldClass: "email", purposeCode: "mail_delivery", reason: `email gagal: ${ids.length} job`, accessLevel: "masked" }, async (tx) =>
    (await tx.select({ job: job.id, id: mailOutbox.id, to: mailOutbox.toEmail, kind: sql<MailKind>`(select ${MAIL_KIND} from mail_outbox m where m.id = ${mailOutbox.id})` }).from(job).innerJoin(mailOutbox, sql`${mailOutbox.id} = (${job.payload} ->> 'mailId')::bigint`).where(inArray(job.id, ids))).map((m) => [m.job, { id: m.id, kind: m.kind, to: maskEmail(m.to) }] as const));
  const mailOf = new Map(mails);
  return { ...letters, groups: letters.groups.map((l) => ({ ...l, lastError: l.lastError ? scrubText(l.lastError) : null, jobs: l.jobs.map((j) => (mailOf.has(j.id) ? { ...j, mail: mailOf.get(j.id)! } : j)) })) };
};
export async function consoleJobHealth(op: OperatorScope, jobs: DeadLetterFilter = {}): Promise<ConsoleJobHealth> {
  await requirePlatformCap(op, "ops.read");
  const now = new Date();
  const [lag, letters, scheduler, cleanup] = await Promise.all([jobLagByKind(op.exec, now), scrubbedLetters(op, "ops.read", jobs), schedulerHealth(op.exec, { now }), cleanupHealth(op.exec, { now })]);
  return { asOf: now, lag, letters, scheduler, cleanup };
}
/** Only the failed jobs, for staff who run them again (`ops.jobs.manage`) without the figures of `ops.read`. */
export async function consoleFailedJobs(op: OperatorScope, jobs: DeadLetterFilter = {}): Promise<DeadLetterPage> {
  await requirePlatformCap(op, "ops.jobs.manage");
  return scrubbedLetters(op, "ops.jobs.manage", jobs);
}

// ── Webhook health SA-36 (docs/17 "webhook receipt and signature-failure counts", T-154) ─────────────────────────────

/**
 * The two public provider endpoints and the code each route logs when a call fails verification: for AutoLaris an invalid signed
 * reference or a body of another payment (`binding`), for Mengantar a bad signature or an unknown webhook id (`unauthorized`).
 */
const WEBHOOK_SOURCES = [
  { source: "autolaris.callback", module: "api.payments", verification: "binding" },
  { source: "mengantar.webhook", module: "api.shipping", verification: "unauthorized" },
] as const;
export type WebhookSource = (typeof WEBHOOK_SOURCES)[number]["source"];
export type WebhookHealthRow = { source: WebhookSource; received: number; lastReceivedAt: Date | null; verificationFailures: number; otherRefusals: number };

/**
 * Last 24 hours. Accepted deliveries are the stored callbacks (order and subscription attempts share the AutoLaris URL) and webhook
 * events; a repeated identical delivery is stored once. Refusals are the routes' `system_log` rows plus the events the sink throttle
 * skipped (`suppressed`, T-153), so under a flood they are a lower bound. Counts only: no store, body or caller detail.
 * lazy: the receipt tables have no time index of their own, so the counts scan them; add one when SA-36 slows down (T-154 ceiling).
 */
export async function consoleWebhookHealth(op: OperatorScope): Promise<{ asOf: Date; rows: WebhookHealthRow[] }> {
  await requirePlatformCap(op, "ops.read");
  const [received] = await op.exec.execute<{ autolaris: number; autolaris_last: Date | string | null; mengantar: number; mengantar_last: Date | string | null }>(sql`
    select
      (select count(*)::int from payment_callback where created_at > now() - interval '24 hours')
        + (select count(*)::int from subscription_payment_callback where created_at > now() - interval '24 hours') as autolaris,
      greatest((select max(created_at) from payment_callback), (select max(created_at) from subscription_payment_callback)) as autolaris_last,
      (select count(*)::int from shipping_webhook_event where received_at > now() - interval '24 hours') as mengantar,
      (select max(received_at) from shipping_webhook_event) as mengantar_last`);
  const refused = await op.exec.execute<{ operation: string; code: string | null; n: string | number }>(sql`
    select operation, code, ${LOGGED_EVENTS}::bigint as n
    from system_log
    where time > now() - interval '24 hours'
      and ((module = 'api.payments' and operation = 'autolaris.callback') or (module = 'api.shipping' and operation = 'mengantar.webhook'))
    group by 1, 2`);
  const refusals = (source: WebhookSource, verification: boolean) => {
    const code = WEBHOOK_SOURCES.find((w) => w.source === source)!.verification;
    return [...refused].filter((r) => r.operation === source && (r.code === code) === verification).reduce((n, r) => n + Number(r.n), 0);
  };
  const row = (source: WebhookSource, count: number, last: Date | string | null): WebhookHealthRow => ({
    source, received: count, lastReceivedAt: toDate(last), verificationFailures: refusals(source, true), otherRefusals: refusals(source, false),
  });
  return {
    asOf: new Date(),
    rows: [
      ...(gatewayEnabled() ? [row("autolaris.callback", received!.autolaris, received!.autolaris_last)] : []),
      row("mengantar.webhook", received!.mengantar, received!.mengantar_last),
    ],
  };
}

// ── Outgoing mail SA-36 (T-199) ─────────────────────────────────────────────────────────────────────────────────────

export type MailHealthRow = { kind: MailKind; accepted: number; pending: number; /** The provider refused or never answered; an operator settles the job. */ unknown: number; refused: number; expired: number; lastAcceptedAt: Date | null };
/**
 * Mail written in the last 24 hours, by kind and by what became of it, and when the provider last took one. `refused`: bounced or failed.
 * lazy: scans mail_outbox, which has no time index; add one when SA-36 slows down (as for the webhooks above).
 */
export async function consoleMailHealth(op: OperatorScope): Promise<{ asOf: Date; rows: MailHealthRow[] }> {
  await requirePlatformCap(op, "ops.read");
  const recent = sql`created_at > now() - interval '24 hours'`;
  const found = await op.exec.execute<{ kind: MailKind; accepted: number; pending: number; unknown: number; refused: number; expired: number; last: Date | string | null }>(sql`
    select ${MAIL_KIND} as kind,
      (count(*) filter (where ${recent} and delivery_status = 'accepted'))::int as accepted,
      (count(*) filter (where ${recent} and delivery_status = 'pending' and id not in ${UNKNOWN_MAILS}))::int as pending,
      (count(*) filter (where ${recent} and delivery_status = 'pending' and id in ${UNKNOWN_MAILS}))::int as unknown,
      (count(*) filter (where ${recent} and delivery_status in ('bounced', 'failed')))::int as refused,
      (count(*) filter (where ${recent} and delivery_status = 'expired'))::int as expired,
      max(delivered_at) filter (where delivery_status = 'accepted') as last
    from mail_outbox group by 1`);
  return { asOf: new Date(), rows: [...found].map(({ last, ...r }) => ({ ...r, lastAcceptedAt: toDate(last) })).sort((a, b) => MAIL_KINDS.indexOf(a.kind) - MAIL_KINDS.indexOf(b.kind)) };
}

// ── Live switches SA-35 and platform settings SA-34 ─────────────────────────────────────────────────────────────

/** The live switches of the server (SA-35): on or off only, never a key. */
export async function consoleLiveGates(op: OperatorScope) {
  await requirePlatformCap(op, "providers.read");
  return [
    { name: "MENGANTAR_WRITE_ENABLED", on: process.env.MENGANTAR_WRITE_ENABLED === "1" },
    { name: "SIGNALS_LIVE", on: process.env.SIGNALS_LIVE === "1" },
  ];
}

export async function consoleSettings(op: OperatorScope) {
  await requirePlatformCap(op, "settings.manage");
  const rate = (name: string, fallback: number) => (Number.isSafeInteger(Number(process.env[name])) && Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);
  return {
    rootDomain: process.env.STORE_ROOT_DOMAIN ?? null,
    rateLimits: [
      { key: "Masuk (Better Auth)", policy: "3 percobaan per 10 detik per IP" },
      { key: "RL-ISSUE Lapor masalah", policy: `${rate("ISSUE_REPORT_BURST_LIMIT", 3)} per menit dan ${rate("ISSUE_REPORT_HOURLY_LIMIT", 10)} per jam per staf (nilai bawaan konservatif, bukan keputusan pemilik)` },
    ],
  };
}

// ── Audit viewer SA-37 ──────────────────────────────────────────────────────────────────────────────────────────────

/** Widest window of one audit query. A named conservative default (D-22 item 3), not an owner decision. */
export const AUDIT_MAX_RANGE_MS = 7 * 24 * 60 * 60 * 1000;
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v == null ? undefined : v), s.optional());
export const auditFilters = z.object({
  actor: optional(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Aktor tidak valid.")),
  capability: optional(z.enum(PLATFORM_CAPABILITIES as unknown as [PlatformCapability, ...PlatformCapability[]])),
  subjectKind: optional(z.string().regex(/^[a-z_]{1,32}$/, "Jenis target tidak valid.")),
  subjectId: optional(z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/, "ID target tidak valid.")),
  /** Every entry of one store, whatever its subject is (an order, a member, a setting). */
  storeId: optional(z.coerce.number().int().positive()),
  caseId: optional(z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/, "ID kasus tidak valid.")),
  outcome: optional(z.enum(["allowed", "denied"])),
  /** `changes` leaves out what was only read and what was refused; the three together are everything. */
  view: optional(z.enum(["changes", "reads", "denied"])),
  /** In the action's code, or a whole target id. */
  q: optional(z.string().trim().max(100)),
  /** The actions whose shown name matched `q` (names live in the web app). */
  actions: z.array(z.string().max(100)).max(300).default([]),
  from: optional(z.coerce.date()),
  to: optional(z.coerce.date()),
  cursor: optional(z.string().regex(/^\d{1,16}$/, "Kursor tidak valid.")),
  limit: optional(z.coerce.number().int().min(1).max(200)),
});

/**
 * Audit rows through the per-action allowlist (`auditView`), newest first, bounded window (default 24 hours), cursor paging.
 * The read itself is written to the audit log in the same transaction (after the select, so a page never lists its own read).
 * No update or delete exists here or anywhere in the console.
 */
export interface AuditPage {
  from: Date;
  to: Date;
  items: AuditEntry[];
  nextCursor: string | null;
  names: AuditNames;
}
/** Names for the ids of a page: staff (`people`; a seller or buyer stays an id) and stores. */
export type AuditNames = { people: Record<string, string>; stores: Record<string, string> };
export async function auditNames(exec: Executor, people: readonly (string | null)[], stores: readonly (string | number | null)[]): Promise<AuditNames> {
  const [ids, storeIds] = [[...new Set(people.filter((p): p is string => !!p))], [...new Set(stores.filter((s): s is string | number => s !== null && /^[1-9]\d{0,14}$/.test(String(s))).map(Number))]];
  const staff = ids.length ? await exec.select({ id: user.id, name: user.name }).from(user).innerJoin(platformOperator, eq(platformOperator.userId, user.id)).where(inArray(user.id, ids)) : [];
  const named = storeIds.length ? await exec.select({ id: store.id, name: store.name }).from(store).where(inArray(store.id, storeIds)) : [];
  return { people: Object.fromEntries(staff.map((s) => [s.id, s.name])), stores: Object.fromEntries(named.map((s) => [s.id, s.name])) };
}
const namesOf = (exec: Executor, rows: readonly AuditEntry[]) => auditNames(exec, rows.flatMap((r) => [r.actorUserId, r.subjectKind === "operator" || r.subjectKind === "staff" ? r.subjectId : null]), rows.flatMap((r) => [r.storeId, r.subjectKind === "store" ? r.subjectId : null]));
const REFUSED = sql`(coalesce(${auditLog.outcome} = 'denied', false) or ${auditLog.action} in ('console.denied', 'operator.denied'))`;
const READING = sql`(coalesce(${auditLog.accessLevel} in ('masked', 'full', 'export'), false) or ${auditLog.action} ~ '\\.(read|list|search|health|export|reveal)(:|$)')`;
export async function consoleAudit(op: OperatorScope, raw: unknown = {}, clock: () => Date = () => new Date()): Promise<AuditPage> {
  await requirePlatformCap(op, "audit.read");
  const f = auditFilters.parse(raw);
  const to = f.to ?? clock();
  const from = f.from ?? new Date(to.getTime() - 24 * 60 * 60 * 1000);
  if (!(from < to)) throw new DomainError("invalid_range", "Rentang waktu tidak valid: 'dari' harus sebelum 'sampai'.");
  if (to.getTime() - from.getTime() > AUDIT_MAX_RANGE_MS) throw new DomainError("range_too_wide", "Rentang waktu maksimal 7 hari.");
  const limit = f.limit ?? 50;
  const conds = [gte(auditLog.createdAt, from), lte(auditLog.createdAt, to)];
  if (f.actor) conds.push(eq(auditLog.actorUserId, f.actor));
  if (f.capability) conds.push(eq(auditLog.actorCapability, f.capability));
  if (f.subjectKind) conds.push(eq(auditLog.subjectKind, f.subjectKind));
  if (f.subjectId) conds.push(eq(auditLog.subjectId, f.subjectId));
  if (f.storeId) conds.push(auditOfStore(f.storeId));
  if (f.caseId) conds.push(eq(auditLog.caseId, f.caseId));
  if (f.outcome) conds.push(eq(auditLog.outcome, f.outcome));
  if (f.view) conds.push(f.view === "denied" ? REFUSED : f.view === "reads" ? sql`not ${REFUSED} and ${READING}` : sql`not ${REFUSED} and not ${READING}`);
  if (f.q) conds.push(or(ilike(auditLog.action, containing(f.q)), eq(auditLog.subjectId, f.q), f.actions.length ? inArray(auditLog.action, f.actions) : undefined)!);
  if (f.cursor) conds.push(lt(auditLog.id, Number(f.cursor)));
  return op.exec.transaction(async (tx) => {
    const rows = await tx.select().from(auditLog).where(and(...conds)).orderBy(desc(auditLog.id)).limit(limit + 1);
    const page = rows.slice(0, limit);
    await tx.insert(auditLog).values({ actorUserId: op.userId, actorCapability: "audit.read", action: "audit.read", accessLevel: "masked", outcome: "allowed", reason: `count:${page.length}` });
    const items = page.map(auditView);
    return { names: await namesOf(tx, items), from, to, items, nextCursor: rows.length > limit ? String(page[page.length - 1]!.id) : null };
  });
}

/**
 * One audit entry through the same allowlist (SA-37 detail, T-158). The read is audited in the same transaction, a miss too, with the
 * entry as its subject, so who opened which entry is itself on record. `pivots` says whether the shown target and case equal the stored
 * ones: a value the scrubber changed would filter the list to nothing, and the stored value must not reach a link. A list window that
 * ends at `readAt` holds this read.
 */
export interface AuditEntryDetail {
  entry: AuditEntry;
  /** The view of `consoleAudit` that holds this entry. */
  view: "changes" | "reads" | "denied";
  pivots: { subject: boolean; case: boolean };
  names: AuditNames;
  readAt: Date;
}
export async function consoleAuditEntry(op: OperatorScope, rawId: string): Promise<AuditEntryDetail | null> {
  await requirePlatformCap(op, "audit.read");
  if (!/^[1-9]\d{0,15}$/.test(rawId) || !Number.isSafeInteger(Number(rawId))) return null; // the canonical id only ("7", never "07" or "7.0")
  const id = Number(rawId);
  return op.exec.transaction(async (tx) => {
    const [found] = await tx.select({ row: auditLog, view: sql<AuditEntryDetail["view"]>`case when ${REFUSED} then 'denied' when ${READING} then 'reads' else 'changes' end` }).from(auditLog).where(eq(auditLog.id, id));
    const row = found?.row;
    const [read] = await tx.insert(auditLog).values({ actorUserId: op.userId, actorCapability: "audit.read", action: "audit.read", accessLevel: "masked", outcome: "allowed", subjectKind: "audit_log", subjectId: String(id), reason: `count:${row ? 1 : 0}` }).returning({ at: auditLog.createdAt });
    if (!row) return null;
    const entry = auditView(row);
    // The row's own time, one millisecond up: the column keeps microseconds and a Date does not, and a clock read before the insert falls before it.
    const readAt = new Date(read!.at.getTime() + 1);
    return { entry, view: found.view, names: await namesOf(tx, [entry]), pivots: { subject: row.subjectId !== null && entry.subjectId === row.subjectId, case: row.caseId !== null && entry.caseId === row.caseId }, readAt };
  });
}

/** Personal-data access evidence (DATA-14): the single read path of the restricted table, also audit.read and itself audited. */
export interface AccessEventView {
  id: number;
  actorUserId: string;
  /** Null for someone who is not staff. */
  actorName: string | null;
  targetKind: string;
  targetId: string;
  fieldClass: string;
  purposeCode: string;
  caseId: string | null;
  accessLevel: string;
  expiresAt: Date | null;
  createdAt: Date;
}
export async function consoleAccessEvents(op: OperatorScope, raw: unknown = {}): Promise<AccessEventView[]> {
  await requirePlatformCap(op, "audit.read");
  const f = z.object({ before: optional(z.coerce.number().int().positive()), limit: optional(z.coerce.number().int().min(1).max(200)) }).parse(raw);
  return op.exec.transaction(async (tx) => {
    const rows = await tx.execute<{ id: string; actor_user_id: string; target_kind: string; target_id: string; field_class: string; purpose_code: string; case_id: string | null; access_level: string; expires_at: Date | null; created_at: Date }>(
      sql`select * from console_access_events(${f.limit ?? 50}, ${f.before ?? null}::bigint)`,
    );
    await tx.insert(auditLog).values({ actorUserId: op.userId, actorCapability: "audit.read", action: "access.read", accessLevel: "masked", outcome: "allowed", reason: `count:${rows.length}` });
    // A UUID or a keyed hex fingerprint (account search, 16 hex) is an id, not free text: the scrubber would read digit runs
    // inside it as numbers (T-99: a fingerprint with 8+ consecutive digits rendered as "e[digits]a7…").
    const { people } = await auditNames(tx, rows.map((r) => r.actor_user_id), []);
    return [...rows].map((r) => ({ id: Number(r.id), actorUserId: r.actor_user_id, actorName: people[r.actor_user_id] ?? null, targetKind: r.target_kind, targetId: isOpaqueId(r.target_id) ? r.target_id : scrubText(r.target_id, 80), fieldClass: r.field_class, purposeCode: r.purpose_code, caseId: r.case_id, accessLevel: r.access_level, expiresAt: toDate(r.expires_at), createdAt: toDate(r.created_at)! }));
  });
}
