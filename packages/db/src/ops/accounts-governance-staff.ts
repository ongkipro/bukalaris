// SA-38 staff and access, SA-39 access reviews (T-62 slice 3 deferred here; IAM-15, IAM-9).
// Staff identities are managed only through `staff.manage` (never `accounts.*`). Deactivation revokes grants, pending requests and
// sessions in ONE transaction; the last active holder of `staff.manage` or `break_glass.approve` cannot be removed (rows locked in key
// order, so of two simultaneous removals one aborts); nobody changes their own grants; a sensitive grant needs the approval of T-60.
// Staff invitation and account creation need the separate operator identity tables of T-59b and are NOT built here (DEFERRED).
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { accessReviewDecision, supportAction } from "./schema-governance.ts";
import { auditLog, platformOperator, session, user } from "../schema.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { dbMailer } from "../platform/accounts.ts";
import { approvedRequest, consumeApproval, liveApprovals, requestApproval, type LiveApproval } from "./capabilities-approvals.ts";
import { grantCapability, revokeCapability } from "./capabilities-grants.ts";
import { hasPlatformCap, holdsCapability, requirePlatformCap } from "./capabilities.ts";
import { governed, idempotencyKey, reasonCode, reasonText } from "./accounts-governance.ts";
import { withinTx } from "./accounts-governance-reveal.ts";
import { resetNow } from "./accounts-governance-support.ts";
import { approvalRequest, LAST_HOLDER_PROTECTED, operatorGrant, operatorGrantEvent, PLATFORM_CAPABILITIES, type PlatformCapability } from "./schema-ops.ts";

const staffId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "ID staf tidak valid.");
const capabilityName = z.string().refine((c): c is PlatformCapability => (PLATFORM_CAPABILITIES as readonly string[]).includes(c), "Izin tidak dikenal.");
const why = z.strictObject({ reasonCode, reason: reasonText });

export interface StaffRow {
  userId: string;
  email: string;
  name: string;
  status: "active" | "deactivated";
  mfaEnrolled: boolean;
  /** Newest live session; sessions that ended leave no trace, so this is "newest known session". */
  lastSessionAt: Date | null;
  grants: { capability: string; expiresAt: Date | null; lastUsedAt: Date | null }[];
}

/**
 * Staff list: status, MFA enrolled yes or no, newest session and the grants with their last use. Needs `staff.read`, or `staff.manage` like the
 * route itself (T-164): the holders the console starts with have no `staff.read`, and without this screen they could never grant anything.
 */
export async function staffList(op: OperatorScope): Promise<StaffRow[]> {
  await requirePlatformCap(op, !(await hasPlatformCap(op, "staff.read")) && (await hasPlatformCap(op, "staff.manage")) ? "staff.manage" : "staff.read");
  const ops = await op.exec
    .select({ userId: platformOperator.userId, email: user.email, name: user.name, deactivatedAt: platformOperator.deactivatedAt, mfa: user.twoFactorEnabled })
    .from(platformOperator)
    .innerJoin(user, eq(user.id, platformOperator.userId))
    .orderBy(asc(user.email));
  const [grants, sessions] = await Promise.all([
    op.exec.select({ userId: operatorGrant.userId, capability: operatorGrant.capability, expiresAt: operatorGrant.expiresAt, lastUsedAt: operatorGrant.lastUsedAt }).from(operatorGrant).where(sql`${operatorGrant.expiresAt} is null or ${operatorGrant.expiresAt} > now()`).orderBy(asc(operatorGrant.capability)),
    op.exec.select({ userId: session.userId, newest: sql<Date | string | null>`max(${session.createdAt})` }).from(session).where(sql`${session.expiresAt} > now() and ${session.userId} in (select user_id from platform_operator)`).groupBy(session.userId),
  ]);
  return ops.map((o) => ({
    userId: o.userId,
    email: o.email,
    name: o.name,
    status: o.deactivatedAt ? ("deactivated" as const) : ("active" as const),
    mfaEnrolled: o.mfa,
    lastSessionAt: (() => {
      const n = sessions.find((s) => s.userId === o.userId)?.newest;
      return n ? new Date(n) : null;
    })(),
    grants: grants.filter((g) => g.userId === o.userId).map(({ capability, expiresAt, lastUsedAt }) => ({ capability, expiresAt, lastUsedAt })),
  }));
}

