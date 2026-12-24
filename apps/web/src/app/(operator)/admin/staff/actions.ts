"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { refusedText } from "@/lib/console-labels";
import { savedKey } from "@/lib/governance";
import { deactivateStaff, executeStaffMfaReset, grantPayload, grantStaffCapability, reactivateStaff, requestApproval, requestStaffMfaReset, revokeStaffCapabilities, revokeStaffSessions, runApprovedGrant, SENSITIVE_CAPABILITIES, type PlatformCapability } from "@bukalaris/db";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const why = (f: FormData) => ({ reasonCode: text(f, "reasonCode") || "staff_change", reason: text(f, "reason") });
const back = (id: string) => `/admin/staff/${id}`;
const done = (id: string, error: string | undefined, section: string, saved = "staff_changed") =>
  redirect(error ? withError(back(id), error) : savedAt(back(id), section, saved));

/** Gives a permission at once, or asks a second `staff.manage` holder first when it is a sensitive one; which of the two is decided here, not by the form. */
export async function giveAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    const capability = text(f, "capability") as PlatformCapability;
    const hours = Number(text(f, "hours"));
    const expiresAt = hours > 0 ? new Date(Date.now() + hours * 3_600_000) : undefined;
    if (SENSITIVE_CAPABILITIES.includes(capability)) {
      await requestApproval(op, { actionKey: "grant.sensitive", targetKind: "operator", targetId: userId, payload: grantPayload({ userId, capability, expiresAt }), reason: text(f, "reason"), ttlSeconds: undefined });
      saved = "grant_requested";
    } else await grantStaffCapability(op, { userId, capability, reason: text(f, "reason"), expiresAt });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return done(userId, error, "izin", saved);
}

/** Runs what the second person approved: permission, end and reason are read from the request. */
export async function runGrantAction(userId: string, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    await runApprovedGrant(op, userId, approvalId);
  } catch (err) {
    error = userError(err);
  }
  done(userId, error, "izin");
}

export async function revokeAction(userId: string, f: FormData) {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    const batch = await revokeStaffCapabilities(op, { userId, capabilities: f.getAll("capabilities").map(String), reason: text(f, "reason") });
    error = refusedText(batch, "dicabut");
    saved = `grants_revoked.${batch.done.length}`;
  } catch (err) {
    error = userError(err);
  }
  done(userId, error, "izin", saved);
}

export async function deactivateAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    await deactivateStaff(op, userId, why(f));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return done(userId, error, "status");
}

export async function reactivateAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    await reactivateStaff(op, userId, why(f));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return done(userId, error, "status");
}

export async function revokeSessionsAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    await revokeStaffSessions(op, userId, why(f));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return done(userId, error, "status");
}

export async function requestMfaResetAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    saved = savedKey(await requestStaffMfaReset(op, userId, { ...why(f), idempotencyKey: text(f, "idempotencyKey") }));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return done(userId, error, "status", saved);
}

export async function executeMfaResetAction(userId: string, supportActionId: number, _approvalId: number, f: FormData) {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/staff/[id]", "staff.manage");
    await requirePortalCsrf(f);
    saved = savedKey(await executeStaffMfaReset(op, supportActionId));
  } catch (err) {
    error = userError(err);
  }
  done(userId, error, "status", saved);
}
