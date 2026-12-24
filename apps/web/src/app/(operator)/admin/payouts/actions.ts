"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError } from "@/lib/errors";
import { setPayoutFreeze } from "@bukalaris/db";
import { redirect } from "next/navigation";

/** The post-restore payout freeze (RUNBOOK 14): `payouts.process`, a reason, audited. While on, no payout request, transfer step or COD release moves money. */
export async function setFreezeAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  const frozen = f.get("frozen") === "1";
  try {
    const { op } = await consoleActionOp("/admin/payouts", "payouts.process");
    await requirePortalCsrf(f);
    await setPayoutFreeze(op, { frozen, reason: String(f.get("reason") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt("/admin/payouts", "freeze-heading", frozen ? "frozen" : "unfrozen"));
}
