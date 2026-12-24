import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, variant, variantCost } from "../../schema.ts";

// What a variant costs the store (T-191, PR-15): the owner's own figure. Staff change prices but never read or write a cost, so both functions ask for
// `finance.read`; a write also asks for `catalog.write`, which read-only billing refuses. The cost of a sale is frozen by the trigger `order_line_cost_copy`.

/** As typed: "45000" or "45.000"; empty is not filled in, which is not Rp 0. */
const typedCost = z
  .string()
  .trim()
  .regex(/^(?:\d{0,13}|\d{1,3}(?:\.\d{3}){1,4})$/, "Isi harga modal dengan angka, misalnya 45.000.")
  .transform((v) => (v === "" ? null : Number(v.replaceAll(".", ""))))
  .pipe(z.number().max(1_000_000_000_000, "Harga modal terlalu besar.").nullable());
const costRows = z
  .array(z.strictObject({ variantId: z.number().int().positive().safe(), cost: typedCost }))
  .refine((rows) => new Set(rows.map((r) => r.variantId)).size === rows.length, "Varian tidak boleh berulang.");

/** The known costs of one product, by variant id. */
export async function variantCosts(scope: SellerScope, productId: number): Promise<Map<number, number>> {
  requireCap(scope, "finance.read");
  const rows = await inStore(scope, ({ exec, storeId }) =>
    exec
      .select({ id: variantCost.variantId, cost: variantCost.costIdr })
      .from(variantCost)
      .innerJoin(variant, and(eq(variant.storeId, variantCost.storeId), eq(variant.id, variantCost.variantId)))
      .where(and(eq(variantCost.storeId, storeId), eq(variant.productId, productId))));
  return new Map(rows.map((r) => [r.id, r.cost]));
}

/** All rows or none; an empty cost removes the row. Only what changed is written and audited, and the audit names the variant, never the amount. */
export async function saveVariantCosts(scope: SellerScope, productId: number, raw: unknown): Promise<void> {
  requireCap(scope, "finance.read");
  requireCap(scope, "catalog.write");
  const rows = costRows.parse(raw);
  if (rows.length === 0) return;
  await inStore(scope, async (own) => {
    const { exec: tx, storeId, userId } = own;
    const known = await tx.select({ id: variant.id }).from(variant).where(and(eq(variant.storeId, storeId), eq(variant.productId, productId), inArray(variant.id, rows.map((r) => r.variantId))));
    if (known.length !== rows.length) throw new DomainError("not_found", "Varian tidak ditemukan.");
    const now = await variantCosts(own, productId);
    const changed = rows.filter((r) => r.cost !== (now.get(r.variantId) ?? null));
    if (changed.length === 0) return;
    for (const { variantId, cost } of changed) {
      if (cost === null) await tx.delete(variantCost).where(and(eq(variantCost.storeId, storeId), eq(variantCost.variantId, variantId)));
      else {
        const set = { costIdr: cost, updatedBy: userId, updatedAt: new Date() };
        await tx.insert(variantCost).values({ storeId, variantId, ...set }).onConflictDoUpdate({ target: [variantCost.storeId, variantCost.variantId], set });
      }
    }
    await tx.insert(auditLog).values(changed.map((r) => ({
      storeId, actorUserId: userId, actorCapability: "finance.read", action: "catalog.cost.save", subjectKind: "variant", subjectId: String(r.variantId), accessLevel: "write" as const, outcome: "allowed" as const,
    })));
  });
}
