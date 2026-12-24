import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { auditLog, cart, membership, order, storeStepUpProof } from "../src/schema.ts";
import { CUSTOMERS_CSV_COLUMNS, CUSTOMERS_CSV_MAX_ROWS, customersCsv, customersExportStepUp } from "../src/seller/commerce/customers-export.ts";
import { listCustomers, type CustomerRow } from "../src/seller/commerce/customers.ts";
import { redactOrders } from "../src/seller/commerce/privacy.ts";
import { admin, DESTINATION, makeStore, makeUser, seller } from "./helpers.ts";
import { place, sessionOf } from "./t37-fixtures.ts";

// T-196: the store owner downloads the customer list with phone numbers, with a fresh second factor and an audit entry.

type Store = Awaited<ReturnType<typeof makeStore>>;
const refusal = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? String(e));
const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replaceAll('""', '"')));
const table = (csv: string) => { const [head, ...rows] = parse(csv); return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!]))); };
const wib = (d: Date) => `${new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 19)}+07:00`;
const audits = (s: Store) => admin.select().from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.action, "customer.export"))).orderBy(auditLog.id);
const consumed = async (id: string) => (await admin.select({ at: storeStepUpProof.consumedAt }).from(storeStepUpProof).where(eq(storeStepUpProof.id, id)))[0]!.at !== null;

type Row = { name: string; phone: string; status?: "completed" | "cancelled" | "returned" | "placed"; paid?: boolean; at?: Date };
async function orders(s: Store, rows: Row[]) {
  const ids: number[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const carts = await admin.insert(cart).values(part.map(() => ({ storeId: s.storeId }))).returning({ id: cart.id });
    const made = await admin.insert(order).values(part.map((r, j) => ({
      storeId: s.storeId, cartId: carts[j]!.id, idempotencyKey: randomUUID(), requestHash: `t196-${i + j}`, status: r.status ?? ("completed" as const), paymentMethod: "manual_transfer" as const,
      paidAt: r.paid === false ? null : new Date(), buyerName: r.name, buyerPhone: r.phone, buyerEmail: `p${i + j}@example.invalid`,
      hasPhysical: false, hasDigital: true, subtotal: 50_000, shippingFee: 0, goodsDiscount: 0, shippingDiscount: 0, total: 50_000, testOrder: false, ...(r.at && { createdAt: r.at }),
    }))).returning({ id: order.id });
    ids.push(...made.map((o) => o.id));
  }
  return ids;
}
const own = async (s: Store): Promise<SellerScope> => bindSession(s.owner, await sessionOf(s.ownerId));
const proof = (me: SellerScope) => issueSellerStepUp(me, customersExportStepUp(me));
const asRow = (c: CustomerRow) => ({
  name: c.name, phone: c.phone, email: c.email ?? "", area: c.area ?? "", orders: String(c.orders), completed: String(c.completed), returned: String(c.returned), cancelled: String(c.cancelled),
  paid_idr: String(c.paidIdr), open_idr: String(c.openIdr), first_order_at_wib: wib(c.firstOrderAt), last_order_at_wib: wib(c.lastOrderAt),
});

