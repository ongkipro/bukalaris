import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { normalizePhone } from "../buyer/normalize.ts";
import { pgCode, requireNonStaffTarget, requirePlatformCap } from "../ops/capabilities.ts";
import type { Mailer } from "../platform/accounts.ts";
import { hit } from "../platform/rate-limit.ts";
import { buyerFingerprint } from "../buyer/fingerprint.ts";
import { account, auditLog, user, verification } from "../schema.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
import { withAffiliate } from "../platform/tenant.ts";
import { normalizeAffiliateCode } from "./code.ts";
import { lockStoreEligibility } from "./referral.ts";
import { affiliate, affiliateCode, affiliateLink, affiliateMembership, AFFILIATE_STATUSES, AFFILIATE_SOURCE } from "./schema-affiliate.ts";
import { AFFILIATE_VERIFY_TTL_MS, RL_AFF_SIGNUP } from "./settings.ts";

// Platform affiliate identity (T-52 slice 1; IAM-13, ADR-0009 section 1 and 3): a separate account type, never a seller membership and never owned by a store.
// T-108 (ADR-0015 C-A3, D-38 C): an account is created only for a verified e-mail and is then active; earning needs an active membership of a store (membership.ts). The portal, its login and the review screens are T-54; these are the services they call. The state machine itself lives
// in the database (`affiliate_status_guard`), so no caller can skip a step.

export type AffiliateStatus = (typeof AFFILIATE_STATUSES)[number];

/**
 * Register an affiliate account for an authenticated affiliate-surface user. `exec` is the platform pool (the app role holds no INSERT on `affiliate`). The phone is the
 * canonical Indonesian mobile of the T-57 normalisation, kept protected: it is only ever compared server-side for the self-referral guard. C-A3 (D-38 C): only a
 * user whose e-mail is verified can register, and the account is `active` at once (no platform application step); the database refuses anything else.
 */
export async function registerAffiliate(exec: Executor, input: { userId: string; displayName: string; phone: string }): Promise<number> {
  const parsed = z.strictObject({ userId: z.string().min(1).max(128), displayName: z.string().trim().min(2).max(80), phone: z.string().max(40) }).parse(input);
  const phone = normalizePhone(parsed.phone);
  if (!phone) throw new DomainError("bad_phone", "Isi nomor HP/WhatsApp Indonesia yang valid.");
  const [u] = await exec.select({ verified: user.emailVerified }).from(user).where(eq(user.id, parsed.userId));
  if (!u?.verified) throw new DomainError("email_unverified", "Verifikasi alamat email Anda dulu sebelum mendaftar sebagai afiliasi.");
  try {
    const [row] = await exec.insert(affiliate).values({ userId: parsed.userId, displayName: parsed.displayName, contactPhone: phone, status: "active" }).returning({ id: affiliate.id });
    return row!.id;
  } catch (err) {
    if (pgCode(err) === "23505") throw new DomainError("conflict", "Akun ini sudah terdaftar sebagai afiliasi.");
    throw err;
  }
}

/**
 * Owner console review (`affiliate.accounts.review`, with a reason for every refusal, suspension and closure): approve, reject, suspend, reactivate or close. A suspended
 * account loses its links, codes and attribution at once (they are derived from this row), and nothing earned is touched. A staff identity is never a target.
 */
