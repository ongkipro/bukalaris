import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../src/billing/period.ts";
import { phoneLookupKey } from "../src/buyer/normalize.ts";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer } from "../src/payments/bank-transfer.ts";
import { FakeProviderCheck, saveProviderKey, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { FAKE_AREAS, fakeProviders } from "../src/payments/providers.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { membership, order } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import {
  CUSTOMER_ORDERS_LIMIT,
  CUSTOMER_SEGMENT_INFO,
  CUSTOMER_SEGMENTS,
  CUSTOMERS_PAGE_SIZE,
  customerCounts,
  customerPhoneKeySql,
  getCustomer,
  listCustomers,
} from "../src/seller/commerce/customers.ts";
import { collectedIn, periodRange, startOfJakartaDay } from "../src/seller/commerce/dashboard.ts";
import { applyProviderTransition, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { REDACTED, redactOrders } from "../src/seller/commerce/privacy.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, DESTINATION, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { sessionOf, withoutGuard } from "./t37-fixtures.ts";

// T-166: store-scoped customer read service (grouped by canonical phone key, no new table).

type Store = Awaited<ReturnType<typeof makeStore>>;
type OwnStore = Store & { me: SellerScope };

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const wibDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const at = (orderId: number, when: Date) => platform.update(order).set({ createdAt: when }).where(eq(order.id, orderId));
const markReal = (ids: number[]) =>
  withoutGuard(`"order"`, "order_test_marker_guard", async () => {
    for (const id of ids) await admin.execute(sql`update "order" set test_order = false where id = ${id}`);
  });

async function placeFor(s: Store, over: Record<string, unknown> = {}, createdAt?: Date) {
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  const { orderId } = await placeOrder(db, cartId, buyer(over), fakeProviders);
  if (createdAt) await at(orderId, createdAt);
  return orderId;
}

async function completeCod(s: Store, orderId: number) {
  await transitionOrder(s.owner, orderId, "confirm");
  await transitionOrder(s.owner, orderId, "process");
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `RESI-${orderId}` });
  await deliver(s.storeId, orderId);
}

async function returnCod(s: Store, orderId: number) {
  await transitionOrder(s.owner, orderId, "confirm");
  await transitionOrder(s.owner, orderId, "process");
  await transitionOrder(s.owner, orderId, "ship", { trackingNumber: `RTS-${orderId}` });
  await withStore(platform, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, orderId, "returned", { source: "provider", note: "RTS uji" }));
}

