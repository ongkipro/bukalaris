import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { FakeProviderCheck, setProviderCheckTransport } from "../src/payments/provider-accounts.ts";
import { auditLog, membership, orderLineCost, product, variantCost } from "../src/schema.ts";
import { addVariant, addVariants, createProduct, getProduct, listCatalogHistory, productPage } from "../src/seller/commerce/catalog.ts";
import { placeChatOrder } from "../src/seller/commerce/chat-order.ts";
import { placeOrder } from "../src/seller/commerce/checkout.ts";
import { saveVariantCosts, variantCosts } from "../src/seller/commerce/cost.ts";
import { incomeLines, marginLines, orderIncome, sellerIncome, sellerIncomeCsv } from "../src/seller/commerce/income.ts";
import { getOrder, inventoryPage, listOrders, recordSellerRefund, transitionOrder } from "../src/seller/commerce/orders.ts";
import { saveProduct } from "../src/seller/commerce/product-form.ts";
import { feedItems } from "../src/storefront/feeds.ts";
import { getCart, getPublishedProduct, setCartLine } from "../src/storefront/storefront.ts";
import { deliver } from "./deliver.ts";
import { admin, buyer, db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { withoutGuard } from "./t37-fixtures.ts";
import { codOrder, ownStore, type Own } from "./w3-own-store.ts";

// T-191, cost lane: what a variant costs is the owner's figure, it is frozen with the sale, and the margin is only claimed where every cost is known.

type Store = Awaited<ReturnType<typeof makeStore>>;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { name?: string; code?: string }) => e.code ?? e.name ?? String(e));
const staffOf = async (s: Store) => {
  const userId = await makeUser("staf");
  await platform.insert(membership).values({ storeId: s.storeId, userId, role: "staff" });
  return seller(userId, s.storeId);
};
const setCost = (s: Store, cost: string, variantId = s.variantId) => saveVariantCosts(s.owner, s.productId, [{ variantId, cost }]);
const stored = () => admin.select().from(variantCost);
const frozen = async (orderId: number) => (await admin.select().from(orderLineCost).where(eq(orderLineCost.orderId, orderId)).orderBy(orderLineCost.variantId)).map((r) => [r.storeId, r.variantId, r.unitCostIdr]);
const markReal = (...ids: number[]) => withoutGuard(`"order"`, "order_test_marker_guard", async () => { for (const id of ids) await admin.execute(sql`update "order" set test_order = false where id = ${id}`); });
const fields = { title: "Kaos baru", description: "", kind: "physical", slug: "" };
const parse = (csv: string) => csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!));
let phones = 0;
const { paymentChannel: _online, ...details } = buyer();
const phone = () => `0818${String(++phones).padStart(8, "0")}`;
const chat = (items: { variantId: number; quantity: number }[]) => ({ ...details, idempotencyKey: randomUUID(), buyerPhone: phone(), items });
async function checkout(s: Store, items: { variantId: number; quantity: number }[]) {
  let cartId: string | undefined;
  for (const i of items) cartId = await setCartLine(s.sf, cartId, i, "add");
  return (await placeOrder(db, cartId, buyer({ buyerPhone: phone() }))).orderId;
}
async function delivered(s: Own) {
  const id = await codOrder(s);
  for (const step of ["confirm", "process"] as const) await transitionOrder(s.owner, id, step);
  await transitionOrder(s.owner, id, "ship", { trackingNumber: `T191-${id}` });
  await deliver(s.storeId, id);
  return id;
}

beforeEach(() => { setProviderCheckTransport(new FakeProviderCheck()); });
afterEach(() => { setProviderCheckTransport(null); });

