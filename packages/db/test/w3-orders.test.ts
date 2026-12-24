import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { listStores } from "../src/platform/platform.ts";
import { auditLog, cart, membership, order } from "../src/schema.ts";
import { orderIncome, sellerIncome } from "../src/seller/commerce/income.ts";
import { ORDERS_CSV_COLUMNS, ORDERS_CSV_MAX_ROWS, ordersCsv } from "../src/seller/commerce/orders-export.ts";
import { listOrders, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { fakeMengantarBooking, setBookingAdapter } from "../src/shipping/fulfillment.ts";
import { LABEL_LIMIT, labelStep } from "../src/shipping/label.ts";
import { PARCEL_HELP_LIMIT, parcelHelp } from "../src/shipping/parcel-help.ts";
import { fakeSellerMengantar, setSellerMengantarFetch } from "../src/shipping/seller.ts";
import { deliver } from "./deliver.ts";
import { admin, makeOperator, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { booked, codOrder, ownStore, ship } from "./w3-own-store.ts";

// The wave 3 order gaps: C43 (what one order brings), C44 (orders as CSV), C46 (tickets and proof), C47 (labels of several parcels), C22 (stores in the
// console search). Cancelling a booking (C45) has its own file.

const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const markReal = (id: number) => withoutGuard(`"order"`, "order_test_marker_guard", () => admin.execute(sql`update "order" set test_order = false where id = ${id}`).then(() => undefined));
const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replaceAll('""', '"')));
const table = (csv: string) => { const [head, ...rows] = parse(csv); return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!]))); };
const staffOf = async (storeId: number, name: string) => {
  const userId = await makeUser(name);
  await platform.insert(membership).values({ storeId, userId, role: "staff" });
  return seller(userId, storeId);
};

beforeEach(() => { setProviderCheckTransport(new FakeProviderCheck()); });
afterEach(() => {
  setProviderCheckTransport(null);
  setBookingAdapter(null);
  setSellerMengantarFetch(null);
  vi.unstubAllEnvs();
  fakeSellerMengantar.tickets.clear();
  fakeSellerMengantar.proofs.clear();
});

describe("C43: what one order brings", () => {
  it("is the row of the income page, open and delivered; a test order and another store have none; staff are refused", async () => {
    const s = await ownStore("w3-income");
    const id = await codOrder(s);
    expect(await orderIncome(s.owner, id)).toBeNull(); // a sandbox order is a test order
    await markReal(id);
    const same = async () => {
      const mine = await orderIncome(s.owner, id);
      expect(mine).toEqual((await sellerIncome(s.owner, { range: "today" })).rows.find((r) => r.orderId === id));
      return mine!;
    };
    expect(await same()).toMatchObject({ paidAt: null, netIdr: 0 });
    await transitionOrder(s.owner, id, "confirm");
    await transitionOrder(s.owner, id, "process");
    await transitionOrder(s.owner, id, "ship", { trackingNumber: "W3-RESI" });
    await deliver(s.storeId, id);
    await recordSellerRefund(s.me, id, { amountIdr: 5_000, refundedOn: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10), method: "bank_transfer", reason: "ongkir lebih" });
    const paid = await same();
    expect(paid.paidAt).toBeInstanceOf(Date);
    expect(paid.netIdr).toBeGreaterThan(0);
    // The buyer bears the COD fee here, so shipping alone does not lead from the bill to the net (the order page's rows).
    const buyerFee = paid.codFeeIdr - paid.storeFeeIdr;
    expect(buyerFee).toBeGreaterThan(0);
    expect(paid.buyerPaysIdr - paid.storeFeeIdr - paid.refundedIdr - paid.netIdr).toBe(paid.shippingIdr + paid.shippingDiscountIdr + buyerFee);
    expect(await orderIncome((await makeStore("w3-income-b")).owner, id)).toBeNull();
    expect(await refusal(orderIncome(await staffOf(s.storeId, "w3-income-staff"), id))).toBe("forbidden");
  });
});

