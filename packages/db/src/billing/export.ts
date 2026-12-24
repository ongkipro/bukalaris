import { and, asc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { issueCsvCell as csvCell } from "../ops/console-issues.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { DAY_MS, JAKARTA_OFFSET_MS, jakartaDate, jakartaMidnight } from "./period.ts";
import { subscriptionInvoice } from "./schema-billing.ts";

/** HTTP-29 / SC-31 (T-71 slice 2, TX-P3): the columns a seller sees on the invoice page, as stored (amounts in IDR, the period end exclusive, times in WIB). */
export const INVOICE_EXPORT_COLUMNS = [
  "number", "kind", "status", "period_start", "period_end_exclusive", "term_months", "dpp_idr", "ppn_enabled", "ppn_rate_bps", "ppn_idr", "total_idr",
  "created_at", "due_at", "paid_at", "settlement_source", "voided_at", "void_reason",
] as const;
/** One year (a leap year included) per download. */
export const INVOICE_EXPORT_MAX_DAYS = 366;
/** The earliest date accepted (and the form's `min`): a far-past date such as 0001-01-01 is outside what the database compares, so it is refused here. */
export const INVOICE_EXPORT_EARLIEST = "2000-01-01";
const MAX_ROWS = 1_000; // lazy: one live invoice per period means about 13 rows a year; a larger store gets a refusal, not a truncated file

const range = z
  .strictObject({ from: z.iso.date("Tanggal awal tidak valid."), to: z.iso.date("Tanggal akhir tidak valid.") })
  .refine((r) => r.from <= r.to, "Tanggal akhir harus sama dengan atau setelah tanggal awal.")
  .refine((r) => r.from >= INVOICE_EXPORT_EARLIEST && r.to <= "2099-12-31", "Tanggal harus antara 1 Januari 2000 dan 31 Desember 2099.")
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / DAY_MS < INVOICE_EXPORT_MAX_DAYS, `Rentang maksimum ${INVOICE_EXPORT_MAX_DAYS} hari.`);

const wib = (at: Date | null) => (at ? `${new Date(at.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 19)}+07:00` : "");

/**
 * The store's own subscription invoices created (WIB calendar date) from `from` to `to` inclusive, as CSV. Every cell goes through the formula
 * neutraliser (a leading `=`, `+`, `-`, `@`, TAB or CR gets a `'`); the download is audited (`billing.invoices.export`, the range and the row count).
 */
export async function exportSellerInvoices(scope: SellerScope, raw: unknown): Promise<{ csv: string; rows: number; from: string; to: string }> {
  requireCap(scope, "billing.read"); // in BILLING_READ_ONLY_ALLOWED: a store in arrears keeps its invoice history
  const parsed = range.safeParse(raw);
  if (!parsed.success) throw new DomainError("range_invalid", parsed.error.issues[0]!.message);
  const { from, to } = parsed.data;
  const end = new Date(jakartaMidnight(to).getTime() + DAY_MS);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const rows = await tx
      .select()
      .from(subscriptionInvoice)
      .where(and(eq(subscriptionInvoice.storeId, scope.storeId), gte(subscriptionInvoice.createdAt, jakartaMidnight(from)), lt(subscriptionInvoice.createdAt, end)))
      .orderBy(asc(subscriptionInvoice.createdAt), asc(subscriptionInvoice.number))
      .limit(MAX_ROWS + 1);
    if (rows.length > MAX_ROWS) throw new DomainError("export_too_large", `Persempit rentang tanggal: maksimum ${MAX_ROWS} invoice per unduhan.`);
    await tx.insert(auditLog).values({
      storeId: scope.storeId,
      actorUserId: scope.userId,
      actorCapability: "billing.read",
      action: "billing.invoices.export",
      subjectKind: "subscription_invoice",
      accessLevel: "export",
      outcome: "allowed",
      reason: JSON.stringify({ from, to, rows: rows.length }),
    });
    const lines = rows.map((i) =>
      [
        i.number, i.kind, i.status, i.periodStart, i.periodEnd, i.termMonths, i.dppIdr, i.ppnEnabled, i.ppnRateBps, i.ppnIdr, i.totalIdr,
        wib(i.createdAt), wib(i.dueAt), wib(i.paidAt), i.settlementSource, wib(i.voidedAt), i.voidReason,
      ].map(csvCell).join(","),
    );
    // The UTF-8 byte order mark makes Excel read the file as UTF-8 (a void reason typed with an em dash or an accent stays readable).
    return { csv: "\uFEFF" + [INVOICE_EXPORT_COLUMNS.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n", rows: rows.length, from, to };
  });
}

/** The form's default range: 1 January of the current WIB year to today. */
export function invoiceExportDefaults(now: Date = new Date()): { from: string; to: string } {
  const today = jakartaDate(now);
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}
