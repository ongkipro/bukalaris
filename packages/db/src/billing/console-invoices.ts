import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { pageAt } from "../platform/page.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import { store } from "../schema.ts";
import { containing, searchText } from "../seller/commerce/search.ts";
import { subscriptionFaktur, subscriptionInvoice } from "./schema-billing.ts";

export const CONSOLE_INVOICES_PAGE_SIZE = 25;
export type InvoiceStatus = "pending" | "paid" | "void";

/**
 * SA-09 invoice list, newest first (C16): the invoices the cron, the seller, an operator and a comp made, with the count of every status under the
 * same search (D-91). `q`: invoice number, store name or slug; `storeId`: one store's invoices (the link from its page). `kind` stays on
 * the row, so a comp is shown as one and never read as revenue.
 */
export async function consoleInvoices(op: OperatorScope, { q = "", status, storeId, page = 1, size = CONSOLE_INVOICES_PAGE_SIZE }: { q?: string; status?: InvoiceStatus | undefined; storeId?: number | undefined; page?: number; size?: number } = {}) {
  await requirePlatformCap(op, "billing.read");
  const text = searchText(q);
  const found = and(
    text ? or(ilike(subscriptionInvoice.number, containing(text)), ilike(subscriptionInvoice.settlementRef, containing(text)),
      sql`exists (select 1 from ${subscriptionFaktur} where ${subscriptionFaktur.invoiceId} = ${subscriptionInvoice.id} and ${subscriptionFaktur.fakturNumber} like ${containing(text)})`, ilike(store.name, containing(text)), ilike(store.slug, containing(text))) : undefined,
    storeId ? eq(subscriptionInvoice.storeId, storeId) : undefined,
  );
  const n = (s: InvoiceStatus) => sql<number>`count(*) filter (where ${subscriptionInvoice.status} = ${s})::int`;
  const [counts] = await op.exec
    .select({ all: sql<number>`count(*)::int`, pending: n("pending"), paid: n("paid"), void: n("void") })
    .from(subscriptionInvoice)
    .innerJoin(store, eq(store.id, subscriptionInvoice.storeId))
    .where(found);
  const total = counts![status ?? "all"];
  const at = pageAt(total, page, size);
  const invoices = await op.exec
    .select({
      id: subscriptionInvoice.id,
      number: subscriptionInvoice.number,
      storeId: subscriptionInvoice.storeId,
      storeName: store.name,
      periodStart: subscriptionInvoice.periodStart,
      periodEnd: subscriptionInvoice.periodEnd,
      termMonths: subscriptionInvoice.termMonths,
      kind: subscriptionInvoice.kind,
      status: subscriptionInvoice.status,
      totalIdr: subscriptionInvoice.totalIdr,
      createdAt: subscriptionInvoice.createdAt,
      paidAt: subscriptionInvoice.paidAt,
    })
    .from(subscriptionInvoice)
    .innerJoin(store, eq(store.id, subscriptionInvoice.storeId))
    .where(and(found, status && eq(subscriptionInvoice.status, status)))
    .orderBy(desc(subscriptionInvoice.createdAt), desc(subscriptionInvoice.id))
    .limit(size)
    .offset(at.offset);
  return { invoices, counts: counts!, total, page: at.page, pages: at.pages };
}
