import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { order, type OrderStatus } from "../src/schema.ts";
import { buyerChats } from "../src/seller/commerce/buyer-contact.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { sellerFlow, sellerWork } from "../src/seller/commerce/insights.ts";
import { shipQueue, STUCK_DAYS } from "../src/seller/commerce/ship-queue.ts";
import { sellerWaiting, TRANSFER_TO_CHECK } from "../src/seller/commerce/waiting.ts";
import { packingSlips } from "../src/shipping/batch.ts";
import { admin, DESTINATION, makeStore, platform } from "./helpers.ts";

// T-187: parcels to rescue, transfers with a proof, the WhatsApp text for a parcel in trouble and the pick list. Rows are written straight into the
// tables (triggers off), so every state and moment is exact.

type Store = Awaited<ReturnType<typeof makeStore>>;
const NOW = new Date("2026-12-16T05:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const raw = (query: ReturnType<typeof sql>) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    return (await tx.execute(query)) as unknown as Record<string, unknown>[];
  });
async function put(s: Store, o: { status?: OrderStatus; method?: "cod" | "bank_transfer"; lines?: { variantId: number; quantity: number }[] } = {}): Promise<number> {
  const [status, method, lines] = [o.status ?? "shipped", o.method ?? "cod", o.lines ?? [{ variantId: s.variantId, quantity: 1 }]];
  const total = lines.reduce((n, l) => n + l.quantity * 100_000, 0);
  const [row] = await raw(sql`
    insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, tracking_number, buyer_name, buyer_phone, has_physical, has_digital, shipping_address, shipping_account_id,
      shipping_account_kind, test_order, courier_code, courier, origin_area_id, destination_area_id, destination_area_label, weight_kg, subtotal, goods_discount, total, created_at)
    values (${s.storeId}, ${randomUUID()}, ${randomUUID()}, 'x', ${status}, ${method}, ${status === "shipped" ? "RESI-77" : null}, 'Rina Wulandari', '081234567001', true, false, 'Jl. Merdeka 1', 1,
      'platform_master', false, 'JNE', 'JNE', ${"a".repeat(24)}, ${DESTINATION.destinationAreaId}, ${DESTINATION.destinationAreaLabel}, 1, ${total}, 0, ${total}, ${ago(30).toISOString()}::timestamptz) returning id`);
  const id = Number(row!.id);
  for (const l of lines)
    await raw(sql`insert into order_line (order_id, store_id, variant_id, variant_catalog_id, product_title, variant_title, unit_price, quantity, line_total)
      values (${id}, ${s.storeId}, ${l.variantId}, '10001', ${l.variantId === s.variantId ? "Kaos" : "Celana"}, 'M', 100000, ${l.quantity}, ${l.quantity * 100_000})`);
  return id;
}
async function parcel(s: Store, category: string | null, at: Date | null, booked: Date, status = "in_transit") {
  const id = await put(s);
  await raw(sql`insert into shipment (store_id, order_id, requested_by, status, courier_code, origin_area_id, destination_area_id, weight_kg, provider_order_id, tracking_number, paid, provider_status, provider_status_at, booked_at)
    values (${s.storeId}, ${id}, 't', ${status}, 'JNE', 'a', 'b', 1, ${`ORD-${id}`}, 'RESI-77', true, ${category}, ${at?.toISOString() ?? null}::timestamptz, ${booked.toISOString()}::timestamptz)`);
  return id;
}
const proof = (s: Store, orderId: number, status = "sent") =>
  raw(sql`insert into payment_proof (store_id, order_id, files, status, decided_by, decided_at, reject_reason) values (${s.storeId}, ${orderId}, '[{}]'::jsonb, ${status},
    ${status === "sent" ? null : "t"}, ${status === "sent" ? null : NOW.toISOString()}::timestamptz, ${status === "rejected" ? "foto buram" : null})`);

