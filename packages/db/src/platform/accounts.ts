import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { account, auditLog, mailOutbox, membership, platformOperator, session, store, storeInvitation, user } from "../schema.ts";
import { DomainError, requireCap, requireRead, type Role, type SellerScope } from "./scoped.ts";
import { resolveInvitationStore } from "./resolvers.ts";
import { inStore, withStore } from "./tenant.ts";
import { requireMailConfiguration, requireLocalMailMode } from "./mail-transport.ts";

// Account invitations and the durable Mailer boundary (PR-15, IAM-9, T-73).
// Sending commits intent only. The platform mail.deliver worker owns external I/O.
export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  oneTime?: { purpose: "invitation" | "recovery" | "buyer_proof" | "support_recovery"; expiresAt: Date };
  order?: { id: number; recipient: "buyer" | "seller" };
};
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export function dbMailer(exec: Executor): Mailer {
  requireMailConfiguration();
  return {
    async send(rawMail) {
      // Header safety before a real transport exists (wave 2 review): the subject can carry seller-controlled text, so line breaks
      // are folded into spaces; the recipient must be one plain address (no CR/LF, no list, no display name).
      if (!z.email().safeParse(rawMail.to).success || /[\r\n,;<>]/.test(rawMail.to)) throw new Error("mail recipient is not a single plain address");
      const mail = { ...rawMail, subject: rawMail.subject.replace(/[\r\n]+/g, " ").trim() };
      await exec.execute(sql`select public.mail_enqueue(${mail.to}, ${mail.subject}, ${mail.text}, ${mail.html ?? null}, ${mail.oneTime?.purpose ?? null}, ${mail.oneTime?.expiresAt.toISOString() ?? null}::timestamptz, ${mail.order?.id ?? null}::bigint, ${mail.order?.recipient ?? null})`);
    },
  };
}

/** Local-only viewer; exec must be the platform pool. No app role can read bodies. */
export async function listOutbox(exec: Executor, limit = 50) {
  requireLocalMailMode();
  return exec.select().from(mailOutbox).orderBy(desc(mailOutbox.id)).limit(limit);
}

