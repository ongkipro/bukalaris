import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listAffiliateCatalog, rebuildAffiliateCatalog } from "../src/affiliate/catalog.ts";
import { COD_RETURN_MIN_ORDERS, addStoreNote, riskQueue, storeNotes } from "../src/ops/accounts-governance-stores.ts";
import { executeStaffMfaReset, requestStaffMfaReset } from "../src/ops/accounts-governance-staff.ts";
import { consumeApproval, decideApproval, payloadHash, requestApproval } from "../src/ops/capabilities-approvals.ts";
import { cancelOwnApproval } from "../src/ops/console-approvals.ts";
import { consoleMailHealth } from "../src/ops/console.ts";
import { consoleStorePanel, storeSubscriptionHistory } from "../src/ops/console-store.ts";
import { storefrontScope, type OperatorScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { approvalRequest, auditLog, mailOutbox, store, storeNote, supportAction, type OrderStatus } from "../src/schema.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { updateStoreIdentity } from "../src/storefront/content.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, DESTINATION, makeOperator, makeStore, platform } from "./helpers.ts";
import { billingTestSetup } from "./t50-fixtures.ts";
import { openStore, optIn, resetFixtures } from "./t52-fixtures.ts";

// T-199: what the Owner console gained. Every name, address and amount is a synthetic test value.

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const pg = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => "ok", (e: { code?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? String(e));
const auditOf = (action: string) => platform.select().from(auditLog).where(eq(auditLog.action, action));
const slugOf = async (id: number) => (await platform.select({ slug: store.slug }).from(store).where(eq(store.id, id)))[0]!.slug;

billingTestSetup();
beforeEach(() => resetFixtures());

describe("the requester takes back an own approval request", () => {
  const PAYLOAD = { storeId: 7, amountIdr: 25_000 };
  const SUBJECT = { actionKey: "ledger.adjust", targetKind: "store", targetId: "7" } as const;
  const people = async () => ({ asker: await makeOperator(["ledger.adjust"]), second: await makeOperator(["ledger.adjust"]) });
  const ask = async (op: OperatorScope) => (await requestApproval(op, { ...SUBJECT, payload: PAYLOAD, reason: "koreksi saldo toko" })).id;
  const run = (op: OperatorScope, id: number) => platform.transaction((tx) => consumeApproval(tx, op, { approvalId: id, ...SUBJECT, payloadSha256: payloadHash(PAYLOAD) }));
  const cancel = (op: OperatorScope, approvalId: number, reason = "salah jumlah") => code(cancelOwnApproval(op, { approvalId, reason }));
  const statusOf = async (id: number) => (await platform.select().from(approvalRequest).where(eq(approvalRequest.id, id)))[0]!.status;

  it("a pending and an approved request end cancelled with an audit row; neither can be decided or run afterwards", async () => {
    const { asker, second } = await people();
    const pending = await ask(asker);
    expect(await cancel(asker, pending, "tes")).not.toBe("ok"); // a reason of at least 5 characters
    expect(await cancel(asker, pending)).toBe("ok");
    expect(await statusOf(pending)).toBe("cancelled");
    expect(await code(decideApproval(second, pending, "approve"))).not.toBe("ok");
    const approved = await ask(asker);
    await decideApproval(second, approved, "approve");
    expect(await cancel(asker, approved)).toBe("ok");
    expect(await code(run(asker, approved))).toBe("approval_invalid");
    expect((await auditOf("approval.cancel")).map((a) => [a.actorUserId, a.subjectId, a.reason])).toEqual([[asker.userId, String(pending), "salah jumlah"], [asker.userId, String(approved), "salah jumlah"]]);
  });

  it("nobody cancels another person's request, not even one who could decide it", async () => {
    const { asker, second } = await people();
    const id = await ask(asker);
    expect(await cancel(second, id)).toBe("not_found");
    expect(await statusOf(id)).toBe("pending");
    expect(await cancel(await makeOperator(["tenants.read"]), id)).toBe("forbidden");
  });

  it("an executed or rejected request stays as it is", async () => {
    const { asker, second } = await people();
    const done = await ask(asker);
    await decideApproval(second, done, "approve");
    await run(asker, done);
    expect(await cancel(asker, done)).toBe("conflict");
    expect(await statusOf(done)).toBe("executed");
    const refused = await ask(asker);
    await decideApproval(second, refused, "reject");
    expect(await cancel(asker, refused)).toBe("conflict");
    expect(await auditOf("approval.cancel")).toEqual([]);
  });

  it("racing with the approval or with the execution, exactly one wins", async () => {
    const { asker, second } = await people();
    for (let i = 0; i < 5; i++) {
      const id = await ask(asker);
      const [c, d] = await Promise.all([cancel(asker, id), code(decideApproval(second, id, "approve"))]);
      // Approved first and then cancelled is a legal order too; what never happens is a request that both ended and stayed usable.
      expect([await statusOf(id), c]).toEqual(["cancelled", "ok"]);
      expect(["ok", "conflict", "not_found", "approval_invalid", "approval_closed"]).toContain(d);
      const ready = await ask(asker);
      await decideApproval(second, ready, "approve");
      const both = await Promise.all([cancel(asker, ready), code(run(asker, ready))]);
      expect(both.filter((x) => x === "ok")).toHaveLength(1);
      expect(await statusOf(ready)).toBe(both[0] === "ok" ? "cancelled" : "executed");
    }
  });

  it("a 2FA reset waiting for the approval ends with it", async () => {
    const asker = await makeOperator(["staff.manage"]);
    const target = await makeOperator([]);
    const asked = await requestStaffMfaReset(asker, target.userId, { reasonCode: "lost_device", reason: "ponsel hilang", idempotencyKey: randomUUID() });
    expect(await cancel(asker, asked.approvalRequestId!)).toBe("ok");
    expect((await platform.select().from(supportAction).where(eq(supportAction.id, asked.supportActionId)))[0]).toMatchObject({ status: "cancelled", resultCode: "approval_not_granted" });
    expect((await executeStaffMfaReset(asker, asked.supportActionId)).outcome).toBe("mfa_reset_cancelled");
  });
});

describe("a store's name and address", () => {
  const change = (op: OperatorScope, s: { storeId: number }, was: { slug: string; name: string }, to: Partial<{ slug: string; name: string }>) => code(updateStoreIdentity(op, s.storeId, { ...was, ...to, was, reason: "salah ketik waktu dibuat" }));

  it("a store without orders gets both; the old address is dead, the affiliate catalog follows and the audit says what changed", async () => {
    const s = await makeStore("toko-slah");
    await openStore(s);
    await optIn(s);
    await rebuildAffiliateCatalog(platform);
    const was = { slug: "toko-slah", name: "Toko toko-slah" };
    expect((await listAffiliateCatalog(platform)).map((c) => c.storeSlug)).toEqual(["toko-slah"]);
    const op = await makeOperator(["tenants.manage"]);
    expect(await change(op, s, was, { slug: "Toko-Salah", name: "Toko Salah" })).toBe("ok");
    expect(await storefrontScope(db, "toko-slah")).toBeNull();
    expect((await storefrontScope(db, "toko-salah"))?.storeId).toBe(s.storeId);
    expect((await listAffiliateCatalog(platform)).map((c) => [c.storeSlug, c.storeName])).toEqual([["toko-salah", "Toko Salah"]]);
    const [row] = await auditOf("store.identity");
    expect(row).toMatchObject({ actorUserId: op.userId, storeId: s.storeId });
    expect(row!.reason).toContain("alamat: toko-slah → toko-salah");
    expect(await change(op, s, was, { name: "Dari formulir lama" })).toBe("conflict"); // the form was read before the change above
  });

  it("with an order, of any status, the name still changes and the address does not", async () => {
    const s = await makeStore("toko-laku");
    const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    await placeOrder(db, cart, buyer());
    const op = await makeOperator(["tenants.manage"]);
    const was = { slug: "toko-laku", name: "Toko toko-laku" };
    expect(await change(op, s, was, { slug: "toko-baru" })).toBe("store_has_orders");
    expect(await slugOf(s.storeId)).toBe("toko-laku");
    expect(await change(op, s, was, { name: "Toko Laku" })).toBe("ok");
  });

  it("a store whose address became reserved later can still be renamed, and may only move to a free one", async () => {
    const s = await makeStore("toko-lama");
    await admin.update(store).set({ slug: "bantuan" }).where(eq(store.id, s.storeId)); // taken before the label was reserved (C13); the database check does not know it
    const op = await makeOperator(["tenants.manage"]);
    const was = { slug: "bantuan", name: "Toko toko-lama" };
    expect(await change(op, s, was, { name: "Toko Lama" })).toBe("ok");
    expect(await change(op, s, { ...was, name: "Toko Lama" }, { slug: "panduan" })).not.toBe("ok");
    expect(await slugOf(s.storeId)).toBe("bantuan");
  });

  it("an order in flight is waited for and then counts", async () => {
    const s = await makeStore("toko-balap");
    const op = await makeOperator(["tenants.manage"]);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let inserted!: () => void;
    const ready = new Promise<void>((r) => (inserted = r));
    const order = admin.transaction(async (tx) => {
      await tx.execute(insertOrder(s.storeId, {}));
      inserted();
      await held;
    });
    await ready;
    const moving = change(op, s, { slug: "toko-balap", name: "Toko toko-balap" }, { slug: "toko-pindah" });
    await new Promise((r) => setTimeout(r, 300));
    release();
    await order;
    expect(await moving).toBe("store_has_orders");
    expect(await slugOf(s.storeId)).toBe("toko-balap");
  });

  it("reserved, taken, malformed and demo addresses are refused, and so is staff without tenants.manage", async () => {
    const s = await makeStore("toko-a");
    await makeStore("toko-b");
    const op = await makeOperator(["tenants.manage"]);
    const was = { slug: "toko-a", name: "Toko toko-a" };
    expect(await change(op, s, was, { slug: "toko-b" })).toBe("slug_taken");
    expect(await change(op, s, was, { slug: "demo-toko" })).toBe("slug_reserved");
    for (const slug of ["admin", "www", "-a", "a_b", ""]) expect(await change(op, s, was, { slug }), slug).not.toBe("ok");
    expect(await change(op, s, was, {})).toBe("invalid");
    expect(await change(await makeOperator(["tenants.read"]), s, was, { name: "Lain" })).toBe("forbidden");
    expect(await slugOf(s.storeId)).toBe("toko-a");
  });
});

describe("notes of the team about a store", () => {
  it("are scrubbed, audited, append-only and shown newest first to a reader", async () => {
    const s = await makeStore("toko-catat");
    const op = await makeOperator(["tenants.manage", "tenants.read"]);
    await addStoreNote(op, s.storeId, "Minta dihubungi di 081234567890 atau budi@example.com");
    await addStoreNote(op, s.storeId, "Sudah pindah gudang");
    const { notes, total } = await storeNotes(op, s.storeId);
    expect([total, notes[0]!.body]).toEqual([2, "Sudah pindah gudang"]);
    expect(notes[1]!.body).toBe("Minta dihubungi di [digits] atau [email]");
    expect((await platform.select().from(storeNote)).map((n) => n.body).join()).not.toMatch(/0812|budi@/);
    expect(await auditOf("store.note.add")).toHaveLength(2);
    expect((await consoleStorePanel(op, s.storeId)).notes).toMatchObject({ state: "ok", data: { total: 2 } });
    expect(await pg(platform.execute(sql`update store_note set body = 'diubah'`))).toBe("42501");
    expect(await pg(platform.execute(sql`delete from store_note`))).toBe("42501");
    expect(await pg(admin.execute(sql`update store_note set body = 'diubah'`))).toBe("42501"); // the trigger, for whoever holds UPDATE
  });

  it("no seller role reads or writes one, not even for its own store; writing needs tenants.manage", async () => {
    const s = await makeStore("toko-rahasia");
    const op = await makeOperator(["tenants.manage"]);
    await addStoreNote(op, s.storeId, "Pemilik sulit dihubungi");
    expect(await pg(withStore(db, s.storeId, (tx) => tx.select().from(storeNote)))).toBe("42501");
    expect(await pg(withStore(db, s.storeId, (tx) => tx.insert(storeNote).values({ storeId: s.storeId, authorUserId: op.userId, body: "x" })))).toBe("42501");
    const reader = await makeOperator(["tenants.read"]);
    expect(await code(addStoreNote(reader, s.storeId, "tanpa izin"))).toBe("forbidden");
    expect(await code(storeNotes(await makeOperator(["ops.read"]), s.storeId))).toBe("forbidden");
    expect(await code(addStoreNote(op, 999_999, "toko tidak ada"))).toBe("not_found");
    for (const body of ["   ", "x".repeat(2001)]) expect(await code(addStoreNote(op, s.storeId, body))).not.toBe("ok");
    expect(await platform.select().from(storeNote)).toHaveLength(1);
  });
});

type Over = { status?: OrderStatus; method?: "cod" | "bank_transfer"; test?: boolean; hoursAgo?: number };
const insertOrder = (storeId: number, o: Over) => {
  const status = o.status ?? "awaiting_confirmation";
  return sql`insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, tracking_number, buyer_name, buyer_phone, has_physical, has_digital, shipping_address, shipping_account_id, shipping_account_kind,
      test_order, courier_code, courier, origin_area_id, destination_area_id, destination_area_label, weight_kg, subtotal, total, created_at)
    select ${storeId}, ${randomUUID()}, ${randomUUID()}, 'x', ${status}, ${o.method ?? "cod"}, ${["completed", "returned"].includes(status) ? "RESI1" : null}, 'Budi', '081234567890', true, false, 'Jl. Merdeka 1', a.id, a.kind,
      ${o.test ?? false}, 'JNE', 'JNE', ${"a".repeat(24)}, ${DESTINATION.destinationAreaId}, ${DESTINATION.destinationAreaLabel}, 1, 100000, 100000, now() - make_interval(hours => ${o.hoursAgo ?? 0}::int)
    from store_shipping_account a where a.store_id = ${storeId} limit 1`;
};
const put = (storeId: number, n: number, o: Over) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    for (let i = 0; i < n; i++) await tx.execute(insertOrder(storeId, o));
  });

