import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { and, eq, sql, TransactionRollbackError } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db, type Executor, type Tx } from "../src/client.ts";
import { assertReplayDb, openReplayDb, replayArgs, safeError } from "../src/erasure-replay.ts";
import { localRoleUrl, prepareLocalDatabase } from "../src/local-roles.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { recordMailDeliveryResult } from "../src/ops/jobs/mail.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { FakeMailTransport, setMailTransport } from "../src/platform/mail-transport.ts";
import { bindSession } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { auditLog, checkoutSession, digitalGrant, mailOutbox, order, orderNotification, orderRedaction, orderSignalContext, productReview, signalEvent, variant } from "../src/schema.ts";
import { captureCheckoutSession } from "../src/seller/commerce/abandoned.ts";
import { createProduct, updateProduct } from "../src/seller/commerce/catalog.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { addAccessLink } from "../src/seller/commerce/digital.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import {
  applyReplay,
  planReplay,
  readErasures,
  REDACTED,
  redactCheckoutSessions,
  redactOrders,
  RESTORE_ACTOR,
  verifyReplay,
  type Erasures,
  type RedactionRecord,
} from "../src/seller/commerce/privacy.ts";
import { answerReview, listReviews, submitReview } from "../src/storefront/reviews.ts";
import { saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, platform } from "./helpers.ts";
import { deliver } from "./deliver.ts";
import { sessionOf } from "./t37-fixtures.ts";

// T-33 / SEC-23 / D-52: the restore replay of erasures (scripts/db-restore-rehearsal.sh runs src/erasure-replay.ts with these functions on a
// restored copy). This test database is the restored copy (the dump); `sourceAfter` plays the source database after the dump: the erasures made
// after it run in a transaction that is rolled back once the source's erasures were read, so only the source ever sees them.

process.env.INTEGRATION_TOKEN_KEY ??= Buffer.alloc(32, 9).toString("base64"); // sealed pixel token of the test destination (as privacy.test.ts)
beforeEach(async () => {
  await platform.delete(mailOutbox); // the store-less dev outbox is not truncated by helpers.ts (see privacy.test.ts)
  setProviderCheckTransport(new FakeProviderCheck()); // the digital store's bank account (as t111)
});
afterEach(() => {
  setProviderCheckTransport(null);
  setMailTransport(null);
});

type Store = Awaited<ReturnType<typeof makeStore>>;
const request = { cookies: { _fbp: "fb.1.1700000000000.42" }, clientIp: "203.0.113.7", userAgent: "Mozilla/5.0 replay-test" };
const PHONE = "081277770001";
const ERASED = { buyerName: REDACTED, buyerPhone: REDACTED, buyerEmail: null, shippingAddress: REDACTED };
const NOTHING = { buyerName: null, buyerPhone: null, buyerEmail: null, shippingAddress: null };

/** A COD order taken to `completed` through the real transitions, with click context (signal event with a user block, notifications, mails). */
async function completed(s: Store, over: Record<string, unknown>) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer(over), undefined, { clientIp: request.clientIp, signal: request });
  for (const [action, input] of [["confirm", {}], ["process", {}], ["ship", { trackingNumber: "RESI-T33" }]] as const) await transitionOrder(s.owner, orderId, action, input);
  await deliver(s.storeId, orderId);
  return orderId;
}
/** A cart with the buyer's typed checkout contact (T-45 capture); an empty string leaves that field untyped. */
async function session(s: Store, over: Record<string, string> = {}) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const typed = { buyerName: "Budi Santoso", buyerPhone: PHONE, buyerEmail: "budi@example.com", shippingAddress: "Jl. Merdeka No. 1, Bandung 40111", ...over };
  expect((await captureCheckoutSession(db, cartId, typed)).saved).toBe(true);
  const [row] = await platform.select({ id: checkoutSession.id }).from(checkoutSession).where(eq(checkoutSession.cartId, cartId));
  return { cartId, id: row!.id };
}
const contactOf = async (id: number) =>
  (await platform.select({ buyerName: checkoutSession.buyerName, buyerPhone: checkoutSession.buyerPhone, buyerEmail: checkoutSession.buyerEmail, shippingAddress: checkoutSession.shippingAddress }).from(checkoutSession).where(eq(checkoutSession.id, id)))[0]!;
const orderRow = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!;
const audits = (storeId: number, action: string) => platform.select().from(auditLog).where(and(eq(auditLog.storeId, storeId), eq(auditLog.action, action))).orderBy(auditLog.id);
const inTx = <T extends { exec: Executor }>(scope: T, tx: Executor): T => ({ ...scope, exec: tx });

/** The source database after the dump: `later` runs in a transaction that is rolled back after the source's erasures are read. Sequences are not rolled back, so an order placed in `later` has an id the copy never sees, as an order placed after the dump. */
async function sourceAfter(later: (tx: Executor) => Promise<unknown>): Promise<Erasures> {
  let read: Erasures | undefined;
  await platform
    .transaction(async (tx) => {
      await later(tx);
      read = await readErasures(tx);
      tx.rollback();
    })
    .catch((err: unknown) => {
      if (!(err instanceof TransactionRollbackError)) throw err;
    });
  return read!;
}
/** The replay as the entry point runs it: plan (no mismatch), apply, verify. */
async function replay(source: Erasures | null) {
  const plan = await planReplay(platform, source);
  expect(plan.mismatches).toEqual([]);
  const applied = await applyReplay(platform, plan);
  return { plan, applied, verified: await verifyReplay(platform, plan) };
}

