import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { registeredKinds } from "../src/ops/jobs/jobs.ts";
import { registeredSchedules } from "../src/ops/jobs/scheduler.ts";
import "../src/shipping/jobs.ts"; // the worker's registrations
import { provisionShippingAccount } from "../src/shipping/accounts.ts";
import { admin, makeStore, platform } from "./helpers.ts";
import { accountsOf, fakeTransport, partnerRow } from "./t48-fixtures.ts";

// T-239: a store is never registered with the courier aggregator by itself; only its owner can ask for that.
describe("T-239: nothing registers a store by itself", () => {
  let storeId = 0;
  beforeEach(async () => { storeId = (await makeStore("toko-a")).storeId; });

  it("a new store gets the platform row only, and registering it finds no row and calls nobody", async () => {
    expect((await accountsOf(storeId)).map((a) => [a.kind, a.status])).toEqual([["platform_master", "active"]]);
    const { transport, client } = fakeTransport();
    await expect(provisionShippingAccount(platform, storeId, client())).rejects.toMatchObject({ code: "not_found" });
    expect(transport.calls).toEqual([]);
  });

  it("the worker has no schedule or handler that walks over waiting accounts", () => {
    const left = [...registeredKinds(), ...registeredSchedules().map((s) => s.kind)].filter((k) => k.startsWith("shipping.account."));
    expect([...new Set(left)]).toEqual(["shipping.account.provision"]); // the recovery an operator asks for; not on a schedule
    expect(registeredSchedules().map((s) => s.kind)).not.toContain("shipping.account.provision");
  });

  it("a row that was closed stays closed", async () => {
    await partnerRow(storeId);
    await admin.execute(sql`update store_shipping_account set status = 'disabled' where store_id = ${storeId} and kind = 'partner_managed'`);
    const { transport, client } = fakeTransport();
    expect(await provisionShippingAccount(platform, storeId, client())).toMatchObject({ outcome: "disabled" });
    expect(transport.calls).toEqual([]);
    await expect(admin.execute(sql`update store_shipping_account set status = 'pending' where store_id = ${storeId} and kind = 'partner_managed'`)).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
