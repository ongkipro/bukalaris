import { readdirSync, readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { enqueuePlatform, registeredKinds, runOnce } from "../src/ops/jobs/jobs.ts";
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
/** Until somebody waits for that lock on that table. */
const lockWait = (table: string, mode: string) => vi.waitFor(async () => expect(await admin.execute(sql`select 1 from pg_locks where not granted and relation = ${`public.${table}`}::regclass and mode = ${mode} and database = (select oid from pg_database where datname = current_database())`)).toHaveLength(1), { timeout: 4000, interval: 20 });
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
    expect(registeredKinds(), "an operator can still recover an account").toContain("shipping.account.provision");
    await partnerRow(store.storeId);
    const connected = (await makeStore("toko-b")).storeId;
    await provision(connected);
    const rows = async () => [await partnerOf(store.storeId), await partnerOf(connected)];
    const before = await rows();
    const { transport } = fakeTransport(); // an empty list: a comparison would call, and close the connected one
    for (const kind of ["shipping.account.sweep", "shipping.account.sync"]) await enqueuePlatform(platform, { kind, key: `late:${kind}` });
    expect((await runOnce(platform, { workerId: "t239" })).map((j) => [j.kind, j.status]).sort()).toEqual([["shipping.account.sweep", "done"], ["shipping.account.sync", "done"]]);
    expect(transport.calls).toEqual([]);
    expect(await rows()).toEqual(before);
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

/** What the trigger of the version before did. */
const OLD_TRIGGER = `create or replace function public.shipping_store_bootstrap() returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.store_shipping_account (store_id, kind, status, external_user_id)
  values (new.id, 'platform_master', 'active', 'store:' || new.id::text), (new.id, 'partner_managed', 'pending', 'store:' || new.id::text) on conflict (store_id, kind) do nothing;
  return new;
end $$`;

describe("T-239: the migration on rows that exist", () => {
  it("closes the rows that wait and no other, and deletes the waiting ticks of the two retired schedules and no other job", async () => {
    const stores = [];
    for (const slug of ["toko-a", "toko-b", "toko-c", "toko-d", "toko-e", "toko-f", "toko-g"]) stores.push((await makeStore(slug)).storeId);
    const [waiting, active, needsKey, answering, known, expired, sealed] = stores as [number, number, number, number, number, number, number];
    for (const id of [waiting, answering, known, expired, sealed]) await partnerRow(id);
    for (const id of [active, needsKey]) await provision(id);
    await admin.execute(sql`update store_shipping_account set status = 'needs_key' where store_id = ${needsKey} and kind = 'partner_managed'`);
    await admin.execute(sql`update store_shipping_account set provisioning_until = now() + interval '1 minute' where store_id = ${answering} and kind = 'partner_managed'`);
    await admin.execute(sql`update store_shipping_account set mengantar_seller_id = 'fake-known' where store_id = ${known} and kind = 'partner_managed'`);
    await admin.execute(sql`update store_shipping_account set provisioning_until = now() - interval '1 minute', next_retry_at = now() where store_id = ${expired} and kind = 'partner_managed'`);
    await admin.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values (${waiting}, 'seller_owned', 'needs_key', ${`store:${waiting}`}, 'sandbox')`);
    await admin.execute(sql`update store_shipping_account set sealed_key = 'a.b.c', key_id = 'k', sealed_at = now() where store_id = ${sealed} and kind = 'partner_managed'`);
    const job = (kind: string, status: string, storeId: number | null = null) => admin.execute(sql`insert into job (store_id, kind, key, status) values (${storeId}, ${kind}, ${`${kind}:${status}`}, ${status})`);
    for (const kind of ["shipping.account.sweep", "shipping.account.sync"]) for (const status of ["pending", "done"]) await job(kind, status);
    await job("shipping.credentials.reseal", "pending");
    await job("shipping.account.provision", "pending", active);
    const others = async () => (await admin.execute(sql`select a.* from store_shipping_account a where not (a.store_id in (${waiting}, ${expired}) and a.kind = 'partner_managed') order by a.id`)).map((r) => ({ ...r }));
    const before = await others();

    await migrate();

    for (const id of [waiting, expired]) expect(await partnerOf(id)).toMatchObject({ status: "disabled", provisioningUntil: null, nextRetryAt: null });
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
    await lockWait("store", "ShareLock").finally(commit);
    const storeId = await creating;
    await migrating;
    expect((await partnerOf(storeId)).status).toBe("disabled");
  });

  it("a store that is created while the migration runs waits for it, and gets no waiting row", async () => {
    await admin.execute(sql.raw(OLD_TRIGGER));
    let go!: () => void, locked!: () => void;
    const hold = new Promise<void>((r) => (go = r)), ready = new Promise<void>((r) => (locked = r));
    const migrating = admin.transaction(async (tx) => {
      await tx.execute(sql`set local role bukalaris_owner`);
      for (const statement of MIGRATION) {
        await tx.execute(sql.raw(statement));
        if (statement.includes("LOCK TABLE")) { locked(); await hold; }
      }
    });
    await ready;
    const creating = admin.execute<{ id: string }>(sql`insert into store (slug, name) values ('toko-sesudah', 'Toko Sesudah') returning id`).then((rows) => rows); // drizzle sends it on `then`
    await lockWait("store", "RowExclusiveLock").finally(go);
    await migrating;
    const [s] = await creating;
    expect((await accountsOf(Number(s!.id))).map((a) => a.kind)).toEqual(["platform_master"]);
  });
});
