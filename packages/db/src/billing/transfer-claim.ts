import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../client.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { withPersonalDataAccess } from "../ops/console-access.ts";
import { consoleMutation } from "../ops/console.ts";
import { enqueue } from "../ops/jobs/jobs.ts";
import { notifyOwners } from "../ops/jobs/notify.ts";
import { hit } from "../platform/rate-limit.ts";
import { DomainError, requireCap, type OperatorScope, type SellerScope } from "../platform/scoped.ts";
import { withStore } from "../platform/tenant.ts";
import { auditLog, store } from "../schema.ts";
import { refuseOpenTransfer } from "./console.ts";
import { transferNotFoundMail } from "./dunning.ts";
import { DAY_MS, jakartaDate } from "./period.ts";
import { subscriptionInvoice, subscriptionTransferClaim } from "./schema-billing.ts";
import { lockSubscription, recordEvent } from "./state.ts";

// T-204 (G-03): "Saya sudah transfer". The owner of a store says a transfer for one invoice was sent; the team looks for it in the bank statement. A claim is a statement:
// it settles nothing, extends nothing and never stops the hourly cycle. While it is open the invoice is not replaced or cancelled by hand, as with a recorded transfer that
// waits for its second person; a period that ends closes the invoice all the same and leaves the claim in sight until the team answers it.

export const CLAIM_MAX_AGE_DAYS = 90; // the same bound stands in subscription_claim_transfer()
/** Tells the team by mail that a claim came in (`billing/jobs.ts`). The seller's connection cannot read staff, so it only leaves the job. */
export const TRANSFER_CLAIM_NOTIFY = "billing.transfer_claim.notify";
export const RL_TRANSFER_CLAIM = { limit: 10, windowSec: 3600 } as const;

export type TransferClaim = { id: number; invoiceId: string; transferDate: string; senderName: string | null; status: "open" | "recorded" | "not_found" | "handled"; createdAt: Date; updatedAt: Date; endedAt: Date | null; endReason: string | null };
const t = subscriptionTransferClaim;
const sellerColumns = { id: t.id, invoiceId: t.invoiceId, transferDate: t.transferDate, senderName: t.senderName, status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt, endedAt: t.endedAt, endReason: t.endReason };

const claimInput = z.strictObject({
  invoiceId: z.uuid("Tagihan tidak ditemukan."),
  transferDate: z.iso.date("Isi tanggal transfernya.")
    .refine((d) => d <= jakartaDate(new Date()), "Tanggal transfer tidak boleh di masa depan.")
    .refine((d) => d >= jakartaDate(new Date(Date.now() - CLAIM_MAX_AGE_DAYS * DAY_MS)), `Tanggal transfer paling lama ${CLAIM_MAX_AGE_DAYS} hari yang lalu.`),
  senderName: z.string().transform((s) => s.replace(/[\s\p{Cc}]+/gu, " ").trim()).pipe(z.string().min(2, "Isi nama pengirim transfernya.").max(100, "Nama pengirim terlalu panjang.")),
});

/** Send a claim for an unpaid invoice of this store, or correct the open one. Neither the log nor the audit row holds the sender's name. */
export async function claimSubscriptionTransfer(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "billing.pay");
  const parsed = claimInput.safeParse(raw);
  if (!parsed.success) throw new DomainError("invalid", parsed.error.issues[0]!.message);
  const i = parsed.data;
  const { count, retryAfterSec } = await hit(scope.exec, `transfer-claim:store:${scope.storeId}`, RL_TRANSFER_CLAIM);
  if (count > RL_TRANSFER_CLAIM.limit) throw new DomainError("rate_limited", `Terlalu sering dikirim. Coba lagi dalam ${Math.ceil(retryAfterSec / 60)} menit.`);
  await withStore(scope.exec, scope.storeId, async (tx) => {
    const [row] = (await tx.execute(sql`select public.subscription_claim_transfer(${i.invoiceId}::uuid, ${i.transferDate}::date, ${i.senderName}, ${scope.userId}) as result`)) as unknown as { result: "sent" | "changed" | "not_pending" }[];
    if (row!.result === "not_pending") throw new DomainError("not_found", "Tagihan ini sudah tidak menunggu pembayaran. Muat ulang halaman.");
    if (row!.result === "sent") {
      const [claim] = await tx.select({ id: t.id }).from(t).where(and(eq(t.storeId, scope.storeId), eq(t.invoiceId, i.invoiceId), eq(t.status, "open")));
      await enqueue(tx, { kind: TRANSFER_CLAIM_NOTIFY, storeId: scope.storeId, key: `claim:${claim!.id}`, payload: { claimId: claim!.id } });
    }
    await tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "billing.pay", action: row!.result === "sent" ? "billing.transfer_claim.send" : "billing.transfer_claim.change", subjectKind: "invoice", subjectId: i.invoiceId, accessLevel: "write", outcome: "allowed" });
  });
}

