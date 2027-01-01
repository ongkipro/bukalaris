import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { billingTransferAccount, subscriptionInvoice, subscriptionPlan } from "../billing/schema-billing.ts";
import type { Executor } from "../client.ts";
import { paymentProductionSwitch } from "../payments/schema-payments.ts";
import { affiliate, auditLog, membership, shippingMarginRule, user } from "../schema.ts";
import { shippingControl } from "../shipping/schema-accounts.ts";
import { providerLiveSetting } from "../shipping/schema-shipping.ts";
import { containing, pageAt, searchText } from "../platform/page.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { operatorCapabilities, requirePlatformCap } from "./capabilities.ts";
import { consumeStepUpProof, decideApproval, expireApprovals, issueStepUpProof, STEP_UP_WINDOW_SECONDS, TRANSFER_ACTIONS } from "./capabilities-approvals.ts";
import { approvalRequest, fourEyesRule, FOUR_EYES_MATRIX } from "./schema-ops.ts";
import { auditNames, consoleMutation, type AuditNames } from "./console.ts";
import { supportAction } from "./schema-governance.ts";
import { registerPlatformHandler } from "./jobs/jobs.ts";
import { registerSchedule } from "./jobs/scheduler.ts";
import type { PlatformCapability } from "./schema-ops.ts";
async function inboxCap(op: OperatorScope) {
  const caps = await operatorCapabilities(op.exec, op.userId);
  return FOUR_EYES_MATRIX.find((r) => r.active && caps.includes(r.capability))?.capability ?? "staff.manage";
}
export type InboxTab = "waiting" | "ready" | "mine" | "decided";
/**
 * SA-28. `waiting`: pending requests of others the viewer can decide (they hold the rule's capability) and that have not expired;
 * `ready`: the viewer's own approved requests that they can run now; `mine`: what the viewer requested, while they hold its capability; `decided`: everything else visible to a holder, including expired ones (computed
 * from `expires_at`, so a read never writes; the JOB-12 sweeper persists the state). Each row carries the exact canonical
 * payload the approver reads and its SHA-256. The immutable bank snapshot of a transfer approval is a disclosure of a bank
 * value: it is recorded as a `full` access event in the same transaction, before the rows are returned.
 */
export type InboxItem = typeof approvalRequest.$inferSelect & { capability: PlatformCapability; own: boolean; requesterName: string | null; deciderName: string | null; /** The number of the invoice a payment request is about. */ invoiceNumber: string | null; /** An `mfa.reset` of an account without a store: the affiliator whose page runs it; null for everybody else. */ affiliateId: number | null; /** What the changed values are now, by the payload's own field names; null when nothing is replaced. */ before: Record<string, unknown> | null };

