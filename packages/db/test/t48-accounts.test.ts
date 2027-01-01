import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resealShippingCredentials, selectShippingAccount, sellerShippingAccounts, shippingAccountHealth } from "../src/shipping/accounts.ts";
import { sealShippingKey, shippingKeyring, unsealShippingKey } from "../src/shipping/credentials.ts";
import { MengantarClient, MengantarError } from "../src/shipping/mengantar/client.ts";
import { mengantarRotationRecorded } from "../src/shipping/mengantar/gate.ts";
import { withStore } from "../src/platform/tenant.ts";
import { admin, db, makeOperator, makeStore as makeBareStore, openMengantarGate, platform } from "./helpers.ts";
import { accountsOf, KNOWN_SECRET_CANARY, partnerRow, provision } from "./t48-fixtures.ts";

// T-48: the sealed key of an account and the entry gate. No request leaves the process: every client case below uses a stub `fetch` that counts calls. Credentials are canaries so a leak into any DTO, row, log or error is a failing assertion.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code);
const ENV_KEYS = ["MENGANTAR_PARTNER_SECRET_ROTATED_AT", "MENGANTAR_PARTNER_OLD_SECRET_REVOKED", "KEYRING_SHIPPING_CREDENTIALS", "INTEGRATION_TOKEN_KEY"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV_KEYS) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  vi.restoreAllMocks();
});
async function makeStore(...a: Parameters<typeof makeBareStore>) {
  const s = await makeBareStore(...a);
  await partnerRow(s.storeId);
  return s;
}
const partnerRows = async (storeId: number) => (await accountsOf(storeId)).filter((a) => a.kind === "partner_managed");

describe("the rows and the key ring", () => {
  it("the database refuses a second account of a kind and a kind it does not know", async () => {
    const s = await makeStore("toko-a");
    await expect(code(admin.execute(sql`insert into store_shipping_account (store_id, kind, external_user_id) values (${s.storeId}, 'partner_managed', ${`store:${s.storeId}`})`))).resolves.toBe("23505");
    await expect(code(admin.execute(sql`insert into store_shipping_account (store_id, kind, external_user_id) values (${s.storeId}, 'own_key', ${`store:${s.storeId}`})`))).resolves.toBe("23514");
  });

  it("a missing, malformed or reused key ring seals nothing", () => {
    for (const bad of [undefined, "", "nocolon", "k:AAAA", `k:${Buffer.alloc(32, 1).toString("base64")},k:${Buffer.alloc(32, 2).toString("base64")}`]) {
      if (bad === undefined) delete process.env.KEYRING_SHIPPING_CREDENTIALS;
      else process.env.KEYRING_SHIPPING_CREDENTIALS = bad;
      expect(() => sealShippingKey(KNOWN_SECRET_CANARY, 1, 1)).toThrow("shipping_key_unavailable");
    }
    process.env.INTEGRATION_TOKEN_KEY = Buffer.alloc(32, 9).toString("base64");
    process.env.KEYRING_SHIPPING_CREDENTIALS = `reused:${Buffer.alloc(32, 9).toString("base64")}`;
    expect(() => shippingKeyring()).toThrow("shipping_key_purpose_reused");
  });

  it("an account closed for good is never opened again", async () => {
    const s = await makeStore("toko-a");
    await admin.execute(sql`update store_shipping_account set status = 'disabled' where store_id = ${s.storeId} and kind = 'partner_managed'`);
    expect(await code(admin.execute(sql`update store_shipping_account set status = 'active' where store_id = ${s.storeId} and kind = 'partner_managed'`))).toBe("23514");
    expect((await selectShippingAccount({ exec: db, storeId: s.storeId })).kind).toBe("platform_master");
  });
});

