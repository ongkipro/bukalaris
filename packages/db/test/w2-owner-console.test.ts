import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { affiliateCode } from "../src/affiliate/schema-affiliate.ts";
import { billingAccess } from "../src/billing/access.ts";
import { consoleInvoices } from "../src/billing/console-invoices.ts";
import { billingStores, compState, grantApprovedComp, requestCompApproval, requestNextComp } from "../src/billing/console.ts";
import { runBillingCycle } from "../src/billing/cycle.ts";
import { newReference } from "../src/billing/invoices.ts";
import { DAY_MS } from "../src/billing/period.ts";
import { DEMO_SLUG_PREFIX } from "../src/demo/data.ts";
import { riskQueue } from "../src/ops/accounts-governance-stores.ts";
import { listAffiliateAccounts } from "../src/ops/accounts-governance-affiliate.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { consoleNewStores, consoleOrders, DEMO_STORE_SLUGS, leftOutOfFigures, storeOrders, subscriptionFigures } from "../src/ops/console-figures.ts";
import { consoleStorePanel } from "../src/ops/console-store.ts";
import { sellerSetupChecklist } from "../src/payments/setup-checklist.ts";
import { listStores } from "../src/platform/platform.ts";
import { order, shipment, signalEvent, store } from "../src/schema.ts";
import { sellerAnalytics } from "../src/seller/commerce/analytics.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { shippingAccountHealth } from "../src/shipping/accounts.ts";
import { destinationHealth, operatorSignalHealth, saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { billingStore, billingTestSetup, invoicesOf, operatorWith, setSubscription } from "./t50-fixtures.ts";
import { makeAffiliate, member, openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

// Owner console, second wave (C15 to C21, C23). Every name, address and number is a synthetic test value.
process.env.INTEGRATION_TOKEN_KEY ??= Buffer.alloc(32, 9).toString("base64");

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.code ?? e.cause?.code ?? String(e));
type Store = Awaited<ReturnType<typeof makeStore>>;
let seq = 0;
async function place(s: Store, when = new Date(), over: Record<string, unknown> = {}) {
  const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cart, buyer({ buyerPhone: `0815${String(++seq).padStart(8, "0")}`, ...over }));
  await platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
  return orderId;
}
const cancel = (s: Store, id: number) => transitionOrder(s.owner, id, "reject", { reason: "pembeli membatalkan lewat telepon" });
const markTest = (id: number) => withoutGuard(`"order"`, "order_test_marker_guard", () => admin.execute(sql`update "order" set test_order = true where id = ${id}`));
/** A paid invoice whose period holds today, written past the guards. */
const paidToday = (storeId: number, kind: "subscription" | "comp") =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    const [dpp, comp] = kind === "comp" ? [0, true] : [125_000, false];
    await tx.execute(sql`insert into subscription_invoice (store_id, number, period_index, period_start, period_end, kind, status, plan_id, dpp_idr, total_idr, due_at, paid_at, source, settlement_source, comp_request_key, created_by)
      select ${storeId}, ${newReference()}, 0, current_date - 5, current_date + 20, ${kind}, 'paid', id, ${dpp}, ${dpp}, now(), now(), ${comp ? "comp" : "cron"}, ${comp ? "comp" : "provider"}, ${comp ? "uji-kelompok" : null}, 'raw' from subscription_plan limit 1`);
  });
const ago = (days: number) => new Date(Date.now() - days * DAY_MS);

billingTestSetup();

