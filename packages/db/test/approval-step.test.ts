import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Executor } from "../src/client.ts";
import { staffChoices } from "../src/ops/accounts-governance-staff.ts";
import { approvedRequest, consumeApproval, decideApproval, liveApproval, payloadHash, requestApproval, type ApprovalSubject } from "../src/ops/capabilities-approvals.ts";
import { approvalInbox } from "../src/ops/console-approvals.ts";
import { STORE_CHOICES, storeChoices } from "../src/ops/console-store.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { approvalRequest, platformOperator, store } from "../src/schema.ts";
import { admin, makeOperator, makeStore, platform } from "./helpers.ts";

// F-13: what `ApprovalStep` shows and runs. The page names the subject; the request is found by it, and only the requester's own approved text runs.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const SUBJECT = { actionKey: "ledger.adjust", targetKind: "store", targetId: "7" } as const satisfies ApprovalSubject;
const payload = z.strictObject({ storeId: z.number(), amountIdr: z.number() });
const ASKED = { storeId: 7, amountIdr: 25_000 };
const ask = async (op: OperatorScope, over: Partial<ApprovalSubject> = {}, body: unknown = ASKED) => (await requestApproval(op, { ...SUBJECT, ...over, payload: body, reason: "koreksi saldo toko" })).id;
/** How a service runs one: read the approved text, then consume it in the transaction of the write. */
const run = (op: OperatorScope, id: number, subject: ApprovalSubject = SUBJECT) =>
  platform.transaction(async (tx) => {
    const r = await approvedRequest(tx, op, id, subject, payload);
    await consumeApproval(tx, op, { approvalId: id, ...subject, payloadSha256: r.payloadSha256 });
    return r;
  });
const statusOf = async (id: number) => (await platform.select().from(approvalRequest).where(eq(approvalRequest.id, id)))[0]!.status;
const expire = async (id: number) => {
  await admin.execute(sql`alter table approval_request disable trigger approval_request_guard`);
  try {
    await admin.execute(sql`update approval_request set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where id = ${id}`);
  } finally {
    await admin.execute(sql`alter table approval_request enable trigger approval_request_guard`);
  }
};
const people = async () => ({ asker: await makeOperator(["ledger.adjust"]), second: await makeOperator(["ledger.adjust"]) });

