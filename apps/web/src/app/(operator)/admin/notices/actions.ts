"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { createNotice, endNotice } from "@bukalaris/db";
import { redirect } from "next/navigation";

// SA-57 (T-191): the services check `settings.manage` again and write the audit row. The template stays a literal in each call: `t62-routes.test.ts` scans it.
const PAGE = "/admin/notices";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function createNoticeAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/notices", "settings.manage");
    await requirePortalCsrf(f);
    await createNotice(op, { title: text(f, "title"), body: text(f, "body"), tone: text(f, "tone"), startsAt: text(f, "startsAt"), endsAt: text(f, "endsAt"), byMail: f.get("byMail") === "on" });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(PAGE, "daftar", "created"));
}

export async function endNoticeAction(f: FormData): Promise<void> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/notices", "settings.manage");
    await requirePortalCsrf(f);
    await endNotice(op, text(f, "id"));
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PAGE, error) : savedAt(PAGE, "daftar", "ended"));
}
