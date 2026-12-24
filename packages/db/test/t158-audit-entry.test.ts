import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { AUDIT_MAX_RANGE_MS, consoleAudit, consoleAuditEntry } from "../src/ops/console.ts";
import { auditLog } from "../src/schema.ts";
import { admin, makeOperator } from "./helpers.ts";

// T-158: the SA-37 entry detail reads one row through the per-action allowlist and audits that read, with the entry as its subject.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code);
const CANARY = "CANARY-hunter2-9f8e7d6c";
const readsOf = (id: string) => admin.select().from(auditLog).where(and(eq(auditLog.action, "audit.read"), eq(auditLog.subjectKind, "audit_log"), eq(auditLog.subjectId, id)));

describe("audit entry detail (SA-37): one masked entry, its read audited, pivots only for unchanged values", () => {
  it("shows the entry through the allowlist and audits the read with the entry as subject, a miss too; a non-canonical id reads nothing; needs audit.read", async () => {
    const actor = await makeOperator(["audit.read"]);
    const [row] = await admin
      .insert(auditLog)
      .values({ actorUserId: "someone", action: "jobs.requeue", reason: `job:7 kind:k password:${CANARY}`, outcome: "allowed", subjectKind: "job", subjectId: "7", caseId: "12" })
      .returning();
    const d = await consoleAuditEntry(actor, String(row!.id));
    expect(d).toMatchObject({ entry: { id: row!.id, action: "jobs.requeue", fields: { job: "7", kind: "k" }, subjectKind: "job", subjectId: "7", caseId: "12" }, pivots: { subject: true, case: true } });
    expect(d!.readAt).toBeInstanceOf(Date);
    expect(JSON.stringify(d)).not.toContain(CANARY); // the reason of this family is shown, scrubbed
    expect(d!.entry.reason).toBe("job:7 kind:k password=[redacted]");
    expect((await readsOf(String(row!.id))).map((r) => [r.actorUserId, r.actorCapability, r.accessLevel, r.outcome, r.reason])).toEqual([[actor.userId, "audit.read", "masked", "allowed", "count:1"]]);

    expect(await consoleAuditEntry(actor, "999999999")).toBeNull(); // a miss is a read too
    expect((await readsOf("999999999")).map((r) => r.reason)).toEqual(["count:0"]);

    const before = (await admin.select().from(auditLog).where(eq(auditLog.actorUserId, actor.userId))).length;
    for (const raw of [`0${row!.id}`, `${row!.id}.0`, `${row!.id}e0`, "-1", "0", "abc", " 1", "99999999999999999"]) expect(await consoleAuditEntry(actor, raw)).toBeNull();
    expect((await admin.select().from(auditLog).where(eq(auditLog.actorUserId, actor.userId))).length).toBe(before); // nothing read, nothing written

    const without = await makeOperator(["logs.read"]);
    expect(await code(consoleAuditEntry(without, String(row!.id)))).toBe("forbidden");
    expect((await admin.select().from(auditLog).where(eq(auditLog.actorUserId, without.userId))).map((r) => r.action)).toEqual(["operator.denied"]);
  });

  it("the 7-day window that ends at `readAt` lists this very read, and every later one after a reload", async () => {
    const actor = await makeOperator(["audit.read"]);
    const [row] = await admin.insert(auditLog).values({ actorUserId: "someone", action: "jobs.requeue", outcome: "allowed" }).returning();
    // The filter of the page's "who opened this entry" link: exactly the widest window the list accepts, ending at the recorded read.
    const opened = (readAt: Date) => consoleAudit(actor, { subjectKind: "audit_log", subjectId: String(row!.id), from: new Date(readAt.getTime() - AUDIT_MAX_RANGE_MS), to: readAt });
    for (const reads of [1, 2]) {
      const d = await consoleAuditEntry(actor, String(row!.id));
      expect((await opened(d!.readAt)).items.map((r) => [r.action, r.actorUserId])).toEqual(Array.from({ length: reads }, () => ["audit.read", actor.userId]));
    }
  });

  it("`view` names the list that holds the entry: changes, reads or denied", async () => {
    const actor = await makeOperator(["audit.read"]);
    for (const [action, outcome, view] of [["jobs.requeue", "allowed", "changes"], ["logs.list", "allowed", "reads"], ["jobs.requeue", "denied", "denied"], ["operator.denied", null, "denied"]] as const) {
      const [row] = await admin.insert(auditLog).values({ actorUserId: "someone", action, outcome }).returning();
      expect((await consoleAuditEntry(actor, String(row!.id)))!.view).toBe(view);
      expect((await consoleAudit(actor, { actor: "someone", view })).items.map((r) => r.id)).toContain(row!.id);
    }
  });

  it("a target or case the scrubber changed is shown scrubbed and gets no pivot link, so the stored value never reaches a URL", async () => {
    const actor = await makeOperator(["audit.read"]);
    const [row] = await admin.insert(auditLog).values({ actorUserId: "someone", action: "account.lookup", outcome: "allowed", subjectKind: "phone", subjectId: "081234567890", caseId: "budi@example.com" }).returning();
    const d = await consoleAuditEntry(actor, String(row!.id));
    expect(d!.entry.subjectId).toBe("[digits]");
    expect(d!.entry.caseId).toBe("[email]");
    expect(d!.pivots).toEqual({ subject: false, case: false });
    expect(JSON.stringify(d)).not.toMatch(/081234567890|budi@example\.com/);
  });
});
