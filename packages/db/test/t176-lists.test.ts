import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { requestApproval } from "../src/ops/capabilities-approvals.ts";
import { APPROVALS_PAGE_SIZE, approvalInbox } from "../src/ops/console-approvals.ts";
import { listCases, moveCase, openCase } from "../src/ops/accounts-governance-cases.ts";
import { DEAD_LETTERS_PAGE_SIZE, deadLetters } from "../src/ops/jobs/observability.ts";
import { job } from "../src/ops/jobs/schema-jobs.ts";
import { pageAt } from "../src/platform/page.ts";
import { listStores, STORES_PAGE_SIZE } from "../src/platform/platform.ts";
import { product, store, variant } from "../src/schema.ts";
import { CATALOG_PAGE_SIZE, productPage } from "../src/seller/commerce/catalog.ts";
import { INVENTORY_PAGE_SIZE, inventoryPage } from "../src/seller/commerce/orders.ts";
import { searchPublishedProducts } from "../src/storefront/content.ts";
import { admin, makeOperator, makeStore, platform } from "./helpers.ts";

// T-176 (D-91): every list is bounded in the database, and its counts, search and pages describe the same rows.

/** `n` products with one variant each, "Barang 001"… ; every third one is sold out, every fifth one is a draft. */
async function stock(storeId: number, n: number) {
  const rows = await admin
    .insert(product)
    .values(Array.from({ length: n }, (_, i) => ({ storeId, title: `Barang ${String(i + 1).padStart(3, "0")}`, slug: `barang-${i + 1}`, status: (i + 1) % 5 === 0 ? ("draft" as const) : ("active" as const) })))
    .returning({ id: product.id });
  await admin.insert(variant).values(rows.map((p, i) => ({ storeId, productId: p.id, title: "U", sku: `SKU-${i + 1}`, price: 10_000, stock: (i + 1) % 3 === 0 ? 0 : 4, weightGrams: 100 })));
}

describe("page arithmetic", () => {
  it("an empty list has one page, and a page outside the list becomes the nearest one", () => {
    expect(pageAt(0, 1, 25)).toEqual({ page: 1, pages: 1, offset: 0 });
    expect(pageAt(25, 2, 25)).toEqual({ page: 1, pages: 1, offset: 0 });
    expect(pageAt(26, 2, 25)).toEqual({ page: 2, pages: 2, offset: 25 });
    expect(pageAt(26, 99, 25)).toEqual({ page: 2, pages: 2, offset: 25 });
    expect(pageAt(26, 0, 25).offset).toBe(0);
  });
});

describe("seller catalogue and stock", () => {
  it("pages hold every product once, newest first, and never another store's", async () => {
    const a = await makeStore("toko-a"); // brings one product of its own
    const b = await makeStore("toko-b");
    await stock(a.storeId, 60);
    await stock(b.storeId, 3);
    const pages = await Promise.all([1, 2, 3].map((page) => productPage(a.owner, { page })));
    expect(pages.map((p) => p.products.length)).toEqual([CATALOG_PAGE_SIZE, CATALOG_PAGE_SIZE, 61 - 2 * CATALOG_PAGE_SIZE]);
    expect(pages[0]).toMatchObject({ total: 61, pages: 3, page: 1 });
    const ids = pages.flatMap((p) => p.products.map((x) => x.id));
    expect(new Set(ids).size).toBe(61);
    expect(ids).toEqual([...ids].sort((x, y) => y - x));
    const own = new Set((await admin.select({ id: product.id }).from(product).where(eq(product.storeId, a.storeId))).map((p) => p.id));
    expect(ids.every((id) => own.has(id))).toBe(true);
    expect((await productPage(a.owner, { page: 99 })).page).toBe(3); // a link kept from a longer list
    expect((await productPage(b.owner)).total).toBe(4);
  });

  it("the tabs count what they show, under the same search; sold out leaves drafts out", async () => {
    const a = await makeStore("toko-a");
    await stock(a.storeId, 30);
    for (const tab of ["active", "draft", "archived", "habis"] as const) {
      const r = await productPage(a.owner, { tab, q: "barang" });
      expect(r.total, tab).toBe(r.counts[tab]);
      expect(r.products.length, tab).toBe(Math.min(r.total, CATALOG_PAGE_SIZE));
    }
    const { counts } = await productPage(a.owner, { q: "barang" });
    expect(counts).toEqual({ all: 30, active: 24, draft: 6, archived: 0, habis: 8 }); // 10 of 30 without stock, two of them drafts
    expect((await productPage(a.owner, { q: "%" })).total).toBe(0); // a wildcard is an ordinary character
    expect((await productPage(a.owner, { q: "SKU-7" })).products.map((p) => p.title)).toEqual(["Barang 007"]);
    expect((await productPage(a.owner, { kind: "digital" })).total).toBe(0);
  });

  it("stock: every variant once by product name, sold out and status narrow the count too", async () => {
    const a = await makeStore("toko-a");
    const b = await makeStore("toko-b");
    await stock(a.storeId, 40);
    await stock(b.storeId, 2);
    const [p1, p2] = await Promise.all([inventoryPage(a.owner, { q: "barang" }), inventoryPage(a.owner, { q: "barang", page: 2 })]);
    expect([...p1.rows, ...p2.rows].map((r) => r.productTitle)).toEqual(Array.from({ length: 40 }, (_, i) => `Barang ${String(i + 1).padStart(3, "0")}`));
    expect(p1.rows).toHaveLength(INVENTORY_PAGE_SIZE);
    expect(p1.counts).toMatchObject({ all: 40, soldOut: 11 }); // 13 of 40 without stock, two of them drafts
    const out = await inventoryPage(a.owner, { q: "barang", level: "out" });
    expect(out).toMatchObject({ total: 11, pages: 1 });
    expect(out.rows.every((r) => r.stock === 0 && r.trackStock)).toBe(true);
    expect((await inventoryPage(a.owner, { q: "barang", status: "draft" })).counts.all).toBe(8);
    expect((await inventoryPage(a.owner, { q: "SKU-12" })).rows.map((r) => r.sku)).toEqual(["SKU-12"]);
  });
});

