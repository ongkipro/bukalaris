import { and, asc, desc, eq, inArray, isNull, like, or } from "drizzle-orm";
import { z } from "zod";
import { RESERVED_ROUTE_ROOTS } from "../platform/host.ts";
import { type Cover } from "./content.ts";
import { freeSlug } from "./page-starters.ts";
import { ACCENTS, auditLog, landingPage, landingPageRevision, media, product, variant } from "../schema.ts";
import { DomainError, requireCap, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { flashPricesIn } from "../promotions/storefront.ts";

// M2 landing track (T-42, PR-9, ARCH-4, UI-6). A landing page is store-owned content with its
// own presentation: a versioned JSON document of typed blocks plus design settings, saved as
// immutable revisions. The page row points at the latest draft and at the published revision;
// the public route reads only the published pointer. Commerce stays in the commerce core: the
// order block names one product, the storefront cart and hosted checkout do the rest.

export { LANDING_STATUSES, type LandingStatus } from "../schema.ts";

// ── Document (schema version 1) ────────────────────────────────────────────────────────────
export const LANDING_SCHEMA_VERSION = 1;
/** Small accent palette; the renderer maps a token to CSS variables (no inline styles under the nonce CSP). */
/** The landing pages share the store palette (T-136, D-69). */
export const LP_ACCENTS = ACCENTS;
export type LpAccent = (typeof LP_ACCENTS)[number];
export const LP_FONT_SCALES = ["compact", "regular", "large"] as const;
export type LpFontScale = (typeof LP_FONT_SCALES)[number];
export const LP_MAX_BLOCKS = 30;

const blockId = z.string().regex(/^[a-z0-9]{4,40}$/);
const short = (max: number) => z.string().trim().max(max);
const required = (max: number, msg: string) => z.string().trim().min(1, msg).max(max);
const mediaRef = z.coerce.number().int().positive().nullable();
const items = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item).min(1, "Minimal satu item.").max(max);

/** A YouTube link in any usual form, or the video id itself; null when it is neither. */
export function youtubeId(raw: string): string | null {
  const text = raw.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  const id = host === "youtu.be" ? url.pathname.split("/")[1] : ["youtube.com", "youtube-nocookie.com"].includes(host) ? (url.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1]) : undefined;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const pointList = <T extends string>(type: T, max = 8) =>
  z.strictObject({
    id: blockId,
    type: z.literal(type),
    title: short(120).default(""),
    items: items(z.strictObject({ title: required(120, "Judul item wajib diisi."), body: short(400).default("") }), max),
  });

export const blockSchemas = {
  hero: z.strictObject({
    id: blockId,
    type: z.literal("hero"),
    headline: required(160, "Judul utama wajib diisi."),
    subheadline: short(400).default(""),
    mediaId: mediaRef.default(null),
    /** D-115: no longer shown or asked for; kept so a saved page still parses. */
    ctaLabel: short(60).optional(),
  }),
  text: z.strictObject({ id: blockId, type: z.literal("text"), body: z.string().max(20_000).default("") }),
  image: z.strictObject({ id: blockId, type: z.literal("image"), mediaId: mediaRef.default(null), caption: short(300).default("") }),
  /** T-212: only the video id is kept; the page loads nothing from YouTube until the buyer taps. Empty = not chosen yet, the page skips it. */
  video: z.strictObject({
    id: blockId,
    type: z.literal("video"),
    videoId: z
      .string()
      .trim()
      .max(300)
      .transform((v, ctx) => {
        const id = v === "" ? "" : youtubeId(v);
        if (id === null) ctx.addIssue({ code: "custom", message: "Tempel link video YouTube, misalnya https://youtu.be/…" });
        return id ?? z.NEVER;
      })
      .default(""),
    title: short(120).default(""),
    portrait: z.boolean().default(false),
    /** Cover shown before the tap; an image of this store. */
    mediaId: mediaRef.default(null),
  }),
  /** D-115: four lists of a short line and its explanation; the type decides what the list says and how it looks. */
  signs: pointList("signs"),
  benefits: pointList("benefits"),
  steps: pointList("steps"),
  guarantee: pointList("guarantee", 4),
  testimonials: z.strictObject({
    id: blockId,
    type: z.literal("testimonials"),
    title: short(120).default(""),
    /** T-219: the photo is an image of this store, beside the words of the buyer who sent it. */
    items: items(z.strictObject({ quote: required(600, "Isi testimoni wajib diisi."), name: short(80).default(""), note: short(80).default(""), mediaId: mediaRef.default(null) }), 8),
  }),
  /** D-115: no longer offered; pages that already have it still open, save and render. */
  faq: z.strictObject({
    id: blockId,
    type: z.literal("faq"),
    title: short(120).default(""),
    items: items(z.strictObject({ q: required(200, "Pertanyaan wajib diisi."), a: z.string().trim().max(2000).default("") }), 12),
  }),
  cta: z.strictObject({ id: blockId, type: z.literal("cta"), label: required(60, "Label tombol wajib diisi."), note: short(200).default("") }),
  /** Platform order component: one product, its variants and a quantity; price and stock are always read from the catalog. */
  order: z.strictObject({
    id: blockId,
    type: z.literal("order"),
    productId: z.coerce.number().int().positive(),
    title: short(120).default("Pesan di sini"),
    note: short(300).default(""),
  }),
} as const;
export type BlockType = keyof typeof blockSchemas;
/** What "Tambah blok" offers, in the order a selling page usually runs (D-115). */
export const ADDABLE_BLOCKS = ["hero", "signs", "benefits", "image", "video", "steps", "testimonials", "guarantee", "text", "cta", "order"] as const satisfies readonly BlockType[];

