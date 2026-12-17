// SA-11 affiliate account governance (T-72 slice A; ADR-0015, D-29, D-72): the masked list and diagnostic view of platform affiliate
// accounts and their SA-23 search hits. After the direction change of 2026-11-15 a store's affiliate memberships belong to its seller;
// the Owner console keeps the platform-wide suspension (`setAffiliateSuspension` in accounts-governance-support.ts) and the sign-in
// support actions on the affiliate's user. Masking happens here, before any DTO exists, and a staff identity is never listed or a target.
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { affiliate, affiliateMembership, AFFILIATE_STATUSES } from "../affiliate/schema-affiliate.ts";
import { platformOperator, session, store, user } from "../schema.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { withPersonalDataAccess } from "./console-access.ts";
import { maskEmail, maskName, maskPhone, requireAccountTarget } from "./accounts-governance.ts";
import { accountStatusEvent, supportAction, supportCase } from "./schema-governance.ts";
import type { AccountProjection } from "./accounts-governance-accounts.ts";
import type { AffiliateStatus } from "../affiliate/accounts.ts";

const notStaff = sql`not exists (select 1 from ${platformOperator} o where o.user_id = ${affiliate.userId})`;
const memberships = sql<number>`(select count(*)::int from ${affiliateMembership} m where m.affiliate_id = ${affiliate.id})`;

/**
 * SA-23 hits of the affiliate kind. An e-mail matches the affiliate's sign-in address, a mobile number its canonical contact phone and an
 * internal id its user id (the reference both kinds share). Only operators who also hold `affiliate.accounts.read` see these hits.
 */
export const affiliateProjection: AccountProjection = {
  kind: "affiliate",
  capability: "affiliate.accounts.read",
  async find(tx, q) {
    const match = q.kind === "email" ? sql`lower(${user.email}) = ${q.value}` : q.kind === "phone" ? eq(affiliate.contactPhone, q.value) : eq(affiliate.userId, q.value);
    const rows = await tx
      .select({ id: affiliate.id, name: affiliate.displayName, email: user.email, status: affiliate.status, memberships })
      .from(affiliate)
      .innerJoin(user, eq(user.id, affiliate.userId))
      .where(and(match, notStaff))
      .limit(5);
    return rows.map((r) => ({ kind: "affiliate" as const, id: String(r.id), maskedName: maskName(r.name), maskedEmail: maskEmail(r.email), status: r.status, memberships: r.memberships }));
  },
};

/** An affiliate id from a URL or a form: plain digits (no sign, exponent or padding) within the safe integer range. */
export const affiliateIdSchema = z.union([z.number(), z.string().regex(/^[1-9]\d{0,15}$/).transform(Number)]).pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

export interface AffiliateListItem {
  id: number;
  maskedName: string;
  maskedEmail: string;
  status: AffiliateStatus;
  memberships: number;
  createdAt: Date;
}
const PAGE = 50;
const listInput = z.strictObject({ status: z.enum(AFFILIATE_STATUSES).optional(), cursor: affiliateIdSchema.optional() });

/** SA-11 list, newest first, 50 a page: masked values only, staff identities left out. The read is a recorded masked access. */
export async function listAffiliateAccounts(op: OperatorScope, raw: unknown): Promise<{ items: AffiliateListItem[]; nextCursor: number | null }> {
  await requirePlatformCap(op, "affiliate.accounts.read");
  const f = listInput.parse(raw);
  const rows = await withPersonalDataAccess(
    op,
    { capability: "affiliate.accounts.read", targetKind: "affiliate_list", targetId: f.status ?? "all", fieldClass: "email", purposeCode: "support_case", reason: "daftar akun afiliasi", accessLevel: "masked" },
    (tx) =>
      tx
        .select({ id: affiliate.id, name: affiliate.displayName, email: user.email, status: affiliate.status, memberships, createdAt: affiliate.createdAt })
        .from(affiliate)
        .innerJoin(user, eq(user.id, affiliate.userId))
        .where(and(notStaff, f.status ? eq(affiliate.status, f.status) : undefined, f.cursor ? lt(affiliate.id, f.cursor) : undefined))
        .orderBy(desc(affiliate.id))
        .limit(PAGE + 1),
  );
  const page = rows.slice(0, PAGE);
  return {
    items: page.map((r) => ({ id: r.id, maskedName: maskName(r.name), maskedEmail: maskEmail(r.email), status: r.status, memberships: r.memberships, createdAt: r.createdAt })),
    nextCursor: rows.length > PAGE ? page[page.length - 1]!.id : null,
  };
}

export interface AffiliateDiagnostics {
  id: number;
  /** The affiliate's sign-in account: the target of the session, recovery and second-factor actions. */
  userId: string;
  maskedName: string;
  maskedEmail: string;
  maskedPhone: string;
  emailVerified: boolean;
  status: AffiliateStatus;
  /** The reason the affiliate sees in the portal while the account is suspended or closed. */
  statusReason: string | null;
  /** The sign-in identity itself is suspended (SA-24): the portal refuses it whatever the account status. */
  identitySuspended: boolean;
  mfaEnrolled: boolean;
  activeSessions: number;
  lastSessionAt: Date | null;
  createdAt: Date;
  memberships: { storeId: number; storeName: string; storeSlug: string; storeStatus: string; status: string }[];
  openCases: { id: number; caseNumber: string; title: string; status: string }[];
  history: { id: number; subjectKind: string; fromStatus: string | null; toStatus: string; reasonCode: string; createdAt: Date }[];
  actions: { id: number; subjectKind: string; actionKind: string; status: string; resultCode: string | null; approvalRequestId: number | null; createdAt: Date }[];
}

