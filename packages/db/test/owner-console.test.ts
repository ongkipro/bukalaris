import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { linkConversion, ownCommissionDays, ownCommissionLedger, sumCommissions } from "../src/affiliate/ledger.ts";
import { ownAffiliateOverview, recordAffiliateCorrection, sellerAffiliateStatement } from "../src/affiliate/payments.ts";
import { affiliateCommission } from "../src/affiliate/schema-affiliate.ts";
import { affiliateAccountDiagnostics } from "../src/ops/accounts-governance-affiliate.ts";
import { openCase } from "../src/ops/accounts-governance-cases.ts";
import { activateBreakGlass, breakGlassRequests, breakGlassStarts, listBreakGlass, requestBreakGlass } from "../src/ops/accounts-governance-reveal.ts";
import { accessReviewList, grantStaffCapability, reviewGrants, revokeStaffCapabilities, runApprovedGrant, staffGrantRequests } from "../src/ops/accounts-governance-staff.ts";
import { decideApproval, requestApproval } from "../src/ops/capabilities-approvals.ts";
import { grantPayload } from "../src/ops/capabilities-grants.ts";
import { requeueDeadGroup } from "../src/ops/jobs/manage.ts";
import { deadLetters } from "../src/ops/jobs/observability.ts";
import { accessReviewDecision } from "../src/ops/schema-governance.ts";
import { approvalRequest, breakGlassGrant, operatorGrant, operatorGrantEvent } from "../src/ops/schema-ops.ts";
import { recordSellerTermsReview } from "../src/platform/terms.ts";
import { auditLog, job } from "../src/schema.ts";
import { mengantarLiveSetting, recordMengantarSandboxPass, requestMengantarProductionOn, runApprovedMengantarProduction } from "../src/shipping/live-setting.ts";
import { requestMarginRule, requestShippingSettings, runApprovedMargin, runApprovedShippingSettings, shippingPolicyOverview, shippingRequests } from "../src/shipping/policy.ts";
import { getMarginRule } from "../src/shipping/shipping.ts";
import { admin, db, DEFAULT_OPERATOR_CAPABILITIES, makeOperator, makeStore, platform } from "./helpers.ts";
import { buy, code as createCode, makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

// The steps of the Owner console that run by their subject instead of a typed number, and the figures both sides of a commission read.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string }; name?: string }) => e.code ?? e.cause?.code ?? e.name);
const audits = async (actor: string, action: string) => admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, actor), eq(auditLog.action, action))).orderBy(auditLog.id);
const statusOf = async (id: number) => (await admin.select({ s: approvalRequest.status }).from(approvalRequest).where(eq(approvalRequest.id, id)))[0]!.s;

beforeEach(async () => {
  vi.unstubAllEnvs();
  await resetFixtures();
  await admin.execute(sql`truncate support_case, support_action, access_review_decision, approval_request, operator_grant_event, break_glass_grant restart identity cascade`);
});