/** The live values an open request would replace. */
async function currentValues(exec: Executor, r: Pick<typeof approvalRequest.$inferSelect, "actionKey" | "targetKind" | "targetId">): Promise<Record<string, unknown> | null> {
  const one = async (rows: PromiseLike<Record<string, unknown>[]>) => (await rows)[0] ?? null;
  if (r.actionKey === "shipping.margin" && r.targetKind === "shipping_margin_rule") return one(exec.select({ fixedIdr: shippingMarginRule.fixedIdr, percentBps: shippingMarginRule.percentBps, roundTo: shippingMarginRule.roundTo }).from(shippingMarginRule).where(eq(shippingMarginRule.key, "default")));
  if (r.actionKey === "shipping.margin") return one(exec.select({ preferPartner: shippingControl.preferPartner, discountIdr: shippingControl.discountIdr, discountBps: shippingControl.discountBps }).from(shippingControl).where(eq(shippingControl.key, "default")));
  if (r.actionKey === "billing.plan_price") return one(exec.select({ monthlyDppIdr: subscriptionPlan.monthlyDppIdr, dpp3mIdr: subscriptionPlan.dpp3mIdr, dpp6mIdr: subscriptionPlan.dpp6mIdr, dpp12mIdr: subscriptionPlan.dpp12mIdr }).from(subscriptionPlan).orderBy(desc(subscriptionPlan.version)).limit(1)); // a waiting price is no version yet; the request itself names it (`replacesStart`)
  if (r.actionKey === "billing.transfer_account") return one(exec.select({ bank: billingTransferAccount.bank, bankAccountNumber: billingTransferAccount.accountNumber, bankAccountHolder: billingTransferAccount.holder }).from(billingTransferAccount).orderBy(desc(billingTransferAccount.id)).limit(1));
  if (r.actionKey === "providers.production_on") return r.targetId === "mengantar" ? one(exec.select({ enabled: providerLiveSetting.productionEnabled }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar"))) : one(exec.select({ enabled: paymentProductionSwitch.enabled }).from(paymentProductionSwitch).where(eq(paymentProductionSwitch.provider, "autolaris")));
  if (r.actionKey === "providers.account_requests_on") return one(exec.select({ accountRequestsOpen: providerLiveSetting.accountRequestsOpen }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, "mengantar")));
  return null;
}
const storeIdOf = (canonical: string) => z.object({ storeId: z.number() }).safeParse(JSON.parse(canonical)).data?.storeId ?? null;
const userIdOf = (canonical: string) => z.object({ userId: z.string() }).safeParse(JSON.parse(canonical)).data?.userId ?? null;
export const APPROVALS_PAGE_SIZE = 10; // every row shows its whole payload
/** `q` looks in the id, action, target, reason and requester; `actionKeys` are the actions whose shown name matched it (names live in the web app). */
export async function approvalInbox(op: OperatorScope, tab: InboxTab = "waiting", { q = "", actionKeys = [], page = 1 }: { q?: string; actionKeys?: string[]; page?: number } = {}): Promise<{ items: InboxItem[]; total: number; counts: Record<InboxTab, number>; page: number; pages: number; names: AuditNames }> {
  await requirePlatformCap(op, await inboxCap(op));
  const caps = await operatorCapabilities(op.exec, op.userId);
  const live = sql`${approvalRequest.expiresAt} > now()`;
  const text = searchText(q);
  const pattern = containing(text);
  const found = text
    ? or(sql`${approvalRequest.id}::text = ${text}`, ilike(approvalRequest.actionKey, pattern), ilike(approvalRequest.targetKind, pattern), ilike(approvalRequest.targetId, pattern), ilike(approvalRequest.reason, pattern), ilike(user.name, pattern), actionKeys.length ? inArray(approvalRequest.actionKey, actionKeys) : undefined)
    : undefined;
  const decidable = inArray(fourEyesRule.capability, caps), mine = and(eq(approvalRequest.requestedBy, op.userId), decidable)!, active = eq(fourEyesRule.active, true);
  const tabs: Record<InboxTab, SQL> = {
    waiting: and(decidable, active, ne(approvalRequest.requestedBy, op.userId), eq(approvalRequest.status, "pending"), live)!,
    ready: and(mine, active, eq(approvalRequest.status, "approved"), live)!,
    mine,
    decided: and(decidable, or(inArray(approvalRequest.status, ["approved", "executed", "rejected", "expired", "cancelled"]), and(eq(approvalRequest.status, "pending"), sql`not (${live})`)))!,
  };
  const where = and(tabs[tab], found);
  const countOf = (t: InboxTab) => sql<number>`(count(*) filter (where ${tabs[t]}))::int`;
  const decider = alias(user, "decider");
  return op.exec.transaction(async (tx) => {
    const [n] = await tx.select({ waiting: countOf("waiting"), ready: countOf("ready"), mine: countOf("mine"), decided: countOf("decided") }).from(approvalRequest).innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey)).leftJoin(user, eq(user.id, approvalRequest.requestedBy)).where(found);
    const at = pageAt(n![tab], page, APPROVALS_PAGE_SIZE);
    const rows = await tx
      .select({ request: approvalRequest, capability: fourEyesRule.capability, requesterName: user.name, deciderName: decider.name, live: sql<boolean>`(${live})` })
      .from(approvalRequest)
      .innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey))
      .leftJoin(user, eq(user.id, approvalRequest.requestedBy))
      .leftJoin(decider, eq(decider.id, approvalRequest.decidedBy))
      .where(where)
      .orderBy(tab === "waiting" ? asc(approvalRequest.id) : desc(approvalRequest.id)) // what waits longest lapses first
      .limit(APPROVALS_PAGE_SIZE)
      .offset(at.offset);
    for (const { request, live: isLive } of rows) {
      if (!TRANSFER_ACTIONS.test(request.actionKey)) continue; // every transfer row whose snapshot is shown, whatever its status (wave 2 review)
      await tx.execute(sql`select public.console_record_access(${op.userId}, 'approval', ${String(request.id)}, 'bank', 'payout_review', ${`approval:${request.id}`}, 'bank snapshot of an approval request', 'full', ${new Date(Date.now() + STEP_UP_WINDOW_SECONDS * 1000).toISOString()}::timestamptz, null::bigint)`);
    }
    await tx.insert(auditLog).values({ actorUserId: op.userId, action: "approval.read", accessLevel: "masked", outcome: "allowed", reason: `count:${rows.length}` });
    const before = new Map<number, Record<string, unknown> | null>();
    for (const { request, live: isLive } of rows) if (isLive && ["pending", "approved"].includes(request.status)) before.set(request.id, await currentValues(tx, request));
    const names = await auditNames(tx, rows.flatMap(({ request }) => [userIdOf(request.payloadCanonical), request.targetId]), rows.flatMap(({ request }) => [storeIdOf(request.payloadCanonical), request.targetKind === "store" ? request.targetId : null]));
    const resets = rows.flatMap(({ request }) => (request.actionKey === "mfa.reset" ? [request.targetId] : []));
    const affiliates = resets.length ? await tx.select({ id: affiliate.id, userId: affiliate.userId }).from(affiliate).where(and(inArray(affiliate.userId, resets), sql`not exists (select 1 from ${membership} m where m.user_id = ${affiliate.userId})`)) : [];
    const bills = rows.flatMap(({ request }) => (/^billing\.(mark_paid|correct_transfer)$/.test(request.actionKey) && z.uuid().safeParse(request.targetId).success ? [request.targetId] : []));
    const numbers = new Map(bills.length ? (await tx.select({ id: subscriptionInvoice.id, number: subscriptionInvoice.number }).from(subscriptionInvoice).where(inArray(subscriptionInvoice.id, bills))).map((b) => [b.id, b.number]) : []);
    const items = rows.map(({ request, capability, requesterName, deciderName, live: isLive }) => ({
      ...request,
      requesterName,
      deciderName,
      affiliateId: request.actionKey === "mfa.reset" ? (affiliates.find((a) => a.userId === request.targetId)?.id ?? null) : null,
      invoiceNumber: numbers.get(request.targetId) ?? null,
      before: before.get(request.id) ?? null,
      status: (request.status === "pending" || request.status === "approved") && !isLive ? ("expired" as const) : request.status,
      capability,
      own: request.requestedBy === op.userId,
    }));
    return { items, names, total: n![tab], counts: n!, page: at.page, pages: at.pages };
  });
}
export async function decideConsoleApproval(op: OperatorScope, sessionId: string, raw: unknown) {
  await requirePlatformCap(op, await inboxCap(op));
  const input = z.object({ approvalId: z.number().int().positive(), decision: z.enum(["approve", "reject"]), reason: z.string().trim().min(5).max(500) }).parse(raw);
  const [row] = await op.exec.select({ capability: fourEyesRule.capability, actionKey: approvalRequest.actionKey }).from(approvalRequest).innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey)).where(eq(approvalRequest.id, input.approvalId));
  if (!row) throw new DomainError("not_found", "Permintaan tidak ditemukan.");
  await requirePlatformCap(op, row.capability);
  const binding = { sessionId, userId: op.userId, actionKey: `approval.${input.decision}`, subjectKind: "approval", subjectId: String(input.approvalId) };
  const proofId = await issueStepUpProof(op.exec, binding);
  await consoleMutation(op, { capability: row.capability, action: "approval.decide", targetKind: "approval", targetId: String(input.approvalId), reason: input.reason, reasonCode: input.decision }, async (tx) => {
    await consumeStepUpProof(tx, proofId, binding);
    await decideApproval({ ...op, exec: tx }, input.approvalId, input.decision);
  });
}
/**
 * The requester takes back an own request that is still open (T-199): pending, or approved and not run yet. Both the approver's decision and the execution are a
 * compare-and-swap on the same row, so exactly one of them and this wins. No step-up: taking back only removes power.
 */