describe("credentials never leave the sealed column (canary tests)", () => {
  it("the canary key appears in no table, no DTO, no log line and no error, and the app role cannot read the sealed column", async () => {
    const s = await makeStore("toko-a");
    const op = await makeOperator(["shipping.manage"]);
    const logs: string[] = [];
    for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    await provision(s.storeId, platform, KNOWN_SECRET_CANARY);

    const tables = (await admin.execute(sql`select tablename from pg_tables where schemaname = 'public'`)) as unknown as { tablename: string }[];
    for (const { tablename } of tables) {
      const rows = (await admin.execute(sql.raw(`select count(*)::int as n from "${tablename}" x where x::text like '%${KNOWN_SECRET_CANARY}%'`))) as unknown as { n: number }[];
      expect({ tablename, n: rows[0]!.n }).toEqual({ tablename, n: 0 });
    }
    const owner = await sellerShippingAccounts(s.owner);
    const health = await shippingAccountHealth(op);
    const dtos = JSON.stringify([owner, health, await selectShippingAccount({ exec: db, storeId: s.storeId })]);
    expect(dtos).not.toContain(KNOWN_SECRET_CANARY);
    // T-105: `environment` (sandbox or production of a store's own account; null for the T-48 kinds) joined the allow-list; never a key.
    const allowed = ["environment", "id", "kind", "lastCheckedAt", "lastResult", "revision", "status", "storeId"];
    for (const a of owner.accounts) expect(Object.keys(a).sort()).toEqual(allowed);
    // The operator-only health view adds the store name (C15) and whether the last check or read failed with its times and error (T-188); every sealed or identity column stays out.
    for (const a of health.accounts) expect(Object.keys(a).sort()).toEqual([...allowed, "failing", "reads", "storeName"].sort());
    for (const a of health.accounts) expect(Object.keys(a.reads ?? {}).filter((k) => !["lastReadAt", "lastScanAt", "lastWebhookAt", "scanError"].includes(k))).toEqual([]);
    expect(logs.join("\n")).not.toContain(KNOWN_SECRET_CANARY);

    const p = (await partnerRows(s.storeId))[0]!;
    for (const column of ["sealed_key", "key_id", "registered_email", "mengantar_seller_id"]) {
      expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql.raw(`select ${column} from store_shipping_account`))))).toBe("42501");
    }
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`select * from store_shipping_account`)))).toBe("42501");
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`update store_shipping_account set status = 'active' where id = ${p.id}`)))).toBe("42501");
    expect(await code(withStore(db, s.storeId, (tx) => tx.execute(sql`insert into store_shipping_account (store_id, kind, external_user_id, sealed_key) values (${s.storeId}, 'partner_managed', ${`store:${s.storeId}`}, 'pasted-own-key')`)))).toBe("42501");
  });

  it("the envelope is bound to its store and account and authenticated: another account, a tampered byte or a wrong key id cannot open it", async () => {
    const sealed = sealShippingKey(KNOWN_SECRET_CANARY, 7, 11);
    expect(unsealShippingKey(sealed.sealedKey, sealed.keyId, 7, 11)).toBe(KNOWN_SECRET_CANARY);
    expect(() => unsealShippingKey(sealed.sealedKey, sealed.keyId, 7, 12)).toThrow("shipping_envelope_invalid");
    expect(() => unsealShippingKey(sealed.sealedKey, sealed.keyId, 8, 11)).toThrow("shipping_envelope_invalid");
    const [iv, body, tag] = sealed.sealedKey.split(".");
    const flipped = Buffer.from(body!, "base64");
    flipped[0] = flipped[0]! ^ 1;
    expect(() => unsealShippingKey([iv, flipped.toString("base64"), tag].join("."), sealed.keyId, 7, 11)).toThrow("shipping_envelope_invalid");
    expect(() => unsealShippingKey(sealed.sealedKey, "nope", 7, 11)).toThrow("shipping_key_unavailable");
    expect(sealed.sealedKey).not.toContain(KNOWN_SECRET_CANARY);
  });

  it("the re-seal job moves every envelope to the leading key one row at a time, keeps the AAD and is idempotent; the old key can then be retired", async () => {
    const s = await makeStore("toko-a");
    await provision(s.storeId);
    const before = (await partnerRows(s.storeId))[0]!;
    const old = process.env.KEYRING_SHIPPING_CREDENTIALS!;
    const next = `rotated:${Buffer.alloc(32, 7).toString("base64")}`;
    process.env.KEYRING_SHIPPING_CREDENTIALS = `${next},${old}`;
    expect(await resealShippingCredentials(platform)).toEqual({ changed: 1, failed: 0 });
    const after = (await partnerRows(s.storeId))[0]!;
    expect(after.keyId).toBe("rotated");
    expect(after.sealedKey).not.toBe(before.sealedKey);
    expect(await resealShippingCredentials(platform)).toEqual({ changed: 0, failed: 0 });
    process.env.KEYRING_SHIPPING_CREDENTIALS = next; // old key retired once no envelope carries it
    expect(unsealShippingKey(after.sealedKey!, after.keyId!, s.storeId, after.id)).toMatch(/^fake-/);
  });
});

