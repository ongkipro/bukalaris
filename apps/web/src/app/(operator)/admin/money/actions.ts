"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { applyApprovedLedgerAdjustment, requestLedgerAdjustment } from "@bukalaris/db";
import { redirect } from "next/navigation";

// SA-26 actions (T-37). A manual adjustment is `ledger.adjust` and four-eyes: this page asks a second person for the exact amount (Persetujuan), and the requester applies what
// was approved; the entry is bound to that approval by the service and by the database.
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function requestAdjustmentAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/money", "ledger.adjust");
    await requirePortalCsrf(f);
    await requestLedgerAdjustment(op, { storeId, amountIdr: Number(text(f, "amountIdr")), businessRef: text(f, "businessRef"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt("/admin/money", "perlu", "adjust_requested"));
}

export async function applyAdjustmentAction(storeId: number, businessRef: string, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/money", "ledger.adjust");
    await requirePortalCsrf(f);
    await applyApprovedLedgerAdjustment(op, { storeId, businessRef, approvalId });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError("/admin/money", error) : savedAt("/admin/money", "perlu", "adjust_applied"));
}