describe("C-16: shipping changes run by their subject", () => {
  it("a margin runs only as approved, by the one who asked, after a second person, once and with its audit row", async () => {
    const [asker, second] = [await makeOperator(["shipping.manage"]), await makeOperator(["shipping.manage"])];
    const before = await getMarginRule(db);
    const rule = { fixedIdr: before.fixedIdr + 600, percentBps: 0, roundTo: 500 };
    const { approvalId } = await requestMarginRule(asker, rule);
    expect((await shippingRequests(asker)).margin).toMatchObject({ id: approvalId, step: "waiting", stale: false, asked: rule });
    expect(await code(runApprovedMargin(asker, approvalId))).toBe("approval_invalid"); // nobody approved it
    expect(await code(decideApproval(asker, approvalId, "approve"))).toBe("self_approval");
    await decideApproval(second, approvalId, "approve");
    expect((await shippingRequests(second)).margin?.step).toBe("others");
    expect(await code(runApprovedMargin(second, approvalId))).toBe("approval_invalid"); // only the one who asked
    expect(await code(runApprovedMargin(await makeOperator(["dashboard.read"]), approvalId))).toBe("forbidden");
    expect(await getMarginRule(db)).toMatchObject({ fixedIdr: before.fixedIdr });
    await runApprovedMargin(asker, approvalId);
    expect(await getMarginRule(db)).toMatchObject(rule);
    expect(await statusOf(approvalId)).toBe("executed");
    expect(await audits(asker.userId, "shipping.margin.update")).toHaveLength(1);
    expect(await code(runApprovedMargin(asker, approvalId))).toBe("approval_invalid"); // once
    expect((await shippingRequests(asker)).margin).toBeNull();
  });

  it("discount and route run as approved; an approval for the margin does not run them", async () => {
    const [asker, second] = [await makeOperator(["shipping.manage"]), await makeOperator(["shipping.manage"])];
    const { settings } = await shippingPolicyOverview(asker);
    const asked = { revision: settings.revision, preferPartner: false, discountIdr: 750, discountBps: 0 };
    const { approvalId } = await requestShippingSettings(asker, { ...asked, reason: "diskon pembukaan" });
    const margin = await requestMarginRule(asker, { fixedIdr: 2_000, percentBps: 0, roundTo: 500 });
    for (const id of [approvalId, margin.approvalId]) await decideApproval(second, id, "approve");
    expect(await code(runApprovedShippingSettings(asker, margin.approvalId))).toBe("approval_invalid");
    expect(await code(runApprovedMargin(asker, approvalId))).toBe("approval_invalid");
    await runApprovedShippingSettings(asker, approvalId);
    expect((await shippingPolicyOverview(asker)).settings).toMatchObject({ discountIdr: 750, revision: settings.revision + 1 });
    expect((await audits(asker.userId, "shipping.settings"))[0]?.reason).toBe("diskon pembukaan");
  });

  it("production calls to Mengantar open only by the approved request of the one who asked", async () => {
    vi.stubEnv("MENGANTAR_PRODUCTION_ORIGIN", "https://api.example.test");
    const caps = [...DEFAULT_OPERATOR_CAPABILITIES, "providers.manage", "settings.manage"] as const;
    const [asker, second] = [await makeOperator(caps), await makeOperator(caps)];
    await recordSellerTermsReview(asker, { version: 1, adviserName: "Penasihat Uji", reviewedOn: "2026-11-23", note: "Syarat penjual ditinjau sebelum uji" });
    await recordMengantarSandboxPass(asker, { revision: (await mengantarLiveSetting(asker)).revision, note: "uji sandbox lolos, catatan di laporan" });
    const { approvalId } = await requestMengantarProductionOn(asker, { revision: (await mengantarLiveSetting(asker)).revision, reason: "Pilot dimulai" });
    expect(await code(runApprovedMengantarProduction(asker, approvalId))).toBe("approval_invalid");
    await decideApproval(second, approvalId, "approve");
    expect(await code(runApprovedMengantarProduction(second, approvalId))).toBe("approval_invalid");
    expect((await mengantarLiveSetting(asker)).productionEnabled).toBe(false);
    await runApprovedMengantarProduction(asker, approvalId);
    expect((await mengantarLiveSetting(asker)).productionEnabled).toBe(true);
    expect(await audits(asker.userId, "provider.production.on")).toHaveLength(1);
  });
});

it("C-17: forty equal failures are one group, and running it again leaves one audit row per job", async () => {
  const { storeId } = await makeStore("toko-a");
  await platform.insert(job).values(Array.from({ length: 40 }, (_, i) => ({ kind: "payment.verify", key: `sama-${i}`, storeId, status: "dead" as const, lastError: "penyedia tidak menjawab" })));
  const { groups } = await deadLetters(platform, {});
  expect(groups).toHaveLength(1);
  expect(groups[0]).toMatchObject({ count: 40, requeueable: true });
  // Found by its number, a job stands alone: the page then runs that job, not the forty.
  const one = groups[0]!.jobs[0]!.id;
  const alone = (await deadLetters(platform, { q: String(one) })).groups;
  expect(alone.map((g) => [g.count, g.jobs.map((j) => j.id)])).toEqual([[1, [one]]]);
  const op = await makeOperator(["ops.jobs.manage"]);
  expect(await code(requeueDeadGroup(await makeOperator(["ops.read"]), { key: groups[0]!.key, reason: "penyedia pulih" }))).toBe("forbidden");
  expect(await requeueDeadGroup(op, { key: groups[0]!.key, reason: "penyedia pulih" })).toBe(40);
  expect((await deadLetters(platform, {})).groups).toHaveLength(0);
  const rows = await admin.select({ action: auditLog.action, reason: auditLog.reason }).from(auditLog).where(eq(auditLog.actorUserId, op.userId));
  expect(rows).toHaveLength(40);
  expect(rows.every((r) => r.reason?.includes("penyedia pulih"))).toBe(true);
});

const expireLater = (userId: string, capability: string) => admin.update(operatorGrant).set({ expiresAt: new Date(Date.now() + 3_600_000) }).where(and(eq(operatorGrant.userId, userId), eq(operatorGrant.capability, capability as never)));
const held = async (userId: string) => (await admin.select({ c: operatorGrant.capability }).from(operatorGrant).where(eq(operatorGrant.userId, userId))).map((g) => g.c).sort();