export async function reviewAffiliate(op: OperatorScope, input: { affiliateId: number; to: AffiliateStatus; reason?: string }): Promise<void> {
  await requirePlatformCap(op, "affiliate.accounts.review");
  const reason = input.reason?.trim() ?? "";
  if (["rejected", "suspended", "closed"].includes(input.to) && !reason) throw new DomainError("reason_required", "Isi alasan.");
  await op.exec.transaction(async (tx) => {
    const [row] = await tx.select({ userId: affiliate.userId, status: affiliate.status }).from(affiliate).where(eq(affiliate.id, input.affiliateId));
    if (!row) throw new DomainError("not_found", "Afiliasi tidak ditemukan.");
    await requireNonStaffTarget(tx, row.userId);
    if (input.to === "active") {
      // D-50: an account made active (approved or reactivated) can win an order that is between its attribution plan and record in any store
      // where it is a member; wait for those orders first, store by store in ascending order (the single-store writers cannot deadlock with it).
      const stores = await tx
        .selectDistinct({ storeId: affiliateMembership.storeId })
        .from(affiliateMembership)
        .where(eq(affiliateMembership.affiliateId, input.affiliateId))
        .orderBy(asc(affiliateMembership.storeId));
      // lazy: each wait is bounded by 5 s, so N stores can hold the orders of the stores already taken for up to N × 5 s; one statement under
      // statement_timeout if affiliates come to belong to many stores (D-50).
      for (const s of stores) await lockStoreEligibility(tx, s.storeId);
    }
    try {
      await tx.update(affiliate).set({ status: input.to, statusReason: reason || null, reviewedBy: op.userId, reviewedAt: new Date() }).where(eq(affiliate.id, input.affiliateId));
    } catch (err) {
      if (pgCode(err) === "23514") throw new DomainError("illegal_transition", `Status ${row.status} tidak dapat diubah ke ${input.to}.`);
      throw err;
    }
    await tx.insert(auditLog).values({ actorUserId: op.userId, action: `affiliate.account.${input.to}`, subjectKind: "affiliate", subjectId: String(input.affiliateId), reason: reason || null, actorCapability: "affiliate.accounts.review" });
  });
}

// ── The affiliate's own selectors. `affiliateId` comes from the verified affiliate session of the portal (T-54), never from a request field; every statement runs in that affiliate's
// row-level-security context, so another affiliate's links and codes do not exist for it. Only an active account may create (database trigger).

/** Create a link to a store's front page, or to one opted-in offer of that store. Returns the public token. */
export async function createLink(exec: Executor, affiliateId: number, input: { storeId: number; offerId?: number | null; expiresAt?: Date | null }): Promise<{ id: number; token: string }> {
  const token = randomBytes(12).toString("base64url");
  return withAffiliate(exec, affiliateId, async (tx) => {
    try {
      const [row] = await tx
        .insert(affiliateLink)
        .values({ affiliateId, token, storeId: input.storeId, offerId: input.offerId ?? null, source: AFFILIATE_SOURCE, expiresAt: input.expiresAt ?? null })
        .returning({ id: affiliateLink.id });
      return { id: row!.id, token };
    } catch (err) {
      if (pgCode(err) === "23503") throw new DomainError("not_found", "Toko atau produk tidak ditemukan.");
      if (pgCode(err) === "23514") throw new DomainError("not_active", "Akun afiliasi belum aktif.");
      throw err;
    }
  });
}

/** Create a typed code (upper-case letters and digits, 4 to 24; globally unique after normalisation). */
export async function createCode(exec: Executor, affiliateId: number, input: { code: string; expiresAt?: Date | null }): Promise<{ id: number; code: string }> {
  const code = normalizeAffiliateCode(input.code);
  if (!code) throw new DomainError("bad_code", "Kode 4–24 huruf atau angka.");
  return withAffiliate(exec, affiliateId, async (tx) => {
    try {
      const [row] = await tx.insert(affiliateCode).values({ affiliateId, code, expiresAt: input.expiresAt ?? null }).returning({ id: affiliateCode.id });
      return { id: row!.id, code };
    } catch (err) {
      if (pgCode(err) === "23505") throw new DomainError("code_taken", "Kode ini sudah dipakai. Pilih kode lain.");
      if (pgCode(err) === "23514") throw new DomainError("not_active", "Akun afiliasi belum aktif.");
      throw err;
    }
  });
}

