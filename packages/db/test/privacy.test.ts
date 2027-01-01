import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { and, eq, getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { getHandler, runOnce } from "../src/ops/jobs/jobs.ts";
import { ORDER_NOTIFY, setNotifyMailer } from "../src/ops/jobs/notify.ts";
import { dbMailer } from "../src/platform/accounts.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import {
  BUYER_DATA_INVENTORY,
  exportBuyerData,
  findBuyerOrders,
  normalizeBuyerKey,
  PII_COLUMN_RE,
  REDACTED,
  redactOrders,
  redactStaleOrders,
  RETENTION_ACTOR,
  retentionDays,
} from "../src/seller/commerce/privacy.ts";
import * as schema from "../src/schema.ts";
import { auditLog, job, mailOutbox, membership, order, orderLine, orderNotification, orderRedaction, orderSignalContext, productReview, shipment, signalEvent } from "../src/schema.ts";
import { answerReview, listReviews, submitReview } from "../src/storefront/reviews.ts";
import { saveDestination } from "../src/storefront/signals.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { deliver } from "./deliver.ts";

// Buyer data export and redaction (T-43, SEC-19, PRIV-4). Every service call here runs as
// bukalaris_app inside the store's RLS context; `platform` only inspects rows across stores.

process.env.INTEGRATION_TOKEN_KEY ??= Buffer.alloc(32, 9).toString("base64");
// The shared truncate (helpers.ts) leaves the store-less dev outbox alone; order ids restart per
// test, so stale mails about "#1" from an earlier test would be matched here. Start empty.
beforeEach(() => platform.delete(mailOutbox));

type Store = Awaited<ReturnType<typeof makeStore>>;
const PHONE = "081234567890";
const EMAIL = "budi@example.com";
/** Click/IP context of a buyer request, as apps/web passes it from the checkout action. */
const request = { cookies: { _fbp: "fb.1.1700000000000.42" }, clientIp: "203.0.113.7", userAgent: "Mozilla/5.0 privacy-test" };

async function placed(s: Store, over: Record<string, unknown> = {}, withContext = false) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 2 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer({ buyerPhone: PHONE, ...over }), undefined, withContext ? { clientIp: request.clientIp, signal: request } : {});
  return orderId;
}
/** COD lifecycle to `completed` through the real transitions (history rows, notifications, Purchase signal). */
async function completed(s: Store, over: Record<string, unknown> = {}, withContext = false) {
  const id = await placed(s, over, withContext);
  for (const [action, input] of [["confirm", {}], ["process", {}], ["ship", { trackingNumber: "RESI-PRIV-1" }]] as const) await transitionOrder(s.owner, id, action, input);
  await deliver(s.storeId, id); // DELIVERED comes from the courier writer; a seller cannot complete an order
  return id;
}
/** The buyer reviews the order and the seller's answer names the buyer (T-170). */
async function reviewed(s: Store, orderId: number) {
  await submitReview(db, { storeId: s.storeId, orderId }, { variantId: s.variantId, rating: 4, body: "Kaosnya adem, salam dari Budi." });
  await answerReview(s.owner, (await listReviews(s.owner)).reviews[0]!.id, "Terima kasih, Kak Budi.");
}
const reviewRow = async (orderId: number) => (await platform.select().from(productReview).where(eq(productReview.orderId, orderId)))[0]!;
const orderRow = async (id: number) => (await platform.select().from(order).where(eq(order.id, id)))[0]!;
const audits = (storeId: number, action: string) =>
  platform
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.storeId, storeId), eq(auditLog.action, action)))
    .orderBy(auditLog.id);
const mailsFor = (id: number) =>
  platform
    .select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody, html: mailOutbox.htmlBody })
    .from(mailOutbox)
    .where(sql`${mailOutbox.subject} ~ ${`#${id}([^0-9]|$)`}`)
    .orderBy(mailOutbox.id);
/** Backends of this database waiting on a lock in a statement that matches `re`. As the superuser: another role's wait events are hidden from the platform role. */
const waitingIn = async (re: string) =>
  Number((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ~* ${re}`))[0]!.n);
/** Backends of this database that wait for backend `pid`. */
const waitingFor = async (pid: number) =>
  Number((await admin.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and ${pid}::integer = any(pg_blocking_pids(pid))`))[0]!.n);
