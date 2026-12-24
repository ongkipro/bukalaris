"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError, withSaved } from "@/lib/errors";
import { approveForTransfer, claimTransfer, completeTransfer, DomainError, recordTransferUnknown, rejectTransfer, reopenFailedRefund, requestRejectApproval, requestTransferApproval, type PlatformCapability, type TransferKind } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { LIST_PARAMS, openedFrom } from "../../../opened-from";

// SA-08 actions (T-37). Every action runs the console gate first with the capability of its kind (`payouts.process` / `refunds.process`) and the service re-checks it (IAM-15).
// The second person decides in Persetujuan (SA-28); the REQUESTER executes here with the approval the second person gave, bound to the exact text that was approved.

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const cap = (kind: TransferKind): PlatformCapability => (kind === "payout" ? "payouts.process" : "refunds.process");
const back = (kind: TransferKind, id: number, from: string) => openedFrom(from, "/admin/payouts", LIST_PARAMS.payouts).to(`/admin/payouts/${kind}/${id}`);

export async function requestApprovalAction(kind: TransferKind, id: number, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await requestTransferApproval(op, kind, id, text(f, "reason"));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(withSaved(back(kind, id, from), "requested"));
}

export async function executeApprovalAction(kind: TransferKind, id: number, from: string, _approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await approveForTransfer(op, kind, id);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(kind, id, from), error) : withSaved(back(kind, id, from), "approved"));
}

export async function claimAction(kind: TransferKind, id: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op, sessionId } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await claimTransfer(op, sessionId, kind, id);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(kind, id, from), error) : withSaved(back(kind, id, from), "claimed"));
}

export async function unknownAction(kind: TransferKind, id: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await recordTransferUnknown(op, kind, id);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(kind, id, from), error) : withSaved(back(kind, id, from), "unknown"));
}

/** Record the evidence of the transfer the claimant made: a bank reference and the receipt file (magic bytes, 10 MB, unique). It writes no seller ledger row. */
export async function completeAction(kind: TransferKind, id: number, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    const file = f.get("receipt");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("receipt_size", "Pilih berkas bukti transfer (PNG, JPEG, WebP atau PDF).");
    await completeTransfer(op, kind, id, { evidenceRef: text(f, "evidenceRef"), receipt: new Uint8Array(await file.arrayBuffer()) });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(withSaved(back(kind, id, from), "done"));
}

/** A payout still `requested` is rejected by one operator with a reason; the exact debit returns to the seller. */
export async function rejectDirectAction(kind: TransferKind, id: number, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await rejectTransfer(op, kind, id, { reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(withSaved(back(kind, id, from), "rejected"));
}

/** Rejecting a payout in `processing` or failing any refund asks a second person: the reason and the bank evidence reference are part of what they approve. */
export async function requestRejectAction(kind: TransferKind, id: number, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    const ref = text(f, "noTransferEvidenceRef").trim();
    await requestRejectApproval(op, kind, id, { reason: text(f, "reason"), ...(ref ? { noTransferEvidenceRef: ref } : {}) });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(withSaved(back(kind, id, from), "reject_requested"));
}

export async function executeRejectAction(kind: TransferKind, id: number, from: string, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", cap(kind));
    await requirePortalCsrf(f);
    await rejectTransfer(op, kind, id, { approvalId });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(kind, id, from), error) : withSaved(back(kind, id, from), "rejected"));
}

/** A failed refund is still owed: open a new pending refund for the same payment (the buyer supplies the account again). */
export async function reopenRefundAction(id: number, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let to = back("refund", id, from);
  try {
    const { op } = await consoleActionOp("/admin/payouts/[kind]/[id]", "refunds.process");
    await requirePortalCsrf(f);
    const r = await reopenFailedRefund(op, id, text(f, "reason"));
    to = back("refund", r.refundId, from);
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(withSaved(to, "reopened"));
}
