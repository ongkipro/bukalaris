import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createLink } from "../src/affiliate/accounts.ts";
import { affiliate, affiliateCommission } from "../src/affiliate/schema-affiliate.ts";
import { accountDiagnostics, searchAccounts } from "../src/ops/accounts-governance-accounts.ts";
import { affiliateAccountDiagnostics, listAffiliateAccounts } from "../src/ops/accounts-governance-affiliate.ts";
import { maskEmail } from "../src/ops/accounts-governance.ts";
import { moveCase, openCase } from "../src/ops/accounts-governance-cases.ts";
import { requestBreakGlass, revealAccountField } from "../src/ops/accounts-governance-reveal.ts";
import { executeMfaReset, requestMfaReset, revokeUserSessions, setAffiliateSuspension, setIdentitySuspension, startSupportRecovery } from "../src/ops/accounts-governance-support.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { accountStatusEvent, supportAction } from "../src/ops/schema-governance.ts";
import { approvalRequest } from "../src/ops/schema-ops.ts";
import { auditLog, mailOutbox, membership, operatorGrant, session, twoFactor, user } from "../src/schema.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { admin, db, makeOperator, makeStore, platform } from "./helpers.ts";
import { buy, code as createCode, makeAffiliate, member, openStore, optIn, resetFixtures, type A } from "./t52-fixtures.ts";

// T-72 slice A (SA-11, SA-23, D-72): affiliate accounts in the Owner console. Every name, address and number is a synthetic test value.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string }; name?: string }) => e.code ?? e.cause?.code ?? e.name);
const READ = ["accounts.read", "affiliate.accounts.read", "cases.read", "cases.write"] as const;
const REVIEW = [...READ, "affiliate.accounts.review", "accounts.support"] as const;
const NAME = "Rina Kartika";
const key = () => `t72-${randomUUID()}`;

beforeEach(resetFixtures);

/** An affiliate with a known name, a verified e-mail, the phone 0812-9876-5432 (unless given) and `sessions` live sessions. */
async function affiliateAccount(phone = "081298765432", sessions = 1) {
  const a = await makeAffiliate({ name: NAME, phone });
  for (let i = 0; i < sessions; i++) await admin.insert(session).values({ id: randomUUID(), userId: a.userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) });
  const [u] = await admin.select({ email: user.email }).from(user).where(eq(user.id, a.userId));
  return { ...a, email: u!.email };
}
const caseAbout = (op: OperatorScope, a: A) => openCase(op, { subjectKind: "affiliate", subjectId: String(a.affiliateId), title: "laporan penyalahgunaan tautan", reason: "laporan dari toko" });
const suspension = (caseRef: unknown, suspend = true, idempotencyKey = key()) => ({ caseRef, reasonCode: "abuse_report", reason: "spam tautan di grup", idempotencyKey, suspend });
const statusOf = async (id: number) => (await admin.select({ s: affiliate.status, r: affiliate.statusReason }).from(affiliate).where(eq(affiliate.id, id)))[0]!;

