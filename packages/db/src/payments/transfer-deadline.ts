import { sql } from "drizzle-orm";
import { orderBankTransfer } from "./schema-payments.ts";

/**
 * The deadline in force of the order whose `order_bank_transfer` row is in the query under this name. Every reader uses it (the expiry sweep, the upload, the
 * buyer's pages, the mails, the WhatsApp reminder, Seller Admin): `order_bank_transfer.expires_at` alone is only what the order started with.
 */
export const bankTransferDeadline = (alias = "order_bank_transfer") => {
  const t = sql.raw(alias);
  return sql<Date>`greatest(${t}.expires_at, (select max(x.expires_at) from public.order_bank_transfer_extension x where x.store_id = ${t}.store_id and x.order_id = ${t}.order_id))`.mapWith(orderBankTransfer.expiresAt);
};
