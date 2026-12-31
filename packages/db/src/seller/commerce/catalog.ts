import { and, asc, count, desc, eq, exists, gt, inArray, like, min, sql, sum, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import { digitalPrepaidReady, physicalActivationAllowed, storeMoneyMode } from "../../ledger/boundary.ts";
import { gatewayEnabled } from "../../payments/gateway.ts";
import { catalogAudit, media, orderLine, product, PRODUCT_KINDS, productSlugAlias, store, user, variant, type CatalogAuditAction, type CatalogSnapshot, type ProductKind } from "../../schema.ts";
import { pgCode } from "../../ops/capabilities.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { pageAt } from "../../platform/page.ts";
import { saveVariantCosts } from "./cost.ts";
import { coverSql, soldOutSql, soldSql } from "./low-stock.ts";
import { productMatching } from "./search.ts";
import { inStore } from "../../platform/tenant.ts";
import { lockPromotions } from "../../promotions/manage.ts";
import { flashSale, flashSaleItem } from "../../promotions/schema-promotions.ts";
import { freeSlug } from "../../storefront/page-starters.ts";
import { mediaFileKeys } from "../../storefront/media-variants.ts";

export { PRODUCT_KINDS, type ProductKind } from "../../schema.ts";

// Seller catalog operations (SC-02, SC-03, SC-17). All queries are filtered by scope.storeId
// and run inside `inStore(scope, …)`, the store-context transaction row-level security needs (T-27).
// Every write records a catalog_audit row in the same transaction (T-31, SEC-17).

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Alamat link hanya huruf kecil, angka dan tanda hubung.")
  .refine((s) => !/^[0-9]+$/.test(s), "Alamat link tidak boleh angka saja; itu dipakai untuk ID produk.")
  .max(80);
const status = z.enum(["draft", "active", "archived"]);
const kind = z.enum(PRODUCT_KINDS);
const idr = z.coerce.number().int("Harga harus bilangan bulat rupiah.").min(0).max(1_000_000_000_000);
const stock = z.coerce.number().int().min(0).max(1_000_000);
const weightGrams = z.coerce.number({ error: "Berat wajib diisi (gram)." }).int("Berat harus bilangan bulat gram.").min(1, "Berat minimal 1 gram.").max(100_000_000);
const optionalWeight = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : v), weightGrams.nullable());

const blankNull = <T extends z.ZodType>(t: T) => z.preprocess((v) => (v === "" || v === null ? null : v), t.nullable());

export const variantInput = z.strictObject({
  title: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(64).optional().transform((v) => v || null),
  price: idr,
  stock: z.preprocess((v) => (v === "" || v === undefined ? 0 : v), stock),
  /** T-111: false = unlimited stock (digital default); physical variants always keep true. */
  trackStock: z.boolean().optional(),
  weightGrams: optionalWeight.optional(),
  /** T-44 feed attributes (physical goods); blank clears, omitted keeps. */
  color: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : v), z.string().max(100, "Warna maksimal 100 karakter.").nullable()).optional(),
  size: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : v), z.string().max(100, "Ukuran maksimal 100 karakter.").nullable()).optional(),
  /** T-213 harga grosir; both blank clears, both omitted keeps. `bulkOf` checks them against each other and the price. */
  bulkMinQuantity: blankNull(z.coerce.number().int("Jumlah grosir harus bilangan bulat.").min(2, "Harga grosir mulai dari minimal 2 pcs.").max(99, "Harga grosir mulai dari maksimal 99 pcs.")).optional(),
  bulkPrice: blankNull(idr.min(1, "Harga grosir minimal Rp 1.")).optional(),
});
/** The quantity price to save: nothing when the input does not name it. */
function bulkOf(v: { price: number; bulkMinQuantity?: number | null | undefined; bulkPrice?: number | null | undefined }) {
  if (v.bulkMinQuantity === undefined && v.bulkPrice === undefined) return {};
  const bulkMinQuantity = v.bulkMinQuantity ?? null, bulkPrice = v.bulkPrice ?? null;
  if ((bulkMinQuantity === null) !== (bulkPrice === null)) throw new DomainError("bulk_price", "Isi jumlah dan harga grosir dua-duanya, atau kosongkan dua-duanya.");
  if (bulkPrice !== null && bulkPrice >= v.price) throw new DomainError("bulk_price", "Harga grosir harus lebih rendah dari harga biasa.");
  return { bulkMinQuantity, bulkPrice };
}
export const productInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  description: z.string().trim().max(5000).default(""),
  /** Optional on update (defaults to current product.kind so callers omitting kind never convert digital products). */
  kind: kind.optional(),
  status: status.default("draft"),
  slug: z.union([slug, z.literal("").transform(() => null)]).nullish().transform((v) => v ?? null),
  /** Optional weight applied to existing variants when changing an unsold digital product to physical. */
  defaultWeightGrams: optionalWeight.optional(),
});
export const createProductInput = productInput.extend({ kind: kind.default("physical"), variant: variantInput }).superRefine((v, ctx) => {
  if (v.kind === "physical" && (v.variant.weightGrams == null || v.variant.weightGrams < 1)) {
    ctx.addIssue({ code: "custom", path: ["variant", "weightGrams"], message: "Berat wajib diisi (gram) untuk produk fisik." });
  }
});

export type ProductInput = z.input<typeof productInput>;
export type VariantInput = z.input<typeof variantInput>;

const physicalWeightCheck = z.object({ weightGrams });

/** Normalize variant fields against the parent product's kind (ADR-0016 decisions 1 and 2). */
function normalizeVariantForKind(productKind: ProductKind, raw: { weightGrams?: number | null | undefined; trackStock?: boolean | undefined; stock?: number | undefined }) {
  if (productKind === "digital") {
    const tracked = raw.trackStock ?? false;
    // T-44: colour and size are feed attributes of physical goods; feeds never list a digital product.
    return { weightGrams: null, trackStock: tracked, stock: tracked ? (raw.stock ?? 0) : 0, color: null, size: null };
  }
  return { weightGrams: physicalWeightCheck.parse({ weightGrams: raw.weightGrams }).weightGrams, trackStock: true, stock: raw.stock ?? 0 };
}

