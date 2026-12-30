import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { assignCase, getCase, listCases, moveCase, openCase, rescheduleCase } from "../src/ops/accounts-governance-cases.ts";
import { activateBreakGlass, ownRevealGrants, requestBreakGlass, revealAccountField, revokeBreakGlass } from "../src/ops/accounts-governance-reveal.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleFailedJobs, consoleJobHealth } from "../src/ops/console.ts";
import { listSystemLogs, logWindowAround, MAX_RANGE_MS } from "../src/ops/ops.ts";
import { breakGlassGrant } from "../src/ops/schema-ops.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { auditLog, job, membership, platformOperator, supportCase, systemLog } from "../src/schema.ts";
import { admin, makeOperator, makeStore, makeUser } from "./helpers.ts";

// T-188: a case changes hands and dates, an emergency access works in the console, and links into the log hold their event.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name);
const STAFF = ["cases.read", "cases.write"] as const;
const why = { reason: "uji perubahan kasus" };
const open = (op: OperatorScope, over: Record<string, unknown> = {}) => openCase(op, { title: "kasus uji", reason: "uji kasus", ...over });
const audits = (op: OperatorScope, action: string) => admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, op.userId), eq(auditLog.action, action)));
const close = async (op: OperatorScope, id: number) => {
  await moveCase(op, id, { from: "open", to: "in_progress", reason: "dikerjakan" });
  await moveCase(op, id, { from: "in_progress", to: "resolved", resolutionCode: "answered", reason: "dijawab" });
  await moveCase(op, id, { from: "resolved", to: "closed", reason: "ditutup" });
};

beforeEach(async () => {
  await admin.execute(sql`truncate support_case, support_case_note, personal_data_access_event, system_log, job restart identity cascade`);
});

describe("a case changes hands", () => {
  it("is let go, taken and handed over, each with a named note and an audit row", async () => {
    const [a, b] = [await makeOperator(STAFF), await makeOperator(STAFF)];
    const { id } = await open(a);
    await assignCase(a, id, { expected: a.userId, assigneeId: null, ...why });
    await assignCase(b, id, { expected: null, assigneeId: b.userId, ...why });
    await assignCase(b, id, { expected: b.userId, assigneeId: a.userId, ...why });
    const c = (await getCase(a, id))!;
    expect(c.assigneeUserId).toBe(a.userId);
    const notes = c.notes.filter((n) => n.kind === "system").map((n) => n.body);
    expect(notes).toEqual([expect.stringMatching(/^assignee .+ -> -: uji perubahan kasus$/), expect.stringMatching(/^assignee - -> .+: uji perubahan kasus$/), expect.stringMatching(/^assignee [^-]+ -> [^-]+: uji perubahan kasus$/)]);
    expect(notes.join()).not.toContain(b.userId); // names, not ids
    expect(await audits(a, "case.assign")).toHaveLength(1);
    expect((await audits(b, "case.assign")).map((r) => [r.subjectId, r.outcome, r.actorCapability])).toEqual([[String(id), "allowed", "cases.write"], [String(id), "allowed", "cases.write"]]);
  });

  it("two people taking the same case: one has it, the other is refused", async () => {
    const [a, b, c] = [await makeOperator(STAFF), await makeOperator(STAFF), await makeOperator(STAFF)];
    const { id } = await open(a);
    await assignCase(a, id, { expected: a.userId, assigneeId: null, ...why });
    const res = await Promise.all([b, c].map((o) => code(assignCase(o, id, { expected: null, assigneeId: o.userId, ...why }))));
    expect(res.sort()).toEqual(["conflict", "ok"]);
    expect([...(await audits(b, "case.assign")), ...(await audits(c, "case.assign"))]).toHaveLength(1);
  });

  it("only to active staff who hold cases.write, only by someone who holds it, and never a closed case", async () => {
    const [a, reader, gone, other] = [await makeOperator(STAFF), await makeOperator(["cases.read"]), await makeOperator(STAFF), await makeOperator(STAFF)];
    await admin.update(platformOperator).set({ deactivatedAt: new Date() }).where(eq(platformOperator.userId, gone.userId));
    const { id } = await open(a);
    for (const to of [reader, gone]) await expect(code(assignCase(a, id, { expected: a.userId, assigneeId: to.userId, ...why }))).resolves.toBe("invalid_assignee");
    await expect(code(assignCase(reader, id, { expected: a.userId, assigneeId: null, ...why }))).resolves.toBe("forbidden");
    await expect(code(assignCase(a, id, { expected: a.userId, assigneeId: null, reason: "ya" }))).resolves.toBe("reason_required");
    await close(a, id);
    await expect(code(assignCase(a, id, { expected: a.userId, assigneeId: other.userId, ...why }))).resolves.toBe("case_closed");
    await expect(code(rescheduleCase(a, id, { from: { priority: "normal", dueAt: null }, to: { priority: "high", dueAt: null }, ...why }))).resolves.toBe("case_closed");
    expect((await admin.select().from(supportCase))[0]).toMatchObject({ assigneeUserId: a.userId, priority: "normal" });
  });

  it("changes priority and deadline from what the caller saw, and says both in the note", async () => {
    const op = await makeOperator(STAFF);
    const dueAt = new Date("2026-12-30T23:59:59+07:00");
    const { id } = await open(op);
    const from = { priority: "normal", dueAt: null } as const;
    await rescheduleCase(op, id, { from, to: { priority: "urgent", dueAt }, ...why });
    await expect(code(rescheduleCase(op, id, { from, to: { priority: "low", dueAt: null }, ...why }))).resolves.toBe("conflict");
    await expect(code(rescheduleCase(op, id, { from: { priority: "urgent", dueAt: null }, to: { priority: "low", dueAt: null }, ...why }))).resolves.toBe("conflict"); // only the date is stale
    await rescheduleCase(op, id, { from: { priority: "urgent", dueAt }, to: { priority: "urgent", dueAt: null }, ...why });
    const c = (await getCase(op, id))!;
    expect(c).toMatchObject({ priority: "urgent", dueAt: null });
    expect(c.notes.filter((n) => n.kind === "system").map((n) => n.body)).toEqual(["priority normal -> urgent, due - -> 30/12/2026: uji perubahan kasus", "due 30/12/2026 -> -: uji perubahan kasus"]);
    expect(await audits(op, "case.reschedule")).toHaveLength(2);
  });

  it("lists my cases and those without staff, with counts of the same rows", async () => {
    const [a, b] = [await makeOperator(STAFF), await makeOperator(STAFF)];
    const [mine, , free] = [await open(a), await open(b), await open(b)];
    await assignCase(b, free.id, { expected: b.userId, assigneeId: null, ...why });
    for (const [assignee, id] of [["me", mine.id], ["none", free.id]] as const) {
      const list = await listCases(a, { status: "live", assignee });
      expect(list.items.map((c) => c.id)).toEqual([id]);
      expect(list.counts).toMatchObject({ live: 1, all: 1 });
    }
  });
});