describe("SA-23: affiliate hits in the account search", () => {
  it("an e-mail in any case, the phone in 08, 62 and +62 forms, and the user id reach the same masked record; nothing raw is in the result", async () => {
    const a = await affiliateAccount();
    const op = await makeOperator(READ);
    const variants = [a.email, a.email.toUpperCase(), "081298765432", "6281298765432", "+62 812-9876-5432", a.userId];
    for (const query of variants) {
      const { hits } = await searchAccounts(op, { query });
      expect(hits).toEqual([{ kind: "affiliate", id: String(a.affiliateId), maskedName: "R*** K***", maskedEmail: maskEmail(a.email), status: "active", memberships: 0 }]);
      const json = JSON.stringify(hits);
      for (const raw of [a.email, "Rina", "Kartika", "6281298765432", "81298765432"]) expect(json).not.toContain(raw);
    }
    // A phone query reads the protected contact phone: its access record says so.
    const classes = await admin.execute(sql`select field_class from personal_data_access_event where actor_user_id = ${op.userId} and target_kind = 'account_search' order by id`);
    expect(classes.map((r) => r.field_class)).toEqual(["email", "email", "phone", "phone", "phone", "email"]);
  });

  it("only an operator who also holds affiliate.accounts.read sees affiliate hits; a staff identity is never one", async () => {
    const a = await affiliateAccount();
    const sellerOnly = await makeOperator(["accounts.read"]);
    expect((await searchAccounts(sellerOnly, { query: a.email })).hits).toEqual([]);
    expect(await admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, sellerOnly.userId), eq(auditLog.action, "operator.denied")))).toEqual([]); // widening, not gating: nothing was refused
    const both = await makeOperator(READ);
    expect((await searchAccounts(both, { query: a.email })).hits).toHaveLength(1);
    const [stamp] = await admin.select({ at: operatorGrant.lastUsedAt }).from(operatorGrant).where(and(eq(operatorGrant.userId, both.userId), eq(operatorGrant.capability, "affiliate.accounts.read")));
    expect(stamp!.at).not.toBeNull(); // the access review (SA-39) sees the grant in use
    await admin.execute(sql`insert into platform_operator (user_id) values (${a.userId})`);
    expect((await searchAccounts(both, { query: a.email })).hits).toEqual([]);
    expect((await searchAccounts(both, { query: "081298765432" })).hits).toEqual([]);
  });
});