/** ADR-0016 decisions 3 and 21, D-37: a digital product activates only when a prepaid method is ready AND it has delivery content; a physical product only under `physicalActivationAllowed` (its own ready Mengantar account, unless the store is legacy and still platform-held). */
async function assertCanActivate(tx: Executor, scope: SellerScope, productKind: ProductKind, productId: number | null): Promise<void> {
  if (productKind === "digital") {
    const [{ paymentReadiness }, { bankTransferReady }, { hasDigitalDeliveryContent }] = await Promise.all([
      import("../../payments/provider-accounts.ts"),
      import("../../payments/bank-transfer.ts"),
      import("./digital.ts"),
    ]);
    const pay = await paymentReadiness({ exec: tx, storeId: scope.storeId });
    const bank = await bankTransferReady(tx, scope.storeId);
    if (!digitalPrepaidReady({ qrisVaReady: pay.ready, bankTransferReady: bank })) {
      throw new DomainError(
        "prepaid_not_ready",
        gatewayEnabled()
          ? "Produk digital hanya bisa diaktifkan setelah metode pembayaran prabayar (QRIS/VA atau transfer bank) siap."
          : "Produk digital hanya bisa diaktifkan setelah transfer bank toko siap. Tambahkan rekening tujuan dan aktifkan transfer bank di Akun & rekening.",
      );
    }
    if (productId === null || !(await hasDigitalDeliveryContent(tx, scope.storeId, productId))) {
      throw new DomainError("delivery_content_required", "Produk digital tidak dapat diaktifkan sebelum memiliki minimal satu tautan akses atau catatan akses. Simpan sebagai Draf dulu, lalu tambahkan tautan akses.");
    }
    return;
  }
  // T-117 (D-37): every store marked legacy by migration 0027 keeps the platform model while its money is platform-held (until T-118); every
  // newer store, and every store that moved to its own accounts, needs its own ready Mengantar account. The rule lives in `physicalActivationAllowed`.
  const [s] = await tx.select({ legacy: store.legacyPlatformShipping }).from(store).where(eq(store.id, scope.storeId));
  const rule = { moneyMode: await storeMoneyMode(tx, scope.storeId), legacyPlatformShipping: s?.legacy ?? false };
  if (physicalActivationAllowed({ ...rule, shippingReady: false })) return;
  const { shippingReadiness } = await import("../../payments/provider-accounts.ts");
  if (!physicalActivationAllowed({ ...rule, shippingReady: (await shippingReadiness({ exec: tx, storeId: scope.storeId })).ready })) {
    throw new DomainError("shipping_not_ready", "Produk fisik hanya bisa diaktifkan setelah pengiriman toko siap.");
  }
}

/** An empty price is stored as 0, so nothing that is on sale may cost Rp0 (a draft or an archived product may). `checkoutPromotions` refuses such a line too. */
function assertPriced(status: string, variants: readonly { title: string; price: number }[]): void {
  const free = status === "active" ? variants.find((v) => v.price <= 0) : undefined;
  if (free) throw new DomainError("price_required", `Harga varian “${free.title}” masih Rp0. Produk aktif wajib punya harga.`);
}

/** Canonical URL segment: the readable SEO-friendly slug, else the external numeric catalog id (string, ≥ 5 digits). Never the DB id. */
export const canonicalSlug = (p: { catalogId: string; slug: string | null }) => p.slug ?? p.catalogId;
/** Catalog ids start at 10000, so an all-digit URL segment with ≥ 5 digits is a catalog id and a shorter one a legacy DB id (redirected). */
export const isCatalogId = (segment: string) => /^[1-9][0-9]{4,17}$/.test(segment);
/** Convert a product title into a clean, SEO-friendly ASCII slug (or null when no ASCII words exist). */
export function slugifyTitle(title: string): string | null {
  const s = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return s && !/^[0-9]+$/.test(s) ? s : null;
}
const slugTaken = () => new DomainError("slug_taken", "Alamat link sudah dipakai produk lain di toko ini.");
function isSlugTaken(err: unknown): boolean {
  return (err as { cause?: { constraint_name?: string } })?.cause?.constraint_name === "product_store_slug_uq";
}

const productSnapshot = (p: { title: string; slug: string | null; status: string; kind: string }): CatalogSnapshot => ({ title: p.title, slug: p.slug, status: p.status, kind: p.kind });
const variantSnapshot = (v: { title: string; sku: string | null; price: number; stock: number; trackStock: boolean; weightGrams: number | null; color: string | null; size: string | null; hidden: boolean; bulkMinQuantity: number | null; bulkPrice: number | null }): CatalogSnapshot => ({ title: v.title, sku: v.sku, price: v.price, stock: v.stock, trackStock: v.trackStock, weightGrams: v.weightGrams, color: v.color, size: v.size, hidden: v.hidden, bulkMinQuantity: v.bulkMinQuantity, bulkPrice: v.bulkPrice });
const changed = (a: CatalogSnapshot, b: CatalogSnapshot) => Object.keys(a).some((k) => a[k] !== b[k]);

function audit(
  tx: Executor,
  scope: SellerScope,
  row: { productId: number; variantId?: number; action: CatalogAuditAction; before?: CatalogSnapshot; after?: CatalogSnapshot },
) {
  return tx.insert(catalogAudit).values({ storeId: scope.storeId, actorUserId: scope.userId, ...row });
}

export async function listProducts(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) =>
    scope.exec
      .select({
        id: product.id,
        catalogId: product.catalogId,
        title: product.title,
        slug: product.slug,
        kind: product.kind,
        status: product.status,
        variants: count(variant.id),
        stock: sum(variant.stock).mapWith(Number),
        hasUnlimitedStock: sql<boolean>`coalesce(bool_or(not ${variant.trackStock}), false)`,
        minPrice: min(variant.price),
      })
      .from(product)
      .leftJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id)))
      .where(eq(product.storeId, scope.storeId))
      .groupBy(product.id)
      .orderBy(desc(product.id)),
  );
}

