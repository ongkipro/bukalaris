import { createHash } from "node:crypto";
import { consumeSellerStepUp, type SellerProofBinding } from "../../ledger/stepup.ts";
import { issueCsvCell as csvCell } from "../../ops/console-issues.ts";
import { requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { auditLog } from "../../schema.ts";
import { firstCustomers, type CustomerListQuery } from "./customers.ts";
import { wibTimestamp } from "./income.ts";
import { searchText } from "./search.ts";

/** An export holds the first customers of the list as it is sorted, up to this many. */
export const CUSTOMERS_CSV_MAX_ROWS = 5_000;
export const CUSTOMERS_CSV_COLUMNS = ["name", "phone", "email", "area", "orders", "completed", "returned", "cancelled", "paid_idr", "open_idr", "first_order_at_wib", "last_order_at_wib"] as const;

/** What the second factor of a download is given for; a proof for anything else, or of another store, does not open it. */
export const customersExportStepUp = (scope: SellerScope): SellerProofBinding => ({ action: "customers.export", subjectId: String(scope.storeId) });

/**
 * The customer list as a CSV: the rows, order and meaning of `listCustomers` for the same search, segment and sorting (T-196). It carries every buyer's
 * contact, so it needs the owner's buyer-data capability and a fresh second factor. The proof is spent, the rows are read and the audit entry is written in
 * one transaction: a failed read leaves the proof unused, and no file exists without its entry. Typed search text is kept as a digest only.
 * An erased buyer is no customer any more, so none comes back here.
 */
export async function customersCsv(scope: SellerScope, filter: Omit<CustomerListQuery, "page">, proofId: string, now: Date = new Date()): Promise<{ csv: string; rows: number; truncated: boolean }> {
  requireCap(scope, "privacy.manage");
  return inStore(scope, async (scope) => {
    await consumeSellerStepUp(scope.exec as Parameters<typeof consumeSellerStepUp>[0], scope, proofId, customersExportStepUp(scope));
    const found = await firstCustomers(scope, filter, CUSTOMERS_CSV_MAX_ROWS + 1, now);
    const rows = found.slice(0, CUSTOMERS_CSV_MAX_ROWS);
    const body = rows.map((c) =>
      [c.name, c.phone, c.email, c.area, c.orders, c.completed, c.returned, c.cancelled, c.paidIdr, c.openIdr, wibTimestamp(c.firstOrderAt), wibTimestamp(c.lastOrderAt)].map(csvCell).join(","));
    const q = searchText(filter.q);
    const used = { segment: filter.segment, sort: filter.sort, dir: filter.dir, q: q && `sha256-${createHash("sha256").update(q).digest("hex").slice(0, 16)}` };
    const said = Object.entries(used).flatMap(([k, v]) => (v ? [`${k}:${v}`] : [])).join(" ") || "semua";
    await scope.exec.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "privacy.manage", action: "customer.export", subjectKind: "customer", accessLevel: "export", outcome: "allowed", reason: `rows:${rows.length} ${said}` });
    return { csv: "\uFEFF" + [CUSTOMERS_CSV_COLUMNS.map(csvCell).join(","), ...body].join("\r\n") + "\r\n", rows: rows.length, truncated: found.length > CUSTOMERS_CSV_MAX_ROWS };
  });
}
