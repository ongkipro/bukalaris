import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor, Tx } from "../client.ts";
import { pgCode } from "../ops/capabilities.ts";
import { CounterUnavailableError, hit } from "../platform/rate-limit.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withAffiliate, withStore } from "../platform/tenant.ts";
import { auditLog, product, store } from "../schema.ts";
import { affiliateCommission, affiliateMembership, affiliateOffer, affiliatePolicy, affiliateProgrammeFreeze, affiliateSellerPolicy, COMMISSION_STATUSES, MEMBERSHIP_STATUSES, AFFILIATE_SOURCE } from "./schema-affiliate.ts";
import { effectiveOfferRate } from "./catalog.ts";
import { notifyAffiliate } from "./notify.ts";
import { RL_AFF_DECISION_MAIL, RL_AFF_STORE_APPLY } from "./settings.ts";
import { ELIGIBILITY_BUSY, lockStoreEligibility } from "./referral.ts";

// Store membership of the affiliate programme and the seller's commission obligations (T-108, ADR-0015 decisions 1 and 4, C-A4). The state machines live in
// the database (`affiliate_membership_guard`, `affiliate_commission_guard`, migration 0028): these services only name the move. An application is written by
// `affiliate_apply()` in the affiliate's own context; the seller reads and reviews its own store's rows under the store policy; the affiliate reads its own rows
// through two definer functions (never another affiliate's, never an order id). Screens are T-110; payments, statement and arrears are T-109 (payments.ts).

export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

const ident = z.number().int().positive().safe();
const application = z.strictObject({
  storeId: ident,
  /** T-109 (ADR-0015 decision 8): the affiliate-notice version the affiliate read and accepted on the application screen (`currentAffiliateTerms(exec, "notice")`). */
  noticeVersion: z.number().int().positive(),
  note: z.string().trim().max(500).optional(),
  channels: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
});

// ── The affiliate's side. `affiliateId` comes from the verified affiliate session (T-110), never from a request field. ────────────────────────────────

/**
 * Apply to one store's programme (RL-AFF-STORE-APPLY: 20 applications per affiliate and day, counted before the database is asked, so a refused attempt
 * spends the budget too). Every refusal (closed or unknown store, blocked, suspended membership, inactive account) is the same `unavailable`, with no hint
 * about the store's decision. Idempotent for a pending or active membership; a rejected one is applied for again.
 */
export async function applyToStore(exec: Executor, affiliateId: number, raw: { storeId: number; noticeVersion: number; note?: string; channels?: string[] }): Promise<{ membershipId: number; status: MembershipStatus }> {
  const id = ident.parse(affiliateId);
  const input = application.parse(raw);
  const budget = await hit(exec, `aff-apply:${id}`, RL_AFF_STORE_APPLY);
  if (budget.count > RL_AFF_STORE_APPLY.limit) throw new DomainError("rate_limited", "Terlalu banyak pengajuan hari ini. Coba lagi besok.");
  const channels = input.channels ?? [];
  try {
    return await withAffiliate(exec, id, async (tx) => {
      const rows = (await tx.execute(sql`select * from public.affiliate_apply(${input.storeId}::bigint, ${input.noticeVersion}::integer, ${input.note ?? null}::text, ${channels.length ? sql`array[${sql.join(channels.map((c) => sql`${c}`), sql`, `)}]::text[]` : sql`'{}'::text[]`})`)) as unknown as { r_membership_id: string; r_status: MembershipStatus }[];
      return { membershipId: Number(rows[0]!.r_membership_id), status: rows[0]!.r_status };
    });
  } catch (err) {
    if (pgCode(err) === "BKAF1") throw new DomainError("unavailable", "Program afiliasi toko ini tidak tersedia untuk kamu.");
    if (pgCode(err) === "BKAF2") throw new DomainError("notice_stale", "Pemberitahuan untuk afiliator sudah diperbarui. Baca versi terbaru lalu ajukan lagi.");
    if (pgCode(err) === "55P03") throw new DomainError("busy", ELIGIBILITY_BUSY); // D-50: the automatic approval's bounded wait
    throw err;
  }
}

export type OwnMembership = { membershipId: number; storeId: number; storeSlug: string; storeName: string; status: MembershipStatus; createdAt: Date; reviewedAt: Date | null; /** The store's reason, when that review told the seller the affiliate reads it (T-182). */ reason: string | null };

