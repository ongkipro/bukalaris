import { and, asc, count, desc, eq, getTableColumns, ilike, inArray, max, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { accountStatusEvent, ACCENTS, auditLog, collection, collectionProduct, media, membership, order, page, product, store, user, variant } from "../schema.ts";
import { DomainError, requireCap, type OperatorScope, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { isReservedHostLabel, RESERVED_ROUTE_ROOTS, validClaimableLabel } from "../platform/host.ts";
import { inStore } from "../platform/tenant.ts";
import { lockProduct } from "../seller/commerce/catalog.ts";
import { withPersonalDataAccess } from "../ops/console-access.ts";
import { maskEmail, maskName } from "../ops/accounts-governance.ts";
import { hasPlatformCap, pgCode, requirePlatformCap } from "../ops/capabilities.ts";
import { MEDIA_MAX_PIXELS, MEDIA_PIXELS_MESSAGE, mediaFileKeys, renderedKeys, renderVariants } from "./media-variants.ts";

// M2 content track: store settings/theme (SC-10/11), collections (SC-05/06, SF-02),
// CMS pages (SC-07/08, SF-05), product media (DATA-6) and storefront search (SF-03).
// Every store-owned query filters by scope.storeId; children also carry compound FKs.

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Slug wajib diisi.")
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug hanya huruf kecil, angka dan tanda hubung.");
const publish = z.enum(["draft", "published"]);
const notFound = (what: string) => new DomainError("not_found", `${what} tidak ditemukan.`);

function constraint(err: unknown): string | undefined {
  return (err as { cause?: { constraint_name?: string } })?.cause?.constraint_name;
}

// ---------------------------------------------------------------------------
// Store settings and theme (owner only).
// ---------------------------------------------------------------------------
export type Theme = "responsive" | "mobile";

/** Indonesian numbers only: "0812…", "+62812…", "62812…" → "62812…". */
const whatsapp = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s().-]/g, "").replace(/^\+/, "").replace(/^0/, "62"))
  .refine((s) => s === "" || /^62[0-9]{8,13}$/.test(s), "Nomor WhatsApp harus nomor Indonesia, contoh 0812xxxxxxx.")
  .transform((s) => s || null);

export const storeSettingsInput = z.strictObject({
  name: z.string().trim().min(1, "Nama toko wajib diisi.").max(200),
  description: z.string().trim().max(2000).default(""),
  whatsapp: whatsapp.prefault(""),
  theme: z.enum(["responsive", "mobile"]).default("responsive"),
  accent: z.enum(ACCENTS).default("ink"),
});

/** T-136 (D-69): a store's logo as the shell, the buyer frame and the logo route need it; null when the store has none. */
export type StoreLogo = { version: number; width: number; height: number };
const logoColumns = { version: store.logoVersion, width: store.logoWidth, height: store.logoHeight };
const logoOf = (r: { version: number; width: number | null; height: number | null }): StoreLogo | null =>
  r.width === null || r.height === null ? null : { version: r.version, width: r.width, height: r.height };
/** The stored files of a logo, as `mediaFile` and `mediaFileKeys` take them (media-variants.ts). */
export const logoRef = (storeId: number, logo: StoreLogo) => ({ storeId, id: logo.version, width: logo.width, logo: true });

export async function getStoreSettings(scope: SellerScope) {
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ name: store.name, slug: store.slug, description: store.description, whatsapp: store.whatsapp, theme: store.theme, accent: store.accent, ...logoColumns })
      .from(store)
      .where(eq(store.id, scope.storeId));
    const { version, width, height, ...settings } = row!;
    return { ...settings, logo: logoOf({ version, width, height }) };
  });
}

/**
 * T-136 review finding 2: a Settings write waits at most 5 s for the store row (`lockProduct`'s bound), then answers busy. Every order
 * holds the row shared while it is placed (`placeOrder`), so during a rush an unbounded wait could hold the seller's request and a pooled
 * connection for as long as orders keep coming.
 */
export const STORE_BUSY = "Toko sedang menerima pesanan pembeli. Coba simpan lagi beberapa detik lagi.";

export async function updateStoreSettings(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "settings.manage"); // owner only; refused while the subscription is past due (T-50), like every Seller Admin write
  const input = storeSettingsInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    await lockProduct(tx, () => tx.update(store).set(input).where(eq(store.id, scope.storeId)), STORE_BUSY);
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `store.settings:${input.theme}` });
  });
}