export function revokeLink(exec: Executor, affiliateId: number, linkId: number): Promise<void> {
  return withAffiliate(exec, affiliateId, async (tx) => {
    const rows = await tx.update(affiliateLink).set({ status: "revoked", revokedAt: new Date() }).where(and(eq(affiliateLink.affiliateId, affiliateId), eq(affiliateLink.id, linkId), eq(affiliateLink.status, "active"))).returning({ id: affiliateLink.id });
    if (rows.length === 0) throw new DomainError("not_found", "Tautan tidak ditemukan.");
  });
}

export function revokeCode(exec: Executor, affiliateId: number, codeId: number): Promise<void> {
  return withAffiliate(exec, affiliateId, async (tx) => {
    const rows = await tx.update(affiliateCode).set({ status: "revoked", revokedAt: new Date() }).where(and(eq(affiliateCode.affiliateId, affiliateId), eq(affiliateCode.id, codeId), eq(affiliateCode.status, "active"))).returning({ id: affiliateCode.id });
    if (rows.length === 0) throw new DomainError("not_found", "Kode tidak ditemukan.");
  });
}

export function listOwnLinks(exec: Executor, affiliateId: number) {
  return withAffiliate(exec, affiliateId, (tx) => tx.select({ id: affiliateLink.id, token: affiliateLink.token, storeId: affiliateLink.storeId, offerId: affiliateLink.offerId, status: affiliateLink.status, expiresAt: affiliateLink.expiresAt }).from(affiliateLink).orderBy(asc(affiliateLink.id)));
}

export function listOwnCodes(exec: Executor, affiliateId: number) {
  return withAffiliate(exec, affiliateId, (tx) =>
    tx
      .select({ id: affiliateCode.id, code: affiliateCode.code, status: affiliateCode.status, expiresAt: affiliateCode.expiresAt, createdAt: affiliateCode.createdAt, revokedAt: affiliateCode.revokedAt })
      .from(affiliateCode)
      .orderBy(asc(affiliateCode.id)),
  );
}

// ── Affiliate portal identity context & self-signup (C-A3, AF-11, T-110). Runs on the platform pool only. ──────────────────────

export type AffiliateAccount = {
  id: number;
  userId: string;
  displayName: string;
  status: AffiliateStatus;
  statusReason: string | null;
  email: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date;
};

export type AffiliateContextResult =
  | { ok: true; affiliate: AffiliateAccount }
  | { ok: false; reason: "identity_suspended" | "not_affiliate" };

/** Resolve the authenticated affiliate account for `userId` (platform pool only). Never exposes `contactPhone`. */
export async function affiliateContext(exec: Executor, userId: string): Promise<AffiliateContextResult> {
  const [u] = await exec
    .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, twoFactorEnabled: user.twoFactorEnabled, suspendedAt: user.suspendedAt })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!u || u.suspendedAt !== null) return { ok: false, reason: "identity_suspended" };
  const [a] = await exec
    .select({ id: affiliate.id, displayName: affiliate.displayName, status: affiliate.status, statusReason: affiliate.statusReason, createdAt: affiliate.createdAt })
    .from(affiliate)
    .where(eq(affiliate.userId, u.id))
    .limit(1);
  if (!a) return { ok: false, reason: "not_affiliate" };
  return {
    ok: true,
    affiliate: {
      id: a.id,
      userId: u.id,
      displayName: a.displayName,
      status: a.status,
      statusReason: a.statusReason,
      email: u.email,
      emailVerified: u.emailVerified,
      twoFactorEnabled: u.twoFactorEnabled,
      createdAt: a.createdAt,
    },
  };
}

const VERIFY_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const verifyIdentifier = (token: string) => `affiliate-verify:${hashToken(token)}`;

const signupInput = z.strictObject({
  email: z.string().trim().toLowerCase().email("Alamat email tidak valid.").max(254),
  displayName: z.string().trim().min(2, "Nama tampilan minimal 2 karakter.").max(80),
  phone: z.string().max(40),
  clientIp: z.string().trim().min(1).max(128),
});

type PendingAffiliatePayload = {
  email?: string;
  displayName?: string;
  contactPhone?: string;
  passwordHash?: string;
};