export async function listOwnMemberships(exec: Executor, affiliateId: number): Promise<OwnMembership[]> {
  const rows = (await withAffiliate(exec, ident.parse(affiliateId), (tx) => tx.execute(sql`select * from public.affiliate_own_memberships()`))) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    membershipId: Number(r.r_membership_id),
    storeId: Number(r.r_store_id),
    storeSlug: String(r.r_store_slug),
    storeName: String(r.r_store_name),
    status: r.r_status as MembershipStatus,
    createdAt: new Date(r.r_created_at as string),
    reviewedAt: r.r_reviewed_at ? new Date(r.r_reviewed_at as string) : null,
    reason: (r.r_reason as string | null) ?? null,
  }));
}

/** The affiliate's own obligations across stores: amounts and state, never the order (PRIV-7). */
export type OwnCommission = { commissionId: number; storeId: number; status: CommissionStatus; commissionBaseIdr: number; commissionIdr: number; createdAt: Date; payableAt: Date | null };

export async function listOwnCommissions(exec: Executor, affiliateId: number): Promise<OwnCommission[]> {
  const rows = (await withAffiliate(exec, ident.parse(affiliateId), (tx) => tx.execute(sql`select * from public.affiliate_own_commissions()`))) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    commissionId: Number(r.r_commission_id),
    storeId: Number(r.r_store_id),
    status: r.r_status as CommissionStatus,
    commissionBaseIdr: Number(r.r_commission_base_idr),
    commissionIdr: Number(r.r_commission_idr),
    createdAt: new Date(r.r_created_at as string),
    payableAt: r.r_payable_at ? new Date(r.r_payable_at as string) : null,
  }));
}

// ── The seller's side: its own store only (store policy). ────────────────────────────────────────────────────────────────────────────────────────

/** C-A4: what a seller sees of an applicant: display name, listed promotion channels and the application note. No e-mail, phone or tax identity. */
export type Applicant = {
  membershipId: number;
  affiliateId: number;
  displayName: string;
  channels: string[];
  applicationNote: string | null;
  status: MembershipStatus;
  statusReason: string | null;
  appliedAt: Date;
  reviewedAt: Date | null;
};

export async function listMemberships(scope: SellerScope, opts: { status?: MembershipStatus } = {}): Promise<Applicant[]> {
  requireCap(scope, "affiliate.read");
  const status = opts.status ? z.enum(MEMBERSHIP_STATUSES).parse(opts.status) : undefined;
  const m = affiliateMembership;
  return withStore(scope.exec, scope.storeId, (tx) =>
    tx
      .select({ membershipId: m.id, affiliateId: m.affiliateId, displayName: m.displayName, channels: m.channels, applicationNote: m.applicationNote, status: m.status, statusReason: m.statusReason, appliedAt: m.createdAt, reviewedAt: m.reviewedAt })
      .from(m)
      .where(and(eq(m.storeId, scope.storeId), status ? eq(m.status, status) : undefined))
      .orderBy(asc(m.id)),
  );
}

/**
 * Why this decision goes without a mail, or null. A counter that fails is closed for the mail only, in a savepoint: it never stops the decision.
 * Counted in the decision's transaction, so one that is refused or rolled back spends nothing.
 */
async function decisionMailSkip(tx: Tx, membershipId: number): Promise<"limit" | "counter_failed" | null> {
  try {
    const { count } = await tx.transaction((sp) => hit(sp, `aff-decision-mail:${membershipId}`, RL_AFF_DECISION_MAIL));
    return count > RL_AFF_DECISION_MAIL.limit ? "limit" : null;
  } catch (err) {
    if (err instanceof CounterUnavailableError) return "counter_failed";
    throw err;
  }
}

const review = z.discriminatedUnion("to", [
  z.strictObject({ membershipId: ident, to: z.literal("active") }),
  z.strictObject({ membershipId: ident, to: z.enum(["rejected", "suspended"]), reason: z.string().trim().min(1, "Isi alasan.").max(300) }),
]);

/**
 * Approve (pending or suspended -> active), reject (pending) or suspend (active) one membership of this store. A suspension stops new attribution at once
 * and rewrites nothing that was earned. The affiliate reads the reason (T-182, C60): every form that asks for one says so. One mail tells the affiliate, in
 * this transaction (C61), up to RL-AFF-DECISION-MAIL. Capability: the owner's affiliate management (`affiliate.blocks.manage`, the same power as blocking an affiliate).
 */
