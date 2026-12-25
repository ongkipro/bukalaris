import { randomUUID } from "node:crypto";
import { eq, like, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { claimBatch, getHandler, runOnce } from "../src/ops/jobs/jobs.ts";
import { lateMail, ORDER_LATE, ORDER_LATE_SWEEP, sweepLateOrders } from "../src/ops/jobs/late-orders.ts";
import { reconcileUnknownJobs } from "../src/ops/jobs/manage.ts";
import { registeredSchedules, schedulerTick } from "../src/ops/jobs/scheduler.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import { ordersCsv } from "../src/seller/commerce/orders-export.ts";
import { getOrder, listOrders, transitionOrder } from "../src/seller/commerce/orders.ts";
import { lateBy, sellerWaiting } from "../src/seller/commerce/waiting.ts";
import { PAID_WAITING_MESSAGE, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE } from "../src/shipping/fulfillment.ts";
import { job, mailOutbox, membership, order, store, type OrderStatus } from "../src/schema.ts";
import { admin, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";

// T-201: orders that wait 48 and 72 hours for the store: the counts of the bar, the list behind them and the mails to the owners.
// Orders are written straight into the tables (triggers off), so every state and moment is exact; the rule reads the clock of the database.

type Store = Awaited<ReturnType<typeof makeStore>>;
const raw = (query: ReturnType<typeof sql>) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    return (await tx.execute(query)) as unknown as Record<string, unknown>[];
  });
const hoursAgo = (h: number) => sql`now() - ${h}::float8 * interval '1 hour'`;
/** `created` and `paid`: hours ago. */
async function put(s: Store, created: number, o: { status?: OrderStatus; method?: "cod" | "bank_transfer"; test?: boolean; physical?: boolean; paid?: number; account?: string } = {}): Promise<number> {
  const physical = o.physical ?? true;
  const when = (v: unknown) => (physical ? v : null);
  const [row] = await raw(sql`
    insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, tracking_number, buyer_name, buyer_email, buyer_phone, has_physical, has_digital, shipping_address, shipping_account_id,
      shipping_account_kind, test_order, courier_code, courier, origin_area_id, destination_area_id, destination_area_label, weight_kg, subtotal, goods_discount, total, created_at, paid_at)
    values (${s.storeId}, ${randomUUID()}, ${randomUUID()}, 'x', ${o.status ?? "awaiting_confirmation"}, ${o.method ?? "cod"}, ${["shipped", "completed", "returned"].includes(o.status!) ? "RESI-1" : null}, 'Rina Wulandari', 'rina@example.test', '081234567001', ${physical}, ${!physical}, ${when("Jl. Merdeka 1")}, ${when(1)},
      ${when(o.account ?? "seller_owned")}, ${o.test ?? false}, ${when("JNE")}, ${when("JNE")}, ${when("a".repeat(24))}, ${when(DESTINATION.destinationAreaId)}, ${when(DESTINATION.destinationAreaLabel)}, ${when(1)}, 100000, 0, 100000,
      ${hoursAgo(created)}, ${o.paid === undefined ? null : hoursAgo(o.paid)}) returning id`);
  const id = Number(row!.id);
  await raw(sql`insert into order_line (order_id, store_id, variant_id, variant_catalog_id, product_title, variant_title, unit_price, quantity, line_total) values (${id}, ${s.storeId}, ${s.variantId}, '10001', 'Kaos', 'M', 100000, 1, 100000)`);
  return id;
}
/** An accepted one is the proof its confirmation names, as `confirmBankTransfer` writes it. */
const proof = async (s: Store, orderId: number, sent: number, status: "sent" | "accepted" | "rejected" = "sent") => {
  const [row] = await raw(sql`insert into payment_proof (store_id, order_id, files, status, created_at, decided_by, decided_at, reject_reason) values (${s.storeId}, ${orderId}, '[{}]'::jsonb, ${status}, ${hoursAgo(sent)},
    ${status === "sent" ? null : "t"}, ${status === "sent" ? null : sql`now()`}, ${status === "rejected" ? "foto buram" : null}) returning id`);
  if (status === "accepted") await raw(sql`insert into bank_transfer_confirmation (store_id, order_id, proof_id, confirmed_by, reason) values (${s.storeId}, ${orderId}, ${row!.id}, 't', 'cocok di mutasi')`);
};
const parcel = (s: Store, orderId: number, status: string, o: { error?: string; paid?: boolean } = {}) =>
  raw(sql`insert into shipment (store_id, order_id, requested_by, status, courier_code, origin_area_id, destination_area_id, weight_kg, provider_order_id, paid, last_error)
    values (${s.storeId}, ${orderId}, 't', ${status}, 'JNE', 'a', 'b', 1, ${`ORD-${orderId}`}, ${o.paid ?? false}, ${o.error ?? null})`);