/**
 * T-136 (D-69): replace the store's logo. The bytes are sniffed, bounded and rendered like a product image (SEC-8, D-54) before
 * any lock. One transaction then takes the next version under the store row (so two committed uploads never share one), writes the
 * files through `persist` and records them. Returns the new logo and the previous logo's files, which the caller removes after the commit.
 *
 * Review finding 1: when writing or recording fails, `discard` removes this attempt's files while the store row is still held. An
 * upload that then takes the same version (this one rolls back) can never lose its files to this cleanup. A failed COMMIT leaves them:
 * live if the commit happened after all, otherwise replaced by the next attempt of that version (`writeLogo` replaces a file).
 * Review finding 2: FOR NO KEY UPDATE, which still serializes the store's writers but lets new carts, orders and audit rows of the store
 * (their foreign-key checks take FOR KEY SHARE) go on while the files are written; the wait for it is bounded (`STORE_BUSY`).
 */
export async function setStoreLogo(
  scope: SellerScope,
  bytes: Uint8Array,
  persist: (files: { key: string; bytes: Uint8Array }[]) => Promise<void> = async () => {},
  discard: (keys: string[]) => Promise<void> = async () => {},
): Promise<{ logo: StoreLogo; stale: string[] }> {
  requireCap(scope, "settings.manage");
  const img = validateImage(bytes);
  if (img.width * img.height > MEDIA_MAX_PIXELS) throw new DomainError("too_many_pixels", MEDIA_PIXELS_MESSAGE);
  const out = await renderVariants(bytes, scope.storeId);
  return inStore(scope, async ({ exec: tx }) => {
    const [before] = await lockProduct(tx, () => tx.select(logoColumns).from(store).where(eq(store.id, scope.storeId)).for("no key update"), STORE_BUSY);
    const logo = { version: before!.version + 1, width: out.width, height: out.height };
    await tx.update(store).set({ logoVersion: logo.version, logoWidth: logo.width, logoHeight: logo.height }).where(eq(store.id, scope.storeId));
    const files = renderedKeys({ storeId: scope.storeId, id: logo.version, logo: true }, out);
    try {
      await persist(files);
      await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `store.logo:${logo.version}` });
    } catch (err) {
      await discard(files.map((f) => f.key)).catch(() => undefined); // the failure itself is what the seller needs to see
      throw err;
    }
    const old = logoOf(before!);
    return { logo, stale: old ? mediaFileKeys(logoRef(scope.storeId, old)) : [] };
  });
}

/** T-136: remove the store's logo (the shell shows the name again). Returns its files, which the caller removes after the commit. */
export async function removeStoreLogo(scope: SellerScope): Promise<string[]> {
  requireCap(scope, "settings.manage");
  return inStore(scope, async ({ exec: tx }) => {
    const [before] = await lockProduct(tx, () => tx.select(logoColumns).from(store).where(eq(store.id, scope.storeId)).for("no key update"), STORE_BUSY);
    const old = logoOf(before!);
    if (!old) return [];
    // The version stays, so the next logo takes a new one and never a key whose file may still be cached.
    await tx.update(store).set({ logoWidth: null, logoHeight: null }).where(eq(store.id, scope.storeId));
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: "store.logo:removed" });
    return mediaFileKeys(logoRef(scope.storeId, old));
  });
}

// ---------------------------------------------------------------------------
// Collections.
// ---------------------------------------------------------------------------
const productIds = z
  .array(z.coerce.number().int().positive())
  .max(500)
  .transform((ids) => [...new Set(ids)]);

export const collectionInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  slug,
  description: z.string().trim().max(2000).default(""),
  status: publish.default("draft"),
  productIds: productIds.default([]),
});
export type CollectionInput = z.input<typeof collectionInput>;

export async function listCollections(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({
        id: collection.id,
        title: collection.title,
        slug: collection.slug,
        status: collection.status,
        products: count(collectionProduct.productId),
      })
      .from(collection)
      .leftJoin(collectionProduct, eq(collectionProduct.collectionId, collection.id))
      .where(eq(collection.storeId, scope.storeId))
      .groupBy(collection.id)
      .orderBy(desc(collection.id));
  });
}

export async function getCollection(scope: SellerScope, collectionId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select()
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.id, collectionId)));
    if (!row) return null;
    const members = await scope.exec
      .select({ productId: collectionProduct.productId })
      .from(collectionProduct)
      .where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.collectionId, collectionId)))
      .orderBy(asc(collectionProduct.position));
    return { ...row, productIds: members.map((m) => m.productId) };
  });
}

/** Replace the ordered membership; every product must belong to this store (checked, and FK-enforced). */
async function setMembers(tx: SellerScope["exec"], scope: SellerScope, collectionId: number, ids: number[]) {
  if (ids.length > 0) {
    const owned = await tx
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.storeId, scope.storeId), inArray(product.id, ids)));
    if (owned.length !== ids.length) throw new DomainError("foreign_product", "Produk tidak ditemukan di toko ini.");
  }
  await tx.delete(collectionProduct).where(and(eq(collectionProduct.storeId, scope.storeId), eq(collectionProduct.collectionId, collectionId)));
  if (ids.length > 0) {
    await tx.insert(collectionProduct).values(ids.map((productId, position) => ({ collectionId, storeId: scope.storeId, productId, position })));
  }
}