export async function reviewMembership(scope: SellerScope, raw: { membershipId: number; to: "active" | "rejected" | "suspended"; reason?: string }): Promise<void> {
  requireCap(scope, "affiliate.blocks.manage");
  const input = review.parse(raw);
  const reason = input.to === "active" ? null : input.reason;
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await lockStoreEligibility(tx, scope.storeId); // D-50: waits for orders between their attribution plan and record
    try {
      const rows = await tx
        .update(affiliateMembership)
        .set({ status: input.to, statusReason: reason, reasonShared: reason !== null, reviewedBy: scope.userId, reviewedAt: new Date() })
        .where(and(eq(affiliateMembership.storeId, scope.storeId), eq(affiliateMembership.id, input.membershipId)))
        .returning({ id: affiliateMembership.id });
      if (rows.length === 0) throw new DomainError("not_found", "Pengajuan afiliasi tidak ditemukan.");
    } catch (err) {
      if (pgCode(err) === "23514" && /frozen/.test(String((err as { cause?: { message?: string } }).cause?.message ?? (err as Error).message))) {
        throw new DomainError("programme_frozen", "Program afiliasi toko ini sedang dibekukan oleh Bukalaris: belum bisa menerima anggota baru.");
      }
      if (pgCode(err) === "23514") throw new DomainError("illegal_transition", "Status keanggotaan ini tidak dapat diubah ke status itu.");
      throw err;
    }
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, action: `affiliate.membership.${input.to}`, subjectKind: "affiliate_membership", subjectId: String(input.membershipId), reason });
    const skip = await decisionMailSkip(tx, input.membershipId);
    if (skip) console.log(JSON.stringify({ ts: new Date().toISOString(), level: "warn", event: "affiliate_decision_mail_skipped", storeId: scope.storeId, membershipId: input.membershipId, reason: skip }));
    else await notifyAffiliate(tx, scope, { kind: "membership", id: input.membershipId, to: input.to });
  });
}

/** The store's commission obligations (what the seller owes), newest first. The statement with payments is T-109. */
export type StoreCommission = { commissionId: number; orderId: number; affiliateId: number; status: CommissionStatus; commissionBaseIdr: number; commissionIdr: number; createdAt: Date; payableAt: Date | null; voidReason: string | null };

export async function listStoreCommissions(scope: SellerScope): Promise<StoreCommission[]> {
  requireCap(scope, "affiliate.read");
  const c = affiliateCommission;
  return withStore(scope.exec, scope.storeId, (tx) =>
    tx
      .select({ commissionId: c.id, orderId: c.orderId, affiliateId: c.affiliateId, status: c.status, commissionBaseIdr: c.commissionBaseIdr, commissionIdr: c.commissionIdr, createdAt: c.createdAt, payableAt: c.payableAt, voidReason: c.voidReason })
      .from(c)
      .where(eq(c.storeId, scope.storeId))
      .orderBy(desc(c.id)),
  );
}

// ── Public store directory for the affiliate portal (platform pool only, public store fields only). ─────────────────────────────

export type OpenAffiliateStore = { storeId: number; slug: string; name: string; defaultRateBps: number | null; autoApprove: boolean };

/** Active stores with an open, unfrozen affiliate programme (one of them when `slug` is given). Carries public store fields only (never block/membership hints). */
export async function listOpenAffiliateStores(exec: Executor, slug?: string): Promise<OpenAffiliateStore[]> {
  const rows = await exec
    .select({
      storeId: store.id,
      slug: store.slug,
      name: store.name,
      defaultRateBps: affiliateSellerPolicy.defaultRateBps,
      autoApprove: affiliateSellerPolicy.autoApprove,
    })
    .from(store)
    .innerJoin(affiliateSellerPolicy, eq(affiliateSellerPolicy.storeId, store.id))
    .where(
      and(
        eq(store.status, "active"),
        eq(affiliateSellerPolicy.participation, "open"),
        sql`not exists (select 1 from affiliate_programme_freeze f where f.store_id = ${store.id} and f.lifted_at is null)`,
        slug === undefined ? undefined : eq(store.slug, slug),
      ),
    )
    .orderBy(asc(store.name), asc(store.id));
  return rows;
}