describe("T-191 the cost of a variant", () => {
  it("staff can neither read nor write it on any path, and a refused save leaves nothing behind", async () => {
    const s = await makeStore("modal-a");
    await setCost(s, "43217");
    const staff = await staffOf(s);
    expect(await code(variantCosts(staff, s.productId))).toBe("forbidden");
    expect(await code(saveVariantCosts(staff, s.productId, [{ variantId: s.variantId, cost: "1" }]))).toBe("forbidden");
    expect(await code(saveVariantCosts(staff, s.productId, [{ variantId: s.variantId, cost: "bukan angka" }]))).toBe("forbidden"); // before anything is read
    expect(await code(saveProduct(staff, s.productId, { product: fields, costs: [{ variantId: s.variantId, cost: "1" }] }))).toBe("forbidden");
    expect((await platform.select().from(product).where(eq(product.id, s.productId)))[0]!.title).toBe("Kaos modal-a");
    expect(await code(addVariant(staff, s.productId, { title: "L", price: 1000, stock: 1, weightGrams: 100 }, "1"))).toBe("forbidden");
    expect(await code(addVariants(staff, s.productId, [{ title: "XL", size: "XL", price: 1000, stock: 1, weightGrams: 100 }], "1"))).toBe("forbidden");
    expect((await getProduct(staff, s.productId))!.variants).toHaveLength(1);
    await saveProduct(staff, s.productId, { product: fields }); // their own form still saves
    expect((await stored()).map((r) => r.costIdr)).toEqual([43_217]);
  });

  it("no cost or margin is in what staff, the shop, the feed or the audit log get", async () => {
    const s = await makeStore("modal-a");
    await setCost(s, "43217");
    const staff = await staffOf(s);
    const orderId = await checkout(s, [{ variantId: s.variantId, quantity: 1 }]);
    expect(await frozen(orderId)).toEqual([[s.storeId, s.variantId, 43_217]]);
    const cartId = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
    const slug = (await getProduct(staff, s.productId))!.catalogId;
    const seen = {
      product: await getProduct(staff, s.productId), products: await productPage(staff), history: await listCatalogHistory(staff, s.productId), stock: await inventoryPage(staff),
      order: await getOrder(staff, orderId), orders: await listOrders(staff),
      shop: await getPublishedProduct(s.sf, slug), cart: await getCart(s.sf, cartId), feed: await feedItems(s.sf), audit: await admin.select().from(auditLog),
    };
    expect(seen.shop).not.toBeNull();
    for (const [name, value] of Object.entries(seen)) {
      const text = JSON.stringify(value);
      expect(text, name).not.toMatch(/43217|56783|cost_?idr|margin_?idr/i);
    }
    expect(seen.stock).not.toHaveProperty("value");
    expect(seen.audit.filter((a) => a.action === "catalog.cost.save").map((a) => [a.storeId, a.subjectKind, a.subjectId, a.reason])).toEqual([[s.storeId, "variant", String(s.variantId), null]]);
  });

  it("only these files name the cost tables, so the shop, its API and the feeds cannot", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const named = ["packages/db/src", "apps/web/src"].flatMap((dir) =>
      (readdirSync(root + dir, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx|mts)$/.test(f) && /\b(variantCosts?|orderLineCost|variant_cost|order_line_cost|saveVariantCosts)\b/.test(readFileSync(`${root}${dir}/${f}`, "utf8"))).map((f) => `${dir}/${f}`));
    expect(named.sort()).toEqual([
      "apps/web/src/app/(seller)/seller/products/[id]/page.tsx",
      "packages/db/src/demo/seed-demo.ts",
      "packages/db/src/index.ts",
      "packages/db/src/platform/isolation-registry.ts",
      ...["catalog", "cost", "income", "inventory-export", "orders", "product-form", "schema-notes"].map((f) => `packages/db/src/seller/commerce/${f}.ts`),
    ]);
  });

  it("another store's variant is refused, alone or beside an own one, and its cost is never read", async () => {
    const [a, b] = [await makeStore("modal-a"), await makeStore("modal-b")];
    await setCost(b, "9000");
    expect(await code(setCost(a, "1", b.variantId))).toBe("not_found");
    expect(await code(saveVariantCosts(a.owner, b.productId, [{ variantId: b.variantId, cost: "1" }]))).toBe("not_found");
    expect(await code(saveVariantCosts(a.owner, a.productId, [{ variantId: a.variantId, cost: "1" }, { variantId: b.variantId, cost: "1" }]))).toBe("not_found");
    expect(await variantCosts(a.owner, b.productId)).toEqual(new Map());
    expect((await stored()).map((r) => [r.storeId, r.costIdr])).toEqual([[b.storeId, 9_000]]);
  });

  it("empty is not filled in and Rp 0 is a cost; only a change is written and audited; read-only billing reads but does not write", async () => {
    const s = await makeStore("modal-a");
    const audits = async () => (await admin.select().from(auditLog).where(eq(auditLog.action, "catalog.cost.save"))).length;
    const now = async () => (await variantCosts(s.owner, s.productId)).get(s.variantId);
    expect(await now()).toBeUndefined();
    await setCost(s, " 45.000 ");
    expect(await now()).toBe(45_000);
    await setCost(s, "45000");
    expect(await audits()).toBe(1);
    await setCost(s, "0");
    expect(await now()).toBe(0);
    for (const wrong of ["45,5", "1.5", "-1", "sepuluh", "1000000000001", "45.00"]) expect(await code(setCost(s, wrong)), wrong).toBe("ZodError");
    const readOnly = { ...s.owner, billing: { ...s.owner.billing, state: "past_due" as const, writable: false } };
    expect(await code(saveVariantCosts(readOnly, s.productId, [{ variantId: s.variantId, cost: "5" }]))).toBe("billing_read_only");
    expect((await variantCosts(readOnly, s.productId)).get(s.variantId)).toBe(0);
    await setCost(s, "");
    expect(await stored()).toEqual([]);
    expect(await audits()).toBe(3);
  });

  it("goes with the product's one save, all or none, and with new variants", async () => {
    const s = await makeStore("modal-a");
    const title = async () => (await platform.select().from(product).where(eq(product.id, s.productId)))[0]!.title;
    expect(await code(saveProduct(s.owner, s.productId, { product: fields, costs: [{ variantId: s.variantId, cost: "abc" }] }))).toBe("ZodError");
    expect(await title()).toBe("Kaos modal-a");
    // Refused after the costs: they go back too.
    const file = await createProduct(s.owner, { title: "E-Book", kind: "digital", status: "draft", variant: { title: "PDF", price: 50_000, stock: 0 } });
    const [pdf] = (await getProduct(s.owner, file))!.variants;
    expect(await code(saveProduct(s.owner, file, { product: { ...fields, kind: "digital" }, note: "x".repeat(5_001), costs: [{ variantId: pdf!.id, cost: "100" }] }))).not.toBe("ok");
    expect(await stored()).toEqual([]);
    await saveProduct(s.owner, s.productId, { product: fields, costs: [{ variantId: s.variantId, cost: "40000" }] });
    expect(await title()).toBe("Kaos baru");
    const one = await addVariant(s.owner, s.productId, { title: "L", price: 1000, stock: 1, weightGrams: 100 }, "500");
    await addVariants(s.owner, s.productId, ["S", "XL"].map((size) => ({ title: size, size, price: 1000, stock: 1, weightGrams: 100 })), "600");
    await addVariant(s.owner, s.productId, { title: "Kosong", price: 1000, stock: 1, weightGrams: 100 }, "");
    const costs = await variantCosts(s.owner, s.productId);
    expect(costs.get(one)).toBe(500);
    expect([...costs.values()].sort((a, b) => a - b)).toEqual([500, 600, 600, 40_000]);
    expect(await code(addVariant(s.owner, s.productId, { title: "Salah", price: 1000, stock: 1, weightGrams: 100 }, "x"))).toBe("ZodError");
    expect((await getProduct(s.owner, s.productId))!.variants).toHaveLength(5);
  });
});