describe("SA-11: masked list and diagnostic view", () => {
  it("the list is masked, newest first, filters by status, pages by 50, leaves staff out and records a masked access", async () => {
    const op = await makeOperator(READ);
    const made: A[] = [];
    for (let i = 0; i < 51; i++) made.push(await makeAffiliate({ name: `Afiliasi ${i}` }));
    await admin.execute(sql`insert into platform_operator (user_id) values (${made[50]!.userId})`); // the newest is a staff identity
    await admin.execute(sql`update affiliate set status = 'suspended', status_reason = 'uji' where id = ${made[0]!.affiliateId}`);
    const first = await listAffiliateAccounts(op, {});
    expect(first.items).toHaveLength(50);
    expect(first.items[0]!.id).toBe(made[49]!.affiliateId);
    expect(first.items.some((r) => r.id === made[50]!.affiliateId)).toBe(false);
    expect(first.nextCursor).toBeNull(); // 51 accounts, one of them staff: exactly one page
    expect(JSON.stringify(first)).not.toMatch(/Afiliasi \d/);
    expect((await listAffiliateAccounts(op, { status: "suspended" })).items.map((r) => r.id)).toEqual([made[0]!.affiliateId]);
    const second = await listAffiliateAccounts(op, { cursor: String(made[1]!.affiliateId) });
    expect(second.items.map((r) => r.id)).toEqual([made[0]!.affiliateId]);
    await admin.execute(sql`delete from platform_operator where user_id = ${made[50]!.userId}`);
    expect((await listAffiliateAccounts(op, {})).nextCursor).toBe(made[1]!.affiliateId);
    const events = await admin.execute(sql`select access_level, target_kind from personal_data_access_event where actor_user_id = ${op.userId}`);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.access_level === "masked" && e.target_kind === "affiliate_list")).toBe(true);
    expect(await code(listAffiliateAccounts(await makeOperator(["accounts.read"]), {}))).toBe("forbidden");
  });

  it("the view is masked, lists the store memberships and the open cases about the account, and answers not-found for an unknown id, a malformed id and a staff identity", async () => {
    await makeAffiliate({ name: "Afiliasi lain" }); // the account's id then differs from its membership's id
    const a = await affiliateAccount("081298765432", 2);
    const s = await makeStore("toko-afiliasi");
    await openStore(s);
    await member(a, s);
    const op = await makeOperator(READ);
    const c = await caseAbout(op, a);
    const d = await affiliateAccountDiagnostics(op, String(a.affiliateId));
    // The membership count of a search hit and of a list row is the account's own.
    expect((await searchAccounts(op, { query: a.email })).hits).toEqual([expect.objectContaining({ id: String(a.affiliateId), memberships: 1 })]);
    expect((await listAffiliateAccounts(op, {})).items.find((r) => r.id === a.affiliateId)).toMatchObject({ memberships: 1 });
    const viewed = await admin.execute(sql`select access_level, field_class from personal_data_access_event where actor_user_id = ${op.userId} and target_kind = 'affiliate' and target_id = ${String(a.affiliateId)}`);
    expect([...viewed]).toEqual([{ access_level: "masked", field_class: "phone" }]);
    expect(d).toMatchObject({ id: a.affiliateId, userId: a.userId, maskedName: "R*** K***", maskedEmail: maskEmail(a.email), maskedPhone: "***5432", status: "active", identitySuspended: false, activeSessions: 2 });
    expect(d.memberships).toEqual([expect.objectContaining({ storeId: s.storeId, status: "active" })]);
    expect(d.openCases.map((x) => x.caseNumber)).toEqual([c.caseNumber]);
    expect(d.risk).toEqual({ clicks: 0, orders: 0, voided: 0, selfReferral: 0, refused: 0, nonNavigation: 0 });
    // Only this account's own counts, and only those of the last 30 days (T-214).
    const other = await affiliateAccount("081298765433");
    await admin.execute(sql`insert into affiliate_counter (day, kind, affiliate_id, n) values
      ((now() at time zone 'UTC')::date, 'click_captured', ${a.affiliateId}, 7), ((now() at time zone 'UTC')::date - 40, 'click_captured', ${a.affiliateId}, 90),
      ((now() at time zone 'UTC')::date, 'self_referral_suppressed', ${a.affiliateId}, 2), ((now() at time zone 'UTC')::date, 'click_captured', ${other.affiliateId}, 50)`);
    expect((await affiliateAccountDiagnostics(op, String(a.affiliateId))).risk).toMatchObject({ clicks: 7, selfReferral: 2 });
    const json = JSON.stringify(d);
    for (const raw of [a.email, "Rina", "Kartika", "6281298765432"]) expect(json).not.toContain(raw);
    for (const bad of ["999999", "1e3", "01", "-1", "abc", ""]) expect(await code(affiliateAccountDiagnostics(op, bad))).toBe("not_found");
    expect(await code(affiliateAccountDiagnostics(await makeOperator(["accounts.read"]), String(a.affiliateId)))).toBe("forbidden");
    await admin.execute(sql`insert into platform_operator (user_id) values (${a.userId})`);
    expect(await code(affiliateAccountDiagnostics(op, String(a.affiliateId)))).toBe("not_found");
    expect(await admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, op.userId), eq(auditLog.action, "operator.denied"), eq(auditLog.reason, "staff_target")))).toHaveLength(1);
  });

  it("SA-24 stays the seller team view: an affiliate-only user is not-found there and in its reveal; a team member who also holds an affiliate account is marked four-eyes", async () => {
    const a = await affiliateAccount();
    const op = await makeOperator([...READ, "accounts.reveal"]);
    const userCase = await openCase(op, { subjectKind: "user", subjectId: a.userId, title: "akun masuk", reason: "laporan dari toko" });
    const reveal = () => revealAccountField(op, "seller", a.userId, { field: "email", purposeCode: "support_case", caseRef: userCase.caseNumber, reason: "verifikasi pemilik akun" });
    expect(await code(accountDiagnostics(op, "affiliate", String(a.affiliateId)))).toBe("not_found");
    expect(await code(accountDiagnostics(op, "seller", a.userId))).toBe("not_found");
    expect(await code(reveal())).toBe("not_found");
    const team = await makeStore("toko-tim");
    await admin.insert(membership).values({ storeId: team.storeId, userId: a.userId, role: "staff" });
    expect(await accountDiagnostics(op, "seller", a.userId)).toMatchObject({ storeOwner: false, affiliateAccount: true });
    expect(await reveal()).toMatchObject({ field: "email", value: a.email });
  });
});