function collectionError(err: unknown): never {
  if (constraint(err) === "collection_store_slug_uq") throw new DomainError("slug_taken", "Slug sudah dipakai koleksi lain di toko ini.");
  if (constraint(err) === "collection_product_product_fk") throw new DomainError("foreign_product", "Produk tidak ditemukan di toko ini.");
  throw err;
}

export async function createCollection(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  const { productIds: ids, ...input } = collectionInput.parse(raw);
  try {
    return await inStore(scope, async ({ exec: tx }) => {
      const [c] = await tx.insert(collection).values({ ...input, storeId: scope.storeId }).returning({ id: collection.id });
      await setMembers(tx, scope, c!.id, ids);
      return c!.id;
    });
  } catch (err) {
    collectionError(err);
  }
}

export async function updateCollection(scope: SellerScope, collectionId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const { productIds: ids, ...input } = collectionInput.parse(raw);
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const updated = await tx
        .update(collection)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(collection.storeId, scope.storeId), eq(collection.id, collectionId)))
        .returning({ id: collection.id });
      if (updated.length === 0) throw notFound("Koleksi");
      await setMembers(tx, scope, collectionId, ids);
    });
  } catch (err) {
    collectionError(err);
  }
}

// ---------------------------------------------------------------------------
// CMS pages.
// ---------------------------------------------------------------------------
/** Storefront and platform routes a page can never claim (DATA-6 "reserved routes"). */
export const RESERVED_PAGE_SLUGS = new Set(Object.keys(RESERVED_ROUTE_ROOTS));

export const pageInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  slug: slug.refine((s) => !RESERVED_PAGE_SLUGS.has(s), "Slug ini dicadangkan untuk rute toko."),
  body: z.string().max(50_000).default(""),
  status: publish.default("draft"),
});
export type PageInput = z.input<typeof pageInput>;

/**
 * SC-08 save (D-48). `save` keeps the edit as the working draft and never touches the live snapshot; `publish` saves and
 * copies the draft to the live snapshot (`discardPageDraft` and `unpublishPage` are the other two transitions).
 * The slug is the page's address and applies on every save, like a product slug.
 */
export const pageSave = pageInput.omit({ status: true }).extend({ intent: z.enum(["save", "publish"]).default("save") });
export const PAGE_STALE_EDIT = "Halaman ini sudah diubah di tempat lain setelah Anda membukanya. Formulir sekarang menampilkan versi terbaru; ulangi perubahan Anda.";

function pageError(err: unknown): never {
  if (constraint(err) === "page_store_slug_uq") throw new DomainError("slug_taken", "Slug sudah dipakai halaman lain di toko ini.");
  throw err;
}

/** The working draft differs from the last published version (shown live while `status` is published). */
const pageDraftAhead = sql<boolean>`(${page.publishedTitle} is not null and (${page.title} is distinct from ${page.publishedTitle} or ${page.body} is distinct from ${page.publishedBody}))`;

export async function listPages(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: page.id, title: page.title, slug: page.slug, status: page.status, draftAhead: pageDraftAhead, updatedAt: page.updatedAt })
      .from(page)
      .where(eq(page.storeId, scope.storeId))
      .orderBy(desc(page.id));
  });
}

export async function getPage(scope: SellerScope, pageId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ ...getTableColumns(page), draftAhead: pageDraftAhead })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
    return row ?? null;
  });
}

export async function createPage(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const input = pageInput.parse(raw);
    const live = input.status === "published" ? { publishedTitle: input.title, publishedBody: input.body, publishedAt: new Date() } : {};
    try {
      const [p] = await scope.exec.insert(page).values({ ...input, ...live, storeId: scope.storeId }).returning({ id: page.id });
      return p!.id;
    } catch (err) {
      pageError(err);
    }
  });
}

/** Lock the page row and refuse a save made from a form rendered before the last change (same rule as SC-03, D-44). */
async function lockPage(exec: SellerScope["exec"], storeId: number, pageId: number, expectedUpdatedAt: string | undefined) {
  const expected = expectedUpdatedAt ? new Date(expectedUpdatedAt) : null;
  if (expected && Number.isNaN(expected.getTime())) throw new DomainError("stale_edit", PAGE_STALE_EDIT);
  const [row] = await exec.select().from(page).where(and(eq(page.storeId, storeId), eq(page.id, pageId))).for("update");
  if (!row) throw notFound("Halaman");
  if (expected && row.updatedAt.getTime() !== expected.getTime()) throw new DomainError("stale_edit", PAGE_STALE_EDIT);
  return row;
}

export async function updatePage(scope: SellerScope, pageId: number, raw: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  const { intent, ...draft } = pageSave.parse(raw);
  return inStore(scope, async (scope) => {
    await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    const now = new Date();
    const live = intent === "publish" ? { status: "published" as const, publishedTitle: draft.title, publishedBody: draft.body, publishedAt: now } : {};
    try {
      await scope.exec
        .update(page)
        .set({ ...draft, ...live, updatedAt: now })
        .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
    } catch (err) {
      pageError(err);
    }
  });
}