describe("C44: orders as CSV", () => {
  it("holds the filtered orders of this store, adds up to the buyer's bill, and is audited without the typed search", async () => {
    const s = await ownStore("w3-csv");
    const evil = await codOrder(s, { buyerName: "=HYPERLINK(1)", shippingAddress: 'Jl. "Mawar", No. 5, Jakarta' });
    const erased = await codOrder(s, { buyerName: "Rahasia Sekali" });
    const kept = await codOrder(s, { buyerName: "Siti Aminah" });
    const other = await ownStore("w3-csv-b");
    await codOrder(other, { buyerName: "Toko Lain" });
    await transitionOrder(s.owner, erased, "reject", { reason: "stok habis" });
    await redactOrders(s.owner, { orderIds: [erased] });

    const all = await ordersCsv(s.owner, {});
    expect(all.csv.startsWith("\uFEFF")).toBe(true);
    expect(parse(all.csv)[0]).toEqual([...ORDERS_CSV_COLUMNS]);
    const rows = table(all.csv);
    expect(rows.map((r) => Number(r.order_id))).toEqual([kept, erased, evil]);
    expect(all).toMatchObject({ rows: 3, truncated: false });
    expect(all.csv).not.toContain("Toko Lain");
    expect(all.csv).not.toContain("Rahasia Sekali");
    const row = rows.find((r) => Number(r.order_id) === evil)!;
    expect(row.buyer_name).toBe("'=HYPERLINK(1)");
    expect(row.shipping_address).toBe('Jl. "Mawar", No. 5, Jakarta');
    expect(row.items).toMatch(/ x1$/);
    expect(row.created_at_wib).toMatch(/^\d{4}-\d{2}-\d{2}/);
    for (const r of rows) expect(Number(r.subtotal_idr) - Number(r.goods_discount_idr) + Number(r.shipping_idr) + Number(r.cod_fee_idr) + Number(r.payment_fee_idr)).toBe(Number(r.total_idr));

    // The same narrowing as the list.
    const q = { q: "Siti Aminah", payment: "cod" };
    expect(table((await ordersCsv(s.owner, q)).csv).map((r) => Number(r.order_id))).toEqual((await listOrders(s.owner, q)).orders.map((o) => o.id));
    expect((await ordersCsv(s.owner, { status: ["cancelled"] })).rows).toBe(1);

    const log = await admin.select({ reason: auditLog.reason, level: auditLog.accessLevel, by: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "order.export"))).orderBy(auditLog.id);
    expect(log).toHaveLength(3);
    expect(log[0]).toEqual({ reason: "rows:3 semua", level: "export", by: s.ownerId });
    expect(log[1]!.reason).toMatch(/^rows:1 payment:cod q:sha256-[0-9a-f]{16}$/);
    expect(log[2]!.reason).toBe("rows:1 status:cancelled");
  });

  it("is the owner's alone, and a refusal leaves no export behind", async () => {
    const s = await makeStore("w3-csv-staff");
    expect(await refusal(ordersCsv(await staffOf(s.storeId, "w3-csv-staff-u"), {}))).toBe("forbidden");
    expect(await admin.select().from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "order.export")))).toEqual([]);
  });

  it("stops at the newest 5,000 and says so", async () => {
    const s = await makeStore("w3-csv-max");
    const n = ORDERS_CSV_MAX_ROWS + 1;
    for (let i = 0; i < n; i += 500) {
      const carts = await admin.insert(cart).values(Array.from({ length: Math.min(500, n - i) }, () => ({ storeId: s.storeId }))).returning({ id: cart.id });
      await admin.insert(order).values(carts.map((c, j) => ({
        storeId: s.storeId, cartId: c.id, idempotencyKey: randomUUID(), requestHash: `w3-${i + j}`, status: "completed" as const, paymentMethod: "manual_transfer" as const, paidAt: new Date(), buyerName: `P${i + j}`,
        buyerPhone: `0819${String(i + j).padStart(8, "0")}`, buyerEmail: `p${i + j}@example.invalid`, hasPhysical: false, hasDigital: true, subtotal: 50_000, shippingFee: 0, goodsDiscount: 0, shippingDiscount: 0, total: 50_000, testOrder: false,
      })));
    }
    const out = await ordersCsv(s.owner, {});
    expect(out).toMatchObject({ rows: ORDERS_CSV_MAX_ROWS, truncated: true });
    const names = table(out.csv).map((r) => r.buyer_name);
    expect(names).toContain(`P${n - 1}`);
    expect(names).not.toContain("P0");
  });
});