/**
 * Start a one-time platform affiliate registration (AF-11, C-A3): runs on the app pool (`bukalaris_app`, which holds
 * `rate_limit`, `verification` and `user` privileges under the T-59 contract). Rate-limited by RL-AFF-SIGNUP
 * (hashed IP checked first so an exhausted IP cannot drain another email's budget, then hashed email). Never inserts
 * `user` or `account` before verification (prevents unverified sign-in, pre-account takeover and expired-token squatting)
 * and hashes the password lazily only after validation, rate limits and the existing-email check pass. Always returns
 * `{ outcome: "queued" }` for an existing email without modifying it.
 */
export async function startAffiliateSignup(
  appExec: Executor,
  mailer: Mailer,
  raw: z.input<typeof signupInput>,
  hashPasswordFn: () => Promise<string>,
  verifyUrl: (token: string) => string,
): Promise<{ outcome: "queued" }> {
  const input = signupInput.parse(raw);
  const phone = normalizePhone(input.phone);
  if (!phone) throw new DomainError("bad_phone", "Isi nomor HP/WhatsApp Indonesia yang valid.");

  const ipBudget = await hit(appExec, `aff-signup:ip:${input.clientIp}`, RL_AFF_SIGNUP.ip); // stored as a keyed fingerprint (T-132)
  if (ipBudget.count > RL_AFF_SIGNUP.ip.limit) {
    throw new DomainError("rate_limited", "Terlalu banyak percobaan pendaftaran. Coba lagi nanti.");
  }
  const emailBudget = await hit(appExec, `aff-signup:email:${buyerFingerprint("rate.aff_signup_email", "email", input.email)}`, RL_AFF_SIGNUP.email);
  if (emailBudget.count > RL_AFF_SIGNUP.email.limit) {
    throw new DomainError("rate_limited", "Terlalu banyak percobaan pendaftaran. Coba lagi nanti.");
  }

  const [existing] = await appExec
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${input.email}`)
    .limit(1);
  if (existing) {
    // Never reveal existence and never overwrite an existing seller, operator or affiliate identity.
    return { outcome: "queued" };
  }

  const passwordHash = await hashPasswordFn();
  if (!passwordHash) throw new DomainError("invalid", "Kata sandi tidak valid.");

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + AFFILIATE_VERIFY_TTL_MS);
  await appExec.insert(verification).values({
    id: randomUUID(),
    identifier: verifyIdentifier(token),
    value: JSON.stringify({ email: input.email, displayName: input.displayName, contactPhone: phone, passwordHash }),
    expiresAt,
  });

  await mailer.send({
    to: input.email,
    subject: "Verifikasi akun afiliasi Bukalaris",
    oneTime: { purpose: "invitation", expiresAt },
    text: [
      `Halo ${input.displayName},`,
      "Buka tautan berikut untuk memverifikasi alamat email dan mengaktifkan akun afiliasi Anda di Bukalaris (berlaku 24 jam, sekali pakai):",
      verifyUrl(token),
      "Setelah aktif, Anda dapat masuk ke portal afiliasi dan mengajukan bergabung ke toko yang membuka program afiliasi.",
      "Komisi afiliasi merupakan kewajiban dan dibayarkan langsung oleh penjual toko; Bukalaris tidak memegang, menjamin, atau menalangi komisi.",
      "Abaikan email ini jika Anda tidak mendaftar.",
    ].join("\n"),
  });
  return { outcome: "queued" };
}

export type AffiliateVerificationPreview =
  | { status: "valid"; displayName: string; email: string }
  | { status: "expired" | "invalid" };

/** Read-only check for the verification page (GET never mutates or consumes the token; runs on the app pool). */
export async function previewAffiliateVerification(appExec: Executor, token: string): Promise<AffiliateVerificationPreview> {
  if (!VERIFY_TOKEN_RE.test(token)) return { status: "invalid" };
  const [row] = await appExec.select().from(verification).where(eq(verification.identifier, verifyIdentifier(token))).limit(1);
  if (!row) return { status: "invalid" };
  if (row.expiresAt <= new Date()) return { status: "expired" };
  let payload: PendingAffiliatePayload;
  try {
    payload = JSON.parse(row.value) as PendingAffiliatePayload;
  } catch {
    return { status: "invalid" };
  }
  if (!payload.email || !payload.displayName || !payload.contactPhone || !payload.passwordHash) return { status: "invalid" };
  const [existing] = await appExec
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${payload.email}`)
    .limit(1);
  if (existing) return { status: "invalid" };
  return { status: "valid", displayName: payload.displayName, email: payload.email };
}

