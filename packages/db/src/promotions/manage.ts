import { randomBytes, createHash } from "node:crypto";
import { and, asc, desc, eq, ne, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { auditLog, collection, order, product, variant } from "../schema.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { RESERVED_PAGE_SLUGS } from "../platform/host.ts";
import { withStore } from "../platform/tenant.ts";
import type { Executor } from "../client.ts";
import { discount, discountRedemption, flashSale, flashSaleItem, promoHub, promoHubCollection, PROMOTION_KINDS, PROMOTION_SCOPES } from "./schema-promotions.ts";

/** A product, a category or a page of the store (D-121): a page stands at the root, where the words of the other addresses are taken. */
const isStoreLink = (href: string) => /^\/(?:produk|kategori)\/[a-z0-9-]+$/.test(href) || (/^\/[a-z0-9-]+$/.test(href) && !RESERVED_PAGE_SLUGS.has(href.slice(1)));
const amount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const ident = z.number().int().positive().safe();
const nullableId = ident.nullable().default(null);
const windowFields = { startsAt: z.coerce.date(), endsAt: z.coerce.date() };
/** A code the seller chooses (T-181). `voucherDigest` ignores letter case, so HEMAT10 and hemat10 are one code. */
const ownCode = z.string().trim().regex(/^[A-Za-z0-9]{4,20}$/, "Isi 4 sampai 20 huruf atau angka, tanpa spasi.").toUpperCase();
export const voucherInput = z.strictObject({
  code: ownCode.optional(),
  kind: z.enum(PROMOTION_KINDS), scope: z.enum(PROMOTION_SCOPES), productId: nullableId, collectionId: nullableId,
  value: amount, minPurchaseIdr: amount.default(0), maxDiscountIdr: amount.nullable().default(null),
  usageLimit: ident.nullable().default(null), buyerUsageLimit: ident.nullable().default(null), public: z.boolean().default(true),
  status: z.enum(["active", "disabled"]).default("active"), ...windowFields,
}).superRefine((v, c) => {
  if (v.endsAt <= v.startsAt) c.addIssue({ code: "custom", path: ["endsAt"], message: "Waktu selesai harus setelah waktu mulai (WIB)." });
  if ((v.scope === "all" && (v.productId !== null || v.collectionId !== null)) || (v.scope === "product" && (v.productId === null || v.collectionId !== null)) || (v.scope === "collection" && (v.collectionId === null || v.productId !== null))) c.addIssue({ code: "custom", path: ["scope"], message: "Pilih satu target sesuai cakupan voucher." });
  if ((v.kind === "percent" && (v.value < 1 || v.value > 10000)) || (v.kind === "fixed" && v.value < 1) || (v.kind === "free_shipping" && v.value !== 0)) c.addIssue({ code: "custom", path: ["value"], message: "Isi 0,01 sampai 100 untuk persen, minimal Rp 1 untuk potongan tetap, atau kosongkan untuk gratis ongkir." });
});
export const flashInput = z.strictObject({
  title: z.string().trim().min(2).max(120), ...windowFields, status: z.enum(["active", "disabled"]).default("active"),
  items: z.array(z.strictObject({ variantId: ident, salePriceIdr: amount, stockCap: ident.nullable().default(null) })).min(1).max(100),
}).superRefine((v, c) => {
  if (v.endsAt <= v.startsAt) c.addIssue({ code: "custom", path: ["endsAt"], message: "Waktu selesai harus setelah waktu mulai (WIB)." });
  if (new Set(v.items.map((i) => i.variantId)).size !== v.items.length) c.addIssue({ code: "custom", path: ["items"], message: "Varian tidak boleh berulang." });
});
export const hubInput = z.strictObject({
  enabled: z.boolean(), title: z.string().trim().min(2).max(120), subtitle: z.string().trim().max(400), bannerMediaId: nullableId,
  bannerCtaLabel: z.string().trim().max(80), bannerCtaHref: z.string().trim().max(200),
  freeShipEnabled: z.boolean(), freeShipThresholdIdr: amount, percentRounding: z.enum(["floor", "half_up", "ceil"]).default("floor"),
  featuredCollectionIds: z.array(ident).max(20).default([]),
}).superRefine((v, c) => {
  if (v.bannerCtaHref && !isStoreLink(v.bannerCtaHref)) c.addIssue({ code: "custom", path: ["bannerCtaHref"], message: "Pilih produk, koleksi, atau halaman toko ini." });
  if (Boolean(v.bannerCtaHref) !== Boolean(v.bannerCtaLabel)) c.addIssue({ code: "custom", path: ["bannerCtaLabel"], message: "Label dan tujuan tombol harus diisi bersama." });
});

/** A datetime-local is explicitly a Jakarta wall clock, never the host's timezone. */
export function jakartaInstant(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) throw new DomainError("promotion_window", "Isi tanggal dan jam WIB yang valid.");
  const d = new Date(`${value}+07:00`);
  if (!Number.isFinite(d.getTime()) || new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, value.length) !== value) throw new DomainError("promotion_window", "Isi tanggal dan jam WIB yang valid.");
  return d;
}
export const voucherDigest = (code: string) => createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
export const PROMOTION_LOCK = "bukalaris.promotions";
/** Configuration writes take the exclusive lock, checkouts the shared one: edits never interleave with a checkout, checkouts never serialise each other. */
export async function lockPromotions(tx: Executor, storeId: number, mode: "shared" | "exclusive" = "exclusive") {
  const key = sql`hashtext(${PROMOTION_LOCK}), hashtext(${String(storeId)})`;
  await tx.execute(mode === "shared" ? sql`select pg_advisory_xact_lock_shared(${key})` : sql`select pg_advisory_xact_lock(${key})`);
}
const record = (tx: Executor, s: SellerScope, action: string, subjectId: number | string) => tx.insert(auditLog).values({ storeId: s.storeId, actorUserId: s.userId, action, subjectKind: "promotion", subjectId: String(subjectId) });