export const PRODUCT_TABS = ["active", "draft", "archived", "habis"] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];
export const CATALOG_PAGE_SIZE = 25;
export const CATALOG_SORTS = ["newest", "name", "price", "stock", "sold", "cover"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];
/** What an active physical product still lacks for the catalog feeds: `foto` = no photo (left out of them), `perlu` = no photo or no category. */
export const PRODUCT_GAPS = ["perlu", "foto"] as const;
export type ProductGap = (typeof PRODUCT_GAPS)[number];
/** The one rule for the list and for the counts on Pemasaran (`feedSettings`). */
export const productGapSql = (gap: ProductGap): SQL => {
  const noPhoto = sql`not exists (select 1 from ${media} where ${media.storeId} = ${product.storeId} and ${media.productId} = ${product.id})`;
  return sql`(${product.status} = 'active' and ${product.kind} = 'physical' and (${gap === "foto" ? noPhoto : sql`${noPhoto} or ${product.googleCategoryId} is null`}))`;
};

/**
 * One page of the catalogue for SC-02, newest first unless sorted (name A to Z, lowest price, least stock, most sold, shortest cover; `dir` turns it round, a
 * product without the figure stays last), with the count of every tab under the same search (D-91). The tabs count products; `habis` is the rule of
 * low-stock.ts over all variants of a product. `sold30` / `coverDays` as in `inventoryPage`. A page past the end shows the last one.
 */
export async function productPage(scope: SellerScope, { tab, q = "", kind, gap, sort = "newest", dir = sort === "sold" ? "desc" : "asc", page = 1 }: { tab?: ProductTab | undefined; q?: string; kind?: ProductKind | undefined; gap?: ProductGap | undefined; sort?: CatalogSort; dir?: "asc" | "desc" | undefined; page?: number } = {}, now: Date = new Date()) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const list = scope.exec
      .select({
        id: product.id,
        catalogId: product.catalogId,
        title: product.title,
        slug: product.slug,
        kind: product.kind,
        status: product.status,
        variants: count(variant.id).as("variants"),
        /** The variant itself when there is one: its price and stock are edited in the row. */
        onlyVariantId: sql<number | null>`(case when count(${variant.id}) = 1 then min(${variant.id}) end)::float8`.as("only_variant_id"),
        // What buyers can choose: hidden variants count for neither stock nor price, as on the storefront.
        stock: sql<number>`coalesce(sum(${variant.stock}) filter (where not ${variant.hidden}), 0)::float8`.as("stock"),
        hasUnlimitedStock: sql<boolean>`coalesce(bool_or(not ${variant.trackStock}) filter (where not ${variant.hidden}), false)`.as("has_unlimited_stock"),
        minPrice: sql<number | null>`min(${variant.price}) filter (where not ${variant.hidden})::float8`.as("min_price"),
        sold30: sql<number>`coalesce(sum(sold.units), 0)::int`.as("sold_30"),
        coverDays: sql<number | null>`${coverSql({ tracked: sql`bool_and(${variant.trackStock}) filter (where not ${variant.hidden})`, stock: sql`sum(${variant.stock}) filter (where not ${variant.hidden})` }, sql`sum(sold.units) filter (where not ${variant.hidden})`)}::int`.as("cover_days"),
      })
      .from(product)
      .leftJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id)))
      .leftJoin(sql`${soldSql(scope.storeId, now)} sold`, sql`sold.variant_id = ${variant.id}`)
      .where(and(eq(product.storeId, scope.storeId), kind && eq(product.kind, kind), gap && productGapSql(gap), productMatching(q)))
      .groupBy(product.id)
      .as("list");
    const shelf = { tracked: sql`not ${list.hasUnlimitedStock}`, stock: list.stock, status: list.status };
    const soldOut = soldOutSql(shelf);
    const tally = (where: SQL) => sql<number>`count(*) filter (where ${where})::int`;
    const [counts] = await scope.exec
      .select({ all: sql<number>`count(*)::int`, active: tally(sql`${list.status} = 'active'`), draft: tally(sql`${list.status} = 'draft'`), archived: tally(sql`${list.status} = 'archived'`), habis: tally(soldOut) })
      .from(list);
    const total = tab ? counts![tab] : counts!.all;
    const at = pageAt(total, page, CATALOG_PAGE_SIZE);
    const by = { newest: undefined, name: sql`lower(${list.title})`, price: list.minPrice, stock: sql`(case when ${shelf.tracked} then ${list.stock} end)`, sold: list.sold30, cover: list.coverDays }[sort];
    const products = await scope.exec
      .select()
      .from(list)
      .where(tab === "habis" ? soldOut : tab ? eq(list.status, tab) : undefined)
      .orderBy(...(by ? [sql`${by} ${sql.raw(dir === "desc" ? "desc" : "asc")} nulls last`] : []), desc(list.id))
      .limit(CATALOG_PAGE_SIZE)
      .offset(at.offset); // lazy: page numbers over an aggregate; a keyset cursor once one store holds tens of thousands of products
    return { products, counts: counts!, total, page: at.page, pages: at.pages };
  });
}

export async function getProduct(scope: SellerScope, productId: number) {
  requireCap(scope, "catalog.read");
  const byCatalogId = isCatalogId(String(productId));
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select()
      .from(product)
      .where(and(eq(product.storeId, scope.storeId), byCatalogId ? eq(product.catalogId, String(productId)) : eq(product.id, productId)));
    if (!row) return null;
    const variants = await scope.exec
      .select()
      .from(variant)
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, row.id)))
      .orderBy(asc(variant.id));
    const [sold] = await scope.exec
      .select({ n: count() })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .where(and(eq(orderLine.storeId, scope.storeId), eq(variant.productId, row.id)));
    return { ...row, variants, kindLocked: (sold?.n ?? 0) > 0 };
  });
}