describe("the two order flags", () => {
  const flags = async () => (await riskQueue(await makeOperator(["tenants.read"]))).flags.map((f) => [f.storeSlug, f.key, f.count]);

  it("the first order that waits 72 hours for the store flags it, confirmed or not; younger ones, test orders and a demo store do not", async () => {
    const late = await makeStore("toko-lambat");
    await put(late.storeId, 5, { hoursAgo: 71 });
    await put(late.storeId, 5, { hoursAgo: 90, test: true });
    const demo = await makeStore("demo-contoh");
    await put(demo.storeId, 9, { hoursAgo: 90 });
    expect(await flags()).toEqual([]);
    await put(late.storeId, 1, { hoursAgo: 73 });
    expect(await flags()).toEqual([["toko-lambat", "orders_late", 1]]);
    await put(late.storeId, 1, { hoursAgo: 90, status: "placed" });
    expect(await flags()).toEqual([["toko-lambat", "orders_late", 2]]);
  });

  it("COD returns flag a store at the share and the least number of finished orders, inside the window; test, demo and transfer orders never count", async () => {
    const s = await makeStore("toko-retur");
    await put(s.storeId, COD_RETURN_MIN_ORDERS - 1, { status: "returned", hoursAgo: 24 });
    await put(s.storeId, 5, { status: "returned", test: true });
    await put(s.storeId, 5, { status: "returned", method: "bank_transfer" });
    await put(s.storeId, 5, { status: "returned", hoursAgo: 31 * 24 });
    await put(s.storeId, 5, { status: "placed" });
    expect(await flags()).toEqual([]); // too few finished COD orders to say anything
    await put(s.storeId, 21, { status: "completed" }); // 9 of 30 = 30%
    expect(await flags()).toEqual([["toko-retur", "cod_returns_high", 9]]);
    await put(s.storeId, 1, { status: "completed" }); // 9 of 31
    expect(await flags()).toEqual([]);
    const demo = await makeStore("demo-retur");
    await put(demo.storeId, 20, { status: "returned" });
    expect(await flags()).toEqual([]);
  });
});