describe("T-196 customers as CSV", () => {
  it("holds the rows of the list in its order for every search, segment and sorting; no other store, erased buyer, address or id; audited without the typed search", async () => {
    const s = await makeStore("t196-rows");
    const day = (n: number) => new Date(Date.now() - n * 86_400_000);
    const [, , , , , erased] = await orders(s, [
      { name: "Siti Lama", phone: "081200000001", at: day(9) },
      { name: "Siti Lama", phone: "6281200000001", at: day(8) },
      { name: "=HYPERLINK(1)", phone: "+6281200000002", at: day(3), status: "placed", paid: false },
      { name: "Rudi", phone: "081200000003", at: day(80), status: "returned", paid: false },
      { name: "Budi", phone: "081200000004", at: day(1), status: "cancelled", paid: false },
      { name: "Rahasia Sekali", phone: "081200000005", at: day(4) },
    ]);
    // A parcel: it has an area and a street address.
    const parcel = await place(s, { buyerName: "Siti Aminah", buyerPhone: "081200000001", shippingAddress: "Jl. Rahasia No. 9 RT 01, Jakarta" });
    await admin.update(order).set({ createdAt: day(2) }).where(eq(order.id, parcel));
    await redactOrders(s.owner, { orderIds: [erased!] });
    const other = await makeStore("t196-other");
    await orders(other, [{ name: "Toko Lain", phone: "081200000009" }]);
    const me = await own(s);

    const all = await customersCsv(me, {}, await proof(me));
    expect(all).toMatchObject({ rows: 4, truncated: false });
    expect(all.csv.startsWith("\uFEFF")).toBe(true);
    expect(all.csv.endsWith("\r\n")).toBe(true);
    expect(parse(all.csv)[0]).toEqual([...CUSTOMERS_CSV_COLUMNS]);
    for (const absent of ["Toko Lain", "081200000009", "Rahasia Sekali", "081200000005", "Jl. Rahasia"]) expect(all.csv).not.toContain(absent);
    const rows = table(all.csv);
    expect(rows.map((r) => r.name)).toEqual(["Budi", "Siti Aminah", "'=HYPERLINK(1)", "Rudi"]);
    expect(rows[1]).toMatchObject({ area: DESTINATION.destinationAreaLabel, phone: "081200000001", orders: "3", completed: "2", paid_idr: "100000" });
    expect(Number(rows[1]!.open_idr)).toBeGreaterThan(0);
    expect(rows[2]).toMatchObject({ phone: "'+6281200000002", paid_idr: "0", open_idr: "50000" });

    const cases = [
      { q: "Siti" }, { q: "0812 0000 0003" }, { q: "tidak ada" }, { segment: "risky" }, { segment: "repeat" }, { segment: "dormant" }, { segment: "new", sort: "open" },
      { sort: "paid" }, { sort: "orders", dir: "asc" }, { sort: "recent", dir: "asc" },
    ] as const;
    for (const filter of cases) {
      const list = (await listCustomers(me, filter)).customers.map(asRow).map((r) => ({ ...r, name: r.name.replace(/^=/, "'="), phone: r.phone.replace(/^\+/, "'+") }));
      expect(table((await customersCsv(me, filter, await proof(me))).csv), JSON.stringify(filter)).toEqual(list);
    }

    const log = await audits(s);
    expect(log).toHaveLength(1 + cases.length);
    expect(log[0]).toMatchObject({ reason: "rows:4 semua", accessLevel: "export", outcome: "allowed", actorUserId: s.ownerId, actorCapability: "privacy.manage", subjectKind: "customer" });
    expect(log[1]!.reason).toMatch(/^rows:1 q:sha256-[0-9a-f]{16}$/);
    expect(log[7]!.reason).toMatch(/^rows:\d segment:new sort:open$/);
    expect(JSON.stringify(log)).not.toMatch(/Siti|0812/);
  });

  it("needs the owner and a fresh, unused proof of this session, store and action; a refusal leaves no export behind", async () => {
    const s = await makeStore("t196-proof");
    await orders(s, [{ name: "Siti", phone: "081200000001" }]);
    const me = await own(s);
    const staffId = await makeUser("t196-staff");
    await admin.insert(membership).values({ storeId: s.storeId, userId: staffId, role: "staff" });
    const staff = bindSession(await seller(staffId, s.storeId), await sessionOf(staffId));
    expect(await refusal(proof(staff))).toBe("forbidden");
    const good = await proof(me);
    expect(await refusal(customersCsv(staff, {}, good))).toBe("forbidden");
    // Somebody who is no owner is refused for the role, before any proof is looked at.
    expect(await refusal(customersCsv({ ...me, role: "staff" }, {}, good))).toBe("forbidden");

    expect(await refusal(customersCsv(me, {}, ""))).toBe("reauth_required");
    expect(await refusal(customersCsv(me, {}, randomUUID()))).toBe("reauth_required");
    expect(await refusal(customersCsv(await own(s), {}, good))).toBe("reauth_required"); // another session of the same owner
    const wrongAction = await issueSellerStepUp(me, { action: "integrations.bank_account", subjectId: String(s.storeId) });
    expect(await refusal(customersCsv(me, {}, wrongAction))).toBe("reauth_required");
    const other = await makeStore("t196-proof-b");
    const foreign = await proof(await own(other));
    expect(await refusal(customersCsv(me, {}, foreign))).toBe("reauth_required");
    const stale = await proof(me);
    await admin.execute(sql`alter table store_step_up_proof disable trigger store_step_up_proof_guard`);
    await admin.execute(sql`update store_step_up_proof set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where id = ${stale}`);
    await admin.execute(sql`alter table store_step_up_proof enable trigger store_step_up_proof_guard`);
    expect(await refusal(customersCsv(me, {}, stale))).toBe("reauth_required");
    expect(await refusal(issueSellerStepUp(bindSession(s.owner, await sessionOf(s.ownerId, false)), customersExportStepUp(me)))).toBe("reauth_required"); // no second factor
    expect(await audits(s)).toEqual([]);

    expect((await customersCsv(me, {}, good)).rows).toBe(1);
    expect(await refusal(customersCsv(me, {}, good))).toBe("reauth_required"); // once
    expect(await audits(s)).toHaveLength(1);
  });

  it("a read that fails leaves the proof unused and no audit entry, and the same proof then works", async () => {
    const s = await makeStore("t196-fail");
    await orders(s, [{ name: "Siti", phone: "081200000001" }]);
    const me = await own(s);
    const id = await proof(me);
    expect(await refusal(customersCsv(me, {}, id, new Date(NaN)))).not.toBe("ok");
    expect(await consumed(id)).toBe(false);
    expect(await audits(s)).toEqual([]);
    expect((await customersCsv(me, {}, id)).rows).toBe(1);
    expect(await consumed(id)).toBe(true);
  });

  it("stops at 5,000 customers of the list's order and says so", async () => {
    const s = await makeStore("t196-max");
    const n = CUSTOMERS_CSV_MAX_ROWS + 1;
    const start = Date.now() - n * 1000;
    await orders(s, Array.from({ length: n }, (_, i) => ({ name: `P${i}`, phone: `0819${String(i).padStart(8, "0")}`, at: new Date(start + i * 1000) })));
    const me = await own(s);
    const out = await customersCsv(me, {}, await proof(me));
    expect(out).toMatchObject({ rows: CUSTOMERS_CSV_MAX_ROWS, truncated: true });
    const names = table(out.csv).map((r) => r.name);
    expect(names).toHaveLength(CUSTOMERS_CSV_MAX_ROWS);
    expect(names[0]).toBe(`P${n - 1}`);
    expect(names).not.toContain("P0");
  });
});