/**
 * Consume the single-use verification token on `appExec` (`bukalaris_app`), create the verified `user` + credential
 * `account`, then register the active `affiliate` profile and store-less audit record on `platformExec`
 * (`bukalaris_platform`), keeping every write inside its T-59 role boundary.
 */
export async function completeAffiliateVerification(
  appExec: Executor,
  platformExec: Executor,
  token: string,
): Promise<{ ok: true; email: string; affiliateId: number } | { ok: false; code: "invalid" | "expired" }> {
  if (!VERIFY_TOKEN_RE.test(token)) return { ok: false, code: "invalid" };

  type Provisioned =
    | { ok: true; userId: string; email: string; displayName: string; contactPhone: string }
    | { ok: false; code: "invalid" | "expired" };

  const provisioned: Provisioned = await appExec.transaction(async (tx) => {
    const [row] = await tx.select().from(verification).where(eq(verification.identifier, verifyIdentifier(token))).for("update");
    if (!row) return { ok: false, code: "invalid" } as const;
    await tx.delete(verification).where(eq(verification.id, row.id));
    if (row.expiresAt <= new Date()) return { ok: false, code: "expired" } as const;

    let payload: PendingAffiliatePayload;
    try {
      payload = JSON.parse(row.value) as PendingAffiliatePayload;
    } catch {
      return { ok: false, code: "invalid" } as const;
    }
    if (!payload.email || !payload.displayName || !payload.contactPhone || !payload.passwordHash) {
      return { ok: false, code: "invalid" } as const;
    }

    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = ${payload.email}`)
      .limit(1);
    if (existing) return { ok: false, code: "invalid" } as const;

    const userId = randomUUID();
    const email = payload.email, displayName = payload.displayName, passwordHash = payload.passwordHash; // checked above; a closure loses the narrowing
    // A verification that loses the race for its e-mail (the other one committed after the check above) is refused by the unique index.
    // The inserts run in a savepoint: postgres.js rejects a whole transaction with any query error raised in it, even one the code
    // catches, so only a savepoint lets this transaction commit the spent token and answer `invalid` (T-110 follow-up).
    const created = await tx
      .transaction(async (sp) => {
        await sp.insert(user).values({ id: userId, email, name: displayName, emailVerified: true });
        await sp.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: passwordHash });
      })
      .then(
        () => true,
        (err: unknown) => {
          if (pgCode(err) === "23505") return false;
          throw err;
        },
      );
    if (!created) return { ok: false, code: "invalid" } as const;
    return { ok: true, userId, email: payload.email, displayName: payload.displayName, contactPhone: payload.contactPhone } as const;
  });

  if (!provisioned.ok) return provisioned;

  try {
    const affiliateId = await platformExec.transaction(async (tx) => {
      const id = await registerAffiliate(tx, {
        userId: provisioned.userId,
        displayName: provisioned.displayName,
        phone: provisioned.contactPhone,
      });
      await tx.insert(auditLog).values({
        actorUserId: provisioned.userId,
        action: "affiliate.signup.verified",
        subjectKind: "affiliate",
        subjectId: String(id),
      });
      return id;
    });
    return { ok: true, email: provisioned.email, affiliateId };
  } catch (err) {
    // Best-effort cleanup of the newly created credential user so a failed affiliate insert never leaves an orphan identity.
    await appExec.delete(user).where(eq(user.id, provisioned.userId)).catch(() => {});
    throw err;
  }
}