const pidOf = async (tx: { execute: typeof platform.execute }) => Number((await tx.execute(sql`select pg_backend_pid() as pid`))[0]!.pid);
/** A closed order made stale for a one-day retention run. */
const stale = (id: number) => platform.update(order).set({ updatedAt: sql`now() - interval '2 days'` }).where(eq(order.id, id));

describe("inventory (PRIV-1)", () => {
  const doc = readFileSync(fileURLToPath(new URL("../../../docs/13-COMPLIANCE-PRIVACY.md", import.meta.url)), "utf8");
  const columns = (Object.values(schema) as unknown[])
    .filter((t): t is PgTable => is(t, PgTable))
    .flatMap((t) => Object.values(getTableColumns(t)).map((c) => `${getTableName(t)}.${c.name}`));

  it("every column named like buyer personal data is handled in BUYER_DATA_INVENTORY (a new phone/email/address/ip column fails here until it is)", () => {
    const handled = new Set(BUYER_DATA_INVENTORY.map((e) => `${e.table}.${e.column}`));
    // tax_entity_profile is the platform's own taxpayer profile (PRIV-10), not buyer data: it is inventoried there, not in the buyer redaction table.
    const unhandled = columns.filter((c) => PII_COLUMN_RE.test(c.split(".")[1]!) && !handled.has(c) && !c.startsWith("tax_entity_profile.") && !c.startsWith("account_verification.") && !c.startsWith("store_shipping_account.") && !c.startsWith("store_mengantar_consent.") && c !== "store_payment_account.shipper_email" && c !== "store_payment_account.sender_address" && c !== "tax_identity.registered_address_sealed" && !c.startsWith("affiliate."));
    // store_payment_account.shipper_email / sender_address (T-104) are the SELLER's own AutoLaris account fields (ADR-0013 decision 13), entered by the store owner, never buyer data.
    // tax_identity.registered_address_sealed (T-202) is the STORE's own registered address for its faktur pajak, sealed and given by the store owner, never a buyer's; PRIV-10 lists it.
    // affiliate.contact_phone (T-52) is the affiliate's OWN canonical contact (ADR-0009, PRIV-6): protected platform data compared only for the self-referral guard, never a buyer's number; its own-affiliate RLS and column rules are in packages/db/test/t52-schema.test.ts.
    // account_verification (T-63) is the optional staff-held record of a SELLER's own business contact (DATA-14): masked in the data layer, revealed only under PRIV-9; not buyer data.
    // store_mengantar_consent (T-241) is the store OWNER's own name, verified login e-mail and phone, as shown and agreed to for the Mengantar account; the app role reads back the e-mail only, never the name or the phone.
    // store_shipping_account.registered_email (T-48) is the platform's own per-store routing address used to register the Partner account, never a buyer's e-mail; the app role has no grant on it and no console view selects it.
    expect(unhandled, "add each to BUYER_DATA_INVENTORY and to docs/13-COMPLIANCE-PRIVACY.md").toEqual([]);
    expect(columns.length).toBeGreaterThan(100);
  });
  it("every inventory entry names a real column and is documented in 13-COMPLIANCE-PRIVACY.md", () => {
    const set = new Set(columns);
    for (const e of BUYER_DATA_INVENTORY) {
      expect(set.has(`${e.table}.${e.column}`), `${e.table}.${e.column} is not in the schema`).toBe(true);
      expect(doc, `${e.table}.${e.column} missing from the inventory table`).toContain(`\`${e.table}.${e.column}\``);
    }
    expect(new Set(BUYER_DATA_INVENTORY.map((e) => `${e.table}.${e.column}`)).size).toBe(BUYER_DATA_INVENTORY.length);
  });
});

describe("lookup key", () => {
  it("normalizes phone spellings to the shared 62… key (T-57; it was the local 0… form) and e-mails to lower case; rejects anything else", () => {
    for (const p of ["081234567890", "+62 812-3456-7890", "6281234567890", "(0812) 3456 7890", "0062 812 3456 7890"]) expect(normalizeBuyerKey(p), p).toEqual({ kind: "phone", value: "6281234567890" });
    expect(normalizeBuyerKey("  Budi@Example.COM ")).toEqual({ kind: "email", value: "budi@example.com" });
    for (const bad of ["", "12", "budi", "budi@", "a@b", "0812abc"]) expect(() => normalizeBuyerKey(bad), bad).toThrow(/HP|email/);
  });
});

