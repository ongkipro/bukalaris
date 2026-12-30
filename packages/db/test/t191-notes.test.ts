import { readdirSync, readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { buyerOrderMoneyForLink, getOrder, listOrders, transitionOrder } from "../src/seller/commerce/orders.ts";
import { customerIdOfOrder } from "../src/seller/commerce/customers.ts";
import { addCustomerNote, addOrderNote, deleteNote, listCustomerNotes, listOrderNotes } from "../src/seller/commerce/notes.ts";
import { correctRecipient } from "../src/seller/commerce/order-corrections.ts";
import { ordersCsv } from "../src/seller/commerce/orders-export.ts";
import { exportBuyerData, redactOrders, redactStaleOrders } from "../src/seller/commerce/privacy.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { getOrderForLink, signOrderLink } from "../src/ops/jobs/notify.ts";
import { buyerOrderPayment, resolveBuyerOrder } from "../src/payments/seller.ts";
import { getRefundForLink } from "../src/ledger/refunds.ts";
import { resolveOrderDigitalGrants } from "../src/seller/commerce/digital.ts";
import { orderFulfilment, packingSlips } from "../src/shipping/batch.ts";
import { shipQueue } from "../src/seller/commerce/ship-queue.ts";
import { getShipmentForLink } from "../src/shipping/fulfillment.ts";
import { buyerReviews } from "../src/storefront/reviews.ts";
import { auditLog, mailOutbox, membership, order, orderNote, orderRedaction } from "../src/schema.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import type { SellerScope } from "../src/platform/scoped.ts";
import { admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";

// T-191: the store's notes on an order and on a customer. Services run as bukalaris_app; retention runs on the platform pool.

type Store = Awaited<ReturnType<typeof makeStore>>;
const PHONE = "081234567890";
const OTHER = "089900001111";
const WORD = "CANARY-CATATAN";

async function placed(s: Store, over: Record<string, unknown> = {}) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ buyerPhone: PHONE, ...over }))).orderId;
}
async function staffOf(s: Store, name = "Rina") {
  const id = await makeUser(name);
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return seller(id, s.storeId);
}
const bodies = async (list: Promise<{ body: string }[]>) => (await list).map((n) => n.body);
const stored = (storeId: number) => platform.select().from(orderNote).where(eq(orderNote.storeId, storeId)).orderBy(orderNote.id);
const audits = (storeId: number) => platform.select().from(auditLog).where(and(eq(auditLog.storeId, storeId), sql`${auditLog.action} like 'order.note.%'`)).orderBy(auditLog.id);
const close = (s: Store, id: number) => transitionOrder(s.owner, id, "reject", { reason: "uji penolakan" });
const waitingFor = async (pid: number) => Number((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and ${pid}::integer = any(pg_blocking_pids(pid))`))[0]!.n);

describe("notes on an order and a customer", () => {
  it("the shipping queue and the packing slips say that an order has a note, never what it says; a customer's note does not count (INV-4)", async () => {
    const s = await makeStore("nt-kemas");
    const [noted, plain, person] = [await placed(s), await placed(s, { buyerPhone: OTHER }), await placed(s, { buyerPhone: "089900002222" })];
    for (const id of [noted, plain, person]) await transitionOrder(s.owner, id, "confirm");
    await addOrderNote(s.owner, noted, { body: WORD });
    await addCustomerNote(s.owner, (await customerIdOfOrder(s.owner, person))!, { body: WORD });
    const queue = (await shipQueue(s.owner)).rows;
    expect(queue.map((r) => [r.orderId, r.hasNote])).toEqual([[noted, true], [plain, false], [person, false]]);
    const run = await packingSlips(s.owner, [noted, plain, person]);
    expect(run.slips.map((x) => [x.orderId, x.hasNote])).toEqual([[noted, true], [plain, false], [person, false]]);
    expect(JSON.stringify([queue, run, [...(await orderFulfilment(s.owner, [noted]))]])).not.toContain(WORD);
  });

  it("owner and staff write and read, newest first, with the author; a customer note shows on every order of that customer and on no other", async () => {
    const s = await makeStore("nt-a");
    const staff = await staffOf(s);
    const first = await placed(s);
    const second = await placed(s, { buyerPhone: "+6281234567890" });
    const stranger = await placed(s, { buyerPhone: OTHER, buyerName: "Orang Lain" });
    await addOrderNote(staff, first, { body: "  Bungkus kado\r\nwarna biru  " });
    const customer = (await customerIdOfOrder(s.owner, second))!;
    expect(customer).toBe(first);
    await addCustomerNote(s.owner, customer, { body: "Suka minta kirim sore" });
    await addOrderNote(s.owner, stranger, { body: "Titip di pos" });

    expect(await listOrderNotes(staff, first)).toMatchObject([
      { subject: "customer", body: "Suka minta kirim sore", author: "nt-a-owner", canDelete: false },
      { subject: "order", body: "Bungkus kado\nwarna biru", author: "Rina", canDelete: true },
    ]);
    expect((await listOrderNotes(s.owner, first)).map((n) => n.canDelete)).toEqual([true, true]);
    expect(await bodies(listOrderNotes(staff, second))).toEqual(["Suka minta kirim sore"]);
    expect(await bodies(listOrderNotes(staff, stranger))).toEqual(["Titip di pos"]);
    expect(await bodies(listCustomerNotes(staff, customer))).toEqual(["Suka minta kirim sore"]);
    expect(await bodies(listCustomerNotes(staff, stranger))).toEqual([]);
    // It hangs on the newest order, and stays the customer's after a newer one.
    expect((await stored(s.storeId)).find((n) => n.subject === "customer")!.orderId).toBe(second);
    const third = await placed(s);
    expect(await bodies(listOrderNotes(staff, third))).toEqual(["Suka minta kirim sore"]);
    // The list marks an order by its own notes only.
    expect((await listOrders(staff)).orders.map((o) => [o.id, o.hasNote])).toEqual([[third, false], [stranger, true], [second, false], [first, true]]);
  });

  it("the author or the owner deletes a note, another member does not", async () => {
    const s = await makeStore("nt-d");
    const [rina, tono] = [await staffOf(s), await staffOf(s, "Tono")];
    const id = await placed(s);
    const [a, b, c] = [await addOrderNote(rina, id, { body: "satu" }), await addOrderNote(rina, id, { body: "dua" }), await addOrderNote(s.owner, id, { body: "tiga" })];
    await expect(deleteNote(tono, a)).rejects.toMatchObject({ code: "forbidden" });
    await expect(deleteNote(rina, c)).rejects.toMatchObject({ code: "forbidden" });
    await deleteNote(rina, a);
    await deleteNote(s.owner, b);
    expect(await bodies(listOrderNotes(tono, id))).toEqual(["tiga"]);
    await expect(deleteNote(s.owner, a)).rejects.toMatchObject({ code: "not_found" });
  });

  it("stays inside the store: another store's order, customer and note are not found, nor read", async () => {
    const [a, b] = [await makeStore("nt-x"), await makeStore("nt-y")];
    const id = await placed(b);
    const note = await addOrderNote(b.owner, id, { body: WORD });
    await addCustomerNote(b.owner, id, { body: WORD });
    const own = await placed(a); // the same buyer in the other store
    // Once under row-level security and once on a role that bypasses it, so the services' own store filter is seen too.
    for (const scope of [a.owner, { ...a.owner, exec: platform }]) {
      expect(await listOrderNotes(scope, id)).toEqual([]);
      expect(await listCustomerNotes(scope, id)).toEqual([]);
      expect(await listOrderNotes(scope, own)).toEqual([]);
      await expect(addOrderNote(scope, id, { body: "x" })).rejects.toMatchObject({ code: "not_found" });
      await expect(addCustomerNote(scope, id, { body: "x" })).rejects.toMatchObject({ code: "not_found" });
      await expect(deleteNote(scope, note)).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await stored(b.storeId)).toHaveLength(2);
  });

  it("asks for the capability first: a role without it neither reads nor writes, and unpaid billing leaves only reading", async () => {
    const s = await makeStore("nt-c");
    const id = await placed(s);
    const note = await addOrderNote(s.owner, id, { body: WORD });
    const nobody = { ...s.owner, role: "none" } as unknown as SellerScope;
    const writes = (scope: SellerScope) => [() => addOrderNote(scope, id, { body: "x" }), () => addCustomerNote(scope, id, { body: "x" }), () => deleteNote(scope, note)];
    for (const op of [...writes(nobody), () => listOrderNotes(nobody, id), () => listCustomerNotes(nobody, id), () => listOrderNotes(nobody, 0), () => listCustomerNotes(nobody, 0)]) await expect(op()).rejects.toMatchObject({ code: "forbidden" });
    const unpaid = { ...s.owner, billing: { ...s.owner.billing, writable: false } } as SellerScope;
    for (const op of writes(unpaid)) await expect(op()).rejects.toMatchObject({ code: "billing_read_only" });
    expect(await bodies(listOrderNotes(unpaid, id))).toEqual([WORD]);
  });

  it("refuses an empty or too long note without repeating it; the audit names the note and holds no word of it", async () => {
    const s = await makeStore("nt-v");
    const id = await placed(s);
    await expect(addOrderNote(s.owner, id, { body: " \n " })).rejects.toThrow("Tulis catatannya dulu.");
    const long = await addOrderNote(s.owner, id, { body: WORD.repeat(80) }).catch((e: Error) => e);
    expect(String(long)).toContain("maksimal 1000");
    expect(String(long)).not.toContain(WORD);
    expect(await addOrderNote(s.owner, id, { body: `${"a".repeat(499)}\r\n${"b".repeat(500)}` })).toBeGreaterThan(0); // 1000 as the browser counts
    const note = await addOrderNote(s.owner, id, { body: WORD });
    await deleteNote(s.owner, note);
    const rows = (await audits(s.storeId)).filter((r) => r.subjectId === String(note));
    expect(rows).toMatchObject([
      { action: "order.note.add", subjectKind: "order_note", actorUserId: s.ownerId, reason: null },
      { action: "order.note.delete", subjectKind: "order_note", actorUserId: s.ownerId, reason: null },
    ]);
    expect(JSON.stringify(await platform.select().from(auditLog))).not.toContain(WORD);
    expect(JSON.stringify(await admin.execute(sql`select * from system_log`))).not.toContain(WORD);
  });
});

describe("erasure and export", () => {
  it("a seller erasure deletes both kinds of notes, counts them, keeps another buyer's, and refuses new ones", async () => {
    const s = await makeStore("nt-e");
    const [id, keep] = [await placed(s), await placed(s, { buyerPhone: OTHER })];
    await addOrderNote(s.owner, id, { body: "satu" });
    await addCustomerNote(s.owner, id, { body: "dua" });
    await addOrderNote(s.owner, keep, { body: "tetap" });
    await close(s, id);
    expect(await redactOrders(s.owner, { orderIds: [id] })).toMatchObject({ orders: 1, notes: 2 });
    expect((await stored(s.storeId)).map((n) => n.body)).toEqual(["tetap"]);
    await expect(addOrderNote(s.owner, id, { body: "tiga" })).rejects.toMatchObject({ code: "order_erased" });
    await expect(addCustomerNote(s.owner, id, { body: "tiga" })).rejects.toMatchObject({ code: "not_found" });
    expect(await listOrderNotes(s.owner, id)).toEqual([]);
  });

  it("the retention job deletes them on the platform pool", async () => {
    const s = await makeStore("nt-r");
    const id = await placed(s);
    await addOrderNote(s.owner, id, { body: "satu" });
    await addCustomerNote(s.owner, id, { body: "dua" });
    await close(s, id);
    await platform.update(order).set({ updatedAt: sql`now() - interval '40 days'` }).where(eq(order.id, id));
    expect((await redactStaleOrders(platform, { days: 30 })).counts).toMatchObject({ orders: 1, notes: 2 });
    expect(await stored(s.storeId)).toEqual([]);
  });

  it("a note written while an erasure is open waits for it and is refused; an erasure behind an open note deletes it", async () => {
    const s = await makeStore("nt-w");
    const [a, b] = [await placed(s), await placed(s, { buyerPhone: OTHER })];
    await close(s, a);
    await close(s, b);
    const pidOf = async (tx: { execute: typeof platform.execute }) => Number((await tx.execute(sql`select pg_backend_pid() as pid`))[0]!.pid);
    /** `held` runs in a transaction that stays open until `then` waits for it. */
    async function race(held: (scope: SellerScope) => Promise<unknown>, then: () => Promise<unknown>) {
      let result: Promise<unknown> | undefined;
      await db.transaction(async (tx) => {
        await held({ ...s.owner, exec: tx });
        let settled = false;
        result = then().then((v) => ((settled = true), v), (e: unknown) => ((settled = true), e));
        const pid = await pidOf(tx);
        await vi.waitFor(async () => expect(settled || (await waitingFor(pid)) > 0).toBe(true), { timeout: 5_000, interval: 20 });
        expect(settled, "the second one waits").toBe(false);
      });
      return result;
    }
    expect(await race((scope) => redactOrders(scope, { orderIds: [a] }), () => addOrderNote(s.owner, a, { body: "telat" }))).toMatchObject({ code: "order_erased" });
    expect(await race((scope) => addOrderNote(scope, b, { body: "duluan" }), () => redactOrders(s.owner, { orderIds: [b] }))).toMatchObject({ notes: 1 });
    // The newest order gets another phone number meanwhile: the note would land on somebody else.
    const c = await placed(s, { buyerPhone: "089900003333" });
    expect(await race((scope) => correctRecipient(scope, c, { buyerName: "Orang Baru", buyerPhone: "089900004444", shippingAddress: "Jl. Merdeka No. 2, Bandung" }), () => addCustomerNote(s.owner, c, { body: "salah orang" }))).toMatchObject({ code: "customer_changed" });
    expect(await stored(s.storeId)).toEqual([]);
    expect(await platform.select().from(orderRedaction).where(eq(orderRedaction.storeId, s.storeId))).toHaveLength(2);
  });

  it("the buyer data export holds the notes about that buyer only, without the colleague's id", async () => {
    const s = await makeStore("nt-p");
    const [id, other] = [await placed(s), await placed(s, { buyerPhone: OTHER })];
    await addOrderNote(s.owner, id, { body: "satu" });
    await addCustomerNote(s.owner, id, { body: "dua" });
    await addOrderNote(s.owner, other, { body: WORD });
    const out = await exportBuyerData(s.owner, PHONE);
    expect(out.orders.map((o) => o.notes)).toEqual([[{ subject: "order", body: "satu", createdAt: expect.any(Date) }, { subject: "customer", body: "dua", createdAt: expect.any(Date) }]]);
    expect(JSON.stringify(out)).not.toContain(WORD);
    expect(JSON.stringify(out)).not.toContain(s.ownerId);
  });
});

describe("the buyer never sees a note", () => {
  it("no buyer read, mail or order CSV carries one", async () => {
    const s = await makeStore("nt-b");
    const id = await placed(s, { buyerEmail: "budi@example.com" });
    await addOrderNote(s.owner, id, { body: WORD });
    await addCustomerNote(s.owner, id, { body: WORD });
    await transitionOrder(s.owner, id, "confirm");
    while ((await runOnce(platform, { workerId: "W" })).length > 0);
    const token = signOrderLink(id);
    const ref = (await resolveBuyerOrder(db, { token }))!;
    const [view, ...rest] = await Promise.all([getOrderForLink(db, token), buyerOrderMoneyForLink(db, token), getShipmentForLink(db, token), getRefundForLink(db, token), buyerOrderPayment(db, ref), buyerReviews(db, ref), resolveOrderDigitalGrants(db, ref)]);
    expect(view, "the buyer's page reads the order").toMatchObject({ id });
    const mails = await platform.select().from(mailOutbox);
    expect(mails.length).toBeGreaterThan(0);
    const csv = (await ordersCsv(s.owner, {})).csv;
    expect(csv).toContain("Budi Santoso");
    for (const [what, value] of Object.entries({ view, rest, mails, csv, order: await getOrder(s.owner, id) })) expect(JSON.stringify(value), what).not.toContain(WORD);
  });

  it("only the notes service, the privacy tools and the order list's mark read the table", () => {
    const src = new URL("../src/", import.meta.url);
    const readers = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.startsWith("demo/") && /\borderNote\b|\border_note\b/.test(readFileSync(new URL(f, src), "utf8")));
    expect(readers.sort()).toEqual(["platform/isolation-registry.ts", "seller/commerce/notes.ts", "seller/commerce/orders.ts", "seller/commerce/privacy.ts", "seller/commerce/schema-notes.ts"]);
    const app = new URL("../../../apps/web/src/", import.meta.url);
    const pages = (readdirSync(app, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && /\b(StoreNotes|list(Order|Customer)Notes)\b/.test(readFileSync(new URL(f, app), "utf8")));
    expect(pages.sort()).toEqual(["app/(seller)/seller/customers/[id]/page.tsx", "app/(seller)/seller/orders/[id]/page.tsx", "app/(seller)/seller/orders/notes.tsx"]);
  });
});