describe("T-187 parcels to rescue", () => {
  it("lists what comes back and what stands still, the longest without news first, and the home counts are those lists", async () => {
    const [s, other] = [await makeStore("t187-ship"), await makeStore("t187-ship2")];
    const back2 = await parcel(s, "RETURN IN PROGRESS", ago(2), ago(9));
    const back6 = await parcel(s, " delivery return ", ago(6), ago(9)); // long without news too: still one tab only
    const edge = await parcel(s, "ON TRANSIT", ago(STUCK_DAYS), ago(5));
    const noTime = await parcel(s, "OUTGOING", null, ago(8));
    const unknown = await parcel(s, "ON HOLD", ago(4), ago(5));
    await parcel(s, "ON TRANSIT", new Date(ago(STUCK_DAYS).getTime() + 1000), ago(20)); // moved just in time
    await parcel(s, "OUTGOING", null, ago(1));
    await parcel(s, "PENDING PICKUP", ago(9), ago(9), "booked"); // waits for pickup, not on its way
    await parcel(s, "DELIVERED", ago(9), ago(9), "delivered");
    await parcel(other, "ON TRANSIT", ago(20), ago(20));
    await parcel(other, "RETURN IN PROGRESS", ago(20), ago(20));

    const back = await shipQueue(s.owner, { state: "returning" }, NOW);
    expect(back.rows.map((r) => [r.orderId, r.lastUpdateAt])).toEqual([[back6, ago(6)], [back2, ago(2)]]);
    const stuck = await shipQueue(s.owner, { state: "stuck" }, NOW);
    expect(stuck.rows.map((r) => [r.orderId, r.lastUpdateAt, r.bookedAt])).toEqual([[noTime, null, ago(8)], [unknown, ago(4), ago(5)], [edge, ago(3), ago(5)]]);
    expect(stuck.counts).toMatchObject({ all: 6, awaiting_pickup: 1, returning: 2, stuck: 3 });
    expect(stuck.oldest).toEqual({ returning: ago(6), stuck: ago(8) });
    // The explicit store filter holds without RLS too.
    expect((await shipQueue({ ...s.owner, exec: platform }, { state: "stuck" }, NOW)).total).toBe(3);

    const minutes = (days: number) => days * 24 * 60;
    expect(await sellerWork(s.owner, NOW)).toMatchObject({ parcelsReturning: 2, returningOldestMin: minutes(6), parcelsStuck: 3, stuckOldestMin: minutes(8), shipProblems: 0 });
  });

  it("the WhatsApp text of a failed attempt and of a return names courier and waybill and asks when; a COD bill only where the courier still collects", async () => {
    const s = await makeStore("t187-wa");
    const failed = await parcel(s, "UNDELIVERED", ago(1), ago(3), "problem");
    const back = await parcel(s, "RETURN IN PROGRESS", ago(1), ago(3));
    const pickup = await parcel(s, "PICKUP FAILED", ago(1), ago(3), "problem");
    const moving = await parcel(s, "ON TRANSIT", ago(1), ago(3));
    const chats = await buyerChats(s.owner, [failed, back, pickup, moving]);
    const text = (id: number) => new URL(chats.get(id)!).searchParams.get("text")!;
    for (const id of [failed, back]) {
      expect(text(id)).toContain("kurir JNE (resi RESI-77)");
      expect(text(id)).toMatch(/apan Anda bisa menerima paketnya\?$/);
    }
    expect(text(failed)).toContain("Total COD Rp 100.000");
    expect(text(back)).not.toContain("COD");
    for (const id of [pickup, moving]) expect(text(id)).toContain(`soal pesanan #${id}`);
  });
});

describe("T-187 transfers to check", () => {
  it("counts only an open proof of this store; the rest waits for the buyer, and flow, badge and predicate agree", async () => {
    const [s, other] = [await makeStore("t187-tf"), await makeStore("t187-tf2")];
    const unpaid = { status: "awaiting_payment", method: "bank_transfer" } as const;
    await put(s, unpaid);
    const first = await put(s, unpaid);
    const rejected = await put(s, unpaid);
    const second = await put(s, unpaid);
    const cancelled = await put(s, { ...unpaid, status: "cancelled" });
    for (const id of [first, second, cancelled]) await proof(s, id);
    await proof(s, rejected, "rejected");
    await proof(other, await put(other, unpaid));

    // Under RLS, and by the explicit store filter alone.
    for (const scope of [s.owner, { ...s.owner, exec: platform }]) {
      expect(await sellerWork(scope, NOW)).toMatchObject({ transferToCheck: 2, transferWaiting: 2 });
      expect((await sellerFlow(scope, NOW)).confirm.map((o) => o.id)).toEqual([first, second]);
      expect((await sellerWaiting(scope)).orders).toBe(2);
    }
    const rows = await platform.select({ id: order.id }).from(order).where(and(eq(order.storeId, s.storeId), TRANSFER_TO_CHECK)).orderBy(asc(order.id));
    expect(rows.map((r) => r.id)).toEqual([first, second]);
  });
});

describe("T-187 pick list", () => {
  it("adds up each variant over the slips that are printed, with the SKU, and leaves skipped and foreign orders out", async () => {
    const [s, other] = [await makeStore("t187-pick"), await makeStore("t187-pick2")];
    await raw(sql`update variant set sku = 'KAOS-M' where id = ${s.variantId}`);
    const productId = await createProduct(s.owner, { title: "Celana", status: "active", variant: { title: "M", price: 100_000, stock: 5, weightGrams: 500 } });
    const trousers = Number((await raw(sql`select id from variant where product_id = ${productId}`))[0]!.id);
    const a = await put(s, { status: "placed", lines: [{ variantId: s.variantId, quantity: 2 }] });
    const b = await put(s, { status: "processing", lines: [{ variantId: s.variantId, quantity: 3 }, { variantId: trousers, quantity: 1 }] });
    const closed = await put(s, { status: "cancelled", lines: [{ variantId: s.variantId, quantity: 50 }] });
    const foreign = await put(other, { status: "placed", lines: [{ variantId: other.variantId, quantity: 7 }] });
    const { slips, picks, handOvers, skipped } = await packingSlips(s.owner, [a, b, closed, foreign]);
    expect(skipped.map((x) => x.orderId)).toEqual([closed, foreign]);
    expect(await packingSlips({ ...s.owner, exec: platform }, [a, b, closed, foreign])).toEqual({ slips, picks, handOvers, skipped }); // the explicit store filter alone
    expect(picks.map((p) => [p.title, p.variantTitle, p.sku, p.quantity])).toEqual([["Celana", "M", null, 1], ["Kaos", "M", "KAOS-M", 5]]);
    expect(slips.map((x) => x.items.map((i) => [i.sku, i.quantity]))).toEqual([[["KAOS-M", 2]], [["KAOS-M", 3], [null, 1]]]);
  });
});