/** Create a product with its first variant in one transaction; returns the numeric (database) id. */
export async function createProduct(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  const input = createProductInput.parse(raw);
  const vNorm = normalizeVariantForKind(input.kind, input.variant);
  try {
    return await inStore(scope, async ({ exec: tx }) => {
      assertPriced(input.status, [input.variant]);
      if (input.status === "active") await assertCanActivate(tx, scope, input.kind, null);
      if (emptySlug(raw)) input.slug = await slugFromTitle(tx, scope, input.title, null);
      if (input.slug) await assertSlugFree(tx, scope, input.slug, null);
      const [p] = await tx
        .insert(product)
        .values({ storeId: scope.storeId, title: input.title, description: input.description, kind: input.kind, status: input.status, slug: input.slug })
        .returning({ id: product.id, title: product.title, slug: product.slug, status: product.status, kind: product.kind });
      const [v] = await tx.insert(variant).values({ title: input.variant.title, sku: input.variant.sku, price: input.variant.price, color: input.variant.color, size: input.variant.size, ...bulkOf(input.variant), ...vNorm, storeId: scope.storeId, productId: p!.id }).returning();
      await audit(tx, scope, { productId: p!.id, action: "product.create", after: productSnapshot(p!) });
      await audit(tx, scope, { productId: p!.id, variantId: v!.id, action: "variant.create", after: variantSnapshot(v!) });
      return p!.id;
    });
  } catch (err) {
    if (isSlugTaken(err)) throw slugTaken();
    throw err;
  }
}

/** D-121: an address the seller left empty is made from the product's name, `-2`, `-3`… when the store uses or used it; null for a name without letters. */
async function slugFromTitle(tx: Executor, scope: SellerScope, title: string, productId: number | null): Promise<string | null> {
  const base = slugifyTitle(title);
  if (!base) return null;
  await tx.execute(sql`select pg_advisory_xact_lock(${scope.storeId})`);
  const now = await tx.select({ slug: product.slug, id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), like(product.slug, `${base}%`)));
  const old = await tx.select({ slug: productSlugAlias.slug, id: productSlugAlias.productId }).from(productSlugAlias).where(and(eq(productSlugAlias.storeId, scope.storeId), like(productSlugAlias.slug, `${base}%`)));
  return freeSlug(base, [...now, ...old].flatMap((r) => (r.slug && r.id !== productId ? [r.slug] : [])));
}
/** Only a form that sent the field empty asks for one; a caller that leaves it out keeps the catalog id (D-8). */
const emptySlug = (raw: unknown) => { const typed = (raw as { slug?: unknown } | null)?.slug; return typeof typed === "string" && !typed.trim(); };

/**
 * A slug is free for `productId` when no other product of the store currently uses it (unique index)
 * and no other product ever used it (alias table). Slug changes of one store are serialised by an
 * advisory lock so the two checks cannot race each other.
 */
async function assertSlugFree(tx: Executor, scope: SellerScope, slugValue: string, productId: number | null) {
  await tx.execute(sql`select pg_advisory_xact_lock(${scope.storeId})`);
  const [alias] = await tx
    .select({ productId: productSlugAlias.productId })
    .from(productSlugAlias)
    .where(and(eq(productSlugAlias.storeId, scope.storeId), eq(productSlugAlias.slug, slugValue)));
  if (!alias) return;
  if (alias.productId !== productId) throw slugTaken();
  // The product takes one of its own old slugs back: it becomes current again (no self-redirect).
  await tx.delete(productSlugAlias).where(and(eq(productSlugAlias.storeId, scope.storeId), eq(productSlugAlias.slug, slugValue)));
}

/**
 * A seller product write's first lock (D-64): the product row, `FOR UPDATE`. Every order in flight for the product holds it shared until it commits,
 * and PostgreSQL grants a new shared lock past a waiting `FOR UPDATE`, so overlapping orders (a flash sale) could keep the row locked as long as
 * they keep coming. The wait is bounded: after 5 s in all the write is refused with `busy` and its connection is free again. The bound is
 * `statement_timeout`, not `lock_timeout` as in D-50: a lock timeout counts each wait apart, and the save waits for one order after another.
 * It covers the lock statement only: the transaction's own setting (a role or session may set one) is put back after it.
 */
export async function lockProduct<T>(tx: Executor, lock: () => PromiseLike<T>, busy = PRODUCT_BUSY): Promise<T> {
  const previous = String((await tx.execute(sql`select pg_catalog.current_setting('statement_timeout') as v`))[0]?.v ?? "0");
  await tx.execute(sql`select pg_catalog.set_config('statement_timeout', '5s', true)`);
  const row = await Promise.resolve(lock()).catch((err: unknown) => {
    // 57014: the 5 s bound (also a cancelled query); 55P03: a lock timeout, should the transaction have one.
    if (pgCode(err) === "57014" || pgCode(err) === "55P03") throw new DomainError("busy", busy);
    throw err;
  });
  await tx.execute(sql`select pg_catalog.set_config('statement_timeout', ${previous}, true)`);
  return row;
}
export const PRODUCT_BUSY = "Produk ini sedang dipesan pembeli. Coba simpan lagi beberapa detik lagi.";

/**
 * `opts.expectedUpdatedAt` (T-3 SC-03 revision conflict): the `updated_at` the seller's form was rendered with. When the product changed
 * since (another tab, a teammate), the save is refused instead of silently overwriting their change. Millisecond precision on both sides.
 * Returns the id of the history row, or null when nothing of the history changed.
 */
