"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { assignIssue, transitionIssue, type IssueStatus } from "@bukalaris/db";
import { ISSUE_LIST_PARAMS } from "@/lib/governance";
import { listReturn } from "@/lib/paging";
import { redirect } from "next/navigation";
export async function transitionIssueAction(id: number, from: IssueStatus, form: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    await transitionIssue(op, { id, from, to: String(form.get("to") ?? ""), note: String(form.get("note") ?? ""), duplicateOf: form.get("duplicateOf") ? Number(form.get("duplicateOf")) : undefined });
  } catch (err) { error = userError(err); }
  redirect(error ? withError(`/admin/issues/${id}`, error) : savedAt(`/admin/issues/${id}`, "triage", "transition"));
}
export async function assignIssueAction(id: number, expected: string | null, form: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    await assignIssue(op, { id, expected, assigneeId: String(form.get("assigneeId") ?? "").trim() || null });
  } catch (err) { error = userError(err); }
  redirect(error ? withError(`/admin/issues/${id}`, error) : savedAt(`/admin/issues/${id}`, "triage", "assignment"));
}
/** One click from the list or the report: only while nobody has it, so the second of two people reads who was first. */
export async function takeIssueAction(id: number, from: string, form: FormData) {
  const back = from ? listReturn(from, "/admin/issues", ISSUE_LIST_PARAMS) : `/admin/issues/${id}`;
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    await assignIssue(op, { id, expected: null, assigneeId: op.userId });
  } catch (err) { error = userError(err); }
  redirect(error ? withError(back, error) : `${back}${back.includes("?") ? "&" : "?"}saved=assignment`);
}
