import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { approvalInbox } from "../src/ops/console-approvals.ts";
import { requestApproval } from "../src/ops/capabilities-approvals.ts";
import { consoleDashboard } from "../src/ops/console.ts";
import { consoleStorePanel } from "../src/ops/console-store.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { sellerSetupChecklist, sellingBlocker, sellingBlockers } from "../src/payments/setup-checklist.ts";
import { listStores } from "../src/platform/platform.ts";
import { bindSession } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { mailOutbox, order, product, store, storeInvitation } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { shippingAccountHealth } from "../src/shipping/accounts.ts";
import { saveCourierRules } from "../src/shipping/rules.ts";
import { storeShippingAccount } from "../src/shipping/schema-accounts.ts";
import { storeShippingSync } from "../src/shipping/schema-fulfillment.ts";
import { setPickupAddress } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { createStoreForOwnerEmail, getStoreDetail, reinviteStoreOwner } from "../src/storefront/content.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";
import { billingTestSetup, operatorWith } from "./t50-fixtures.ts";
import { makeAffiliate, resetFixtures } from "./t52-fixtures.ts";

// T-188, lane "stores": which stores cannot sell yet, which went quiet, where an invitation stands and how a store's courier account is doing.
// Every name, address and key is a synthetic test value; the provider check is the fake.

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const DAY = 86_400_000;
let seq = 0;