export async function updateProduct(scope: SellerScope, productId: number, raw: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<number | null> {
  requireCap(scope, "catalog.write");
  // Without a status the product keeps the one it has: the editor changes it from its header menu only.
  const input = productInput.extend({ status: status.optional() }).parse(raw);
  const expected = opts.expectedUpdatedAt ? new Date(opts.expectedUpdatedAt) : null;
  if (expected && Number.isNaN(expected.getTime())) throw new DomainError("stale_edit", STALE_EDIT);
  const { defaultWeightGrams, ...fields } = input;
  try {
    return await inStore(scope, async ({ exec: tx }) => {
      const [before] = await lockProduct(tx, () => tx
        .select({ title: product.title, slug: product.slug, status: product.status, kind: product.kind, updatedAt: product.updatedAt })
        .from(product)
        .where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)))
        .for("update"));
      if (!before) throw new DomainError("not_found", "Produk tidak ditemukan.");
      if (expected && before.updatedAt.getTime() !== expected.getTime()) throw new DomainError("stale_edit", STALE_EDIT);
      const nextKind = fields.kind ?? before.kind;
      if (emptySlug(raw)) fields.slug = await slugFromTitle(tx, scope, fields.title, productId);
      const nextFields = { ...fields, kind: nextKind, status: fields.status ?? before.status };
      let lockedVariants: (typeof variant.$inferSelect)[] = [];
      if (nextKind !== before.kind) {
        // Lock every variant row in id order before checking order_line so a concurrent checkout cannot slip an order_line past the check.
        lockedVariants = await tx
          .select()
          .from(variant)
          .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId)))
          .orderBy(asc(variant.id))
          .for("update");
        const [{ n }] = (await tx
          .select({ n: count() })
          .from(orderLine)
          .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
          .where(and(eq(orderLine.storeId, scope.storeId), eq(variant.productId, productId)))) as [{ n: number }];
        if (n > 0) throw new DomainError("product_kind_locked", "Jenis produk tidak dapat diubah setelah produk pernah dipesan.");
        if (nextKind === "physical" && (defaultWeightGrams == null || defaultWeightGrams < 1)) {
          throw new DomainError("weight_required", "Isi berat bawaan varian (gram) saat mengubah produk digital menjadi produk fisik.");
        }
      }
      if (nextFields.status === "active") {
        const variants = await tx
          .select({ title: variant.title, price: variant.price })
          .from(variant)
          .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId)))
          .orderBy(asc(variant.id));
        if (variants.length === 0) throw new DomainError("no_variant", "Produk aktif wajib punya minimal satu varian.");
        assertPriced(nextFields.status, variants);
        if (before.status !== "active" || nextKind !== before.kind) await assertCanActivate(tx, scope, nextKind, productId);
      }
      if (nextFields.slug !== before.slug) {
        if (nextFields.slug) await assertSlugFree(tx, scope, nextFields.slug, productId);
        // The previous readable slug keeps resolving (308 → canonical) and is never given to another product.
        if (before.slug) await tx.insert(productSlugAlias).values({ storeId: scope.storeId, slug: before.slug, productId });
      }
      const [after] = await tx
        .update(product)
        .set({ ...nextFields, updatedAt: new Date() })
        .where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)))
        .returning({ title: product.title, slug: product.slug, status: product.status, kind: product.kind });
      if (nextKind !== before.kind) {
        const patch = nextKind === "digital" ? { weightGrams: null, trackStock: false, stock: 0 } : { weightGrams: defaultWeightGrams!, trackStock: true };
        const updated = await tx.update(variant).set(patch).where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId))).returning();
        const beforeById = new Map(lockedVariants.map((v) => [v.id, v]));
        for (const vAfter of updated) {
          const vBefore = beforeById.get(vAfter.id);
          if (vBefore) {
            const vb = variantSnapshot(vBefore);
            const va = variantSnapshot(vAfter);
            if (changed(vb, va)) await audit(tx, scope, { productId, variantId: vAfter.id, action: "variant.update", before: vb, after: va });
          }
        }
      }
      const b = productSnapshot(before);
      const a = productSnapshot(after!);
      if (!changed(b, a)) return null;
      const [row] = await audit(tx, scope, { productId, action: "product.update", before: b, after: a }).returning({ id: catalogAudit.id });
      return row!.id;
    });
  } catch (err) {
    if (isSlugTaken(err)) throw slugTaken();
    throw err;
  }
}

/** Only the status changes; the same rules as the editor decide whether the product may go live. */
/** `from`: change it only when it still has this status (taking a change back must not undo what someone did after it). */
export async function setProductStatus(scope: SellerScope, productId: number, status: "active" | "draft" | "archived", from?: "active" | "draft" | "archived"): Promise<number | null> {
  requireCap(scope, "catalog.write");
  // By database id only: `getProduct` reads a number from 10000 on as a catalog id, which may be another product.
  const [p] = await inStore(scope, ({ exec }) => exec
    .select({ title: product.title, description: product.description, slug: product.slug, status: product.status, updatedAt: product.updatedAt })
    .from(product)
    .where(and(eq(product.storeId, scope.storeId), eq(product.id, productId))));
  if (!p) throw new DomainError("not_found", "Produk tidak ditemukan.");
  if (from && p.status !== from) throw new DomainError("conflict", "Status produk ini sudah diubah lagi. Cek dulu, lalu ubah langsung di halamannya.");
  return updateProduct(scope, productId, { title: p.title, description: p.description, slug: p.slug, status }, { expectedUpdatedAt: p.updatedAt.toISOString() });
}

export type ProductStatusResult = { id: number; title: string; /** Why this product was left as it is; null when its status changed. */ refused: string | null; /** The history row of the change, for `unarchiveProducts`. */ change: number | null };
/** Several products of one list page, each on its own: one that may not change keeps its reason, the others change. */
export async function setProductStatuses(scope: SellerScope, raw: unknown): Promise<ProductStatusResult[]> {
  requireCap(scope, "catalog.write");
  const { ids, status: to } = z.strictObject({ ids: z.array(z.coerce.number().int().positive().safe()).min(1, "Pilih minimal satu produk.").max(CATALOG_PAGE_SIZE), status }).parse(raw);
  const own = await inStore(scope, ({ exec }) => exec.select({ id: product.id, title: product.title }).from(product).where(and(eq(product.storeId, scope.storeId), inArray(product.id, ids))));
  const titles = new Map(own.map((p) => [p.id, p.title]));
  const results: ProductStatusResult[] = [];
  for (const id of new Set(ids)) {
    results.push({ id, title: titles.get(id) ?? `Produk ${id}`, ...(await attempt(setProductStatus(scope, id, to))) });
  }
  return results;
}
const attempt = (change: Promise<number | null>) =>
  change.then((id) => ({ refused: null, change: id }), (err: unknown) => {
    if (err instanceof DomainError) return { refused: err.message, change: null };
    throw err;
  });

/**
 * "Urungkan" after archiving (P-17): each product goes back to the state its own history row holds. `changes` are the rows the archiving wrote. A product
 * with a newer row was changed by someone since, so it is refused and named; the others go back, under the same rules as any status change.
 */