/** Throw the working draft away: title and body return to the last published version (also after an unpublish). */
export async function discardPageDraft(scope: SellerScope, pageId: number, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const row = await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    if (row.publishedTitle === null || row.publishedBody === null)
      throw new DomainError("not_published", "Halaman ini belum pernah diterbitkan, jadi tidak ada versi terbit untuk dikembalikan.");
    await scope.exec
      .update(page)
      .set({ title: row.publishedTitle, body: row.publishedBody, updatedAt: new Date() })
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
  });
}

/** Take the page off the storefront. The draft and the last published version both stay (publish again or discard later). */
export async function unpublishPage(scope: SellerScope, pageId: number, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    await lockPage(scope.exec, scope.storeId, pageId, opts.expectedUpdatedAt);
    await scope.exec
      .update(page)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(page.storeId, scope.storeId), eq(page.id, pageId)));
  });
}

// ---------------------------------------------------------------------------
// Product media. Bytes are sniffed, never trusted from the file name or declared type
// (SEC-8), and bounded before sharp renders the stored widths (D-54, media-variants.ts).
// ---------------------------------------------------------------------------
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_MAX_PER_PRODUCT = 10;
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export const mediaExt: Record<ImageMime, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const be16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const le16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const le24 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** Content sniffing + header dimensions for jpg/png/webp; null for anything else. */
export function sniffImage(b: Uint8Array): { mime: ImageMime; width: number; height: number } | null {
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") {
    return { mime: "image/png", width: (be16(b, 16) << 16) | be16(b, 18), height: (be16(b, 20) << 16) | be16(b, 22) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length && b[i] === 0xff) {
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: "image/jpeg", width: be16(b, i + 7), height: be16(b, i + 5) };
      }
      i += 2 + be16(b, i + 2);
    }
    return null;
  }
  if (b.length >= 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const chunk = ascii(b, 12, 4);
    if (chunk === "VP8 ") return { mime: "image/webp", width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
    if (chunk === "VP8L") {
      const w = 1 + (((b[22]! & 0x3f) << 8) | b[21]!);
      const h = 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6));
      return { mime: "image/webp", width: w, height: h };
    }
    if (chunk === "VP8X") return { mime: "image/webp", width: 1 + le24(b, 24), height: 1 + le24(b, 27) };
  }
  return null;
}

/** Throws a DomainError unless the bytes are a bounded jpg/png/webp image. */
export function validateImage(b: Uint8Array) {
  if (b.length === 0) throw new DomainError("empty_file", "Pilih berkas gambar.");
  if (b.length > MEDIA_MAX_BYTES) throw new DomainError("too_large", "Ukuran gambar maksimal 5 MB.");
  const img = sniffImage(b);
  if (!img) throw new DomainError("bad_type", "Berkas harus gambar JPG, PNG atau WebP.");
  if (img.width < 1 || img.height < 1 || img.width > 10_000 || img.height > 10_000) {
    throw new DomainError("bad_dims", "Dimensi gambar tidak valid (maksimal 10000 px).");
  }
  return { ...img, bytes: b.length };
}

/** Key of an uploaded original as stored before D-54 (never written now; removed with its row). */
export const mediaKey = (m: { storeId: number; id: number; mime: ImageMime }) => `${m.storeId}/${m.id}.${mediaExt[m.mime]}`;

const alt = z.string().trim().max(300);

export async function listProductMedia(scope: SellerScope, productId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: media.id, storeId: media.storeId, alt: media.alt, mime: media.mime, width: media.width, height: media.height, position: media.position })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId)))
      .orderBy(asc(media.position), asc(media.id));
  });
}

/**
 * Insert the metadata row for validated bytes. Sniffing, the byte, side and pixel caps and the
 * per-product count run before sharp renders the stored widths; `persist(files)` writes them inside
 * the insert transaction, so a failed write leaves no orphan row. The row keeps the upload's type and
 * size and its upright dimensions.
 */