/** Active staff by name for a select, only those who hold `holding` now. No contact: `capability` is the one of the form. */
export async function staffChoices(op: OperatorScope, capability: PlatformCapability, holding?: PlatformCapability): Promise<{ userId: string; name: string }[]> {
  await requirePlatformCap(op, capability);
  return op.exec
    .select({ userId: platformOperator.userId, name: user.name })
    .from(platformOperator)
    .innerJoin(user, eq(user.id, platformOperator.userId))
    .where(and(isNull(platformOperator.deactivatedAt), holding && sql`exists (select 1 from ${operatorGrant} g where g.user_id = ${platformOperator.userId} and g.capability = ${holding} and (g.expires_at is null or g.expires_at > now()))`))
    .orderBy(asc(sql`lower(${user.name})`), asc(platformOperator.userId));
}

export interface StaffDetail extends StaffRow {
  events: { id: number; capability: string; action: string; source: string; actorUserId: string | null; reason: string; createdAt: Date }[];
  openRequests: { id: number; actionKey: string; status: string; expiresAt: Date }[];
  /** Staff MFA resets still waiting: `approvalStatus` is `approved` once a second holder decided, and only the requester can then execute. */
  pendingMfaResets: { supportActionId: number; requestedBy: string; approvalRequestId: number | null; approvalStatus: string | null }[];
}
export async function staffDetail(op: OperatorScope, userId: string): Promise<StaffDetail | null> {
  const id = staffId.parse(userId);
  const row = (await staffList(op)).find((s) => s.userId === id);
  if (!row) return null;
  const [events, openRequests, pendingMfaResets] = await Promise.all([
    op.exec.select({ id: operatorGrantEvent.id, capability: operatorGrantEvent.capability, action: operatorGrantEvent.action, source: operatorGrantEvent.source, actorUserId: operatorGrantEvent.actorUserId, reason: operatorGrantEvent.reason, createdAt: operatorGrantEvent.createdAt }).from(operatorGrantEvent).where(eq(operatorGrantEvent.operatorUserId, id)).orderBy(desc(operatorGrantEvent.id)).limit(30),
    op.exec.select({ id: approvalRequest.id, actionKey: approvalRequest.actionKey, status: approvalRequest.status, expiresAt: approvalRequest.expiresAt }).from(approvalRequest).where(and(eq(approvalRequest.requestedBy, id), inArray(approvalRequest.status, ["pending", "approved"]))).orderBy(desc(approvalRequest.id)).limit(20),
    op.exec
      .select({ supportActionId: supportAction.id, requestedBy: supportAction.requestedBy, approvalRequestId: supportAction.approvalRequestId, approvalStatus: approvalRequest.status })
      .from(supportAction)
      .leftJoin(approvalRequest, eq(approvalRequest.id, supportAction.approvalRequestId))
      .where(and(eq(supportAction.subjectId, id), eq(supportAction.actionKey, "staff.mfa_reset"), eq(supportAction.status, "awaiting_approval"))),
  ]);
  return { ...row, events, openRequests, pendingMfaResets };
}

/** What a reason is about, in front of it, within the length the reason columns take. */
const named = (what: string, reason: string) => `${what}: ${reason}`.slice(0, 500);
const refuseSelf = (op: OperatorScope, target: string) => {
  if (op.userId === target) throw new DomainError("self_change", "Staf tidak dapat mengubah izin atau status dirinya sendiri.");
};

/** Grant (staff.manage). Self-grant is refused; a sensitive capability still needs the approved `grant.sensitive` request of T-60. */
export async function grantStaffCapability(op: OperatorScope, raw: unknown): Promise<void> {
  const i = z.object({ userId: staffId, capability: capabilityName, reason: reasonText, expiresAt: z.date().optional(), approvalRequestId: z.number().int().positive().optional() }).parse(raw);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, i.userId);
  await grantCapability(op, i);
}
/** Revoke (staff.manage). Self-revoke is refused; last-holder protection and request cancellation are the T-60 service's. */
export async function revokeStaffCapability(op: OperatorScope, raw: unknown): Promise<void> {
  const i = z.object({ userId: staffId, capability: capabilityName, reason: reasonText }).parse(raw);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, i.userId);
  await governed(op, { capability: "staff.manage", action: "revoke", subjectKind: "staff", subjectId: i.userId, reasonCode: "staff_change", reason: named(i.capability, i.reason) }, (tx) => revokeCapability(withinTx(op, tx), i));
}

