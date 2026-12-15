import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { affiliatePolicy, affiliateProgrammeFreeze } from "../affiliate/schema-affiliate.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { store } from "../schema.ts";
import { hasPlatformCap, pgCode, requirePlatformCap } from "./capabilities.ts";
import { consoleMutation } from "./console.ts";
import { lockStoreEligibility } from "../affiliate/referral.ts";

// T-109 — the Owner console side of affiliate arrears (ADR-0015 decision 7, C-A8, D-39). Services only; the screen is T-110. A `payable` commission
// older than `affiliate_policy.arrears_days` (strictly, counted from `payable_at`) is overdue; the pair is in arrears when something is overdue and its
// net owed (payable plus open corrections) is above zero (D-39 A). The console reads the queue of stores in arrears
// (`affiliate.arrears.read`: store name and figures, no personal data), freezes and unfreezes one store's programme (`affiliate.programme.freeze`: one
// operator with a recorded reason, audited in the same transaction; not four-eyes, because a freeze moves no money and can be undone) and sets the
// arrears days (`affiliate.policy.manage`, the programme-policy capability; one operator, audited). A frozen programme takes no new membership and no new
// attribution (database, migration 0029); existing obligations stay payable and every payment path keeps working.

/**
 * One store in the queue (D-39 A): its affiliate pairs that are in arrears (something payable is older than `arrears_days` AND the pair's net owed is
 * above zero), with the gross overdue and payable amounts, the open corrections (signed) and the net owed beside them.
 */
export type ArrearsRow = {
  storeId: number; storeSlug: string; storeName: string; affiliates: number;
  overdueCount: number; overdueIdr: number; payableIdr: number; openCorrectionsIdr: number; netOwedIdr: number; oldestPayableAt: Date; frozen: boolean;
};

/** Stores with at least one affiliate pair in arrears, the oldest first. */
export async function listAffiliateArrears(op: OperatorScope): Promise<ArrearsRow[]> {
  await requirePlatformCap(op, "affiliate.arrears.read");
  const rows = (await op.exec.execute(sql`
    select p.store_id, s.slug, s.name, count(*)::int as affiliates, sum(p.overdue_n)::int as overdue_n, sum(p.overdue_idr)::bigint as overdue_idr,
           sum(p.payable_idr)::bigint as payable_idr, sum(p.corrections_idr)::bigint as corrections_idr, sum(p.payable_idr + p.corrections_idr)::bigint as net_idr,
           min(p.oldest) as oldest, exists (select 1 from affiliate_programme_freeze f where f.store_id = p.store_id and f.lifted_at is null) as frozen
      from (select c.store_id, c.affiliate_id, min(c.payable_at) as oldest, sum(c.commission_idr) as payable_idr,
                   count(*) filter (where c.payable_at + make_interval(days => g.arrears_days) < now()) as overdue_n,
                   coalesce(sum(c.commission_idr) filter (where c.payable_at + make_interval(days => g.arrears_days) < now()), 0) as overdue_idr,
                   coalesce((select sum(k.amount_idr) from affiliate_correction k where k.store_id = c.store_id and k.affiliate_id = c.affiliate_id and k.payment_id is null), 0) as corrections_idr
              from affiliate_commission c cross join affiliate_policy g
             where g.id = 1 and c.status = 'payable'
             group by c.store_id, c.affiliate_id) p
      join store s on s.id = p.store_id
     where p.overdue_n > 0 and p.payable_idr + p.corrections_idr > 0
     group by p.store_id, s.slug, s.name
     order by oldest, p.store_id`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    storeId: Number(r.store_id), storeSlug: String(r.slug), storeName: String(r.name), affiliates: Number(r.affiliates),
    overdueCount: Number(r.overdue_n), overdueIdr: Number(r.overdue_idr), payableIdr: Number(r.payable_idr), openCorrectionsIdr: Number(r.corrections_idr), netOwedIdr: Number(r.net_idr),
    oldestPayableAt: new Date(r.oldest as string), frozen: Boolean(r.frozen),
  }));
}

const freezeInput = z.strictObject({ storeId: z.number().int().positive().safe(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300) });

