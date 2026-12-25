import { desc } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { approvedRequest, consumeApproval, liveApproval, payloadHash, requestApproval } from "../ops/capabilities-approvals.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { consoleMutation } from "../ops/console.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import { billingTransferAccount } from "./schema-billing.ts";

// T-197: the bank account a seller transfers the subscription to. A wrong number sends every seller's money away, so a change is four-eyes
// (`billing.transfer_account`), and a version is never edited. Nothing is seeded: until the owner sets one, the seller is told to contact the team.

export type TransferAccount = { bank: string; accountNumber: string; holder: string };
/** The account in force, or null. Read on the app pool too (the seller's billing page). */
export async function transferAccount(exec: Executor): Promise<TransferAccount | null> {
  const [row] = await exec.select({ bank: billingTransferAccount.bank, accountNumber: billingTransferAccount.accountNumber, holder: billingTransferAccount.holder }).from(billingTransferAccount).orderBy(desc(billingTransferAccount.id)).limit(1);
  return row ?? null;
}

// The names the approval page already shows for a bank account.
const stored = z.strictObject({
  bank: z.string().trim().min(2, "Isi nama bank.").max(60),
  bankAccountNumber: z.string().trim().regex(/^\d+$/, "Nomor rekening hanya angka.").min(5, "Nomor rekening terlalu pendek.").max(30, "Nomor rekening terlalu panjang."),
  bankAccountHolder: z.string().trim().min(2, "Isi nama pemilik rekening.").max(120),
});
const subject = { actionKey: "billing.transfer_account", targetKind: "billing", targetId: "transfer_account" } as const;

export async function requestTransferAccount(op: OperatorScope, raw: unknown) {
  const { reason, ...payload } = stored.extend({ reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500) }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  return requestApproval(op, { ...subject, payload, reason });
}
export async function transferAccountRequest(op: OperatorScope) {
  const found = await liveApproval(op, subject);
  return found && { ...found, payload: stored.parse(found.payload) };
}
/** Put an approved account in force, exactly as it was approved. */
export async function setApprovedTransferAccount(op: OperatorScope, raw: unknown): Promise<TransferAccount> {
  const { approvalId } = z.strictObject({ approvalId: z.number().int().positive() }).parse(raw);
  await requirePlatformCap(op, "billing.manage");
  const { payload, reason } = await approvedRequest(op.exec, op, approvalId, subject, stored);
  return consoleMutation(op, { capability: "billing.manage", action: "billing.transfer_account.set", targetKind: "billing", targetId: "transfer_account", reason, reasonCode: "transfer_account" }, async (tx) => {
    await consumeApproval(tx, op, { approvalId, ...subject, payloadSha256: payloadHash(payload) });
    const account = { bank: payload.bank, accountNumber: payload.bankAccountNumber, holder: payload.bankAccountHolder };
    await tx.insert(billingTransferAccount).values({ ...account, reason, createdBy: op.userId });
    return account;
  });
}