export async function addProductMedia(
  scope: SellerScope,
  productId: number,
  bytes: Uint8Array,
  rawAlt: unknown,
  persist: (files: { key: string; bytes: Uint8Array }[]) => Promise<void> = async () => {},
) {
  requireCap(scope, "catalog.write");
  const img = validateImage(bytes);
  if (img.width * img.height > MEDIA_MAX_PIXELS) throw new DomainError("too_many_pixels", MEDIA_PIXELS_MESSAGE);
  const altText = alt.parse(rawAlt ?? "");
  const nextPosition = async (tx: SellerScope["exec"]) => {
    const [owned] = await tx.select({ id: product.id }).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)));
    if (!owned) throw notFound("Produk");
    const [{ n, last }] = (await tx
      .select({ n: count(), last: max(media.position) })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId)))) as [{ n: number; last: number | null }];
    if (n >= MEDIA_MAX_PER_PRODUCT) throw new DomainError("too_many", `Maksimal ${MEDIA_MAX_PER_PRODUCT} gambar per produk.`);
    return (last ?? -1) + 1;
  };
  await inStore(scope, ({ exec }) => nextPosition(exec)); // refuse a foreign product or an 11th image before the render (SEC-8)
  const out = await renderVariants(bytes, scope.storeId);
  return inStore(scope, async ({ exec: tx }) => {
    const position = await nextPosition(tx);
    const [m] = await tx
      .insert(media)
      .values({ storeId: scope.storeId, productId, position, alt: altText, mime: img.mime, bytes: img.bytes, width: out.width, height: out.height })
      .returning({ id: media.id });
    const files = renderedKeys({ storeId: scope.storeId, id: m!.id }, out);
    await persist(files);
    return { id: m!.id, width: out.width, height: out.height, keys: files.map((f) => f.key) };
  });
}

export async function updateMediaAlt(scope: SellerScope, mediaId: number, rawAlt: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const updated = await scope.exec
      .update(media)
      .set({ alt: alt.parse(rawAlt ?? "") })
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)))
      .returning({ id: media.id });
    if (updated.length === 0) throw notFound("Gambar");
  });
}

/** Swap positions with the previous image (make it the cover sooner). */
export async function moveMediaUp(scope: SellerScope, mediaId: number): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    const [m] = await tx.select().from(media).where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)));
    if (!m) throw notFound("Gambar");
    const siblings = await tx
      .select({ id: media.id, position: media.position })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, m.productId)))
      .orderBy(asc(media.position), asc(media.id));
    const i = siblings.findIndex((s) => s.id === mediaId);
    if (i <= 0) return;
    // Renumber densely so swaps stay well-defined even after deletions.
    [siblings[i - 1], siblings[i]] = [siblings[i]!, siblings[i - 1]!];
    for (const [position, s] of siblings.entries()) {
      await tx.update(media).set({ position }).where(and(eq(media.storeId, scope.storeId), eq(media.id, s.id)));
    }
  });
}

/** Delete the row; returns its storage keys (every width, and a pre-D-54 original) so the caller can unlink the files. */
export async function removeProductMedia(scope: SellerScope, mediaId: number): Promise<string[]> {
  requireCap(scope, "catalog.write");
  return inStore(scope, async (scope) => {
    const [m] = await scope.exec
      .delete(media)
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)))
      .returning({ id: media.id, storeId: media.storeId, mime: media.mime, width: media.width })
      .catch((err: unknown) => {
        // T-46: the promo hub banner (`promo_hub_banner_fk`) still points at this image; refuse in words, not a raw FK error.
        if (pgCode(err) === "23503") throw new DomainError("media_in_use", "Gambar ini dipakai sebagai banner halaman promo. Ganti atau hapus banner di Promosi dulu.");
        throw err;
      });
    if (!m) throw notFound("Gambar");
    return [...mediaFileKeys(m), mediaKey(m)];
  });
}

// ---------------------------------------------------------------------------
// Storefront reads: only this store's published content.
// ---------------------------------------------------------------------------
/** What a storefront `<img>` needs; the URL and its widths follow from id and width (media-variants.ts). */
export type Cover = { id: number; alt: string; width: number; height: number };
const coverOf = (m: Cover): Cover => ({ id: m.id, alt: m.alt, width: m.width, height: m.height });

/** Store profile for the storefront shell (theme, description, WhatsApp) and its brand tokens (accent, logo; T-136). */
export async function getStorefrontStore(scope: StorefrontScope) {
  return inStore(scope, async (scope) => {
    const [row] = await scope.exec
      .select({ description: store.description, whatsapp: store.whatsapp, theme: store.theme, accent: store.accent, ...logoColumns })
      .from(store)
      .where(eq(store.id, scope.storeId));
    const { version, width, height, ...profile } = row!;
    return { ...profile, logo: logoOf({ version, width, height }) };
  });
}

/** Published metadata for the media route handler (its file comes from `mediaFile`); null when the image is not this store's. */
export async function getPublicMedia(scope: StorefrontScope, mediaId: number) {
  return inStore(scope, async (scope) => {
    const [m] = await scope.exec
      .select({ id: media.id, storeId: media.storeId, width: media.width, productStatus: product.status })
      .from(media)
      .innerJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(media.storeId, scope.storeId), eq(media.id, mediaId)));
    return m ?? null;
  });
}