async function ownStore(slug: string): Promise<OwnStore> {
  const s = await makeStore(slug, { stock: 200 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey: `CANARY-T166-${slug}-0123456789abcdef`, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  await addBankAccount(me, { bankCode: "BCA", accountNumber: "1234567890", holderName: "Budi Pemilik", proofId: await issueSellerStepUp(me, BANK_ACCOUNT_STEP_UP) });
  return { ...s, me };
}

async function submitOwn(s: OwnStore, over: Record<string, unknown> = {}) {
  const area = (over.destinationAreaId as string | undefined) ?? DESTINATION.destinationAreaId;
  const quote = await shippingOptions(s.sf, area, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cartId, buyer({ shippingQuote: formatShippingQuote(quote.options), ...over }), fakeProviders)).orderId;
}

beforeEach(() => setProviderCheckTransport(new FakeProviderCheck()));
afterEach(() => setProviderCheckTransport(null));

describe("T-166 phone canonicalization parity", () => {
  it("customerPhoneKeySql agrees with phoneLookupKey across all accepted spellings and rejected inputs", async () => {
    const samples = [
      "081234567890",
      "6281234567890",
      "+6281234567890",
      "+62 812 3456 7890",
      "+62-812-3456-7890",
      "+62 (812) 3456-7890",
      "0812-3456-7890",
      "0812.3456.7890",
      "(0812) 3456 7890",
      "  081234567890  ",
      "\t0812 3456 7890\t",
      "0062 812 3456 7890",
      "006281234567890",
      "62081234567890",
      "+62 0812 3456 7890",
      "021 5551 2345",
      "+1 415 555 2671",
      "81234567890",
      REDACTED,
      "",
      "   ",
      "12345",
      "0812abc3456",
      "+0812 3456 7890",
      "0000000000",
      "0812/3456/7890",
    ];
    for (const raw of samples) {
      const [row] = (await admin.execute(sql`select ${customerPhoneKeySql(sql`${raw}::text`)} as k`)) as unknown as [{ k: string | null }];
      expect(row!.k, `raw=${JSON.stringify(raw)}`).toBe(phoneLookupKey(raw));
    }
  });
});

describe("T-166 customers grouping, money, segments, search, sort, and detail", () => {
  it("groups phone spellings under first order id, takes contact from newest order, reconciles paidIdr with collectedIn minus refunds, and rejects non-first order ids", async () => {
    const s = await ownStore("t166-group");
    const now = new Date();
    const today = startOfJakartaDay(now);
    const t1 = new Date(today.getTime() + 60_000);
    const t2 = new Date(today.getTime() + 120_000);
    const t3 = new Date(today.getTime() + 180_000);
    const surabaya = FAKE_AREAS[3]!;
    await searchDestinationAreas("gubeng", undefined, s.sf);

    const o1 = await submitOwn(s, { buyerName: "Siti Lama", buyerPhone: "081234567890", buyerEmail: "lama@example.com", paymentMethod: "cod" });
    await at(o1, t1);
    await completeCod(s, o1);

    const o2 = await submitOwn(s, {
      buyerName: "Siti Tengah",
      buyerPhone: "+6281234567890",
      buyerEmail: "tengah@example.com",
      paymentMethod: "bank_transfer",
      destinationAreaId: surabaya.id,
      destinationAreaLabel: surabaya.label,
    });
    await at(o2, t2);
    await confirmBankTransfer(s.me, { orderId: o2, reason: "mutasi BCA cocok" });

    // Third order is unpaid COD (does not add to paidIdr), newest contact wins.
    const o3 = await submitOwn(s, {
      buyerName: "Siti Baru",
      buyerPhone: "62081234567890",
      buyerEmail: "baru@example.com",
      paymentMethod: "cod",
    });
    await at(o3, t3);

    // Sandbox test order for the same buyer phone must never appear or change counts/totals.
    const testOnly = await submitOwn(s, { buyerName: "Siti Uji", buyerPhone: "081234567890", paymentMethod: "bank_transfer" });
    await confirmBankTransfer(s.me, { orderId: testOnly, reason: "mutasi uji" });

    await markReal([o1, o2, o3]);

    // Record a seller refund on o2; paidIdr must subtract it.
    await recordSellerRefund(s.me, o2, { amountIdr: 15_000, refundedOn: wibDay(now), method: "bank_transfer", reason: "barang kurang satu" });

    const collected = await withStore(platform, s.storeId, (tx) => collectedIn(tx, s.storeId, periodRange("today", now)));
    const expectedPaidIdr = collected.totalIdr - collected.refundedIdr;

    const list = await listCustomers(s.me, {}, now);
    expect(list.total).toBe(1);
    expect(list.customers).toHaveLength(1);
    const c = list.customers[0]!;
    expect(c).toMatchObject({
      id: o1,
      name: "Siti Baru",
      phone: "62081234567890",
      email: "baru@example.com",
      area: DESTINATION.destinationAreaLabel,
      orders: 3,
      completed: 1,
      returned: 0,
      cancelled: 0,
      paidIdr: expectedPaidIdr,
    });
    expect(c.firstOrderAt.getTime()).toBe(t1.getTime());
    expect(c.lastOrderAt.getTime()).toBe(t3.getTime());

    // Customer detail: accessible only by first order id.
    const detail = await getCustomer(s.me, o1, now);
    expect(detail).not.toBeNull();
    expect(detail!.customer).toEqual(c);
    expect(detail!.orders.map((x) => x.id)).toEqual([o3, o2, o1]);
    expect(detail!.areas).toEqual([DESTINATION.destinationAreaLabel, surabaya.label]);

    expect(await getCustomer(s.me, o2, now)).toBeNull();
    expect(await getCustomer(s.me, o3, now)).toBeNull();
    expect(await getCustomer(s.me, testOnly, now)).toBeNull();
    expect(await getCustomer(s.me, 999_999, now)).toBeNull();
    expect(await getCustomer(s.me, 0, now)).toBeNull();
  });

  it("computes segments, WIB midnight boundaries for new/dormant, risky recovery, and counts in one query", async () => {
    const s = await makeStore("t166-seg", { stock: 100 });
    const now = new Date("2026-10-31T03:00:00Z"); // 2026-10-31 10:00 WIB
    const todayWib = startOfJakartaDay(now);
    const newBoundary = periodRange("30d", now).from; // 2026-10-02 00:00 WIB
    const dormantBoundary = new Date(todayWib.getTime() - 60 * DAY_MS); // 2026-09-01 00:00 WIB

    expect(CUSTOMER_SEGMENTS).toEqual(["new", "repeat", "risky", "dormant"]);
    for (const seg of CUSTOMER_SEGMENTS) {
      expect(CUSTOMER_SEGMENT_INFO[seg].label.length).toBeGreaterThan(0);
      expect(CUSTOMER_SEGMENT_INFO[seg].description.endsWith(".")).toBe(true);
    }

    // 1. Just at 00:00 WIB of the 30d boundary -> `new`.
    const newAtMidnight = await placeFor(s, { buyerName: "Baru Pas", buyerPhone: "081100000001" }, newBoundary);
    // 2. 1 ms before 00:00 WIB of the 30d boundary -> NOT `new`, NOT `dormant`.
    const justBeforeNew = await placeFor(s, { buyerName: "Bukan Baru", buyerPhone: "081100000002" }, new Date(newBoundary.getTime() - 1));
    // 3. Repeat + dormant: 2 completed orders, last one 1 ms before the 60d WIB midnight boundary.
    const repDorm1 = await placeFor(s, { buyerName: "Lama Setia", buyerPhone: "081100000003" }, new Date(dormantBoundary.getTime() - 10 * DAY_MS));
    await completeCod(s, repDorm1);
    const repDorm2 = await placeFor(s, { buyerName: "Lama Setia", buyerPhone: "081100000003" }, new Date(dormantBoundary.getTime() - 1));
    await completeCod(s, repDorm2);
    // 4. Not dormant: last order right at 00:00 WIB 60 days ago.
    const notDormant = await placeFor(s, { buyerName: "Pas 60 Hari", buyerPhone: "081100000004" }, dormantBoundary);
    // 5. Risky + new: 1 cancelled COD order today.
    const riskyNew = await placeFor(s, { buyerName: "Batal COD", buyerPhone: "081100000005" }, todayWib);
    await transitionOrder(s.owner, riskyNew, "reject", { reason: "pembeli tidak angkat telepon" });
    // 6. Recovered from risky: cancelled COD then later completed order -> NOT risky.
    const rec1 = await placeFor(s, { buyerName: "Pulih COD", buyerPhone: "081100000006" }, new Date(todayWib.getTime() - 5 * DAY_MS));
    await transitionOrder(s.owner, rec1, "reject", { reason: "pembeli minta tunda" });
    const rec2 = await placeFor(s, { buyerName: "Pulih COD", buyerPhone: "081100000006" }, new Date(todayWib.getTime() - 2 * DAY_MS));
    await completeCod(s, rec2);
    // 7. Risky after completed: completed first, then returned later -> risky.
    const rts1 = await placeFor(s, { buyerName: "Retur Akhir", buyerPhone: "081100000007" }, new Date(todayWib.getTime() - 6 * DAY_MS));
    await completeCod(s, rts1);
    const rts2 = await placeFor(s, { buyerName: "Retur Akhir", buyerPhone: "081100000007" }, new Date(todayWib.getTime() - 1 * DAY_MS));
    await returnCod(s, rts2);
    // 8. Cancelled prepaid order is NOT risky (only returned or cancelled COD).
    const prepaidCancel = await placeFor(s, { buyerName: "Batal Transfer", buyerPhone: "081100000008", paymentMethod: "manual_transfer" }, todayWib);
    await transitionOrder(s.owner, prepaidCancel, "cancel", { reason: "pembeli ganti kurir" });

    const byId = new Map((await listCustomers(s.owner, {}, now)).customers.map((c) => [c.id, c]));
    expect(byId.get(newAtMidnight)!.segments).toEqual(["new"]);
    expect(byId.get(justBeforeNew)!.segments).toEqual([]);
    expect(byId.get(repDorm1)!.segments).toEqual(["repeat", "dormant"]);
    expect(byId.get(notDormant)!.segments).toEqual([]);
    expect(byId.get(riskyNew)!.segments).toEqual(["new", "risky"]);
    expect(byId.get(rec1)!.segments).toEqual([]);
    expect(byId.get(rts1)!.segments).toEqual(["risky"]);
    expect(byId.get(prepaidCancel)!.segments).toEqual(["new"]);

    const counts = await customerCounts(s.owner, now);
    expect(counts).toEqual({ all: 8, new: 3, repeat: 1, risky: 2, dormant: 1 });
    for (const seg of CUSTOMER_SEGMENTS) {
      const filtered = await listCustomers(s.owner, { segment: seg }, now);
      expect(filtered.total, seg).toBe(counts[seg]);
      expect(filtered.customers.every((c) => c.segments.includes(seg)), seg).toBe(true);
    }
  });

  it("excludes erased buyers (REDACTED) and test orders, supports search in any phone spelling, sorting, pagination (25), and 50-order detail cap", async () => {
    const s = await makeStore("t166-search", { price: 50_000, stock: 200 });
    const now = new Date();
    const base = startOfJakartaDay(now).getTime();

    // Erased buyer: completed then redacted -> must vanish completely.
    const erased = await placeFor(s, { buyerName: "Dihapus Nanti", buyerPhone: "081999999999", buyerEmail: "hapus@example.com" }, new Date(base + 1_000));
    await completeCod(s, erased);
    await redactOrders(s.owner, { orderIds: [erased] });

    // Customer Alpha: 3 orders with 3 spellings of the same number, 1 paid.
    const alpha1 = await placeFor(s, { buyerName: "Andi_100%", buyerPhone: "08120000001", buyerEmail: "andi@example.com" }, new Date(base + 2_000));
    await completeCod(s, alpha1);
    await placeFor(s, { buyerName: "Andi_100%", buyerPhone: "+628120000001", buyerEmail: "andi@example.com" }, new Date(base + 3_000));
    await placeFor(s, { buyerName: "Andi_100%", buyerPhone: "00628120000001", buyerEmail: "andi@example.com" }, new Date(base + 4_000));

    // Customer Beta: 2 completed orders (highest paidIdr), newest order; name tests LIKE escaping against "Andi_100%".
    const beta1 = await placeFor(s, { buyerName: "AndiX1000 Budi", buyerPhone: "08120000002", buyerEmail: "budi.kaya@example.com" }, new Date(base + 5_000));
    await completeCod(s, beta1);
    const beta2 = await placeFor(s, { buyerName: "AndiX1000 Budi", buyerPhone: "08120000002", buyerEmail: "budi.kaya@example.com" }, new Date(base + 6_000));
    await completeCod(s, beta2);

    // Search by name (with LIKE metacharacters escaped), email, full phone in other spelling, and partial digits.
    expect((await listCustomers(s.owner, { q: "Andi_100%" }, now)).customers.map((c) => c.id)).toEqual([alpha1]);
    expect((await listCustomers(s.owner, { q: "budi.kaya@example.com" }, now)).customers.map((c) => c.id)).toEqual([beta1]);
    expect((await listCustomers(s.owner, { q: "+62 812-0000-001" }, now)).customers.map((c) => c.id)).toEqual([alpha1]);
    expect((await listCustomers(s.owner, { q: "0812000000" }, now)).total).toBe(2);
    expect((await listCustomers(s.owner, { q: "hapus@example.com" }, now)).total).toBe(0);
    expect(await getCustomer(s.owner, erased, now)).toBeNull();

    // Sort: recent (beta), orders (alpha), paid (beta).
    expect((await listCustomers(s.owner, { sort: "recent" }, now)).customers.map((c) => c.id)).toEqual([beta1, alpha1]);
    expect((await listCustomers(s.owner, { sort: "orders" }, now)).customers.map((c) => c.id)).toEqual([alpha1, beta1]);
    expect((await listCustomers(s.owner, { sort: "paid" }, now)).customers.map((c) => c.id)).toEqual([beta1, alpha1]);
    // What is still open: Alpha has two unpaid orders, Beta none; smallest first turns every sort around.
    const alpha = (await getCustomer(s.owner, alpha1, now))!;
    expect(alpha.customer.openIdr).toBe(alpha.orders.filter((o) => !o.paidAt).reduce((n, o) => n + o.billIdr, 0));
    expect(alpha.customer.openIdr).toBeGreaterThan(0);
    expect(alpha.orders.map((o) => [o.item, o.moreItems])).toEqual([["Kaos t166-search", 0], ["Kaos t166-search", 0], ["Kaos t166-search", 0]]);
    expect((await getCustomer(s.owner, beta1, now))!.customer.openIdr).toBe(0);
    expect((await listCustomers(s.owner, { sort: "open" }, now)).customers.map((c) => c.id)).toEqual([alpha1, beta1]);
    expect((await listCustomers(s.owner, { sort: "open", dir: "asc" }, now)).customers.map((c) => c.id)).toEqual([beta1, alpha1]);
    expect((await listCustomers(s.owner, { dir: "asc" }, now)).customers.map((c) => c.id)).toEqual([alpha1, beta1]);

    // Pagination: add 24 more distinct customers -> 26 total (page 1 = 25, page 2 = 1, page 3 = 0).
    for (let i = 3; i <= 26; i++) {
      await placeFor(s, { buyerName: `Pelanggan ${i}`, buyerPhone: `0813${String(i).padStart(8, "0")}` }, new Date(base + (i + 10) * 1_000));
    }
    const p1 = await listCustomers(s.owner, { page: 1 }, now);
    const p2 = await listCustomers(s.owner, { page: 2 }, now);
    const p3 = await listCustomers(s.owner, { page: 3 }, now);
    expect([p1.customers.length, p1.total, p1.pageSize, p1.totalPages]).toEqual([CUSTOMERS_PAGE_SIZE, 26, 25, 2]);
    expect([p2.customers.length, p2.total]).toEqual([1, 26]);
    expect([p3.customers.length, p3.total]).toEqual([0, 26]);

    // Detail orders cap: insert 52 orders for one customer -> detail returns 50, customer.orders = 52.
    let firstHeavy = 0;
    for (let i = 0; i < 52; i++) {
      if (i % 5 === 0) await admin.execute(sql`truncate rate_limit`); // per-phone checkout rate limit is not under test here
      const id = await placeFor(s, { buyerName: "Borong Banyak", buyerPhone: "081888888888" }, new Date(base + (100 + i) * 1_000));
      if (i === 0) firstHeavy = id;
    }
    const heavy = await getCustomer(s.owner, firstHeavy, now);
    expect(heavy!.customer.orders).toBe(52);
    expect(heavy!.orders).toHaveLength(CUSTOMER_ORDERS_LIMIT);
  });

  it("enforces two-store isolation (RLS and explicit store filter), staff/owner capability, and handles an empty store", async () => {
    const a = await makeStore("t166-iso-a");
    const b = await makeStore("t166-iso-b");

    // Empty store A.
    expect(await listCustomers(a.owner)).toEqual({ customers: [], total: 0, page: 1, pageSize: 25, totalPages: 0 });
    expect(await customerCounts(a.owner)).toEqual({ all: 0, new: 0, repeat: 0, risky: 0, dormant: 0 });

    const orderB = await placeFor(b, { buyerName: "Pembeli Toko B", buyerPhone: "081777777777" });

    // Store A sees nothing under RLS (`db`) AND nothing when RLS is bypassed (`platform`).
    expect((await listCustomers(a.owner)).total).toBe(0);
    expect((await customerCounts(a.owner)).all).toBe(0);
    expect(await getCustomer(a.owner, orderB)).toBeNull();
    expect((await listCustomers({ ...a.owner, exec: platform })).total).toBe(0);
    expect((await customerCounts({ ...a.owner, exec: platform })).all).toBe(0);
    expect(await getCustomer({ ...a.owner, exec: platform }, orderB)).toBeNull();

    // Staff has `orders.read` (including while billing is read-only).
    const staffId = await makeUser("t166-staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    const staffB = await seller(staffId, b.storeId);
    expect((await listCustomers(staffB)).total).toBe(1);
    expect((await customerCounts({ ...staffB, billing: { ...staffB.billing, writable: false } })).all).toBe(1);
    expect((await getCustomer(staffB, orderB))?.customer.id).toBe(orderB);

    // Role without `orders.read` is rejected before touching the database.
    const denied = { ...b.owner, role: "viewer" as never };
    expect(await code(listCustomers(denied))).toBe("forbidden");
    expect(await code(customerCounts(denied))).toBe("forbidden");
    expect(await code(getCustomer(denied, orderB))).toBe("forbidden");
  });
});
