import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Tx } from "../client.ts";
import { storeStepUpProof } from "../schema.ts";
import { DomainError, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { refundHit } from "../platform/rate-limit.ts";
import { enforceLimits } from "../seller/commerce/checkout.ts";
import { SELLER_STEP_UP_WINDOW_SECONDS } from "./settings.ts";

// Seller step-up (IAM-9, D-19, D-21 item 6): a payout request or a destination change needs a FRESH second-factor verification of THIS session. The
// proof is bound to session, user, store, action and subject, is issued only by the definer function `issue_store_step_up` (which re-derives
// session, owner membership and the session's own recent MFA record instead of trusting its arguments), and is consumed with `UPDATE ... RETURNING`
// inside the transaction of the write it authorises, so a failed write leaves it unconsumed until it expires and it can never be used twice.
// The database guards additionally refuse a destination or payout row whose proof was not consumed in the same transaction.

export type SellerProofAction = "payout.destination" | "payout.request" | "integrations.provider_key" | "integrations.bank_account" | "customers.export"; // T-104 provider key changes (T-241: also the request for an account, with its own subject); T-113 the bank-account list; T-196 the customer list as a file
const REAUTH = "Masukkan kode verifikasi dua langkah lagi untuk melanjutkan. Aktifkan verifikasi dua langkah di Keamanan akun bila belum.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const messageChain = (err: unknown): string => (err instanceof Error ? `${err.message} ${messageChain(err.cause)}` : "");

/** The session is NOT part of the binding the caller supplies: it comes from the scope (the server-side session of the request), so a form value can never choose it. */
export type SellerProofBinding = { action: SellerProofAction; subjectId: string };
const sessionOf = (scope: SellerScope): string => {
  if (!scope.sessionId) throw new DomainError("reauth_required", REAUTH);
  return scope.sessionId;
};

/**
 * Attempts to enter a step-up code per user (wave 3 review P2): Better Auth rate-limits and locks only in its HTTP router and at sign-in, and the code
 * is verified here from a Server Action, so a holder of a stolen owner cookie could otherwise guess a 6-digit code without limit. The slot is taken
 * atomically BEFORE the code is looked at (so parallel guesses cannot all pass a read-then-count check and a correct code during the lockout is refused too)
 * and given back when the code was right: only FAILED attempts accumulate, 5 per 15 minutes per user and 20 per 15 minutes per store.
 */
export const STEP_UP_ATTEMPT_LIMITS = { user: { limit: 5, windowSec: 900 }, store: { limit: 20, windowSec: 900 } } as const;
export async function limitStepUpAttempts(scope: SellerScope): Promise<void> {
  // One after the other: an attempt the user limit refuses must not use up the store's budget. Counted together, 30 parallel guesses could push the
  // store counter past 20 before one of the user's first five reached it, and refuse that one too.
  await enforceLimits(scope.exec, [{ key: `stepup:user:${scope.userId}`, rule: STEP_UP_ATTEMPT_LIMITS.user }]);
  await enforceLimits(scope.exec, [{ key: `stepup:store:${scope.storeId}`, rule: STEP_UP_ATTEMPT_LIMITS.store }]);
}

/** Give the slot back after a CORRECT code: a legitimate owner's successful verifications never lock them out. */
export async function refundStepUpAttempt(scope: SellerScope): Promise<void> {
  await refundHit(scope.exec, `stepup:user:${scope.userId}`, STEP_UP_ATTEMPT_LIMITS.user);
  await refundHit(scope.exec, `stepup:store:${scope.storeId}`, STEP_UP_ATTEMPT_LIMITS.store);
}

/** Issue a proof when this session verified a second-factor code within the window; the store owner only. */
export async function issueSellerStepUp(scope: SellerScope, b: SellerProofBinding): Promise<string> {
  if (scope.role !== "owner") throw new DomainError("forbidden", "Hanya pemilik toko yang bisa melakukan ini.");
  try {
    const rows = (await inStore(scope, ({ exec }) =>
      exec.execute(sql`select public.issue_store_step_up(${scope.storeId}::bigint, ${scope.userId}, ${sessionOf(scope)}, ${b.action}, 'store', ${b.subjectId}, ${SELLER_STEP_UP_WINDOW_SECONDS}::integer) as id`),
    )) as unknown as { id: string }[];
    return rows[0]!.id;
  } catch (err) {
    if (/reauth_required/.test(messageChain(err))) throw new DomainError("reauth_required", REAUTH);
    throw err;
  }
}

/** Consume inside the write's transaction. A wrong session, user, store, action or subject, a used or an expired proof all fail the same way. */
export async function consumeSellerStepUp(tx: Tx, scope: SellerScope, proofId: string, b: SellerProofBinding): Promise<void> {
  if (!UUID.test(proofId)) throw new DomainError("reauth_required", REAUTH);
  const rows = await tx
    .update(storeStepUpProof)
    .set({ consumedAt: sql`now()` as unknown as Date })
    .where(
      and(
        eq(storeStepUpProof.id, proofId),
        eq(storeStepUpProof.storeId, scope.storeId),
        eq(storeStepUpProof.userId, scope.userId),
        eq(storeStepUpProof.sessionId, sessionOf(scope)),
        eq(storeStepUpProof.actionKey, b.action),
        eq(storeStepUpProof.subjectKind, "store"),
        eq(storeStepUpProof.subjectId, b.subjectId),
        isNull(storeStepUpProof.consumedAt),
        gt(storeStepUpProof.expiresAt, sql`now()`),
      ),
    )
    .returning({ id: storeStepUpProof.id });
  if (rows.length === 0) throw new DomainError("reauth_required", REAUTH);
}