/** Cover image (position 0) per product for listings. */
export async function coverImages(scope: StorefrontScope | SellerScope, ids: number[]): Promise<Map<number, Cover>> {
  return inStore(scope, async (scope) => {
    const out = new Map<number, Cover>();
    if (ids.length === 0) return out;
    const rows = await scope.exec
      .select({ id: media.id, storeId: media.storeId, productId: media.productId, alt: media.alt, mime: media.mime, width: media.width, height: media.height })
      .from(media)
      .where(and(eq(media.storeId, scope.storeId), inArray(media.productId, ids)))
      .orderBy(asc(media.position), asc(media.id));
    for (const r of rows) if (!out.has(r.productId)) out.set(r.productId, coverOf(r));
    return out;
  });
}

/** All images of one published product, in order. */
export async function publishedProductImages(scope: StorefrontScope, productId: number): Promise<Cover[]> {
  return inStore(scope, async (scope) => {
    const rows = await scope.exec
      .select({ id: media.id, storeId: media.storeId, alt: media.alt, mime: media.mime, width: media.width, height: media.height })
      .from(media)
      .innerJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(media.storeId, scope.storeId), eq(media.productId, productId), eq(product.status, "active")))
      .orderBy(asc(media.position), asc(media.id));
    return rows.map(coverOf);
  });
}

export async function listPublishedCollections(scope: StorefrontScope) {
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: collection.id, title: collection.title, slug: collection.slug, description: collection.description })
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.status, "published")))
      .orderBy(asc(collection.id));
  });
}

const sellable = (scope: StorefrontScope) => and(eq(product.storeId, scope.storeId), eq(product.status, "active"));
const card = { id: product.id, catalogId: product.catalogId, title: product.title, slug: product.slug, minPrice: sql<number | null>`min(${variant.price})`.mapWith(Number) };

/** SF-03/SF-04 sort (`?sort=`): `default` keeps the collection order (or A–Z in search); anything unknown falls back to it. */
export const PRODUCT_SORTS = ["default", "price_asc", "price_desc", "newest"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];
export const toProductSort = (v: unknown): ProductSort => ((PRODUCT_SORTS as readonly unknown[]).includes(v) ? (v as ProductSort) : "default");
/**
 * A storefront list order: a sort key and its direction, then a tiebreak, so the order is stable between requests (D-46) and a
 * keyset page can resume after any row (D-51). Price is the lowest variant price; `newest` keys on `created_at` in whole
 * microseconds, the exact value a cursor carries. Sorted lists break ties on the public catalog id, which follows creation
 * order like the id, so no database id reaches a storefront cursor (D-8); the Storefront API's unsorted list keys on the
 * product id itself (`byId`, D-47).
 */
type ListOrder = { key: SQL; desc: boolean; tie: SQL; tieDesc: boolean };
const listOrder = (sort: ProductSort, fallback: SQL): ListOrder => {
  const tie = sql`${product.catalogId}`;
  if (sort === "price_asc") return { key: sql`min(${variant.price})`, desc: false, tie, tieDesc: false };
  if (sort === "price_desc") return { key: sql`min(${variant.price})`, desc: true, tie, tieDesc: false };
  if (sort === "newest") return { key: sql`(extract(epoch from ${product.createdAt}) * 1000000)::bigint`, desc: true, tie, tieDesc: true };
  return { key: fallback, desc: false, tie, tieDesc: false };
};
const byId: ListOrder = { key: sql`${product.id}`, desc: false, tie: sql`${product.id}`, tieDesc: false };
const orderOf = (o: ListOrder) => [o.desc ? desc(o.key) : asc(o.key), o.tieDesc ? desc(o.tie) : asc(o.tie)];
/**
 * Rows strictly after `(key, tie)` in order `o`. The first conjunct (`key >= K`, `<= K` descending) is the bound an index can
 * seek on: inside the OR alone the planner filtered every earlier row (D-51 review). The OR is the exact keyset. Cursor values
 * are compared as bigint, so a forged one cannot overflow an integer column.
 */
const afterRow = (o: ListOrder, key: string, tie: string) => {
  const k = sql`${key}::bigint`;
  return and(
    o.desc ? sql`${o.key} <= ${k}` : sql`${o.key} >= ${k}`,
    or(o.desc ? sql`${o.key} < ${k}` : sql`${o.key} > ${k}`, and(sql`${o.key} = ${k}`, o.tieDesc ? sql`${o.tie} < ${tie}::bigint` : sql`${o.tie} > ${tie}::bigint`)),
  );
};

/** Published collection of this store (SF-02 header and title); its products come a page at a time from `listPublishedProductPage`. */
export async function getPublishedCollection(scope: StorefrontScope, slugValue: string) {
  return inStore(scope, async (scope) => {
    const [c] = await scope.exec
      .select({ id: collection.id, title: collection.title, slug: collection.slug, description: collection.description })
      .from(collection)
      .where(and(eq(collection.storeId, scope.storeId), eq(collection.status, "published"), eq(collection.slug, slugValue)));
    return c ?? null;
  });
}

export async function listPublishedPages(scope: StorefrontScope) {
  return inStore(scope, async (scope) => {
    return scope.exec
      .select({ id: page.id, title: sql<string>`${page.publishedTitle}`, slug: page.slug })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.status, "published")))
      .orderBy(asc(page.id));
  });
}