const ids = async (s: Store, telat: 48 | 72) => (await listOrders(s.owner, { telat, sort: "oldest" })).orders.map((o) => o.id);
/** The count and the list must agree in every test. */
async function late(s: Store) {
  const [two, three, counts] = [await ids(s, 48), await ids(s, 72), (await sellerWaiting(s.owner)).late];
  expect(counts).toEqual({ late: two.length, veryLate: three.length });
  return [two, three];
}
const mails = () => platform.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody, html: mailOutbox.htmlBody }).from(mailOutbox).where(like(mailOutbox.subject, "%menunggu lebih dari%")).orderBy(mailOutbox.id);
const work = async () => { for (let i = 0; i < 4; i++) await runOnce(platform, { workerId: "t201" }); };
const lateJobs = () => platform.select().from(job).where(eq(job.kind, ORDER_LATE)).orderBy(job.id);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const later = (days: number) => new Date(Date.now() + days * DAY);

describe("the rule", () => {
  it("counts from 48 and 72 hours, oldest first, for this store and not for a test order", async () => {
    const [s, other] = [await makeStore("t201-a"), await makeStore("t201-b")];
    const old = await put(s, 72.1);
    await put(s, 47.9);
    const two = await put(s, 48.1);
    await put(s, 71.9, { test: true });
    const almost = await put(s, 71.9);
    await put(other, 100);
    expect(await late(s)).toEqual([[old, two, almost], [old]]);
    expect((await late(other)).map((l) => l.length)).toEqual([1, 1]);
    const csv = await ordersCsv(s.owner, { telat: 72 });
    expect(csv.rows).toBe(1);
  });

  it("starts at the order for COD, and no step of the store starts it again", async () => {
    const s = await makeStore("t201-cod");
    const id = await put(s, 73);
    const since = (await getOrder(s.owner, id))!.waitingSince!;
    expect(Date.now() - since.getTime()).toBeGreaterThan(72.9 * 3_600_000);
    for (const [step, raw_] of [["hold", { reason: "nomor belum aktif" }], ["confirm", {}], ["process", {}]] as const) {
      await transitionOrder(s.owner, id, step, raw_);
      expect(await late(s)).toEqual([[id], [id]]);
      expect((await getOrder(s.owner, id))!.waitingSince).toEqual(since);
    }
    await transitionOrder(s.owner, id, "ship", { trackingNumber: "JNE-12345" });
    expect(await late(s)).toEqual([[], []]);
    expect((await getOrder(s.owner, id))!.waitingSince).toBeNull();
  });

  it("starts a transfer at the proof that waits or was accepted, else at the payment", async () => {
    const s = await makeStore("t201-tf");
    const unpaid = await put(s, 200, { status: "awaiting_payment", method: "bank_transfer" });
    const rejected = await put(s, 200, { status: "awaiting_payment", method: "bank_transfer" });
    await proof(s, rejected, 150, "rejected");
    expect(await late(s)).toEqual([[], []]);
    await proof(s, rejected, 49); // the second photo
    await proof(s, unpaid, 10);
    expect(await late(s)).toEqual([[rejected], []]);
    const accepted = await put(s, 200, { status: "placed", method: "bank_transfer", paid: 1 });
    await proof(s, accepted, 80, "accepted");
    const noProof = await put(s, 200, { status: "placed", method: "bank_transfer", paid: 50 });
    await put(s, 200, { status: "placed", method: "bank_transfer", paid: 20 });
    expect(await late(s)).toEqual([[rejected, accepted, noProof], [accepted]]);
  });

  it("leaves out an order with nothing left for the store", async () => {
    const s = await makeStore("t201-done");
    for (const status of ["shipped", "completed", "cancelled", "returned"] as const) await put(s, 100, { status });
    await put(s, 100, { status: "placed", physical: false, method: "bank_transfer", paid: 100 }); // a file: delivered by itself
    for (const status of ["queued", "booking", "booked", "in_transit"]) await parcel(s, await put(s, 100, { status: "processing" }), status);
    for (const error of [PAID_WAITING_MESSAGE, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE]) await parcel(s, await put(s, 100, { status: "processing" }), "awaiting_balance", { error });
    await parcel(s, await put(s, 100, { status: "processing" }), "awaiting_balance", { paid: true });
    await parcel(s, await put(s, 100, { status: "processing", account: "platform_master" }), "awaiting_account");
    expect(await late(s)).toEqual([[], []]);
    const theirs = [];
    for (const status of ["failed", "problem", "awaiting_balance", "awaiting_account", "unknown", "cancelled"]) {
      const id = await put(s, 100, { status: "processing" });
      await parcel(s, id, status);
      theirs.push(id);
    }
    expect(await late(s)).toEqual([theirs, theirs]);
  });

  it("finds the proof of an order without reading the store's other proofs", async () => {
    const s = await makeStore("t201-cost");
    await proof(s, await put(s, 100, { status: "processing", method: "bank_transfer", paid: 60 }), 70, "accepted");
    await raw(sql`insert into payment_proof (store_id, order_id, files, status, created_at, decided_by, decided_at) select ${s.storeId}, 1000000 + n, '[{}]'::jsonb, 'accepted', now(), 't', now() from generate_series(1, 5000) n`);
    await admin.execute(sql`analyze payment_proof`);
    const plan = (await admin.execute(sql`explain analyze select count(*) from ${order} where ${order.storeId} = ${s.storeId} and ${order.status} = 'processing' and ${lateBy(48)}`)).map((r) => String(r["QUERY PLAN"])).join("\n");
    expect(plan).toContain("payment_proof");
    expect(Math.max(0, ...[...plan.matchAll(/Rows Removed by Filter: (\d+)/g)].map((m) => Number(m[1])))).toBeLessThan(100);
  });

  it("refuses another number of hours", async () => {
    const s = await makeStore("t201-n");
    await expect(listOrders(s.owner, { telat: 1 as 48 })).rejects.toThrow();
  });
});

