"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { savedKey } from "@/lib/governance";
import { executeMfaReset, requestMfaReset, revokeUserSessions, setAffiliateSuspension, startSupportRecovery } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { LIST_PARAMS, openedFrom } from "../opened-from";

// SA-11 actions (T-72 slice A). The bound ids come back from the browser, so every service re-checks the capability, the staff target
// and that the cited case is about this affiliate; the redirect uses the numeric affiliate id only.
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const base = (f: FormData) => ({ caseRef: text(f, "caseRef").trim(), reasonCode: text(f, "reasonCode") || "operator_decision", reason: text(f, "reason"), idempotencyKey: text(f, "idempotencyKey") });
type Result = { saved: string } | { error: string };
function back(affiliateId: number, from: string, r: Result, section: string): never {
  const here = openedFrom(from, "/admin/affiliates", LIST_PARAMS.affiliates).to(`/admin/affiliates/${Number.isSafeInteger(affiliateId) && affiliateId > 0 ? affiliateId : ""}`);
  redirect("error" in r ? withError(here, r.error) : savedAt(here, section, r.saved));
}

export async function suspendAffiliateAction(affiliateId: number, from: string, suspend: boolean, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let r: Result;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/[id]", "affiliate.accounts.review");
    await requirePortalCsrf(f);
    r = { saved: savedKey(await setAffiliateSuspension(op, affiliateId, { ...base(f), suspend })) };
  } catch (err) {
    r = { error: userError(err) };
  }
  if ("error" in r) return r;
  return back(affiliateId, from, r, "tangguh");
}

export async function revokeAffiliateSessionsAction(affiliateId: number, from: string, userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let r: Result;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/[id]", "accounts.support");
    await requirePortalCsrf(f);
    r = { saved: savedKey(await revokeUserSessions(op, userId, base(f))) };
  } catch (err) {
    r = { error: userError(err) };
  }
  if ("error" in r) return r;
  return back(affiliateId, from, r, "sesi-h");
}

/** The link goes to the contact on file through the outbox. This action never receives, returns or redirects with it. */
export async function startAffiliateRecoveryAction(affiliateId: number, from: string, userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let r: Result;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/[id]", "accounts.support");
    await requirePortalCsrf(f);
    r = { saved: savedKey(await startSupportRecovery(op, userId, base(f))) };
  } catch (err) {
    r = { error: userError(err) };
  }
  if ("error" in r) return r;
  return back(affiliateId, from, r, "pulih");
}

/** Always four-eyes for an affiliate: this records the request; a different holder approves it in the approvals inbox. */
export async function requestAffiliateMfaResetAction(affiliateId: number, from: string, userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let r: Result;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/[id]", "accounts.support");
    await requirePortalCsrf(f);
    r = { saved: savedKey(await requestMfaReset(op, userId, base(f))) };
  } catch (err) {
    r = { error: userError(err) };
  }
  if ("error" in r) return r;
  return back(affiliateId, from, r, "mfa");
}

/** Only the requester can execute, after a different holder approved. */
export async function executeAffiliateMfaResetAction(affiliateId: number, from: string, supportActionId: number, _approvalId: number, f: FormData) {
  let r: Result;
  try {
    const { op } = await consoleActionOp("/admin/affiliates/[id]", "accounts.support");
    await requirePortalCsrf(f);
    r = { saved: savedKey(await executeMfaReset(op, supportActionId)) };
  } catch (err) {
    r = { error: userError(err) };
  }
  back(affiliateId, from, r, "menunggu");
}