/** Freeze one store's programme (C-A8). A second freeze of a frozen store is refused (`already_frozen`). */
export async function freezeAffiliateProgramme(op: OperatorScope, raw: { storeId: number; reason: string }): Promise<{ freezeId: number }> {
  const input = freezeInput.parse(raw);
  try {
    return await consoleMutation(op, { capability: "affiliate.programme.freeze", action: "affiliate.programme.freeze", targetKind: "store", targetId: String(input.storeId), reason: input.reason, reasonCode: "affiliate_arrears" }, async (tx) => {
      // D-50: the order reads the freeze in its resolver before its line rates lock the seller policy row, so a freeze must wait for the orders
      // that are between their attribution plan and record (else the record finds the programme frozen and the order fails).
      await lockStoreEligibility(tx, input.storeId);
      const [s] = await tx.select({ id: store.id }).from(store).where(eq(store.id, input.storeId));
      if (!s) throw new DomainError("not_found", "Toko tidak ditemukan.");
      const [row] = await tx.insert(affiliateProgrammeFreeze).values({ storeId: input.storeId, reason: input.reason, frozenBy: op.userId }).returning({ id: affiliateProgrammeFreeze.id });
      return { freezeId: row!.id };
    });
  } catch (err) {
    if (pgCode(err) === "23505") throw new DomainError("already_frozen", "Program afiliasi toko ini sudah dibekukan.");
    throw err;
  }
}

/** Lift the open freeze of one store (C-A8), with its own reason. */
export async function unfreezeAffiliateProgramme(op: OperatorScope, raw: { storeId: number; reason: string }): Promise<void> {
  const input = freezeInput.parse(raw);
  await consoleMutation(op, { capability: "affiliate.programme.freeze", action: "affiliate.programme.unfreeze", targetKind: "store", targetId: String(input.storeId), reason: input.reason, reasonCode: "affiliate_arrears" }, async (tx) => {
    const f = affiliateProgrammeFreeze;
    const rows = await tx.update(f).set({ liftReason: input.reason, liftedBy: op.userId, liftedAt: new Date() }).where(and(eq(f.storeId, input.storeId), isNull(f.liftedAt))).returning({ id: f.id });
    if (rows.length === 0) throw new DomainError("not_frozen", "Program afiliasi toko ini tidak sedang dibekukan.");
  });
}

/** Set `affiliate_arrears_days` (decision 7: default 14, Owner-configurable; 1 to 365). Applies to every store from the next read; nothing is rewritten. */
export async function setAffiliateArrearsDays(op: OperatorScope, raw: { days: number; reason: string }): Promise<void> {
  const input = z.strictObject({ days: z.number().int().min(1).max(365), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300) }).parse(raw);
  await consoleMutation(op, { capability: "affiliate.policy.manage", action: "affiliate.policy.arrears_days", targetKind: "affiliate_policy", targetId: "1", reason: `${input.days} hari: ${input.reason}`, reasonCode: "affiliate_policy" }, async (tx) => {
    await tx.update(affiliatePolicy).set({ arrearsDays: input.days, updatedBy: op.userId }).where(eq(affiliatePolicy.id, 1));
  });
}

export type FrozenProgrammeRow = {
  freezeId: number;
  storeId: number;
  storeSlug: string;
  storeName: string;
  reason: string;
  frozenAt: Date;
};

/** Every store whose affiliate programme is currently frozen (includes stores whose arrears have since been paid, so the console can still lift the freeze). */
export async function listFrozenAffiliateProgrammes(op: OperatorScope): Promise<FrozenProgrammeRow[]> {
  if (!(await hasPlatformCap(op, "affiliate.programme.freeze"))) await requirePlatformCap(op, "affiliate.arrears.read");
  const f = affiliateProgrammeFreeze;
  const rows = await op.exec
    .select({ freezeId: f.id, storeId: f.storeId, storeSlug: store.slug, storeName: store.name, reason: f.reason, frozenAt: f.frozenAt })
    .from(f)
    .innerJoin(store, eq(store.id, f.storeId))
    .where(isNull(f.liftedAt))
    .orderBy(asc(f.frozenAt), asc(f.id));
  return rows;
}

export type AffiliateArrearsPolicy = {
  arrearsDays: number;
  minRateBps: number;
  maxRateBps: number;
  holdDays: number;
  attributionWindowDays: number;
};

/** Read-only snapshot of the global affiliate policy row for the Owner console queue/settings screen (SA-55). */
export async function affiliateArrearsPolicy(op: OperatorScope): Promise<AffiliateArrearsPolicy> {
  if (!(await hasPlatformCap(op, "affiliate.policy.manage")) && !(await hasPlatformCap(op, "affiliate.programme.freeze"))) {
    await requirePlatformCap(op, "affiliate.arrears.read");
  }
  const [p] = await op.exec
    .select({
      arrearsDays: affiliatePolicy.arrearsDays,
      minRateBps: affiliatePolicy.minRateBps,
      maxRateBps: affiliatePolicy.maxRateBps,
      holdDays: affiliatePolicy.holdDays,
      attributionWindowDays: affiliatePolicy.attributionWindowDays,
    })
    .from(affiliatePolicy)
    .where(eq(affiliatePolicy.id, 1))
    .limit(1);
  if (!p) throw new DomainError("not_found", "Kebijakan afiliasi belum tersedia.");
  return p;
}