/** What these stores show every visitor of their storefront: the address and the WhatsApp number, when they published one. A store that is not active has no storefront and is left out. */
export async function publicStoreContacts(exec: Executor, storeIds: readonly number[]): Promise<{ storeId: number; slug: string; whatsapp: string | null }[]> {
  if (storeIds.length === 0) return [];
  return exec.select({ storeId: store.id, slug: store.slug, whatsapp: store.whatsapp }).from(store).where(and(eq(store.status, "active"), inArray(store.id, z.array(ident).parse(storeIds))));
}

/** What the page behind a seller's recruiting link shows (AF-13). */
export type AffiliateProgramme = OpenAffiliateStore & {
  holdDays: number;
  /** False while no product earns anything: no standard rate and no active product with its own. */
  paysCommission: boolean;
};

/** The open programme of one store by slug; null alike for an unknown slug and an inactive, closed or frozen store. */
export async function openAffiliateProgramme(exec: Executor, slug: string): Promise<AffiliateProgramme | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const [found] = await listOpenAffiliateStores(exec, slug);
  const [policy] = await exec.select({ holdDays: affiliatePolicy.holdDays }).from(affiliatePolicy).limit(1);
  if (!found || !policy) return null;
  const paysCommission = found.defaultRateBps !== null || (await listStoreAffiliateProducts(exec, found.storeId)).length > 0;
  return { ...found, holdDays: policy.holdDays, paysCommission };
}

/** One product an affiliate earns with; `special`: at a rate of its own instead of the store's standard rate. `offerId` names it on links made before T-182. */
export type StoreAffiliateProduct = { productId: number; offerId: number | null; productTitle: string; rateBps: number; special: boolean };

/** Every active product of one open, active store with a rate above zero (T-182, C58), with or without an offer row: the destinations a link may have. */
export async function listStoreAffiliateProducts(exec: Executor, storeId: number): Promise<StoreAffiliateProduct[]> {
  const sid = ident.parse(storeId);
  const [st] = await exec.select({ status: store.status }).from(store).where(eq(store.id, sid)).limit(1);
  if (!st || st.status !== "active") return [];
  const [sp] = await exec
    .select({ participation: affiliateSellerPolicy.participation, defaultRateBps: affiliateSellerPolicy.defaultRateBps })
    .from(affiliateSellerPolicy)
    .where(eq(affiliateSellerPolicy.storeId, sid))
    .limit(1);
  if (!sp || sp.participation !== "open") return [];
  const [frozen] = await exec
    .select({ id: affiliateProgrammeFreeze.id })
    .from(affiliateProgrammeFreeze)
    .where(and(eq(affiliateProgrammeFreeze.storeId, sid), isNull(affiliateProgrammeFreeze.liftedAt)))
    .limit(1);
  if (frozen) return [];
  const [bounds] = await exec.select({ minRateBps: affiliatePolicy.minRateBps, maxRateBps: affiliatePolicy.maxRateBps }).from(affiliatePolicy).limit(1);
  if (!bounds) return [];
  const rows = await exec
    .select({ offerId: affiliateOffer.id, productId: product.id, productTitle: product.title, offerStatus: affiliateOffer.status, offerRateBps: affiliateOffer.rateBps, productStatus: product.status })
    .from(product)
    .leftJoin(affiliateOffer, and(eq(affiliateOffer.storeId, product.storeId), eq(affiliateOffer.productId, product.id), eq(affiliateOffer.source, AFFILIATE_SOURCE)))
    .where(and(eq(product.storeId, sid), eq(product.status, "active")))
    .orderBy(asc(product.title), asc(product.id));
  return rows
    .map((r) => ({
      productId: r.productId,
      offerId: r.offerId,
      productTitle: r.productTitle,
      rateBps: effectiveOfferRate({ ...r, participation: sp.participation, storeStatus: st.status, defaultRateBps: sp.defaultRateBps, ...bounds }),
      special: r.offerRateBps !== null && r.offerRateBps !== sp.defaultRateBps,
    }))
    .filter((r) => r.rateBps > 0);
}

/** The platform's limits every store programme runs under: how long a click counts, and how long after delivery a commission waits. */
export async function affiliateProgrammeLimits(exec: Executor): Promise<{ windowDays: number; holdDays: number }> {
  const [row] = await exec.select({ windowDays: affiliatePolicy.attributionWindowDays, holdDays: affiliatePolicy.holdDays }).from(affiliatePolicy).limit(1);
  return row!;
}
