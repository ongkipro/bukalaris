import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { authenticateChannel, createChannel, createEmptyCart } from "../src/storefront/channels.ts";
import {
  idempotent,
  purgeIdempotency,
  RL_STOREFRONT_API,
  storefrontBadTokenBlocked,
  storefrontBadTokenHit,
  storefrontChannelHit,
} from "../src/storefront/idempotency.ts";
import { getCart, setCartLine } from "../src/storefront/storefront.ts";
import { admin, db, makeStore, platform } from "./helpers.ts";

// T-16/T-19: Storefront API replay (`Idempotency-Key`) and RL-STOREFRONT-API.
async function channelOf(slug: string) {
  const s = await makeStore(slug);
  const { token } = await createChannel(s.owner, { name: `Channel ${slug}`, origin: "https://shop.example", returnPath: "/thanks" });
  const auth = await authenticateChannel(db, `Bearer ${token}`);
  if (!auth.ok) throw new Error("channel denied");
  return { s, auth };
}
const KEY = "retry-key-0123456789";
const code = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string }) => e.code);

describe("T-16/T-19 Idempotency-Key on Storefront API mutations", () => {
  it("a retried add-to-cart with the same key and body changes the cart once and replays the first result; another body is refused", async () => {
    const { s, auth } = await channelOf("toko-a");
    const cartId = await createEmptyCart(auth.scope);
    const variantId = String(s.variantId);
    const add = (key: string | null, quantity: number) =>
      idempotent(auth.scope, { channelId: auth.channel.id, operation: `addCartItem:${cartId}`, key, request: JSON.stringify({ variant_id: variantId, quantity }) }, async (scope) => {
        await setCartLine(scope, cartId, { variantId, quantity }, "add");
        return { status: 200, body: { lines: (await getCart(scope, cartId)).lines.map((l) => l.quantity) } };
      });
    const first = await add(KEY, 2);
    const again = await add(KEY, 2);
    expect(first).toEqual({ status: 200, body: { lines: [2] }, replayed: false });
    expect(again).toEqual({ status: 200, body: { lines: [2] }, replayed: true });
    expect((await getCart(auth.scope, cartId)).lines.map((l) => l.quantity)).toEqual([2]);
    expect(await code(add(KEY, 3))).toBe("idempotency_conflict");
    expect(await code(add("short", 1))).toBe("invalid_idempotency_key");
    await add(null, 1); // no key: runs every time
    await add(null, 1);
    expect((await getCart(auth.scope, cartId)).lines.map((l) => l.quantity)).toEqual([4]);
  });

  it("a failed mutation stores nothing, so the retry runs again; concurrent duplicates run once", async () => {
    const { auth } = await channelOf("toko-a");
    const k = (key: string) => ({ channelId: auth.channel.id, operation: "createCart", key, request: "{}" });
    let runs = 0;
    expect(await code(idempotent(auth.scope, k(KEY), async () => { runs++; throw Object.assign(new Error("boom"), { code: "boom" }); }))).toBe("boom");
    const ok = await idempotent(auth.scope, k(KEY), async () => ({ status: 201, body: { run: ++runs } }));
    expect(ok).toMatchObject({ status: 201, body: { run: 2 }, replayed: false });
    const twin = "concurrent-key-0123456789";
    const results = await Promise.all([1, 2, 3].map(() => idempotent(auth.scope, k(twin), async (scope) => ({ status: 201, body: { cart: await createEmptyCart(scope) } }))));
    expect(new Set(results.map((r) => (r.body as { cart: string }).cart)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
  });

  it("keys are scoped by store: another store's channel with the same key runs its own mutation and never sees the first result", async () => {
    const a = await channelOf("toko-a");
    const b = await channelOf("toko-b");
    const run = (c: typeof a) => idempotent(c.auth.scope, { channelId: c.auth.channel.id, operation: "createCart", key: KEY, request: "{}" }, async (scope) => ({ status: 201, body: { store: scope.storeId } }));
    expect((await run(a)).body).toEqual({ store: a.s.storeId });
    expect(await run(b)).toEqual({ status: 201, body: { store: b.s.storeId }, replayed: false });
    // Row-level security: store B's context reads none of store A's records.
    const seen = await b.auth.scope.exec.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${String(b.s.storeId)}, true)`);
      return tx.execute(sql`select store_id from storefront_idempotency`);
    });
    expect(seen.map((r) => Number(r.store_id))).toEqual([b.s.storeId]);
  });

  it("two channels of one store keep separate keys; a duplicate waiting on a failing first request takes the claim and runs", async () => {
    const { s, auth } = await channelOf("toko-a");
    const { token } = await createChannel(s.owner, { name: "Channel kedua", origin: "https://other.example", returnPath: "/thanks" });
    const second = await authenticateChannel(db, `Bearer ${token}`);
    if (!second.ok) throw new Error("channel denied");
    const once = (c: typeof auth, tag: string) => idempotent(c.scope, { channelId: c.channel.id, operation: "createCart", key: KEY, request: "{}" }, async () => ({ status: 201, body: { tag } }));
    expect((await once(auth, "one")).body).toEqual({ tag: "one" });
    expect(await once(second, "two")).toEqual({ status: 201, body: { tag: "two" }, replayed: false });

    const k = { channelId: auth.channel.id, operation: "createCart", key: "failing-first-0123456789", request: "{}" };
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = idempotent(auth.scope, k, async () => { await gate; throw Object.assign(new Error("first failed"), { code: "first_failed" }); });
    await new Promise((r) => setTimeout(r, 200)); // the first holds its uncommitted claim
    const waiter = idempotent(auth.scope, k, async () => ({ status: 201, body: { by: "waiter" } }));
    await new Promise((r) => setTimeout(r, 200));
    release();
    expect(await code(first)).toBe("first_failed");
    expect(await waiter).toEqual({ status: 201, body: { by: "waiter" }, replayed: false });
  });

  it("a duplicate waits at most 5 s on an unfinished first request, then gets idempotency_in_progress", async () => {
    const { auth } = await channelOf("toko-a");
    const k = { channelId: auth.channel.id, operation: "createCart", key: "slow-first-0123456789", request: "{}" };
    const first = idempotent(auth.scope, k, async () => { await new Promise((r) => setTimeout(r, 6500)); return { status: 201, body: { slow: true } }; });
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    expect(await code(idempotent(auth.scope, k, async () => ({ status: 201, body: {} })))).toBe("idempotency_in_progress");
    expect(Date.now() - started).toBeLessThan(6000);
    expect((await first).body).toEqual({ slow: true });
    expect((await idempotent(auth.scope, k, async () => ({ status: 201, body: {} }))).replayed).toBe(true);
  }, 20_000);

  it("the cleanup purges records older than 24 hours only", async () => {
    const { auth } = await channelOf("toko-a");
    for (const key of ["old-key-0123456789ab", "new-key-0123456789ab"])
      await idempotent(auth.scope, { channelId: auth.channel.id, operation: "createCart", key, request: "{}" }, async () => ({ status: 201, body: {} }));
    await admin.execute(sql`update storefront_idempotency set created_at = now() - interval '25 hours' where key = 'old-key-0123456789ab'`);
    expect(await purgeIdempotency(platform)).toBe(1);
    expect((await admin.execute(sql`select key from storefront_idempotency`)).map((r) => r.key)).toEqual(["new-key-0123456789ab"]);
  });
});

describe("T-16/T-19 RL-STOREFRONT-API", () => {
  it("a channel over its per-minute budget is refused with a retry time", async () => {
    const { auth } = await channelOf("toko-a");
    for (let i = 0; i < RL_STOREFRONT_API.channel.limit; i++) expect((await storefrontChannelHit(db, auth.channel.id, "read")).allowed).toBe(true);
    const over = await storefrontChannelHit(db, auth.channel.id, "read");
    expect(over.allowed).toBe(false);
    expect(over.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(over.retryAfterSec).toBeLessThanOrEqual(RL_STOREFRONT_API.channel.windowSec);
  });

  it("an IP is blocked after its failed-token budget; other IPs and requests without an IP are not", async () => {
    for (let i = 0; i < RL_STOREFRONT_API.badToken.limit - 1; i++) await storefrontBadTokenHit(db, "203.0.113.9");
    expect(await storefrontBadTokenBlocked(db, "203.0.113.9")).toBeNull();
    await storefrontBadTokenHit(db, "203.0.113.9");
    const wait = await storefrontBadTokenBlocked(db, "203.0.113.9");
    expect(wait).toBeGreaterThanOrEqual(1);
    expect(wait).toBeLessThanOrEqual(RL_STOREFRONT_API.badToken.windowSec);
    expect(await storefrontBadTokenBlocked(db, "203.0.113.10")).toBeNull();
    expect(await storefrontBadTokenBlocked(db, undefined)).toBeNull();
  });
});