/** What became of several permissions of ONE staff member: each is its own transaction with its own rows, so one refusal leaves the others done. */
export type GrantBatch = { done: PlatformCapability[]; refused: { capability: PlatformCapability; message: string }[] };
const ticked = z.array(capabilityName).min(1, "Centang dulu izinnya.").max(PLATFORM_CAPABILITIES.length).transform((c) => [...new Set(c)].sort());
async function eachGrant(capabilities: readonly PlatformCapability[], run: (capability: PlatformCapability) => Promise<void>): Promise<GrantBatch> {
  const out: GrantBatch = { done: [], refused: [] };
  for (const capability of capabilities) {
    try {
      await run(capability);
      out.done.push(capability);
    } catch (err) {
      if (!(err instanceof DomainError) || ["forbidden", "self_change"].includes(err.code)) throw err; // not about this one permission
      out.refused.push({ capability, message: err.message });
    }
  }
  return out;
}
/** Withdraw the ticked permissions of one staff member with one reason. */
export async function revokeStaffCapabilities(op: OperatorScope, raw: unknown): Promise<GrantBatch> {
  const { userId, capabilities, reason } = z.strictObject({ userId: staffId, capabilities: ticked, reason: reasonText }).parse(raw);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, userId);
  return eachGrant(capabilities, (capability) => revokeStaffCapability(op, { userId, capability, reason }));
}

export type GrantRequest = Pick<LiveApproval, "id" | "step" | "status" | "reason"> & { capability: PlatformCapability; until: Date | null };
const storedGrant = (userId: string) => z.strictObject({ userId: z.literal(userId), capability: capabilityName, expiresAt: z.string().nullable() });
/** The live requests for a sensitive permission of one staff member, one per permission. */
export async function staffGrantRequests(op: OperatorScope, userId: string): Promise<GrantRequest[]> {
  const id = staffId.parse(userId);
  return (await liveApprovals(op, { actionKey: "grant.sensitive", targetKind: "operator", targetId: id })).flatMap(({ payload, id: requestId, step, status, reason }) => {
    const p = storedGrant(id).safeParse(payload).data;
    return p ? [{ id: requestId, step, status, reason, capability: p.capability, until: p.expiresAt ? new Date(p.expiresAt) : null }] : [];
  });
}
/** Give exactly the permission the actor asked for and a second person approved: permission, end and reason are the stored ones. */
export async function runApprovedGrant(op: OperatorScope, userId: string, approvalId: number): Promise<void> {
  const id = staffId.parse(userId);
  await requirePlatformCap(op, "staff.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, approvalId, { actionKey: "grant.sensitive", targetKind: "operator", targetId: id }, storedGrant(id));
  await grantStaffCapability(op, { userId: id, capability: payload.capability, reason, expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : undefined, approvalRequestId: approvalId });
}

/**
 * Deactivate a staff member (staff.manage): all grants (with their `operator_grant_event` rows), the operator's open approval requests
 * and all sessions go in one transaction, and `platform_operator.deactivated_at` makes `operatorScope` return null from then on. The last
 * standing holder of `staff.manage` or `break_glass.approve` cannot be deactivated. The row stays: a deactivated operator is still staff
 * and therefore never an `accounts.*` target.
 */
export async function deactivateStaff(op: OperatorScope, userId: string, raw: unknown): Promise<{ revokedGrants: number; endedSessions: number }> {
  const w = why.parse(raw);
  const id = staffId.parse(userId);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, id);
  return governed(op, { capability: "staff.manage", action: "staff.deactivate", subjectKind: "staff", subjectId: id, reasonCode: w.reasonCode, reason: w.reason }, async (tx) => {
    for (const capability of LAST_HOLDER_PROTECTED) {
      const holders = await tx.select({ userId: operatorGrant.userId, standing: sql<boolean>`(${operatorGrant.expiresAt} is null)` }).from(operatorGrant).where(eq(operatorGrant.capability, capability)).orderBy(asc(operatorGrant.userId)).for("update");
      if (holders.some((h) => h.userId === id) && !holders.some((h) => h.userId !== id && h.standing)) throw new DomainError("last_holder", `Pemegang aktif terakhir izin ${capability} tidak dapat dinonaktifkan.`);
    }
    const [target] = await tx.select({ userId: platformOperator.userId, deactivatedAt: platformOperator.deactivatedAt }).from(platformOperator).where(eq(platformOperator.userId, id)).for("update");
    if (!target) throw new DomainError("not_found", "Staf tidak ditemukan.");
    if (target.deactivatedAt) throw new DomainError("conflict", "Staf sudah dinonaktifkan.");
    const gone = await tx.delete(operatorGrant).where(eq(operatorGrant.userId, id)).returning({ capability: operatorGrant.capability });
    if (gone.length > 0) await tx.insert(operatorGrantEvent).values(gone.map((g) => ({ operatorUserId: id, capability: g.capability, action: "revoke" as const, source: "product" as const, actorUserId: op.userId, reason: `deaktivasi: ${w.reason}` })));
    await tx.update(approvalRequest).set({ status: "cancelled" }).where(and(eq(approvalRequest.requestedBy, id), inArray(approvalRequest.status, ["pending", "approved"])));
    const ended = await tx.delete(session).where(eq(session.userId, id)).returning({ id: session.id });
    await tx.update(platformOperator).set({ deactivatedAt: sql`now()` as unknown as Date }).where(eq(platformOperator.userId, id));
    return { revokedGrants: gone.length, endedSessions: ended.length };
  });
}