export async function cancelOwnApproval(op: OperatorScope, raw: unknown): Promise<void> {
  await requirePlatformCap(op, await inboxCap(op));
  const input = z.object({ approvalId: z.number().int().positive(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500) }).parse(raw);
  const mine = and(eq(approvalRequest.id, input.approvalId), eq(approvalRequest.requestedBy, op.userId));
  const [row] = await op.exec.select({ capability: fourEyesRule.capability }).from(approvalRequest).innerJoin(fourEyesRule, eq(fourEyesRule.actionKey, approvalRequest.actionKey)).where(mine);
  if (!row) throw new DomainError("not_found", "Permintaan tidak ditemukan.");
  await consoleMutation(op, { capability: row.capability, action: "approval.cancel", targetKind: "approval", targetId: String(input.approvalId), reason: input.reason, reasonCode: "cancelled_by_requester" }, async (tx) => {
    // The 2FA reset waiting on it goes first: its execution locks the action before the approval too, so the two never deadlock.
    await tx.update(supportAction).set({ status: "cancelled", resultCode: "approval_not_granted", updatedAt: sql`now()` as unknown as Date }).where(and(eq(supportAction.approvalRequestId, input.approvalId), eq(supportAction.status, "awaiting_approval")));
    const gone = await tx.update(approvalRequest).set({ status: "cancelled" }).where(and(mine, inArray(approvalRequest.status, ["pending", "approved"]), sql`${approvalRequest.expiresAt} > now()`)).returning({ id: approvalRequest.id });
    if (gone.length === 0) throw new DomainError("conflict", "Permintaan ini sudah dijalankan, ditolak, kedaluwarsa, atau dibatalkan. Tidak ada yang berubah.");
  });
}
registerSchedule({ kind: "approval.expire", period: "minute", catchUp: 0 });
registerPlatformHandler("approval.expire", async ({ db }) => { await expireApprovals(db); });
