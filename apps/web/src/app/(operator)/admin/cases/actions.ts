"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, savedAt, withError } from "@/lib/errors";
import type { KeepFormState } from "@/components/keep-form";
import { addCaseNote, assignCase, jakartaDate, moveCase, openCase, rescheduleCase, type CASE_PRIORITIES, type CaseStatus } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { LIST_PARAMS, openedFrom } from "../opened-from";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/** The case again, with the list it was opened from. */
const here = (caseId: number, back: string) => openedFrom(back, "/admin/cases", LIST_PARAMS.cases).to(`/admin/cases/${caseId}`);

/** The end of that WIB day. No day at all, or one that does not exist (30 February rolls over), is an invalid date, which the service refuses. */
const endOfDay = (day: string) => {
  const at = new Date(`${day}T23:59:59+07:00`);
  return !Number.isNaN(at.getTime()) && jakartaDate(at) === day ? at : new Date(NaN);
};

/** Open a case (SA-20, cases.write); `back` is where the form lives (the case list or an account or store page). */
export async function openCaseAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let id: number;
  const due = text(f, "due");
  const subjectKind = text(f, "subjectKind") || undefined;
  const subjectId = text(f, "subjectId") || undefined;
  const back = text(f, "back").startsWith("/admin/") ? text(f, "back") : "/admin/cases";
  try {
    const { op } = await consoleActionOp("/admin/cases", "cases.write");
    await requirePortalCsrf(f);
    id = (await openCase(op, { kind: text(f, "kind") || "support", subjectKind, subjectId, title: text(f, "title"), priority: text(f, "priority") || "normal", dueAt: due ? endOfDay(due) : undefined, reasonCode: "case_opened", reason: text(f, "reason") })).id;
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(back === "/admin/cases" ? `/admin/cases/${id}?saved=case_opened` : `${back}${back.includes("?") ? "&" : "?"}saved=case_opened`);
}

export async function addNoteAction(caseId: number, back: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/cases/[id]", "cases.write");
    await requirePortalCsrf(f);
    await addCaseNote(op, caseId, text(f, "body"));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(here(caseId, back), "riwayat", "note_added"));
}

export async function moveCaseAction(caseId: number, back: string, from: CaseStatus, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/cases/[id]", "cases.write");
    await requirePortalCsrf(f);
    await moveCase(op, caseId, { from, to: text(f, "to") as CaseStatus, resolutionCode: text(f, "resolutionCode") || undefined, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(here(caseId, back), "riwayat", "case_moved"));
}

/** "Ambil" and "Lepas": the reader takes the case or lets go of it. `expected` is who held it on the page. */
export async function assignCaseAction(caseId: number, back: string, expected: string | null, take: boolean, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/cases/[id]", "cases.write");
    await requirePortalCsrf(f);
    await assignCase(op, caseId, { expected, assigneeId: take ? op.userId : null, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(here(caseId, back), error) : savedAt(here(caseId, back), "riwayat", "case_assigned"));
}

export async function handOverCaseAction(caseId: number, back: string, expected: string | null, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/cases/[id]", "cases.write");
    await requirePortalCsrf(f);
    await assignCase(op, caseId, { expected, assigneeId: text(f, "assigneeId"), reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(here(caseId, back), "riwayat", "case_assigned"));
}

type Priority = (typeof CASE_PRIORITIES)[number];
export async function rescheduleCaseAction(caseId: number, back: string, from: { priority: Priority; dueAt: Date | null }, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/cases/[id]", "cases.write");
    await requirePortalCsrf(f);
    const due = text(f, "due");
    // The same day keeps its own time.
    const dueAt = !due ? null : from.dueAt && jakartaDate(from.dueAt) === due ? from.dueAt : endOfDay(due);
    await rescheduleCase(op, caseId, { from, to: { priority: text(f, "priority") as Priority, dueAt }, reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(here(caseId, back), "riwayat", "case_rescheduled"));
}