export const blockSchema = z.discriminatedUnion("type", [
  blockSchemas.hero,
  blockSchemas.text,
  blockSchemas.image,
  blockSchemas.video,
  blockSchemas.signs,
  blockSchemas.benefits,
  blockSchemas.steps,
  blockSchemas.guarantee,
  blockSchemas.testimonials,
  blockSchemas.faq,
  blockSchemas.cta,
  blockSchemas.order,
]);
export type LandingBlock = z.infer<typeof blockSchema>;

export const landingDocument = z.strictObject({
  version: z.literal(LANDING_SCHEMA_VERSION),
  design: z.strictObject({
    accent: z.enum(LP_ACCENTS).default("ink"),
    fontScale: z.enum(LP_FONT_SCALES).default("regular"),
  }),
  blocks: z
    .array(blockSchema)
    .max(LP_MAX_BLOCKS, `Maksimal ${LP_MAX_BLOCKS} blok.`)
    .refine((b) => new Set(b.map((x) => x.id)).size === b.length, "Id blok ganda.")
    .refine((b) => b.filter((x) => x.type === "order").length <= 1, "Hanya satu bagian pemesanan per landing page."),
});
export type LandingDocument = z.infer<typeof landingDocument>;

export const newBlockId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");

/** A block of `type` with sensible defaults, ready to be edited. */
export function newBlock(type: BlockType, id = newBlockId()): LandingBlock {
  const base = { id };
  switch (type) {
    case "hero": return { ...base, type, headline: "Judul utama", subheadline: "", mediaId: null };
    case "text": return { ...base, type, body: "" };
    case "image": return { ...base, type, mediaId: null, caption: "" };
    case "video": return { ...base, type, videoId: "", title: "", portrait: false, mediaId: null };
    case "benefits": return { ...base, type, title: "Kenapa produk ini", items: [{ title: "Manfaat pertama", body: "" }] };
    case "signs": return { ...base, type, title: "Pernah mengalami ini?", items: [{ title: "Masalah pertama", body: "" }] };
    case "steps": return { ...base, type, title: "Cara pakai", items: [{ title: "Langkah pertama", body: "" }] };
    case "guarantee": return { ...base, type, title: "", items: [{ title: "Jaminan pertama", body: "" }] };
    case "testimonials": return { ...base, type, title: "Kata pembeli", items: [{ quote: "Tulis kata pembeli di sini.", name: "", note: "", mediaId: null }] };
    case "faq": return { ...base, type, title: "Pertanyaan umum", items: [{ q: "Berapa lama pengiriman?", a: "" }] };
    case "cta": return { ...base, type, label: "Pesan sekarang", note: "" };
    case "order": return { ...base, type, productId: 0, title: "Pesan di sini", note: "" };
  }
}