describe("outgoing mail and the subscription's history", () => {
  it("counts mail of the last 24 hours by kind and result, without an address, for ops.read only", async () => {
    const mail = (over: Partial<typeof mailOutbox.$inferInsert>, hoursAgo = 1) => admin.insert(mailOutbox).values({ toEmail: "rahasia@example.test", subject: "Rahasia", textBody: "isi", createdAt: new Date(Date.now() - hoursAgo * 3_600_000), ...over });
    const invite = { oneTimePurpose: "invitation", expiresAt: new Date(Date.now() + 3_600_000) } as const;
    const deliveredAt = new Date(Date.now() - 30 * 3_600_000);
    await mail({ ...invite, deliveryStatus: "accepted", deliveredAt }, 30);
    await mail({ ...invite, deliveryStatus: "bounced" });
    await mail({ ...invite, deliveryStatus: "failed" });
    await mail({ ...invite });
    await mail({ deliveryStatus: "accepted", deliveredAt: new Date() });
    const { rows } = await consoleMailHealth(await makeOperator(["ops.read"]));
    expect(rows).toEqual([
      { kind: "invitation", accepted: 0, pending: 1, unknown: 0, refused: 2, expired: 0, lastAcceptedAt: deliveredAt },
      { kind: "other", accepted: 1, pending: 0, unknown: 0, refused: 0, expired: 0, lastAcceptedAt: expect.any(Date) },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/rahasia/i);
    expect(await code(consoleMailHealth(await makeOperator(["tenants.read"])))).toBe("forbidden");
  });

  it("shows this store's events only, newest first, without a reference, a question or a seller's name; billing.read only", async () => {
    const [s, other] = [await makeStore("toko-langganan"), await makeStore("toko-lain")];
    const op = await makeOperator(["billing.read", "tenants.read"]);
    const put = (storeId: number, kind: string, actor: string, detail = {}) => platform.execute(sql`insert into subscription_event (store_id, kind, actor, detail) values (${storeId}, ${kind}, ${actor}, ${JSON.stringify(detail)}::jsonb)`);
    await put(s.storeId, "inquiry", "system:billing");
    await put(s.storeId, "coverage_applied", op.userId, { source: "bookkeeping", periodEnd: "2027-01-31", ref: "REF-RAHASIA" });
    await put(s.storeId, "invoice_created", s.ownerId);
    await put(other.storeId, "invoice_voided", op.userId);
    const rows = await storeSubscriptionHistory(op, s.storeId);
    expect(rows.map((r) => [r.kind, r.by, r.source, r.periodEnd])).toEqual([["invoice_created", "seller", null, null], ["coverage_applied", "team", "bookkeeping", "2027-01-31"], ["subscription_created", "system", null, null]]);
    expect(rows[0]!.staffName).toBeNull();
    expect(JSON.stringify(rows)).not.toContain("REF-RAHASIA");
    expect(await code(storeSubscriptionHistory(await makeOperator(["tenants.read"]), s.storeId))).toBe("forbidden");
    expect((await consoleStorePanel(await makeOperator(["tenants.read"]), s.storeId)).billingHistory).toEqual({ state: "hidden" });
  });
});