export async function unarchiveProducts(scope: SellerScope, changes: readonly number[]): Promise<ProductStatusResult[]> {
  requireCap(scope, "catalog.write");
  const ids = z.array(z.number().int().positive().safe()).min(1).max(CATALOG_PAGE_SIZE).parse(changes);
  const newer = alias(catalogAudit, "newer");
  const rows = await inStore(scope, ({ exec }) => exec
    .select({
      id: product.id,
      title: product.title,
      before: catalogAudit.before,
      changed: exists(exec.select({ id: newer.id }).from(newer).where(and(eq(newer.storeId, scope.storeId), eq(newer.productId, product.id), gt(newer.id, catalogAudit.id)))).mapWith(Boolean),
    })
    .from(catalogAudit)
    .innerJoin(product, and(eq(product.storeId, catalogAudit.storeId), eq(product.id, catalogAudit.productId)))
    .where(and(eq(catalogAudit.storeId, scope.storeId), inArray(catalogAudit.id, ids), eq(catalogAudit.action, "product.update"), sql`${catalogAudit.after}->>'status' = 'archived'`))
    .orderBy(asc(catalogAudit.id)));
  const results: ProductStatusResult[] = [];
  for (const { id, title, before, changed: moved } of rows) {
    const former = status.safeParse(before?.status);
    results.push({ id, title, ...(moved || !former.success ? { refused: "Sudah diubah lagi.", change: null } : await attempt(setProductStatus(scope, id, former.data, "archived"))) });
  }
  return results;
}

const STALE_EDIT = "Produk ini sudah diubah di tempat lain setelah halaman ini dibuka. Muat ulang halaman untuk melihat versi terbaru, lalu ulangi perubahanmu.";

/**
 * T-3 SC-03 "Duplikat": a new DRAFT copy of one of this store's products, with its variants and images, in one transaction. Never copied:
 * the slug (a new catalog id is the URL), GTIN and MPN (they identify one specific item), SKUs, stock (0), collections, digital access
 * links and notes, and the history. `copyFile(fromKey, toKey)` copies each stored file of every image (all widths, D-54) inside the
 * transaction, so a failed copy leaves no row.
 */
export async function duplicateProduct(scope: SellerScope, productId: number, copyFile: (fromKey: string, toKey: string) => Promise<void> = async () => {}): Promise<number> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async ({ exec: tx }) => {
    const [src] = await tx.select().from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId))).for("share");
    if (!src) throw new DomainError("not_found", "Produk tidak ditemukan.");
    const suffix = " (salinan)";
    const [p] = await tx
      .insert(product)
      .values({
        storeId: scope.storeId,
        title: src.title.slice(0, 200 - suffix.length) + suffix,
        description: src.description,
        kind: src.kind,
        status: "draft",
        slug: null,
        googleCategoryId: src.googleCategoryId,
        googleCategoryPath: src.googleCategoryPath,
        brand: src.brand,
        gender: src.gender,
        ageGroup: src.ageGroup,
      })
      .returning({ id: product.id, title: product.title, slug: product.slug, status: product.status, kind: product.kind });
    await audit(tx, scope, { productId: p!.id, action: "product.create", after: productSnapshot(p!) });
    const variants = await tx.select().from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, src.id))).orderBy(asc(variant.id));
    for (const v of variants) {
      const [nv] = await tx
        .insert(variant)
        .values({ storeId: scope.storeId, productId: p!.id, title: v.title, sku: null, price: v.price, stock: 0, trackStock: v.trackStock, weightGrams: v.weightGrams, color: v.color, size: v.size, hidden: v.hidden, bulkMinQuantity: v.bulkMinQuantity, bulkPrice: v.bulkPrice })
        .returning();
      await audit(tx, scope, { productId: p!.id, variantId: nv!.id, action: "variant.create", after: variantSnapshot(nv!) });
    }
    const images = await tx.select().from(media).where(and(eq(media.storeId, scope.storeId), eq(media.productId, src.id))).orderBy(asc(media.position), asc(media.id));
    for (const m of images) {
      const [nm] = await tx
        .insert(media)
        .values({ storeId: scope.storeId, productId: p!.id, position: m.position, alt: m.alt, mime: m.mime, width: m.width, height: m.height, bytes: m.bytes })
        .returning({ id: media.id });
      const to = mediaFileKeys({ storeId: scope.storeId, id: nm!.id, width: m.width });
      for (const [i, from] of mediaFileKeys(m).entries()) await copyFile(from, to[i]!);
    }
    return p!.id;
  });
}

/** `cost`: as typed, only from the owner; it is saved with the variant or neither is. */
export async function addVariant(scope: SellerScope, productId: number, raw: unknown, cost?: string): Promise<number> {
  requireCap(scope, "catalog.write");
  const input = variantInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const [owned] = await tx
      .select({ id: product.id, kind: product.kind, status: product.status })
      .from(product)
      .where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)))
      .for("share");
    if (!owned) throw new DomainError("not_found", "Produk tidak ditemukan.");
    assertPriced(owned.status, [input]);
    const vNorm = normalizeVariantForKind(owned.kind, input);
    // The compound (store_id, product_id) FK also rejects a foreign product at the database.
    const [v] = await tx.insert(variant).values({ title: input.title, sku: input.sku, price: input.price, color: input.color, size: input.size, ...bulkOf(input), ...vNorm, storeId: scope.storeId, productId }).returning();
    await audit(tx, scope, { productId, variantId: v!.id, action: "variant.create", after: variantSnapshot(v!) });
    if (cost) await saveVariantCosts({ ...scope, exec: tx }, productId, [{ variantId: v!.id, cost }]);
    return v!.id;
  });
}

export const VARIANT_BATCH_MAX = 100;
/** One colour and size once per product, however it is written. */
const pairKey = (v: { color?: string | null | undefined; size?: string | null | undefined }) => JSON.stringify([v.color, v.size].map((x) => (x ?? "").trim().toLowerCase()));