/** The masked SA-11 view of one affiliate account (affiliate.accounts.read): an unknown id and a staff identity are both not-found. */
export async function affiliateAccountDiagnostics(op: OperatorScope, rawId: unknown): Promise<AffiliateDiagnostics> {
  await requirePlatformCap(op, "affiliate.accounts.read");
  const parsed = affiliateIdSchema.safeParse(rawId);
  if (!parsed.success) throw new DomainError("not_found", "Akun afiliasi tidak ditemukan.");
  const id = parsed.data;
  const [owner] = await op.exec.select({ userId: affiliate.userId }).from(affiliate).where(eq(affiliate.id, id));
  if (!owner) throw new DomainError("not_found", "Akun afiliasi tidak ditemukan.");
  await requireAccountTarget(op, owner.userId, "affiliate.accounts.read");
  const subject = (kind: typeof accountStatusEvent.subjectKind | typeof supportAction.subjectKind, sid: typeof accountStatusEvent.subjectId | typeof supportAction.subjectId) =>
    or(and(eq(kind, "affiliate"), eq(sid, String(id))), and(eq(kind, "user"), eq(sid, owner.userId)));
  return withPersonalDataAccess(
    op,
    { capability: "affiliate.accounts.read", targetKind: "affiliate", targetId: String(id), fieldClass: "phone", /* the protected contact phone, besides the masked e-mail and name */ purposeCode: "support_case", reason: "tampilan diagnostik akun afiliasi", accessLevel: "masked" },
    async (tx) => {
      const [a] = await tx
        .select({ name: affiliate.displayName, phone: affiliate.contactPhone, status: affiliate.status, statusReason: affiliate.statusReason, createdAt: affiliate.createdAt, email: user.email, emailVerified: user.emailVerified, mfa: user.twoFactorEnabled, suspendedAt: user.suspendedAt })
        .from(affiliate)
        .innerJoin(user, eq(user.id, affiliate.userId))
        .where(eq(affiliate.id, id));
      if (!a) throw new DomainError("not_found", "Akun afiliasi tidak ditemukan.");
      const [stores, sessions, openCases, history, actions] = await Promise.all([
        tx.select({ storeId: store.id, storeName: store.name, storeSlug: store.slug, storeStatus: store.status, status: affiliateMembership.status }).from(affiliateMembership).innerJoin(store, eq(store.id, affiliateMembership.storeId)).where(eq(affiliateMembership.affiliateId, id)).orderBy(store.id),
        tx.select({ active: sql<number>`count(*) filter (where ${session.expiresAt} > now())::int`, newest: sql<Date | string | null>`max(${session.createdAt}) filter (where ${session.expiresAt} > now())` }).from(session).where(eq(session.userId, owner.userId)),
        tx.select({ id: supportCase.id, caseNumber: supportCase.caseNumber, title: supportCase.title, status: supportCase.status }).from(supportCase).where(and(eq(supportCase.subjectKind, "affiliate"), eq(supportCase.subjectId, String(id)), sql`${supportCase.status} in ('open', 'in_progress', 'waiting')`)).orderBy(desc(supportCase.id)),
        tx.select({ id: accountStatusEvent.id, subjectKind: accountStatusEvent.subjectKind, fromStatus: accountStatusEvent.fromStatus, toStatus: accountStatusEvent.toStatus, reasonCode: accountStatusEvent.reasonCode, createdAt: accountStatusEvent.createdAt }).from(accountStatusEvent).where(subject(accountStatusEvent.subjectKind, accountStatusEvent.subjectId)).orderBy(desc(accountStatusEvent.id)).limit(20),
        tx.select({ id: supportAction.id, subjectKind: supportAction.subjectKind, actionKind: supportAction.actionKind, status: supportAction.status, resultCode: supportAction.resultCode, approvalRequestId: supportAction.approvalRequestId, createdAt: supportAction.createdAt }).from(supportAction).where(subject(supportAction.subjectKind, supportAction.subjectId)).orderBy(desc(supportAction.id)).limit(20),
      ]);
      const s = sessions[0]!;
      return {
        id,
        userId: owner.userId,
        maskedName: maskName(a.name),
        maskedEmail: maskEmail(a.email),
        maskedPhone: maskPhone(a.phone),
        emailVerified: a.emailVerified,
        status: a.status,
        statusReason: a.statusReason,
        identitySuspended: a.suspendedAt !== null,
        mfaEnrolled: a.mfa,
        activeSessions: s.active,
        lastSessionAt: s.newest ? new Date(s.newest) : null,
        createdAt: a.createdAt,
        memberships: stores,
        openCases: openCases.map((c) => ({ ...c, caseNumber: c.caseNumber! })),
        history,
        actions,
      };
    },
  );
}
