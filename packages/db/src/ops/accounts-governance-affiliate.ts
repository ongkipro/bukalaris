// SA-11 affiliate account governance (T-72 slice A; ADR-0015, D-29, D-72): the masked list and diagnostic view of platform affiliate
// accounts and their SA-23 search hits. After the direction change of 2026-11-15 a store's affiliate memberships belong to its seller;
// the Owner console keeps the platform-wide suspension (`setAffiliateSuspension` in accounts-governance-support.ts) and the sign-in
// support actions on the affiliate's user. Masking happens here, before any DTO exists, and a staff identity is never listed or a target.
import { and, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { affiliate, affiliateCode, affiliateCommission, affiliateCorrection, affiliateCounter, affiliateMembership, AFFILIATE_STATUSES } from "../affiliate/schema-affiliate.ts";
import { platformOperator, session, store, user } from "../schema.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { containing, searchText } from "../seller/commerce/search.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { withPersonalDataAccess } from "./console-access.ts";
import { maskEmail, maskName, maskPhone, requireAccountTarget } from "./accounts-governance.ts";
import { affiliateRiskCounters } from "../affiliate/risk.ts";
import { neighboursOf, type Neighbours } from "./neighbours.ts";
import { accountStatusEvent, supportAction, supportCase } from "./schema-governance.ts";
import type { AccountProjection } from "./accounts-governance-accounts.ts";
import type { AffiliateStatus } from "../affiliate/accounts.ts";
import type { CommissionStatus } from "../affiliate/membership.ts";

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
  /** Commission recorded in the last 30 days, cancelled ones left out. */
  commission30Idr: number;
  /** The newest commission or the day of the newest counted click. */
  lastActivityAt: Date | null;
  createdAt: Date;
}
export type AffiliateCounts = Record<"all" | AffiliateStatus, number>;
const PAGE = 50;
const listInput = z.strictObject({ status: z.enum(AFFILIATE_STATUSES).optional(), cursor: affiliateIdSchema.optional(), q: z.string().optional() });

/** What the list search may look for: the account id, an affiliate code (part of it) or the name of a store it joined. Never a name, e-mail or phone of the affiliate. */
function affiliateMatching(raw: unknown) {
  const q = searchText(raw);
  if (!q) return undefined;
  return or(
    /^[1-9]\d{0,14}$/.test(q) ? eq(affiliate.id, Number(q)) : undefined,
    sql`exists (select 1 from ${affiliateCode} where ${affiliateCode.affiliateId} = ${affiliate.id} and ${ilike(affiliateCode.code, containing(q))})`,
    sql`exists (select 1 from ${affiliateMembership} join ${store} on ${store.id} = ${affiliateMembership.storeId} where ${affiliateMembership.affiliateId} = ${affiliate.id} and ${ilike(store.name, containing(q))})`,
  );
}

const commission30 = sql<string>`(select coalesce(sum(c.commission_idr), 0) from ${affiliateCommission} c where c.affiliate_id = ${affiliate.id} and c.status <> 'void' and c.created_at > now() - interval '30 days')`;
const lastActivity = sql<Date | string | null>`greatest((select max(c.created_at) from ${affiliateCommission} c where c.affiliate_id = ${affiliate.id}), (select max(n.day)::timestamp at time zone 'UTC' from ${affiliateCounter} n where n.affiliate_id = ${affiliate.id} and n.kind = 'click_captured' and n.n > 0))`;

/** SA-11 list, newest first, 50 a page, searched over all accounts (`q`, C21): masked values only, staff identities left out. The read is a recorded masked access. */
export async function listAffiliateAccounts(op: OperatorScope, raw: unknown): Promise<{ items: AffiliateListItem[]; nextCursor: number | null; /** Accounts per status under the same search. */ counts: AffiliateCounts }> {
  await requirePlatformCap(op, "affiliate.accounts.read");
  const f = listInput.parse(raw);
  const { rows, tally } = await withPersonalDataAccess(
    op,
    { capability: "affiliate.accounts.read", targetKind: "affiliate_list", targetId: f.status ?? "all", fieldClass: "email", purposeCode: "support_case", reason: "daftar akun afiliasi", accessLevel: "masked" },
    async (tx) => ({
      rows: await tx
        .select({ id: affiliate.id, name: affiliate.displayName, email: user.email, status: affiliate.status, memberships, commission30, lastActivity, createdAt: affiliate.createdAt })
        .from(affiliate)
        .innerJoin(user, eq(user.id, affiliate.userId))
        .where(and(notStaff, affiliateMatching(f.q), f.status ? eq(affiliate.status, f.status) : undefined, f.cursor ? lt(affiliate.id, f.cursor) : undefined))
        .orderBy(desc(affiliate.id))
        .limit(PAGE + 1),
      tally: await tx.select({ status: affiliate.status, n: sql<number>`count(*)::int` }).from(affiliate).where(and(notStaff, affiliateMatching(f.q))).groupBy(affiliate.status),
    }),
  );
  const counts: AffiliateCounts = { all: 0, pending: 0, active: 0, rejected: 0, suspended: 0, closed: 0 };
  for (const t of tally) {
    counts[t.status] = t.n;
    counts.all += t.n;
  }
  const page = rows.slice(0, PAGE);
  return {
    items: page.map((r) => ({ id: r.id, maskedName: maskName(r.name), maskedEmail: maskEmail(r.email), status: r.status, memberships: r.memberships, commission30Idr: Number(r.commission30), lastActivityAt: r.lastActivity ? new Date(r.lastActivity) : null, createdAt: r.createdAt })),
    nextCursor: rows.length > PAGE ? page[page.length - 1]!.id : null,
    counts,
  };
}