export const defaultDocument = (title: string): LandingDocument => ({
  version: LANDING_SCHEMA_VERSION,
  design: { accent: "ink", fontScale: "regular" },
  blocks: [{ ...(newBlock("hero") as Extract<LandingBlock, { type: "hero" }>), headline: title }],
});

// Pure edits used by the builder's add / move up / move down / remove / edit actions.
export function moveBlock(doc: LandingDocument, id: string, dir: "up" | "down"): LandingDocument {
  const i = doc.blocks.findIndex((b) => b.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= doc.blocks.length) return doc;
  const blocks = [...doc.blocks];
  [blocks[i], blocks[j]] = [blocks[j]!, blocks[i]!];
  return { ...doc, blocks };
}
export const removeBlock = (doc: LandingDocument, id: string): LandingDocument => ({ ...doc, blocks: doc.blocks.filter((b) => b.id !== id) });
/** A new block goes above the order section, where the page leads to; without one it goes to the end. */
export function appendBlock(doc: LandingDocument, block: LandingBlock): LandingDocument {
  const order = doc.blocks.findIndex((b) => b.type === "order");
  const at = order < 0 ? doc.blocks.length : order;
  return { ...doc, blocks: [...doc.blocks.slice(0, at), block, ...doc.blocks.slice(at)] };
}
export const replaceBlock = (doc: LandingDocument, block: LandingBlock): LandingDocument => ({ ...doc, blocks: doc.blocks.map((b) => (b.id === block.id ? block : b)) });

// ── Page metadata ──────────────────────────────────────────────────────────────────────────
/** LP slugs share the store's reserved route names; the `/lp/` prefix itself is reserved for them. */
export const RESERVED_LANDING_SLUGS: ReadonlySet<string> = new Set(Object.keys(RESERVED_ROUTE_ROOTS));
export const landingPageInput = z.strictObject({
  title: z.string().trim().min(1, "Judul wajib diisi.").max(200),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Alamat link wajib diisi.")
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Alamat link hanya huruf kecil, angka dan tanda hubung.")
    .refine((s) => !RESERVED_LANDING_SLUGS.has(s), "Alamat link ini dicadangkan untuk rute toko."),
});
export type LandingPageInput = z.input<typeof landingPageInput>;

const notFound = () => new DomainError("not_found", "Landing page tidak ditemukan.");
const stale = () => new DomainError("stale_revision", "Landing page sudah diubah di tempat lain. Muat ulang halaman ini, lalu ulangi perubahanmu.");
const constraint = (err: unknown) => (err as { cause?: { constraint_name?: string } })?.cause?.constraint_name;
function pageError(err: unknown): never {
  if (constraint(err) === "landing_page_store_slug_uq") throw new DomainError("slug_taken", "Alamat link sudah dipakai landing page lain di toko ini.");
  throw err;
}
const revisionId = z.coerce.number().int().positive();

const pageColumns = {
  id: landingPage.id,
  slug: landingPage.slug,
  title: landingPage.title,
  status: landingPage.status,
  draftRevisionId: landingPage.draftRevisionId,
  publishedRevisionId: landingPage.publishedRevisionId,
  updatedAt: landingPage.updatedAt,
};

export async function listLandingPages(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) => scope.exec.select(pageColumns).from(landingPage).where(eq(landingPage.storeId, scope.storeId)).orderBy(desc(landingPage.id)));
}

type Tx = SellerScope["exec"];

async function readRevision(tx: Tx, storeId: number, id: number | null) {
  if (id === null) return null;
  const [r] = await tx
    .select({ id: landingPageRevision.id, revisionNumber: landingPageRevision.revisionNumber, document: landingPageRevision.document, createdAt: landingPageRevision.createdAt })
    .from(landingPageRevision)
    .where(and(eq(landingPageRevision.storeId, storeId), eq(landingPageRevision.id, id)));
  return r ? { ...r, document: landingDocument.parse(r.document) } : null;
}

/** Page with its draft and published revisions (documents parsed; a stored document always validates). */
export async function getLandingPage(scope: SellerScope, pageId: number) {
  requireCap(scope, "catalog.read");
  return inStore(scope, async ({ exec: tx }) => {
    const [p] = await tx.select(pageColumns).from(landingPage).where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId)));
    if (!p) return null;
    const [draft, published] = await Promise.all([readRevision(tx, scope.storeId, p.draftRevisionId), readRevision(tx, scope.storeId, p.publishedRevisionId)]);
    return { ...p, draft: draft!, published };
  });
}

