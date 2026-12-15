import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reviewAffiliate, revokeCode, revokeLink } from "../src/affiliate/accounts.ts";
import { applyToStore, reviewMembership } from "../src/affiliate/membership.ts";
import { blockAffiliate, saveAffiliatePolicy, unblockAffiliate } from "../src/affiliate/seller.ts";
import { freezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { withStore } from "../src/platform/tenant.ts";
import { job, variant } from "../src/schema.ts";
import { affiliateOffer } from "../src/affiliate/schema-affiliate.ts";
import { addVariant } from "../src/seller/commerce/catalog.ts";
import { admin, db, DEFAULT_OPERATOR_CAPABILITIES, makeOperator, makeStore, platform } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { attributionOf, buy, code, link, makeAffiliate, member, openStore, optIn, plantClick, resetFixtures } from "./t52-fixtures.ts";

// D-50 (T-52 deferred review P3s): the order transaction decides the attribution once. `affiliate_resolve_core` runs at the plan and again at the record;
// an eligibility change committed in between used to change the result and fail the order. And a stock count crossing zero no longer touches the affiliate
// offer row inside the order, where two orders on variants of one product deadlocked.
billingTestSetup();
beforeEach(resetFixtures);

async function world() {
  const s = await makeStore("toko-a", { price: 100_000, stock: 200 });
  await openStore(s, 1_000);
  const offerId = await optIn(s); // an affiliate_offer row for the product
  const a = await makeAffiliate();
  await member(a, s);
  const c = await code(a, "HEMAT10");
  return { s, a, c, offerId };
}
const window = () => ({ capturedAt: new Date(Date.now() - 60_000), expiresAt: new Date(Date.now() + 3_600_000) });

/**
 * A barrier that pauses every order at one point of its transaction: `ORDER_RECORD` (the plan done, `writeOrderFinancials` about to insert the line
 * financials, right before the record) or `ORDER_LINE_RATES` (the resolver done, the first `affiliate_line_rate` about to read the global policy, before
 * any seller-policy row lock).
 */
const ORDER_RECORD = sql`lock table order_financials in share mode`;
const ORDER_LINE_RATES = sql`lock table affiliate_policy in access exclusive mode`;
async function hold(barrierLock = ORDER_RECORD) {
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  let ready!: (pid: number) => void;
  let failed!: (e: unknown) => void;
  const locked = new Promise<number>((res, rej) => ((ready = res), (failed = rej)));
  const barrier = admin.transaction(async (tx) => {
    await tx.execute(barrierLock);
    const [row] = await tx.execute(sql`select pg_backend_pid() as pid`);
    ready(Number(row!.pid));
    await released;
  });
  void barrier.catch(failed);
  const pid = await locked;
  return { pid, release: async () => (release(), await barrier) };
}
/** The sessions whose lock wait is on `pid`, each with everything it waits for. */
async function waitingOn(pid: number): Promise<{ pid: number; blockers: number[] }[]> {
  const rows = await platform.execute(sql`select a.pid, pg_blocking_pids(a.pid) as blockers from pg_stat_activity a
    where a.datname = current_database() and ${pid}::integer = any(pg_blocking_pids(a.pid))`);
  return rows.map((r) => ({ pid: Number(r.pid), blockers: (r.blockers as number[]).map(Number) }));
}
/** Wait until exactly one session (the order) is stopped at the barrier; its backend pid. */
async function pausedOrder(barrierPid: number): Promise<number> {
  let orderPid = 0;
  await vi.waitFor(async () => {
    const w = await waitingOn(barrierPid);
    expect(w, "one order stopped at the barrier").toHaveLength(1);
    orderPid = w[0]!.pid;
  }, { timeout: 5_000, interval: 10 });
  return orderPid;
}

/** Run `act` while one order (`sale`) is paused at the barrier: the act must wait for the order itself (not for the barrier), never commit first. */
async function raceOrder<T>(sale: () => Promise<T>, act: () => Promise<unknown>, barrierLock = ORDER_RECORD): Promise<T> {
  const h = await hold(barrierLock);
  const order = sale();
  void order.catch(() => {});
  let racer: Promise<unknown> | undefined;
  try {
    const orderPid = await pausedOrder(h.pid);
    racer = act();
    void racer.catch(() => {});
    await vi.waitFor(async () => {
      const w = await waitingOn(orderPid);
      expect(w, "the writer waits for the order").toHaveLength(1);
      expect(w[0]!.blockers, "and not for the barrier").not.toContain(h.pid);
    }, { timeout: 5_000, interval: 10 });
  } finally {
    await h.release();
    await Promise.allSettled([order, ...(racer ? [racer] : [])]);
  }
  await racer;
  return order;
}

describe("D-50: one attribution decision per order transaction", () => {
  it("a block of the chosen affiliate waits for an order between its plan and its record; the order keeps its attribution and the next one has none", async () => {
    const { s, a, c } = await world();
    const o = await raceOrder(() => buy(s, { code: c.code }), () => blockAffiliate(s.owner, { affiliateId: a.affiliateId, reason: "uji balapan" }));
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    expect(await attributionOf((await buy(s, { code: c.code })).orderId)).toBeUndefined();
  });

  it("a revoke of the chosen code, or of the link of the chosen click, waits for the order the same way", async () => {
    const { s, a, c } = await world();
    const byCode = await raceOrder(() => buy(s, { code: c.code }), () => revokeCode(db, a.affiliateId, c.id));
    expect(await attributionOf(byCode.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    const l = await link(a, s);
    const k = await plantClick(a, s, l.id, window());
    const byLink = await raceOrder(() => buy(s, { clicks: [k] }), () => revokeLink(db, a.affiliateId, l.id));
    expect(await attributionOf(byLink.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "link", clickId: k });
    expect(await attributionOf((await buy(s, { clicks: [k] })).orderId)).toBeUndefined();
  });

  it("an unblock that would make a newer click win waits too: the order stays with the affiliate it planned with", async () => {
    const { s, a } = await world();
    const y = await makeAffiliate({ name: "Afiliasi Dua" });
    await member(y, s);
    const la = await link(a, s);
    const ly = await link(y, s);
    const older = await plantClick(a, s, la.id, { capturedAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() + 3_600_000) });
    const newer = await plantClick(y, s, ly.id, window());
    await blockAffiliate(s.owner, { affiliateId: y.affiliateId, reason: "uji blokir" });
    const o = await raceOrder(() => buy(s, { clicks: [older, newer] }), () => unblockAffiliate(s.owner, y.affiliateId));
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, clickId: older });
    expect(await attributionOf((await buy(s, { clicks: [older, newer] })).orderId)).toMatchObject({ affiliateId: y.affiliateId, clickId: newer });
  });

  it("a membership reactivation, or an automatic approval, that would make a newer click win waits for the order too", async () => {
    const { s, a } = await world();
    const older = await plantClick(a, s, (await link(a, s)).id, { capturedAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() + 3_600_000) });
    // Y clicked, then the store suspended Y; the owner reactivates Y while an order is between its plan and its record.
    const y = await makeAffiliate({ name: "Afiliasi Dua" });
    const ym = await member(y, s);
    const byY = await plantClick(y, s, (await link(y, s)).id, window());
    await reviewMembership(s.owner, { membershipId: ym, to: "suspended", reason: "uji tangguh" });
    const o1 = await raceOrder(() => buy(s, { clicks: [older, byY] }), () => reviewMembership(s.owner, { membershipId: ym, to: "active" }));
    expect(await attributionOf(o1.orderId)).toMatchObject({ affiliateId: a.affiliateId, clickId: older });
    // Z clicked without being a member; the store now admits applicants automatically and Z applies during the order.
    await saveAffiliatePolicy(s.owner, { participation: "open", defaultRateBps: 1_000, autoApprove: true });
    const z = await makeAffiliate({ name: "Afiliasi Tiga" });
    const byZ = await plantClick(z, s, (await link(z, s)).id, window());
    const o2 = await raceOrder(() => buy(s, { clicks: [older, byZ] }), () => applyToStore(db, z.affiliateId, { noticeVersion: 1, storeId: s.storeId }));
    expect(await attributionOf(o2.orderId)).toMatchObject({ affiliateId: a.affiliateId, clickId: older });
    expect(await attributionOf((await buy(s, { clicks: [older, byZ] })).orderId)).toMatchObject({ affiliateId: z.affiliateId, clickId: byZ });
  });

  it("an operator reactivating another affiliate's account, which would make its newer click win, waits for the order in every store it belongs to", async () => {
    const { s, a } = await world();
    const older = await plantClick(a, s, (await link(a, s)).id, { capturedAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() + 3_600_000) });
    const y = await makeAffiliate({ name: "Afiliasi Dua" });
    await member(y, s);
    const byY = await plantClick(y, s, (await link(y, s)).id, window());
    const op = await makeOperator([...DEFAULT_OPERATOR_CAPABILITIES, "affiliate.accounts.review"]);
    await reviewAffiliate(op, { affiliateId: y.affiliateId, to: "suspended", reason: "uji tangguh akun" });
    const o = await raceOrder(() => buy(s, { clicks: [older, byY] }), () => reviewAffiliate(op, { affiliateId: y.affiliateId, to: "active" }));
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, clickId: older });
    expect(await attributionOf((await buy(s, { clicks: [older, byY] })).orderId)).toMatchObject({ affiliateId: y.affiliateId, clickId: byY });
  });

  it("a programme freeze waits for the order; a frozen store then places referral orders without any attribution (never a failed order)", async () => {
    const { s, a } = await world();
    const l = await link(a, s);
    const k = await plantClick(a, s, l.id, window());
    const op = await makeOperator([...DEFAULT_OPERATOR_CAPABILITIES, "affiliate.programme.freeze"]);
    // Paused after its resolver read "not frozen" and before its line rates share-lock the seller policy row the freeze guard locks: only the
    // eligibility lock makes the freeze wait here.
    const o = await raceOrder(() => buy(s, { clicks: [k] }), () => freezeAffiliateProgramme(op, { storeId: s.storeId, reason: "uji tunggakan" }), ORDER_LINE_RATES);
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "link" });
    const frozen = await buy(s, { clicks: [k] });
    expect(frozen.orderId).toBeGreaterThan(o.orderId);
    expect(await attributionOf(frozen.orderId)).toBeUndefined();
  });
});