describe("C-24: several permissions of one staff member at once", () => {
  it("ticked permissions are withdrawn one by one, each with its own audit row and event; a refused one is named; the last holder of staff.manage stays", async () => {
    const boss = await makeOperator(["staff.manage"]);
    await expireLater(boss.userId, "staff.manage"); // a borrowed permission: the target is the last standing holder
    const target = await makeOperator(["staff.manage", "tenants.read", "logs.read"]);
    const out = await revokeStaffCapabilities(boss, { userId: target.userId, capabilities: ["tenants.read", "staff.manage", "logs.read"], reason: "pindah bagian" });
    expect(out.done).toEqual(["logs.read", "tenants.read"]);
    expect(out.refused).toEqual([{ capability: "staff.manage", message: expect.stringContaining("staff.manage") }]);
    expect(await held(target.userId)).toEqual(["staff.manage"]);
    expect((await audits(boss.userId, "revoke")).map((r) => [r.subjectId, r.reason])).toEqual([[target.userId, "logs.read: pindah bagian"], [target.userId, "tenants.read: pindah bagian"]]);
    const events = await admin.select({ c: operatorGrantEvent.capability, r: operatorGrantEvent.reason }).from(operatorGrantEvent).where(and(eq(operatorGrantEvent.operatorUserId, target.userId), eq(operatorGrantEvent.action, "revoke")));
    expect(events.map((e) => e.c).sort()).toEqual(["logs.read", "tenants.read"]);
    expect(await code(revokeStaffCapabilities(boss, { userId: boss.userId, capabilities: ["staff.manage"], reason: "coba sendiri" }))).toBe("self_change");
    expect(await code(revokeStaffCapabilities(await makeOperator(["staff.read"]), { userId: target.userId, capabilities: ["staff.manage"], reason: "tanpa izin" }))).toBe("forbidden");
    expect(await code(revokeStaffCapabilities(boss, { userId: target.userId, capabilities: [], reason: "tidak ada" }))).not.toBe("ok");
  });

  it("a reason of the full 500 characters is accepted, withdrawn and reviewed alike, and the audit still names the permission", async () => {
    const boss = await makeOperator(["staff.manage", "access.review"]);
    const target = await makeOperator(["tenants.read", "logs.read", "audit.read"]);
    const reason = "x".repeat(500);
    expect(await revokeStaffCapabilities(boss, { userId: target.userId, capabilities: ["tenants.read"], reason })).toEqual({ done: ["tenants.read"], refused: [] });
    expect(await reviewGrants(boss, { operatorUserId: target.userId, capabilities: ["logs.read"], decision: "confirmed", reason })).toEqual({ done: ["logs.read"], refused: [] });
    expect(await reviewGrants(boss, { operatorUserId: target.userId, capabilities: ["audit.read"], decision: "revoked", reason })).toEqual({ done: ["audit.read"], refused: [] });
    expect((await audits(boss.userId, "revoke"))[0]!.reason).toMatch(/^tenants\.read: x+$/);
    expect(await held(target.userId)).toEqual(["logs.read"]);
  });

  it("a sensitive permission is given only as approved, by the one who asked, after a second person", async () => {
    const [boss, second] = [await makeOperator(["staff.manage"]), await makeOperator(["staff.manage"])];
    const target = await makeOperator(["tenants.read"]);
    expect(await code(grantStaffCapability(boss, { userId: target.userId, capability: "billing.manage", reason: "ikut penagihan" }))).toBe("approval_required");
    const { id } = await requestApproval(boss, { actionKey: "grant.sensitive", targetKind: "operator", targetId: target.userId, payload: grantPayload({ userId: target.userId, capability: "billing.manage" }), reason: "ikut penagihan" });
    expect(await staffGrantRequests(boss, target.userId)).toEqual([{ id, step: "waiting", status: "pending", reason: "ikut penagihan", capability: "billing.manage", until: null }]);
    expect(await code(runApprovedGrant(boss, target.userId, id))).toBe("approval_invalid");
    await decideApproval(second, id, "approve");
    expect(await code(runApprovedGrant(second, target.userId, id))).toBe("approval_invalid"); // only the one who asked
    const other = await makeOperator(["logs.read"]);
    expect(await code(runApprovedGrant(boss, other.userId, id))).toBe("approval_invalid"); // approved for somebody else
    expect(await held(target.userId)).toEqual(["tenants.read"]);
    await runApprovedGrant(boss, target.userId, id);
    expect(await held(target.userId)).toEqual(["billing.manage", "tenants.read"]);
    expect(await code(runApprovedGrant(boss, target.userId, id))).toBe("approval_invalid"); // once
    expect(await staffGrantRequests(boss, target.userId)).toEqual([]);
  });
});