/** The accounts right above and below one account in that list. */
export async function affiliateNeighbours(op: OperatorScope, id: number, raw: unknown = {}): Promise<Neighbours> {
  await requirePlatformCap(op, "affiliate.accounts.read");
  const f = listInput.parse(raw);
  return neighboursOf(op.exec, { id: affiliate.id, from: sql`${affiliate}`, found: and(notStaff, affiliateMatching(f.q), f.status ? eq(affiliate.status, f.status) : undefined), order: [desc(affiliate.id)] }, id);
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
  memberships: { storeId: number; storeName: string; storeSlug: string; storeStatus: string; status: string; /** What this store still owes: ready commission after open corrections, as on its statement. */ netOwedIdr: number }[];
  /** The commissions of all stores together, one sum per state; the states and amounts are those of the stores' statements. */
  commissions: Record<CommissionStatus, { count: number; idr: number }>;
  openCorrectionsIdr: number;
  /** Counts of the last 30 days (SEC-20), without a verdict: no threshold is decided. */
  risk: { clicks: number; orders: number; voided: number; selfReferral: number; refused: number; nonNavigation: number };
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
      const [stores, sessions, openCases, history, actions, sums, corrections, risk] = await Promise.all([
        tx.select({ storeId: store.id, storeName: store.name, storeSlug: store.slug, storeStatus: store.status, status: affiliateMembership.status }).from(affiliateMembership).innerJoin(store, eq(store.id, affiliateMembership.storeId)).where(eq(affiliateMembership.affiliateId, id)).orderBy(store.id),
        tx.select({ active: sql<number>`count(*) filter (where ${session.expiresAt} > now())::int`, newest: sql<Date | string | null>`max(${session.createdAt}) filter (where ${session.expiresAt} > now())` }).from(session).where(eq(session.userId, owner.userId)),
        tx.select({ id: supportCase.id, caseNumber: supportCase.caseNumber, title: supportCase.title, status: supportCase.status }).from(supportCase).where(and(eq(supportCase.subjectKind, "affiliate"), eq(supportCase.subjectId, String(id)), sql`${supportCase.status} in ('open', 'in_progress', 'waiting')`)).orderBy(desc(supportCase.id)),
        tx.select({ id: accountStatusEvent.id, subjectKind: accountStatusEvent.subjectKind, fromStatus: accountStatusEvent.fromStatus, toStatus: accountStatusEvent.toStatus, reasonCode: accountStatusEvent.reasonCode, createdAt: accountStatusEvent.createdAt }).from(accountStatusEvent).where(subject(accountStatusEvent.subjectKind, accountStatusEvent.subjectId)).orderBy(desc(accountStatusEvent.id)).limit(20),
        tx.select({ id: supportAction.id, subjectKind: supportAction.subjectKind, actionKind: supportAction.actionKind, status: supportAction.status, resultCode: supportAction.resultCode, approvalRequestId: supportAction.approvalRequestId, createdAt: supportAction.createdAt }).from(supportAction).where(subject(supportAction.subjectKind, supportAction.subjectId)).orderBy(desc(supportAction.id)).limit(20),
        tx.select({ storeId: affiliateCommission.storeId, status: affiliateCommission.status, count: sql<number>`count(*)::int`, idr: sql<string>`sum(${affiliateCommission.commissionIdr})` }).from(affiliateCommission).where(eq(affiliateCommission.affiliateId, id)).groupBy(affiliateCommission.storeId, affiliateCommission.status),
        tx.select({ storeId: affiliateCorrection.storeId, idr: sql<string>`sum(${affiliateCorrection.amountIdr})` }).from(affiliateCorrection).where(and(eq(affiliateCorrection.affiliateId, id), isNull(affiliateCorrection.paymentId))).groupBy(affiliateCorrection.storeId),
        affiliateRiskCounters(tx, { affiliateId: id }),
      ]);
      const commissions: AffiliateDiagnostics["commissions"] = { pending: { count: 0, idr: 0 }, payable: { count: 0, idr: 0 }, paid: { count: 0, idr: 0 }, confirmed: { count: 0, idr: 0 }, disputed: { count: 0, idr: 0 }, void: { count: 0, idr: 0 } };
      const owed = new Map<number, number>();
      for (const c of sums) {
        commissions[c.status].count += c.count;
        commissions[c.status].idr += Number(c.idr);
        if (c.status === "payable") owed.set(c.storeId, Number(c.idr));
      }
      for (const k of corrections) owed.set(k.storeId, (owed.get(k.storeId) ?? 0) + Number(k.idr));
      const s = sessions[0]!;
      const r = risk.affiliates[0]; // no row: nothing was counted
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
        memberships: stores.map((m) => ({ ...m, netOwedIdr: owed.get(m.storeId) ?? 0 })),
        commissions,
        openCorrectionsIdr: corrections.reduce((sum, k) => sum + Number(k.idr), 0),
        risk: { clicks: r?.clicksCaptured ?? 0, orders: r?.attributedOrders ?? 0, voided: r?.voidedOrders ?? 0, selfReferral: r?.selfReferralSuppressed ?? 0, refused: r?.clickRefusedRate ?? 0, nonNavigation: r?.clickNonNavigation ?? 0 },
        openCases: openCases.map((c) => ({ ...c, caseNumber: c.caseNumber! })),
        history,
        actions,
      };
    },
  );
}
