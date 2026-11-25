import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { affiliatePolicy, affiliateProgrammeFreeze } from "../affiliate/schema-affiliate.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { store } from "../schema.ts";
import { pgCode, requirePlatformCap } from "./capabilities.ts";
import { consoleMutation } from "./console.ts";

// T-109 — the Owner console side of affiliate arrears (ADR-0015 decision 7, C-A8, D-39). Services only; the screen is T-110. A `payable` commission
// older than `affiliate_policy.arrears_days` (strictly, counted from `payable_at`) is in arrears. The console reads the queue of stores in arrears
// (`affiliate.arrears.read`: store name and figures, no personal data), freezes and unfreezes one store's programme (`affiliate.programme.freeze`: one
// operator with a recorded reason, audited in the same transaction; not four-eyes, because a freeze moves no money and can be undone) and sets the
// arrears days (`affiliate.policy.manage`, the programme-policy capability; one operator, audited). A frozen programme takes no new membership and no new
// attribution (database, migration 0029); existing obligations stay payable and every payment path keeps working.

export type ArrearsRow = { storeId: number; storeSlug: string; storeName: string; affiliates: number; arrearsCount: number; arrearsIdr: number; oldestPayableAt: Date; frozen: boolean };

/** Stores with at least one commission in arrears, the oldest first. */
export async function listAffiliateArrears(op: OperatorScope): Promise<ArrearsRow[]> {
  await requirePlatformCap(op, "affiliate.arrears.read");
  const rows = (await op.exec.execute(sql`
    select c.store_id, s.slug, s.name, count(distinct c.affiliate_id)::int as affiliates, count(*)::int as n, sum(c.commission_idr)::bigint as idr, min(c.payable_at) as oldest,
           exists (select 1 from affiliate_programme_freeze f where f.store_id = c.store_id and f.lifted_at is null) as frozen
      from affiliate_commission c join store s on s.id = c.store_id cross join affiliate_policy g
     where g.id = 1 and c.status = 'payable' and c.payable_at + make_interval(days => g.arrears_days) < now()
     group by c.store_id, s.slug, s.name
     order by oldest, c.store_id`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ storeId: Number(r.store_id), storeSlug: String(r.slug), storeName: String(r.name), affiliates: Number(r.affiliates), arrearsCount: Number(r.n), arrearsIdr: Number(r.idr), oldestPayableAt: new Date(r.oldest as string), frozen: Boolean(r.frozen) }));
}

const freezeInput = z.strictObject({ storeId: z.number().int().positive().safe(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300) });

/** Freeze one store's programme (C-A8). A second freeze of a frozen store is refused (`already_frozen`). */
export async function freezeAffiliateProgramme(op: OperatorScope, raw: { storeId: number; reason: string }): Promise<{ freezeId: number }> {
  const input = freezeInput.parse(raw);
  try {
    return await consoleMutation(op, { capability: "affiliate.programme.freeze", action: "affiliate.programme.freeze", targetKind: "store", targetId: String(input.storeId), reason: input.reason, reasonCode: "affiliate_arrears" }, async (tx) => {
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