/** Reactivate (staff.manage). Grants are not restored: each capability is granted again through the normal, audited path. */
export async function reactivateStaff(op: OperatorScope, userId: string, raw: unknown): Promise<void> {
  const w = why.parse(raw);
  const id = staffId.parse(userId);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, id);
  await governed(op, { capability: "staff.manage", action: "staff.reactivate", subjectKind: "staff", subjectId: id, reasonCode: w.reasonCode, reason: w.reason }, async (tx) => {
    const done = await tx.update(platformOperator).set({ deactivatedAt: null }).where(and(eq(platformOperator.userId, id), sql`${platformOperator.deactivatedAt} is not null`)).returning({ id: platformOperator.userId });
    if (done.length === 0) throw new DomainError("conflict", "Staf tidak sedang dinonaktifkan atau tidak ditemukan.");
  });
}

/** End every session of a staff member (staff.manage). */
export async function revokeStaffSessions(op: OperatorScope, userId: string, raw: unknown): Promise<number> {
  const w = why.parse(raw);
  const id = staffId.parse(userId);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, id);
  return governed(op, { capability: "staff.manage", action: "staff.revoke_sessions", subjectKind: "staff", subjectId: id, reasonCode: w.reasonCode, reason: w.reason }, async (tx) => {
    const [t] = await tx.select({ id: platformOperator.userId }).from(platformOperator).where(eq(platformOperator.userId, id));
    if (!t) throw new DomainError("not_found", "Staf tidak ditemukan.");
    return (await tx.delete(session).where(eq(session.userId, id)).returning({ id: session.id })).length;
  });
}

// ── Staff MFA reset: staff.manage with four-eyes (`staff.mfa_reset`), never through accounts.* ───────────────────────────
export interface StaffMfaPayload {
  kind: "staff_mfa_reset";
  userId: string;
}
const staffMfaPayload = (userId: string): StaffMfaPayload => ({ kind: "staff_mfa_reset", userId });
export interface StaffMfaOutcome {
  supportActionId: number;
  outcome: "mfa_reset_awaiting_approval" | "mfa_reset_done" | "mfa_reset_cancelled";
  approvalRequestId: number | null;
  replayed: boolean;
}

/** Request a staff member's MFA reset (staff.manage). Records the request only; a second `staff.manage` holder approves the exact payload. */
export async function requestStaffMfaReset(op: OperatorScope, userId: string, raw: unknown): Promise<StaffMfaOutcome> {
  const i = why.extend({ idempotencyKey }).parse(raw);
  const id = staffId.parse(userId);
  await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, id);
  return governed(op, { capability: "staff.manage", action: "staff.mfa_reset_request", subjectKind: "staff", subjectId: id, reasonCode: i.reasonCode, reason: i.reason }, async (tx) => {
    const [t] = await tx.select({ id: platformOperator.userId }).from(platformOperator).where(eq(platformOperator.userId, id));
    if (!t) throw new DomainError("not_found", "Staf tidak ditemukan.");
    const [prior] = await tx.select().from(supportAction).where(eq(supportAction.idempotencyKey, i.idempotencyKey));
    if (prior) {
      if (prior.requestedBy !== op.userId || prior.actionKind !== "reset_mfa" || prior.subjectId !== id) throw new DomainError("idempotency_conflict", "Kunci idempotensi ini sudah dipakai untuk tindakan lain.");
      return { supportActionId: prior.id, outcome: prior.status === "executed" ? ("mfa_reset_done" as const) : ("mfa_reset_awaiting_approval" as const), approvalRequestId: prior.approvalRequestId, replayed: true };
    }
    const approval = await requestApproval(withinTx(op, tx), { actionKey: "staff.mfa_reset", targetKind: "staff", targetId: id, payload: staffMfaPayload(id), reason: i.reason });
    const [row] = await tx.insert(supportAction).values({ caseId: null, subjectKind: "user", subjectId: id, actionKind: "reset_mfa", actionKey: "staff.mfa_reset", status: "awaiting_approval", requestedBy: op.userId, approvalRequestId: approval.id, idempotencyKey: i.idempotencyKey, reasonCode: i.reasonCode }).returning({ id: supportAction.id });
    return { supportActionId: row!.id, outcome: "mfa_reset_awaiting_approval" as const, approvalRequestId: approval.id, replayed: false };
  });
}