describe("the mails to the owners", () => {
  it("one digest per store and level, once per order, without buyer data", async () => {
    const [a, b] = [await makeStore("t201-m1"), await makeStore("t201-m2")];
    const second = await makeUser("pemilik-dua");
    await admin.insert(membership).values([{ storeId: a.storeId, userId: second, role: "owner" }, { storeId: a.storeId, userId: await makeUser("staf-dua"), role: "staff" }]);
    const [x, y, z] = [await put(a, 50), await put(a, 60), await put(a, 80)];
    await put(b, 10);
    expect(await sweepLateOrders(platform)).toBe(2);
    expect(await sweepLateOrders(platform)).toBe(0);
    await Promise.all([runOnce(platform, { workerId: "W1" }), runOnce(platform, { workerId: "W2" })]);
    await work();
    const sent = await mails();
    expect(sent).toHaveLength(4); // two levels, two owners
    expect(new Set(sent.map((m) => m.to)).size).toBe(2);
    const calm = sent.find((m) => m.subject.includes("2 hari"))!;
    const urgent = sent.find((m) => m.subject.includes("3 hari"))!;
    expect(calm.subject).toMatch(/3 pesanan menunggu lebih dari 2 hari$/);
    for (const id of [x, y, z]) expect(calm.text).toContain(`#${id}, `);
    expect(calm.text).toContain("/seller/orders?telat=48&sort=oldest");
    expect(calm.text).not.toContain("tanggung jawab");
    expect(urgent.subject).toMatch(/PENTING: 1 pesanan menunggu lebih dari 3 hari$/);
    expect(urgent.text).toContain(`#${z}, 3 hari`);
    expect(urgent.text).not.toContain(`#${x},`);
    expect(urgent.text).toContain("/seller/orders?telat=72&sort=oldest");
    expect(urgent.text.endsWith("Memproses pesanan adalah tanggung jawab toko.")).toBe(true);
    for (const m of sent) expect(`${m.subject} ${m.text} ${m.html ?? ""}`).not.toMatch(/rina|wulandari|0812|merdeka/i);
    // The same orders on the days after.
    expect(await sweepLateOrders(platform, later(1))).toBe(0);
    expect(await sweepLateOrders(platform, later(2))).toBe(0);
  });

  it("a store whose subscription lapsed is led to it, one in its grace days is not", async () => {
    const [lapsed, grace] = [await makeStore("t201-lapsed"), await makeStore("t201-grace")];
    for (const [s, days] of [[lapsed, 9], [grace, 1]] as const) {
      await raw(sql`update store_subscription set trial_ends_at = now() - ${days}::int * interval '1 day', billing_anchor_date = ((now() - ${days}::int * interval '1 day') at time zone 'Asia/Jakarta')::date where store_id = ${s.storeId}`);
      for (const h of [50, 80]) await put(s, h);
    }
    await sweepLateOrders(platform);
    await work();
    const sent = await mails();
    const of = (s: string) => sent.filter((m) => m.subject.includes(s)).map((m) => m.text);
    const names = await admin.select({ id: store.id, name: store.name }).from(store);
    const name = (s: Store) => names.find((n) => n.id === s.storeId)!.name;
    expect([of(name(lapsed)).length, of(name(grace)).length]).toEqual([2, 2]);
    for (const text of of(name(lapsed))) {
      expect(text).toContain("Perpanjang dulu supaya pesanan ini bisa diproses.");
      expect(text).toContain("/seller/billing\n");
      expect(text).not.toMatch(/Proses sekarang|diproses hari ini/);
    }
    for (const text of of(name(grace))) expect(text).not.toContain("langganan");
  });

  it("at most one mail per level and day: an order that crosses the line later the same day waits for the next", async () => {
    const s = await makeStore("t201-day");
    await put(s, 50);
    const now = new Date();
    expect(await sweepLateOrders(platform, now)).toBe(1);
    const next = await put(s, 49);
    expect(await sweepLateOrders(platform, now)).toBe(0);
    await work();
    expect(await sweepLateOrders(platform, new Date(now.getTime() + DAY))).toBe(1);
    expect((await lateJobs()).at(-1)!.payload).toEqual({ level: 48, orders: [next] });
  });

  it("a mail that a stopped worker sends a day late is the one of that day, and an order that crosses the line meanwhile keeps its own", async () => {
    const s = await makeStore("t201-stopped");
    await put(s, 50);
    const yesterday = later(-1);
    expect(await sweepLateOrders(platform, yesterday)).toBe(1); // the worker stops before the mail
    const next = await put(s, 49);
    expect(await sweepLateOrders(platform)).toBe(0); // it is still to be sent
    await work();
    expect(await sweepLateOrders(platform)).toBe(0); // it was sent today
    await work();
    expect(await mails()).toHaveLength(1);
    expect(await sweepLateOrders(platform, later(1))).toBe(1);
    expect((await lateJobs()).at(-1)!.payload).toEqual({ level: 48, orders: [next] });
  });

  it("the first run is quiet about orders that were late long before", async () => {
    const s = await makeStore("t201-old");
    for (const h of [145, 500, 2_000]) await put(s, h);
    expect(await sweepLateOrders(platform)).toBe(0);
    await put(s, 143);
    expect(await sweepLateOrders(platform)).toBe(1);
  });

  it("sends nothing when the orders that caused it were handled meanwhile", async () => {
    const s = await makeStore("t201-meanwhile");
    const id = await put(s, 50);
    await sweepLateOrders(platform);
    await transitionOrder(s.owner, id, "reject", { reason: "stok ternyata habis" });
    await work();
    expect(await mails()).toEqual([]);
    expect((await lateJobs()).map((j) => j.status)).toEqual(["done"]);
  });

  it("a worker that dies after the mail, or loses the job before it, never makes a second one", async () => {
    const s = await makeStore("t201-crash");
    await put(s, 50);
    await sweepLateOrders(platform);
    const [slow] = await claimBatch(platform, "A", 5);
    const expire = () => admin.update(job).set({ lockedUntil: sql`now() - interval '1 second'` }).where(eq(job.kind, ORDER_LATE));
    const run = (j: typeof slow) => getHandler(ORDER_LATE)!({ db: platform, providers: fakeProviders }, j!);
    await expire();
    const [mine] = (await claimBatch(platform, "B", 5)).filter((j) => j.kind === ORDER_LATE);
    await expect(run(slow)).rejects.toThrow(); // A wakes up: the job is B's
    expect(await mails()).toEqual([]);
    await run(mine); // B dies before the job is marked done
    await expire();
    await work();
    await reconcileUnknownJobs(platform);
    await work();
    expect(await mails()).toHaveLength(1);
    expect((await lateJobs()).map((j) => j.status)).toEqual(["done"]);
  });

  it("leaves the calm mail to the urgent one when the order grew older in the queue", async () => {
    const s = await makeStore("t201-grew");
    const id = await put(s, 71);
    await sweepLateOrders(platform);
    await raw(sql`update "order" set created_at = ${hoursAgo(73)} where id = ${id}`);
    await sweepLateOrders(platform);
    await work();
    expect((await mails()).map((m) => m.subject.includes("3 hari"))).toEqual([true]);
  });

  it("nothing for a demo store or a suspended one, also when it was suspended in between", async () => {
    const demo = await makeStore("demo-batik");
    const off = await makeStore("t201-off");
    const mid = await makeStore("t201-mid");
    const suspend = (s: Store) => admin.update(store).set({ status: "suspended" }).where(eq(store.id, s.storeId));
    for (const s of [demo, off, mid]) await put(s, 50);
    await suspend(off);
    expect(await sweepLateOrders(platform)).toBe(1);
    await suspend(mid);
    await work();
    expect(await mails()).toEqual([]);
  });

  it("a job that ended without a mail does not use up its orders, nor the day for another order", async () => {
    const s = await makeStore("t201-back");
    const first = await put(s, 50);
    const status = (to: "active" | "suspended") => admin.update(store).set({ status: to }).where(eq(store.id, s.storeId));
    await sweepLateOrders(platform);
    await status("suspended");
    await work();
    await status("active");
    expect(await mails()).toEqual([]);
    await put(s, 49);
    await transitionOrder(s.owner, first, "reject", { reason: "stok ternyata habis" });
    expect(await sweepLateOrders(platform, new Date(Date.now() + HOUR))).toBe(1);
    await work();
    expect(await mails()).toHaveLength(1);

    const t = await makeStore("t201-again");
    await put(t, 50);
    await sweepLateOrders(platform);
    await admin.update(store).set({ status: "suspended" }).where(eq(store.id, t.storeId));
    await work();
    await admin.update(store).set({ status: "active" }).where(eq(store.id, t.storeId));
    expect(await sweepLateOrders(platform, new Date(Date.now() + HOUR))).toBe(1); // the same order, at the next hourly run: by the next day it may be past this level
  });

  it("the worker's hourly schedule queues the sweep and the sweep the mail", async () => {
    const s = await makeStore("t201-hour");
    await put(s, 80);
    await admin.execute(sql`truncate scheduler_heartbeat, scheduler_cursor`);
    const schedules = registeredSchedules().filter((x) => x.kind === ORDER_LATE_SWEEP);
    expect(schedules.map((x) => x.period)).toEqual(["hour"]);
    await schedulerTick(platform, { now: new Date(), tickIntervalMs: 60_000, schedules });
    await work();
    expect(await mails()).toHaveLength(1);
  });

  it("names ten orders and counts the rest", () => {
    const { text } = lateMail(48, "Toko", Array.from({ length: 13 }, (_, i) => ({ id: i + 1, hours: 50 })), true);
    expect(text).toContain("- #10, 2 hari\n- dan 3 pesanan lain");
    expect(text).not.toContain("#11");
  });
});

