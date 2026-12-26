import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { approvedRequest, consumeApproval, liveApproval, payloadHash, requestApproval } from "../ops/capabilities-approvals.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import { notifyOwners } from "../ops/jobs/notify.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { store } from "../schema.ts";
import { transferCorrectedMail } from "./dunning.ts";
import { voidPendingInvoices, type Invoice } from "./invoices.ts";
import { subscriptionInvoice, subscriptionTransferCorrection } from "./schema-billing.ts";
import { lockSubscription, recordEvent, syncSubscriptionState } from "./state.ts";

// T-204 (G-06): take back a bank transfer that was recorded by mistake (four-eyes `billing.correct_transfer`). The invoice ends `void`, so no figure counts it as paid, and
// the covered time goes back to what it was. Every condition stands again in the database (`subscription_transfer_correction_guard`, migration 0061); the ones here say it in words.

const note = z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500, "Alasan terlalu panjang.");
const stored = z.strictObject({ invoiceId: z.uuid(), storeId: z.number().int().positive(), evidence: z.string(), amountIdr: z.number(), coverageStart: z.string(), coverageEnd: z.string() });
const payloadOf = (i: Invoice) => ({ invoiceId: i.id, storeId: i.storeId, evidence: i.settlementRef!, amountIdr: i.totalIdr, coverageStart: i.periodStart, coverageEnd: i.periodEnd });
const subject = (invoiceId: string) => ({ actionKey: "billing.correct_transfer", targetKind: "invoice", targetId: invoiceId }) as const;

/** Why this invoice cannot be corrected, in words; null when it can. */
async function refusal(exec: Executor, invoice: Invoice): Promise<string | null> {
  if (invoice.kind !== "subscription" || invoice.status !== "paid" || invoice.settlementSource !== "bookkeeping") return "Hanya transfer yang dicatat tim yang bisa dikoreksi.";
  const [r] = (await exec.execute(sql`select
      exists (select 1 from public.subscription_faktur f where f.invoice_id = ${invoice.id}) as faktur,
      (select s.current_period_end from public.store_subscription s where s.store_id = ${invoice.storeId}) is distinct from (${invoice.periodEnd}::date::timestamp at time zone 'Asia/Jakarta')
        or exists (select 1 from public.subscription_invoice n where n.store_id = ${invoice.storeId} and n.status = 'paid' and n.period_index > ${invoice.periodIndex})
        or exists (select 1 from public.store_vip v where v.store_id = ${invoice.storeId} and (v.ended_at is null or v.granted_at >= (select i.coverage_applied_at from public.subscription_invoice i where i.id = ${invoice.id}))) as built,
      exists (select 1 from public.subscription_event e where e.invoice_id = ${invoice.id} and e.kind = 'coverage_applied' and e.detail ? 'before') as known`)) as unknown as { faktur: boolean; built: boolean; known: boolean }[];
  if (r!.faktur) return "Faktur pajaknya sudah pernah dicatat, jadi tidak bisa dikoreksi di sini. Bicarakan dengan akuntan.";
  if (r!.built) return "Sudah ada masa aktif lain sesudahnya. Hanya periode terakhir yang bisa dikoreksi.";
  if (!r!.known) return "Masa aktif sebelum transfer ini tidak tercatat, jadi tidak bisa dikembalikan.";
  return null;
}

/** What the invoice page shows: the open request, and whether one can be asked. */
export async function correctionState(op: OperatorScope, invoice: Invoice) {
  await requirePlatformCap(op, "billing.manage");
  const found = await liveApproval(op, subject(invoice.id));
  const payload = stored.safeParse(found?.payload);
  return { refused: await refusal(op.exec, invoice), request: found && payload.success ? { ...found, payload: payload.data } : null };
}

const invoiceOf = async (exec: Executor, invoiceId: string, lock = false): Promise<Invoice> => {
  const q = exec.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, invoiceId));
  const [row] = lock ? await q.for("update") : await q;
  if (!row) throw new DomainError("not_found", "Tagihan tidak ditemukan.");
  return row;
};

export async function requestTransferCorrection(op: OperatorScope, raw: unknown) {
  const i = z.strictObject({ invoiceId: z.uuid(), reason: note }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const invoice = await invoiceOf(op.exec, i.invoiceId);
  const refused = await refusal(op.exec, invoice);
  if (refused) throw new DomainError("not_correctable", refused);
  return requestApproval(op, { ...subject(i.invoiceId), payload: payloadOf(invoice), reason: i.reason });
}

/** Run the approved correction of THIS invoice. The subscription lock comes first, as for recording, Pay and the hourly cycle; recording a faktur waits on the invoice row. */
export async function correctApprovedTransfer(op: OperatorScope, raw: unknown): Promise<void> {
  const i = z.strictObject({ invoiceId: z.uuid(), approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, i.approvalId, subject(i.invoiceId), stored);
  await consoleMutation(op, { capability: "billing.manage", action: "billing.invoice.correct_transfer", targetKind: "invoice", targetId: i.invoiceId, reason, reasonCode: "transfer_corrected" }, (tx) =>
    withStore(tx, payload.storeId, async (stx) => {
      await lockSubscription(stx, payload.storeId);
      const invoice = await invoiceOf(stx, i.invoiceId, true);
      const refused = await refusal(stx, invoice);
      if (refused) throw new DomainError("not_correctable", refused);
      await consumeApproval(tx, op, { approvalId: i.approvalId, ...subject(i.invoiceId), payloadSha256: payloadHash(payloadOf(invoice)) });
      // The unpaid invoice of the period after this one cannot stand without it; refused while money for it may be on its way.
      await voidPendingInvoices(stx, "transfer_corrected", op.userId);
      const [done] = await stx.insert(subscriptionTransferCorrection)
        // The guard writes over everything but the reason, the approval and who did it.
        .values({ storeId: payload.storeId, invoiceId: i.invoiceId, approvalId: i.approvalId, reason, correctedBy: op.userId, paidAt: invoice.paidAt!, settlementRef: invoice.settlementRef!, settledBy: invoice.settledBy!, coverageAppliedAt: invoice.coverageAppliedAt!, coveredUntil: invoice.coverageAppliedAt! })
        .returning();
      await recordEvent(stx, { storeId: payload.storeId, kind: "transfer_corrected", actor: op.userId, invoiceId: i.invoiceId, fromStatus: "paid", toStatus: "void", detail: { restoredUntil: done!.restoredUntil?.toISOString() ?? null } });
      await syncSubscriptionState(stx, payload.storeId, new Date(), op.userId);
      const [shop] = await stx.select({ name: store.name }).from(store).where(eq(store.id, payload.storeId));
      const mail = transferCorrectedMail({ storeName: shop!.name, invoice });
      await notifyOwners(stx, payload.storeId, mail.subject, mail.text);
    }),
  );
}

/** What was undone, for the page of a corrected invoice. */
export async function transferCorrectionOf(op: OperatorScope, invoice: Pick<Invoice, "id" | "storeId">) {
  await requirePlatformCap(op, "billing.read");
  const c = subscriptionTransferCorrection;
  const [row] = await op.exec.select({ reason: c.reason, createdAt: c.createdAt, paidAt: c.paidAt, settlementRef: c.settlementRef, coveredUntil: c.coveredUntil, restoredUntil: c.restoredUntil }).from(c).where(and(eq(c.storeId, invoice.storeId), eq(c.invoiceId, invoice.id)));
  return row ?? null;
}