/** Many colour and size variants of a physical product in one transaction: all rows or none. A colour and size the product already has is skipped. `cost`: of each new one, as in `addVariant`. */
export async function addVariants(scope: SellerScope, productId: number, raw: unknown, cost?: string): Promise<{ created: number; skipped: number }> {
  requireCap(scope, "catalog.write");
  const list = z.array(z.unknown()).min(1, "Isi minimal satu warna atau ukuran.").max(VARIANT_BATCH_MAX, `Maksimal ${VARIANT_BATCH_MAX} varian sekali simpan.`).parse(raw);
  const rowError = (i: number, message: string) => new DomainError("variant_row", `Baris ${i + 1}: ${message}`);
  const rows = list.map((row, i) => {
    const parsed = variantInput.safeParse(row);
    if (!parsed.success) throw rowError(i, parsed.error.issues[0]!.message);
    if (!parsed.data.color && !parsed.data.size) throw rowError(i, "Isi warna atau ukuran.");
    return parsed.data;
  });
  return inStore(scope, async ({ exec: tx }) => {
    // Exclusive, unlike one variant: a second run waits here and then finds the colours and sizes of the first.
    const [owned] = await lockProduct(tx, () => tx.select({ kind: product.kind, status: product.status }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId))).for("update"));
    if (!owned) throw new DomainError("not_found", "Produk tidak ditemukan.");
    if (owned.kind !== "physical") throw new DomainError("product_kind", "Warna dan ukuran hanya untuk produk fisik.");
    const values = rows.map((row, i) => {
      const weight = weightGrams.safeParse(row.weightGrams ?? undefined);
      if (!weight.success) throw rowError(i, weight.error.issues[0]!.message);
      if (owned.status === "active" && row.price <= 0) throw rowError(i, "Harga masih Rp0. Produk aktif wajib punya harga.");
      return { title: row.title, sku: row.sku, price: row.price, color: row.color, size: row.size, ...bulkOf(row), ...normalizeVariantForKind(owned.kind, row), storeId: scope.storeId, productId };
    });
    const seen = new Set((await tx.select({ color: variant.color, size: variant.size }).from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId)))).map(pairKey));
    const fresh = values.filter((v) => !seen.has(pairKey(v)) && seen.add(pairKey(v)));
    if (fresh.length > 0) {
      const created = await tx.insert(variant).values(fresh).returning();
      await tx.insert(catalogAudit).values(created.map((v) => ({ storeId: scope.storeId, actorUserId: scope.userId, productId, variantId: v.id, action: "variant.create" as const, after: variantSnapshot(v) })));
      if (cost) await saveVariantCosts({ ...scope, exec: tx }, productId, created.map((v) => ({ variantId: v.id, cost })));
    }
    return { created: fresh.length, skipped: rows.length - fresh.length };
  });
}

export type DraftProduct = { title: string; description: string; variants: z.output<typeof variantInput>[] };
/** The rows of an import (`product-import.ts` checked them): new physical products, always drafts, all of them or none. Nothing existing is read or changed. */
export async function createDraftProducts(scope: SellerScope, drafts: readonly DraftProduct[]): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    for (const d of drafts) {
      const [p] = await tx
        .insert(product)
        .values({ storeId: scope.storeId, title: d.title, description: d.description, kind: "physical", status: "draft", slug: await slugFromTitle(tx, scope, d.title, null) })
        .returning({ id: product.id, title: product.title, slug: product.slug, status: product.status, kind: product.kind });
      const variants = await tx
        .insert(variant)
        .values(d.variants.map((v) => ({ title: v.title, sku: v.sku, price: v.price, color: v.color, size: v.size, ...bulkOf(v), ...normalizeVariantForKind("physical", v), storeId: scope.storeId, productId: p!.id })))
        .returning();
      await tx.insert(catalogAudit).values([
        { storeId: scope.storeId, actorUserId: scope.userId, productId: p!.id, action: "product.create" as const, after: productSnapshot(p!) },
        ...variants.map((v) => ({ storeId: scope.storeId, actorUserId: scope.userId, productId: p!.id, variantId: v.id, action: "variant.create" as const, after: variantSnapshot(v) })),
      ]);
    }
  });
}

export async function updateVariant(scope: SellerScope, variantId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  // Legacy forms may include stock: validate it, but manual stock changes go through adjustStock.
  const input = variantInput.partial({ stock: true }).parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    // D-64: the product first, shared, then the variant, as the order does. A kind change holds the product and then locks its variants, so a
    // variant held first while the product is awaited would close a cycle with it. A variant never moves to another product; the lock below also
    // matches the product id, so one that did would read as not found.
    const [ref] = await tx.select({ productId: variant.productId }).from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId)));
    if (!ref) throw new DomainError("not_found", "Varian tidak ditemukan.");
    const [p] = await tx.select({ kind: product.kind, status: product.status }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, ref.productId))).for("share");
    const [before] = await tx
      .select()
      .from(variant)
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId), eq(variant.productId, ref.productId)))
      .for("update");
    if (!before) throw new DomainError("not_found", "Varian tidak ditemukan.");
    assertPriced(p!.status, [input]);
    const vNorm = normalizeVariantForKind(p!.kind, { weightGrams: input.weightGrams, trackStock: input.trackStock ?? before.trackStock, stock: before.stock });
    const [after] = await tx
      .update(variant)
      .set({
        title: input.title,
        sku: input.sku,
        price: input.price,
        color: input.color,
        size: input.size,
        ...bulkOf(input),
        weightGrams: vNorm.weightGrams,
        trackStock: vNorm.trackStock,
        ...("color" in vNorm ? { color: null, size: null } : {}),
        ...(vNorm.trackStock ? {} : { stock: 0 }),
      })
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId)))
      .returning();
    const b = variantSnapshot(before);
    const a = variantSnapshot(after!);
    if (changed(b, a)) await audit(tx, scope, { productId: before.productId, variantId, action: "variant.update", before: b, after: a });
  });
}

/**
 * N-16: takes a variant out of sale or puts it back; there is no deleting one, because orders and the append-only history point at it.
 * The product row comes first (D-64): every order holds it shared until it commits and reads `hidden` only after it has it, so an order and a hide of its
 * variant are decided one after the other. NO KEY UPDATE, not UPDATE: a flash sale being saved holds the promotion lock while its foreign keys ask for the
 * product, and this waits for the promotion lock below. Two hides of one product wait here too, so they cannot both take the last visible variant.
 */