describe("C46: tickets and proof of delivery", () => {
  it("reads both live, words them, links only https, and stores nothing", async () => {
    const s = await ownStore("w3-help");
    const id = await booked(s);
    const { trackingNumber, providerOrderId } = await ship(id);
    expect(await parcelHelp(s.me, id)).toEqual({ tickets: [], proofs: [], problem: null });
    fakeSellerMengantar.tickets.set(trackingNumber!, [{
      ticketId: "T-1", type: "damaged", category: null, status: "Replied", claimResult: "Checking", claimAmount: 150_000, createdAt: "2026-12-01T01:00:00.000Z", updatedAt: "2026-12-02T01:00:00.000Z",
      messages: [{ from: "EXPEDITION", message: "Foto\nterlampir", attachments: ["https://files.example.test/a.jpg", "javascript:alert(1)", 7], createdAt: "bukan tanggal" }],
    }]);
    fakeSellerMengantar.proofs.set(providerOrderId!, [{ url: "https://files.example.test/p.jpg", video: false, at: "2026-12-02T01:00:00.000Z" }, { url: "http://files.example.test/q.jpg", video: false, at: null }]);
    expect(await parcelHelp(s.me, id)).toEqual({
      tickets: [{ id: "T-1", subject: "Klaim rusak atau hilang", status: "Perlu kamu balas", claim: "Sedang diperiksa", claimAmountIdr: 150_000, updatedAt: new Date("2026-12-02T01:00:00.000Z"), messages: [{ from: "Kurir", text: "Foto terlampir", at: null, files: ["https://files.example.test/a.jpg"] }] }],
      proofs: [{ url: "https://files.example.test/p.jpg", video: false, at: new Date("2026-12-02T01:00:00.000Z") }],
      problem: null,
    });
    expect(JSON.stringify(await ship(id))).not.toContain("files.example.test");
    expect(await refusal(parcelHelp((await makeStore("w3-help-b")).owner, id))).toBe("not_found");
    expect(await refusal(parcelHelp(s.me, await codOrder(s)))).toBe("no_parcel");
    for (let i = 2; i < PARCEL_HELP_LIMIT.limit; i++) await parcelHelp(s.me, id);
    expect(await refusal(parcelHelp(s.me, id))).toBe("rate_limited");
  });

  it("over the real client: reads only, and a part that cannot be read is never shown as empty", async () => {
    const s = await ownStore("w3-help-live");
    const id = await booked(s);
    const { trackingNumber } = await ship(id);
    vi.stubEnv("MENGANTAR_SANDBOX_ORIGIN", "https://sandbox.example.test");
    const sent: string[] = [];
    let tickets: [number, unknown] = [500, { success: false, message: "x" }];
    setSellerMengantarFetch((async (u: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(u)), path = url.pathname.replace(/^\/api\/public\/[^/]+/, "");
      sent.push(`${init?.method ?? "GET"} ${path}`);
      if (path === "/ticket") expect(url.searchParams.get("trackingId")).toBe(trackingNumber);
      const [status, body] = path === "/ticket" ? tickets
        : path === "/ticket/detail" ? [200, { success: true, data: { ticketId: url.searchParams.get("ticketId"), type: "order", category: "StuckProgress", status: "Open", messages: [] } }]
        : [200, { success: true, data: [{ ORDER_ID: "X", history: [{ date: "2026-12-02T01:00:00.000Z", proofUrl: "https://files.example.test/jne.jpg" }], proofHistory: null }] }];
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch);
    const failed = await parcelHelp(s.me, id);
    expect(failed.tickets).toBeNull();
    expect(failed.problem).toContain("belum menjawab");
    expect(failed.proofs).toEqual([{ url: "https://files.example.test/jne.jpg", video: false, at: new Date("2026-12-02T01:00:00.000Z") }]);
    tickets = [403, { success: false, message: "Not allowed" }];
    expect(await parcelHelp(s.me, id)).toMatchObject({ tickets: null, problem: expect.stringContaining("menolak kunci") });
    tickets = [200, { success: true, data: [{ ticketId: "T-9" }], total: 1, nextCursor: "" }];
    expect((await parcelHelp(s.me, id)).tickets).toMatchObject([{ id: "T-9", subject: "Tidak ada pembaruan", status: "Menunggu balasan" }]);
    expect(sent.every((r) => r.startsWith("GET "))).toBe(true);
  });
});

describe("C47: labels of several parcels", () => {
  it("each parcel has its own answer: a file, a named refusal, or a turn that comes later", async () => {
    const s = await ownStore("w3-labels");
    const [a, b] = [await booked(s), await booked(s)];
    const bare = await codOrder(s);
    const step = (id: number, raw: unknown = { format: "thermal-10x15" }) => labelStep(s.me, id, raw, 1);
    const first = await step(a);
    expect(first).toMatchObject({ orderId: a, outcome: "waiting" });
    expect(await step(bare)).toMatchObject({ orderId: bare, outcome: "failed", message: expect.stringContaining("sudah punya resi") });
    // A failure in between does not touch the label asked for before it; a waiting label is only read, and belongs to its own order.
    const generationId = (first as { generationId: string }).generationId;
    expect(await step(b, { generationId })).toMatchObject({ outcome: "failed" });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10_000);
    try {
      expect(await step(a, { generationId })).toMatchObject({ orderId: a, outcome: "ready", url: expect.stringMatching(/^https:/) });
    } finally {
      vi.restoreAllMocks();
    }
    let last;
    for (let i = 0; i < LABEL_LIMIT.limit; i++) last = await step(b);
    expect(last).toMatchObject({ orderId: b, outcome: "later" });
    expect(await refusal(labelStep((await makeStore("w3-labels-b")).owner, a, {}, 1))).toBe("ok"); // answered, as "not found"
    expect(await labelStep((await makeStore("w3-labels-c")).owner, a, {}, 1)).toMatchObject({ outcome: "failed", message: "Pesanan tidak ditemukan." });
  });
});