describe("D-50: the writers' wait is bounded", () => {
  it("a block and an automatic approval behind an order held past 5 s are refused with busy; the order completes with its attribution", async () => {
    const { s, a, c } = await world();
    await saveAffiliatePolicy(s.owner, { participation: "open", defaultRateBps: 1_000, autoApprove: true });
    const z = await makeAffiliate({ name: "Afiliasi Tiga" });
    const h = await hold();
    const order = buy(s, { code: c.code });
    void order.catch(() => {});
    try {
      await pausedOrder(h.pid);
      const started = Date.now();
      const [blocked, applied] = await Promise.allSettled([
        blockAffiliate(s.owner, { affiliateId: a.affiliateId, reason: "uji sibuk" }),
        applyToStore(db, z.affiliateId, { noticeVersion: 1, storeId: s.storeId }),
      ]);
      expect(Date.now() - started).toBeGreaterThanOrEqual(4_900);
      expect(blocked).toMatchObject({ status: "rejected", reason: { code: "busy" } });
      expect(applied).toMatchObject({ status: "rejected", reason: { code: "busy" } });
    } finally {
      await h.release();
    }
    expect(await attributionOf((await order).orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
  }, 20_000);
});

describe("D-50: the stock touch is not part of the order's stock updates", () => {
  it("two orders on variants of one product that both take the stock to zero do not deadlock; the sell-out reaches the offer through a job", async () => {
    const { s, offerId } = await world();
    const v1 = s.variantId;
    const v2 = await addVariant(s.owner, s.productId, { title: "Merah", price: 100_000, stock: 1, weightGrams: 500 });
    await admin.update(variant).set({ stock: 1 }).where(inArray(variant.id, [v1, v2]));
    const revision = async () => (await platform.select({ r: affiliateOffer.revision }).from(affiliateOffer).where(eq(affiliateOffer.id, offerId)))[0]!.r;
    const before = await revision();
    const take = (tx: Parameters<Parameters<typeof withStore>[2]>[0], id: number) =>
      tx.update(variant).set({ stock: sql`${variant.stock} - 1` }).where(and(eq(variant.storeId, s.storeId), eq(variant.id, id), gte(variant.stock, 1)));
    const gate = () => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; };
    const [aTookV1, aMay, bMay] = [gate(), gate(), gate()];
    let aPid = 0;
    let bTook = false;
    // Order A buys v1 then v2 (ascending, as placeOrder does); order B buys v2 alone and takes it to zero while A holds v1.
    const orderA = withStore(db, s.storeId, async (tx) => {
      aPid = Number((await tx.execute(sql`select pg_backend_pid() as pid`))[0]!.pid);
      await take(tx, v1);
      aTookV1.open();
      await aMay.p;
      await take(tx, v2);
    });
    void orderA.catch(() => {});
    await aTookV1.p;
    const orderB = withStore(db, s.storeId, async (tx) => {
      await take(tx, v2); // with the stock touch inside the order: waits for A's lock on the offer row
      bTook = true;
      await bMay.p;
    });
    void orderB.catch(() => {});
    // B either finished its update (no offer lock) or is blocked behind A (the old trigger): then A's next update closes the cycle.
    await vi.waitFor(async () => expect(bTook || (await waitingOn(aPid)).length > 0).toBe(true), { timeout: 5_000, interval: 10 });
    aMay.open();
    bMay.open();
    const results = await Promise.allSettled([orderA, orderB]);
    const failures = results.flatMap((r) => (r.status === "rejected" ? [String((r.reason as { cause?: { code?: string } }).cause?.code ?? r.reason)] : []));
    expect(failures, "no deadlock").toEqual([]);
    // Nothing touched the offer inside the orders; the sell-out left an ID-only job per product and transaction for the worker.
    expect(await revision()).toBe(before);
    const stockJobs = await platform.select().from(job).where(and(eq(job.kind, "affiliate.offer.stock"), eq(job.storeId, s.storeId)));
    expect(stockJobs.length).toBeGreaterThanOrEqual(1);
    expect(stockJobs.every((j) => JSON.stringify(j.payload) === JSON.stringify({ productId: s.productId }))).toBe(true);
  });
});
