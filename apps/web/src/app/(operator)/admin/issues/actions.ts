"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { assignIssue, transitionIssue, type IssueStatus } from "@bukalaris/db";
import { ISSUE_LIST_PARAMS } from "@/lib/governance";
import { listReturn } from "@/lib/paging";
import { redirect } from "next/navigation";
import { openedFrom } from "../opened-from";

/** The report again, with the queue it was opened from. */
const here = (id: number, back: string) => openedFrom(back, "/admin/issues", ISSUE_LIST_PARAMS).to(`/admin/issues/${id}`);

export async function transitionIssueAction(id: number, back: string, from: IssueStatus, _: KeepFormState, form: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    const to = String(form.get("to") ?? "");
    // The number is asked only for a duplicate; one typed before another status was chosen does not count.
    await transitionIssue(op, { id, from, to, note: String(form.get("note") ?? ""), duplicateOf: to === "duplicate" && form.get("duplicateOf") ? Number(form.get("duplicateOf")) : undefined });
  } catch (err) { error = userError(err); }
  if (error) return { error };
  redirect(savedAt(here(id, back), "triage", "transition"));
}
export async function assignIssueAction(id: number, back: string, expected: string | null, _: KeepFormState, form: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    await assignIssue(op, { id, expected, assigneeId: String(form.get("assigneeId") ?? "").trim() || null });
  } catch (err) { error = userError(err); }
  if (error) return { error };
  redirect(savedAt(here(id, back), "triage", "assignment"));
}
/** One click from the list or the report: only while nobody has it, so the second of two people reads who was first. */
export async function takeIssueAction(id: number, from: string, on: "list" | "report", form: FormData) {
  const back = on === "list" ? listReturn(from, "/admin/issues", ISSUE_LIST_PARAMS) : here(id, from);
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/issues/[id]", "ops.issues.manage");
    await requirePortalCsrf(form);
    await assignIssue(op, { id, expected: null, assigneeId: op.userId });
  } catch (err) { error = userError(err); }
  redirect(error ? withError(back, error) : `${back}${back.includes("?") ? "&" : "?"}saved=assignment`);
}