async function insertRevision(tx: Tx, scope: SellerScope, pageId: number, number: number, document: LandingDocument) {
  const [r] = await tx
    .insert(landingPageRevision)
    .values({ storeId: scope.storeId, pageId, revisionNumber: number, schemaVersion: document.version, document, createdBy: scope.userId })
    .returning({ id: landingPageRevision.id });
  return r!.id;
}

async function insertPage(tx: Tx, scope: SellerScope, input: z.output<typeof landingPageInput>, document: LandingDocument): Promise<number> {
  const [p] = await tx.insert(landingPage).values({ ...input, storeId: scope.storeId }).returning({ id: landingPage.id });
  const rev = await insertRevision(tx, scope, p!.id, 1, document);
  await tx.update(landingPage).set({ draftRevisionId: rev }).where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, p!.id)));
  return p!.id;
}

/** Create a page with revision 1 (a hero carrying the title) as its draft. Returns the page id. */
export async function createLandingPage(scope: SellerScope, raw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  const input = landingPageInput.parse(raw);
  try {
    return await inStore(scope, ({ exec: tx }) => insertPage(tx, scope, input, defaultDocument(input.title)));
  } catch (err) {
    pageError(err);
  }
}

/** A product description keeps its lines (`whitespace-pre-line` on the product page); the text block reads markdown-lite, where only an empty line ends a paragraph. */
const asParagraphs = (text: string) => text.trim().replace(/\r\n?/g, "\n").replace(/\n(?!\s*([-*]|\d+[.)])\s)/g, "\n\n");

/** C25: a draft page from one product: its title, photos, description and order block, and nothing the catalog does not say. Returns the page id. */
export async function createLandingPageFromProduct(scope: SellerScope, productIdRaw: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  const productId = z.coerce.number().int().positive("Pilih produk dulu.").parse(productIdRaw);
  try {
    return await inStore(scope, async ({ exec: tx, storeId }) => {
      const [p] = await tx
        .select({ title: product.title, slug: product.slug, catalogId: product.catalogId, description: product.description })
        .from(product)
        .where(and(eq(product.storeId, storeId), eq(product.id, productId), inArray(product.status, ["draft", "active"])));
      if (!p) throw new DomainError("not_found", "Produk tidak ditemukan.");
      const photos = await tx.select({ id: media.id }).from(media).where(and(eq(media.storeId, storeId), eq(media.productId, productId))).orderBy(asc(media.position), asc(media.id));
      const own = p.slug && !RESERVED_LANDING_SLUGS.has(p.slug) ? p.slug : `produk-${p.catalogId}`;
      const taken = await tx.select({ slug: landingPage.slug }).from(landingPage).where(and(eq(landingPage.storeId, storeId), like(landingPage.slug, `${own.slice(0, 70)}%`)));
      const input = landingPageInput.parse({ title: p.title, slug: freeSlug(own, taken.map((t) => t.slug)) });
      const [cover, ...more] = photos;
      return insertPage(tx, scope, input, landingDocument.parse({
        ...defaultDocument(p.title),
        blocks: [
          { ...newBlock("hero"), headline: p.title.slice(0, 160), mediaId: cover?.id ?? null },
          ...(p.description.trim() ? [{ ...newBlock("text"), body: asParagraphs(p.description) }] : []),
          ...more.map((m) => ({ ...newBlock("image"), mediaId: m.id })),
          { ...newBlock("order"), productId },
        ],
      }));
    });
  } catch (err) {
    pageError(err);
  }
}

