// M2 content track tables (collections, CMS pages, media). Re-exported by schema.ts.
// Every row carries store_id; children use compound (store_id, parent_id) foreign keys
// so a membership or image can never reference another store's product (DATA-6).
import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";
import { product, store } from "../schema.ts";

const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const storeId = () => bigint("store_id", { mode: "number" }).notNull();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const collection = pgTable(
  "collection",
  {
    id: id(),
    storeId: storeId().references(() => store.id),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: ["draft", "published"] }).notNull().default("draft"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("collection_store_id_uq").on(t.storeId, t.id),
    unique("collection_store_slug_uq").on(t.storeId, t.slug),
    check("collection_status_chk", sql`${t.status} in ('draft', 'published')`),
    check("collection_slug_chk", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
);

export const collectionProduct = pgTable(
  "collection_product",
  {
    collectionId: bigint("collection_id", { mode: "number" }).notNull(),
    storeId: storeId(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.productId] }),
    foreignKey({ name: "collection_product_collection_fk", columns: [t.storeId, t.collectionId], foreignColumns: [collection.storeId, collection.id] }).onDelete("cascade"),
    foreignKey({ name: "collection_product_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }).onDelete("cascade"),
    index("collection_product_order_idx").on(t.collectionId, t.position),
  ],
);

export const PAGE_KINDS = ["page", "post"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
export const page = pgTable(
  "page",
  {
    id: id(),
    storeId: storeId().references(() => store.id),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    // Markdown-lite (paragraphs, headings, lists, bold, links); rendered to elements, never as HTML.
    body: text("body").notNull().default(""),
    status: text("status", { enum: ["draft", "published"] }).notNull().default("draft"),
    // T-3 SC-07/SC-08 (D-48): the last published version. `title`/`body` above are the seller's working draft; publishing
    // copies them here, so saving a draft never changes the live page. Required while published, kept after an unpublish.
    publishedTitle: text("published_title"),
    publishedBody: text("published_body"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** D-122: `post` is an article of the store's blog (`/blog/<slug>`), `page` a page at the root of the store. Both share one set of addresses. */
    kind: text("kind", { enum: PAGE_KINDS }).notNull().default("page"),
    /** The picture above an article, an image of the store's library. Applies on every save, like the address. */
    coverMediaId: bigint("cover_media_id", { mode: "number" }),
    /** One word for what an article is about ("Resep"); its page is `/blog/kategori/<slug of it>`. Applies on every save. */
    category: text("category"),
    /** The day an article first went live; `published_at` moves with every publish. */
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: "page_cover_fk", columns: [t.storeId, t.coverMediaId], foreignColumns: [media.storeId, media.id] }),
    index("page_store_kind_idx").on(t.storeId, t.kind, t.status, t.firstPublishedAt),
    check("page_kind_chk", sql`${t.kind} in ('page', 'post')`),
    check("page_post_chk", sql`${t.kind} = 'post' or (${t.coverMediaId} is null and ${t.category} is null)`),
    check("page_category_chk", sql`length(btrim(${t.category})) between 1 and 40`),
    unique("page_store_id_uq").on(t.storeId, t.id), // T-170: a menu item points at its page together with the store
    unique("page_store_slug_uq").on(t.storeId, t.slug),
    check("page_status_chk", sql`${t.status} in ('draft', 'published')`),
    check("page_slug_chk", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check(
      "page_published_snapshot_chk",
      sql`${t.status} <> 'published' or (${t.publishedTitle} is not null and ${t.publishedBody} is not null and ${t.publishedAt} is not null)`,
    ),
  ],
);

/**
 * Images stored on local disk under MEDIA_DIR as `<store_id>/<id>-<width>.<ext>` (DATA-6 Media). `product_id` NULL = an image of the store itself (T-182, C56):
 * one id space, so the banner's foreign key, the media ids inside landing documents, the file keys and the media route serve both kinds.
 */
export const media = pgTable(
  "media",
  {
    id: id(),
    storeId: storeId().references(() => store.id), // the product key below is not checked when product_id is NULL
    productId: bigint("product_id", { mode: "number" }),
    position: integer("position").notNull(),
    alt: text("alt").notNull().default(""),
    mime: text("mime", { enum: ["image/jpeg", "image/png", "image/webp"] }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("media_store_id_uq").on(t.storeId, t.id),
    foreignKey({ name: "media_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }).onDelete("cascade"),
    index("media_product_idx").on(t.storeId, t.productId, t.position),
    check("media_mime_chk", sql`${t.mime} in ('image/jpeg', 'image/png', 'image/webp')`),
    check("media_dims_chk", sql`${t.width} between 1 and 10000 and ${t.height} between 1 and 10000 and ${t.bytes} between 1 and 5242880`),
  ],
);
