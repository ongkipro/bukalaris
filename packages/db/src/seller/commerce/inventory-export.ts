import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { issueCsvCell as csvCell } from "../../ops/console-issues.ts";
import { can, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog, variantCost } from "../../schema.ts";
import { stockList, type InventoryFilter } from "./orders.ts";
import { searchText } from "./search.ts";

/** An export holds the first variants of the filter in its sort, up to this many. */
export const INVENTORY_CSV_MAX_ROWS = 5_000;

/**
 * The stock list as a CSV, with the filter and sort of the page. The cost price is a column only for a member who may read the store's money; for the others
 * the column does not exist. An unlimited stock is an empty cell, never a number. Leaves an audit entry with the filter and the number of rows.
 */
export async function inventoryCsv(scope: SellerScope, filter: InventoryFilter = {}, now: Date = new Date()): Promise<{ csv: string; rows: number; truncated: boolean }> {
  requireCap(scope, "catalog.read");
  const priced = can(scope, "finance.read");
  const list = stockList(scope, filter, now);
  return inStore(scope, async ({ exec, storeId }) => {
    const found = await list.rows(exec, INVENTORY_CSV_MAX_ROWS + 1);
    const rows = found.slice(0, INVENTORY_CSV_MAX_ROWS);
    const costs = priced ? new Map((await exec.select({ id: variantCost.variantId, idr: variantCost.costIdr }).from(variantCost).where(eq(variantCost.storeId, storeId))).map((c) => [c.id, c.idr])) : null;
    const head = ["product", "variant", "sku", "product_status", "price_idr", ...(costs ? ["cost_idr"] : []), "stock", "reserved", "sold_30_days", "days_left"];
    const body = rows.map((r) =>
      [r.productTitle, r.variantTitle, r.sku, r.productStatus, r.price, ...(costs ? [costs.get(r.variantId)] : []), r.trackStock ? r.stock : null, r.reserved, r.sold30, r.coverDays].map(csvCell).join(","),
    );
    const q = searchText(filter.q);
    const used = { status: filter.status, level: filter.level, cost: costs && "yes", q: q && `sha256-${createHash("sha256").update(q).digest("hex").slice(0, 16)}` };
    const said = Object.entries(used).flatMap(([k, v]) => (v ? [`${k}:${v}`] : [])).join(" ") || "semua";
    await exec.insert(auditLog).values({ storeId, actorUserId: scope.userId, actorCapability: "catalog.read", action: "inventory.export", subjectKind: "product", accessLevel: "export", outcome: "allowed", reason: `rows:${rows.length} ${said}` });
    return { csv: "\uFEFF" + [head.map(csvCell).join(","), ...body].join("\r\n") + "\r\n", rows: rows.length, truncated: found.length > INVENTORY_CSV_MAX_ROWS };
  });
}