describe("C15: a booking whose answer never arrived", () => {
  it("one unknown shipment is one flag for its store, and resolving it removes the flag; the account table names the store", async () => {
    const s = await makeStore("toko-a");
    await makeStore("toko-b");
    const orderId = await place(s);
    await admin.insert(shipment).values({ storeId: s.storeId, orderId, requestedBy: s.ownerId, status: "unknown", courierCode: "jne", originAreaId: "a1", destinationAreaId: "b1", weightKg: 1 });
    const op = await operatorWith("tenants.read", "shipping.manage");
    const { flags, rules } = await riskQueue(op);
    expect(flags.map((f) => [f.storeId, f.key, f.count, f.oldestAt instanceof Date])).toEqual([[s.storeId, "shipment_unknown", 1, true]]);
    expect(rules.find((r) => r.key === "shipment_unknown")?.rule).toBe("Booking kurir belum pasti");
    await admin.update(shipment).set({ status: "booked", providerOrderId: "po-w2-1" }).where(eq(shipment.orderId, orderId));
    expect((await riskQueue(op)).flags.filter((f) => f.key === "shipment_unknown")).toEqual([]);
    const accounts = await shippingAccountHealth(op);
    expect([...new Set(accounts.accounts.filter((a) => a.storeId === s.storeId).map((a) => a.storeName))]).toEqual(["Toko toko-a"]);
  });
});

describe("C16: the invoice list", () => {
  it("shows the invoice the cron made, counts what it lists, finds by number and by store, and refuses without billing.read", async () => {
    const a = await billingStore("toko-a");
    const b = await billingStore("toko-b");
    await runBillingCycle(platform);
    const [cron] = await invoicesOf(a.storeId);
    const op = await operatorWith("billing.read");
    const all = await consoleInvoices(op);
    expect(all.counts).toEqual({ all: 2, pending: 2, paid: 0, void: 0, claimed: 0 });
    expect(all.invoices.map((i) => i.storeId).sort()).toEqual([a.storeId, b.storeId].sort());
    expect((await consoleInvoices(op, { q: cron!.number })).invoices.map((i) => [i.id, i.storeName, i.totalIdr])).toEqual([[cron!.id, "Toko toko-a", cron!.totalIdr]]);
    expect((await consoleInvoices(op, { q: "toko-b" })).counts.all).toBe(1);
    expect((await consoleInvoices(op, { storeId: b.storeId })).invoices.map((i) => i.storeId)).toEqual([b.storeId]);
    expect((await consoleInvoices(op, { status: "paid" })).total).toBe(0);
    const paged = await consoleInvoices(op, { size: 1, page: 2 });
    expect([paged.pages, paged.page, paged.invoices.length]).toEqual([2, 2, 1]);
    expect(await code(consoleInvoices(await operatorWith("tenants.read")))).toBe("forbidden");
  });
});

describe("C17: readiness and subscription of one store", () => {
  it("names the same open steps as the seller's own checklist, the newest real order and this store's flags only", async () => {
    const s = await makeStore("toko-a", { legacy: false });
    const other = await makeStore("toko-b");
    const kept = await place(other, ago(1));
    await markTest(await place(other));
    await cancel(other, await place(other));
    await setSubscription(s.storeId, { status: "past_due", trialEndsAt: ago(1), pastDueAt: ago(1), graceEndsAt: new Date(Date.now() + DAY_MS) });
    const op = await operatorWith("tenants.read", "billing.read");
    const p = await consoleStorePanel(op, s.storeId);
    const mine = await sellerSetupChecklist(s.owner);
    if (p.setup.state !== "ok") throw new Error("setup not read");
    expect(p.setup.data).toEqual(mine);
    expect(p.setup.data.steps.filter((x) => !x.done).length).toBeGreaterThan(0);
    expect(p.subscription).toMatchObject({ state: "ok", data: { state: "past_due" } });
    expect(p.lastOrder).toEqual({ state: "ok", data: null });
    expect(p.risk).toEqual({ state: "ok", data: [{ key: "subscription_past_due", count: 1, rule: "Langganan lewat jatuh tempo atau masa tenggang habis" }] });
    expect(p.comp).toEqual({ state: "hidden" }); // billing.manage only
    const q = await consoleStorePanel(await operatorWith("tenants.read"), other.storeId);
    expect(q.subscription).toEqual({ state: "hidden" });
    expect(q.lastOrder).toMatchObject({ state: "ok", data: { id: kept } });
    expect(q.risk).toEqual({ state: "ok", data: [] });
    expect(await code(consoleStorePanel(await operatorWith("billing.read"), s.storeId))).toBe("forbidden");
  });

  it("a source that fails is an error of its own, never an empty answer", async () => {
    const s = await makeStore("toko-a");
    const op = await operatorWith("tenants.read");
    await admin.execute(sql`revoke select on store_courier_rule from bukalaris_platform`);
    try {
      const p = await consoleStorePanel(op, s.storeId);
      expect(p.setup).toEqual({ state: "error" });
      expect(p.lastOrder.state).toBe("ok");
    } finally {
      await admin.execute(sql`grant select on store_courier_rule to bukalaris_platform`);
    }
  });
});