it("C-25: reviewing the ticks writes one decision and one audit row each; a refused one is named; nobody reviews themselves", async () => {
  const reviewer = await makeOperator(["access.review", "staff.manage"]);
  await expireLater(reviewer.userId, "staff.manage");
  const target = await makeOperator(["staff.manage", "tenants.read", "logs.read", "audit.read"]);
  const decided = () => admin.select({ c: accessReviewDecision.capability, d: accessReviewDecision.decision, by: accessReviewDecision.reviewerUserId }).from(accessReviewDecision).orderBy(accessReviewDecision.id);
  const kept = await reviewGrants(reviewer, { operatorUserId: target.userId, capabilities: ["tenants.read", "logs.read"], decision: "confirmed", reason: "masih dipakai" });
  expect(kept).toEqual({ done: ["logs.read", "tenants.read"], refused: [] });
  expect(await decided()).toEqual(["logs.read", "tenants.read"].map((c) => ({ c, d: "confirmed", by: reviewer.userId })));
  expect((await audits(reviewer.userId, "access_review.confirmed")).map((r) => r.reason)).toEqual(["logs.read: masih dipakai", "tenants.read: masih dipakai"]);
  const cut = await reviewGrants(reviewer, { operatorUserId: target.userId, capabilities: ["audit.read", "staff.manage"], decision: "revoked", reason: "tidak dipakai" });
  expect(cut.done).toEqual(["audit.read"]);
  expect(cut.refused.map((r) => r.capability)).toEqual(["staff.manage"]);
  expect(await decided()).toHaveLength(3); // the refused one left no decision
  expect(await audits(reviewer.userId, "access_review.revoked")).toHaveLength(1);
  expect((await accessReviewList(reviewer)).filter((r) => r.operatorUserId === target.userId).map((r) => r.capability)).toEqual(["logs.read", "staff.manage", "tenants.read"]);
  expect(await code(reviewGrants(reviewer, { operatorUserId: reviewer.userId, capabilities: ["access.review"], decision: "confirmed", reason: "punya sendiri" }))).toBe("self_change");
  expect(await code(reviewGrants(await makeOperator(["access.review"]), { operatorUserId: target.userId, capabilities: ["logs.read"], decision: "revoked", reason: "tanpa izin cabut" }))).toBe("forbidden");
});

it("C-26: emergency access starts from an offered case and only after a second person; its time limit and audit row are the approved ones", async () => {
  const store = await makeStore("toko-darurat");
  const caps = ["break_glass.approve", "cases.read", "cases.write", "accounts.read"] as const;
  const [asker, second] = [await makeOperator(caps), await makeOperator(caps)];
  expect(await breakGlassStarts(asker)).toEqual({ starts: [], from: null });
  const c = await openCase(asker, { subjectKind: "user", subjectId: store.ownerId, title: "akun terkunci", reason: "pemilik tidak bisa masuk" });
  const { starts, from } = await breakGlassStarts(asker, { userId: store.ownerId, caseNumber: c.caseNumber });
  expect(starts).toEqual([{ caseNumber: c.caseNumber, userId: store.ownerId, name: expect.stringContaining("*") }]);
  expect(from).toEqual(starts[0]);
  expect((await breakGlassStarts(asker, { userId: second.userId, caseNumber: c.caseNumber })).from).toBeNull(); // staff are never a target
  const { approvalId } = await requestBreakGlass(asker, { userId: starts[0]!.userId, caseRef: starts[0]!.caseNumber, capabilities: ["accounts.reveal"], durationSeconds: 900, reason: "membantu pemilik masuk lagi" });
  expect(await breakGlassRequests(asker)).toMatchObject([{ id: approvalId, step: "waiting", caseNumber: c.caseNumber, durationSeconds: 900 }]);
  expect(await code(activateBreakGlass(asker, approvalId))).toBe("approval_invalid");
  await decideApproval(second, approvalId, "approve");
  expect((await breakGlassRequests(second))[0]?.step).toBe("others");
  expect(await code(activateBreakGlass(second, approvalId))).toBe("approval_invalid"); // only the one who asked
  expect(await admin.select().from(breakGlassGrant)).toHaveLength(0);
  const g = await activateBreakGlass(asker, approvalId);
  expect(g.expiresAt.getTime() - g.startsAt.getTime()).toBe(900_000);
  expect(await audits(asker.userId, "break_glass.request")).toHaveLength(1);
  expect((await listBreakGlass(asker)).grants[0]).toMatchObject({ caseId: c.caseNumber, state: "active", targetName: expect.stringContaining("*") });
  expect(await breakGlassRequests(asker)).toEqual([]);
  expect(await code(breakGlassStarts(await makeOperator(["cases.read"])))).toBe("forbidden");
});