describe("C22: stores in the console search", () => {
  it("finds a store by name, slug or id, for tenants.read only", async () => {
    const s = await makeStore("w3-cari-toko");
    const op = await makeOperator(["tenants.read"]);
    for (const q of ["w3-cari", String(s.storeId)]) expect((await listStores(op, { q })).stores.map((x) => x.id)).toContain(s.storeId);
    expect(await refusal(listStores(await makeOperator(["logs.read"]), { q: "w3" }))).toBe("forbidden");
  });
});

it("the local fake deletes a new order and keeps one that moved", async () => {
  const input = { orderId: 990_001, storeId: 1, shippingAccountKind: "seller_owned" as const, pickupType: "drop_off" as const, idempotencyKey: "w3", courierCode: "JNE", destinationAreaId: "b1", weightKg: 1, codAmount: 0, goodsValue: 1_000, quantity: 1, parcelContent: "x", buyerName: "S", buyerPhone: "0812", shippingAddress: "Jl. Mawar 1" };
  const { providerOrderId } = await fakeMengantarBooking.createOrder(input);
  const ref = { providerOrderId, courierCode: "JNE" };
  await fakeMengantarBooking.track({ providerOrderId, trackingNumber: null } as never);
  await expect(fakeMengantarBooking.cancelOrder(ref)).rejects.toMatchObject({ providerCode: "ORDER_NOT_DELETED" });
  const { providerOrderId: fresh } = await fakeMengantarBooking.createOrder({ ...input, orderId: 990_002 });
  await expect(fakeMengantarBooking.cancelOrder({ ...ref, providerOrderId: fresh })).resolves.toBeUndefined();
});