// ---------------------------------------------------------------------------
// Invitations.
// ---------------------------------------------------------------------------
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Roles an inviter may assign (IAM-9: never outside the inviter's authority). */
const assignable: Record<Role, readonly Role[]> = { owner: ["owner", "staff"], staff: [] };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const email = z.string().trim().toLowerCase().email("Alamat email tidak valid.").max(254);
const inviteInput = z.strictObject({ email, role: z.enum(["owner", "staff"], { error: "Peran tidak valid." }) });

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";
const statusOf = (r: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): InvitationStatus =>
  r.acceptedAt ? "accepted" : r.revokedAt ? "revoked" : r.expiresAt <= now ? "expired" : "pending";

/** One live invitation per e-mail per store: a new invite supersedes the pending one. The token goes only into the e-mail. */
async function issueInvitation(tx: Executor, a: { storeId: number; email: string; role: Role; invitedBy: string }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  await tx
    .update(storeInvitation)
    .set({ revokedAt: new Date() })
    .where(and(eq(storeInvitation.storeId, a.storeId), eq(storeInvitation.email, a.email), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)));
  const [row] = await tx.insert(storeInvitation).values({ ...a, tokenHash: hashToken(token), expiresAt }).returning({ id: storeInvitation.id });
  await tx.insert(auditLog).values({ actorUserId: a.invitedBy, storeId: a.storeId, action: `invite.create:${row!.id}:${a.role}` });
  return { id: row!.id, token, expiresAt };
}
/** Two invitations made at once each miss the other's new row, so both links would work: they take turns per store, before any row is locked. */
const invitationTurn = (tx: Executor, storeId: number) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('bukalaris.invitation'), hashtext(${String(storeId)}))`);
const notMember = async (tx: Executor, storeId: number, email: string) => {
  const [existing] = await tx
    .select({ userId: membership.userId })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.storeId, storeId), sql`lower(${user.email}) = ${email}`));
  if (existing) throw new DomainError("already_member", "Email ini sudah menjadi anggota toko.");
};
const wib = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const invitationMail = (a: { to: string; role: Role; storeName: string; url: string; expiresAt: Date }): Mail => ({
  to: a.to,
  subject: `Undangan bergabung ke ${a.storeName} di Bukalaris`,
  oneTime: { purpose: "invitation", expiresAt: a.expiresAt },
  text: [
    `Kamu diundang menjadi ${a.role === "owner" ? "pemilik" : "staf"} toko ${a.storeName} di Bukalaris.`,
    `Terima undangan: ${a.url}`,
    `Tautan berlaku sampai ${wib.format(a.expiresAt)} WIB dan hanya dapat dipakai sekali.`,
  ].join("\n"),
});

/** `undelivered`: the mail bounced or was refused. `mailed`: the mail provider accepted it; false while nothing says so. */
export type OwnerInvitation = { state: "waiting" | "expired" | "undelivered"; bounced: boolean; mailed: boolean; expiresAt: Date; email: string };
/** T-188: the invitation a store without members is waiting for, or null when none is open. The caller checks the capability and masks the address. */
export async function openOwnerInvitation(exec: Executor, storeId: number, now = new Date()): Promise<OwnerInvitation | null> {
  const [r] = await exec
    .select({ email: storeInvitation.email, expiresAt: storeInvitation.expiresAt, delivery: mailOutbox.deliveryStatus })
    .from(storeInvitation)
    // The mail has no reference to its invitation; both are written in one transaction with the same address and the same end.
    .leftJoin(mailOutbox, and(eq(mailOutbox.oneTimePurpose, "invitation"), eq(mailOutbox.toEmail, storeInvitation.email), eq(mailOutbox.expiresAt, storeInvitation.expiresAt)))
    .where(and(eq(storeInvitation.storeId, storeId), eq(storeInvitation.role, "owner"), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)))
    .orderBy(desc(storeInvitation.id), desc(mailOutbox.id))
    .limit(1);
  if (!r) return null;
  const undelivered = r.delivery === "bounced" || r.delivery === "failed";
  return { state: undelivered ? "undelivered" : r.expiresAt <= now ? "expired" : "waiting", bounced: r.delivery === "bounced", mailed: r.delivery === "accepted", expiresAt: r.expiresAt, email: r.email };
}

/**
 * T-160: the platform invites the first owner of a store nobody belongs to yet. Public sign-up is closed, so this is how a new seller gets
 * an account. The caller holds `tenants.manage`, runs this in its own transaction (platform pool) and passes a mailer on that transaction.
 */
export async function inviteFirstOwner(tx: Executor, a: { storeId: number; storeName: string; email: string; operatorId: string }, acceptUrl: (token: string) => string): Promise<void> {
  const to = email.parse(a.email);
  // The invitation that counts is the last one sent, whoever it was sent to: an address typed wrong must not keep a way in.
  await tx.update(storeInvitation).set({ revokedAt: new Date() }).where(and(eq(storeInvitation.storeId, a.storeId), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)));
  // Read the members only after that update: it waits for an acceptance in progress on the same row, whose member is then visible here.
  const [member] = await tx.select({ userId: membership.userId }).from(membership).where(eq(membership.storeId, a.storeId)).limit(1);
  if (member) throw new DomainError("already_member", "Toko ini sudah punya anggota; pemiliknya yang mengundang anggota lain.");
  const inv = await issueInvitation(tx, { storeId: a.storeId, email: to, role: "owner", invitedBy: a.operatorId });
  await dbMailer(tx).send(invitationMail({ to, role: "owner", storeName: a.storeName, url: acceptUrl(inv.token), expiresAt: inv.expiresAt }));
}

/**
 * Invite an e-mail address to the scope's store. Returns the invitation id; the
 * token leaves the server only inside the e-mail sent through `mailer`.
 */
export async function createInvitation(
  scope: SellerScope,
  mailer: Mailer,
  raw: unknown,
  acceptUrl: (token: string) => string,
): Promise<number> {
  requireCap(scope, "members.manage");
  const input = inviteInput.parse(raw);
  if (!assignable[scope.role].includes(input.role)) throw new DomainError("forbidden", "Peran di luar wewenangmu.");

  const inv = await inStore(scope, async ({ exec: tx }) => {
    await invitationTurn(tx, scope.storeId);
    await notMember(tx, scope.storeId, input.email);
    return issueInvitation(tx, { storeId: scope.storeId, email: input.email, role: input.role, invitedBy: scope.userId });
  });
  await mailer.send(invitationMail({ to: input.email, role: input.role, storeName: scope.storeName, url: acceptUrl(inv.token), expiresAt: inv.expiresAt }));
  return inv.id;
}

/**
 * Send an open invitation again to the same address with the same role: a new link for seven more days, and the old one stops working. The row is locked
 * and closed in one transaction with the new mail, so of two clicks only the first sends.
 */
export async function resendInvitation(scope: SellerScope, invitationId: number, acceptUrl: (token: string) => string): Promise<number> {
  requireCap(scope, "members.manage");
  return inStore(scope, async ({ exec: tx, storeId }) => {
    await invitationTurn(tx, storeId);
    const [open] = await tx
      .select({ email: storeInvitation.email, role: storeInvitation.role })
      .from(storeInvitation)
      .where(and(eq(storeInvitation.id, invitationId), eq(storeInvitation.storeId, storeId), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)))
      .for("update");
    if (!open) throw new DomainError("not_found", "Undangan ini sudah diganti, dipakai, atau dibatalkan. Cek daftar terbarunya.");
    await notMember(tx, storeId, open.email);
    const inv = await issueInvitation(tx, { storeId, ...open, invitedBy: scope.userId });
    await dbMailer(tx).send(invitationMail({ to: open.email, role: open.role, storeName: scope.storeName, url: acceptUrl(inv.token), expiresAt: inv.expiresAt }));
    return inv.id;
  });
}

/** Where the mail of an invitation stands: `sent` = the mail provider accepted it, not that it was read. */
export type InvitationMail = "waiting" | "sent" | "failed";
/** Open invitations, expired ones included; `mail` is null once the mail's record is cleaned up. */
export async function listInvitations(scope: SellerScope) {
  requireRead(scope, "members.manage");
  return inStore(scope, async (scope) => {
    const rows = await scope.exec
      .select({ id: storeInvitation.id, email: storeInvitation.email, role: storeInvitation.role, expiresAt: storeInvitation.expiresAt, acceptedAt: storeInvitation.acceptedAt, revokedAt: storeInvitation.revokedAt, createdAt: storeInvitation.createdAt })
      .from(storeInvitation)
      .where(and(eq(storeInvitation.storeId, scope.storeId), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)))
      .orderBy(desc(storeInvitation.id));
    // The seller's role cannot read the mail queue; the function gives the state alone, for this store's invitations.
    const mails = (await scope.exec.execute(sql`select r_invitation_id, r_status from public.invitation_mail_status()`)) as unknown as { r_invitation_id: string; r_status: string }[];
    const mailOf = new Map<number, InvitationMail>(mails.map((m) => [Number(m.r_invitation_id), m.r_status === "accepted" ? "sent" : m.r_status === "pending" ? "waiting" : "failed"]));
    return rows.map((r) => ({ ...r, status: statusOf(r), mail: mailOf.get(r.id) ?? null }));
  });
}

export async function revokeInvitation(scope: SellerScope, invitationId: number): Promise<void> {
  requireCap(scope, "members.remove");
  await inStore(scope, async ({ exec: tx }) => {
    const [row] = await tx
      .update(storeInvitation)
      .set({ revokedAt: new Date() })
      .where(and(eq(storeInvitation.id, invitationId), eq(storeInvitation.storeId, scope.storeId), isNull(storeInvitation.acceptedAt), isNull(storeInvitation.revokedAt)))
      .returning({ id: storeInvitation.id });
    if (!row) throw new DomainError("not_found", "Undangan tidak ditemukan.");
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `invite.revoke:${invitationId}` });
  });
}

export type InvitationPreview =
  | { status: "invalid" }
  | { status: Exclude<InvitationStatus, "pending">; storeName: string }
  | { status: "pending"; email: string; role: Role; storeName: string; hasAccount: boolean };

/** Cross-store resolver (ADR-0005 §4): invitation token → the inviting store through `resolve_invitation_store` on the caller's own pool; only the id leaves it. */
const invitationStore = (exec: Executor, token: string) => resolveInvitationStore(exec, hashToken(token));

/** Public lookup for the accept page (token holder only; nothing else is revealed). */
export async function previewInvitation(exec: Executor, token: string): Promise<InvitationPreview> {
  const storeId = await invitationStore(exec, token);
  if (!storeId) return { status: "invalid" };
  return withStore(exec, storeId, async (tx) => {
    const [row] = await tx
      .select({ email: storeInvitation.email, role: storeInvitation.role, expiresAt: storeInvitation.expiresAt, acceptedAt: storeInvitation.acceptedAt, revokedAt: storeInvitation.revokedAt, storeName: store.name, storeStatus: store.status })
      .from(storeInvitation)
      .innerJoin(store, eq(store.id, storeInvitation.storeId))
      .where(eq(storeInvitation.tokenHash, hashToken(token)));
    if (!row) return { status: "invalid" } as const;
    const status = statusOf(row);
    if (status !== "pending") return { status, storeName: row.storeName };
    const [u] = await tx.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${row.email}`);
    return { status, email: row.email, role: row.role, storeName: row.storeName, hasAccount: !!u };
  });
}

