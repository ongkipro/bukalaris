import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { publicStoreContacts } from "../src/affiliate/membership.ts";
import { ANALYTICS_TOP_AREAS, RETURN_RATE_MIN_PARCELS, sellerAnalytics } from "../src/seller/commerce/analytics.ts";
import { customRange } from "../src/seller/commerce/dashboard.ts";
import { COD_STAGES, incomeLines, sellerIncome, sellerIncomeCsv, type IncomeFilter } from "../src/seller/commerce/income.ts";
import { store, type OrderStatus } from "../src/schema.ts";
import { admin, DESTINATION, makeStore, platform } from "./helpers.ts";

// T-190: the reports of the seller. Rows are written straight into the tables (triggers off), so every state and amount is exact.

type Store = Awaited<ReturnType<typeof makeStore>>;
const NOW = new Date("2026-12-16T05:00:00Z");
const range = customRange("2026-12-10", "2026-12-16", NOW)!;
const AT = "2026-12-12T10:00:00+07:00";
const raw = (query: ReturnType<typeof sql>) =>
  admin.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    return (await tx.execute(query)) as unknown as Record<string, unknown>[];
  });
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

type Over = { status?: OrderStatus; method?: "cod" | "bank_transfer"; paid?: boolean; goods?: number; discount?: number; shipping?: number; shippingDiscount?: number; refund?: number; parcel?: [status: string, category: string | null]; courier?: string; area?: string };
async function put(s: Store, o: Over = {}): Promise<number> {
  const { status = "placed", method = "cod", goods = 100_000, discount = 0, shipping = 0, shippingDiscount = 0, courier = "JNE" } = o;
  const resi = ["shipped", "completed", "returned"].includes(status) ? "RESI1" : null;
  const [row] = await raw(sql`
    insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, paid_at, tracking_number, buyer_name, buyer_phone, has_physical, has_digital, shipping_address, shipping_account_id, shipping_account_kind,
      test_order, courier_code, courier, origin_area_id, destination_area_id, destination_area_label, weight_kg, subtotal, goods_discount, shipping_fee, shipping_discount, shipping_provider_cost, total, created_at)
    values (${s.storeId}, ${randomUUID()}, ${randomUUID()}, 'x', ${status}, ${method}, ${o.paid ? AT : null}::timestamptz, ${resi}, 'Budi', '081234567890', true, false, 'Jl. Merdeka 1', 1, 'seller_owned',
      false, ${courier}, ${courier}, ${"a".repeat(24)}, ${DESTINATION.destinationAreaId}, ${o.area ?? DESTINATION.destinationAreaLabel}, 1, ${goods}, ${discount}, ${shipping}, ${shippingDiscount}, ${shipping + shippingDiscount}, ${goods - discount + shipping}, ${AT}::timestamptz) returning id`);
  const id = Number(row!.id);
  if (o.parcel) await raw(sql`insert into shipment (store_id, order_id, requested_by, status, courier_code, origin_area_id, destination_area_id, weight_kg, provider_order_id, provider_status) values (${s.storeId}, ${id}, 't', ${o.parcel[0]}, 'JNE', 'a', 'b', 1, ${String(id)}, ${o.parcel[1]})`);
  if (o.refund) await raw(sql`insert into order_seller_refund (store_id, order_id, amount_idr, refunded_on, method, reason, recorded_by_user_id) values (${s.storeId}, ${id}, ${o.refund}, '2026-12-13', 'cash', 'kurang barang', ${s.ownerId})`);
  return id;
}
const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => line.split(",").map((c) => c.replace(/^"|"$/g, "")));