/** The store's owner walks the setup up to `until`, on the store's own account. */
async function walk(s: Store, until: "terms" | "account" | "pickup" | "couriers", codEnabled = true) {
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  if (until === "terms") return me;
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T188-key-${s.storeId}-0123456789abcdef`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  if (until === "account") return me;
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  if (until === "pickup") return me;
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled }] });
  return me;
}
/** A listed bank account, past the guards: its own rules are proven in t113. */
const bankRow = (storeId: number) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`insert into store_bank_account (store_id, bank_code, account_number, holder_name, created_by, step_up_ref) values (${storeId}, 'BCA', '1234567890', 'Uji Coba', 'raw', gen_random_uuid())`);
  });
async function place(s: Store, daysAgo: number) {
  const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cart, buyer({ buyerPhone: `0816${String(++seq).padStart(8, "0")}` }));
  await platform.update(order).set({ createdAt: new Date(Date.now() - daysAgo * DAY) }).where(eq(order.id, orderId));
  return orderId;
}

billingTestSetup();
beforeEach(() => { resetFixtures(); setProviderCheckTransport(new FakeProviderCheck()); });
afterEach(() => setProviderCheckTransport(null));

describe("stores that cannot sell yet", () => {
  it("each store gets its own first open step, the same as its seller's checklist; the group, the count and the tile hold the same stores", async () => {
    const fresh = await makeStore("baru", { legacy: false });
    const agreed = await makeStore("setuju", { legacy: false });
    const linked = await makeStore("terhubung", { legacy: false });
    const located = await makeStore("alamat", { legacy: false });
    const switched = await makeStore("kurir", { legacy: false });
    const ready = await makeStore("siap", { legacy: false });
    const empty = await makeStore("kosong", { legacy: false });
    const closed = await makeStore("tutup", { legacy: false });
    await walk(agreed, "terms");
    await walk(linked, "account");
    await walk(located, "pickup");
    await walk(switched, "couriers", false); // a courier without COD and no bank account: no way to be paid
    for (const s of [ready, empty]) { await walk(s, "couriers"); await bankRow(s.storeId); }
    await platform.update(product).set({ status: "active" }).where(eq(product.storeId, ready.storeId)); // the fixture of a new store leaves its product a draft
    await platform.update(store).set({ status: "suspended" }).where(eq(store.id, closed.storeId));

    const op = await operatorWith("tenants.read", "dashboard.read");
    const blockers = await sellingBlockers(op);
    expect(Object.fromEntries(blockers)).toEqual({ [fresh.storeId]: "terms", [agreed.storeId]: "mengantar_account", [linked.storeId]: "pickup", [located.storeId]: "couriers", [switched.storeId]: "couriers", [empty.storeId]: "product" });
    for (const s of [fresh, agreed, linked, located, switched, ready, empty]) expect(sellingBlocker(await sellerSetupChecklist(s.owner)), String(s.storeId)).toBe(blockers.get(s.storeId) ?? null);

    const group = await listStores(op, { group: "unready" });
    expect(new Map(group.stores.map((s) => [s.id, s.blocker]))).toEqual(blockers);
    expect(group.total).toBe(6);
    const all = await listStores(op);
    expect(new Map(all.stores.flatMap((s) => (s.blocker ? [[s.id, s.blocker] as const] : [])))).toEqual(blockers);
    expect((await consoleDashboard(op)).unready).toEqual({ state: "ok", data: { count: 6 } });
  });

  it("needs tenants.read, also for the tile", async () => {
    await makeStore("baru", { legacy: false });
    const op = await operatorWith("dashboard.read");
    expect(await code(sellingBlockers(op))).toBe("forbidden");
    expect((await consoleDashboard(op)).unready).toEqual({ state: "hidden" });
  });
});

describe("stores that went quiet", () => {
  it("holds active stores that sold before and not in the last 14 days, and no other", async () => {
    const quiet = await makeStore("sepi");
    const busy = await makeStore("ramai");
    const suspended = await makeStore("tutup");
    await makeStore("belum");
    const cancelled = await makeStore("batal");
    await place(quiet, 20);
    await place(busy, 20);
    await place(busy, 3);
    await place(suspended, 20);
    await platform.update(store).set({ status: "suspended" }).where(eq(store.id, suspended.storeId));
    await admin.execute(sql`update "order" set status = 'cancelled' where id = ${await place(cancelled, 20)}`);
    const list = await listStores(await operatorWith("tenants.read"), { group: "quiet" });
    expect(list.stores.map((s) => s.id)).toEqual([quiet.storeId]);
    expect(list.total).toBe(1);
  });
});

describe("the owner's invitation", () => {
  const link = (token: string) => `http://localhost:3100/invite/${token}`;
  const mail = (email: string, deliveryStatus: string) => admin.execute(sql`update mail_outbox set delivery_status = ${deliveryStatus} where to_email = ${email}`);

  it("waits, was not delivered, or expired; the address is masked and another store's invitation never shows", async () => {
    const op = await operatorWith("tenants.read", "tenants.manage");
    const a = await createStoreForOwnerEmail(op, { slug: "undang-a", name: "Undang A", ownerEmail: "pemilik-a@example.com" }, link);
    const b = await createStoreForOwnerEmail(op, { slug: "undang-b", name: "Undang B", ownerEmail: "pemilik-b@example.com" }, link);
    const state = async (id: number) => (await getStoreDetail(op, id))!.invitation;
    expect(await state(a)).toMatchObject({ state: "waiting", mailed: false });
    expect((await state(a))!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
    expect(JSON.stringify(await state(a))).not.toContain("pemilik-a@example.com");

    await mail("pemilik-a@example.com", "accepted");
    expect(await state(a)).toMatchObject({ state: "waiting", mailed: true });
    await mail("pemilik-b@example.com", "bounced");
    expect(await state(b)).toMatchObject({ state: "undelivered", bounced: true });
    expect(await state(a), "the bounce of another store is not this store's").toMatchObject({ state: "waiting" });

    const [inv] = await admin.select().from(storeInvitation).where(eq(storeInvitation.storeId, a));
    const past = new Date(Date.now() - DAY);
    await admin.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(storeInvitation).set({ createdAt: new Date(Date.now() - 8 * DAY), expiresAt: past }).where(eq(storeInvitation.id, inv!.id));
    });
    expect(await state(a)).toMatchObject({ state: "expired" });
  });

  it("is sent again to the same address without typing it, and only where one is open", async () => {
    const op = await operatorWith("tenants.read", "tenants.manage");
    const id = await createStoreForOwnerEmail(op, { slug: "undang-a", name: "Undang A", ownerEmail: "pemilik-a@example.com" }, link);
    await mail("pemilik-a@example.com", "bounced");
    await reinviteStoreOwner(op, id, null, link);
    const open = await admin.select().from(storeInvitation).where(and(eq(storeInvitation.storeId, id), sql`${storeInvitation.revokedAt} is null`));
    expect(open.map((r) => r.email)).toEqual(["pemilik-a@example.com"]);
    expect((await getStoreDetail(op, id))!.invitation, "the bounce belonged to the older mail").toMatchObject({ state: "waiting" });
    expect((await admin.select().from(mailOutbox).where(eq(mailOutbox.toEmail, "pemilik-a@example.com"))).length).toBe(2);
    await admin.execute(sql`update store_invitation set revoked_at = now() where store_id = ${id}`);
    expect(await code(reinviteStoreOwner(op, id, null, link))).toBe("not_found");
    expect(await code(reinviteStoreOwner(await operatorWith("tenants.read"), id, null, link))).toBe("forbidden");
  });
});