describe("C18: a free period from the store's page", () => {
  const reason = "kompensasi gangguan layanan";
  const setup = async () => {
    const s = await billingStore("toko-a");
    const [asker, approver] = [await operatorWith("billing.manage"), await operatorWith("billing.manage")];
    return { s, asker, approver };
  };

  it("request, approval by another person and execution need no typed id, period or number; the period is the next one not settled", async () => {
    const { s, asker, approver } = await setup();
    const { next, request } = await compState(asker, s.storeId);
    expect([next.periodIndex, request]).toEqual([0, null]);
    const req = await requestNextComp(asker, { storeId: s.storeId, shownPeriod: next.periodIndex, reason });
    expect((await compState(asker, s.storeId)).request).toMatchObject({ id: req.id, status: "pending", step: "waiting", periodIndex: 0, start: next.start, end: next.end });
    expect(await code(grantApprovedComp(asker, { storeId: s.storeId, approvalId: req.id }))).toBe("approval_invalid"); // not approved yet
    expect(await code(decideApproval(asker, req.id, "approve"))).not.toBe("ok"); // never by the requester
    await decideApproval(approver, req.id, "approve");
    expect((await compState(approver, s.storeId)).request).toMatchObject({ status: "approved", step: "others" });
    expect(await code(grantApprovedComp(approver, { storeId: s.storeId, approvalId: req.id }))).toBe("approval_invalid"); // only the requester runs it
    const comp = await grantApprovedComp(asker, { storeId: s.storeId, approvalId: req.id });
    expect(comp).toMatchObject({ kind: "comp", status: "paid", totalIdr: 0, periodIndex: 0, periodStart: next.start, periodEnd: next.end });
    const after = await compState(asker, s.storeId);
    expect([after.next.periodIndex, after.request]).toEqual([1, null]);
    // Comp is on the list as a comp and in no money figure.
    const reader = await operatorWith("billing.read");
    expect((await consoleInvoices(reader)).invoices.map((i) => [i.kind, i.totalIdr])).toEqual([["comp", 0]]);
    expect(await subscriptionFigures(reader)).toMatchObject({ recurringIdr: 0, paying: 0, pending: { count: 0, totalIdr: 0 }, received: { count: 0, dppIdr: 0 } });
  });

  it("an approval of another store, and a period that is no longer the shown one, are refused", async () => {
    const { s, asker, approver } = await setup();
    const other = await billingStore("toko-b");
    const req = await requestNextComp(asker, { storeId: other.storeId, shownPeriod: 0, reason });
    await decideApproval(approver, req.id, "approve");
    expect(await code(grantApprovedComp(asker, { storeId: s.storeId, approvalId: req.id }))).toBe("approval_invalid");
    expect(await invoicesOf(s.storeId)).toEqual([]);
    expect(await invoicesOf(other.storeId)).toEqual([]);
    expect(await code(requestNextComp(asker, { storeId: s.storeId, shownPeriod: 1, reason }))).toBe("conflict");
    expect((await compState(asker, s.storeId)).request).toBeNull();
  });

  it("what runs is the approved payload: a payload changed after the approval is refused by its hash", async () => {
    const { s, asker, approver } = await setup();
    const req = await requestNextComp(asker, { storeId: s.storeId, shownPeriod: 0, reason });
    await decideApproval(approver, req.id, "approve");
    const forged = JSON.stringify({ periodIndex: 5, requestKey: `comp-${s.storeId}-p5`, storeId: s.storeId });
    // The database itself refuses to store it (hash check and immutability guard), so the approved text is the only one there is.
    expect(await code(admin.execute(sql`update approval_request set payload_canonical = ${forged} where id = ${req.id}`))).not.toBe("ok");
    const { grantComp } = await import("../src/billing/console.ts");
    expect(await code(grantComp(asker, { storeId: s.storeId, periodIndex: 5, requestKey: `comp-${s.storeId}-p5`, approvalId: req.id, reason }))).toBe("approval_invalid");
    expect((await grantApprovedComp(asker, { storeId: s.storeId, approvalId: req.id })).periodIndex).toBe(0);
  });

  it("an approved request whose period was paid meanwhile is no longer offered, and the next one asked shows", async () => {
    const { s, asker, approver } = await setup();
    const first = await requestNextComp(asker, { storeId: s.storeId, shownPeriod: 0, reason });
    await decideApproval(approver, first.id, "approve");
    const second = await requestCompApproval(approver, { storeId: s.storeId, periodIndex: 0, requestKey: "jalan-lain", reason });
    await decideApproval(asker, second.id, "approve");
    await grantApprovedComp(approver, { storeId: s.storeId, approvalId: second.id });
    expect(await compState(asker, s.storeId)).toMatchObject({ next: { periodIndex: 1 }, request: null });
    const next = await requestNextComp(asker, { storeId: s.storeId, shownPeriod: 1, reason });
    expect((await compState(asker, s.storeId)).request).toMatchObject({ id: next.id, step: "waiting", periodIndex: 1 });
  });

  it("needs billing.manage to read, ask and run", async () => {
    const { s } = await setup();
    const reader = await operatorWith("billing.read", "tenants.read");
    expect(await code(compState(reader, s.storeId))).toBe("forbidden");
    expect(await code(requestNextComp(reader, { storeId: s.storeId, shownPeriod: 0, reason }))).toBe("forbidden");
    expect(await code(grantApprovedComp(reader, { storeId: s.storeId, approvalId: 1 }))).toBe("forbidden");
  });
});