describe("storefront search", () => {
  it("shows as many as asked, says when there is more, and never exceeds the request", async () => {
    const a = await makeStore("toko-a");
    await stock(a.storeId, 40); // 32 active
    const first = await searchPublishedProducts(a.sf, "barang");
    expect(first).toMatchObject({ more: true });
    expect(first.products).toHaveLength(24);
    const all = await searchPublishedProducts(a.sf, "barang", undefined, 48);
    expect(all.more).toBe(false);
    expect(all.products).toHaveLength(32);
    expect(all.products.slice(0, 24).map((p) => p.id)).toEqual(first.products.map((p) => p.id)); // the first ones stay in place
    expect((await searchPublishedProducts(a.sf, "barang", undefined, 32)).more).toBe(false); // exactly full is not more
  });
});

describe("Owner console queues", () => {
  it("stores: pages, tabs and a search by name, slug or id over all of them", async () => {
    const op = await makeOperator(["tenants.read"]);
    await admin.insert(store).values(Array.from({ length: 30 }, (_, i) => ({ slug: `gerai-${i + 1}`, name: `Gerai ${i + 1}`, status: i < 4 ? ("suspended" as const) : ("active" as const) })));
    const p1 = await listStores(op, { q: "gerai" });
    const p2 = await listStores(op, { q: "gerai", page: 2 });
    expect([p1.stores.length, p2.stores.length]).toEqual([STORES_PAGE_SIZE, 5]);
    expect(p1.counts).toEqual({ all: 30, active: 26, suspended: 4 });
    expect((await listStores(op, { q: "gerai", status: "suspended" })).total).toBe(4);
    const last = p2.stores.at(-1)!;
    expect((await listStores(op, { q: String(last.id) })).stores.map((s) => s.id)).toContain(last.id);
  });

  it("cases: the longest overdue stands first, a case without a deadline is never late, and page two repeats and skips no row", async () => {
    const op = await makeOperator(["cases.read", "cases.write"]);
    const day = 86_400_000;
    const at = Date.now();
    const open = async (title: string, dueAt?: Date) => (await openCase(op, { title, dueAt, reason: "uji daftar kasus" })).id;
    const none = await open("Tanpa tenggat");
    const same = new Date(at - day);
    const [a, b] = [await open("Terlambat sehari A", same), await open("Terlambat sehari B", same)];
    const soon = await open("Besok", new Date(at + day));
    const longest = await open("Terlambat lima hari", new Date(at - 5 * day));
    const none2 = await open("Tanpa tenggat dua");
    const done = await open("Sudah selesai", new Date(at - 9 * day));
    await moveCase(op, done, { from: "open", to: "in_progress", reason: "dikerjakan" });
    await moveCase(op, done, { from: "in_progress", to: "resolved", resolutionCode: "done", reason: "selesai" });
    const want = [longest, b, a, soon, done, none2, none];
    const all = await listCases(op);
    expect(all.items.map((c) => c.id)).toEqual(want);
    expect(all.items.filter((c) => c.overdue).map((c) => c.id)).toEqual([longest, b, a]);
    expect(all.items[0]!.assignee).toBeTruthy();
    const seen: number[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof listCases>> = await listCases(op, { limit: 2, cursor });
      seen.push(...page.items.map((c) => c.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(want);
    expect(all.counts).toMatchObject({ all: 7, live: 6, open: 6, resolved: 1, closed: 0 });
    expect((await listCases(op, { status: "live" })).items.map((c) => c.id)).toEqual(want.filter((c) => c !== done));
  });

  it("cases: the search reaches a case that is not on the first page", async () => {
    const op = await makeOperator(["cases.read", "cases.write"]);
    const first = await openCase(op, { title: "Paket hilang di gudang", reason: "uji daftar kasus", subjectKind: "store", subjectId: "987654" });
    for (let i = 0; i < 26; i++) await openCase(op, { title: `Kasus lain ${i}`, reason: "uji daftar kasus" });
    const page = await listCases(op);
    expect(page.items).toHaveLength(25);
    expect(page.items.map((c) => c.id)).not.toContain(first.id);
    expect((await listCases(op, { q: "gudang" })).items.map((c) => c.id)).toEqual([first.id]);
    expect((await listCases(op, { q: first.caseNumber.toLowerCase() })).items.map((c) => c.id)).toEqual([first.id]);
    expect((await listCases(op, { q: "987654" })).items.map((c) => c.id)).toEqual([first.id]); // the store page links here by store id
    expect((await listCases(op, { q: "tanya", kinds: ["support"] })).items).toHaveLength(25);
    expect((await listCases(op, { cursor: page.nextCursor })).items.map((c) => c.id)).toEqual([expect.any(Number), first.id]);
  });

  it("approvals: the oldest waiting request comes first and is found, and one page never shows more payloads than its size", async () => {
    const asks = await makeOperator(["staff.manage"]);
    const decides = await makeOperator(["staff.manage"]);
    const ids: number[] = [];
    for (let i = 0; i < APPROVALS_PAGE_SIZE + 2; i++)
      ids.push((await requestApproval(asks, { actionKey: "grant.sensitive", targetKind: "operator", targetId: `orang-${i}`, payload: { capability: "ledger.adjust" }, reason: `permintaan ke ${i}` })).id);
    const p1 = await approvalInbox(decides);
    const p2 = await approvalInbox(decides, "waiting", { page: 2 });
    expect(p1).toMatchObject({ total: ids.length, pages: 2 });
    expect([...p1.items, ...p2.items].map((i) => i.id)).toEqual(ids); // the oldest first: it lapses first
    expect((await approvalInbox(decides, "waiting", { q: "orang-0" })).items.map((i) => i.id)).toEqual([ids[0]]);
    expect((await approvalInbox(decides, "waiting", { q: "izin sensitif", actionKeys: ["grant.sensitive"] })).total).toBe(ids.length);
    expect((await approvalInbox(decides, "waiting", { q: "tidak ada" })).items).toEqual([]);
  });

  it("failed jobs: the counts cover all of them while status, search and page narrow the groups", async () => {
    const { storeId } = await makeStore("toko-a");
    await platform.insert(job).values(Array.from({ length: 30 }, (_, i) => ({ kind: i % 2 ? "shipment.book" : "email.send", key: `t176-${i}`, storeId, status: i < 27 ? ("dead" as const) : ("unknown" as const), lastError: i === 0 ? "alamat ditolak" : "lain", updatedAt: sql`now() - make_interval(mins => ${60 - i})` as unknown as Date })));
    const all = await deadLetters(platform);
    expect(all.groups.map((g) => [g.kind, g.status, g.lastError, g.count])).toEqual([["shipment.book", "unknown", "lain", 2], ["email.send", "unknown", "lain", 1], ["email.send", "dead", "lain", 13], ["shipment.book", "dead", "lain", 13], ["email.send", "dead", "alamat ditolak", 1]]);
    expect(all.groups[2]!.jobs).toHaveLength(13);
    expect(all.groups[2]!.jobs[0]!.storeName).toBe("Toko toko-a");
    expect(all.counts.reduce((n, c) => n + c.count, 0)).toBe(30);
    const unknown = await deadLetters(platform, { status: "unknown" });
    expect(unknown.groups.map((g) => g.status)).toEqual(["unknown", "unknown"]);
    expect(unknown.counts.reduce((n, c) => n + c.count, 0)).toBe(30); // the tabs keep their numbers
    expect((await deadLetters(platform, { q: "alamat" })).total).toBe(1);
    expect((await deadLetters(platform, { q: "pesan kurir", kinds: ["shipment.book"] })).total).toBe(2);
    await platform.insert(job).values(Array.from({ length: DEAD_LETTERS_PAGE_SIZE }, (_, i) => ({ kind: "email.send", key: `t176-lain-${i}`, storeId, status: "dead" as const, lastError: `sebab ${i}` })));
    const [p1, p2] = [await deadLetters(platform), await deadLetters(platform, { page: 2 })];
    expect(p1).toMatchObject({ total: DEAD_LETTERS_PAGE_SIZE + 5, pages: 2 });
    expect(new Set([...p1.groups, ...p2.groups].map((g) => g.key)).size).toBe(DEAD_LETTERS_PAGE_SIZE + 5);
  });
});
