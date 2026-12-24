"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { activateBreakGlass, requestBreakGlass, revokeBreakGlass } from "@bukalaris/db";
import { redirect } from "next/navigation";

const PATH = "/admin/staff/break-glass";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function requestBreakGlassAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/break-glass", "break_glass.approve");
    await requirePortalCsrf(f);
    const [caseRef = "", userId = ""] = text(f, "start").split(":"); // one of the offered pairs; the service checks the pair again
    await requestBreakGlass(op, { userId, caseRef, capabilities: f.getAll("capabilities").map(String), durationSeconds: Math.round(Number(text(f, "minutes")) * 60), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(PATH, "permintaan", "break_glass_requested"));
}

export async function activateBreakGlassAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/break-glass", "break_glass.approve");
    await requirePortalCsrf(f);
    await activateBreakGlass(op, approvalId);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PATH, error) : `${PATH}?saved=break_glass_granted`);
}

export async function revokeBreakGlassAction(grantId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/break-glass", "break_glass.approve");
    await requirePortalCsrf(f);
    await revokeBreakGlass(op, grantId);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PATH, error) : `${PATH}?saved=break_glass_ended`);
}
