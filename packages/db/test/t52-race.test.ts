import { readdir, readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { revokeCode, revokeLink } from "../src/affiliate/accounts.ts";
import { openCase } from "../src/ops/accounts-governance-cases.ts";
import { setAffiliateSuspension } from "../src/ops/accounts-governance-support.ts";
import { applyToStore, reviewMembership } from "../src/affiliate/membership.ts";
import { blockAffiliate, optInProduct, saveAffiliatePolicy, setOfferRate, setOfferStatus, unblockAffiliate } from "../src/affiliate/seller.ts";
import { freezeAffiliateProgramme } from "../src/ops/affiliate-arrears.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { withStore } from "../src/platform/tenant.ts";
import { job, media, product, variant } from "../src/schema.ts";
import { affiliateOffer } from "../src/affiliate/schema-affiliate.ts";
import { addVariant, lockProduct, updateProduct, updateVariant } from "../src/seller/commerce/catalog.ts";
import { saveAccessNote } from "../src/seller/commerce/digital.ts";
import { updateProductFeedAttributes } from "../src/seller/commerce/taxonomy.ts";
import { moveMediaUp, removeProductMedia, updateMediaAlt } from "../src/storefront/content.ts";
import { admin, db, DEFAULT_OPERATOR_CAPABILITIES, makeOperator, makeStore, platform } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { attributionOf, buy, code, finLines, link, makeAffiliate, member, openStore, optIn, plantClick, resetFixtures } from "./t52-fixtures.ts";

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
    const op = await makeOperator([...DEFAULT_OPERATOR_CAPABILITIES, "affiliate.accounts.review", "cases.write"]);
    const c = await openCase(op, { subjectKind: "affiliate", subjectId: String(y.affiliateId), title: "uji tangguh akun", reason: "laporan penyalahgunaan" });
    const review = (suspend: boolean) => setAffiliateSuspension(op, y.affiliateId, { caseRef: c.caseNumber, reasonCode: "abuse_report", reason: "uji tangguh akun", idempotencyKey: `t52-race-${suspend}-${y.affiliateId}`, suspend });
    await review(true);
    const o = await raceOrder(() => buy(s, { clicks: [older, byY] }), () => review(false));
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

// T-139 (D-64 follow-up): a price edit, a new variant and an image write touched the product's affiliate offer inside the seller's save, so the save
// waited for every order that held the offer shared, as long as orders kept coming. They now leave the job a stock count crossing zero leaves (D-50).
const drainJobs = async () => {
  for (let i = 0; i < 8; i++) if ((await runOnce(platform, { workerId: "t139" })).length === 0) break;
};
describe("T-139: seller saves and the worker do not wait without bound for orders that hold the product's affiliate offer", () => {
  it("a price edit, a new variant, an image move and an image removal commit while an order holds the offer; the worker skips the held offer and touches it later; the offer's own writers answer busy after 5 s (T-139, D-67)", async () => {
    const { s, offerId } = await world();
    const image = { storeId: s.storeId, productId: s.productId, alt: "", mime: "image/webp" as const, bytes: 1, width: 1, height: 1 };
    const [first, second] = await admin.insert(media).values([{ ...image, position: 0 }, { ...image, position: 1 }]).returning({ id: media.id });
    await drainJobs(); // the setup's own touches and projection
    const revision = async () => (await admin.select({ r: affiliateOffer.revision }).from(affiliateOffer).where(eq(affiliateOffer.id, offerId)))[0]!.r;
    const touches = () => admin.select({ id: job.id, key: job.key }).from(job).where(and(eq(job.kind, "affiliate.offer.stock"), eq(job.storeId, s.storeId), eq(job.status, "pending")));
    const before = await revision();
    // An order in flight holds the offer shared (D-64 step 7) until it commits: here an admin transaction holds it.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let ready!: () => void;
    let failed!: (e: unknown) => void;
    const locked = new Promise<void>((res, rej) => ((ready = res), (failed = rej)));
    const order = admin.transaction(async (tx) => {
      await tx.execute(sql`select id from affiliate_offer where id = ${offerId} for share`);
      ready();
      await released;
    });
    void order.catch(failed);
    await locked;
    const saves: Promise<unknown>[] = [];
    try {
      // Each save commits while the offer is held. With the touch inside the save, each would wait until the order commits.
      const within = (p: Promise<unknown>) => (saves.push(p), Promise.race([p.then(() => "committed"), sleep(3_000).then(() => "waiting for the order")]));
      expect(await within(updateVariant(s.owner, s.variantId, { title: "Varian baru", price: 120_000, weightGrams: 500 })), "a price edit").toBe("committed");
      expect(await within(addVariant(s.owner, s.productId, { title: "Merah", price: 90_000, stock: 1, weightGrams: 500 })), "a new variant").toBe("committed");
      expect(await within(moveMediaUp(s.owner, second!.id)), "an image move").toBe("committed");
      expect(await within(removeProductMedia(s.owner, first!.id)), "an image removal").toBe("committed");
      const left = await touches();
      expect(left, "one touch job per save").toHaveLength(4);
      // The projection reads an image's id and position, never its alt text: an alt edit leaves no touch.
      await updateMediaAlt(s.owner, second!.id, "Kaos tampak depan");
      expect(await touches(), "an alt edit leaves no touch").toHaveLength(4);
      // The worker serves every store, so it does not wait for the order either: it skips the held offer and leaves each touch for later.
      expect(await Promise.race([drainJobs().then(() => "returned"), sleep(3_000).then(() => "waiting for the order")]), "the worker").toBe("returned");
      expect(await revision(), "nothing touched the held offer").toBe(before);
      const later = await touches();
      expect(later.map((t) => t.key).sort(), "each touch left for later, once").toEqual(left.map((t) => `stock:${s.productId}:after:${t.id}`).sort());
      // The offer's own writers wait at most 5 s for the order, then answer busy, as a product save does.
      const busy = (p: Promise<unknown>) => (saves.push(p), Promise.race([p.then(() => "saved", (e: { code?: string }) => e.code ?? String(e)), sleep(9_000).then(() => "waiting for the order")]));
      expect(
        await Promise.all([busy(setOfferStatus(s.owner, { offerId, status: "paused" })), busy(setOfferRate(s.owner, { offerId, rateBps: 1_500 })), busy(optInProduct(s.owner, { productId: s.productId, rateBps: null }))]),
        "pause, rate and opt-in",
      ).toEqual(["busy", "busy", "busy"]);
    } finally {
      release();
      await Promise.allSettled([order, ...saves]);
    }
    // After the order commits, the touches left for later run (made due here instead of waiting 30 s) and grow the revision.
    await admin.update(job).set({ nextAttemptAt: new Date() }).where(and(eq(job.kind, "affiliate.offer.stock"), eq(job.storeId, s.storeId), eq(job.status, "pending")));
    await drainJobs();
    expect(await touches(), "nothing left").toEqual([]);
    expect(await revision()).toBeGreaterThan(before);
  }, 30_000);
});

// D-64 (G5): `affiliate_line_rate` reads the product's status. Before D-64 nothing locked the product row, so an archive committed between the plan and
// the record turned the record's rate for a product on the store default rate (no offer row to share-lock) into 0, and the order failed ("a line rate
// … does not match"). The order transaction now share-locks the cart's products when it reads them, before any variant lock.
describe("D-64: the order share-locks its products before its stock updates", () => {
  async function defaultRateWorld() {
    const s = await makeStore("toko-a", { price: 100_000, stock: 200 });
    await openStore(s, 1_000); // no offer row: the product earns the store default (D-38 B)
    const a = await makeAffiliate();
    await member(a, s);
    const c = await code(a, "HEMAT10");
    const [p] = await platform.select({ title: product.title, slug: product.slug }).from(product).where(eq(product.id, s.productId));
    return { s, a, c, edit: (over: Record<string, unknown>) => updateProduct(s.owner, s.productId, { title: p!.title, slug: p!.slug, ...over }) };
  }
  const statusOf = async (productId: number) => (await platform.select({ status: product.status }).from(product).where(eq(product.id, productId)))[0]!.status;

  it("an archive of a product on the store default rate waits for an order between its plan and its record; the order keeps its rate and its attribution", async () => {
    const { s, a, c, edit } = await defaultRateWorld();
    const o = await raceOrder(() => buy(s, { code: c.code }), () => edit({ status: "archived" }));
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    expect((await finLines(o.orderId)).map((l) => l.commissionRateBps)).toEqual([1_000]);
    expect(await statusOf(s.productId)).toBe("archived");
  });

  it("a kind change, which locks the product and then its variants, waits for an order that holds a variant without a deadlock, then is refused", async () => {
    const { s, a, c, edit } = await defaultRateWorld();
    let refusal: unknown = "not refused";
    // Paused before its first line rate, the order already holds the variant it took stock from. A product lock taken only there (inside
    // `affiliate_line_rate`) would close a cycle: the edit holds the product and waits for that variant.
    const o = await raceOrder(() => buy(s, { code: c.code }), () => edit({ status: "archived", kind: "digital" }).catch((e: unknown) => (refusal = e)), ORDER_LINE_RATES);
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    expect(refusal).toMatchObject({ code: "product_kind_locked" });
    expect(await statusOf(s.productId)).toBe("active");
  });

  it("a variant edit is not queued behind an archive that waits for the order: it commits while the order is paused", async () => {
    const { s, a, c, edit } = await defaultRateWorld();
    // The order stops before its order row, holding its products shared and no variant yet.
    const h = await hold(sql`lock table "order" in share mode`);
    const order = buy(s, { code: c.code });
    void order.catch(() => {});
    let archive: Promise<unknown> | undefined;
    let priceEdit: Promise<unknown> | undefined;
    let priced = false;
    try {
      const orderPid = await pausedOrder(h.pid);
      archive = edit({ status: "archived" });
      void archive.catch(() => {});
      await vi.waitFor(async () => expect(await waitingOn(orderPid), "the archive waits for the order").toHaveLength(1), { timeout: 5_000, interval: 10 });
      // The edit takes the product shared, then the ordered variant. A shared request on a row that is only share-locked is granted at once, even
      // with the archive waiting for it, so the edit commits while the order is paused. Queued behind the archive instead, it would wait for the order.
      priceEdit = updateVariant(s.owner, s.variantId, { title: "Varian baru", price: 120_000, weightGrams: 500 }).then(() => (priced = true));
      void priceEdit.catch(() => {});
      await vi.waitFor(() => expect(priced, "the variant edit commits while the order is paused").toBe(true), { timeout: 5_000, interval: 10 });
    } finally {
      await h.release();
      await Promise.allSettled([order, ...(archive ? [archive] : []), ...(priceEdit ? [priceEdit] : [])]);
    }
    const o = await order;
    await archive;
    await priceEdit;
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    expect(await statusOf(s.productId)).toBe("archived");
    expect((await platform.select({ price: variant.price }).from(variant).where(eq(variant.id, s.variantId)))[0]!.price).toBe(120_000);
  });

  it("a variant edit takes its product before its variant, as the order does: a kind change that holds the product and then locks its variants does not deadlock with it (D-64)", async () => {
    const s = await makeStore("d64-varlock");
    // A kind change at the point where it holds the product and is about to lock the product's variants.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let ready!: (pid: number) => void;
    let failed!: (e: unknown) => void;
    const locked = new Promise<number>((res, rej) => ((ready = res), (failed = rej)));
    const kindChange = admin.transaction(async (tx) => {
      await tx.execute(sql`select id from product where id = ${s.productId} for update`);
      const [row] = await tx.execute(sql`select pg_backend_pid() as pid`);
      ready(Number(row!.pid));
      await released;
      await tx.execute(sql`select id from variant where product_id = ${s.productId} for update`);
    });
    void kindChange.catch(failed);
    const pid = await locked;
    const edit = updateVariant(s.owner, s.variantId, { title: "Varian baru", price: 120_000, weightGrams: 500 });
    void edit.catch(() => {});
    try {
      // The edit waits at the product, holding nothing the kind change needs next.
      await vi.waitFor(async () => expect(await waitingOn(pid), "the variant edit waits for the product").toHaveLength(1), { timeout: 5_000, interval: 10 });
    } finally {
      release();
      await Promise.allSettled([kindChange, edit]);
    }
    type Failure = { code?: string; cause?: { code?: string } };
    const outcome = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? "ok" : ((r.reason as Failure).cause?.code ?? (r.reason as Failure).code ?? String(r.reason)));
    expect((await Promise.allSettled([kindChange, edit])).map(outcome), "neither is aborted as a deadlock (40P01)").toEqual(["ok", "ok"]);
    expect((await platform.select({ price: variant.price }).from(variant).where(eq(variant.id, s.variantId)))[0]!.price).toBe(120_000);
  });

  it("a bare update of the product, with no lock taken first, waits for the order too: the order's lock is shared, not key-shared", async () => {
    const { s, a, c } = await defaultRateWorld();
    // A plain UPDATE takes the row `FOR NO KEY UPDATE`, which a key-share lock would not stop.
    const o = await raceOrder(() => buy(s, { code: c.code }), () => admin.update(product).set({ title: "Judul lain" }).where(eq(product.id, s.productId)));
    expect(await attributionOf(o.orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
  });

  it("product writes behind an order held past 5 s are refused with busy; the order completes", async () => {
    const { s, a, c, edit } = await defaultRateWorld();
    const h = await hold();
    const order = buy(s, { code: c.code });
    void order.catch(() => {});
    try {
      await pausedOrder(h.pid);
      const started = Date.now();
      // The archive, the feed attributes and a digital-content writer: each takes the product `FOR UPDATE` first (the content writer refuses a
      // physical product only after its lock, so the lock is what refuses it here).
      const writes = await Promise.allSettled([
        edit({ status: "archived" }),
        updateProductFeedAttributes(s.owner, s.productId, { brand: "Merek" }),
        saveAccessNote(s.owner, s.productId, { note: "Catatan" }),
      ]);
      expect(Date.now() - started).toBeGreaterThanOrEqual(4_900);
      expect(writes.map((w) => (w.status === "rejected" ? (w.reason as { code?: string }).code : "fulfilled"))).toEqual(["busy", "busy", "busy"]);
    } finally {
      await h.release();
    }
    expect(await attributionOf((await order).orderId)).toMatchObject({ affiliateId: a.affiliateId, method: "code" });
    expect(await statusOf(s.productId)).toBe("active");
  }, 20_000);

  /** One order's hold on the product as `placeOrder` takes it (`FOR SHARE OF product`), kept until released. */
  async function shareHolder(productId: number) {
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let ready!: (pid: number) => void;
    let failed!: (e: unknown) => void;
    const locked = new Promise<number>((res, rej) => ((ready = res), (failed = rej)));
    const tx = admin.transaction(async (t) => {
      await t.execute(sql`select id from product where id = ${productId} for share`);
      const [row] = await t.execute(sql`select pg_backend_pid() as pid`);
      ready(Number(row!.pid));
      await released;
    });
    void tx.catch(failed);
    return { pid: await locked, release: async () => (release(), await tx) };
  }

  it("orders that overlap, each holding the product less than 5 s, keep a save waiting at most 5 s in all: the bound is on the statement, not on each wait", async () => {
    const { s, edit } = await defaultRateWorld();
    const first = await shareHolder(s.productId);
    const started = Date.now();
    const at = (ms: number) => sleep(Math.max(0, started + ms - Date.now()));
    const save = edit({ status: "archived" }).then(
      () => ({ code: "saved", ms: Date.now() - started }),
      (e: unknown) => ({ code: (e as { code?: string }).code ?? String(e), ms: Date.now() - started }),
    );
    let second: Awaited<ReturnType<typeof shareHolder>> | undefined;
    try {
      await vi.waitFor(async () => expect(await waitingOn(first.pid), "the save waits for the first order").toHaveLength(1), { timeout: 2_000, interval: 10 });
      await at(2_500);
      const asked = Date.now();
      second = await shareHolder(s.productId);
      expect(Date.now() - asked, "the second order takes the product shared past the waiting save").toBeLessThan(500);
      await at(3_000);
      await first.release(); // the first order held the product 3 s
      await vi.waitFor(async () => expect(await waitingOn(second!.pid), "the save now waits for the second order: a new wait").toHaveLength(1), { timeout: 1_000, interval: 10 });
      await at(6_000); // the second order would have held it 3 s
    } finally {
      await first.release();
      await second?.release();
    }
    const r = await save;
    expect(r.code).toBe("busy");
    expect(r.ms).toBeGreaterThanOrEqual(4_900);
    expect(r.ms, "refused at the 5 s bound, not when the second order let go").toBeLessThan(5_900);
    expect(await statusOf(s.productId)).toBe("active");
  }, 20_000);

  it("the 5 s bound covers the lock statement only: the transaction's own statement_timeout is back after it, refused or not", async () => {
    const after = async (setting: string | null) =>
      platform.transaction(async (tx) => {
        if (setting) await tx.execute(sql`select pg_catalog.set_config('statement_timeout', ${setting}, true)`);
        await lockProduct(tx, () => tx.execute(sql`select 1`));
        return (await tx.execute(sql`select pg_catalog.current_setting('statement_timeout') as v`))[0]?.v;
      });
    expect(await after(null), "the default, no timeout").toBe("0");
    expect(await after("7s"), "a setting of the transaction's own").toBe("7s");
  });

  it("every exclusive lock and write of a product row in the package comes after the bounded `lockProduct` (D-64)", async () => {
    const root = fileURLToPath(new URL("../", import.meta.url));
    const files = async (dir: string, ext: string) =>
      Promise.all((await readdir(root + dir, { recursive: true })).filter((f) => f.endsWith(ext)).map(async (f) => ({ f, text: await readFile(root + dir + f, "utf8") })));
    /** The function a match sits in, marked when it had not taken the bounded lock before the match. */
    const inFunction = (text: string, at: number) => {
      const fn = [...text.slice(0, at).matchAll(/async function (\w+)/g)].at(-1);
      return fn && text.slice(fn.index, at).includes("lockProduct(") ? fn[1] : `${fn?.[1] ?? "top level"} UNBOUNDED`;
    };
    const found: string[] = [];
    for (const { f, text } of await files("src/", ".ts")) {
      // A statement that reads or joins `product` and locks it FOR UPDATE or FOR NO KEY UPDATE, with options or not: only as `lockProduct`'s lock.
      for (const m of text.matchAll(/(lockProduct\(\w+, \(\) =>\s*)?\w+\s*\.select(?:Distinct(?:On)?)?\([^;]*?\.(?:from|\w+Join)\(product\b[^;]*?\.for\("(?:no key )?update"/g))
        found.push(`${f}: lock${m[1] ? "" : " UNBOUNDED"}`);
      // A product UPDATE or DELETE waits for orders as that lock does, and an access-content write fires `product_access_guard`, which locks the
      // product FOR UPDATE: each only after its function took the bounded lock. A new product (INSERT) waits for no order.
      for (const m of text.matchAll(/\.(update|delete|insert)\((product|productAccessItem|productAccessNote)\)/g))
        if (!(m[1] === "insert" && m[2] === "product")) found.push(`${f}: ${m[2]} write in ${inFunction(text, m.index)}`);
      // An upsert into `product` locks the row it conflicts with, as an UPDATE does.
      for (const m of text.matchAll(/\.insert\(product\)[^;]*?\.onConflictDoUpdate\(/g)) found.push(`${f}: product upsert in ${inFunction(text, m.index)}`);
      // Raw SQL that locks or writes a product row.
      for (const _ of text.matchAll(/sql`[^`]*?(?:\bupdate\s+(?:(?:public\.)?"?product"?|\$\{product\})\s|\bdelete\s+from\s+(?:(?:public\.)?"?product"?|\$\{product\})\s|\bproduct\b[^`]*?\bfor\s+(?:no\s+key\s+)?update\b)/gi))
        found.push(`${f}: raw SQL UNBOUNDED`);
    }
    // A database function that locks or writes a product row runs inside the statement that fires it.
    for (const { f, text } of await files("drizzle/", ".sql"))
      // Any header case and a quoted or unqualified name; the body runs to its own closing dollar quote, whatever its tag and whatever
      // follows it, and may name the table with or without its schema. (A body in single quotes is not read; the migrations use none.)
      for (const m of text.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+((?:"?\w+"?\.)?"?\w+"?)[^$]*?(\$\w*\$)([\s\S]*?)\2/gi))
        if (/\bUPDATE\s+(?:public\.)?"?product"?\s|\bDELETE\s+FROM\s+(?:public\.)?"?product"?\s|\bFROM\s+(?:public\.)?"?product"?\b[^;]*?\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b/i.test(m[3]!))
          found.push(`${f}: ${m[1]!.replaceAll('"', "")}`);
    expect(found.sort(), "a new entry needs its place in the D-64 lock order, then a line here").toEqual([
      "0026_t112_digital_delivery.sql: public.product_access_guard", // fired only by the access-content writes below
      "seller/commerce/catalog.ts: lock", // updateProduct
      "seller/commerce/catalog.ts: lock", // addVariants: the product first, no other lock before it
      "seller/commerce/catalog.ts: lock", // setVariantHidden: the product, then the promotions (shared), then the variant, as the order takes them
      "seller/commerce/catalog.ts: product write in updateProduct",
      "seller/commerce/digital.ts: lock",
      "seller/commerce/digital.ts: lock",
      "seller/commerce/digital.ts: lock",
      "seller/commerce/digital.ts: lock",
      "seller/commerce/digital.ts: productAccessItem write in addAccessLink",
      "seller/commerce/digital.ts: productAccessItem write in removeAccessLink",
      "seller/commerce/digital.ts: productAccessItem write in reorderAccessLink",
      "seller/commerce/digital.ts: productAccessNote write in saveAccessNote",
      "seller/commerce/digital.ts: productAccessNote write in saveAccessNote",
      "seller/commerce/taxonomy.ts: lock",
      "seller/commerce/taxonomy.ts: product write in updateProductFeedAttributes",
    ]);
  });
});