describe("export (PRIV-4 locate + hand over)", () => {
  it("returns every record of the buyer in this store only, by phone in any spelling or by e-mail; audited without the raw key", async () => {
    const a = await makeStore("priv-a");
    const b = await makeStore("priv-b");
    const withMail = await completed(a, { buyerEmail: EMAIL }, true);
    const plain = await placed(a, { buyerName: "Budi Kedua" });
    const other = await placed(a, { buyerPhone: "089900001111", buyerName: "Orang Lain" });
    const foreign = await placed(b, {});
    await runOnce(platform, { workerId: "W" }); // notifications → mail_outbox + order_notification
    await reviewed(a, withMail);

    const out = await exportBuyerData(a.owner, "+62 812 3456 7890");
    expect(out.store).toEqual({ id: a.storeId, slug: "priv-a", name: "Toko priv-a" });
    expect(out.query).toEqual({ kind: "phone", value: "6281234567890" }); // the shared 62… lookup key (T-57), whatever spelling was typed
    expect(out.orders.map((o) => o.id)).toEqual([withMail, plain]);
    expect(out.orders.map((o) => o.id)).not.toContain(other);
    expect(out.orders.map((o) => o.id)).not.toContain(foreign);
    const first = out.orders[0]!;
    expect(first).toMatchObject({ buyerName: "Budi Santoso", buyerPhone: PHONE, buyerEmail: EMAIL, status: "completed", total: 200_000 + first.shippingFee });
    expect(first).not.toHaveProperty("requestHash");
    expect(first).not.toHaveProperty("idempotencyKey");
    expect(first).not.toHaveProperty("shippingMargin"); // seller-internal
    expect(first).not.toHaveProperty("shippingProviderCost");
    expect(first.lines).toEqual([expect.objectContaining({ quantity: 2, unitPrice: 100_000, lineTotal: 200_000 })]);
    expect(first.history.map((h) => h.toStatus)).toEqual(["placed", "processing", "shipped", "completed"]);
    expect(first.signalContext).toMatchObject({ fbp: "fb.1.1700000000000.42", clientIp: "203.0.113.7", userAgent: request.userAgent });
    expect(first.notifications.filter((n) => n.recipient === "buyer").map((n) => n.toEmail)).toEqual([EMAIL, EMAIL, EMAIL]); // created, confirmed, shipped
    expect(first.mails.length).toBe(3);
    expect(first.mails.every((m) => m.toEmail === EMAIL && m.textBody.includes(`#${withMail}`))).toBe(true);
    expect(first.reviews).toMatchObject([{ rating: 4, body: "Kaosnya adem, salam dari Budi.", buyerName: "Budi S.", reply: "Terima kasih, Kak Budi.", status: "waiting" }]);
    expect(out.orders[1]!.signalContext).toBeNull();
    expect(out.orders[1]!.mails).toEqual([]);
    expect(out.orders[1]!.reviews).toEqual([]);

    const byMail = await exportBuyerData(a.owner, "Budi@Example.com");
    expect(byMail.orders.map((o) => o.id)).toEqual([withMail]);
    expect((await exportBuyerData(b.owner, PHONE)).orders.map((o) => o.id)).toEqual([foreign]);

    const log = await audits(a.storeId, "privacy.export");
    expect(log.length).toBe(2);
    expect(log[0]!.reason).toMatch(/^phone:[0-9a-f]{16} orders:/);
    expect(log[0]!.reason).toContain(String(withMail));
    expect(JSON.stringify(log)).not.toContain(PHONE);
    expect(JSON.stringify(log)).not.toContain(EMAIL);

    const found = await findBuyerOrders(a.owner, PHONE);
    expect(found.orders.map((o) => o.id)).toEqual([plain, withMail]);
    await expect(exportBuyerData(await seller(await staffOf(a), a.storeId), PHONE)).rejects.toThrow("Akses ditolak.");
  });
});

/** A staff member of the store (privacy.manage is owner-only). */
async function staffOf(s: Store) {
  const id = await makeUser("staff");
  await platform.insert(membership).values({ storeId: s.storeId, userId: id, role: "staff" });
  return id;
}