export async function setVariantHidden(scope: SellerScope, variantId: number, hidden: boolean): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    const [ref] = await tx.select({ productId: variant.productId }).from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId)));
    if (!ref) throw new DomainError("not_found", "Varian tidak ditemukan.");
    await lockProduct(tx, () => tx.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, ref.productId))).for("no key update"));
    const all = await tx.select().from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, ref.productId)));
    const before = all.find((v) => v.id === variantId)!;
    if (before.hidden === hidden) return;
    if (hidden) {
      if (!all.some((v) => v.id !== variantId && !v.hidden)) throw new DomainError("last_variant", "Ini satu-satunya varian yang tampil. Kalau produknya tidak dijual lagi, arsipkan produknya.");
      await lockPromotions(tx, scope.storeId, "shared");
      const [sale] = await tx
        .select({ id: flashSale.id })
        .from(flashSaleItem)
        .innerJoin(flashSale, and(eq(flashSale.storeId, flashSaleItem.storeId), eq(flashSale.id, flashSaleItem.flashSaleId)))
        .where(and(eq(flashSaleItem.storeId, scope.storeId), eq(flashSaleItem.variantId, variantId), eq(flashSale.status, "active"), sql`clock_timestamp() between ${flashSale.startsAt} and ${flashSale.endsAt}`))
        .limit(1);
      if (sale) throw new DomainError("variant_in_flash_sale", "Varian ini sedang ikut flash sale. Nonaktifkan flash sale-nya dulu, baru sembunyikan variannya.");
    }
    const [after] = await tx.update(variant).set({ hidden }).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, variantId))).returning();
    // The stock may have moved since `before` was read (a count, a return), so the history takes both sides from the row as it was written.
    await audit(tx, scope, { productId: ref.productId, variantId, action: "variant.update", before: variantSnapshot({ ...after!, hidden: !hidden }), after: variantSnapshot(after!) });
  });
}

/**
 * Adding the first colours or sizes takes the variant "Default" a new product starts with out of sale; otherwise it stays the buyer's first choice and the
 * seller cannot tell what to pack. `add` answers whether it made such a variant. Hiding is a step of its own, not in the transaction of the insert, because
 * its locks and those of a flash sale being saved would close a cycle; in a running flash sale the variant stays. A renamed one is the seller's own.
 */
export async function replacingDefault(scope: SellerScope, productId: number, add: () => Promise<boolean>): Promise<"hidden" | "in_flash_sale" | null> {
  requireCap(scope, "catalog.write");
  const [only, more] = await inStore(scope, ({ exec }) => exec
    .select({ id: variant.id, title: variant.title, color: variant.color, size: variant.size })
    .from(variant)
    .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId), eq(variant.hidden, false)))
    .limit(2));
  if (!(await add()) || !only || more || only.title !== "Default" || only.color || only.size) return null;
  try {
    await setVariantHidden(scope, only.id, true);
    return "hidden";
  } catch (err) {
    if (err instanceof DomainError && err.code === "variant_in_flash_sale") return "in_flash_sale";
    throw err;
  }
}

const priceInput = z
  .array(z.strictObject({ variantId: z.coerce.number().int().positive().safe(), /** The price the seller was looking at. */ seen: idr, price: idr.min(1, "Harga minimal Rp 1.") }))
  .min(1)
  .max(VARIANT_BATCH_MAX)
  .refine((rows) => new Set(rows.map((r) => r.variantId)).size === rows.length, "Varian tidak boleh berulang.");
/**
 * Prices typed in the product list (P-03), of variants of one product. As `saveStockCount`: a variant whose price is no longer the one the seller saw is
 * left alone and returned with its present price; the others are saved. Zero is refused here, also for a draft: an empty cell is a slip.
 */
export async function saveVariantPrices(scope: SellerScope, productId: number, raw: unknown): Promise<{ saved: number; refused: { variantId: number; price: number }[] }> {
  requireCap(scope, "catalog.write");
  const rows = priceInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    // D-64: the product shared first, then its variants, as the order does.
    await tx.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId))).for("share");
    const now = await tx
      .select()
      .from(variant)
      .where(and(eq(variant.storeId, scope.storeId), eq(variant.productId, productId), inArray(variant.id, rows.map((r) => r.variantId))))
      .orderBy(asc(variant.id))
      .for("update");
    if (now.length !== rows.length) throw new DomainError("not_found", "Varian tidak ditemukan.");
    const wanted = new Map(rows.map((r) => [r.variantId, r]));
    const refused = now.filter((v) => v.price !== wanted.get(v.id)!.seen).map((v) => ({ variantId: v.id, price: v.price }));
    const changes = now.filter((v) => v.price === wanted.get(v.id)!.seen && v.price !== wanted.get(v.id)!.price);
    for (const v of changes) {
      const { price } = wanted.get(v.id)!;
      await tx.update(variant).set({ price }).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, v.id)));
      await audit(tx, scope, { productId, variantId: v.id, action: "variant.update", before: variantSnapshot(v), after: variantSnapshot({ ...v, price }) });
    }
    return { saved: changes.length, refused };
  });
}

/** Store-scoped change history of one product and its variants, newest first (T-31). */
export async function listCatalogHistory(scope: SellerScope, productId: number, limit = 50) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) =>
    scope.exec
      .select({
        id: catalogAudit.id,
        action: catalogAudit.action,
        variantId: catalogAudit.variantId,
        variantTitle: variant.title,
        actorName: user.name,
        before: catalogAudit.before,
        after: catalogAudit.after,
        createdAt: catalogAudit.createdAt,
      })
      .from(catalogAudit)
      .leftJoin(user, eq(user.id, catalogAudit.actorUserId))
      .leftJoin(variant, and(eq(variant.storeId, catalogAudit.storeId), eq(variant.id, catalogAudit.variantId)))
      .where(and(eq(catalogAudit.storeId, scope.storeId), eq(catalogAudit.productId, productId)))
      .orderBy(desc(catalogAudit.id))
      .limit(limit),
  );
}