/** "Duplikat": a new draft with the title, blocks and design of the page's draft and an address of its own. The original stays as it is. Returns the page id. */
export async function duplicateLandingPage(scope: SellerScope, pageId: number): Promise<number> {
  requireCap(scope, "catalog.write");
  try {
    return await inStore(scope, async ({ exec: tx, storeId }) => {
      const [src] = await tx.select({ title: landingPage.title, slug: landingPage.slug, draftRevisionId: landingPage.draftRevisionId }).from(landingPage).where(and(eq(landingPage.storeId, storeId), eq(landingPage.id, pageId)));
      if (!src) throw notFound();
      const { document } = (await readRevision(tx, storeId, src.draftRevisionId))!;
      await assertReferences(tx, storeId, document, false);
      const taken = await tx.select({ slug: landingPage.slug }).from(landingPage).where(and(eq(landingPage.storeId, storeId), like(landingPage.slug, `${src.slug.slice(0, 70)}%`)));
      const suffix = " (salinan)";
      const input = landingPageInput.parse({ title: src.title.slice(0, 200 - suffix.length) + suffix, slug: freeSlug(src.slug, taken.map((t) => t.slug)) });
      return insertPage(tx, scope, input, document);
    });
  } catch (err) {
    pageError(err);
  }
}

/**
 * Title and address. The address of a published page is fixed: ads point at it, and an old address is a 404 (no aliases, unlike products). The row lock
 * is the one `publishLandingPage` takes with its update, so a publish that runs at the same time is seen here or waits for the new address.
 */
export async function updateLandingPageMeta(scope: SellerScope, pageId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const input = landingPageInput.parse(raw);
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const mine = and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId));
      const [p] = await tx.select({ slug: landingPage.slug, status: landingPage.status }).from(landingPage).where(mine).for("update");
      if (!p) throw notFound();
      if (p.status === "published" && p.slug !== input.slug)
        throw new DomainError("slug_live", "Halaman ini sudah terbit, jadi alamatnya tidak bisa diubah: link yang sudah disebar akan mati. Duplikat halaman ini, lalu pakai alamat baru di salinannya.");
      await tx.update(landingPage).set({ ...input, updatedAt: new Date() }).where(mine);
    });
  } catch (err) {
    pageError(err);
  }
}

/** Every image a document names: one of a block, or the photo of a testimonial. */
const imagesOf = (doc: LandingDocument) => [...new Set(doc.blocks.flatMap((b) => ["mediaId" in b ? b.mediaId : null, ...(b.type === "testimonials" ? b.items.map((i) => i.mediaId) : [])]).filter((id): id is number => Boolean(id)))];

/**
 * Every media id and the order product must belong to this store (checked inside the store
 * context, so RLS and the predicate agree). `requireActive` is the publish rule: a live page
 * must not point at a product the storefront cannot sell.
 */
// `for key share`: an image named here cannot be deleted before this save commits (`removeStoreImage` waits, then sees the use).
async function assertReferences(tx: Tx, storeId: number, doc: LandingDocument, requireActive: boolean) {
  const mediaIds = imagesOf(doc);
  if (mediaIds.length > 0) {
    const owned = await tx.select({ id: media.id }).from(media).where(and(eq(media.storeId, storeId), inArray(media.id, mediaIds))).orderBy(asc(media.id)).for("key share");
    if (owned.length !== mediaIds.length) throw new DomainError("foreign_media", "Gambar tidak ditemukan di toko ini.");
  }
  const order = doc.blocks.find((b) => b.type === "order");
  if (order) {
    const [p] = await tx.select({ status: product.status }).from(product).where(and(eq(product.storeId, storeId), eq(product.id, order.productId)));
    if (!p) throw new DomainError("foreign_product", "Produk untuk bagian pemesanan tidak ditemukan di toko ini.");
    if (requireActive && p.status !== "active") throw new DomainError("product_inactive", "Produk pada bagian pemesanan belum aktif; aktifkan produk dulu sebelum publikasi.");
  }
}

/**
 * Append a revision with `rawDocument` and move the draft pointer — only if the pointer still
 * equals `expectedRevisionId`. A stale tab (another save happened since it loaded) is rejected
 * instead of overwriting newer work (UX-7 "stale edits"). Returns the new revision id.
 */
