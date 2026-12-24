"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { refusedText } from "@/lib/console-labels";
import { savedAt, userError, withError, withSaved } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { reviewBreakGlass, reviewGrants } from "@bukalaris/db";
import { redirect } from "next/navigation";

const PATH = "/admin/staff/access-reviews";
const back = (from: string) => listReturn(from, PATH, ["status", "q", "page"]);
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/** One decision and one reason for the ticked permissions of one staff member. */
export async function reviewGrantsAction(operatorUserId: string, decision: "confirmed" | "revoked", from: string, f: FormData) {
  let error: string | undefined;
  let n = 0;
  try {
    const { op } = await consoleActionOp("/admin/staff/access-reviews", "access.review");
    await requirePortalCsrf(f);
    const batch = await reviewGrants(op, { operatorUserId, capabilities: f.getAll("capabilities").map(String), decision, reason: text(f, "reason") });
    n = batch.done.length;
    error = refusedText(batch, decision === "revoked" ? "dicabut" : "ditinjau");
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : withSaved(back(from), `review_saved.${n}`));
}

export async function reviewBreakGlassAction(grantId: number, from: string, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/access-reviews", "access.review");
    await requirePortalCsrf(f);
    await reviewBreakGlass(op, grantId);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(from), error) : savedAt(back(from), "darurat", "break_glass_ended"));
}
