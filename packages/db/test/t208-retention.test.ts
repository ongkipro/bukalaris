import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { WINDOW_HOURS } from "../src/ops/jobs/late-orders.ts";
import { purgeClass, RETENTION_SETTABLE, retentionMinimum, retentionOverview, retentionPreview, setRetentionPeriod } from "../src/ops/jobs/retention.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { admin, makeOperator, makeStore, platform } from "./helpers.ts";

// T-208: the screen for retention periods: what it shows, what it refuses, and that its count is what the purge takes.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code);
const policies = async () => (await admin.execute<{ class: string; period_days: number }>(sql`select class, period_days from retention_policy order by class`)).map((r) => [r.class, r.period_days]);
const ago = (days: number) => sql`now() - make_interval(days => ${days})`;

let op: OperatorScope;
beforeEach(async () => {
  await admin.execute(sql`truncate retention_policy, system_log`);
  op = await makeOperator(["ops.jobs.manage"]);
});

describe("what it refuses", () => {
  it("a period under what a reader of the data needs, for the change and for the count, and records nothing", async () => {
    const [w] = await admin.execute<{ days: number }>(sql`select attribution_window_days as days from affiliate_policy where id = 1`);
    const least = { signal_event: 366, system_log: 30, job: 3, affiliate_click: w!.days } as const;
    const events = async () => Number((await admin.execute(sql`select count(*) as n from retention_policy_event`))[0]!.n);
    const before = await events();
    for (const [dataClass, days] of Object.entries(least) as [keyof typeof least, number][]) {
      expect((await retentionMinimum(platform, dataClass))?.days, dataClass).toBe(days);
      if (days > 1) {
        expect(await code(setRetentionPeriod(op, { dataClass, days: days - 1, reason: "terlalu pendek" })), dataClass).toBe("retention_minimum");
        expect(await code(retentionPreview(op, { dataClass, days: days - 1 })), dataClass).toBe("retention_minimum");
      }
    }
    expect([await policies(), await events()]).toEqual([[], before]);
    for (const [dataClass, days] of Object.entries(least) as [keyof typeof least, number][]) await setRetentionPeriod(op, { dataClass, days, reason: "tepat di batas" });
    expect((await policies()).map((p) => p[1]).sort()).toEqual(Object.values(least).sort());
    expect(least.job * 24).toBeGreaterThanOrEqual(WINDOW_HOURS); // or one late order causes a second mail
  });

  it("follows the attribution window of the affiliate policy", async () => {
    const [w] = await admin.execute<{ days: number }>(sql`select attribution_window_days as days from affiliate_policy where id = 1`);
    await admin.execute(sql`update affiliate_policy set attribution_window_days = 45 where id = 1`);
    try {
      expect(await code(setRetentionPeriod(op, { dataClass: "affiliate_click", days: 44, reason: "di bawah jendela" }))).toBe("retention_minimum");
      expect(await code(setRetentionPeriod(op, { dataClass: "affiliate_click", days: 45, reason: "sama dengan jendela" }))).toBe("ok");
    } finally {
      await admin.execute(sql`update affiliate_policy set attribution_window_days = ${w!.days} where id = 1`);
    }
  });

  it("an operator without ops.jobs.manage, a class nobody may set, and a number that is no period", async () => {
    const other = await makeOperator(["ops.read", "settings.manage"]);
    expect(await code(retentionOverview(other))).toBe("forbidden");
    expect(await code(retentionPreview(other, { dataClass: "job", days: 30 }))).toBe("forbidden");
    expect(await code(setRetentionPeriod(other, { dataClass: "job", days: 30, reason: "tanpa izin" }))).toBe("forbidden");
    expect(await code(retentionPreview(op, { dataClass: "audit_log" as never, days: 30 }))).toBe("not_found");
    for (const days of [0, -1, 2.5, Number.NaN, 36_501]) expect(await code(setRetentionPeriod(op, { dataClass: "job_dead", days, reason: "bukan angka" })), String(days)).toBe("retention_period");
    expect(await policies()).toEqual([]);
  });
});

it("lists every class with its period and last change, off unless somebody set it", async () => {
  const first = await retentionOverview(op);
  expect(first.filter((r) => r.settable).map((r) => [r.dataClass, r.days])).toEqual(RETENTION_SETTABLE.map((c) => [c, null]));
  expect(first.filter((r) => !r.settable).map((r) => r.dataClass)).toEqual(["payment_proof", "transfer_claim_sender", "audit_log", "access_event"]);
  expect(first.find((r) => r.dataClass === "payment_proof")!.last).toMatchObject({ days: 90, by: null }); // by migration 0023
  await setRetentionPeriod(op, { dataClass: "job", days: 14, reason: "keputusan uji" });
  const [name] = await admin.execute<{ name: string }>(sql`select name from "user" where id = ${op.userId}`);
  expect((await retentionOverview(op)).find((r) => r.dataClass === "job")).toMatchObject({ days: 14, last: { days: 14, by: name!.name, reason: "keputusan uji" } });
  await setRetentionPeriod(op, { dataClass: "job", days: null, reason: "berhenti" });
  expect((await retentionOverview(op)).find((r) => r.dataClass === "job")).toMatchObject({ days: null, last: { days: null, reason: "berhenti" } });
});

it("counts what the purge then takes, and changes nothing by counting", async () => {
  const s = await makeStore("t208-a");
  await admin.execute(sql`insert into system_log (level, module, message, environment, time) select 'error', 'm', 'msg', 'test', ${ago(41)} from generate_series(1, 7)`);
  await admin.execute(sql`insert into system_log (level, module, message, environment, time) values ('error', 'm', 'msg', 'test', ${ago(39)})`);
  await admin.execute(sql`insert into job (kind, key, store_id, status, updated_at) values ('x', 'a', ${s.storeId}, 'done', ${ago(41)}), ('x', 'b', ${s.storeId}, 'dead', ${ago(41)}), ('x', 'c', ${s.storeId}, 'unknown', ${ago(41)}), ('x', 'd', ${s.storeId}, 'done', ${ago(39)})`);
  await admin.execute(sql`insert into signal_event (store_id, provider, event_id, event_name, payload, status, created_at) values (${s.storeId}, 'meta', 'e1', 'Purchase', '{}', 'sent', ${ago(400)}), (${s.storeId}, 'meta', 'e2', 'Purchase', '{}', 'pending', ${ago(400)})`);
  for (const [dataClass, days, n] of [["system_log", 40, 7], ["job", 40, 1], ["job_dead", 40, 1], ["signal_event", 366, 1]] as const) {
    expect(await retentionPreview(op, { dataClass, days }), dataClass).toEqual({ rows: n, more: false });
    expect(await purgeClass(platform, dataClass), dataClass).toBe(0); // still off
    await setRetentionPeriod(op, { dataClass, days, reason: "uji" });
    expect(await purgeClass(platform, dataClass), dataClass).toBe(n);
  }
  // The other three only need to be countable; their purges have tests of their own (t52-click, t68-issues, t49-payments).
  for (const dataClass of ["issue_report", "affiliate_click", "payment_callback"] as const) expect(await retentionPreview(op, { dataClass, days: 400 }), dataClass).toEqual({ rows: 0, more: false });
});
