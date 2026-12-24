"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError } from "@/lib/errors";
import { applyApprovedManualCompletion, DomainError, prepareEvidenceBatch, previewEvidence, requestManualCompletion, type EvidencePreview } from "@bukalaris/db";
import { redirect } from "next/navigation";

// SA-53 actions (T-37). The batch is PREPARED by one staff member from carrier invoice evidence, APPROVED by another in Persetujuan (`cod.reconcile_release`), and applied by the
// preparer; the amounts come from the frozen COD amounts of the orders, never from the form, and a line whose evidence differs is a break that blocks submission.
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const BACK = "/admin/money/cod-reconciliation";
const EVIDENCE_MAX_BYTES = 512 * 1024;

export type EvidenceState = { error?: string; evidenceRef?: string; text?: string; preview?: EvidencePreview };

/** Reads the lines and shows them; with `make` it turns the shown lines into a draft batch. Nothing is stored before that. */
export async function evidenceAction(_prev: EvidenceState, f: FormData): Promise<EvidenceState> {
  const evidenceRef = text(f, "evidenceRef").trim();
  let lines = text(f, "lines");
  let batchId: number;
  try {
    const { op } = await consoleActionOp("/admin/money/cod-reconciliation", "payouts.reconcile");
    await requirePortalCsrf(f);
    const file = f.get("file");
    if (file instanceof File && file.size > 0) {
      if (file.size > EVIDENCE_MAX_BYTES) throw new DomainError("bad_line", `File maksimal ${EVIDENCE_MAX_BYTES / 1024} KB.`);
      lines = await file.text();
    }
    if (text(f, "make") !== "1") return { evidenceRef, text: lines, preview: await previewEvidence(op, lines) };
    batchId = (await prepareEvidenceBatch(op, { evidenceRef, text: lines })).batchId;
  } catch (err) {
    return { error: userError(err), evidenceRef, text: lines };
  }
  redirect(`${BACK}/${batchId}?saved=prepared`);
}

/** `cod.manual_complete`: a COD order the courier never reported DELIVERED, completed on courier proof with a second approver (never part of a batch). The order is bound by its row, or typed for one without a claim. */
export async function requestManualCompleteAction(orderId: number | null, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/money/cod-reconciliation", "payouts.process");
    await requirePortalCsrf(f);
    await requestManualCompletion(op, { orderId: orderId ?? Number(text(f, "orderId")), evidenceRef: text(f, "evidenceRef"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(`${BACK}?saved=manual_requested`);
}

export async function applyManualCompleteAction(orderId: number, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/money/cod-reconciliation", "payouts.process");
    await requirePortalCsrf(f);
    await applyApprovedManualCompletion(op, { orderId, approvalId });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(BACK, error) : `${BACK}?saved=manual_done`);
}
