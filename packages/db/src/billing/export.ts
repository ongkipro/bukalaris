import { and, asc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { issueCsvCell as csvCell } from "../ops/console-issues.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog } from "../schema.ts";
import { invoiceBreakdown } from "./breakdown.ts";
import { DAY_MS, JAKARTA_OFFSET_MS, jakartaDate, jakartaMidnight, lastDay } from "./period.ts";
import { subscriptionInvoice } from "./schema-billing.ts";

/** HTTP-29 / SC-31 (T-71 slice 2, TX-P3): what a seller sees on the invoice page. The money columns are those of the faktur list (`invoiceBreakdown`, in IDR), the period ends on its last day, times are WIB. */
export const INVOICE_EXPORT_COLUMNS = [
  "nomor_tagihan", "jenis", "status", "periode_mulai", "periode_sampai", "lama_bulan", "harga", "dpp_nilai_lain", "tarif_persen", "ppn", "total",
  "dibuat", "jatuh_tempo", "dibayar", "cara_bayar", "dibatalkan", "alasan_batal",
] as const;
type Invoice = typeof subscriptionInvoice.$inferSelect;
/** The words of the stored codes; the web app has them (`lib/billing.ts`). */
export type InvoiceExportWords = { kind: (v: Invoice["kind"]) => string; status: (v: Invoice["status"]) => string; source: (v: NonNullable<Invoice["settlementSource"]>) => string; voidReason: (v: string | null) => string };
const CODES: InvoiceExportWords = { kind: String, status: String, source: String, voidReason: (v) => v ?? "" };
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
export async function exportSellerInvoices(scope: SellerScope, raw: unknown, words = CODES): Promise<{ csv: string; rows: number; from: string; to: string }> {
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
    if (rows.length > MAX_ROWS) throw new DomainError("export_too_large", `Persempit rentang tanggal: maksimum ${MAX_ROWS} tagihan per unduhan.`);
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
    const lines = rows.map((i) => {
      const b = invoiceBreakdown(i);
      const percent = b.rateBps === null ? "" : b.rateBps / 100;
      return [
        i.number, words.kind(i.kind), words.status(i.status), i.periodStart, lastDay(i.periodEnd), i.termMonths, b.priceIdr, b.legal ? b.baseIdr : "", percent, b.ppnIdr, b.totalIdr,
        wib(i.createdAt), wib(i.dueAt), wib(i.paidAt), i.settlementSource && words.source(i.settlementSource), wib(i.voidedAt), i.status === "void" ? words.voidReason(i.voidReason) : "",
      ].map(csvCell).join(",");
    });
    // The UTF-8 byte order mark makes Excel read the file as UTF-8 (a void reason typed with an em dash or an accent stays readable).
    return { csv: "\uFEFF" + [INVOICE_EXPORT_COLUMNS.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n", rows: rows.length, from, to };
  });
}

/** The form's default range: 1 January of the current WIB year to today. */
export function invoiceExportDefaults(now: Date = new Date()): { from: string; to: string } {
  const today = jakartaDate(now);
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}
