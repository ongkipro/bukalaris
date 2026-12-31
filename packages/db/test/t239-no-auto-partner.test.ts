import { sql } from "drizzle-orm";
import { expect, describe, it } from "vitest";
import { registeredKinds } from "../src/ops/jobs/jobs.ts";
import { registeredSchedules } from "../src/ops/jobs/scheduler.ts";
import "../src/shipping/jobs.ts"; // the worker's registrations
import { admin, makeStore } from "./helpers.ts";
import { accountsOf, partnerRow } from "./t48-fixtures.ts";

// T-239: a store is never registered with the courier aggregator by itself; only its owner can ask for that.
describe("T-239: nothing registers a store by itself", () => {
  it("a new store gets the platform row only", async () => {
    const { storeId } = await makeStore("toko-a");
    expect((await accountsOf(storeId)).map((a) => [a.kind, a.status])).toEqual([["platform_master", "active"]]);
  });

  it("the worker has no schedule or handler that makes an account", () => {
    expect([...registeredKinds(), ...registeredSchedules().map((s) => s.kind)].filter((k) => k.startsWith("shipping.account."))).toEqual([]);
  });

  it("a row that was closed stays closed", async () => {
    const { storeId } = await makeStore("toko-a");
    await partnerRow(storeId);
    await admin.execute(sql`update store_shipping_account set status = 'disabled' where store_id = ${storeId} and kind = 'partner_managed'`);
    await expect(admin.execute(sql`update store_shipping_account set status = 'pending' where store_id = ${storeId} and kind = 'partner_managed'`)).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
