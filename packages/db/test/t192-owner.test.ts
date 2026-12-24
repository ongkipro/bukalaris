import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { affiliateNeighbours } from "../src/ops/accounts-governance-affiliate.ts";
import { caseNeighbours, listCases, openCase } from "../src/ops/accounts-governance-cases.ts";
import { acknowledgeRisks, RISK_ACK_MAX } from "../src/ops/accounts-governance-stores.ts";
import { issueByNumber, issueNeighbours } from "../src/ops/console-issues.ts";
import { transferNeighbours } from "../src/ops/neighbours.ts";
import { issueReport } from "../src/ops/schema-console.ts";
import { auditLog } from "../src/schema.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { admin, makeOperator, makeStore } from "./helpers.ts";
import { makeAffiliate, resetFixtures } from "./t52-fixtures.ts";

// T-192, Owner lane: several risk flags acknowledged at once (U26), the records beside one record (U16), a report by its number (U30).
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name);
const count = async (query: ReturnType<typeof sql>) => Number((await admin.execute<{ n: string }>(query))[0]!.n);
const accessRows = () => count(sql`select count(*) as n from personal_data_access_event`);

beforeEach(async () => {
  await resetFixtures();
  await admin.execute(sql`truncate support_case, support_case_note, store_risk_ack, issue_report, personal_data_access_event restart identity cascade`);
});

describe("acknowledging several risk flags", () => {
  const until = () => new Date(Date.now() + 86_400_000);
  const audits = (op: OperatorScope) => admin.select().from(auditLog).where(and(eq(auditLog.actorUserId, op.userId), eq(auditLog.action, "risk.ack")));
  const acks = () => count(sql`select count(*) as n from store_risk_ack`);

  it("writes one row per flag and one audit row per store, with the one reason", async () => {
    const op = await makeOperator(["tenants.manage"]);
    const [a, b] = [await makeStore("t192-a"), await makeStore("t192-b")];
    const flags = [{ storeId: a.storeId, flagKey: "subscription_past_due" }, { storeId: a.storeId, flagKey: "shipping_account_unusable" }, { storeId: b.storeId, flagKey: "subscription_past_due" }, { storeId: b.storeId, flagKey: "subscription_past_due" }];
    expect(await acknowledgeRisks(op, { flags, reason: "kurir sedang gangguan", expiresAt: until() })).toEqual({ flags: 3, stores: 2 });
    expect(await acks()).toBe(3);
    const rows = await audits(op);
    expect(rows.map((r) => r.subjectId).sort()).toEqual([String(a.storeId), String(b.storeId)].sort());
    for (const r of rows) expect(r).toMatchObject({ actorCapability: "tenants.manage", subjectKind: "store", outcome: "allowed" });
  });

  it("is all or none: one store that does not exist leaves nothing behind", async () => {
    const op = await makeOperator(["tenants.manage"]);
    const a = await makeStore("t192-c");
    expect(await code(acknowledgeRisks(op, { flags: [{ storeId: a.storeId, flagKey: "subscription_past_due" }, { storeId: 999_999, flagKey: "subscription_past_due" }], reason: "uji semua atau tidak", expiresAt: until() }))).toBe("not_found");
    expect(await acks()).toBe(0);
    expect((await audits(op)).filter((r) => r.outcome === "allowed")).toEqual([]);
  });

  it("refuses without tenants.manage, without a flag, above the limit, for an unknown rule and for a past end", async () => {
    const a = await makeStore("t192-d");
    const one = { storeId: a.storeId, flagKey: "subscription_past_due" };
    const ask = (op: OperatorScope, over: Record<string, unknown> = {}) => code(acknowledgeRisks(op, { flags: [one], reason: "uji penolakan", expiresAt: until(), ...over }));
    expect(await ask(await makeOperator(["tenants.read"]))).toBe("forbidden");
    const op = await makeOperator(["tenants.manage"]);
    expect(await ask(op, { flags: [] })).toBe("ZodError");
    expect(await ask(op, { flags: Array.from({ length: RISK_ACK_MAX + 1 }, () => one) })).toBe("ZodError");
    expect(await ask(op, { flags: [{ ...one, flagKey: "payout_age" }] })).toBe("ZodError"); // a rule without a source has no flag
    expect(await ask(op, { expiresAt: new Date(Date.now() - 1) })).toBe("invalid");
    expect(await acks()).toBe(0);
  });
});