describe("COD money by stage of the parcel", () => {
  it("not sent, on the way and in trouble add up to what is still out, and each opens exactly its own orders", async () => {
    const [s, other] = [await makeStore("cod-stage"), await makeStore("cod-stage-other")];
    const want = {
      unsent: [await put(s, { status: "awaiting_confirmation" }), await put(s, { status: "processing", parcel: ["failed", null], goods: 70_000 })],
      road: [await put(s, { status: "shipped", goods: 30_000 }), await put(s, { status: "shipped", parcel: ["in_transit", "ON DELIVERY"] })],
      trouble: [
        await put(s, { status: "shipped", parcel: ["problem", "UNDELIVERED"], goods: 45_000 }),
        await put(s, { status: "shipped", parcel: ["in_transit", " Return in progress"] }),
        await put(s, { status: "shipped", parcel: ["in_transit", "DELIVERY PROBLEM"] }),
      ],
    };
    // None of these is COD money still out.
    await put(s, { status: "completed", paid: true });
    await put(s, { status: "returned", parcel: ["returned", "RTS"] });
    await put(s, { status: "cancelled" });
    await put(s, { method: "bank_transfer", status: "awaiting_payment" });
    await put(other, { status: "shipped", parcel: ["problem", "UNDELIVERED"] });

    const out = await sellerIncome(s.owner, { range, state: "open" }, NOW);
    const cod = out.byMethod.find((m) => m.method === "cod")!;
    expect(sum(COD_STAGES.map((k) => out.codStages[k].amountIdr))).toBe(cod.buyerPaysIdr);
    expect(sum(COD_STAGES.map((k) => out.codStages[k].orders))).toBe(cod.orders);
    for (const stage of COD_STAGES) {
      const list = await sellerIncome(s.owner, { range, state: "cod_outstanding", stage }, NOW);
      expect(list.rows.map((r) => r.orderId).sort(), stage).toEqual([...want[stage]].sort());
      expect([list.totals.orders, list.totals.buyerPaysIdr], stage).toEqual([out.codStages[stage].orders, out.codStages[stage].amountIdr]);
      expect((await sellerIncomeCsv(s.owner, range, NOW, { state: "cod_outstanding", stage })).rows, stage).toBe(want[stage].length);
    }
    expect((await sellerIncome({ ...s.owner, exec: platform }, { range }, NOW)).codStages.trouble.orders).toBe(3); // the store filter, without RLS
  });
});

describe("from goods to net", () => {
  it("the lines end in the net of the table for every filter, and the same figures come out of the CSV", async () => {
    const s = await makeStore("income-lines");
    await put(s, { status: "completed", paid: true, discount: 10_000, shipping: 15_000, shippingDiscount: 5_000, refund: 7_000 });
    await put(s, { status: "shipped", discount: 2_000, shipping: 9_000 }); // COD on the road: not received
    await put(s, { status: "returned", shipping: 12_000 }); // never paid
    await put(s, { status: "cancelled", shipping: 8_000 }); // never paid
    await put(s, { method: "bank_transfer", status: "cancelled", paid: true, shipping: 20_000, shippingDiscount: 4_000, refund: 50_000 }); // paid, nothing sent
    await put(s, { method: "bank_transfer", status: "placed", paid: true, shipping: 11_000 });

    const filters: IncomeFilter[] = [{}, { state: "open" }, { state: "cancelled" }, { state: "returned" }, { method: "cod" }, { stage: "road" }, { basis: "paid" }];
    for (const filter of filters) {
      const at = JSON.stringify(filter);
      const { totals } = await sellerIncome(s.owner, { range, ...filter }, NOW);
      const lines = Object.fromEntries(incomeLines(totals).map((l) => [l.key, l.idr]));
      expect(sum(Object.values(lines)), at).toBe(totals.netIdr);
      expect(totals.otherIdr, at).toBe(0);
      expect(Object.values(lines).some((n) => Object.is(n, -0)), at).toBe(false); // it would print "-Rp 0"
      const [head, ...rows] = parse((await sellerIncomeCsv(s.owner, range, NOW, filter)).csv);
      const column = (name: string, only: (row: string[]) => boolean = () => true) => sum(rows.filter(only).map((r) => Number(r[head!.indexOf(name)])));
      expect([lines.goods, lines.discount, lines.shipping, lines.refund, totals.netIdr].map((n) => n! + 0), at).toEqual([column("goods_idr"), -column("goods_discount_idr"), column("shipping_idr"), -column("refunded_idr"), column("net_idr")].map((n) => n + 0));
      const sent = (r: string[]) => r[head!.indexOf("order_status")] !== "cancelled";
      expect(-(lines.courier ?? 0) + 0, at).toBe(column("shipping_idr", sent) + column("shipping_discount_idr", sent));
    }
    const all = Object.fromEntries(incomeLines((await sellerIncome(s.owner, { range }, NOW)).totals).map((l) => [l.key, l.idr]));
    // Received: 78.000 (goods less both discounts and the refund), 70.000 (kept of the cancelled one) and 100.000.
    expect(all).toEqual({ goods: 600_000, discount: -12_000, shipping: 75_000, courier: -52_000, refund: -57_000, open: -98_000, lost: -208_000 });
    expect(sum(Object.values(all))).toBe(78_000 + 70_000 + 100_000);
  });
});

