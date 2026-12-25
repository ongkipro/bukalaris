"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import type { KeepFormState } from "@/components/keep-form";
import { userError, withError, withSaved } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { cancelOwnApproval, decideConsoleApproval, DomainError } from "@bukalaris/db";
import { redirect } from "next/navigation";

/**
 * Approve or reject one request. The second person's decision needs a reason and a fresh second-factor verification of this
 * session (a single-use proof consumed in the same transaction as the decision); the requester is refused by the service and
 * by the database. The action never executes the approved change: execution is the requester's, with the same capability
 * re-checked (`consumeApproval`). `next`: the request that stood below it, where the reader goes on.
 */
export async function decideApprovalAction(approvalId: number, back: string, next: number | null, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op, sessionId } = await consoleActionOp("/admin/approvals");
    await requirePortalCsrf(f);
    const decision = f.get("decision");
    if (decision !== "approve" && decision !== "reject") throw new DomainError("invalid", "Pilih Setujui atau Tolak.");
    await decideConsoleApproval(op, sessionId, { approvalId, decision, reason: String(f.get("reason") ?? "") });
  } catch (err) {
    return { error: userError(err) };
  }
  const list = listReturn(back, "/admin/approvals", ["tab", "q", "page"]);
  redirect(`${withSaved(list, "1")}${next ? `#permintaan-${next}` : ""}`);
}

/** The requester takes back an own open request (T-199); the service refuses one that already ran, whatever this page showed. */
export async function cancelApprovalAction(approvalId: number, back: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/approvals");
    await requirePortalCsrf(f);
    await cancelOwnApproval(op, { approvalId, reason: String(f.get("reason") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  const list = listReturn(back, "/admin/approvals", ["tab", "q", "page"]);
  redirect(error ? withError(list, error) : withSaved(list, "cancelled"));
}