describe("commission figures", () => {
  it("C-08 and G-03: the console, the store's statement and the portal add up to the same; cancelled ones are no income", async () => {
    const [s, t] = [await makeStore("toko-a", { price: 100_000, stock: 50 }), await makeStore("toko-b", { price: 200_000, stock: 50 })];
    const a = await makeAffiliate();
    await createCode(a, "HEMAT10");
    for (const x of [s, t]) {
      await openStore(x, 1_000);
      await optIn(x);
      await member(a, x);
    }
    const orders = [await buy(s, { code: "HEMAT10" }), await buy(s, { code: "HEMAT10" }), await buy(t, { code: "HEMAT10" })];
    await admin.transaction(async (tx) => {
      await tx.execute(sql`alter table affiliate_commission disable trigger user`);
      await tx.update(affiliateCommission).set({ status: "void", voidReason: "cancelled", voidedAt: new Date() }).where(eq(affiliateCommission.orderId, orders[0]!.orderId));
      await tx.execute(sql`update affiliate_commission set status = 'payable', delivered_at = now() - interval '9 days', payable_at = now() - interval '2 days' where order_id = ${orders[2]!.orderId}`);
      await tx.execute(sql`alter table affiliate_commission enable trigger user`);
    });
    await recordAffiliateCorrection(t.owner, { affiliateId: a.affiliateId, amountIdr: 5_000, reason: "bonus kampanye" });

    const op = await makeOperator(["affiliate.accounts.read", "accounts.read"]);
    const seen = (await affiliateAccountDiagnostics(op, a.affiliateId))!;
    const sides = [await sellerAffiliateStatement(s.owner), await sellerAffiliateStatement(t.owner)].flatMap((x) => x.summary.filter((r) => r.affiliateId === a.affiliateId));
    for (const k of ["pending", "payable", "paid", "confirmed", "disputed"] as const) {
      expect(seen.commissions[k], k).toEqual({ count: sides.reduce((n, r) => n + r[k].count, 0), idr: sides.reduce((n, r) => n + r[k].idr, 0) });
    }
    expect(seen.commissions.void).toEqual({ count: 1, idr: 10_000 });
    expect(Object.fromEntries(seen.memberships.map((m) => [m.storeId, m.netOwedIdr]))).toEqual({ [s.storeId]: 0, [t.storeId]: 25_000 });
    expect(seen.openCorrectionsIdr).toBe(5_000);

    const { figures, rows } = await ownCommissionLedger(db, a.affiliateId);
    const all = sumCommissions(figures), gone = sumCommissions(figures, { status: "void" });
    expect([all.idr - gone.idr, all.count - gone.count]).toEqual([30_000, 2]);
    const days = await ownCommissionDays(db, a.affiliateId, 30);
    expect(days).toHaveLength(30);
    expect([days.reduce((n, d) => n + d.idr, 0), days.reduce((n, d) => n + d.count, 0), days.at(-1)!.idr]).toEqual([30_000, 2, 30_000]);
    expect(rows.find((r) => r.status === "payable")!.deliveredAt).toBeInstanceOf(Date);
    const perStore = [s, t].map((x) => sumCommissions(figures, { storeId: x.storeId }).idr - sumCommissions(figures, { storeId: x.storeId, status: "void" }).idr);
    expect(perStore).toEqual([10_000, 20_000]);
    expect((await ownAffiliateOverview(db, a.affiliateId)).summary.reduce((n, r) => n + r.netOwedIdr, 0)).toBe(25_000);
    expect(await ownCommissionDays(db, (await makeAffiliate()).affiliateId, 7)).toEqual(expect.arrayContaining([expect.objectContaining({ count: 0, idr: 0 })]));
  });

  it("G-05: a conversion needs known clicks: none from a dash, from zero clicks, or from fewer clicks than orders", () => {
    expect([[40, 3], [8, 8], [null, 3], [0, 0], [2, 5]].map(([clicks, orders]) => linkConversion({ clicks: clicks!, orders: orders! }))).toEqual([750, 10_000, null, null, null]);
  });
});
