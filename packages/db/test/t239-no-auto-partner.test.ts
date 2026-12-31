import { readdirSync, readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getHandler, registeredKinds } from "../src/ops/jobs/jobs.ts";
import { registeredSchedules } from "../src/ops/jobs/scheduler.ts";
import "../src/shipping/jobs.ts"; // the worker's registrations
import { provisionShippingAccount, queueShippingAccountRecovery, selectShippingAccount, sellerShippingAccounts, shippingAccountHealth } from "../src/shipping/accounts.ts";
import { admin, db, makeOperator, makeStore, platform } from "./helpers.ts";
import { accountsOf, fakeTransport, partnerRow, provision } from "./t48-fixtures.ts";

// T-239: a store is never registered with the courier aggregator by itself; only its owner can ask for that.
const DIR = new URL("../drizzle/", import.meta.url);
const MIGRATION = readFileSync(new URL(readdirSync(DIR).find((f) => f.endsWith("_t239_no_auto_partner.sql"))!, DIR), "utf8").split("--> statement-breakpoint");
/** The migration itself, as the login that runs migrations. */
const migrate = () => admin.transaction(async (tx) => {
  await tx.execute(sql`set local role bukalaris_owner`);
  for (const statement of MIGRATION) await tx.execute(sql.raw(statement));
});
const partnerOf = async (storeId: number) => (await accountsOf(storeId)).find((a) => a.kind === "partner_managed")!;

describe("T-239: nothing registers a store by itself", () => {
  let store: Awaited<ReturnType<typeof makeStore>>;
  beforeEach(async () => { store = await makeStore("toko-a"); });

  it("a new store gets the platform row only; it ships and is listed without another, and nobody can register or recover what is not there", async () => {
    expect((await accountsOf(store.storeId)).map((a) => [a.kind, a.status])).toEqual([["platform_master", "active"]]);
    const { transport, client } = fakeTransport();
    await expect(provisionShippingAccount(platform, store.storeId, client())).rejects.toMatchObject({ code: "not_found" });
    expect(transport.calls).toEqual([]);
    expect((await selectShippingAccount({ exec: db, storeId: store.storeId })).kind).toBe("platform_master");
    expect((await sellerShippingAccounts(store.owner)).accounts).toHaveLength(1);
    const op = await makeOperator(["shipping.manage"]);
    expect((await shippingAccountHealth(op)).accounts.map((a) => a.kind)).toEqual(["platform_master"]);
    const [master] = await accountsOf(store.storeId);
    await expect(queueShippingAccountRecovery(op, { accountId: master!.id, revision: master!.revision, reason: "tidak ada akun mitra" })).rejects.toMatchObject({ code: "not_found" });
    expect(await admin.execute(sql`select 1 from job where kind = 'shipping.account.provision'`)).toHaveLength(0);
  });

  it("the worker has no schedule that walks over waiting accounts; a late tick of the old ones ends without an effect", async () => {
    const schedules = registeredSchedules().map((s) => s.kind);
    expect(schedules.filter((k) => k.startsWith("shipping.account."))).toEqual([]);
    expect(schedules).toContain("shipping.credentials.reseal"); // the re-seal of stored keys stays
    expect(registeredKinds()).toContain("shipping.credentials.reseal");
    await partnerRow(store.storeId);
    const before = await partnerOf(store.storeId);
    for (const kind of ["shipping.account.sweep", "shipping.account.sync"]) await getHandler(kind)!({ db: platform } as never, {} as never);
    expect(await partnerOf(store.storeId)).toEqual(before);
  });

  it("a row that was closed stays closed", async () => {
    await partnerRow(store.storeId);
    await admin.execute(sql`update store_shipping_account set status = 'disabled' where store_id = ${store.storeId} and kind = 'partner_managed'`);
    const { transport, client } = fakeTransport();
    expect(await provisionShippingAccount(platform, store.storeId, client())).toMatchObject({ outcome: "disabled" });
    expect(transport.calls).toEqual([]);
    expect((await selectShippingAccount({ exec: db, storeId: store.storeId })).kind).toBe("platform_master");
    await expect(admin.execute(sql`update store_shipping_account set status = 'pending' where store_id = ${store.storeId} and kind = 'partner_managed'`)).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});

describe("T-239: the migration on rows that exist", () => {
  it("closes the rows that wait and no other, and deletes the waiting ticks of the two retired schedules and no other job", async () => {
    const stores = [];
    for (const slug of ["toko-a", "toko-b", "toko-c", "toko-d", "toko-e"]) stores.push((await makeStore(slug)).storeId);
    const [waiting, active, needsKey, answering, known] = stores as [number, number, number, number, number];
    for (const id of [waiting, answering, known]) await partnerRow(id);
    for (const id of [active, needsKey]) await provision(id);
    await admin.execute(sql`update store_shipping_account set status = 'needs_key' where store_id = ${needsKey} and kind = 'partner_managed'`);
    await admin.execute(sql`update store_shipping_account set provisioning_until = now() + interval '1 minute' where store_id = ${answering} and kind = 'partner_managed'`);
    await admin.execute(sql`update store_shipping_account set mengantar_seller_id = 'fake-known' where store_id = ${known} and kind = 'partner_managed'`);
    const job = (kind: string, status: string, storeId: number | null = null) => admin.execute(sql`insert into job (store_id, kind, key, status) values (${storeId}, ${kind}, ${`${kind}:${status}`}, ${status})`);
    for (const kind of ["shipping.account.sweep", "shipping.account.sync"]) for (const status of ["pending", "done"]) await job(kind, status);
    await job("shipping.credentials.reseal", "pending");
    await job("shipping.account.provision", "pending", active);
    const others = async () => (await admin.execute(sql`select a.* from store_shipping_account a where not (a.store_id = ${waiting} and a.kind = 'partner_managed') order by a.id`)).map((r) => ({ ...r }));
    const before = await others();

    await migrate();

    expect((await partnerOf(waiting)).status).toBe("disabled");
    expect(await others()).toEqual(before);
    expect((await admin.execute(sql`select kind, status from job order by kind, status`)).map((r) => `${r.kind} ${r.status}`)).toEqual([
      "shipping.account.provision pending", "shipping.account.sweep done", "shipping.account.sync done", "shipping.credentials.reseal pending",
    ]);
  });

  it("waits for a store that is being created, so its row is closed too", async () => {
    let commit!: () => void, inserted!: () => void;
    const hold = new Promise<void>((r) => (commit = r)), ready = new Promise<void>((r) => (inserted = r));
    const creating = admin.transaction(async (tx) => {
      // What the version before did in one transaction: the store, and the waiting row its trigger wrote.
      const [s] = await tx.execute<{ id: string }>(sql`insert into store (slug, name) values ('toko-tengah', 'Toko Tengah') returning id`);
      await tx.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id) values (${s!.id}, 'partner_managed', 'pending', ${`store:${s!.id}`})`);
      inserted();
      await hold;
      return Number(s!.id);
    });
    await ready;
    const migrating = migrate();
    await new Promise((r) => setTimeout(r, 300));
    commit();
    const storeId = await creating;
    await migrating;
    expect((await partnerOf(storeId)).status).toBe("disabled");
  });
});