describe("the records beside one record", () => {
  it("cases: the order and filter are those of the list, and a case outside the filter keeps its place", async () => {
    const op = await makeOperator(["cases.read", "cases.write"]);
    for (const title of ["kasus satu", "kasus dua", "kasus tiga"]) await openCase(op, { title, reason: "uji urutan" });
    const ids = (await listCases(op, { status: "live" })).items.map((c) => c.id);
    expect(ids).toHaveLength(3);
    expect(await caseNeighbours(op, ids[1]!, { status: "live" })).toEqual({ previous: ids[0], next: ids[2] });
    expect(await caseNeighbours(op, ids[0]!, { status: "live" })).toEqual({ previous: null, next: ids[1] });
    expect(await caseNeighbours(op, ids[1]!, { status: "closed" })).toEqual({ previous: null, next: null });
    expect(await code(caseNeighbours(await makeOperator(["tenants.read"]), ids[1]!))).toBe("forbidden");
  });

  it("reports: newest first, by the queue's filter, without recording a read; one is found by its number", async () => {
    const op = await makeOperator(["ops.issues.manage"]);
    const report = async () => (await admin.insert(issueReport).values({ reporterId: op.userId, clientRequestId: randomUUID(), pageId: "SA-02", route: "/admin/stores", category: "other", severity: "low", description: "uji", scrubbed: false, context: {}, dedupeKey: randomUUID() }).returning())[0]!.id;
    const [a, b, c] = [await report(), await report(), await report()];
    const before = await accessRows();
    expect(await issueNeighbours(op, b)).toEqual({ previous: c, next: a });
    expect(await issueNeighbours(op, b, { status: "resolved" })).toEqual({ previous: null, next: null });
    expect(await issueByNumber(op, b)).toMatchObject({ id: b, status: "new" });
    expect(await issueByNumber(op, 999_999)).toBeNull();
    expect(await accessRows()).toBe(before);
    const other = await makeOperator(["cases.read"]);
    expect([await code(issueNeighbours(other, b)), await code(issueByNumber(other, b))]).toEqual(["forbidden", "forbidden"]);
  });

  it("affiliates: newest first and by status, without recording a read", async () => {
    const op = await makeOperator(["affiliate.accounts.read"]);
    const [a, b, c] = [await makeAffiliate(), await makeAffiliate(), await makeAffiliate()];
    const before = await accessRows();
    expect(await affiliateNeighbours(op, b.affiliateId)).toEqual({ previous: c.affiliateId, next: a.affiliateId });
    expect(await affiliateNeighbours(op, b.affiliateId, { status: "suspended" })).toEqual({ previous: null, next: null });
    expect(await accessRows()).toBe(before);
    expect(await code(affiliateNeighbours(await makeOperator(["tenants.read"]), b.affiliateId))).toBe("forbidden");
  });

  it("payouts: the queue's statuses, oldest or newest first, each kind behind its own capability", async () => {
    const op = await makeOperator(["payouts.process"]);
    const s = await makeStore("t192-payout");
    // Only the ids and statuses matter here, so the guards of a real request are switched off for these rows.
    const ids = await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      const out: number[] = [];
      for (let i = 0; i < 4; i++) out.push(Number((await tx.execute<{ id: string }>(sql`insert into payout (store_id, requested_by_user_id, request_key, step_up_ref, amount_idr, destination_id, bank_code, bank_account_number, bank_account_holder, holder_name_check) values (${s.storeId}, ${s.ownerId}, ${randomUUID()}, ${randomUUID()}, 100000, 1, 'BCA', '1234567890', 'x', 'match') returning id`))[0]!.id));
      return out;
    });
    const open = { statuses: ["requested", "processing"], oldestFirst: true };
    expect(await transferNeighbours(op, "payout", ids[2]!, open)).toEqual({ previous: ids[1], next: ids[3] });
    expect(await transferNeighbours(op, "payout", ids[2]!, { ...open, oldestFirst: false })).toEqual({ previous: ids[3], next: ids[1] });
    expect(await transferNeighbours(op, "payout", ids[2]!, { ...open, statuses: ["paid"] })).toEqual({ previous: null, next: null });
    expect(await code(transferNeighbours(op, "refund", 1, open))).toBe("forbidden");
  });
});
