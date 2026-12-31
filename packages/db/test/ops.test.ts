import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { inspect } from "node:util";
import { desc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getSystemLog, listSystemLogs, MODULE_MAP, moduleForRoute, recordLogEvent, sanitizeEvent, scrubText, SinkThrottle } from "../src/ops/ops.ts";
import { sanitizeError } from "../src/ops/jobs/jobs.ts";
import { hasPlatformCap, requirePlatformCap } from "../src/ops/capabilities.ts";
import { auditLog, operatorGrant, systemLog } from "../src/schema.ts";
import { operatorScope } from "../src/platform/scoped.ts";
import { admin, db, makeOperator, makeStore, platform } from "./helpers.ts";

// helpers.ts truncates the M1 tables; this track owns its own.
beforeEach(async () => {
  await admin.execute("truncate system_log, operator_grant restart identity cascade");
});

const reader = () => makeOperator(["logs.read"]);
const event = (over: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) =>
  recordLogEvent(db, {
    level: "error",
    message: "Checkout gagal",
    module: "checkout",
    environment: "test",
    fields: { request_id: "req-aaaaaaaa", route: "/checkout", ...fields },
    ...over,
  });

describe("Log System sink (PR-11, OBS-5)", () => {
  it("drops forbidden keys and scrubs free text before the sink", async () => {
    const id = await event(
      { message: "Login gagal untuk budi@contoh.id dari postgres://user:pw@db:5432/x, telp 0812-3456-7890 Bearer abc.def" },
      {
        password: "hunter2",
        token: "tok_123",
        cookie: "session=abc",
        authorization: "Bearer xyz",
        shippingAddress: "Jl. Merdeka No. 1, Bandung",
        buyerPhone: "081234567890",
        nested: { secret: "s" },
        code: "ECONNREFUSED",
        store_id: 7,
        status: 500,
      },
    );
    const [row] = await platform.select().from(systemLog).where(eq(systemLog.id, id));
    expect(row!.fields).toEqual({ request_id: "req-aaaaaaaa", route: "/checkout", code: "ECONNREFUSED", store_id: 7, status: 500 });
    expect(row!.storeId).toBe(7);
    expect(row!.code).toBe("ECONNREFUSED");
    expect(row!.message).toBe("Login gagal untuk [email] dari [url] telp [digits] Bearer [redacted]");
    const dump = JSON.stringify(row);
    for (const canary of ["hunter2", "tok_123", "session=abc", "xyz", "Merdeka", "0812", "budi@", ":pw@"]) expect(dump).not.toContain(canary);
  });

  it("keeps structured identifiers verbatim while scrubbing free text", () => {
    const e = sanitizeEvent({
      level: "error",
      message: 'Failed query: select "id" from "store" where slug = $1 params: toko-a,081234567890',
      fields: { request_id: "87f7cc00-6444-468c-b888-f09f29bbe017", digest: "451206162", code: "ECONNREFUSED", route: "/s/[store]", order_id: 42, buyer_phone: "081234567890" },
    });
    expect(e.requestId).toBe("87f7cc00-6444-468c-b888-f09f29bbe017");
    expect(e.fields.order_id).toBe(42); // OBS-2 correlation (T-152)
    expect(e.fields).not.toHaveProperty("buyer_phone");
    expect(e.code).toBe("ECONNREFUSED");
    expect(e.fields.digest).toBe("451206162");
    expect(e.message).toBe('Failed query: select "id" from "store" where slug = $1');
  });

  it("caps text, defaults unknown levels/modules and maps routes to modules", () => {
    const e = sanitizeEvent({ level: "bogus" as never, message: "x".repeat(2000), fields: { page_id: "SF-07" } });
    expect(e).toMatchObject({ level: "error", module: "unknown", pageId: "SF-07", environment: "development" });
    expect(e.message).toHaveLength(500);
    expect(scrubText(undefined)).toBe("");
    expect(moduleForRoute("/app/s/[store]/produk/[slug]/page")).toBe("storefront.product");
    expect(moduleForRoute("/app/seller/page")).toBe("seller.overview");
    expect(moduleForRoute("/app/seller/inventory/page")).toBe("seller.inventory");
    expect(moduleForRoute("/app/api/storefront/v1/carts/[cartId]/route")).toBe("api.storefront");
    expect(moduleForRoute("/app/checkout/h/invalid/page")).toBe("checkout.handoff.invalid");
    expect(moduleForRoute("/app/checkout/h/[code]/route")).toBe("checkout.handoff");
    expect(moduleForRoute("/app/admin/logs/[id]/page")).toBe("admin.logs.detail");
    expect(moduleForRoute("/admin")).toBe("admin.overview"); // T-62: /admin is the dashboard (SA-14); the store list is /admin/stores
    expect(moduleForRoute("/admin/stores")).toBe("admin.stores");
    expect(moduleForRoute("/app/whatever/page")).toBe("unknown");
    expect(moduleForRoute(undefined)).toBe("unknown");
  });

  it("C52: a failed query prints without its bound values, also inside another error", async () => {
    const canary = "reset-password:C52canary";
    const err = await db.execute(sql`select ${canary}::text from no_such_table`).then(() => null, (e: unknown) => e);
    expect(String((err as Error).message)).toContain(canary); // what Drizzle itself would print
    for (const printed of [inspect(err), inspect(new Error("outer", { cause: err }), { depth: 9 }), inspect({ err }, { depth: 9 })]) {
      expect(printed).not.toContain("C52canary");
      expect(printed).toContain("no_such_table");
      expect(printed).toContain("42P01");
      expect(printed).toMatch(/\n\s+at /);
    }
  });

  it("C52: a value the database quotes back, a wrapped query error and an uncaught one keep no bound value either", async () => {
    const failing = (q: ReturnType<typeof sql>) => db.execute(q).then(() => null, (e: unknown) => e as Error);
    const uuid = (await failing(sql`select ${"blfd_C52canary"}::uuid`))!;
    const range = (await failing(sql`select ${"99999999999C52"}::text::int`))!;
    for (const err of [uuid, range, uuid.cause, new Error("notify failed", { cause: new Error("again", { cause: uuid }) })]) {
      for (const printed of [inspect(err, { depth: 9 }), sanitizeError(err), String(err)]) {
        expect(printed).not.toContain("C52");
        expect(printed.length).toBeGreaterThan(10);
      }
    }
    expect(sanitizeError(uuid)).toContain("invalid input syntax for type uuid");
    // What Node prints when nobody catches it.
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `import { exitOnUncaught } from "./src/client.ts"; exitOnUncaught(); import { DrizzleQueryError } from "drizzle-orm/errors"; throw new DrizzleQueryError("select $1", [process.env.CANARY], new Error("down"));`], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", env: { ...process.env, CANARY: "C52canary" } });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("select $1");
    expect(child.stderr).not.toContain("C52canary");
  });

  it("denies operators without logs.read and sellers entirely", async () => {
    const plain = await makeOperator();
    expect(await hasPlatformCap(plain, "logs.read")).toBe(false);
    await expect(requirePlatformCap(plain, "logs.read")).rejects.toMatchObject({ code: "forbidden" });
    await expect(listSystemLogs(plain, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(getSystemLog(plain, 1)).rejects.toMatchObject({ code: "forbidden" });
    // A seller (even a store owner) never gets an OperatorScope, so no grant can exist for them.
    const s = await makeStore("toko-a");
    expect(await operatorScope(platform, s.ownerId)).toBeNull();
    await expect(platform.insert(operatorGrant).values({ userId: s.ownerId, capability: "logs.read" })).rejects.toThrow();
    // Denied reads leave no access-audit row and no diagnostic row.
    expect((await platform.select().from(auditLog)).filter((a) => a.action.startsWith("logs."))).toHaveLength(0);
    expect(await platform.select().from(systemLog)).toHaveLength(0);
  });

  it("lists with filters, pages by cursor, and audits every read", async () => {
    const op = await reader();
    const t0 = new Date("2026-10-06T10:00:00Z");
    const at = (m: number) => new Date(t0.getTime() + m * 60_000);
    await event({ time: at(0), level: "warn", module: "auth", message: "rate limited" }, { request_id: "req-bbbbbbbb", store_id: 1 });
    await event({ time: at(1) }, { store_id: 2 });
    await event({ time: at(2), module: "storefront.catalog" }, { store_id: 2 });
    const old = await event({ time: new Date(t0.getTime() - 2 * 60 * 60_000) });

    const base = { from: at(-5).toISOString(), to: at(5).toISOString() };
    const all = await listSystemLogs(op, base);
    expect(all.items.map((e) => e.module)).toEqual(["storefront.catalog", "checkout", "auth"]);
    expect(all.items.map((e) => e.id)).not.toContain(old);
    expect(all.nextCursor).toBeNull();

    expect((await listSystemLogs(op, { ...base, level: "warn" })).items.map((e) => e.module)).toEqual(["auth"]);
    expect((await listSystemLogs(op, { ...base, module: "checkout" })).items).toHaveLength(1);
    expect((await listSystemLogs(op, { ...base, requestId: "req-aaaaaaaa" })).items).toHaveLength(2);
    expect((await listSystemLogs(op, { ...base, storeId: "2" })).items).toHaveLength(2);
    expect((await listSystemLogs(op, { ...base, storeId: 99 })).items).toEqual([]);

    const page1 = await listSystemLogs(op, { ...base, limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBe(String(page1.items[1]!.id));
    const page2 = await listSystemLogs(op, { ...base, limit: 2, cursor: page1.nextCursor });
    expect(page2.items.map((e) => e.module)).toEqual(["auth"]);
    expect(page2.nextCursor).toBeNull();

    // Default range is the last hour; bounded to 24 h; from must precede to; filters are allowlisted.
    expect((await listSystemLogs(op, {})).items).toEqual([]);
    await expect(listSystemLogs(op, { from: at(5).toISOString(), to: at(0).toISOString() })).rejects.toMatchObject({ code: "invalid_range" });
    await expect(listSystemLogs(op, { from: "2026-10-01T00:00:00Z", to: "2026-10-03T00:00:00Z" })).rejects.toMatchObject({ code: "range_too_wide" });
    await expect(listSystemLogs(op, { requestId: "x; drop table" })).rejects.toMatchObject({ name: "ZodError" });

    const audits = await platform.select().from(auditLog).where(eq(auditLog.action, "logs.list")).orderBy(desc(auditLog.id));
    expect(audits).toHaveLength(9);
    expect(audits.every((a) => a.actorUserId === op.userId)).toBe(true);
    expect(JSON.parse(audits.at(-1)!.reason!)).toMatchObject({ from: base.from, to: base.to });
    // The diagnostic stream never contains the audit of its own reads.
    expect((await listSystemLogs(op, base)).items.some((e) => e.message.includes("logs.list"))).toBe(false);
  });

  it("the provider of a link narrows the list to its own events and is named in the audit", async () => {
    const op = await reader();
    const at = new Date("2026-10-06T10:00:00Z");
    await event({ time: at });
    await event({ time: at }, { provider: "autolaris" });
    const mine = await event({ time: at }, { provider: "mengantar" });
    const { items, levels } = await listSystemLogs(op, { from: new Date(at.getTime() - 60_000).toISOString(), to: new Date(at.getTime() + 60_000).toISOString(), provider: "mengantar" });
    expect(items.map((e) => e.id)).toEqual([mine]);
    expect(levels.error).toBe(1);
    const [read] = await platform.select().from(auditLog).where(eq(auditLog.action, "logs.list"));
    expect(JSON.parse(read!.reason!)).toMatchObject({ provider: "mengantar" });
  });

  it("a bar holds exactly the rows of its own from and to, text is found only inside the range, and the typed text is not audited", async () => {
    const op = await reader();
    const t0 = new Date("2026-10-06T10:00:00Z");
    const at = (m: number) => new Date(t0.getTime() + m * 60_000);
    for (const m of [0, 4.9, 5, 5, 61, 119.99]) await event({ time: at(m), level: m === 5 ? "error" : "warn", message: `kejadian ${m} Bearer abcdefghijklmnop1234567890` });
    await event({ time: at(120), message: "kejadian di luar" });
    const base = { from: at(0).toISOString(), to: at(120).toISOString() };
    const list = await listSystemLogs(op, base);
    expect(list.items).toHaveLength(6);
    expect(list.bars.reduce((n, b) => n + b.count, 0)).toBe(6);
    expect(list.levels).toMatchObject({ warn: 4, error: 2 });
    for (const b of list.bars.filter((x) => x.count)) expect((await listSystemLogs(op, { from: b.from.toISOString(), to: b.to.toISOString() })).items).toHaveLength(b.count);
    const errors = await listSystemLogs(op, { ...base, level: "error" });
    expect([errors.bars.reduce((n, b) => n + b.count, 0), errors.levels.warn]).toEqual([2, 4]);
    expect((await listSystemLogs(op, { ...base, q: "KEJADIAN 61" })).items).toHaveLength(1);
    expect((await listSystemLogs(op, { ...base, q: "luar" })).items).toEqual([]);
    expect((await listSystemLogs(op, { ...base, q: "abcdefghijklmnop" })).items).toEqual([]); // redacted before it was stored
    expect(JSON.stringify(list)).not.toContain("abcdefghijklmnop");
    const audits = await platform.select().from(auditLog).where(eq(auditLog.action, "logs.list"));
    expect(audits.some((a) => a.reason!.includes("KEJADIAN"))).toBe(false);
  });

  it("detail returns correlated events and the page/module mapping, or null when unknown", async () => {
    const op = await reader();
    const a = await event({ module: "checkout" }, { request_id: "req-cccccccc" });
    const b = await event({ module: "storefront.cart", level: "warn" }, { request_id: "req-cccccccc" });
    await event({ module: "auth" }, { request_id: "req-other000" });
    const unmapped = await event({ module: "mystery" }, { request_id: undefined });

    const d = (await getSystemLog(op, a))!;
    expect(d.event.id).toBe(a);
    expect(d.related.map((e) => e.id)).toEqual([b]);
    expect(d.mapping).toEqual({ pageId: "SF-07", label: "Checkout" });

    const u = (await getSystemLog(op, unmapped))!;
    expect(u.related).toEqual([]);
    expect(u.mapping).toBeNull();

    expect(await getSystemLog(op, 999_999)).toBeNull();
    expect(await getSystemLog(op, -1)).toBeNull();
    const reads = await platform.select().from(auditLog).where(eq(auditLog.action, "logs.read"));
    expect(reads.map((r) => r.reason)).toEqual([`event:${a}`, `event:${unmapped}`, "event:999999"]);
  });
});

describe("sink throttle (T-153, OBS-5 backpressure)", () => {
  it("keeps a bounded number of events per key and window and reports the skipped ones on the next write", () => {
    const t = new SinkThrottle(3, 60_000, 2);
    const at = 120_000; // start of a window
    const takes = Array.from({ length: 10 }, (_, i) => t.take("warn|api.payments|autolaris.callback|binding", at + i));
    expect(takes.map((r) => r.write)).toEqual([true, true, true, false, false, false, false, false, false, false]);
    // Another key in the same window has its own budget.
    expect(t.take("warn|api.shipping|mengantar.webhook|unauthorized", at)).toEqual({ write: true, suppressed: 0 });
    // Past maxKeys distinct keys a new key is not written (stdout only).
    expect(t.take("error|checkout||ECONNREFUSED", at)).toEqual({ write: false, suppressed: 0 });
    // Next window: the first write of the flooded key carries the 7 it skipped; the count then starts again.
    expect(t.take("warn|api.payments|autolaris.callback|binding", at + 60_000)).toEqual({ write: true, suppressed: 7 });
    expect(t.take("warn|api.payments|autolaris.callback|binding", at + 60_001)).toEqual({ write: true, suppressed: 0 });
    // A key with nothing skipped is forgotten at the window change, which frees its slot.
    expect(t.take("error|checkout||ECONNREFUSED", at + 60_002)).toEqual({ write: true, suppressed: 0 });
  });

  it("carries skipped events into the next window only, so a key that does not come back holds neither a count nor a slot", () => {
    const t = new SinkThrottle(1, 60_000, 2);
    expect(t.take("a", 600_000).write).toBe(true); // window 10
    expect(t.take("a", 600_001).write).toBe(false); // one skipped
    expect(t.take("b", 660_000).write).toBe(true); // window 11: "a" is carried, so the two slots are taken
    expect(t.take("c", 660_001).write).toBe(false);
    // Window 12: "a" did not come back in window 11, so it is gone with its count and two new keys fit.
    expect(t.take("c", 720_000)).toEqual({ write: true, suppressed: 0 });
    expect(t.take("d", 720_001)).toEqual({ write: true, suppressed: 0 });
    const u = new SinkThrottle(1, 60_000, 10);
    u.take("a", 600_000);
    u.take("a", 600_001);
    u.take("b", 660_000);
    expect(u.take("a", 720_000)).toEqual({ write: true, suppressed: 0 }); // not reported two windows late
  });

  it("stores the skipped count on the next admitted event of the key", async () => {
    const t = new SinkThrottle(1, 60_000);
    const at = (ms: number) => ({ level: "warn" as const, message: "refused", module: "api.payments", environment: "test", time: new Date(ms), fields: { operation: "autolaris.callback", code: "binding" } });
    expect(t.admit(at(120_000))).not.toBeNull();
    expect(t.admit(at(120_001))).toBeNull();
    expect(t.admit(at(120_002))).toBeNull();
    const id = await recordLogEvent(db, t.admit(at(180_000))!);
    const [row] = await platform.select().from(systemLog).where(eq(systemLog.id, id));
    expect(row!.fields).toMatchObject({ suppressed: 2, code: "binding" });
  });
});

describe("page/module map covers every route (ARCH-5)", () => {
  it("maps each page.tsx/route.ts under apps/web/src/app to a known module", () => {
    const root = fileURLToPath(new URL("../../../apps/web/src/app/", import.meta.url));
    const routes: string[] = [];
    const walk = (dir: string, rel: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(`${dir}${e.name}/`, `${rel}/${e.name}`);
        else if (/^(page|route)\.tsx?$/.test(e.name)) routes.push(`/app${rel}/${e.name.replace(/\.tsx?$/, "")}`);
      }
    };
    walk(root, "");
    // Pages that deliberately have no Log System module: the marketing root and the dev-only outbox viewer.
    const exempt: Record<string, true> = {
      "/app/(platform)/page": true,
      "/app/(public-services)/dev/outbox/page": true,
      "/app/(public-services)/dev/outbox/[id]/route": true,
    };
    const unmapped = routes.filter((r) => !exempt[r] && moduleForRoute(r) === "unknown");
    expect(routes.length).toBeGreaterThan(40);
    expect(unmapped).toEqual([]);
    for (const r of routes) {
      const m = moduleForRoute(r);
      if (m !== "unknown") expect(MODULE_MAP[m], `${r} → ${m}`).toBeDefined();
    }
  });
});