describe("one four-eyes step", () => {
  it("ask, wait, run once: the reader's own request is found by its subject and runs with the text that was approved", async () => {
    const { asker, second } = await people();
    expect(await liveApproval(asker, SUBJECT)).toBeNull();
    const id = await ask(asker);
    expect(await liveApproval(asker, SUBJECT)).toMatchObject({ id, step: "waiting", status: "pending", payload: ASKED, reason: "koreksi saldo toko" });
    expect(await code(run(asker, id))).toBe("approval_invalid"); // not approved yet
    await decideApproval(second, id, "approve");
    expect(await liveApproval(asker, SUBJECT)).toMatchObject({ id, step: "ready", status: "approved", payload: ASKED });
    expect(await run(asker, id)).toEqual({ payload: ASKED, payloadSha256: payloadHash(ASKED), reason: "koreksi saldo toko" });
    expect(await statusOf(id)).toBe("executed");
  });

  it("the requester cannot approve", async () => {
    const { asker } = await people();
    const id = await ask(asker);
    expect(await code(decideApproval(asker, id, "approve"))).toBe("self_approval");
    expect(await liveApproval(asker, SUBJECT)).toMatchObject({ step: "waiting" });
  });

  it("a used request is refused and no longer offered", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    await decideApproval(second, id, "approve");
    await run(asker, id);
    expect(await liveApproval(asker, SUBJECT)).toBeNull();
    expect(await code(run(asker, id))).toBe("approval_invalid");
  });

  it("an expired request is refused and no longer offered", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    await decideApproval(second, id, "approve");
    await expire(id);
    expect(await liveApproval(asker, SUBJECT)).toBeNull();
    expect(await code(run(asker, id))).toBe("approval_invalid");
    expect(await statusOf(id)).toBe("approved"); // nothing was consumed
  });

  it("the service itself refuses a used and an expired request, also without the database trigger behind it", async () => {
    const { asker, second } = await people();
    const [used, old] = [await ask(asker), await ask(asker, { targetId: "8" })];
    await decideApproval(second, used, "approve");
    await decideApproval(second, old, "approve");
    await run(asker, used);
    await expire(old);
    const undo = new Error("undo");
    await admin.transaction(async (tx) => {
      await tx.execute(sql`alter table approval_request disable trigger approval_request_guard`);
      const consume = (approvalId: number, targetId: string) => code(consumeApproval(tx, asker, { approvalId, ...SUBJECT, targetId, payloadSha256: payloadHash(ASKED) }));
      expect(await consume(used, "7")).toBe("approval_invalid");
      expect(await consume(old, "8")).toBe("approval_invalid");
      throw undo;
    }).catch((e) => { if (e !== undo) throw e; });
  });

  it("a changed payload is refused: another hash does not consume it", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    await decideApproval(second, id, "approve");
    expect(await code(platform.transaction((tx) => consumeApproval(tx, asker, { approvalId: id, ...SUBJECT, payloadSha256: payloadHash({ ...ASKED, amountIdr: 99_000 }) })))).toBe("approval_invalid");
    expect(await statusOf(id)).toBe("approved");
  });

  it("a changed payload is refused: stored text that no longer matches its approved hash is not read, nor text of another shape", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    await decideApproval(second, id, "approve");
    // The database refuses such a row by itself; without its guards the service still does.
    const undo = new Error("undo");
    await admin.transaction(async (tx) => {
      await tx.execute(sql`alter table approval_request drop constraint approval_request_canonical_chk`);
      await tx.execute(sql`alter table approval_request disable trigger approval_request_guard`);
      await tx.execute(sql`update approval_request set payload_canonical = replace(payload_canonical, '25000', '99000') where id = ${id}`);
      expect(await code(approvedRequest(tx as unknown as Executor, asker, id, SUBJECT, payload))).toBe("approval_invalid");
      throw undo;
    }).catch((e) => { if (e !== undo) throw e; });
    expect((await approvedRequest(platform, asker, id, SUBJECT, payload)).payload).toEqual(ASKED);
    expect(await code(approvedRequest(platform, asker, id, SUBJECT, z.strictObject({ storeId: z.number() })))).toBe("approval_invalid");
  });

  it("a request of another subject is never offered and never runs here", async () => {
    const { asker, second } = await people();
    const others = [await ask(asker, { targetId: "8" }), await ask(asker, { targetKind: "order" }), await ask(asker, { actionKey: "ledger.adjust", targetId: "77" })];
    for (const id of others) {
      await decideApproval(second, id, "approve");
      expect(await liveApproval(asker, SUBJECT)).toBeNull();
      expect(await code(approvedRequest(platform, asker, id, SUBJECT, payload))).toBe("approval_invalid");
    }
    // The same target under another action.
    const both = await makeOperator(["ledger.adjust", "billing.manage"]);
    const comp = await ask(both, { actionKey: "billing.comp" });
    await decideApproval(await makeOperator(["billing.manage"]), comp, "approve");
    expect(await liveApproval(both, SUBJECT)).toBeNull();
    expect(await code(approvedRequest(platform, both, comp, SUBJECT, payload))).toBe("approval_invalid");
  });

  it("a request of another requester is shown as theirs, never as ready, and cannot be read or run", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    expect(await liveApproval(second, SUBJECT)).toMatchObject({ id, step: "others", status: "pending" });
    await decideApproval(second, id, "approve");
    expect(await liveApproval(second, SUBJECT)).toMatchObject({ id, step: "others", status: "approved" });
    expect(await code(approvedRequest(platform, second, id, SUBJECT, payload))).toBe("approval_invalid");
    expect(await code(platform.transaction((tx) => consumeApproval(tx, second, { approvalId: id, ...SUBJECT, payloadSha256: payloadHash(ASKED) })))).toBe("approval_invalid");
    // Their own request comes first, however new the other one is, and the newest of several.
    const mine = await ask(second, {}, { ...ASKED, amountIdr: 1 });
    const newer = await ask(asker, {}, { ...ASKED, amountIdr: 2 });
    expect(await liveApproval(second, SUBJECT)).toMatchObject({ id: mine, step: "waiting" });
    expect(await liveApproval(asker, SUBJECT)).toMatchObject({ id: newer, step: "waiting" });
  });

  it("needs the capability of the action, and a transfer keeps its bank snapshot to the inbox", async () => {
    const { asker } = await people();
    await ask(asker);
    expect(await code(liveApproval(await makeOperator(["staff.manage"]), SUBJECT))).toBe("forbidden");
    const payer = await makeOperator(["payouts.process"]);
    const transfer = { actionKey: "payout.approve_transfer", targetKind: "payout", targetId: "3" } as const;
    await requestApproval(payer, { ...transfer, payload: { destination: "1234567890" }, reason: "pencairan toko uji" });
    expect(await liveApproval(payer, transfer)).toMatchObject({ step: "waiting", payload: null });
  });

  it("the inbox counts every tab, and 'ready' holds only the reader's own approved live requests", async () => {
    const { asker, second } = await people();
    const [a, b, c] = [await ask(asker), await ask(asker, { targetId: "8" }), await ask(asker, { targetId: "9" })];
    const theirs = await ask(second, { targetId: "10" });
    await decideApproval(second, a, "approve");
    await decideApproval(second, b, "approve");
    await expire(b);
    await decideApproval(asker, theirs, "approve");
    const ready = await approvalInbox(asker, "ready");
    expect(ready.items.map((i) => i.id)).toEqual([a]);
    expect(ready.counts).toEqual({ waiting: 0, ready: 1, mine: 3, decided: 3 });
    for (const tab of ["waiting", "ready", "mine", "decided"] as const) {
      const r = await approvalInbox(asker, tab);
      expect(r.items.length, tab).toBe(r.counts[tab]);
      expect(r.total, tab).toBe(r.counts[tab]);
    }
    expect((await approvalInbox(second, "waiting")).items.map((i) => i.id)).toEqual([c]);
  });
});