/** The last claim of each invoice of this store, newest first. For whoever may pay: the sender's name is in it. */
export async function transferClaims(scope: SellerScope): Promise<TransferClaim[]> {
  requireCap(scope, "billing.pay");
  const rows = await withStore(scope.exec, scope.storeId, (tx) => tx.selectDistinctOn([t.invoiceId], sellerColumns).from(t).where(eq(t.storeId, scope.storeId)).orderBy(t.invoiceId, desc(t.id)));
  return rows.sort((a, b) => b.id - a.id);
}

/** Every claim about one invoice for the console, newest first, without the sender's name. */
export async function invoiceClaims(op: OperatorScope, invoiceId: string): Promise<Omit<TransferClaim, "senderName">[]> {
  await requirePlatformCap(op, "billing.read");
  const { senderName: _, ...columns } = sellerColumns;
  return op.exec.select(columns).from(t).where(eq(t.invoiceId, invoiceId)).orderBy(desc(t.id));
}
/** The sender's name of the open claim, for the person who compares it with the bank statement: a recorded read of personal data. */
export async function claimSender(op: OperatorScope, invoiceId: string): Promise<string | null> {
  return withPersonalDataAccess(op, { capability: "billing.manage", targetKind: "invoice", targetId: invoiceId, fieldClass: "name", purposeCode: "transfer_check", reason: "cocokkan pengirim dengan mutasi bank", accessLevel: "full", caseId: `invoice:${invoiceId}`, expiresAt: new Date(Date.now() + 60_000) }, async (tx) =>
    (await tx.select({ name: t.senderName }).from(t).where(and(eq(t.invoiceId, invoiceId), eq(t.status, "open"))))[0]?.name ?? null);
}

/** How many claims wait, and since when (dashboard). */
export async function openTransferClaims(op: OperatorScope): Promise<{ count: number; oldest: Date | null }> {
  await requirePlatformCap(op, "billing.read");
  const [r] = await op.exec.select({ count: sql<number>`count(*)::int`, oldest: sql<Date | string | null>`min(${t.createdAt})` }).from(t).where(eq(t.status, "open"));
  return { count: r!.count, oldest: r!.oldest === null ? null : new Date(r!.oldest) };
}

const endInput = z.strictObject({ invoiceId: z.uuid(), claimId: z.number().int().positive(), reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500, "Alasan terlalu panjang.") });
/**
 * End an open claim by hand; the seller reads the reason. On an unpaid invoice that is `not_found` (not on the statement, or
 * not the amount of the invoice: the reason says which), and the seller may send again. Refused while the transfer is asked to be recorded. On one that can no longer be paid
 * (its period passed, or it was paid online) it is `handled`. A transfer that was found is recorded through mark-paid, which ends the claim itself.
 */
export async function endTransferClaim(op: OperatorScope, raw: unknown): Promise<"not_found" | "handled"> {
  const i = endInput.parse(raw);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.transfer_claim.end", targetKind: "invoice", targetId: i.invoiceId, reason: i.reason, reasonCode: "transfer_claim_end" }, async (tx) => {
    const [found] = await tx.select({ storeId: subscriptionInvoice.storeId, storeName: store.name }).from(subscriptionInvoice).innerJoin(store, eq(store.id, subscriptionInvoice.storeId)).where(eq(subscriptionInvoice.id, i.invoiceId));
    if (!found) throw new DomainError("not_found", "Tagihan tidak ditemukan.");
    const { storeId, storeName } = found;
    return withStore(tx, storeId, async (stx) => {
      await lockSubscription(stx, storeId);
      const [invoice] = await stx.select().from(subscriptionInvoice).where(eq(subscriptionInvoice.id, i.invoiceId)).for("update");
      const status = invoice!.status === "pending" ? ("not_found" as const) : ("handled" as const);
      if (status === "not_found") await refuseOpenTransfer(stx, [i.invoiceId], "Transfer ini sudah diajukan sebagai lunas. Batalkan atau tolak pengajuannya dulu.");
      const [done] = await stx.update(t).set({ status, endedBy: op.userId, endedAt: new Date(), endReason: i.reason }).where(and(eq(t.id, i.claimId), eq(t.invoiceId, i.invoiceId), eq(t.status, "open"))).returning({ id: t.id });
      if (!done) throw new DomainError("not_found", "Kabar transfer ini sudah dijawab. Muat ulang halaman.");
      await recordEvent(stx, { storeId, kind: status === "not_found" ? "transfer_not_found" : "transfer_handled", actor: op.userId, invoiceId: i.invoiceId });
      const mail = transferNotFoundMail({ storeName, invoice: invoice!, reason: i.reason, again: status === "not_found" });
      await notifyOwners(stx, storeId, mail.subject, mail.text);
      return status;
    });
  });
}

/** Retention class `transfer_claim_sender`: erase the sender's name so many days after the claim ended; nothing without a recorded period. */
export async function eraseClaimSenders(db: Db): Promise<number> {
  const rows = (await db.execute(sql`update public.subscription_transfer_claim c set sender_name = null from public.retention_policy p
    where p.class = 'transfer_claim_sender' and c.status <> 'open' and c.sender_name is not null and c.ended_at < now() - p.period_days * interval '1 day' returning c.id`)) as unknown as unknown[];
  return rows.length;
}