export async function getPublishedPage(scope: StorefrontScope, slugValue: string) {
  return inStore(scope, async (scope) => {
    const [p] = await scope.exec
      // The live snapshot only (D-48): a saved draft of a published page never reaches the storefront.
      .select({ id: page.id, title: sql<string>`${page.publishedTitle}`, slug: page.slug, body: sql<string>`${page.publishedBody}`, publishedAt: page.publishedAt })
      .from(page)
      .where(and(eq(page.storeId, scope.storeId), eq(page.status, "published"), eq(page.slug, slugValue)));
    return p ?? null;
  });
}

export const SEARCH_LIMIT = 24;
const searchQuery = z.string().trim().max(100);
// lazy: ILIKE is enough for catalogs of hundreds of products; upgrade to tsvector + GIN when sellers exceed that.
const matchesText = (q: string) => {
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(ilike(product.title, pattern), ilike(product.description, pattern));
};

/** Case-insensitive substring search over title/description of this store's active products; bounded. */
export async function searchPublishedProducts(scope: StorefrontScope, rawQ: unknown, sort: ProductSort = "default") {
  return inStore(scope, async (scope) => {
    const q = searchQuery.parse(typeof rawQ === "string" ? rawQ : "");
    if (q.length === 0) return { q, products: [] };
    const products = await scope.exec
      .select(card)
      .from(product)
      .innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id)))
      .where(and(sellable(scope), matchesText(q)))
      .groupBy(product.id)
      .orderBy(...orderOf(listOrder(sort, sql`${product.title}`)))
      .limit(SEARCH_LIMIT);
    return { q, products };
  });
}

/**
 * One keyset page of this store's active products, so a cursor stays valid while the seller adds or archives products: the
 * Storefront API v1 list (T-16, HTTP-05) and the storefront home and collection grids (SF-01/SF-02, D-51). `q` uses the SF-03
 * search match; `collection` narrows to one published collection (404 when there is none) and its header comes back with the
 * page. Without `sort` the order is the product id and the cursor is the last id (D-47); with `sort` the order is D-46's
 * (`default`: the collection order) and the cursor is opaque and bound to that sort and collection. Every bad value, cursor
 * included, is a ZodError: the API route answers 400, the storefront shows the first page.
 */
export const productPageQuery = z.object({
  limit: z.coerce.number().int("limit harus bilangan bulat.").min(1, "limit minimal 1.").max(100, "limit maksimal 100.").default(25),
  cursor: z.string().regex(/^[1-9][0-9]{0,14}$/, "cursor tidak valid.").optional(), // ≤ 15 digits: always a safe integer
  q: searchQuery.optional(),
  collection: slug.optional(),
});
const sortedPageQuery = productPageQuery.extend({ cursor: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/, "cursor tidak valid.").optional() });

/**
 * D-51 cursor of a sorted page: base64url of `<sort>.<collection slug, empty store-wide>.<sort key>.<catalog id>` of the last
 * row. No database id (D-8); a slug never contains a dot. Unsigned: the store comes from the scope, so a forged value only picks
 * a starting point in this store's list.
 */
const sortCursor = (sort: ProductSort, collection: string, key: string, catalogId: string) => Buffer.from(`${sort}.${collection}.${key}.${catalogId}`).toString("base64url");
/** The row a sorted cursor resumes after; null when it is malformed or was issued for another sort or collection. */
function readSortCursor(raw: string, sort: ProductSort, collection: string) {
  // Key: at most 18 digits, always inside bigint. Catalog id: the shape `isCatalogId` (catalog.ts) accepts.
  const m = /^([a-z_]+)\.([a-z0-9-]*)\.(-?[0-9]{1,18})\.([1-9][0-9]{4,17})$/.exec(Buffer.from(raw, "base64url").toString());
  return m && m[1] === sort && m[2] === collection ? { key: m[3]!, tie: m[4]! } : null;
}