describe("a capability or rule that is gone", () => {
  it("takes the requester's own requests out of the inbox and off the page", async () => {
    const both = await makeOperator(["ledger.adjust", "billing.manage"]);
    const id = await ask(both);
    await decideApproval(await makeOperator(["ledger.adjust"]), id, "approve");
    expect((await approvalInbox(both, "ready")).items.map((i) => i.id)).toEqual([id]);
    await admin.execute(sql`update four_eyes_rule set active = false where action_key = ${SUBJECT.actionKey}`);
    try {
      expect(await liveApproval(both, SUBJECT)).toBeNull();
      expect((await approvalInbox(both, "ready")).items).toEqual([]);
    } finally {
      await admin.execute(sql`update four_eyes_rule set active = true where action_key = ${SUBJECT.actionKey}`);
    }
    await admin.execute(sql`delete from operator_grant where user_id = ${both.userId} and capability = 'ledger.adjust'`);
    for (const tab of ["ready", "mine"] as const) expect((await approvalInbox(both, tab)).items, tab).toEqual([]);
  });
});

describe("choosing by name", () => {
  it("a store is found by name, address or id, a chosen one is named, and the list stays short", async () => {
    const op = await makeOperator(["billing.manage"]);
    const [a, b] = [await makeStore("pilih-a"), await makeStore("pilih-b")];
    await platform.update(store).set({ name: "Kedai Kopi 100%" }).where(eq(store.id, a.storeId));
    const ids = async (q: string) => (await storeChoices(op, "billing.manage", { q })).matches.map((s) => s.id);
    expect(await ids("kopi")).toEqual([a.storeId]);
    expect(await ids("pilih-b")).toEqual([b.storeId]);
    expect(await ids(String(b.storeId))).toContain(b.storeId);
    expect(await ids("%")).toEqual([a.storeId]); // a wildcard is an ordinary character
    expect((await storeChoices(op, "billing.manage", { id: b.storeId })).chosen).toEqual({ id: b.storeId, name: "Toko pilih-b", slug: "pilih-b", status: "active" });
    expect((await storeChoices(op, "billing.manage", { id: 999_999 })).chosen).toBeNull();
    await platform.execute(sql`insert into store (slug, name) select 'banyak-' || g, 'Banyak ' || g from generate_series(1, 12) g`);
    const many = await storeChoices(op, "billing.manage", { q: "banyak" });
    expect([many.matches.length, many.total]).toEqual([STORE_CHOICES, 12]);
    expect(await code(storeChoices(await makeOperator(["audit.read"]), "billing.manage", {}))).toBe("forbidden");
  });

  it("staff are the active ones who hold the permission, by name and without a contact", async () => {
    const op = await makeOperator(["ops.issues.manage"]);
    const [holder, gone, other] = [await makeOperator(["ops.issues.manage"]), await makeOperator(["ops.issues.manage"]), await makeOperator(["audit.read"])];
    await platform.update(platformOperator).set({ deactivatedAt: new Date() }).where(eq(platformOperator.userId, gone.userId));
    const found = await staffChoices(op, "ops.issues.manage", "ops.issues.manage");
    expect(found.map((s) => s.userId).sort()).toEqual([op.userId, holder.userId].sort());
    expect(Object.keys(found[0]!).sort()).toEqual(["name", "userId"]);
    expect((await staffChoices(op, "ops.issues.manage")).map((s) => s.userId)).toContain(other.userId);
    expect(await code(staffChoices(other, "ops.issues.manage"))).toBe("forbidden");
  });
});