describe("a started emergency access reveals through the console", () => {
  const REQUESTER = ["break_glass.approve", "cases.read", "cases.write", "accounts.read"] as const;
  const about = (op: OperatorScope, userId: string) => open(op, { subjectKind: "user", subjectId: userId });
  const start = async (requester: OperatorScope, approver: OperatorScope, userId: string, caseRef: number) => {
    const asked = await requestBreakGlass(requester, { userId, caseRef, capabilities: ["accounts.reveal"], durationSeconds: 600, reason: "seller terkunci" });
    expect(await ownRevealGrants(requester, userId)).toEqual([]); // asked is not started
    await decideApproval(approver, asked.approvalId, "approve");
    expect(await ownRevealGrants(requester, userId)).toEqual([]); // nor is approved
    return (await activateBreakGlass(requester, asked.approvalId)).grantId;
  };
  /** What `revealAction` does for a reader without `accounts.reveal`. */
  const reveal = async (op: OperatorScope, userId: string, caseNumber: string) => {
    const grant = (await ownRevealGrants(op, userId)).find((g) => g.caseNumber === caseNumber);
    return code(revealAccountField(op, "seller", userId, { field: "email", purposeCode: "support_case", caseRef: caseNumber, reason: "pemulihan darurat", breakGlassGrantId: grant?.grantId }));
  };

  it("for its own holder, account and case; not for another person, another account or another case", async () => {
    const [s, t] = [await makeStore("toko-darurat"), await makeStore("toko-lain")];
    const [requester, approver, stranger] = [await makeOperator(REQUESTER), await makeOperator(REQUESTER), await makeOperator(REQUESTER)];
    const c = await about(requester, s.ownerId);
    const [second, foreign] = [await about(requester, s.ownerId), await about(requester, t.ownerId)];
    const grantId = await start(requester, approver, s.ownerId, c.id);
    expect(await ownRevealGrants(requester, s.ownerId)).toEqual([{ grantId, id: c.id, caseNumber: c.caseNumber, title: "kasus uji" }]);
    await expect(reveal(requester, s.ownerId, c.caseNumber)).resolves.toBe("ok");

    expect(await ownRevealGrants(stranger, s.ownerId)).toEqual([]);
    expect(await ownRevealGrants(approver, s.ownerId)).toEqual([]);
    expect(await ownRevealGrants(requester, t.ownerId)).toEqual([]);
    await expect(reveal(stranger, s.ownerId, c.caseNumber)).resolves.toBe("forbidden");
    await expect(reveal(requester, t.ownerId, foreign.caseNumber)).resolves.toBe("forbidden");
    await expect(reveal(requester, s.ownerId, second.caseNumber)).resolves.toBe("forbidden");
    // The finder is no authority: the same grant id handed in by hand is refused too.
    const base = { field: "email", purposeCode: "support_case", reason: "pemulihan darurat", breakGlassGrantId: grantId };
    await expect(code(revealAccountField(stranger, "seller", s.ownerId, { ...base, caseRef: c.id }))).resolves.toBe("forbidden");
    await expect(code(revealAccountField(requester, "seller", t.ownerId, { ...base, caseRef: foreign.id }))).resolves.toBe("forbidden");
    await expect(code(ownRevealGrants(await makeOperator(["cases.read"]), s.ownerId))).resolves.toBe("forbidden");
  });

  it("not for a colleague of the account, although the same store case covers both", async () => {
    const s = await makeStore("toko-berdua");
    const colleague = await makeUser("staf");
    await admin.insert(membership).values({ storeId: s.storeId, userId: colleague, role: "staff" });
    const [requester, approver] = [await makeOperator(REQUESTER), await makeOperator(REQUESTER)];
    const c = await open(requester, { subjectKind: "store", subjectId: String(s.storeId) });
    const grantId = await start(requester, approver, s.ownerId, c.id);
    await expect(reveal(requester, s.ownerId, c.caseNumber)).resolves.toBe("ok");
    await expect(reveal(requester, colleague, c.caseNumber)).resolves.toBe("forbidden");
    await expect(code(revealAccountField(requester, "seller", colleague, { field: "email", purposeCode: "support_case", caseRef: c.id, reason: "pemulihan darurat", breakGlassGrantId: grantId }))).resolves.toBe("forbidden");
  });

  it("not after it was revoked or has run out", async () => {
    const s = await makeStore("toko-berakhir");
    const [requester, approver] = [await makeOperator(REQUESTER), await makeOperator(REQUESTER)];
    const c = await about(requester, s.ownerId);
    await revokeBreakGlass(approver, await start(requester, approver, s.ownerId, c.id));
    expect(await ownRevealGrants(requester, s.ownerId)).toEqual([]);
    await expect(reveal(requester, s.ownerId, c.caseNumber)).resolves.toBe("forbidden");
    await admin.insert(breakGlassGrant).values({ requestedBy: requester.userId, approvedBy: approver.userId, capabilities: ["accounts.reveal"], targetKind: "user", targetId: s.ownerId, caseId: c.caseNumber, reason: "sudah lewat", startsAt: new Date(Date.now() - 7_200_000), expiresAt: new Date(Date.now() - 3_600_000) });
    expect(await ownRevealGrants(requester, s.ownerId)).toEqual([]);
    await expect(reveal(requester, s.ownerId, c.caseNumber)).resolves.toBe("forbidden");
  });
});