describe("SA-11: platform-wide suspension through a case", () => {
  it("needs an open case about this affiliate; writes one status event, one action row and the reason the affiliate reads; reinstating clears that reason", async () => {
    const a = await affiliateAccount();
    const other = await affiliateAccount("081211112222");
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    const otherCase = await caseAbout(op, other);
    const userCase = await openCase(op, { subjectKind: "user", subjectId: a.userId, title: "akun masuk", reason: "laporan dari toko" });
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(999_999)))).toBe("case_required");
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(otherCase.caseNumber)))).toBe("case_mismatch");
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(userCase.caseNumber)))).toBe("case_mismatch"); // a case about the user is not about the account
    expect(await code(setAffiliateSuspension(op, a.affiliateId, { ...suspension(c.caseNumber), reason: "x" }))).toBe("ZodError");
    const done = await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber));
    expect(done).toMatchObject({ outcome: "affiliate_suspended", replayed: false });
    expect(await statusOf(a.affiliateId)).toEqual({ s: "suspended", r: "spam tautan di grup" });
    const events = await admin.select().from(accountStatusEvent).where(eq(accountStatusEvent.subjectId, String(a.affiliateId)));
    expect(events).toEqual([expect.objectContaining({ subjectKind: "affiliate", fromStatus: "active", toStatus: "suspended", reasonCode: "abuse_report", actorUserId: op.userId, caseId: c.id })]);
    expect(await admin.select().from(supportAction).where(eq(supportAction.id, done.supportActionId))).toEqual([expect.objectContaining({ subjectKind: "affiliate", subjectId: String(a.affiliateId), actionKind: "suspend", status: "executed", resultCode: "suspended" })]);
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber)))).toBe("conflict"); // already suspended: nothing new written
    expect(await admin.select().from(accountStatusEvent).where(eq(accountStatusEvent.subjectId, String(a.affiliateId)))).toHaveLength(1);
    await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber, false));
    expect(await statusOf(a.affiliateId)).toEqual({ s: "active", r: null });
    expect(await statusOf(other.affiliateId)).toEqual({ s: "active", r: null });
    await moveCase(op, c.id, { from: "open", to: "in_progress", reason: "ditangani" });
    await moveCase(op, c.id, { from: "in_progress", to: "resolved", resolutionCode: "answered", reason: "selesai" });
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber)))).toBe("case_required"); // a resolved case authorises nothing
  });

  it("the reason the affiliate reads is scrubbed like the audit copy: no address or number of anyone", async () => {
    const a = await affiliateAccount();
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    await setAffiliateSuspension(op, a.affiliateId, { ...suspension(c.caseNumber), reason: "pembeli budi@contoh.test 0812-1111-2222 dirugikan" });
    expect((await statusOf(a.affiliateId)).r).toBe("pembeli [email] [digits] dirugikan");
    const [row] = await admin.select({ reason: auditLog.reason }).from(auditLog).where(and(eq(auditLog.actorUserId, op.userId), eq(auditLog.action, "affiliate.account.suspended")));
    expect(row!.reason).toBe("pembeli [email] [digits] dirugikan");
  });

  it("a replayed key returns the first outcome and acts once; a key reused for another action is a conflict", async () => {
    const a = await affiliateAccount();
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    const k = key();
    const first = await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber, true, k));
    const again = await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber, true, k));
    expect(again).toMatchObject({ supportActionId: first.supportActionId, outcome: "affiliate_suspended", replayed: true });
    expect(await admin.select().from(accountStatusEvent).where(eq(accountStatusEvent.subjectId, String(a.affiliateId)))).toHaveLength(1);
    expect(await code(revokeUserSessions(op, a.userId, { caseRef: c.caseNumber, reasonCode: "abuse_report", reason: "akhiri sesi afiliasi", idempotencyKey: k }))).toBe("idempotency_conflict");
  });

  it("two staff suspending at once: one suspension is written, the other is refused and leaves nothing", async () => {
    const a = await affiliateAccount();
    const [x, y] = [await makeOperator(REVIEW), await makeOperator(REVIEW)];
    const c = await caseAbout(x, a);
    const results = await Promise.allSettled([setAffiliateSuspension(x, a.affiliateId, suspension(c.caseNumber)), setAffiliateSuspension(y, a.affiliateId, suspension(c.caseNumber))]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason as { code: string }).code).toBe("conflict");
    expect(await admin.select().from(accountStatusEvent).where(eq(accountStatusEvent.subjectId, String(a.affiliateId)))).toHaveLength(1);
    expect(await admin.select().from(supportAction).where(eq(supportAction.subjectId, String(a.affiliateId)))).toHaveLength(1);
  });

  it("leaves the commissions already recorded untouched, and an order placed while suspended is not attributed", async () => {
    const s = await makeStore("toko-komisi", { price: 100_000, stock: 50 });
    await openStore(s, 1_000);
    await optIn(s);
    const a = await affiliateAccount();
    await member(a, s);
    await createCode(a, "RINAHEMAT");
    await buy(s, { code: "RINAHEMAT" });
    const before = await platform.select().from(affiliateCommission).where(eq(affiliateCommission.affiliateId, a.affiliateId));
    expect(before).toHaveLength(1);
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber));
    expect(await code(createLink(db, a.affiliateId, { storeId: s.storeId }))).toBe("not_active"); // the portal session can read, not create
    const during = await buy(s, { code: "RINAHEMAT" });
    expect(await platform.select().from(affiliateCommission).where(eq(affiliateCommission.affiliateId, a.affiliateId))).toEqual(before);
    expect(await admin.execute(sql`select 1 from affiliate_attribution where order_id = ${during.orderId}`)).toHaveLength(0);
    await setAffiliateSuspension(op, a.affiliateId, suspension(c.caseNumber, false));
    expect(await platform.select().from(affiliateCommission).where(eq(affiliateCommission.affiliateId, a.affiliateId))).toEqual(before);
  });
});