export async function saveDraft(scope: SellerScope, pageId: number, expectedRevisionRaw: unknown, rawDocument: unknown): Promise<number> {
  requireCap(scope, "catalog.write");
  const expected = revisionId.parse(expectedRevisionRaw);
  const doc = landingDocument.parse(rawDocument);
  return inStore(scope, async ({ exec: tx }) => {
    const [p] = await tx
      .select({ draftRevisionId: landingPage.draftRevisionId, number: landingPageRevision.revisionNumber })
      .from(landingPage)
      .innerJoin(landingPageRevision, eq(landingPageRevision.id, landingPage.draftRevisionId))
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId)));
    if (!p) throw notFound();
    if (p.draftRevisionId !== expected) throw stale();
    await assertReferences(tx, scope.storeId, doc, false);
    const rev = await insertRevision(tx, scope, pageId, p.number + 1, doc);
    // The compare-and-set makes two concurrent saves serialise: the loser sees 0 rows.
    const moved = await tx
      .update(landingPage)
      .set({ draftRevisionId: rev, updatedAt: new Date() })
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId), eq(landingPage.draftRevisionId, expected)))
      .returning({ id: landingPage.id });
    if (moved.length === 0) throw stale();
    return rev;
  });
}

/** Point the public route at the current draft (which must still be `expectedRevisionId`). */
export async function publishLandingPage(scope: SellerScope, pageId: number, expectedRevisionRaw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const expected = revisionId.parse(expectedRevisionRaw);
  await inStore(scope, async ({ exec: tx }) => {
    const [p] = await tx.select({ draftRevisionId: landingPage.draftRevisionId }).from(landingPage).where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId)));
    if (!p) throw notFound();
    if (p.draftRevisionId !== expected) throw stale();
    const draft = (await readRevision(tx, scope.storeId, expected))!;
    await assertReferences(tx, scope.storeId, draft.document, true);
    const moved = await tx
      .update(landingPage)
      .set({ publishedRevisionId: expected, status: "published", updatedAt: new Date() })
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId), eq(landingPage.draftRevisionId, expected)))
      .returning({ id: landingPage.id });
    if (moved.length === 0) throw stale();
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `landing.publish:${pageId}:${expected}` });
  });
}

/** Take the page offline; the draft and all revisions stay. */
export async function unpublishLandingPage(scope: SellerScope, pageId: number): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async ({ exec: tx }) => {
    const moved = await tx
      .update(landingPage)
      .set({ publishedRevisionId: null, status: "draft", updatedAt: new Date() })
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId)))
      .returning({ id: landingPage.id });
    if (moved.length === 0) throw notFound();
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `landing.unpublish:${pageId}` });
  });
}

// ── Builder pickers ────────────────────────────────────────────────────────────────────────
/** `productId` and `productTitle` are null for an image of the store itself (C56). */
export type StoreMedia = Cover & { productId: number | null; productTitle: string | null };
const mediaRow = { id: media.id, storeId: media.storeId, productId: product.id, productTitle: product.title, alt: media.alt, mime: media.mime, width: media.width, height: media.height };
const toStoreMedia = (m: StoreMedia): StoreMedia => ({
  id: m.id, alt: m.alt, width: m.width, height: m.height, productId: m.productId, productTitle: m.productTitle,
});

/** Every image of this store for the pickers: its own images first, newest first, then the product photos. */
export async function listStoreMedia(scope: SellerScope): Promise<StoreMedia[]> {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const rows = await scope.exec
      .select(mediaRow)
      .from(media)
      .leftJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(eq(media.storeId, scope.storeId))
      .orderBy(asc(media.productId), asc(media.position), asc(media.id));
    const all = rows.map(toStoreMedia);
    return [...all.filter((m) => m.productId === null).reverse(), ...all.filter((m) => m.productId !== null)];
  });
}

/** Products the order block can bind to (drafts included so a page can be prepared first; publish requires active). */
export async function listOrderableProducts(scope: SellerScope) {
  requireCap(scope, "catalog.read");
  return inStore(scope, (scope) =>
    scope.exec
      .select({ id: product.id, title: product.title, status: product.status })
      .from(product)
      .where(and(eq(product.storeId, scope.storeId), inArray(product.status, ["draft", "active"])))
      .orderBy(asc(product.title)),
  );
}