describe("C19: the store list", () => {
  it("counts the last 30 days and the newest order without test and cancelled ones, and sorts by them", async () => {
    const [quiet, busy, old] = [await makeStore("toko-a"), await makeStore("toko-b"), await makeStore("toko-c")];
    await place(busy, ago(2));
    const newest = ago(1);
    await place(busy, newest);
    await cancel(busy, await place(busy));
    await markTest(await place(busy));
    await place(old, ago(40));
    const op = await operatorWith("tenants.read");
    const r = await listStores(op, { sort: "last" });
    expect(r.stores.map((s) => [s.id, s.orders, s.lastOrderAt?.toISOString().slice(0, 10) ?? null])).toEqual([
      [busy.storeId, 2, newest.toISOString().slice(0, 10)],
      [old.storeId, 0, ago(40).toISOString().slice(0, 10)],
      [quiet.storeId, 0, null],
    ]);
    expect((await listStores(op, { sort: "orders" })).stores[0]!.id).toBe(busy.storeId);
    expect((await listStores(op, { sort: "id" })).stores.map((s) => s.id)).toEqual([quiet.storeId, busy.storeId, old.storeId]);
    // The same number as the seller's own 30 days.
    expect((await sellerAnalytics(busy.owner, "30d")).totals.orders).toBe(2);
    // The store's own page counts as its row does; its value holds the cancelled one too, as the seller's does.
    const own = await storeOrders(op, busy.storeId);
    expect([own.orders, own.cancelled]).toEqual([2, 1]);
    expect(own.valueIdr).toBe((await sellerAnalytics(busy.owner, "30d")).totals.orderValueIdr);
    // Without billing.read there is no subscription and its filter does nothing.
    expect(r.stores.every((s) => s.subscription === null)).toBe(true);
    expect((await listStores(op, { billing: "suspended" })).total).toBe(3);
  });

  it("the subscription state is the one the seller lives under now, for every state, and the filter counts with it", async () => {
    const stores = [await makeStore("toko-a"), await makeStore("toko-b"), await makeStore("toko-c"), await makeStore("toko-d")];
    await setSubscription(stores[1]!.storeId, { trialEndsAt: ago(40), currentPeriodStart: ago(9), currentPeriodEnd: ago(-20) });
    await setSubscription(stores[2]!.storeId, { trialEndsAt: ago(1) }); // the stored status still says trial: the cron has not run
    await setSubscription(stores[3]!.storeId, { trialEndsAt: ago(50), currentPeriodStart: ago(40), currentPeriodEnd: ago(10) });
    const op = await operatorWith("tenants.read", "billing.read");
    const { stores: rows } = await listStores(op, { sort: "id" });
    expect(rows.map((s) => s.subscription!.state)).toEqual(["trial", "active", "past_due", "suspended"]);
    for (const row of rows) {
      const access = await billingAccess({ exec: platform, storeId: row.id });
      expect([row.subscription!.state, row.subscription!.until!.toISOString()]).toEqual([access.state, access.coveredUntil.toISOString()]);
      expect(row.subscription!.lockedAt).toEqual(access.graceEndsAt);
    }
    const late = await listStores(op, { billing: "past_due" });
    expect([late.stores.map((s) => s.id), late.counts]).toEqual([[stores[2]!.storeId], { all: 1, active: 1, suspended: 0 }]);
    // Who locks next first, then who is covered, then who is locked already (T-218); both lists agree.
    const [trial, active, pastDue, locked] = stores.map((s) => s.storeId) as [number, number, number, number];
    const later = await makeStore("toko-e");
    await setSubscription(later.storeId, { trialEndsAt: new Date(ago(1).getTime() + 3_600_000) });
    const order = [pastDue, later.storeId, trial, active, locked];
    expect((await listStores(op, { sort: "ends" })).stores.map((s) => s.id)).toEqual(order);
    const billed = (await billingStores(op, { sort: "ends" })).stores;
    expect(billed.map((s) => s.storeId)).toEqual(order);
    expect(billed.map((s) => (s.lockedAt ? s.lockedAt.getTime() : null))).toEqual(await Promise.all(order.map(async (storeId) => (await billingAccess({ exec: platform, storeId })).graceEndsAt?.getTime() ?? null)));
  });

  it("every group holds as many stores as the overview counts behind its link", async () => {
    const [paying, gifted, ending, old] = [await makeStore("toko-a"), await makeStore("toko-b"), await makeStore("toko-c"), await makeStore("toko-d")];
    const op = await operatorWith("tenants.read", "billing.read");
    for (const [s, kind] of [[paying, "subscription"], [gifted, "comp"]] as const) await paidToday(s.storeId, kind);
    await setSubscription(ending.storeId, { trialEndsAt: ago(-3) });
    await admin.update(store).set({ createdAt: ago(45) }).where(eq(store.id, old.storeId));
    const figures = await subscriptionFigures(op);
    const ids = async (group: "new" | "paying" | "comp" | "ending") => (await listStores(op, { group })).stores.map((s) => s.id);
    expect(await ids("new")).toHaveLength((await consoleNewStores(op)).count);
    expect(await ids("new")).not.toContain(old.storeId);
    expect([await ids("paying"), figures.paying]).toEqual([[paying.storeId], 1]);
    expect([await ids("comp"), figures.comped]).toEqual([[gifted.storeId], 1]);
    expect(await ids("ending")).toContain(ending.storeId);
    expect(await ids("ending")).toHaveLength(figures.endingSoon);
    // Without billing.read the groups about money do not narrow the list.
    expect((await listStores(await operatorWith("tenants.read"), { group: "paying" })).total).toBe(4);
  });
});

