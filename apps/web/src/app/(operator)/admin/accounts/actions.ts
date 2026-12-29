"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { savedKey } from "@/lib/governance";
import { canonicalizeQuery, DomainError, executeMfaReset, hasPlatformCap, ownRevealGrants, requestMfaReset, revealAccountField, revokeUserSessions, searchAccounts, setIdentitySuspension, startSupportRecovery, type AccountSearchResult } from "@bukalaris/db";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const base = (f: FormData) => ({ caseRef: text(f, "caseRef").trim(), reasonCode: text(f, "reasonCode") || "operator_decision", reason: text(f, "reason"), idempotencyKey: text(f, "idempotencyKey") });
const back = (userId: string) => `/admin/accounts/seller/${userId}`;

export async function revokeSessionsAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.support");
    await requirePortalCsrf(f);
    saved = savedKey(await revokeUserSessions(op, userId, base(f)));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(back(userId), "sesi-h", saved));
}

/** The link goes to the contact on file through the outbox. This action never receives, returns or redirects with it. */
export async function startRecoveryAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.support");
    await requirePortalCsrf(f);
    saved = savedKey(await startSupportRecovery(op, userId, base(f)));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(back(userId), "pulih", saved));
}

export async function suspendAction(userId: string, suspend: boolean, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.suspend");
    await requirePortalCsrf(f);
    saved = savedKey(await setIdentitySuspension(op, userId, { ...base(f), suspend }));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(back(userId), "tangguh", saved));
}

export async function requestMfaResetAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.support");
    await requirePortalCsrf(f);
    saved = savedKey(await requestMfaReset(op, userId, base(f)));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(back(userId), "mfa", saved));
}

/** Only the requester can execute, after a different holder approved (the approvals inbox). */
export async function executeMfaResetAction(userId: string, supportActionId: number, _approvalId: number, f: FormData) {
  let error: string | undefined;
  let saved: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.support");
    await requirePortalCsrf(f);
    saved = savedKey(await executeMfaReset(op, supportActionId));
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back(userId), error) : savedAt(back(userId), "menunggu", saved));
}

/** The value is never carried in the redirect: the page shows it from the open reveal window. */
export async function revealAction(userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    // The page capability gates the entry; the service itself requires accounts.reveal or a valid break-glass grant for this exact target and case.
    const { op } = await consoleActionOp("/admin/accounts/[kind]/[id]", "accounts.read");
    await requirePortalCsrf(f);
    // Without the standing capability: the reader's own live emergency access for this account and case, found here and never taken from the form.
    const caseRef = text(f, "caseRef").trim();
    const grant = (await hasPlatformCap(op, "accounts.reveal")) ? undefined : (await ownRevealGrants(op, userId)).find((g) => g.caseNumber === caseRef);
    await revealAccountField(op, "seller", userId, { field: text(f, "field"), purposeCode: text(f, "purposeCode"), caseRef, reason: text(f, "reason"), breakGlassGrantId: grant?.grantId });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(savedAt(back(userId), "ungkap", "reveal"));
}

export type SearchState = { result: AccountSearchResult | null; problem: string | null; searched: boolean; /** The search was for a phone number. */ byPhone?: boolean };

/**
 * SA-23 search as a POST (a server action), not a GET: contact text in a URL ends up in browser history, referrers and the proxy's access
 * log, which would defeat "the raw query is never logged". The masked result travels back in the action response only.
 */
export async function searchAccountsAction(_prev: SearchState, f: FormData): Promise<SearchState> {
  const { op } = await consoleActionOp("/admin/accounts", "accounts.read");
  try {
    await requirePortalCsrf(f);
    return { result: await searchAccounts(op, { query: text(f, "q") }), problem: null, searched: true, byPhone: canonicalizeQuery(text(f, "q"))?.kind === "phone" };
  } catch (err) {
    // Expected refusals are shown; the query text is never echoed into the message.
    if (err instanceof DomainError && ["csrf", "query_invalid", "rate_limited"].includes(err.code)) return { result: null, problem: err.message, searched: true };
    throw err;
  }
}