describe("SA-11: sign-in support actions on the affiliate's user", () => {
  it("a case about the affiliate authorises actions on its own user only; the recovery link goes to the address on file and never to the operator", async () => {
    const a = await affiliateAccount("081298765432", 3);
    const b = await affiliateAccount("081233334444");
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    const input = { caseRef: c.caseNumber, reasonCode: "abuse_report", reason: "akhiri sesi afiliasi" };
    expect(await code(revokeUserSessions(op, b.userId, { ...input, idempotencyKey: key() }))).toBe("case_mismatch");
    expect(await revokeUserSessions(op, a.userId, { ...input, idempotencyKey: key() })).toMatchObject({ outcome: "sessions_revoked", count: 3 });
    const queued = await startSupportRecovery(op, a.userId, { ...input, idempotencyKey: key() });
    expect(queued).toMatchObject({ outcome: "recovery_link_queued" });
    expect(JSON.stringify(queued)).not.toMatch(/support-recovery/);
    const mail = await admin.select().from(mailOutbox).where(eq(mailOutbox.toEmail, a.email));
    expect(mail.filter((m) => /\/account\/support-recovery\//.test(m.textBody))).toHaveLength(1);
  });

  it("only the sign-in actions accept a case about the affiliate; a store case authorises no affiliate action; a non-canonical case id names nobody", async () => {
    const a = await affiliateAccount();
    const shop = await makeStore("toko-program");
    await openStore(shop);
    await member(a, shop); // an affiliate membership of the store, not a team membership
    const team = await makeStore("toko-tim");
    await admin.insert(membership).values({ storeId: team.storeId, userId: a.userId, role: "staff" }); // a team member elsewhere: SA-24's reveal reaches the case check
    const op = await makeOperator([...REVIEW, "accounts.suspend", "accounts.reveal", "break_glass.approve"]);
    const c = await caseAbout(op, a);
    const body = (caseRef: unknown) => ({ caseRef, reasonCode: "abuse_report", reason: "laporan dari toko", idempotencyKey: key() });
    expect(await code(setIdentitySuspension(op, a.userId, { ...body(c.caseNumber), suspend: true }))).toBe("case_mismatch");
    expect(await code(revealAccountField(op, "seller", a.userId, { field: "email", purposeCode: "support_case", caseRef: c.caseNumber, reason: "verifikasi pemilik akun" }))).toBe("case_mismatch");
    expect(await code(requestBreakGlass(op, { userId: a.userId, caseRef: c.caseNumber, capabilities: ["accounts.reveal"], durationSeconds: 600, reason: "darurat verifikasi akun" }))).toBe("case_mismatch");
    const storeCase = await openCase(op, { subjectKind: "store", subjectId: String(shop.storeId), title: "laporan toko", reason: "laporan dari toko" });
    expect(await code(setAffiliateSuspension(op, a.affiliateId, suspension(storeCase.caseNumber)))).toBe("case_mismatch");
    expect(await code(revokeUserSessions(op, a.userId, body(storeCase.caseNumber)))).toBe("case_mismatch");
    const padded = await openCase(op, { subjectKind: "affiliate", subjectId: `0${a.affiliateId}`, title: "laporan penyalahgunaan", reason: "laporan dari toko" });
    expect(await code(revokeUserSessions(op, a.userId, body(padded.caseNumber)))).toBe("case_mismatch");
    expect(await revokeUserSessions(op, a.userId, body(c.caseNumber))).toMatchObject({ outcome: "sessions_revoked" });
  });

  it("two four-eyes requests with one key leave one approval request and one action; the second reports a replay", async () => {
    const a = await affiliateAccount();
    const op = await makeOperator(REVIEW);
    const c = await caseAbout(op, a);
    const body = { caseRef: c.caseNumber, reasonCode: "lost_device", reason: "perangkat TOTP hilang", idempotencyKey: key() };
    const [x, y] = await Promise.all([requestMfaReset(op, a.userId, body), requestMfaReset(op, a.userId, body)]);
    expect(y.supportActionId).toBe(x.supportActionId);
    expect(y.approvalRequestId).toBe(x.approvalRequestId);
    expect([x.replayed, y.replayed].sort()).toEqual([false, true]);
    expect(await admin.select().from(approvalRequest).where(eq(approvalRequest.targetId, a.userId))).toHaveLength(1);
  });

  it("an affiliate's second-factor reset is four-eyes in the service and in the database function", async () => {
    const a = await affiliateAccount();
    await admin.insert(twoFactor).values({ id: randomUUID(), secret: "SEED", backupCodes: "CODES", userId: a.userId });
    await admin.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, a.userId));
    const factors = async () => (await admin.select().from(twoFactor).where(eq(twoFactor.userId, a.userId))).length;
    const requester = await makeOperator(REVIEW);
    const approver = await makeOperator(["accounts.support"]);
    // The owner-side function refuses a direct reset of an affiliate without an executed approval.
    expect(await code(platform.execute(sql`select public.console_reset_user_mfa(${requester.userId}, ${a.userId}, 'accounts.support')`))).toBe("42501");
    expect(await factors()).toBe(1);
    const c = await caseAbout(requester, a);
    const asked = await requestMfaReset(requester, a.userId, { caseRef: c.caseNumber, reasonCode: "lost_device", reason: "perangkat TOTP hilang", idempotencyKey: key() });
    expect(asked).toMatchObject({ outcome: "mfa_reset_awaiting_approval", replayed: false });
    expect(await factors()).toBe(1);
    await decideApproval(approver, asked.approvalRequestId!, "approve");
    expect(await executeMfaReset(requester, asked.supportActionId)).toMatchObject({ outcome: "mfa_reset_done" });
    expect(await factors()).toBe(0);
  });
});
