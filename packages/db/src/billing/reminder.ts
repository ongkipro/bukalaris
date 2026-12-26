import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { consoleMutation } from "../ops/console.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { store } from "../schema.ts";
import { queueNotice } from "./dunning.ts";
import { CLAIM_OPEN, lapsedInvoice } from "./invoices.ts";
import { jakartaDate } from "./period.ts";
import { subscriptionInvoice, subscriptionTransferClaim } from "./schema-billing.ts";
import { lockSubscription } from "./state.ts";

/**
 * T-204 (G-07): one mail to the owners about one unpaid invoice, asked for by a person, so the dunning switch does not stop it. Once per invoice and WIB day by the unique
 * key of `subscription_notice`; a refusal leaves no audit row and no mail. The subscription lock keeps an invoice that is being paid from being reminded of.
 */
export async function sendInvoiceReminder(op: OperatorScope, raw: unknown): Promise<{ recipients: number }> {
  const i = z.strictObject({ invoiceId: z.uuid(), storeId: z.number().int().positive() }).parse(raw);
  const now = new Date();
  return consoleMutation(op, { capability: "billing.manage", action: "billing.invoice.remind", targetKind: "invoice", targetId: i.invoiceId, reason: "Pengingat tagihan yang belum dibayar", reasonCode: "invoice_reminder" }, (tx) =>
    withStore(tx, i.storeId, async (stx) => {
      const sub = await lockSubscription(stx, i.storeId);
      const [row] = await stx.select({ invoice: subscriptionInvoice, storeName: store.name }).from(subscriptionInvoice).innerJoin(store, eq(store.id, subscriptionInvoice.storeId))
        .where(and(eq(subscriptionInvoice.storeId, i.storeId), eq(subscriptionInvoice.id, i.invoiceId), eq(subscriptionInvoice.kind, "subscription"), eq(subscriptionInvoice.status, "pending")));
      if (!row || (await lapsedInvoice(stx, row.invoice, now))) throw new DomainError("not_found", "Tagihan yang menunggu pembayaran tidak ditemukan.");
      const [claim] = await stx.select({ id: subscriptionTransferClaim.id }).from(subscriptionTransferClaim).where(and(eq(subscriptionTransferClaim.invoiceId, i.invoiceId), eq(subscriptionTransferClaim.status, "open")));
      if (claim) throw new DomainError("claim_open", CLAIM_OPEN);
      const { number, totalIdr, periodStart, periodEnd } = row.invoice;
      const recipients = await queueNotice(stx, { storeId: i.storeId, kind: "reminder", ref: `${number}:${jakartaDate(now)}`, context: { storeName: row.storeName, trialEndsAt: sub.trialEndsAt, invoice: { number, totalIdr, periodStart, periodEnd } } });
      if (recipients === null) throw new DomainError("already_sent", "Pengingat untuk tagihan ini sudah dikirim hari ini. Coba lagi besok.");
      if (recipients === 0) throw new DomainError("no_recipient", "Toko ini belum punya pemilik dengan email.");
      return { recipients };
    }),
  );
}