describe("redaction (SEC-19)", () => {
  it("replaces contact fields with the placeholder, deletes context, strips signal user blocks and mail bodies; amounts, lines, status and history stay", async () => {
    const s = await makeStore("priv-r");
    await saveDestination(s.owner, "meta", { pixelId: "123456789012345", token: "EAAB-fake-never-sent", enabled: true });
    const id = await completed(s, { buyerEmail: EMAIL }, true);
    const keep = await completed(s, { buyerPhone: "089900001111", buyerEmail: "lain@example.com" });
    await runOnce(platform, { workerId: "W" });
    await reviewed(s, id);
    await reviewed(s, keep);
    const [reviewBefore, reviewKept] = [await reviewRow(id), await reviewRow(keep)];
    const before = await orderRow(id);
    expect((await mailsFor(id)).length).toBeGreaterThanOrEqual(4); // 3 buyer mails + seller "created"
    const [ev] = await platform.select().from(signalEvent).where(eq(signalEvent.orderId, id));
    expect(ev!.payload).toHaveProperty("user");

    const counts = await redactOrders(s.owner, { orderIds: [String(id)] });
    expect(counts).toEqual({ orders: 1, signalContexts: 1, signalEvents: 1, notifications: 3, mails: 4, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 1, notes: 0, skipped: 0 });

    const after = await orderRow(id);
    expect(after).toMatchObject({ buyerName: REDACTED, buyerPhone: REDACTED, buyerEmail: null, shippingAddress: REDACTED });
    const money = (o: typeof before) => [o.status, o.subtotal, o.shippingFee, o.shippingProviderCost, o.shippingMargin, o.total, o.trackingNumber, o.courier, o.destinationAreaLabel, o.paymentMethod];
    expect(money(after)).toEqual(money(before));
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect((await platform.select().from(orderLine).where(eq(orderLine.orderId, id))).map((l) => l.lineTotal)).toEqual([200_000]);
    expect((await platform.select().from(orderSignalContext).where(eq(orderSignalContext.orderId, id))).length).toBe(0);
    const [evAfter] = await platform.select().from(signalEvent).where(eq(signalEvent.orderId, id));
    expect(evAfter!.payload).not.toHaveProperty("user");
    expect(evAfter!.payload).toMatchObject({ value: 200_000, orderId: String(id) });
    const mails = await mailsFor(id);
    expect(mails.every((m) => m.text === REDACTED && m.html === null)).toBe(true);
    expect(mails.filter((m) => m.to === REDACTED).length).toBe(3);
    expect(mails.filter((m) => m.to !== REDACTED).length).toBe(1); // the seller copy keeps the owner's address
    const notes = await platform.select().from(orderNotification).where(eq(orderNotification.orderId, id));
    expect(notes.filter((n) => n.recipient === "buyer").every((n) => n.toEmail === REDACTED)).toBe(true);
    expect(notes.find((n) => n.recipient === "seller")!.toEmail).not.toBe(REDACTED);
    expect(JSON.stringify(await platform.execute(sql`select * from "order" o join order_notification n on n.order_id = o.id where o.id = ${id}`))).not.toContain(EMAIL);

    // T-170: the name, the words and the answer that names the buyer go; the rating and its state stay.
    expect(await reviewRow(id)).toEqual({ ...reviewBefore, buyerName: null, body: "", reply: null, repliedAt: null, updatedAt: expect.any(Date) });

    // The other buyer's order is untouched.
    expect((await orderRow(keep)).buyerEmail).toBe("lain@example.com");
    expect(await reviewRow(keep)).toEqual(reviewKept);
    expect((await mailsFor(keep)).every((m) => m.text !== REDACTED)).toBe(true);

    // Per-order record + batch audit with counts.
    expect(await platform.select().from(orderRedaction).where(eq(orderRedaction.orderId, id))).toEqual([
      expect.objectContaining({ storeId: s.storeId, actorUserId: s.ownerId, source: "seller", override: false, reason: null }),
    ]);
    const [log] = await audits(s.storeId, "privacy.redact");
    expect(JSON.parse(log!.reason!)).toEqual({ source: "seller", orderIds: [id], counts: { orders: 1, signalContexts: 1, signalEvents: 1, notifications: 3, mails: 4, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 1, notes: 0 }, override: false, reason: null });
    expect(log!.actorUserId).toBe(s.ownerId);
    expect((await findBuyerOrders(s.owner, PHONE)).orders).toEqual([]); // the phone is gone
  });

  it("is idempotent: a second run changes nothing and writes no audit row", async () => {
    const s = await makeStore("priv-i");
    const id = await completed(s);
    await reviewed(s, id);
    expect(await redactOrders(s.owner, { orderIds: [id] })).toMatchObject({ orders: 1, reviews: 1 });
    const snapshot = await orderRow(id);
    expect(await redactOrders(s.owner, { orderIds: [id] })).toEqual({ orders: 0, signalContexts: 0, signalEvents: 0, notifications: 0, mails: 0, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 0, notes: 0, skipped: 1 });
    expect(await orderRow(id)).toEqual(snapshot);
    expect((await audits(s.storeId, "privacy.redact")).length).toBe(1);
    expect((await platform.select().from(orderRedaction).where(eq(orderRedaction.orderId, id))).length).toBe(1);
  });

  it("T-141: a buyer mail the worker sends while a redaction runs leaves no buyer address behind: the worker reads the order under a share lock", async () => {
    const s = await makeStore("priv-race");
    const id = await placed(s, { buyerEmail: EMAIL });
    while ((await runOnce(platform, { workerId: "W" })).length > 0); // the "created" mails and their notification rows
    await transitionOrder(s.owner, id, "confirm"); // leaves the "confirmed" jobs; not run yet
    const [confirmed] = await platform.select().from(job).where(and(eq(job.kind, ORDER_NOTIFY), eq(job.key, `notify:${id}:confirmed:buyer`)));
    expect(confirmed, "the buyer's confirmed-mail job").toBeDefined();
    // Pause the redaction after it locked and scrubbed the order, just before it overwrites the buyer's notification rows: hold the "created" one.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let holding!: () => void;
    let holdFailed!: (e: unknown) => void;
    const held = new Promise<void>((res, rej) => ((holding = res), (holdFailed = rej)));
    const holder = platform.transaction(async (tx) => {
      const rows = await tx.execute(sql`select 1 from order_notification where order_id = ${id} and event = 'created' and recipient = 'buyer' for update`);
      expect(rows, "the buyer's created-mail row is held").toHaveLength(1);
      holding();
      await released;
    });
    void holder.catch(holdFailed);
    let redaction: ReturnType<typeof redactOrders> | undefined;
    let mail: Promise<unknown> | undefined;
    try {
      await held;
      redaction = redactOrders(s.owner, { orderIds: [id], override: true, reason: "pembeli minta datanya dihapus" });
      void redaction.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('^update "order_notification"'), "the redaction waits at the buyer's rows").toBe(1), { timeout: 5_000, interval: 20 });
      // Meanwhile the worker runs the buyer's "confirmed" job. Before T-141 it read the address before its transaction, then waited on the order only to
      // insert the row, after the redaction had committed and would not run again.
      mail = getHandler(ORDER_NOTIFY)!({ db: platform, providers: fakeProviders }, confirmed!);
      void mail.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('for share|^insert into "order_notification"'), "the worker waits for the redaction").toBe(1), { timeout: 5_000, interval: 20 });
      release();
      await holder;
      expect((await redaction).orders).toBe(1);
      await mail;
    } finally {
      release();
      await Promise.allSettled([holder, redaction, mail]);
    }
    const rows = await platform.select({ to: orderNotification.toEmail, event: orderNotification.event }).from(orderNotification).where(and(eq(orderNotification.orderId, id), eq(orderNotification.recipient, "buyer")));
    expect(rows.map((r) => r.to), "no buyer address left behind").not.toContain(EMAIL);
    expect(rows.map((r) => r.event), "no buyer row for the mail that came after the redaction").not.toContain("confirmed");
    expect(JSON.stringify(await mailsFor(id))).not.toContain(EMAIL);
  });

  it("refuses orders that are not completed/cancelled unless the owner overrides with a reason; the override is recorded", async () => {
    const s = await makeStore("priv-o");
    const open = await placed(s);
    await transitionOrder(s.owner, open, "confirm");
    await expect(redactOrders(s.owner, { orderIds: [open] })).rejects.toMatchObject({ code: "order_open" });
    await expect(redactOrders(s.owner, { orderIds: [open], override: true })).rejects.toThrow("Isi alasan");
    await expect(redactOrders(s.owner, { orderIds: [open], override: true, reason: "abc" })).rejects.toThrow("Alasan minimal 5 karakter.");
    expect((await orderRow(open)).buyerName).toBe("Budi Santoso");
    expect((await redactOrders(s.owner, { orderIds: [open], override: true, reason: "Permintaan pembeli lewat WhatsApp" })).orders).toBe(1);
    expect((await orderRow(open)).status).toBe("placed"); // status untouched, only the contact fields
    expect(await platform.select().from(orderRedaction).where(eq(orderRedaction.orderId, open))).toEqual([
      expect.objectContaining({ override: true, reason: "Permintaan pembeli lewat WhatsApp", source: "seller" }),
    ]);
    // A cancelled order needs no override.
    const rejected = await placed(s, { buyerPhone: "089900001111" });
    await transitionOrder(s.owner, rejected, "reject", { reason: "uji penolakan" });
    expect((await redactOrders(s.owner, { orderIds: [rejected] })).orders).toBe(1);
  });

  it("stays inside the store and the owner role: another store's order is not found, staff is forbidden, bad ids are rejected", async () => {
    const a = await makeStore("priv-x");
    const b = await makeStore("priv-y");
    const id = await completed(b);
    await expect(redactOrders(a.owner, { orderIds: [id] })).rejects.toMatchObject({ code: "not_found" });
    await expect(redactOrders(await seller(await staffOf(b), b.storeId), { orderIds: [id] })).rejects.toThrow("Akses ditolak.");
    await expect(redactOrders(b.owner, { orderIds: [] })).rejects.toThrow("Pilih minimal satu pesanan.");
    await expect(redactOrders(b.owner, { orderIds: ["x"] })).rejects.toThrow();
    expect((await orderRow(id)).buyerName).toBe("Budi Santoso");
  });
});