describe("restore replay of erasures (T-33, SEC-23, D-52)", () => {
  it("re-applies an order redaction made after the dump through the redaction's own code, copies its record verbatim and audits it; the dump's own record and a second replay change nothing", async () => {
    const s = await makeStore("era-r");
    await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "EAAB-fake-never-sent", enabled: true });
    const inDump = await completed(s, { buyerEmail: "budi@example.com" });
    const afterDump = await completed(s, { buyerPhone: "089900001111", buyerEmail: "lain@example.com" });
    await runOnce(platform, { workerId: "W" }); // notifications -> order_notification + mail_outbox
    await submitReview(db, { storeId: s.storeId, orderId: afterDump }, { variantId: s.variantId, rating: 2, body: "Kata pembeli." }); // T-170
    await answerReview(s.owner, (await listReviews(s.owner)).reviews[0]!.id, "Maaf, Kak Budi.");
    await redactOrders(s.owner, { orderIds: [inDump] }); // in the dump: redacted and recorded before it was taken
    const applied = await orderRow(inDump);
    const source = await sourceAfter((tx) => redactOrders(inTx(s.owner, tx), { orderIds: [afterDump] }));
    const recordAfter = source.records.find((r) => r.orderId === afterDump)!;
    expect(recordAfter.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);

    const { plan, applied: result, verified } = await replay(source);
    expect(plan.batches.map((b) => b.records.map((r) => r.orderId))).toEqual([[inDump], [afterDump]]);
    expect(result).toEqual({ written: 1 });

    expect(await orderRow(afterDump)).toMatchObject({ buyerName: REDACTED, buyerPhone: REDACTED, buyerEmail: null, shippingAddress: REDACTED });
    expect(await platform.select().from(orderSignalContext).where(eq(orderSignalContext.orderId, afterDump))).toEqual([]);
    expect((await platform.select().from(signalEvent).where(eq(signalEvent.orderId, afterDump))).every((e) => !("user" in (e.payload as object)))).toBe(true);
    const notes = await platform.select().from(orderNotification).where(and(eq(orderNotification.orderId, afterDump), eq(orderNotification.recipient, "buyer")));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => n.toEmail === REDACTED)).toBe(true);
    const mails = await platform.select().from(mailOutbox).where(eq(mailOutbox.orderId, afterDump));
    expect(mails.length).toBeGreaterThan(0);
    expect(mails.every((m) => m.textBody === REDACTED && m.htmlBody === null)).toBe(true);
    expect(await platform.select().from(productReview)).toMatchObject([{ orderId: afterDump, rating: 2, buyerName: null, body: "", reply: null, repliedAt: null }]);
    expect(await orderRow(inDump)).toEqual(applied); // the record already in the dump: not rewritten, updated_at untouched

    // The source row is copied as it was (actor, source, timestamp to the microsecond); the replay's own writes carry the restore actor.
    const own = (await readErasures(platform)).records.find((r) => r.orderId === afterDump);
    expect(own).toEqual(recordAfter);
    const [log] = await audits(s.storeId, "privacy.redact_replay");
    expect(log!.actorUserId).toBe(RESTORE_ACTOR);
    expect(JSON.parse(log!.reason!)).toMatchObject({ source: "seller", orderIds: [afterDump], copied: 1, recordedAt: recordAfter.createdAt, counts: { orders: 1, signalContexts: 1, signalEvents: 1, grants: 0, reviews: 1, notes: 0 } });
    expect((await audits(s.storeId, "privacy.redact")).length).toBe(1); // the original redaction's audit row only
    expect(verified).toEqual({ orders: 2, sessions: 0, failures: [] });

    // Idempotent: the copied record now matches the source's, so a second replay finds nothing to copy or change and writes no audit row.
    const again = await replay(source);
    expect(again.applied).toEqual({ written: 0 });
    expect(again.verified.failures).toEqual([]);
    expect((await audits(s.storeId, "privacy.redact_replay")).length).toBe(1);
    expect((await platform.select().from(orderRedaction).where(eq(orderRedaction.storeId, s.storeId))).length).toBe(2);
  });

  it("a seller's session erasure made after the dump is replayed by its key digest, in its own store only, e-mail-only sessions included, and verified (review P1)", async () => {
    const a = await makeStore("era-s");
    const b = await makeStore("era-t");
    const y = await session(a, { buyerPhone: "+62 812-7777-0001" }); // another spelling of PHONE
    const mailOnly = await session(a, { buyerName: "", buyerPhone: "", shippingAddress: "", buyerEmail: "Solo@Example.com" });
    const other = await session(a, { buyerPhone: "089900001111", buyerEmail: "lain@example.com", buyerName: "Orang Lain" });
    const foreign = await session(b); // the same buyer in another store
    const source = await sourceAfter(async (tx) => {
      expect(await redactCheckoutSessions(inTx(a.owner, tx), PHONE)).toEqual({ checkoutSessions: 1 });
      expect(await redactCheckoutSessions(inTx(a.owner, tx), "solo@example.com")).toEqual({ checkoutSessions: 1 });
    });
    expect(await contactOf(y.id)).toMatchObject({ buyerPhone: "+62 812-7777-0001" }); // the copy still holds what the source erased

    const { plan, applied, verified } = await replay(source);
    expect(plan.erasures.map((e) => e.sessions)).toEqual([[y.id], [mailOnly.id]]);
    expect(applied).toEqual({ written: 0 });
    expect(await contactOf(y.id)).toEqual(ERASED);
    expect(await contactOf(mailOnly.id)).toEqual(NOTHING);
    expect(await contactOf(other.id)).toMatchObject({ buyerName: "Orang Lain", buyerPhone: "089900001111", buyerEmail: "lain@example.com" });
    expect(await contactOf(foreign.id)).toMatchObject({ buyerName: "Budi Santoso", buyerPhone: PHONE, buyerEmail: "budi@example.com" });
    expect(verified).toEqual({ orders: 0, sessions: 2, failures: [] });

    // One replay row per erasure, naming it (never the key), so the copy's audit rows match the source's one for one and a later replay skips it.
    const rows = await audits(a.storeId, "privacy.redact_replay");
    expect(rows.map((r) => JSON.parse(r.reason!))).toEqual(
      source.sessionErasures.map((e) => ({ kind: "sessions", erasure: { actorUserId: e.actorUserId, createdAt: e.createdAt, reason: e.reason }, checkoutSessions: 1 })),
    );
    expect(JSON.stringify(rows)).not.toContain("solo@");
    expect(await audits(b.storeId, "privacy.redact_replay")).toEqual([]);
    expect((await planReplay(platform, source)).erasures).toEqual([]);
  });

  it("an order placed and redacted after the dump: its cart's session is found by the source order's cart, the buyer's other sessions by their empty state in the source (review P1)", async () => {
    const s = await makeStore("era-z");
    const z = await session(s, { buyerName: "Zed", buyerPhone: "089900007777", buyerEmail: "zed@example.com" });
    const zOther = await session(s, { buyerName: "Zed lagi", buyerPhone: "0899-0000-7777", buyerEmail: "" });
    const zMail = await session(s, { buyerName: "", buyerPhone: "", shippingAddress: "", buyerEmail: "zed@example.com" });
    const bystander = await session(s, { buyerName: "Orang Lain", buyerPhone: "089900001111", buyerEmail: "lain@example.com" });
    let zOrder = 0;
    const source = await sourceAfter(async (tx) => {
      ({ orderId: zOrder } = await placeOrder(tx, z.cartId, buyer({ buyerName: "Zed", buyerPhone: "089900007777", buyerEmail: "zed@example.com" })));
      await redactOrders(inTx(s.owner, tx), { orderIds: [zOrder], override: true, reason: "permintaan pembeli" });
    });
    expect(await platform.select().from(order).where(eq(order.id, zOrder))).toEqual([]); // the order is not in the copy

    const { plan, applied, verified } = await replay(source);
    expect(plan.absent).toBe(1);
    expect(plan.batches).toEqual([expect.objectContaining({ records: [], absent: [expect.objectContaining({ orderId: zOrder })], sessions: [z.id] })]);
    expect(plan.emptySessions).toEqual(new Map([[s.storeId, [zOther.id, zMail.id]]]));
    expect(applied).toEqual({ written: 0 });
    expect(await contactOf(z.id)).toEqual(ERASED);
    expect(await contactOf(zOther.id)).toEqual(ERASED);
    expect(await contactOf(zMail.id)).toEqual(NOTHING);
    expect(await contactOf(bystander.id)).toMatchObject({ buyerName: "Orang Lain", buyerPhone: "089900001111", buyerEmail: "lain@example.com" });
    expect(verified).toEqual({ orders: 0, sessions: 3, failures: [] });
    const reasons = (await audits(s.storeId, "privacy.redact_replay")).map((r) => JSON.parse(r.reason!));
    expect(reasons).toEqual([
      expect.objectContaining({ orderIds: [], absentOrderIds: [zOrder], counts: expect.objectContaining({ checkoutSessions: 1 }), override: true, reason: "permintaan pembeli" }),
      { kind: "sessions", emptyInSource: [zOther.id, zMail.id], checkoutSessions: 2 },
    ]);
  });

  it("the sessions a redaction matched by the buyer's contact are read before the overwrite and verified: a replay that missed them fails the check (review P2)", async () => {
    const s = await makeStore("era-c");
    const o = await completed(s, { buyerPhone: "089900005555", buyerEmail: "cee@example.com" });
    const byPhone = await session(s, { buyerName: "Cee", buyerPhone: "0899-0000-5555", buyerEmail: "" });
    const byMail = await session(s, { buyerName: "", buyerPhone: "", shippingAddress: "", buyerEmail: "CEE@example.com" });
    const source = await sourceAfter((tx) => redactOrders(inTx(s.owner, tx), { orderIds: [o] }));
    const plan = await planReplay(platform, source);
    expect(plan.mismatches).toEqual([]);
    expect(plan.batches.find((b) => b.records.some((r) => r.orderId === o))!.sessions).toEqual([byPhone.id, byMail.id]);

    // A broken replay: the order's own cart only (as for a retention record) and none of the source's empty sessions.
    const broken = await planReplay(platform, { ...source, records: source.records.map((r) => ({ ...r, source: "retention" as const })), emptySessions: [] });
    await applyReplay(platform, broken);
    expect((await orderRow(o)).buyerPhone).toBe(REDACTED); // the order itself was overwritten, so its contact can no longer find the sessions
    expect(await contactOf(byPhone.id)).toMatchObject({ buyerName: "Cee" });
    expect((await verifyReplay(platform, plan)).failures).toEqual([
      { kind: "session", storeId: s.storeId, sessionId: byPhone.id },
      { kind: "session", storeId: s.storeId, sessionId: byMail.id },
    ]);
    expect(await contactOf(byPhone.id)).toMatchObject({ buyerName: "Cee" }); // the check was rolled back

    // The replay itself overwrites the sessions it planned, although the order's contact is gone by now.
    await applyReplay(platform, plan);
    expect(await contactOf(byPhone.id)).toEqual(ERASED);
    expect(await contactOf(byMail.id)).toEqual(NOTHING);
    expect((await verifyReplay(platform, plan)).failures).toEqual([]);
  });

  it("the check names each order that still holds data and what it holds, digital grants included, and changes nothing itself (review P2)", async () => {
    const d = await makeStore("era-g");
    const me = bindSession(d.owner, await sessionOf(d.ownerId));
    await acceptSellerTerms(me, { version: 1, agreed: true });
    await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Pemilik Digital", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
    const digId = await createProduct(me, { title: "E-Book Replay", kind: "digital", status: "draft", variant: { title: "PDF", price: 65_000, stock: 0 } });
    await addAccessLink(me, digId, { label: "Unduh PDF", url: "https://drive.google.com/file/d/t33-fixture/view" });
    await updateProduct(me, digId, { title: "E-Book Replay", description: "", kind: "digital", status: "active", slug: null });
    const [dv] = await admin.select().from(variant).where(eq(variant.productId, digId));
    const cartId = await setCartLine(d.sf, undefined, { variantId: dv!.id, quantity: 1 }, "add");
    const { orderId: digital } = await placeOrder(db, cartId, { idempotencyKey: randomUUID(), buyerName: "Pembeli", buyerPhone: "081255556666", buyerEmail: "dig@example.com", paymentMethod: "bank_transfer" }, fakeProviders);
    await confirmBankTransfer(me, { orderId: digital, reason: "Dana masuk rekening" });
    const grants = () => platform.select({ state: digitalGrant.state }).from(digitalGrant).where(eq(digitalGrant.orderId, digital));
    expect(await grants()).toEqual([{ state: "active" }]);
    // The bank account puts the digital store on its own accounts, where platform shipping is refused (T-107), so the COD orders live in a second store.
    const p = await makeStore("era-h");
    const clean = await completed(p, { buyerPhone: "081200000001" });
    await redactOrders(p.owner, { orderIds: [clean] }); // in the dump and clean
    const recordedOnly = await completed(p, { buyerPhone: "081200000002" });
    await platform.insert(orderRedaction).values({ storeId: p.storeId, orderId: recordedOnly, actorUserId: p.ownerId, source: "seller" }); // a broken replay: record, no overwrite
    const source = await sourceAfter((tx) => redactOrders(inTx(me, tx), { orderIds: [digital] }));

    const plan = await planReplay(platform, source);
    expect(plan.mismatches).toEqual([]);
    const before = await verifyReplay(platform, plan);
    expect(before.orders).toBe(3);
    expect(before.failures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "order", orderId: recordedOnly, recorded: true, holding: expect.arrayContaining(["orders", "signalContexts"]) }),
        expect.objectContaining({ kind: "order", orderId: digital, recorded: false, holding: expect.arrayContaining(["orders", "grants"]) }),
      ]),
    );
    expect(before.failures).toHaveLength(2); // the clean order of the same slice is not named
    expect(await grants()).toEqual([{ state: "active" }]); // the check's runs were rolled back
    expect((await orderRow(recordedOnly)).buyerName).toBe("Budi Santoso");

    expect(await applyReplay(platform, plan)).toEqual({ written: 1 });
    expect(await grants()).toEqual([{ state: "revoked" }]);
    const [log] = (await audits(d.storeId, "privacy.redact_replay")).filter((r) => JSON.parse(r.reason!).orderIds.includes(digital));
    expect(JSON.parse(log!.reason!).counts).toMatchObject({ orders: 1, grants: 1 });
    expect(await verifyReplay(platform, plan)).toEqual({ orders: 3, sessions: 0, failures: [] });
  });

  it("refuses a source that is not this copy's (another store lineage, another order or session under the same id, a missing or altered record) before writing anything (review P2)", async () => {
    const s = await makeStore("era-m");
    const inDump = await completed(s, {});
    await redactOrders(s.owner, { orderIds: [inDump] });
    const later = await completed(s, { buyerPhone: "089900003333" });
    const lone = await session(s, { buyerPhone: "089900004444", buyerName: "Sesi" });
    const truth = await sourceAfter(async (tx) => {
      await redactOrders(inTx(s.owner, tx), { orderIds: [later] });
      await redactCheckoutSessions(inTx(s.owner, tx), "089900004444");
    });
    const snapshot = async () => ({
      orders: await platform.select().from(order).orderBy(order.id),
      sessions: await platform.select().from(checkoutSession).orderBy(checkoutSession.id),
      records: await platform.select().from(orderRedaction),
      audits: await platform.select().from(auditLog).orderBy(auditLog.id),
    });
    const before = await snapshot();
    const theirs = truth.records.find((r) => r.orderId === later)!;
    const absentOn = (cartId: string): RedactionRecord => ({ ...theirs, orderId: 9_999_999, order: { ...theirs.order, cartId } });
    const cases: [string, Erasures, RegExp][] = [
      ["re-created store", { ...truth, stores: truth.stores.map((x) => ({ ...x, createdAt: "2020-01-01T00:00:00.000000Z" })) }, /store \d+ was created at another time/],
      ["no common store", { ...truth, stores: [] }, /holds none of the stores/],
      ["another order under the id", { ...truth, records: truth.records.map((r) => (r.orderId === later ? { ...r, order: { ...r.order, cartId: randomUUID() } } : r)) }, /is another order here/],
      ["another request under the id", { ...truth, records: truth.records.map((r) => (r.orderId === later ? { ...r, order: { ...r.order, requestHash: "f".repeat(64) } } : r)) }, /is another order here/],
      ["the dump's record altered", { ...truth, records: truth.records.map((r) => (r.orderId === inDump ? { ...r, actorUserId: "someone-else" } : r)) }, /differs in the source/],
      ["the dump's record missing", { ...truth, records: truth.records.filter((r) => r.orderId !== inDump) }, /redacted here but not in the source/],
      ["an absent order on a cart of an order here", { ...truth, records: [...truth.records, absentOn((await orderRow(later)).cartId)] }, /its cart belongs to order/],
      ["another session under the id", { ...truth, emptySessions: truth.emptySessions.map((x) => (x.id === lone.id ? { ...x, publicId: randomUUID() } : x)) }, /is another session here/],
      ["an unreadable session erasure", { ...truth, sessionErasures: [...truth.sessionErasures, { ...truth.sessionErasures[0]!, createdAt: "2026-01-01T00:00:00.000000Z", reason: "phone:zz" }] }, /cannot be read/],
    ];
    for (const [name, source, why] of cases) {
      const plan = await planReplay(platform, source);
      expect(plan.mismatches, name).toEqual(expect.arrayContaining([expect.stringMatching(why)]));
      await expect(applyReplay(platform, plan), name).rejects.toMatchObject({ code: "replay_mismatch" });
    }
    expect(await snapshot()).toEqual(before);
    expect(truth.emptySessions.map((x) => x.id)).toContain(lone.id);
    const { verified } = await replay(truth); // the true source replays
    expect(verified.failures).toEqual([]);
    expect(await contactOf(lone.id)).toEqual(ERASED);
  });

  it("a bounce that arrives after the redaction keeps the placeholder, so the dump's own record replays without a write (review P3)", async () => {
    vi.stubEnv("MAIL_MODE", "provider");
    vi.stubEnv("MAIL_PROVIDER", "fake");
    vi.stubEnv("MAIL_FROM", "no-reply@mail.example.test");
    setMailTransport(new FakeMailTransport("accepted"));
    const s = await makeStore("era-b");
    const o = await completed(s, { buyerEmail: "bounce@example.com" });
    for (let i = 0; i < 4; i++) if ((await runOnce(platform, { workerId: "B" })).length === 0) break; // notifications, then their delivery
    const accepted = (await platform.select().from(mailOutbox).where(eq(mailOutbox.orderId, o))).filter((m) => m.deliveryStatus === "accepted");
    expect(accepted.length).toBeGreaterThan(0);
    await redactOrders(s.owner, { orderIds: [o] });
    for (const m of accepted) await recordMailDeliveryResult(platform, m.id, "fake", { status: "bounced", messageId: m.providerMessageId! });
    const mails = await platform.select().from(mailOutbox).where(eq(mailOutbox.orderId, o));
    expect(mails.filter((m) => m.deliveryStatus === "bounced")).toHaveLength(accepted.length);
    expect(mails.every((m) => m.textBody === REDACTED && m.htmlBody === null)).toBe(true);

    const { applied, verified } = await replay(null);
    expect(applied).toEqual({ written: 0 });
    expect(verified).toEqual({ orders: 1, sessions: 0, failures: [] });
    expect(await audits(s.storeId, "privacy.redact_replay")).toEqual([]);
  });

  it("refuses a swapped run: a session erasure this database holds and the source lacks, or a newer order, session or audit row here (second review P2-1)", async () => {
    const s = await makeStore("era-w");
    const typed = await session(s, { buyerName: "Wati", buyerPhone: "089900007777", buyerEmail: "wati@example.com" });
    const dump = await readErasures(platform); // the restored copy, as the dump left it
    // The old database after the dump: a seller session erasure, a new order and a new session.
    await redactCheckoutSessions(s.owner, "089900007777");
    await completed(s, { buyerPhone: "089900008888" });
    const later = await session(s, { buyerName: "Baru", buyerPhone: "089900009999", buyerEmail: "baru@example.com" });
    const before = { typed: await contactOf(typed.id), later: await contactOf(later.id), audits: await audits(s.storeId, "privacy.redact_replay") };

    // Swapped: this (old) database named as the restored copy, the dump as the source.
    const swapped = await planReplay(platform, dump);
    expect(swapped.mismatches).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^session erasure of store \d+ at .+: made here but not in the source$/),
        expect.stringMatching(/^this database holds a newer order \(.+\) than the source \(.+\)/),
        expect.stringMatching(/^this database handed out checkout session id \d+, past the source's last \(\d+\): swapped databases/),
        expect.stringMatching(/^this database holds a newer audit row \(.+\) than the source \(.+\)/),
      ]),
    );
    await expect(applyReplay(platform, swapped)).rejects.toMatchObject({ code: "replay_mismatch" });
    expect({ typed: await contactOf(typed.id), later: await contactOf(later.id), audits: await audits(s.storeId, "privacy.redact_replay") }).toEqual(before);

    // The right direction passes, and so does a rerun: the replay writes no order, session or audit row other than its own replay rows.
    const source = await readErasures(platform);
    expect((await planReplay(platform, source)).mismatches).toEqual([]);
    await platform.insert(auditLog).values({ actorUserId: RESTORE_ACTOR, storeId: s.storeId, action: "privacy.redact_replay", reason: JSON.stringify({ kind: "sessions", emptyInSource: [], checkoutSessions: 0 }) });
    expect((await planReplay(platform, source)).mismatches).toEqual([]);
    // A session the source purged after the dump (the cleanup deletes them after 30 days) does not make the source look older: the sequence keeps counting.
    expect((await planReplay(platform, await sourceAfter((tx) => tx.delete(checkoutSession).where(eq(checkoutSession.id, later.id))))).mismatches).toEqual([]);
    expect((await planReplay(platform, { ...source, newest: { ...source.newest, sessionId: null } })).mismatches).toEqual([expect.stringMatching(/^this database handed out checkout session id \d+, past the source's last \(none\)/)]);
    // Any other write after the restore is one: here a row that only looks like the replay's.
    await platform.insert(auditLog).values({ actorUserId: s.ownerId, storeId: s.storeId, action: "privacy.redact_replay", reason: "{}" });
    expect((await planReplay(platform, source)).mismatches).toEqual([expect.stringMatching(/^this database holds a newer audit row \(.+\) than the source/)]);
  });

  it("counts a session erasure as applied only from the replay's own audit row, not from a look-alike written by anyone else (second review P3)", async () => {
    const s = await makeStore("era-v");
    const v = await session(s, { buyerName: "Vina", buyerPhone: "089900005151", buyerEmail: "" });
    const source = await sourceAfter((tx) => redactCheckoutSessions(inTx(s.owner, tx), "089900005151"));
    const [e] = source.sessionErasures;
    // A row shaped like the replay's, by the seller, dated before the dump (so the copy is not newer than the source).
    await platform.insert(auditLog).values({
      actorUserId: s.ownerId,
      storeId: s.storeId,
      action: "privacy.redact_replay",
      reason: JSON.stringify({ kind: "sessions", erasure: { actorUserId: e!.actorUserId, createdAt: e!.createdAt, reason: e!.reason }, checkoutSessions: 1 }),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    const { plan, verified } = await replay(source);
    expect(plan.erasures.map((x) => x.sessions)).toEqual([[v.id]]);
    expect(await contactOf(v.id)).toEqual(ERASED);
    expect(verified).toEqual({ orders: 0, sessions: 1, failures: [] });
  });

  it("reads one database's erasures in one repeatable-read, read-only transaction (second review P3)", async () => {
    const original = platform.transaction.bind(platform);
    let seen: Record<string, unknown> | undefined;
    const spy = vi.spyOn(platform, "transaction").mockImplementation(((fn: (tx: Tx) => Promise<unknown>, config?: Parameters<typeof platform.transaction>[1]) =>
      original(async (tx) => {
        [seen] = await tx.execute<Record<string, unknown>>(sql`select current_setting('transaction_isolation') as isolation, current_setting('transaction_read_only') as read_only`);
        return fn(tx);
      }, config)) as typeof platform.transaction);
    try {
      await readErasures(platform);
    } finally {
      spy.mockRestore();
    }
    expect(seen).toEqual({ isolation: "repeatable read", read_only: "on" });
  });

  it("applies and checks more than one slice of 1000: orders, records and sessions past the first slice are overwritten, copied and checked (second review P3)", { timeout: 120_000 }, async () => {
    const s = await makeStore("era-l");
    const first = await completed(s, { buyerPhone: "089900002222", buyerEmail: "massal@example.com" });
    const kept = await session(s, { buyerName: "Sisa", buyerPhone: "089900003131", buyerEmail: "sisa@example.com" });
    // 1,100 more orders (copies of the first under new ids, carts and keys) and 1,100 sessions on new carts (copies of `kept`), one statement each.
    // (`lateral`: a composite expanded with `.*` would otherwise be computed once per column.)
    await admin.execute(sql`insert into "order" overriding system value
      select (x.r).* from "order" o, generate_series(1, 1100) g,
        lateral (select jsonb_populate_record(null::"order", to_jsonb(o) || jsonb_build_object('id', nextval(pg_get_serial_sequence('"order"', 'id')), 'cart_id', gen_random_uuid(), 'idempotency_key', 't33-bulk-' || g)) as r) x
      where o.id = ${first}`);
    const bulk = await admin.execute<{ id: number; cart_id: string }>(sql`with c as (insert into cart (id, store_id) select gen_random_uuid(), ${s.storeId}::bigint from generate_series(1, 1100) returning id)
      insert into checkout_session overriding system value
      select (x.r).* from checkout_session k, c,
        lateral (select jsonb_populate_record(null::checkout_session, to_jsonb(k) || jsonb_build_object('id', nextval(pg_get_serial_sequence('checkout_session', 'id')), 'cart_id', c.id, 'public_id', gen_random_uuid())) as r) x
      where k.id = ${kept.id} returning id::int as id, cart_id`);
    const orders = await platform
      .select({ id: order.id, cartId: order.cartId, createdAt: sql<string>`to_char(${order.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`, requestHash: order.requestHash })
      .from(order)
      .where(eq(order.storeId, s.storeId))
      .orderBy(order.id);
    expect(orders).toHaveLength(1101);
    expect(bulk).toHaveLength(1100);

    // The source redacted every order in one batch, plus 1,100 orders placed after the dump on the new carts (absent here: only their sessions).
    const at = "2026-12-15T05:06:07.000001Z";
    const rec = (orderId: number, o: RedactionRecord["order"]): RedactionRecord => ({ storeId: s.storeId, orderId, actorUserId: s.ownerId, source: "seller", override: false, reason: null, createdAt: at, order: o });
    const source: Erasures = {
      ...(await readErasures(platform)),
      records: [...orders.map((o) => rec(o.id, { cartId: o.cartId, createdAt: o.createdAt, requestHash: o.requestHash })), ...bulk.map((x, i) => rec(90_000_000 + i, { cartId: x.cart_id, createdAt: at, requestHash: "0".repeat(64) }))],
    };
    const { plan, applied, verified } = await replay(source);
    expect(plan.batches).toHaveLength(1);
    expect(plan.batches[0]!.sessions).toHaveLength(1100);
    expect(applied).toEqual({ written: 1101 });
    expect(verified).toEqual({ orders: 1101, sessions: 1100, failures: [] });
    const [left] = await platform.execute<{ orders: number; sessions: number; records: number }>(sql`select
      (select count(*)::int from "order" where store_id = ${s.storeId} and buyer_name <> ${REDACTED}) as orders,
      (select count(*)::int from checkout_session where store_id = ${s.storeId} and buyer_name <> ${REDACTED}) as sessions,
      (select count(*)::int from order_redaction where store_id = ${s.storeId}) as records`);
    expect(left).toEqual({ orders: 0, sessions: 1, records: 1101 }); // the one session left is `kept`, which no record reaches
    expect(await contactOf(kept.id)).toMatchObject({ buyerName: "Sisa" });

    // Data that comes back past the first slice is found: the last order and the last session.
    const lastOrder = orders.at(-1)!.id;
    const lastSession = Math.max(...bulk.map((x) => x.id));
    await admin.execute(sql`update "order" set buyer_name = 'Kembali' where id = ${lastOrder}`);
    await admin.execute(sql`update checkout_session set buyer_name = 'Kembali' where id = ${lastSession}`);
    expect((await verifyReplay(platform, plan)).failures).toEqual([
      { kind: "session", storeId: s.storeId, sessionId: lastSession },
      { kind: "order", storeId: s.storeId, orderId: lastOrder, recordedAt: at, recorded: true, holding: ["orders"] },
    ]);
  });

  it("plans 70,000 records in slices: no statement passes the 65,534-parameter limit of postgres.js (review P3)", { timeout: 120_000 }, async () => {
    const s = await makeStore("era-k");
    const own = await readErasures(platform);
    const records: RedactionRecord[] = Array.from({ length: 70_000 }, (_, i) => ({
      storeId: s.storeId,
      orderId: 50_000_000 + i,
      actorUserId: "system:retention",
      source: "retention",
      override: false,
      reason: null,
      createdAt: "2026-12-15T03:04:05.123456Z",
      order: { cartId: randomUUID(), createdAt: "2026-12-01T00:00:00.000000Z", requestHash: "0".repeat(64) },
    }));
    const { plan, applied, verified } = await replay({ ...own, records });
    expect(plan.absent).toBe(70_000);
    expect(plan.batches).toHaveLength(1);
    expect(applied).toEqual({ written: 0 });
    expect(verified).toEqual({ orders: 0, sessions: 0, failures: [] });
  });
});

describe("erasure-replay.ts connections, arguments and exit codes (review P2, P3; second review P2-1, P3)", () => {
  const base = process.env.PLATFORM_DATABASE_URL!;
  const name = new URL(base).pathname.slice(1);
  const entry = fileURLToPath(new URL("../src/erasure-replay.ts", import.meta.url));
  const run = (args: string[], url = base) => {
    const r = spawnSync(process.execPath, [entry, ...args], { env: { ...process.env, PLATFORM_DATABASE_URL: url }, encoding: "utf8", timeout: 60_000 });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it("opens each database by name and proves it: no database parameter, the database it asked for, a source that cannot write", async () => {
    await expect(openReplayDb(`${base}?database=postgres`, name)).rejects.toThrow("must not carry a database parameter");
    await expect(openReplayDb(`${base}?data%62ase=postgres`, name)).rejects.toThrow("must not carry a database parameter"); // read as postgres.js decodes it
    await expect(assertReplayDb(platform, "bukalaris_not_this_one", false)).rejects.toThrow("reached another database");
    await expect(openReplayDb(`${base}?default_transaction_read_only=off`, name, true)).rejects.toThrow("is not read-only");
    await expect(openReplayDb("postgres://bukalaris_platform:CANARY-PW@[::1", name)).rejects.toThrow(); // a malformed URL is a rejection, not an uncaught throw
    const source = await openReplayDb(base, name, true);
    try {
      await expect(source.insert(auditLog).values({ actorUserId: RESTORE_ACTOR, action: "t33.write_probe" })).rejects.toMatchObject({ cause: { code: "25006" } });
      expect((await readErasures(source)).stores).toEqual([]);
    } finally {
      await source.$client.end();
    }
    const target = await openReplayDb(base.replace(/\/[^/?]+$/, "/postgres"), name); // the path is ignored: the name decides
    await target.$client.end();
  });

  it("takes named arguments only: --restored with --source or --source-lost, each once (second review P2-1)", () => {
    expect(replayArgs(["--restored", "bukalaris_a", "--source", "bukalaris_b"])).toEqual({ restored: "bukalaris_a", source: "bukalaris_b" });
    expect(replayArgs(["--source=bukalaris_b", "--restored=bukalaris_a"])).toEqual({ restored: "bukalaris_a", source: "bukalaris_b" });
    expect(replayArgs(["--restored", "bukalaris_a", "--source-lost"])).toEqual({ restored: "bukalaris_a", source: null });
    const refused = [
      ["bukalaris_a", "bukalaris_b"], // the old positional form: which one is written is not named
      ["bukalaris_a", "--source-lost"],
      ["--restored", "bukalaris_a", "--source-lost", "bukalaris_b"], // a stray positional next to the flags
      ["--restored", "bukalaris_a"], // neither a source nor the acknowledgement
      ["--restored", "bukalaris_a", "--source", "bukalaris_b", "--source-lost"], // both
      ["--restored", "bukalaris_a", "--restored", "bukalaris_c", "--source", "bukalaris_b"], // twice
      ["--restored", "bukalaris_a", "--source", "bukalaris_b", "--source", "bukalaris_c"],
      ["--restored", "bukalaris_a", "--source", "bukalaris_a"], // one database
      ["--restored", "postgres", "--source", "bukalaris_b"], // not a bukalaris* name
      ["--restored", "bukalaris_a", "--source", "bukalaris_b;drop"],
      ["--restored", "bukalaris_a", "--target", "bukalaris_b"], // unknown option
      ["--restored"],
    ];
    for (const args of refused) expect(replayArgs(args), args.join(" ")).toBeNull();
  });

  it("never prints a URL from an error, whatever the driver puts in its message (second review P3)", () => {
    const err = new Error("Failed query", { cause: new Error("connect to postgres://bukalaris_platform:CANARY-PW@db:5432/x refused; retry postgresql://u:CANARY-2@h/y") });
    expect(safeError(err)).toBe("Error: connect to [url] refused; retry [url]");
  });

  it("the entry point fails closed: usage 2, an unacknowledged lost source 2, a run that cannot open its databases 1 without printing the URL; --source-lost replays the copy's own records", { timeout: 120_000 }, async () => {
    const s = await makeStore("era-x");
    const ok = await completed(s, {});
    await redactOrders(s.owner, { orderIds: [ok] });

    expect(run(["--restored", name])).toMatchObject({ code: 2, err: expect.stringContaining("usage:") }); // no source and no --source-lost
    expect(run([name, "--source-lost"]).code).toBe(2); // positional
    expect(run(["--restored", name, "--source", name]).code).toBe(2);
    expect(run(["--restored", name, "--source-lost"], `${base}?database=postgres`)).toMatchObject({ code: 2, err: expect.stringContaining("must not carry a database parameter") });
    const bad = run(["--restored", name, "--source-lost"], "postgres://bukalaris_platform:CANARY-PW@[::1/x");
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("erasure: replay failed:");
    expect(bad.out + bad.err).not.toContain("CANARY-PW");
    expect(run(["--restored", name, "--source", `${name}_gone`])).toMatchObject({ code: 1, err: expect.stringContaining("erasure: replay failed:") });

    const lost = run(["--restored", name, "--source-lost"]);
    expect(lost.code).toBe(0);
    expect(lost.err).toContain("WARNING --source-lost");
    expect(lost.out).toMatch(/^erasure_replayed=1 expected=1 orders=1\/1 sessions=0\/0 written=0 orders_absent=0 session_erasures=0 mismatches=0 source=none$/m);

    // The copy's own records are re-applied, not only checked: one that was recorded but never overwritten is overwritten and then verified.
    const broken = await completed(s, { buyerPhone: "089900006666" });
    await platform.insert(orderRedaction).values({ storeId: s.storeId, orderId: broken, actorUserId: s.ownerId, source: "seller" });
    const fixed = run(["--restored", name, "--source-lost"]);
    expect(fixed.code).toBe(0);
    expect(fixed.out).toMatch(/^erasure_replayed=2 expected=2 orders=2\/2 sessions=0\/0 written=0 .* source=none$/m);
    expect(await orderRow(broken)).toMatchObject({ buyerName: REDACTED, buyerPhone: REDACTED });
  });

  it("on two real databases: the source is only read, on a read-only connection; a swapped run and a failed check exit 1; the right run exits 0 and reruns (second review P2-1, P3)", { timeout: 180_000 }, async () => {
    // Scratch databases next to the test database: S plays the old database, R the dump restored from it, F another restore whose check fails.
    const [S, R, F] = ["t33s", "t33r", "t33f"].map((x) => `${name}_${x}`) as [string, string, string];
    const superuser = (db: string) => Object.assign(new URL(process.env.TEST_DATABASE_URL!), { pathname: `/${db}` }).toString();
    const drop = () => Promise.all([S, R, F].map((db) => admin.execute(sql.raw(`drop database if exists "${db}" with (force)`))));
    const onDb = async <T>(db: string, fn: (c: Db) => Promise<T>, url = superuser(db)) => {
      const c = createDb(url);
      try {
        return await fn(c);
      } finally {
        await c.$client.end();
      }
    };
    const snapshot = (db: string) =>
      onDb(db, async (c) => (await c.execute(sql`select (select jsonb_agg(to_jsonb(t) order by t.id) from checkout_session t) as sessions, (select jsonb_agg(to_jsonb(t) order by t.id) from audit_log t) as audits, (select jsonb_agg(to_jsonb(t) order by t.id) from store t) as stores`))[0]);
    const holds = (db: string, id: number) => onDb(db, async (c) => (await c.execute<{ holds: boolean }>(sql`select buyer_name is not null and buyer_name <> ${REDACTED} as holds from checkout_session where id = ${id}`))[0]?.holds);
    const PHONE_K = "089900004242";

    await drop();
    try {
      // The dump's content: a store with a typed session K and a session J that was empty when the dump was taken.
      const s = await makeStore("era-2db");
      const k = await session(s, { buyerName: "Kiki", buyerPhone: PHONE_K, buyerEmail: "kiki@example.com" });
      const j = await session(s, { buyerName: "Jaka", buyerPhone: "089900004343", buyerEmail: "" });
      expect((await captureCheckoutSession(db, j.cartId, { buyerName: "", buyerPhone: "", buyerEmail: "", shippingAddress: "" })).saved).toBe(true);
      await prepareLocalDatabase(superuser(S));
      await onDb(S, (c) => migrate(c, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) }), localRoleUrl(superuser(S), "bukalaris_owner"));
      await onDb(S, async (c) => {
        for (const [table, where] of [["store", sql`t.id = ${s.storeId}`], ["cart", sql`t.id in (${k.cartId}::uuid, ${j.cartId}::uuid)`], ["checkout_session", sql`t.id in (${k.id}, ${j.id})`]] as const) {
          const [{ rows }] = (await admin.execute(sql`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as rows from ${sql.identifier(table)} t where ${where}`)) as unknown as [{ rows: unknown[] }];
          await c.execute(sql`insert into ${sql.identifier(table)} overriding system value select * from jsonb_populate_recordset(null::${sql.identifier(table)}, ${JSON.stringify(rows)}::jsonb)`);
        }
      });
      for (const copy of [R, F]) await admin.execute(sql.raw(`create database "${copy}" template "${S}" owner bukalaris_owner`)); // the dump, restored twice

      // After the dump, in the old database only: the seller erases K's phone, and a buyer types into J.
      await onDb(S, (app) => redactCheckoutSessions({ ...s.owner, exec: app }, PHONE_K), localRoleUrl(superuser(S), "bukalaris_app"));
      await onDb(S, (c) => c.execute(sql`update checkout_session set buyer_name = 'Jaka', buyer_phone = '089900004343', updated_at = now() where id = ${j.id}`));
      // F's overwrite of a session does not stick, so its check must fail.
      await onDb(F, async (c) => {
        await c.execute(sql.raw("create function t33_keep_name() returns trigger language plpgsql as $$ begin new.buyer_name := old.buyer_name; return new; end $$"));
        await c.execute(sql.raw("create trigger t33_keep_name before update on checkout_session for each row execute function t33_keep_name()"));
      });
      const before = await snapshot(S);

      // The source must be read-only: a URL parameter that turns that off fails the run before anything is read or written.
      const writable = run(["--restored", R, "--source", S], `${base}?default_transaction_read_only=off`);
      expect(writable).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`the connection to ${S} is not read-only`) });
      expect(await holds(R, k.id)).toBe(true);

      // Swapped (the old database named as the restored copy): refused before writing; the buyer's new session in S stays.
      const swapped = run(["--restored", S, "--source", R]);
      expect(swapped.code).toBe(1);
      expect(swapped.err).toMatch(/erasure: mismatch: session erasure of store \d+ at .+: made here but not in the source/);
      expect(swapped.err).toMatch(/erasure: mismatch: this database holds a newer audit row/);
      expect(swapped.err).toContain("erasure: nothing was written");
      expect(swapped.out).toMatch(new RegExp(`^erasure_replayed=0 expected=\\d+ .* mismatches=\\d+ source=${R}$`, "m"));
      expect(await snapshot(S)).toEqual(before);
      expect(await holds(S, j.id)).toBe(true);

      // The right direction: K's erasure replayed into R, S untouched; a rerun finds nothing to do and still exits 0.
      const right = run(["--restored", R, "--source", S]);
      expect(right).toMatchObject({ code: 0, out: `erasure_replayed=1 expected=1 orders=0/0 sessions=1/1 written=0 orders_absent=0 session_erasures=1 mismatches=0 source=${S}\n` });
      expect(await holds(R, k.id)).toBe(false);
      expect(await snapshot(S)).toEqual(before);
      expect(run(["--restored", R, "--source", S])).toMatchObject({ code: 0, out: `erasure_replayed=0 expected=0 orders=0/0 sessions=0/0 written=0 orders_absent=0 session_erasures=0 mismatches=0 source=${S}\n` });

      // A check that fails exits 1 and names the session; the source is still untouched.
      const failed = run(["--restored", F, "--source", S]);
      expect(failed.code).toBe(1);
      expect(failed.err).toContain(`erasure: checkout session ${s.storeId}/${k.id} still holds buyer data`);
      expect(failed.out).toMatch(new RegExp(`^erasure_replayed=0 expected=1 orders=0/0 sessions=0/1 written=0 .* mismatches=0 source=${S}$`, "m"));
      // A rerun does not hide it: the erasure is marked applied now, and the session, empty in the source, is checked again as such.
      const again = run(["--restored", F, "--source", S]);
      expect(again.code).toBe(1);
      expect(again.err).toContain(`erasure: checkout session ${s.storeId}/${k.id} still holds buyer data`);
      expect(await snapshot(S)).toEqual(before);
    } finally {
      await drop();
    }
  });
});
