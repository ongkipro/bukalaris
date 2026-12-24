import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { jakartaDate } from "../billing/period.ts";
import type { Executor, Tx } from "../client.ts";
import { issueCsvCell as csvCell } from "../ops/console-issues.ts";
import { DomainError } from "../platform/scoped.ts";
import { withAffiliate } from "../platform/tenant.ts";
import type { CommissionStatus } from "./membership.ts";
import { COMMISSION_STATUSES } from "./schema-affiliate.ts";

// The affiliate's commission ledger (AF-12): the shared statement lines of `affiliate_statement_lines()` (migration 0029), narrowed by status, store and
// month, a page at a time (D-91), and as CSV. The function answers only for the affiliate in the transaction context, so a store id or cursor from the
// address can narrow the affiliate's own rows and never reach another's. No order id or buyer data (PRIV-7). Not the tax statement (T-121).

/** Rows of one ledger page. */
export const COMMISSION_LEDGER_PAGE = 25;
/** Rows one CSV holds; a larger ledger is refused and downloaded per month, never cut. */
export const COMMISSION_CSV_MAX_ROWS = 5_000;

const filterInput = z.strictObject({
  status: z.enum(COMMISSION_STATUSES).optional(),
  storeId: z.number().int().positive().safe().optional(),
  /** Calendar month (WIB) in which the commission was recorded, `YYYY-MM`. */
  month: z.string().regex(/^[0-9]{4}-(?:0[1-9]|1[0-2])$/).optional(),
});
export type CommissionFilter = { status?: CommissionStatus | undefined; storeId?: number | undefined; month?: string | undefined };

export type LedgerLine = {
  commissionId: number; storeId: number; storeName: string; status: CommissionStatus; commissionBaseIdr: number; commissionIdr: number;
  createdAt: Date; deliveredAt: Date | null; payableAt: Date | null; paymentId: number | null; overdue: boolean;
};
/** Commissions of one month, store and status: every count and total of the portal is a sum of these. */
export type CommissionFigure = { month: string; storeId: number; storeName: string; status: CommissionStatus; count: number; idr: number };

const month = sql`to_char(l.r_created_at at time zone 'Asia/Jakarta', 'YYYY-MM')`;
const storeName = sql`coalesce(m.r_store_name, 'Toko #' || l.r_store_id)`;
const source = sql`public.affiliate_statement_lines() l left join public.affiliate_own_memberships() m on m.r_store_id = l.r_store_id`;

async function readLines(tx: Tx, f: CommissionFilter, before: number | undefined, limit: number): Promise<LedgerLine[]> {
  const where: SQL[] = [sql`true`];
  if (f.status) where.push(sql`l.r_status = ${f.status}`);
  if (f.storeId) where.push(sql`l.r_store_id = ${f.storeId}::bigint`);
  if (f.month) where.push(sql`${month} = ${f.month}`);
  if (before) where.push(sql`l.r_commission_id < ${before}::bigint`);
  const rows = (await tx.execute(sql`select l.*, ${storeName} as store_name from ${source} where ${sql.join(where, sql` and `)} order by l.r_commission_id desc limit ${limit}`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    commissionId: Number(r.r_commission_id),
    storeId: Number(r.r_store_id),
    storeName: String(r.store_name),
    status: r.r_status as CommissionStatus,
    commissionBaseIdr: Number(r.r_commission_base_idr),
    commissionIdr: Number(r.r_commission_idr),
    createdAt: new Date(r.r_created_at as string),
    deliveredAt: r.r_delivered_at ? new Date(r.r_delivered_at as string) : null,
    payableAt: r.r_payable_at ? new Date(r.r_payable_at as string) : null,
    paymentId: r.r_payment_id === null ? null : Number(r.r_payment_id),
    overdue: Boolean(r.r_overdue),
  }));
}

async function readFigures(tx: Tx): Promise<CommissionFigure[]> {
  const rows = (await tx.execute(
    sql`select ${month} as month, l.r_store_id as store_id, ${storeName} as store_name, l.r_status as status, count(*) as n, sum(l.r_commission_idr) as idr from ${source} group by 1, 2, 3, 4 order by 1 desc, 3, 2, 4`,
  )) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ month: String(r.month), storeId: Number(r.store_id), storeName: String(r.store_name), status: r.status as CommissionStatus, count: Number(r.n), idr: Number(r.idr) }));
}

/** One page of the affiliate's own commissions, newest first, with the figures of the whole ledger. `affiliateId` comes from the verified session. */
export function ownCommissionLedger(
  exec: Executor,
  affiliateId: number,
  raw: CommissionFilter = {},
  page: { before?: number | undefined; limit?: number } = {},
): Promise<{ rows: LedgerLine[]; older: number | null; figures: CommissionFigure[] }> {
  const filter = filterInput.parse(raw);
  const limit = page.limit ?? COMMISSION_LEDGER_PAGE;
  return withAffiliate(exec, affiliateId, async (tx) => {
    const found = await readLines(tx, filter, page.before, limit + 1);
    const rows = found.slice(0, limit);
    return { rows, older: found.length > limit ? rows[rows.length - 1]!.commissionId : null, figures: await readFigures(tx) };
  });
}