export async function listPublishedProductPage(scope: StorefrontScope, raw: unknown, sort?: ProductSort) {
  const input = (sort ? sortedPageQuery : productPageQuery).parse(raw);
  return inStore(scope, async (scope) => {
    const c = input.collection ? await getPublishedCollection(scope, input.collection) : null;
    if (input.collection && !c) throw new DomainError("not_found", "Koleksi tidak ditemukan.");
    // Store-wide, the `default` sort falls back to the catalog id: the cursor key never carries a database id (D-8).
    const o = sort ? listOrder(sort, c ? sql`${collectionProduct.position}` : sql`${product.catalogId}`) : byId;
    const from = !input.cursor ? undefined : sort ? readSortCursor(input.cursor, sort, c?.slug ?? "") : { key: input.cursor, tie: input.cursor };
    if (from === null) throw new z.ZodError([{ code: "custom", path: ["cursor"], message: "cursor tidak valid.", input: input.cursor }]);
    let rows = scope.exec
      .select({ ...card, sortKey: sql<string>`${o.key}`.mapWith(String) })
      .from(product)
      .innerJoin(variant, and(eq(variant.storeId, product.storeId), eq(variant.productId, product.id)))
      .$dynamic();
    if (c) rows = rows.innerJoin(collectionProduct, and(eq(collectionProduct.storeId, product.storeId), eq(collectionProduct.collectionId, c.id), eq(collectionProduct.productId, product.id)));
    const found = await rows
      .where(and(sellable(scope), input.q ? matchesText(input.q) : undefined))
      .groupBy(product.id, ...(c ? [collectionProduct.position] : []))
      .having(from && afterRow(o, from.key, from.tie))
      .orderBy(...orderOf(o))
      .limit(input.limit + 1);
    const products = found.slice(0, input.limit);
    const last = found.length > input.limit ? products.at(-1)! : null;
    return { collection: c, products, nextCursor: last && (sort ? sortCursor(sort, c?.slug ?? "", last.sortKey, last.catalogId) : String(last.id)) };
  });
}

// ---------------------------------------------------------------------------
// Super Admin store detail and creation (SA-03). Cross-store reads need an OperatorScope.
// ---------------------------------------------------------------------------
export const storeCreateInput = z.strictObject({
  slug: slug
    .max(63)
    .refine((s) => !isReservedHostLabel(s) && validClaimableLabel(s), "Slug toko ini dicadangkan oleh platform."),
  name: z.string().trim().min(1, "Nama toko wajib diisi.").max(200),
  ownerEmail: z.email("Email pemilik tidak valid.").trim().toLowerCase(),
});

/** Create a store whose first owner is an existing user chosen by email (invitations are another track). */
export async function createStoreForOwnerEmail(op: OperatorScope, raw: unknown): Promise<number> {
  await requirePlatformCap(op, "tenants.manage");
  const input = storeCreateInput.parse(raw);
  const [owner] = await op.exec.select({ id: user.id }).from(user).where(eq(user.email, input.ownerEmail));
  if (!owner) throw new DomainError("owner_not_found", "Tidak ada pengguna dengan email itu.");
  try {
    return await op.exec.transaction(async (tx) => {
      const [s] = await tx.insert(store).values({ slug: input.slug, name: input.name }).returning({ id: store.id });
      await tx.insert(membership).values({ storeId: s!.id, userId: owner.id, role: "owner" });
      await tx.insert(auditLog).values({ actorUserId: op.userId, storeId: s!.id, action: "store.create", reason: `owner ${maskEmail(input.ownerEmail)}` }); // PRIV-9: an audit reason never carries a raw contact
      await tx.insert(accountStatusEvent).values({ subjectKind: "store", subjectId: String(s!.id), fromStatus: null, toStatus: "active", reasonCode: "store_created", actorUserId: op.userId });
      return s!.id;
    });
  } catch (err) {
    if (constraint(err) === "store_slug_unique") throw new DomainError("slug_taken", "Slug toko sudah dipakai.");
    throw err;
  }
}

/** Needs `tenants.read`; the audit rows are included only for an operator who also holds `audit.read` (otherwise `audit` is null). */
export async function getStoreDetail(op: OperatorScope, storeId: number) {
  await requirePlatformCap(op, "tenants.read");
  const [s] = await op.exec.select().from(store).where(eq(store.id, storeId));
  if (!s) return null;
  const n = async (table: typeof product | typeof order | typeof membership | typeof collection | typeof page | typeof media) => {
    const [{ c }] = (await op.exec.select({ c: count() }).from(table).where(eq(table.storeId, storeId))) as [{ c: number }];
    return c;
  };
  const [products, orders, members, collections, pages, images] = await Promise.all([n(product), n(order), n(membership), n(collection), n(page), n(media)]);
  // PRIV-9: the team summary carries masked contact only (masked in the data layer), and the read is recorded as a masked access event.
  const owners = await withPersonalDataAccess(op, { capability: "tenants.read", targetKind: "store", targetId: String(storeId), fieldClass: "email", purposeCode: "support_case", reason: "ringkasan tim di detail toko", accessLevel: "masked" }, async (tx) => {
    const rows = await tx
      .select({ userId: user.id, email: user.email, name: user.name, role: membership.role })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.userId))
      .where(eq(membership.storeId, storeId))
      .orderBy(asc(membership.role), asc(user.email));
    return rows.map((r) => ({ userId: r.userId, email: maskEmail(r.email), name: maskName(r.name), role: r.role }));
  });
  const audit = (await hasPlatformCap(op, "audit.read")) ? await op.exec.select().from(auditLog).where(eq(auditLog.storeId, storeId)).orderBy(desc(auditLog.id)).limit(20) : null;
  return { ...s, counts: { products, orders, members, collections, pages, images }, members: owners, audit };
}