it("a link to the log of an old event opens a window that holds it, and no wider window is accepted", async () => {
  const op = await makeOperator(["logs.read"]);
  const time = new Date(Date.now() - 9 * 24 * 3_600_000);
  const [old] = await admin.insert(systemLog).values({ time, level: "error", module: "api.shipping", message: "lama", environment: "test", requestId: "req-lama" }).returning();
  const window = logWindowAround(time);
  expect((await listSystemLogs(op, { requestId: "req-lama" })).items).toEqual([]);
  expect((await listSystemLogs(op, { requestId: "req-lama", ...window })).items.map((e) => e.id)).toEqual([old!.id]);
  expect(Date.parse(window.to) - Date.parse(window.from)).toBe(MAX_RANGE_MS);
  await expect(code(listSystemLogs(op, { from: new Date(Date.parse(window.from) - 1), to: window.to }))).resolves.toBe("range_too_wide");
});

it("staff with only ops.jobs.manage read the failed jobs, not the health figures; ops.read alone does not open that way", async () => {
  const { storeId } = await makeStore("toko-job");
  await admin.insert(job).values({ kind: "mail.send", key: "uji", storeId, payload: {}, status: "dead", lastError: "gagal kirim ke budi@contoh.id" });
  const [runner, reader] = [await makeOperator(["ops.jobs.manage"]), await makeOperator(["ops.read"])];
  const { groups } = await consoleFailedJobs(runner);
  expect(groups.map((l) => l.count)).toEqual([1]);
  expect(groups[0]!.lastError).not.toContain("budi@");
  await expect(code(consoleJobHealth(runner))).resolves.toBe("forbidden");
  expect((await consoleJobHealth(reader)).letters.groups).toHaveLength(1);
  await expect(code(consoleFailedJobs(reader))).resolves.toBe("forbidden");
});