export type CommissionDay = { day: string; count: number; idr: number };

/** Commissions recorded per WIB day over the last `days` days, today included and quiet days at zero; void ones left out, as in every total of the portal. */
export async function ownCommissionDays(exec: Executor, affiliateId: number, days: number, now = new Date()): Promise<CommissionDay[]> {
  const n = z.number().int().min(1).max(90).parse(days);
  const keys = Array.from({ length: n }, (_, i) => jakartaDate(new Date(now.getTime() - (n - 1 - i) * 86_400_000)));
  const rows = (await withAffiliate(exec, affiliateId, (tx) => tx.execute(sql`
    select to_char(l.r_created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as day, count(*) as n, sum(l.r_commission_idr) as idr from public.affiliate_statement_lines() l
    where l.r_status <> 'void' and l.r_created_at >= (${keys[0]!}::date)::timestamp at time zone 'Asia/Jakarta' group by 1`))) as unknown as Record<string, unknown>[];
  const found = new Map(rows.map((r) => [String(r.day), r]));
  return keys.map((day) => ({ day, count: Number(found.get(day)?.n ?? 0), idr: Number(found.get(day)?.idr ?? 0) }));
}

/** What one link brought in a period; `linkId` null: commissions no link can be named for (a typed code, or a click that is no longer kept). */
export type LinkResult = { linkId: number | null; /** Null when clicks of the period may already be deleted. */ clicks: number | null; orders: number; commissionIdr: number };

/** Clicks, orders and commission per own link over the last `days` WIB days, today included (T-182, C59). Totals only, void commissions left out. */
export async function ownLinkResults(exec: Executor, affiliateId: number, days: number, now = new Date()): Promise<LinkResult[]> {
  const n = z.number().int().min(1).max(90).parse(days);
  const to = jakartaDate(now), from = jakartaDate(new Date(now.getTime() - (n - 1) * 86_400_000));
  const rows = (await withAffiliate(exec, affiliateId, (tx) => tx.execute(sql`select * from public.affiliate_link_results(${from}::date, ${to}::date)`))) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ linkId: r.r_link_id === null ? null : Number(r.r_link_id), clicks: r.r_clicks === null ? null : Number(r.r_clicks), orders: Number(r.r_orders), commissionIdr: Number(r.r_commission_idr) }));
}

/** Orders per click in basis points. Null when the clicks are unknown, none, or fewer than the orders: some were deleted, so a rate would be invented. */
export const linkConversion = (r: Pick<LinkResult, "clicks" | "orders">): number | null => (r.clicks && r.orders <= r.clicks ? Math.round((r.orders / r.clicks) * 10_000) : null);

/** Count and total of the figures a filter leaves. */
export function sumCommissions(figures: readonly CommissionFigure[], f: CommissionFilter = {}): { count: number; idr: number } {
  let count = 0, idr = 0;
  for (const x of figures) {
    if ((f.status && x.status !== f.status) || (f.storeId && x.storeId !== f.storeId) || (f.month && x.month !== f.month)) continue;
    count += x.count;
    idr += x.idr;
  }
  return { count, idr };
}

export const COMMISSION_CSV_COLUMNS = ["Nomor", "Toko", "Tercatat", "Siap dibayar", "Dasar (Rp)", "Komisi (Rp)", "Status", "Nomor pembayaran"] as const;

/** Every row the filter leaves, as CSV: the columns of the ledger page, dates in WIB, cells safe against spreadsheet formulas. `labels` are the page's status words. */
export async function ownCommissionCsv(exec: Executor, affiliateId: number, raw: CommissionFilter, labels: Readonly<Record<string, string>>): Promise<string> {
  const filter = filterInput.parse(raw);
  const rows = await withAffiliate(exec, affiliateId, (tx) => readLines(tx, filter, undefined, COMMISSION_CSV_MAX_ROWS + 1));
  if (rows.length > COMMISSION_CSV_MAX_ROWS) throw new DomainError("export_too_large", "Komisinya terlalu banyak untuk satu unduhan. Pilih satu bulan dulu.");
  const lines = rows.map((r) => [r.commissionId, r.storeName, jakartaDate(r.createdAt), r.payableAt && jakartaDate(r.payableAt), r.commissionBaseIdr, r.commissionIdr, labels[r.status] ?? r.status, r.paymentId]);
  // The byte order mark makes Excel read the file as UTF-8, like the other exports.
  return "\uFEFF" + [COMMISSION_CSV_COLUMNS, ...lines].map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