// ── Rendering ──────────────────────────────────────────────────────────────────────────────
export type LandingProduct = {
  id: number;
  catalogId: string;
  title: string;
  slug: string | null;
  kind: "physical" | "digital";
  status: "draft" | "active" | "archived";
  /** `sale`: the running flash sale of a variant in stock (T-212), as the product page shows it; checkout reads both prices again. */
  variants: { id: number; catalogId: string; title: string; price: number; bulkMinQuantity: number | null; bulkPrice: number | null; stock: number; trackStock: boolean; sale: { price: number; endsAt: Date; left: number | null } | null }[];
};
export type ResolvedLanding = {
  id: number;
  title: string;
  slug: string;
  revisionId: number;
  document: LandingDocument;
  /** Images referenced by the document that exist (for the public route, a product photo only while its product is active). */
  media: Map<number, StoreMedia>;
  /** The order block's product, or null when the block is absent or the product is gone. */
  product: LandingProduct | null;
};

async function resolveDocument(tx: Tx, storeId: number, page: { id: number; title: string; slug: string }, revisionId: number, doc: LandingDocument, publicOnly: boolean): Promise<ResolvedLanding> {
  const mediaIds = imagesOf(doc);
  const images = new Map<number, StoreMedia>();
  if (mediaIds.length > 0) {
    const rows = await tx
      .select(mediaRow)
      .from(media)
      .leftJoin(product, and(eq(product.storeId, media.storeId), eq(product.id, media.productId)))
      .where(and(eq(media.storeId, storeId), inArray(media.id, mediaIds), publicOnly ? or(isNull(media.productId), eq(product.status, "active")) : undefined));
    for (const r of rows) images.set(r.id, toStoreMedia(r));
  }
  const order = doc.blocks.find((b) => b.type === "order");
  let orderProduct: LandingProduct | null = null;
  if (order) {
    const [p] = await tx
      .select({ id: product.id, catalogId: product.catalogId, title: product.title, slug: product.slug, kind: product.kind, status: product.status })
      .from(product)
      .where(and(eq(product.storeId, storeId), eq(product.id, order.productId)));
    if (p) {
      const variants = await tx
        .select({ id: variant.id, catalogId: variant.catalogId, title: variant.title, price: variant.price, bulkMinQuantity: variant.bulkMinQuantity, bulkPrice: variant.bulkPrice, stock: variant.stock, trackStock: variant.trackStock })
        .from(variant)
        .where(and(eq(variant.storeId, storeId), eq(variant.productId, p.id), eq(variant.hidden, false)))
        .orderBy(asc(variant.id));
      const flash = await flashPricesIn(tx, storeId, [p.id]);
      orderProduct = { ...p, variants: variants.map((v) => { const f = flash.get(v.id); return { ...v, sale: f?.inStock ? { price: f.salePrice, endsAt: f.endsAt, left: f.left } : null }; }) };
    }
  }
  return { id: page.id, title: page.title, slug: page.slug, revisionId, document: doc, media: images, product: orderProduct };
}

/** Public render: only a published page of the host/path-resolved store, only its published revision. */
export async function getPublishedLandingPage(scope: StorefrontScope, slug: string): Promise<ResolvedLanding | null> {
  return inStore(scope, async ({ exec: tx }) => {
    const [p] = await tx
      .select({ id: landingPage.id, title: landingPage.title, slug: landingPage.slug, revisionId: landingPage.publishedRevisionId })
      .from(landingPage)
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.slug, slug), eq(landingPage.status, "published")));
    if (!p || p.revisionId === null) return null;
    const rev = await readRevision(tx, scope.storeId, p.revisionId);
    if (!rev) return null;
    return resolveDocument(tx, scope.storeId, p, rev.id, rev.document, true);
  });
}

/** Seller preview of the current draft (SC-16): authorized through the seller scope, never public. */
export async function getDraftLandingPage(scope: SellerScope, pageId: number): Promise<ResolvedLanding | null> {
  requireCap(scope, "catalog.read");
  return inStore(scope, async ({ exec: tx }) => {
    const [p] = await tx
      .select({ id: landingPage.id, title: landingPage.title, slug: landingPage.slug, revisionId: landingPage.draftRevisionId })
      .from(landingPage)
      .where(and(eq(landingPage.storeId, scope.storeId), eq(landingPage.id, pageId)));
    if (!p || p.revisionId === null) return null;
    const rev = await readRevision(tx, scope.storeId, p.revisionId);
    if (!rev) return null;
    return resolveDocument(tx, scope.storeId, p, rev.id, rev.document, false);
  });
}