describe("C20: ad signals over all stores", () => {
  it("puts the store with a failed event first, with the seller's own numbers and no payload, pixel, token or error text", async () => {
    const [ok, bad, none] = [await makeStore("toko-a"), await makeStore("toko-b"), await makeStore("toko-c")];
    for (const s of [ok, bad]) await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "tok-canary-w2", enabled: true });
    const add = (s: Store, status: "sent" | "simulated" | "failed" | "pending", n: number) =>
      admin.insert(signalEvent).values(Array.from({ length: n }, (_, i) => ({ storeId: s.storeId, provider: "meta" as const, eventId: `w2-${status}-${i}`, eventName: "ViewContent" as const, status, payload: {} as never, lastError: status === "failed" ? "CANARY-ERROR" : null, sentAt: status === "sent" ? new Date() : null })));
    await add(ok, "sent", 2);
    await add(ok, "simulated", 3);
    await add(bad, "failed", 1);
    const op = await operatorWith("ops.read");
    const rows = await operatorSignalHealth(op);
    expect(rows.map((r) => [r.storeId, r.failed, r.sent, r.simulated])).toEqual([[bad.storeId, 1, 0, 0], [ok.storeId, 0, 2, 3]]);
    expect(rows.some((r) => r.storeId === none.storeId)).toBe(false);
    for (const s of [ok, bad]) {
      const [mine] = await destinationHealth(s.owner);
      const { lastError: _, ...figures } = mine!;
      const { storeId: _i, storeName: _n, ...theirs } = rows.find((r) => r.storeId === s.storeId)!;
      expect(theirs).toEqual(figures);
    }
    const json = JSON.stringify(rows);
    for (const secret of ["123456789012345", "tok-canary-w2", "CANARY-ERROR"]) expect(json).not.toContain(secret);
    expect(await code(operatorSignalHealth(await operatorWith("tenants.read")))).toBe("forbidden");
  });
});

