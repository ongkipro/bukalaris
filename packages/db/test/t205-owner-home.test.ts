import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { consoleDashboard } from "../src/ops/console.ts";
import { SCHEDULER_NAME } from "../src/ops/jobs/scheduler.ts";
import { admin } from "./helpers.ts";
import { billingTestSetup, operatorWith } from "./t50-fixtures.ts";

// T-205: the Owner home says so when the worker stopped (its jobs stay `pending`, so the failed-job tile alone looks healthy) and while the seller terms are a draft.
billingTestSetup();

const beat = (age: string) => admin.execute(sql`insert into scheduler_heartbeat (name, last_tick_at, tick_interval_ms) values (${SCHEDULER_NAME}, now() - ${age}::interval, 30000) on conflict (name) do update set last_tick_at = excluded.last_tick_at`);
const jobs = async (op: Awaited<ReturnType<typeof operatorWith>>) => (await consoleDashboard(op)).jobs;

describe("Owner home: what silently stops the work", () => {
  it("reports a worker that never ran, one that stopped and one that runs, only to ops.read", async () => {
    const op = await operatorWith("dashboard.read", "ops.read");
    await admin.execute(sql`delete from scheduler_heartbeat`);
    expect(await jobs(op)).toMatchObject({ state: "ok", data: { scheduler: { state: "absent", lastTickAt: null } } });
    await beat("10 minutes");
    expect(await jobs(op)).toMatchObject({ state: "ok", data: { dead: 0, unknown: 0, scheduler: { state: "stale" } } });
    await beat("5 seconds");
    expect(await jobs(op)).toMatchObject({ state: "ok", data: { scheduler: { state: "ok" } } });
    expect(await jobs(await operatorWith("dashboard.read"))).toEqual({ state: "hidden" });
  });

  it("reports draft seller terms only to settings.manage, and hides arrears without their capability", async () => {
    expect((await consoleDashboard(await operatorWith("dashboard.read", "settings.manage"))).terms).toEqual({ state: "ok", data: { draft: true } });
    const plain = await consoleDashboard(await operatorWith("dashboard.read"));
    expect([plain.terms.state, plain.arrears.state]).toEqual(["hidden", "hidden"]);
  });
});