describe("courier health", () => {
  it("a failed check or read needs attention, a good one does not; no balance, invoice or key leaves the service", async () => {
    const good = await makeStore("baik", { legacy: false });
    const refused = await makeStore("ditolak", { legacy: false });
    const unread = await makeStore("gagal", { legacy: false });
    for (const s of [good, refused, unread]) await walk(s, "account");
    const readAt = new Date(Date.now() - DAY);
    const sync = (s: Store, set: Partial<typeof storeShippingSync.$inferInsert>) => admin.update(storeShippingSync).set(set).where(eq(storeShippingSync.storeId, s.storeId));
    for (const s of [good, refused, unread]) await sync(s, { accountReadAt: readAt, lastScanAt: readAt, balanceIdr: 987_654_321, lastWebhookAt: readAt });
    await admin.update(storeShippingAccount).set({ lastResult: "AUTH_FAILED" }).where(and(eq(storeShippingAccount.storeId, refused.storeId), eq(storeShippingAccount.kind, "seller_owned")));
    await sync(unread, { scanError: "Akun tidak bisa dibaca." });

    const op = await operatorWith("shipping.manage", "tenants.read");
    const health = await shippingAccountHealth(op);
    const of = (s: Store) => health.stores.find((x) => x.storeId === s.storeId)!;
    expect([of(good).state, of(refused).state, of(unread).state]).toEqual(["active", "attention", "attention"]);
    expect([health.counts.attention, health.counts.all]).toEqual([2, 3]);
    expect((await shippingAccountHealth(op, { state: "attention" })).stores.map((s) => s.storeId).sort((x, y) => x - y)).toEqual([refused.storeId, unread.storeId]);
    const own = of(unread).accounts.find((x) => x.kind === "seller_owned")!;
    expect(own).toMatchObject({ failing: true, reads: { lastReadAt: readAt, lastWebhookAt: readAt, scanError: "Akun tidak bisa dibaca." } });
    expect(JSON.stringify(health)).not.toMatch(/987654321|balance|invoice|sealed|CANARY/i);

    const panel = await consoleStorePanel(op, good.storeId);
    expect(panel.courier).toMatchObject({ state: "ok", data: { storeId: good.storeId, state: "active" } });
    expect((await consoleStorePanel(await operatorWith("tenants.read"), good.storeId)).courier).toEqual({ state: "hidden" });
  });
});

describe("a 2FA reset in the approval list", () => {
  it("names the affiliate page for an account without a store, and none for a seller", async () => {
    const a = await makeAffiliate();
    const s = await makeStore("toko-a");
    const op = await operatorWith("accounts.support");
    for (const userId of [a.userId, s.ownerId]) await requestApproval(op, { actionKey: "mfa.reset", targetKind: "user", targetId: userId, payload: { userId }, reason: "uji reset dua langkah" });
    const { items } = await approvalInbox(op, "mine");
    expect(Object.fromEntries(items.map((i) => [i.targetId, i.affiliateId]))).toEqual({ [a.userId]: a.affiliateId, [s.ownerId]: null });
  });
});