/** Execute the approved staff MFA reset: the requester only, the approval consumed in the same transaction, the staff member's factor and sessions removed, a notice mailed. */
export async function executeStaffMfaReset(op: OperatorScope, supportActionId: number): Promise<StaffMfaOutcome> {
  await requirePlatformCap(op, "staff.manage");
  return op.exec.transaction(async (tx) => {
    if (!(await holdsCapability(tx, op.userId, "staff.manage"))) throw new DomainError("forbidden", "Akses ditolak: butuh izin staff.manage.");
    const [a] = await tx.select().from(supportAction).where(and(eq(supportAction.id, supportActionId), eq(supportAction.actionKey, "staff.mfa_reset"), eq(supportAction.requestedBy, op.userId))).for("update");
    if (!a || !a.approvalRequestId) throw new DomainError("not_found", "Permintaan reset tidak ditemukan.");
    if (a.status === "executed") return { supportActionId, outcome: "mfa_reset_done" as const, approvalRequestId: a.approvalRequestId, replayed: true };
    const [ap] = await tx.select().from(approvalRequest).where(eq(approvalRequest.id, a.approvalRequestId));
    if (!ap || ["rejected", "expired", "cancelled"].includes(ap.status) || ap.expiresAt.getTime() <= Date.now()) {
      await tx.update(supportAction).set({ status: "cancelled", resultCode: "approval_not_granted", updatedAt: sql`now()` as unknown as Date }).where(and(eq(supportAction.id, supportActionId), eq(supportAction.status, "awaiting_approval")));
      return { supportActionId, outcome: "mfa_reset_cancelled" as const, approvalRequestId: a.approvalRequestId, replayed: false };
    }
    if (ap.status === "pending") throw new DomainError("awaiting_approval", "Menunggu penyetuju kedua.");
    const subject = { actionKey: "staff.mfa_reset", targetKind: "staff", targetId: a.subjectId } as const;
    const { payloadSha256 } = await approvedRequest(tx, op, ap.id, subject, z.strictObject({ kind: z.literal("staff_mfa_reset"), userId: z.literal(a.subjectId) }));
    await consumeApproval(tx, op, { approvalId: ap.id, ...subject, payloadSha256 });
    const [u] = await tx.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, a.subjectId));
    await resetNow(tx, op, a.subjectId, "staff.manage");
    await tx.update(supportAction).set({ status: "approved", updatedAt: sql`now()` as unknown as Date }).where(and(eq(supportAction.id, supportActionId), eq(supportAction.status, "awaiting_approval")));
    await tx.update(supportAction).set({ status: "executed", executedAt: sql`now()` as unknown as Date, resultCode: "mfa_reset", updatedAt: sql`now()` as unknown as Date }).where(and(eq(supportAction.id, supportActionId), eq(supportAction.status, "approved")));
    if (u) await dbMailer(tx).send({ to: u.email, subject: "Verifikasi dua langkah akun staf direset", text: `Halo ${u.name},\nVerifikasi dua langkah akun staf kamu direset. Daftarkan lagi saat masuk berikutnya.` });
    await tx.insert(auditLog).values({ actorUserId: op.userId, actorCapability: "staff.manage", action: "staff.mfa_reset_execute", subjectKind: "staff", subjectId: a.subjectId, purposeCode: a.reasonCode, accessLevel: "write", outcome: "allowed", reason: `approval:${ap.id}` });
    return { supportActionId, outcome: "mfa_reset_done" as const, approvalRequestId: ap.id, replayed: false };
  });
}