describe("C21: the affiliate search covers every page", () => {
  beforeEach(resetFixtures);
  it("finds an account older than the first two pages by id, code and store name; never by e-mail or name; rows stay masked", async () => {
    const s = await makeStore("toko-a");
    await openStore(s);
    await optIn(s);
    const oldest = await makeAffiliate({ name: "Rina Kartika" });
    await member(oldest, s);
    await admin.insert(affiliateCode).values({ affiliateId: oldest.affiliateId, code: "RINAW2" });
    for (let i = 0; i < 101; i++) await makeAffiliate();
    const op = await operatorWith("affiliate.accounts.read");
    const first = await listAffiliateAccounts(op, {});
    expect(first.items.map((a) => a.id)).not.toContain(oldest.affiliateId);
    const second = await listAffiliateAccounts(op, { cursor: first.nextCursor! });
    expect(second.items.map((a) => a.id)).not.toContain(oldest.affiliateId);
    for (const q of [String(oldest.affiliateId), "rinaw", "Toko toko-a"]) {
      const { items, nextCursor } = await listAffiliateAccounts(op, { q });
      expect([items.map((a) => [a.id, a.maskedName]), nextCursor], q).toEqual([[[oldest.affiliateId, "R*** K***"]], null]);
    }
    expect((await listAffiliateAccounts(op, { q: "RINAW2", status: "suspended" })).items).toEqual([]);
    for (const q of ["Rina Kartika", oldest.phone, "@"]) expect((await listAffiliateAccounts(op, { q })).items, q).toEqual([]);
    // The search text stays out of the access record.
    const seen = await admin.execute(sql`select distinct target_id from personal_data_access_event where actor_user_id = ${op.userId}`);
    expect(seen.map((r) => r.target_id).sort()).toEqual(["all", "suspended"]);
  }, 60_000);
});