it("a member without the order permission gets no count", async () => {
  const s = await makeStore("t201-cap");
  await put(s, 80);
  const staff = await makeUser("staf");
  await admin.insert(membership).values({ storeId: s.storeId, userId: staff, role: "staff" });
  const scope = await seller(staff, s.storeId);
  expect((await sellerWaiting(scope)).late).toEqual({ late: 1, veryLate: 1 });
  expect((await sellerWaiting({ ...scope, role: "tamu" as never })).late).toBeUndefined();
});

describe("the order list in Seller Admin", () => {
  const web = async <T>(file: string) => (await import(/* @vite-ignore */ new URL(`../../../apps/web/src/app/(seller)/seller/orders/${file}`, import.meta.url).href)) as T;

  it("opens the link of the bar as the same filter, over every tab", async () => {
    const { lateHref, narrowingOf, viewOf } = await web<{ lateHref: (h: 48 | 72) => string; narrowingOf: (sp: Record<string, unknown>) => never; viewOf: (v: never) => Record<string, unknown> }>("narrowing.ts");
    const view = (href: string) => viewOf(narrowingOf(Object.fromEntries(new URL(href, "http://x").searchParams)));
    for (const h of [48, 72] as const) expect(view(lateHref(h))).toMatchObject({ telat: h, sort: "oldest", tab: "", status: undefined });
    expect(view("/seller/orders?telat=1")).not.toHaveProperty("telat");
  });

  it("says how long an order waits for the store; an order that waits for someone else is never late", async () => {
    const { ageOf } = await web<{ ageOf: (o: { status: OrderStatus; statusSince: Date; waitingSince: Date | null }, now: number) => unknown }>("age.tsx");
    const now = Date.now();
    const ago = (h: number) => new Date(now - h * 3_600_000);
    const age = (waits: number) => ageOf({ status: "processing", statusSince: ago(2), waitingSince: ago(waits) }, now);
    expect([47, 48, 71, 72].map(age)).toEqual([{ text: "nunggu 1 hari", late: 0 }, { text: "nunggu 2 hari", late: 1 }, { text: "nunggu 2 hari", late: 1 }, { text: "nunggu 3 hari", late: 2 }]);
    expect(ageOf({ status: "awaiting_payment", statusSince: ago(200), waitingSince: null }, now)).toEqual({ text: "nunggu 8 hari", late: 0 });
  });
});