// ── SA-39 access review ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface AccessReviewRow {
  operatorUserId: string;
  name: string;
  email: string;
  capability: string;
  grantedAt: Date;
  expiresAt: Date | null;
  /** NULL = never used since last-use tracking began (a real source: `operator_grant.last_used_at`, written when a console operation passes the capability check). */
  lastUsedAt: Date | null;
  source: string | null;
  lastDecision: { decision: string; at: Date; by: string } | null;
  own: boolean;
}
/** Every standing or timed grant of every active staff member with its last use, for the reviewer to confirm or revoke (access.review). */
export async function accessReviewList(op: OperatorScope): Promise<AccessReviewRow[]> {
  await requirePlatformCap(op, "access.review");
  const rows = await op.exec
    .select({
      operatorUserId: operatorGrant.userId,
      name: user.name,
      email: user.email,
      capability: operatorGrant.capability,
      grantedAt: operatorGrant.createdAt,
      expiresAt: operatorGrant.expiresAt,
      lastUsedAt: operatorGrant.lastUsedAt,
      source: sql<string | null>`(select e.source from operator_grant_event e where e.operator_user_id = ${operatorGrant.userId} and e.capability = ${operatorGrant.capability} and e.action = 'grant' order by e.id desc limit 1)`,
    })
    .from(operatorGrant)
    .innerJoin(platformOperator, eq(platformOperator.userId, operatorGrant.userId))
    .innerJoin(user, eq(user.id, operatorGrant.userId))
    .where(and(isNull(platformOperator.deactivatedAt), sql`(${operatorGrant.expiresAt} is null or ${operatorGrant.expiresAt} > now())`))
    .orderBy(asc(user.name), asc(user.email), asc(operatorGrant.capability));
  // The latest decision of every grant, however old it is.
  const decisions = await op.exec.selectDistinctOn([accessReviewDecision.operatorUserId, accessReviewDecision.capability]).from(accessReviewDecision).orderBy(accessReviewDecision.operatorUserId, accessReviewDecision.capability, desc(accessReviewDecision.id));
  return rows.map((r) => {
    const d = decisions.find((x) => x.operatorUserId === r.operatorUserId && x.capability === r.capability);
    return { ...r, lastDecision: d ? { decision: d.decision, at: d.createdAt, by: d.reviewerUserId } : null, own: r.operatorUserId === op.userId };
  });
}

/**
 * Confirm or revoke one grant (access.review). Confirming never covers the reviewer's own grants (CHECK `reviewer <> operator`).
 * Revoking also needs `staff.manage` and goes through the T-60 revoke (last-holder protection, request cancellation, session removal) in
 * the same transaction as the decision row, so a refused revoke leaves no "revoked" decision behind.
 */
export async function reviewGrant(op: OperatorScope, raw: unknown): Promise<void> {
  const i = z.strictObject({ operatorUserId: staffId, capability: capabilityName, decision: z.enum(["confirmed", "revoked"]), reason: reasonText }).parse(raw);
  await requirePlatformCap(op, "access.review");
  if (i.decision === "revoked") await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, i.operatorUserId);
  await governed(op, { capability: "access.review", action: `access_review.${i.decision}`, subjectKind: "staff", subjectId: i.operatorUserId, reasonCode: `grant_${i.decision}`, reason: named(i.capability, i.reason) }, async (tx) => {
    const [g] = await tx.select().from(operatorGrant).where(and(eq(operatorGrant.userId, i.operatorUserId), eq(operatorGrant.capability, i.capability))).for("update");
    if (!g) throw new DomainError("not_found", "Izin tidak ditemukan (mungkin sudah dicabut).");
    await tx.insert(accessReviewDecision).values({ reviewerUserId: op.userId, operatorUserId: i.operatorUserId, capability: i.capability, decision: i.decision, lastUsedAt: g.lastUsedAt, grantCreatedAt: g.createdAt, reason: i.reason });
    if (i.decision === "revoked") await revokeCapability(withinTx(op, tx), { userId: i.operatorUserId, capability: i.capability, reason: named("review akses", i.reason) });
  });
}
/** The same decision on the ticked permissions of one staff member, one review and one audit row each. */
export async function reviewGrants(op: OperatorScope, raw: unknown): Promise<GrantBatch> {
  const { operatorUserId, capabilities, decision, reason } = z.strictObject({ operatorUserId: staffId, capabilities: ticked, decision: z.enum(["confirmed", "revoked"]), reason: reasonText }).parse(raw);
  await requirePlatformCap(op, "access.review");
  if (decision === "revoked") await requirePlatformCap(op, "staff.manage");
  refuseSelf(op, operatorUserId);
  return eachGrant(capabilities, (capability) => reviewGrant(op, { operatorUserId, capability, decision, reason }));
}