export async function saveVoucher(scope: SellerScope, raw: unknown, id?: number) {
  requireCap(scope, "promotions.manage");
  const { code: chosen, ...input } = voucherInput.parse(raw);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    await lockPromotions(tx, scope.storeId);
    if (id) {
      if (chosen) throw new DomainError("voucher_code_fixed", "Kode voucher tidak bisa diganti. Buat voucher baru untuk kode lain.");
      const [row] = await tx.update(discount).set(input).where(and(eq(discount.storeId, scope.storeId), eq(discount.id, id))).returning();
      if (!row) throw new DomainError("not_found", "Voucher tidak ditemukan.");
      await record(tx, scope, "promotion.voucher.update", id);
      return row;
    }
    const code = chosen ?? randomBytes(12).toString("hex").toUpperCase();
    const [row] = await tx.insert(discount).values({ ...input, storeId: scope.storeId, code, codeSha256: voucherDigest(code) }).onConflictDoNothing({ target: [discount.storeId, discount.codeSha256] }).returning();
    if (!row) throw new DomainError("voucher_code_taken", "Kode ini sudah dipakai voucher lain di toko ini, termasuk yang sudah berakhir.");
    await record(tx, scope, "promotion.voucher.create", row.id);
    return row;
  });
}
/** The quick switch of the list: only the seller's own on/off, never the window, the quota or the counters. `from`: only when it still stands there ("Urungkan"). */
export async function setPromotionStatus(scope: SellerScope, kind: "voucher" | "flash", id: number, status: "active" | "disabled", from?: "active" | "disabled") {
  requireCap(scope, status === "disabled" ? "promotions.stop" : "promotions.manage");
  const table = kind === "voucher" ? discount : flashSale;
  await withStore(scope.exec, scope.storeId, async (tx) => {
    await lockPromotions(tx, scope.storeId);
    const name = kind === "voucher" ? "Voucher" : "Flash sale";
    const own = and(eq(table.storeId, scope.storeId), eq(table.id, id));
    const [now] = await tx.select({ status: table.status }).from(table).where(own);
    if (!now) throw new DomainError("not_found", `${name} tidak ditemukan.`);
    if (from && now.status !== from) throw new DomainError("conflict", `${name} ini sudah diubah lagi. Cek dulu, lalu ubah langsung di daftarnya.`);
    await tx.update(table).set({ status }).where(own);
    await record(tx, scope, `promotion.${kind}.${status === "active" ? "enable" : "disable"}`, id);
  });
}
export async function saveFlashSale(scope: SellerScope, raw: unknown, id?: number) {
  requireCap(scope, "promotions.manage");
  const { items, ...input } = flashInput.parse(raw);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    await lockPromotions(tx, scope.storeId);
    const [sale] = id ? await tx.update(flashSale).set(input).where(and(eq(flashSale.storeId, scope.storeId), eq(flashSale.id, id))).returning() : await tx.insert(flashSale).values({ ...input, storeId: scope.storeId }).returning();
    if (!sale) throw new DomainError("not_found", "Flash sale tidak ditemukan.");
    const existing = await tx.select().from(flashSaleItem).where(and(eq(flashSaleItem.storeId, scope.storeId), eq(flashSaleItem.flashSaleId, sale.id)));
    if (existing.some((i) => !items.some((v) => v.variantId === i.variantId))) throw new DomainError("promotion_items", "Varian lama harus tetap ada; nonaktifkan flash sale untuk menghentikannya.");
    for (const item of items) {
      const [v] = await tx.select().from(variant).where(and(eq(variant.storeId, scope.storeId), eq(variant.id, item.variantId)));
      // One that was hidden while its sale had not started stays in it, unsold: a sale never loses a variant.
      if (v?.hidden && !existing.some((i) => i.variantId === v.id)) throw new DomainError("variant_hidden", "Varian yang disembunyikan tidak bisa ikut flash sale. Tampilkan dulu di halaman produknya.");
      if (!v || item.salePriceIdr >= v.price) throw new DomainError("promotion_price", "Harga flash sale harus lebih rendah dari harga varian toko ini.");
      await tx.insert(flashSaleItem).values({ ...item, storeId: scope.storeId, flashSaleId: sale.id, productId: v.productId }).onConflictDoUpdate({ target: [flashSaleItem.flashSaleId, flashSaleItem.variantId], set: { salePriceIdr: item.salePriceIdr, stockCap: item.stockCap } });
    }
    await record(tx, scope, "promotion.flash.save", sale.id);
    return sale;
  });
}
export async function savePromoHub(scope: SellerScope, raw: unknown) {
  requireCap(scope, "promotions.manage");
  const { featuredCollectionIds, ...input } = hubInput.parse(raw);
  return withStore(scope.exec, scope.storeId, async (tx) => {
    await lockPromotions(tx, scope.storeId);
    await tx.insert(promoHub).values({ storeId: scope.storeId, ...input }).onConflictDoUpdate({ target: promoHub.storeId, set: input }).catch((err: unknown) => {
      // The image was deleted while this form was open, or was never this store's.
      if ((err as { cause?: { constraint_name?: string } })?.cause?.constraint_name === "promo_hub_banner_fk") throw new DomainError("foreign_media", "Gambar banner sudah tidak ada. Pilih gambar lain.");
      throw err;
    });
    await tx.delete(promoHubCollection).where(eq(promoHubCollection.storeId, scope.storeId));
    if (featuredCollectionIds.length) await tx.insert(promoHubCollection).values([...new Set(featuredCollectionIds)].map((collectionId, position) => ({ storeId: scope.storeId, collectionId, position })));
    await record(tx, scope, "promotion.hub.save", scope.storeId);
  });
}
export async function sellerPromotions(scope: SellerScope) {
  requireCap(scope, "promotions.read");
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [hub] = await tx.select().from(promoHub).where(eq(promoHub.storeId, scope.storeId));
    // `orders` are all orders the voucher was used in, the rows its order filter opens. `givenIdr` leaves out cancelled and returned orders, which cost the
    // store no discount although the use stays counted, unless the buyer ended the order (D-84 item 7, D-124). `salesIdr` is the goods value of the reports: no test order, none cancelled.
    const used = new Map((await tx
      .select({
        id: discountRedemption.discountId,
        orders: sql<number>`count(distinct ${order.id})::int`,
        givenIdr: sql<string>`coalesce(sum(${discountRedemption.goodsDiscountIdr} + ${discountRedemption.shippingDiscountIdr}) filter (where not ${order.testOrder} and ${notInArray(order.status, ["cancelled", "returned"])}), 0)`,
        salesIdr: sql<string>`coalesce(sum(${order.subtotal}) filter (where not ${order.testOrder} and ${ne(order.status, "cancelled")}), 0)`,
      })
      .from(discountRedemption)
      .innerJoin(order, and(eq(order.storeId, discountRedemption.storeId), eq(order.id, discountRedemption.orderId)))
      .where(eq(discountRedemption.storeId, scope.storeId))
      .groupBy(discountRedemption.discountId)).map((r) => [r.id, r]));
    return {
      hub: hub ?? null,
      vouchers: (await tx.select().from(discount).where(eq(discount.storeId, scope.storeId)).orderBy(asc(discount.id))).map((v) => { const u = used.get(v.id); return { ...v, orders: u?.orders ?? 0, discountGivenIdr: Number(u?.givenIdr ?? 0), salesIdr: Number(u?.salesIdr ?? 0) }; }),
      sales: await tx.select().from(flashSale).where(eq(flashSale.storeId, scope.storeId)).orderBy(asc(flashSale.id)),
      items: await tx.select().from(flashSaleItem).where(eq(flashSaleItem.storeId, scope.storeId)).orderBy(asc(flashSaleItem.id)),
      products: await tx.select({ id: product.id, title: product.title, slug: product.slug, catalogId: product.catalogId, status: product.status }).from(product).where(eq(product.storeId, scope.storeId)).orderBy(desc(product.id)),
      variants: await tx.select({ id: variant.id, productId: variant.productId, title: variant.title, price: variant.price, hidden: variant.hidden }).from(variant).where(eq(variant.storeId, scope.storeId)),
      collections: await tx.select({ id: collection.id, title: collection.title, slug: collection.slug, status: collection.status }).from(collection).where(eq(collection.storeId, scope.storeId)).orderBy(desc(collection.id)),
      featured: await tx.select().from(promoHubCollection).where(eq(promoHubCollection.storeId, scope.storeId)).orderBy(asc(promoHubCollection.position)),
    };
  });
}