describe("return rate per courier and per city", () => {
  it("a rate from 10 finished parcels, counts below it, the most returned first; a small city with returns is never cut off", async () => {
    const [s, other] = [await makeStore("return-rate"), await makeStore("return-rate-other")];
    const send = async (n: number, o: Over) => { for (let i = 0; i < n; i++) await put(s, o); };
    const small = "Coblong, Bandung, Jawa Barat 40132", big = "Gubeng, Surabaya, Jawa Timur 60281";
    await send(RETURN_RATE_MIN_PARCELS - 1, { status: "completed", courier: "JNE", area: big, goods: 900_000 });
    await send(1, { status: "returned", courier: "JNE", area: big, goods: 900_000 });
    await send(2, { status: "returned", courier: "SiCepat", area: small, goods: 1_000 });
    await send(RETURN_RATE_MIN_PARCELS - 3, { status: "completed", courier: "SiCepat", area: small, goods: 1_000 });
    await send(3, { status: "shipped", courier: "SiCepat", area: small, goods: 1_000 }); // on the road: not finished
    for (let i = 0; i < ANALYTICS_TOP_AREAS; i++) await put(s, { status: "placed", area: `Kec, Kota ${i}, Banten 15111`, goods: 5_000_000 });
    await put(other, { status: "returned", area: small });

    const a = await sellerAnalytics({ ...s.owner, exec: platform }, range, NOW);
    expect(a.couriers.map((c) => [c.courierCode, c.returnRate])).toEqual([["SiCepat", { numerator: 2, denominator: 9, bps: null }], ["JNE", { numerator: 1, denominator: 10, bps: 1_000 }]]);
    expect(a.areas).toHaveLength(ANALYTICS_TOP_AREAS);
    expect(a.areas.slice(0, 2).map((c) => [c.city, c.delivered, c.returned, c.returnRate.bps])).toEqual([["Bandung", 7, 2, null], ["Surabaya", 9, 1, 1_000]]);
  });
});

describe("the store an affiliate promotes", () => {
  it("gives only the asked stores that have a storefront, and a WhatsApp number only when one is published", async () => {
    const [open, silent, closed, unasked] = [await makeStore("kontak-a"), await makeStore("kontak-b"), await makeStore("kontak-c"), await makeStore("kontak-d")];
    for (const s of [open, closed, unasked]) await admin.update(store).set({ whatsapp: "6281234567890" }).where(eq(store.id, s.storeId));
    await raw(sql`update store set status = 'suspended', suspended_at = now() where id = ${closed.storeId}`);
    const found = await publicStoreContacts(platform, [open.storeId, silent.storeId, closed.storeId]);
    expect(found.sort((a, b) => a.storeId - b.storeId)).toEqual([{ storeId: open.storeId, slug: "kontak-a", whatsapp: "6281234567890" }, { storeId: silent.storeId, slug: "kontak-b", whatsapp: null }]);
    expect(await publicStoreContacts(platform, [])).toEqual([]);
  });
});