describe("retention job (Q-11, disabled by default)", () => {
  it("BUYER_DATA_RETENTION_DAYS: unset or empty disables the job; a positive integer enables it; junk fails loudly", () => {
    expect(retentionDays({})).toBeNull();
    expect(retentionDays({ BUYER_DATA_RETENTION_DAYS: "" })).toBeNull();
    expect(retentionDays({ BUYER_DATA_RETENTION_DAYS: " 30 " })).toBe(30);
    for (const bad of ["0", "-1", "abc", "1.5"]) expect(() => retentionDays({ BUYER_DATA_RETENTION_DAYS: bad }), bad).toThrow(/integer >= 1/);
    expect(retentionDays({ ...process.env, BUYER_DATA_RETENTION_DAYS: undefined })).toBeNull();
  });

  it("redacts only closed orders older than the window, across stores, with the retention actor; runs again as a no-op", async () => {
    const a = await makeStore("priv-ra");
    const b = await makeStore("priv-rb");
    const oldClosed = await completed(a, { buyerEmail: EMAIL }, true);
    const oldOpen = await placed(a, { buyerPhone: "089900001111" });
    const recentClosed = await completed(a, { buyerPhone: "089900002222" });
    const oldForeign = await completed(b);
    const age = (id: number, days: number) => platform.update(order).set({ updatedAt: sql`now() - ${days} * interval '1 day'`, createdAt: sql`now() - ${days} * interval '1 day'` }).where(eq(order.id, id));
    await reviewed(a, oldClosed);
    await age(oldClosed, 40);
    await age(oldOpen, 40);
    await age(oldForeign, 31);
    await age(recentClosed, 29);

    const result = await redactStaleOrders(platform, { days: 30 });
    expect(result).toEqual({ stores: 2, orders: 2, counts: { orders: 2, signalContexts: 1, signalEvents: 0, notifications: 0, mails: 0, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 1, notes: 0 } });
    expect((await orderRow(oldClosed)).buyerName).toBe(REDACTED);
    expect(await reviewRow(oldClosed)).toMatchObject({ rating: 4, buyerName: null, body: "", reply: null });
    expect((await orderRow(oldForeign)).buyerName).toBe(REDACTED);
    expect((await orderRow(oldOpen)).buyerName).toBe("Budi Santoso");
    expect((await orderRow(recentClosed)).buyerName).toBe("Budi Santoso");
    expect((await platform.select().from(orderRedaction).where(eq(orderRedaction.orderId, oldClosed)))[0]).toMatchObject({ actorUserId: RETENTION_ACTOR, source: "retention", override: false });
    const [logA] = await audits(a.storeId, "privacy.redact");
    expect(logA!.actorUserId).toBe(RETENTION_ACTOR);
    expect(JSON.parse(logA!.reason!)).toMatchObject({ source: "retention", orderIds: [oldClosed] });
    expect((await audits(b.storeId, "privacy.redact")).length).toBe(1);

    expect(await redactStaleOrders(platform, { days: 30 })).toEqual({ stores: 0, orders: 0, counts: { orders: 0, signalContexts: 0, signalEvents: 0, notifications: 0, mails: 0, shipments: 0, checkoutSessions: 0, grants: 0, reviews: 0, notes: 0 } });
    await expect(redactStaleOrders(platform, { days: 0 })).rejects.toThrow(">= 1");
  });

  it("T-141 review: a retention run that starts while the worker's buyer mail is still open waits for it, then strips that row and mail too", async () => {
    const s = await makeStore("priv-rw");
    const id = await placed(s, { buyerEmail: EMAIL });
    while ((await runOnce(platform, { workerId: "W" })).length > 0); // the "created" mails and rows
    await transitionOrder(s.owner, id, "reject", { reason: "pembeli membatalkan" }); // a COD order awaiting confirmation: leaves the "cancelled" jobs; not run yet
    const [cancelled] = await platform.select().from(job).where(and(eq(job.kind, ORDER_NOTIFY), eq(job.key, `notify:${id}:cancelled:buyer`)));
    expect(cancelled, "the buyer's cancelled-mail job").toBeDefined();
    await stale(id);
    // The worker sends the buyer's "cancelled" mail and stays open after its row and its mail exist.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let sent!: (pid: number) => void;
    const sending = new Promise<number>((r) => (sent = r));
    setNotifyMailer((exec) => ({
      async send(m) {
        await dbMailer(exec).send(m);
        sent(await pidOf(exec));
        await released;
      },
    }));
    let mail: Promise<unknown> | undefined;
    let retention: ReturnType<typeof redactStaleOrders> | undefined;
    try {
      mail = getHandler(ORDER_NOTIFY)!({ db: platform, providers: fakeProviders }, cancelled!);
      void mail.catch(() => {});
      const worker = await sending;
      let settled = false;
      retention = redactStaleOrders(platform, { days: 1 });
      void retention.then(
        () => (settled = true),
        () => (settled = true),
      );
      // Retention takes the order first, so it waits for the worker. Without that lock, and with a key-share lock in the worker, it ran past it.
      await vi.waitFor(async () => expect(settled || (await waitingFor(worker)) === 1, "retention waits for the worker").toBe(true), { timeout: 5_000, interval: 20 });
      release();
      await mail;
      expect((await retention).counts.orders).toBe(1);
    } finally {
      release();
      setNotifyMailer(dbMailer);
      await Promise.allSettled([mail, retention]);
    }
    const rows = await platform.select({ to: orderNotification.toEmail, event: orderNotification.event }).from(orderNotification).where(and(eq(orderNotification.orderId, id), eq(orderNotification.recipient, "buyer")));
    expect(rows.map((r) => r.event).sort(), "the worker's row was written").toEqual(["cancelled", "created"]);
    expect(rows.map((r) => r.to), "every buyer row stripped, the worker's too").toEqual([REDACTED, REDACTED]);
    expect(JSON.stringify(await mailsFor(id)), "no mail keeps the buyer's address").not.toContain(EMAIL);
  });

  it("T-141 review: retention takes each order before its shipment, as a tracking read does, so the two wait in turn instead of deadlocking", async () => {
    const s = await makeStore("priv-rt");
    const id = await placed(s, { buyerEmail: EMAIL });
    await transitionOrder(s.owner, id, "reject", { reason: "pembeli membatalkan" });
    await admin.insert(shipment).values({ storeId: s.storeId, orderId: id, requestedBy: s.ownerId, status: "cancelled", providerOrderId: `po-priv-${id}`, courierCode: "jne", originAreaId: "a1", destinationAreaId: "b1", weightKg: 1, lastError: "Penerima Budi Santoso tidak di tempat" });
    await stale(id);
    // A tracking read (`applyTracking`) takes the order, then the shipment, both for update (the order FOR UPDATE since the T-142 review).
    let go!: () => void;
    const turn = new Promise<void>((r) => (go = r));
    let ready!: (pid: number) => void;
    let failed!: (e: unknown) => void;
    const holding = new Promise<number>((res, rej) => ((ready = res), (failed = rej)));
    const tracking = platform.transaction(async (tx) => {
      await tx.execute(sql`select 1 from "order" where id = ${id} for update`);
      ready(await pidOf(tx));
      await turn;
      await tx.execute(sql`select 1 from shipment where order_id = ${id} for update`);
    });
    void tracking.catch(failed);
    let retention: ReturnType<typeof redactStaleOrders> | undefined;
    try {
      const reader = await holding;
      retention = redactStaleOrders(platform, { days: 1 });
      void retention.catch(() => {});
      await vi.waitFor(async () => expect(await waitingFor(reader), "retention waits for the tracking read").toBe(1), { timeout: 5_000, interval: 20 });
      go();
      await tracking; // before the review retention held the shipment by now, and one of the two was aborted as a deadlock
      expect((await retention).counts).toMatchObject({ orders: 1, shipments: 1 });
    } finally {
      go();
      await Promise.allSettled([tracking, retention]);
    }
    expect((await platform.select({ lastError: shipment.lastError }).from(shipment).where(eq(shipment.orderId, id)))[0]!.lastError).toBe(REDACTED);
  });

  it("T-141 review: an order a seller redacts while retention runs keeps the seller's record; retention goes on with the next store", async () => {
    const a = await makeStore("priv-rs");
    const b = await makeStore("priv-rn");
    const id = await placed(a, { buyerEmail: EMAIL });
    const next = await placed(b, { buyerPhone: "089900003333" });
    while ((await runOnce(platform, { workerId: "W" })).length > 0); // the buyer's "created" row
    await transitionOrder(a.owner, id, "reject", { reason: "pembeli membatalkan" });
    await transitionOrder(b.owner, next, "reject", { reason: "pembeli membatalkan" });
    await stale(id);
    await stale(next);
    // Pause the seller's redaction after it locked and scrubbed the order: hold the buyer's "created" row, which it overwrites last.
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let holding!: () => void;
    let holdFailed!: (e: unknown) => void;
    const held = new Promise<void>((res, rej) => ((holding = res), (holdFailed = rej)));
    const holder = platform.transaction(async (tx) => {
      const rows = await tx.execute(sql`select 1 from order_notification where order_id = ${id} and event = 'created' and recipient = 'buyer' for update`);
      expect(rows, "the buyer's created-mail row is held").toHaveLength(1);
      holding();
      await released;
    });
    void holder.catch(holdFailed);
    let seller: ReturnType<typeof redactOrders> | undefined;
    let retention: ReturnType<typeof redactStaleOrders> | undefined;
    try {
      await held;
      seller = redactOrders(a.owner, { orderIds: [id] });
      void seller.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('^update "order_notification"'), "the seller's redaction waits at the buyer's rows").toBe(1), { timeout: 5_000, interval: 20 });
      // Retention reads its list before the seller commits, so the order is on it; it then waits for the order.
      retention = redactStaleOrders(platform, { days: 1 });
      void retention.catch(() => {});
      await vi.waitFor(async () => expect(await waitingIn('"order" '), "retention waits for the order").toBe(1), { timeout: 5_000, interval: 20 });
      release();
      expect((await seller).orders).toBe(1);
      expect((await retention).counts.orders, "retention overwrote the next store's order only").toBe(1);
    } finally {
      release();
      await Promise.allSettled([holder, seller, retention]);
    }
    const records = await platform.select({ order: orderRedaction.orderId, source: orderRedaction.source }).from(orderRedaction);
    expect(records.sort((x, y) => x.order - y.order)).toEqual([{ order: id, source: "seller" as const }, { order: next, source: "retention" as const }].sort((x, y) => x.order - y.order));
    expect((await audits(a.storeId, "privacy.redact")).map((l) => JSON.parse(l.reason!).source), "one record of the order: the seller's").toEqual(["seller"]);
    expect((await orderRow(next)).buyerName).toBe(REDACTED);
  });
});