describe("T-191 the cost at the sale", () => {
  it("checkout and chat order freeze it, a line without a cost gets no row, and a later change leaves old orders alone", async () => {
    const [s, other] = [await makeStore("modal-a"), await makeStore("modal-b")];
    await setCost(other, "1");
    const unknown = await addVariant(s.owner, s.productId, { title: "L", price: 50_000, stock: 9, weightGrams: 500 });
    await setCost(s, "40000");
    const items = [{ variantId: s.variantId, quantity: 2 }, { variantId: unknown, quantity: 1 }];
    const web = await checkout(s, items);
    const byChat = (await placeChatOrder(await staffOf(s), chat(items))).orderId; // staff sell it without ever seeing the cost
    for (const id of [web, byChat]) expect(await frozen(id)).toEqual([[s.storeId, s.variantId, 40_000]]);
    await setCost(s, "70000");
    await setCost(s, "10", unknown);
    for (const id of [web, byChat]) expect(await frozen(id)).toEqual([[s.storeId, s.variantId, 40_000]]);
    expect(await frozen(await checkout(s, items))).toEqual([[s.storeId, s.variantId, 70_000], [s.storeId, unknown, 10]]);
    await setCost(s, "");
    expect(await frozen(web)).toEqual([[s.storeId, s.variantId, 40_000]]);
    // The app role itself cannot write the frozen cost.
    expect(await db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.store_id', ${String(s.storeId)}, true)`); await tx.execute(sql`update order_line_cost set unit_cost_idr = 1`); }).then(() => "ok", () => "refused")).toBe("refused");
  });
});

describe("T-191 margin", () => {
  it("is the net less the cost at the sale, only for a paid order with every cost; the lines, the rows and the CSV of a filter agree", async () => {
    const [s, other] = [await ownStore("modal-a"), await makeStore("modal-b")];
    const without = await delivered(s);
    await setCost(s, "40000");
    const counted = await delivered(s);
    const open = await codOrder(s);
    const cancelled = await codOrder(s);
    await transitionOrder(s.owner, cancelled, "reject", { reason: "Alamat tidak jelas" });
    const returned = await delivered(s);
    await withoutGuard(`"order"`, "order_status_guard", async () => { await withStore(admin, s.storeId, (tx) => tx.execute(sql`update "order" set status = 'returned' where id = ${returned}`)); });
    await markReal(without, counted, open, cancelled, returned);
    await setCost(s, "99000");
    await recordSellerRefund(s.me, counted, { amountIdr: 5_000, refundedOn: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10), method: "bank_transfer", reason: "ongkir lebih" });

    const of = async (id: number) => (await orderIncome(s.owner, id))!;
    const good = await of(counted);
    expect(good.netIdr).toBeGreaterThan(0);
    expect(good).toMatchObject({ costIdr: 40_000, marginIdr: good.netIdr - 40_000, uncostedLines: 0 });
    expect(await of(without)).toMatchObject({ costIdr: null, marginIdr: null, uncostedLines: 1 });
    for (const id of [open, cancelled, returned]) expect(await of(id), String(id)).toMatchObject({ costIdr: null, marginIdr: null, uncostedLines: 0 });
    expect(await orderIncome(other.owner, counted)).toBeNull();

    const { totals, rows } = await sellerIncome(s.owner, { range: "today" });
    expect(totals).toMatchObject({ orders: 5, costedOrders: 1, costIdr: 40_000, marginIdr: good.marginIdr });
    expect(rows.find((r) => r.orderId === counted)).toEqual(good);
    const lines = marginLines(totals);
    expect(lines.map((l) => [l.key, l.orders])).toEqual([["cost", undefined], ["uncounted", 2], ["margin", undefined]]);
    const from = incomeLines(totals).reduce((n, l) => n + l.idr, 0);
    expect(from + lines.slice(0, -1).reduce((n, l) => n + l.idr, 0)).toBe(lines.at(-1)!.idr);

    const [head, ...csv] = parse((await sellerIncomeCsv(s.owner, "today")).csv);
    const column = (name: string) => csv.map((r) => r[head!.indexOf(name)]!);
    expect(column("cost_idr").filter(Boolean)).toEqual(["40000"]);
    expect(column("margin_idr").filter(Boolean)).toEqual([String(good.marginIdr)]);

    // Another filter: its own margin, or none at all.
    const unpaid = await sellerIncome(s.owner, { range: "today", state: "open" });
    expect(unpaid.totals).toMatchObject({ orders: 1, costedOrders: 0, costIdr: 0, marginIdr: 0 });
    expect(marginLines(unpaid.totals)).toEqual([]);
    const one = await sellerIncome(s.owner, { range: "today", q: `#${counted}` });
    expect(marginLines(one.totals)).toEqual([{ key: "cost", idr: -40_000 }, { key: "margin", idr: good.marginIdr }]);
  });

  it("one line without a cost takes the whole order out; quantities count", async () => {
    const s = await makeStore("modal-a", { stock: 50 });
    const second = await addVariant(s.owner, s.productId, { title: "L", price: 50_000, stock: 20, weightGrams: 500 });
    await setCost(s, "40000");
    const items = [{ variantId: s.variantId, quantity: 3 }, { variantId: second, quantity: 2 }];
    const half = await checkout(s, items);
    await setCost(s, "10000", second);
    const whole = await checkout(s, items);
    for (const id of [half, whole]) {
      await transitionOrder(s.owner, id, "confirm");
      await transitionOrder(s.owner, id, "process");
      await transitionOrder(s.owner, id, "ship", { trackingNumber: `T191-${id}` });
      await deliver(s.storeId, id);
    }
    await markReal(half, whole);
    expect(await orderIncome(s.owner, half)).toMatchObject({ costIdr: null, marginIdr: null, uncostedLines: 1 });
    expect(await orderIncome(s.owner, whole)).toMatchObject({ costIdr: 140_000, uncostedLines: 0 });
  });
});

describe("T-191 stock value", () => {
  it("follows the filter of the list, names what has no cost, and stays in the store", async () => {
    const [s, other] = [await makeStore("modal-a", { stock: 10 }), await makeStore("modal-b", { stock: 7 })];
    await setCost(other, "1000");
    const low = await addVariant(s.owner, s.productId, { title: "Tipis", price: 50_000, stock: 2, weightGrams: 500 });
    await addVariant(s.owner, s.productId, { title: "Habis", price: 50_000, stock: 0, weightGrams: 500 });
    await addVariant(s.owner, s.productId, { title: "Tanpa", price: 50_000, stock: 9, weightGrams: 500 });
    await setCost(s, "40000");
    await setCost(s, "10000", low);
    expect((await inventoryPage(s.owner)).value).toEqual({ idr: 420_000, known: 2, missing: 1 });
    expect((await inventoryPage(s.owner, { level: "low" })).value).toEqual({ idr: 20_000, known: 1, missing: 0 });
    expect((await inventoryPage(s.owner, { q: "Tanpa" })).value).toEqual({ idr: 0, known: 0, missing: 1 });
  });
});