export type Acceptor =
  | { kind: "existing"; userId: string }
  | { kind: "new"; name: string; passwordHash: string };
const newAccount = z.object({ name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(100) });

/**
 * Consume an invitation and grant membership in one transaction. For a new
 * account the user + credential rows are created in the same transaction, so a
 * concurrent second accept (row lock) or a failure leaves neither behind.
 */
export async function acceptInvitation(exec: Executor, token: string, acceptor: Acceptor) {
  const storeId = await invitationStore(exec, token);
  if (!storeId) throw new DomainError("invite_invalid", "Undangan tidak ditemukan.");
  return withStore(exec, storeId, async (tx) => {
    const [inv] = await tx.select().from(storeInvitation).where(eq(storeInvitation.tokenHash, hashToken(token))).for("update");
    if (!inv) throw new DomainError("invite_invalid", "Undangan tidak ditemukan.");
    const status = statusOf(inv);
    if (status === "accepted") throw new DomainError("invite_used", "Undangan ini sudah dipakai.");
    if (status === "revoked") throw new DomainError("invite_revoked", "Undangan ini sudah dibatalkan.");
    if (status === "expired") throw new DomainError("invite_expired", "Undangan ini sudah kedaluwarsa.");
    const [s] = await tx.select({ status: store.status, name: store.name }).from(store).where(eq(store.id, inv.storeId));
    if (s?.status !== "active") throw new DomainError("store_unavailable", "Toko sedang tidak aktif.");

    let userId: string;
    if (acceptor.kind === "existing") {
      const [u] = await tx.select({ id: user.id, email: user.email }).from(user).where(eq(user.id, acceptor.userId));
      if (!u || u.email.toLowerCase() !== inv.email) throw new DomainError("email_mismatch", "Undangan ini ditujukan ke email lain.");
      userId = u.id;
    } else {
      const { name } = newAccount.parse(acceptor);
      const [taken] = await tx.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${inv.email}`);
      if (taken) throw new DomainError("account_exists", "Akun dengan email ini sudah ada. Silakan masuk.");
      userId = randomUUID();
      // Same rows Better Auth's credential sign-up would create (see seed.ts).
      await tx.insert(user).values({ id: userId, email: inv.email, name, emailVerified: true });
      await tx.insert(account).values({ id: randomUUID(), accountId: userId, providerId: "credential", userId, password: acceptor.passwordHash });
    }
    const [member] = await tx.select({ userId: membership.userId }).from(membership).where(and(eq(membership.storeId, inv.storeId), eq(membership.userId, userId)));
    if (member) throw new DomainError("already_member", "Kamu sudah menjadi anggota toko ini.");
    // Before the insert: the owners the store already has are told, not the new one. Loaded on use, because notify.ts imports this module.
    if (inv.role === "owner") await (await import("../ops/jobs/notify.ts")).mailOwnerChange(tx, inv.storeId, s.name, `${inv.email} bergabung sebagai pemilik toko ${s.name} lewat undangan`);
    await tx.insert(membership).values({ storeId: inv.storeId, userId, role: inv.role });
    await tx.update(storeInvitation).set({ acceptedAt: new Date(), acceptedUserId: userId }).where(eq(storeInvitation.id, inv.id));
    await tx.insert(auditLog).values({ actorUserId: userId, storeId: inv.storeId, action: `invite.accept:${inv.id}:${inv.role}` });
    return { storeId: inv.storeId, userId, role: inv.role, email: inv.email };
  });
}

// ---------------------------------------------------------------------------
// Session lifecycle.
// ---------------------------------------------------------------------------
/**
 * Revoke every session of a user who no longer has any membership and is not an operator.
 * Returns the number revoked. `exec` must be the platform pool: the check spans every store.
 */
export async function revokeSessionsIfOrphaned(exec: Executor, userId: string): Promise<number> {
  const [m] = await exec.select({ storeId: membership.storeId }).from(membership).where(eq(membership.userId, userId)).limit(1);
  const [op] = await exec.select({ userId: platformOperator.userId }).from(platformOperator).where(eq(platformOperator.userId, userId));
  if (m || op) return 0;
  return (await exec.delete(session).where(eq(session.userId, userId)).returning({ id: session.id })).length;
}

/**
 * T-128 (D-60): end every session of a user except `keepSessionId`, expired rows included and with no row limit (Better Auth's
 * `listSessions` returns at most 100 rows). Returns the number ended.
 */
export async function endOtherSessions(exec: Executor, userId: string, keepSessionId: string): Promise<number> {
  return (await exec.delete(session).where(and(eq(session.userId, userId), ne(session.id, keepSessionId))).returning({ id: session.id })).length;
}

/**
 * C51: the sign-in surface of a session is the first part of its id (`<surface>.<random>`, written by the session id generator in
 * `apps/web/src/lib/auth.ts`), so a portal lists and ends only its own sign-ins without a column for it.
 */
export type OwnSignIns = { userId: string; surface: string; currentSessionId: string };
const onSurface = (o: OwnSignIns) => and(eq(session.userId, o.userId), sql`starts_with(${session.id}, ${`${o.surface}.`})`);

/** The user's live sign-ins on this surface, the one of this request first. Never selects the token. lazy: the 50 newest; ending "all others" has no limit. */
export async function listOwnSignIns(exec: Executor, o: OwnSignIns) {
  const rows = await exec
    .select({ id: session.id, createdAt: session.createdAt, userAgent: session.userAgent })
    .from(session)
    .where(and(eq(session.userId, o.userId), or(eq(session.id, o.currentSessionId), onSurface(o)), gt(session.expiresAt, new Date())))
    .orderBy(desc(sql`${session.id} = ${o.currentSessionId}`), desc(session.createdAt))
    .limit(50);
  return rows.map((r) => ({ ...r, current: r.id === o.currentSessionId }));
}

/**
 * End one other sign-in of the user on this surface (`only`), or all others; never the one of this request, another user's or another
 * surface's. The audit row is written with it. Platform pool only (an account-level audit row has no store). Returns the number ended.
 */
export async function endOwnSignIns(exec: Executor, o: OwnSignIns, only?: string): Promise<number> {
  return exec.transaction(async (tx) => {
    const ended = await tx
      .delete(session)
      .where(and(onSurface(o), ne(session.id, o.currentSessionId), only === undefined ? undefined : eq(session.id, only)))
      .returning({ id: session.id });
    if (ended.length > 0) await tx.insert(auditLog).values({ actorUserId: o.userId, action: only === undefined ? "session.end_others" : "session.end" });
    return ended.length;
  });
}

/** An ended sign-in keeps an IP address and a device: it goes this many days after it expired. */
export const EXPIRED_SESSION_DAYS = 30;
/**
 * S6, for `cleanup.ts` (platform pool): remove at most `limit` sign-ins, the longest expired first; the next run takes the rest. The delete checks the
 * end again, so a sign-in prolonged meanwhile stays. lazy: no index on `expires_at`; add one when reading the whole table each run is felt.
 */
export async function purgeExpiredSessions(exec: Executor, limit = 1000): Promise<number> {
  const old = lt(session.expiresAt, sql`now() - ${EXPIRED_SESSION_DAYS} * interval '1 day'`);
  const batch = exec.select({ id: session.id }).from(session).where(old).orderBy(session.expiresAt).limit(limit);
  return (await exec.delete(session).where(and(old, inArray(session.id, batch))).returning({ id: session.id })).length;
}

/** Live (unexpired) sessions of a user — used by tests to prove revocation. */
export async function countLiveSessions(exec: Executor, userId: string): Promise<number> {
  return (await exec.select({ id: session.id }).from(session).where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))).length;
}

// ── AU-05 MFA self-service (T-17) ─────────────────────────────────────────────────────

/** `RL-MFA-MANAGE`: second-factor attempts for regenerating backup codes or turning MFA off, per user; a success refunds its attempt. */
export const RL_MFA_MANAGE = { limit: 5, windowSec: 300 } as const;

/** `RL-MFA-VERIFY` (T-128): second-factor codes checked over HTTP on a signed-in session, per user from any address; a correct code refunds. */
export const RL_MFA_VERIFY = { limit: 5, windowSec: 300 } as const;

/** `RL-PASSWORD-CHANGE` (C51): tries at the current password when a signed-in user changes it, per user; a success refunds its attempt. */
export const RL_PASSWORD_CHANGE = { limit: 5, windowSec: 300 } as const;

/** `RL-SESSION-END` (C51): requests of a user to end own sign-ins. */
export const RL_SESSION_END = { limit: 30, windowSec: 300 } as const;

/**
 * Staff identity (any `platform_operator` row, also a deactivated one): its MFA is never switched off by the account itself (IAM-9, D-21);
 * the only path is the four-eyes staff MFA reset on SA-38. Platform pool only (the app role cannot read `platform_operator`).
 */
export async function hasStaffIdentity(exec: Executor, userId: string): Promise<boolean> {
  const [row] = await exec.select({ userId: platformOperator.userId }).from(platformOperator).where(eq(platformOperator.userId, userId)).limit(1);
  return !!row;
}