describe("entry gate: while the Partner Secret rotation is unrecorded NO real provider call of any kind is possible", () => {
  const stubFetch = () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    return f;
  };
  const allMethods = (c: MengantarClient) => [
    () => c.searchArea("bandung"), () => c.listOrigins(), () => c.estimateAll({ originAreaId: "a", destinationAreaId: "b", weightKg: 1 }), () => c.estimate3pl({ originAreaId: "a", destinationAreaId: "b", weightKg: 1 }),
    () => c.getReceiverScore("0812"), () => c.getOrder({ providerOrderId: "x" }), () => c.createOrder({ courier: "JNE", pickup: {}, orders: [] }), () => c.upsertOrigin({}),
    () => c.deleteAddress("x"), () => c.addPickupTime({ address_id: "x", date: "01-01-2027", time: "9:00" }), () => c.payUnpaid("b"), () => c.addDropshipper({ name: "n", phone: "0" }),
    () => c.deleteOrders(["x"]), () => c.deleteBatch("x"),
  ];

  it("the gate opens only for a past UTC timestamp AND the revocation confirmation; every other value keeps it shut", () => {
    const now = Date.parse("2026-10-28T00:00:00Z");
    const ok = { MENGANTAR_PARTNER_SECRET_ROTATED_AT: "2026-10-27T00:00:00Z", MENGANTAR_PARTNER_OLD_SECRET_REVOKED: "1" };
    expect(mengantarRotationRecorded(ok, now)).toBe(true);
    for (const bad of [{}, { ...ok, MENGANTAR_PARTNER_OLD_SECRET_REVOKED: undefined }, { ...ok, MENGANTAR_PARTNER_OLD_SECRET_REVOKED: "true" }, { MENGANTAR_PARTNER_OLD_SECRET_REVOKED: "1" }, { ...ok, MENGANTAR_PARTNER_SECRET_ROTATED_AT: "yes" }, { ...ok, MENGANTAR_PARTNER_SECRET_ROTATED_AT: "2026-10-27" }, { ...ok, MENGANTAR_PARTNER_SECRET_ROTATED_AT: "2026-10-27T00:00:00+07:00" }, { ...ok, MENGANTAR_PARTNER_SECRET_ROTATED_AT: "2030-01-01T00:00:00Z" }, { ...ok, MENGANTAR_PARTNER_SECRET_ROTATED_AT: "" }]) {
      expect(mengantarRotationRecorded(bad as NodeJS.ProcessEnv, now)).toBe(false);
    }
  });

  it("unrecorded: every method of the keyed client (reads, 3PL, sandbox-style reads and every write) is refused before fetch", async () => {
    delete process.env.MENGANTAR_PARTNER_SECRET_ROTATED_AT;
    const f = stubFetch();
    const c = new MengantarClient({ apiKey: "k-0123456789abcdef", fetchImpl: f as unknown as typeof fetch, writeEnabled: true });
    for (const call of allMethods(c)) await expect(call()).rejects.toMatchObject({ code: "entry_gate" });
    expect(f).not.toHaveBeenCalled();
    const err = await new MengantarClient({ apiKey: "k-0123456789abcdef", fetchImpl: f as unknown as typeof fetch }).searchArea("bandung").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MengantarError);
    expect(String((err as Error).message)).not.toContain("k-0123456789abcdef");
  });

  it("a recorded rotation lets a stubbed client call through (positive control)", async () => {
    openMengantarGate();
    const f = vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    const c = new MengantarClient({ apiKey: "k-0123456789abcdef", fetchImpl: f as unknown as typeof fetch });
    await c.searchArea("bandung");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
