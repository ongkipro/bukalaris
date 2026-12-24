"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError } from "@/lib/errors";
import { publishSellerTermsVersion, recordSellerTermsReview } from "@bukalaris/db";
import { redirect } from "next/navigation";

// SA-34 seller terms (T-116): every write starts with the console gate + CSRF check; the services re-check `settings.manage` and write the audit row.
// Keep the route template string literal in each `consoleActionOp("/admin/settings", ...)` call so `t62-routes.test.ts` scans it.
const PAGE = "/admin/settings";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function recordTermsReviewAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/settings", "settings.manage");
    await requirePortalCsrf(f);
    await recordSellerTermsReview(op, { version: text(f, "version"), adviserName: text(f, "adviserName"), reviewedOn: text(f, "reviewedOn"), note: text(f, "note") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(PAGE, "terms", "terms_review"));
}

export async function publishTermsVersionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let version = 0;
  try {
    const { op } = await consoleActionOp("/admin/settings", "settings.manage");
    await requirePortalCsrf(f);
    ({ version } = await publishSellerTermsVersion(op, { baseVersion: text(f, "baseVersion"), title: text(f, "title"), body: text(f, "body"), reason: text(f, "reason") }));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(`${PAGE}?saved=terms_published&version=${version}&t=${Date.now().toString(36)}#terms`);
}