describe("C23: orders over all stores", () => {
  it("equals the sum of the sellers' own figures; test orders and demo stores are left out; no buyer data", async () => {
    expect(DEMO_STORE_SLUGS).toBe(`${DEMO_SLUG_PREFIX}%`);
    expect(leftOutOfFigures()).toBe(DEMO_STORE_SLUGS);
    const [a, b, demo] = [await makeStore("toko-a"), await makeStore("toko-b"), await makeStore("contoh")];
    await admin.update(store).set({ slug: `${DEMO_SLUG_PREFIX}contoh` }).where(eq(store.id, demo.storeId));
    const done = await place(a);
    await transitionOrder(a.owner, done, "confirm");
    await transitionOrder(a.owner, done, "process");
    await transitionOrder(a.owner, done, "ship", { trackingNumber: "W2-1" });
    await deliver(a.storeId, done);
    await place(a, ago(3));
    await cancel(a, await place(a, ago(2)));
    await place(b, ago(1));
    await place(b, ago(9));
    await markTest(await place(b));
    await place(demo);
    const op = await operatorWith("tenants.read");
    for (const [days, period] of [[7, "7d"], [30, "30d"]] as const) {
      const all = await consoleOrders(op, days);
      const own = await Promise.all([a, b].map((s) => sellerAnalytics(s.owner, period)));
      const sum = (f: (x: (typeof own)[number]) => number) => own.reduce((n, x) => n + f(x), 0);
      expect({ orders: all.orders, cancelled: all.cancelled, returned: all.returned, value: all.valueIdr, before: all.previous }).toEqual({
        orders: sum((x) => x.totals.orders), cancelled: sum((x) => x.totals.cancelled), returned: sum((x) => x.totals.returned), value: sum((x) => x.totals.orderValueIdr),
        before: expect.objectContaining({ orders: sum((x) => x.previous.orders), valueIdr: sum((x) => x.previous.orderValueIdr) }),
      });
      expect(all.delivered).toBe(1);
      expect([all.before.length, all.before.reduce((n, d) => n + d.orders, 0), all.before.reduce((n, d) => n + d.valueIdr, 0)]).toEqual([days, all.previous.orders, all.previous.valueIdr]);
      expect([all.daily.reduce((n, d) => n + d.orders, 0), all.daily.reduce((n, d) => n + d.valueIdr, 0)]).toEqual([all.orders, all.valueIdr]);
      expect((await listStores(op, { group: "selling", days })).total).toBe(all.sellingStores);
      expect(all.daily.map((d) => [d.day, d.orders, d.valueIdr])).toEqual(own[0]!.daily.map((d, i) => [d.day, d.orders + own[1]!.daily[i]!.orders, d.orderValueIdr + own[1]!.daily[i]!.orderValueIdr]));
      expect(all.top.map((t) => t.storeId)).not.toContain(demo.storeId);
    }
    const week = await consoleOrders(op);
    expect(week.top.map((t) => [t.name, t.orders])).toEqual([["Toko toko-a", 2], ["Toko toko-b", 1]]);
    expect(week.previous.orders).toBe(1);
    expect(JSON.stringify(week)).not.toContain("Budi");
    // A staging that holds only demo stores counts them.
    vi.stubEnv("DEMO_IN_FIGURES", "1");
    const staging = await consoleOrders(op);
    expect([staging.orders - week.orders, staging.top.some((t) => t.storeId === demo.storeId)]).toEqual([1, true]);
    expect((await listStores(op, { group: "selling", days: 7 })).total).toBe(staging.sellingStores);
    vi.unstubAllEnvs();
    expect(await code(consoleOrders(await operatorWith("billing.read")))).toBe("forbidden");
  });

  it("the overview carries the new cards, each behind its own capability; nothing sold is an empty week, not an error", async () => {
    await makeStore("toko-a");
    const seller = await consoleDashboard(await operatorWith("dashboard.read", "tenants.read"));
    expect(seller.orders).toMatchObject({ state: "ok", data: { orders: 0, valueIdr: 0, top: [] } });
    expect(seller.newStores).toMatchObject({ state: "ok", data: { count: 1, latest: [{ name: "Toko toko-a" }] } });
    expect([seller.subscriptions, seller.invoices]).toEqual([{ state: "hidden" }, { state: "hidden" }]);
    await runBillingCycle(platform);
    const money = await consoleDashboard(await operatorWith("dashboard.read", "billing.read"));
    expect([money.orders, money.newStores]).toEqual([{ state: "hidden" }, { state: "hidden" }]);
    expect(money.invoices).toMatchObject({ state: "ok", data: [{ storeName: "Toko toko-a", status: "pending" }] });
    expect(money.subscriptions).toMatchObject({ state: "ok", data: { recurringIdr: 0, paying: 0, endingSoon: 1, trialEnded: 0, trialPaid: 0 } });
  });
});
