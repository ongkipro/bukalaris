import { sql } from "drizzle-orm";
import { RESERVED_HOST_LABEL_LIST } from "./platform/host.ts";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { storeShippingAccount } from "./shipping/schema-accounts.ts";
import { landingPage } from "./storefront/schema-landing.ts";
import type { ThemeConfig } from "./storefront/theme.ts";

// Numeric identities are Postgres identity columns (never MAX+1, never reused).
// lazy: mode "number" is exact up to 2^53; switch to mode "bigint"/string transport before any id or IDR amount nears that.
const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const idr = (name: string) => bigint(name, { mode: "number" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// External catalog identity (PR-12, DATA-5, docs/DECISIONS.md D-8): one platform-wide sequence shared by
// products and variants (so an item id never equals a group id), starting at 10000 so every id has at least
// five digits. Read as a STRING in TypeScript and at every API/feed/event/order-snapshot boundary; the DB
// keeps it bigint for the sequence and uniqueness. A trigger (migration 0003) makes it immutable after insert.
export const catalogIdSeq = pgSequence("catalog_id_seq", { startWith: 10000 });
const catalogIdColumn = customType<{ data: string; driverData: string }>({
  dataType: () => "bigint",
  fromDriver: (v) => String(v),
});
const catalogId = () => catalogIdColumn("catalog_id").notNull().default(sql`nextval('catalog_id_seq')`).unique();

// ---------------------------------------------------------------------------
// Better Auth core tables (fields verified against better-auth 1.7.7 getAuthTables(); unchanged in 1.7.30).
// ---------------------------------------------------------------------------
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // two-factor plugin: set to true only after a TOTP code has been verified.
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  /** T-63: platform-wide suspension of this identity (set only through `console_set_user_suspension`); NULL = active. Every seller scope, session creation and the sessions themselves check it. */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

/** two-factor plugin table (fields from better-auth/plugins/two-factor schema.mjs); secret and codes are encrypted by the plugin. */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("two_factor_user_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Tenancy. M1: the store is the tenant root (see docs/DECISIONS.md D-3).
// ---------------------------------------------------------------------------
/**
 * T-136 (UI-1, D-69): the curated accent palette a seller picks from, for the storefront (`store.accent`) and for each landing page
 * (`LP_ACCENTS`). `ink` is the neutral default. Every colour is measured against the buyer tokens (`scripts/token-contrast.mjs`).
 */
export const ACCENTS = ["ink", "teal", "emerald", "amber", "rose", "indigo"] as const;
export type Accent = (typeof ACCENTS)[number];

/** Storefront visual themes every store may choose (`store.template`); `store.theme` stays the layout (`responsive` | `mobile`). */
export const TEMPLATES = ["etalase", "minimalis", "galeri"] as const;
/** D-120: places for a theme Bukalaris makes for one store. A store may use one only while the Owner console has given it (`store.custom_template`). */
export const CUSTOM_TEMPLATES = ["custom-a", "custom-b"] as const;
export type CustomTemplate = (typeof CUSTOM_TEMPLATES)[number];
export type Template = (typeof TEMPLATES)[number] | CustomTemplate;
const quoted = (names: readonly string[]) => sql.raw(names.map((n) => `'${n}'`).join(", "));

export const store = pgTable(
  "store",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
    // DATA-10 (T-50): the independent operator restriction. Set and cleared only with `status` (trigger `store_suspension_sync`, migration 0013),
    // never by billing, payment or a comp: the subscription state is another table.
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    // Store profile and presentation (SC-10/SC-11, PR-8). The theme changes presentation only.
    description: text("description").notNull().default(""),
    whatsapp: text("whatsapp"),
    theme: text("theme", { enum: ["responsive", "mobile"] }).notNull().default("responsive"),
    /** Storefront theme (D-116): `etalase` many products, `minimalis` a calm shop window, `galeri` a wall of photos. */
    template: text("template", { enum: [...TEMPLATES, ...CUSTOM_TEMPLATES] }).notNull().default("etalase"),
    /** D-120: the custom theme given to this store, set by the Owner console only (the app role has no UPDATE on it). */
    customTemplate: text("custom_template", { enum: CUSTOM_TEMPLATES }),
    /** D-116: the look of each theme and the store's own content in it. Read only through `themeOf` (storefront/theme.ts), which fills in what is missing. */
    themeConfig: jsonb("theme_config").$type<ThemeConfig>().notNull().default({}),
    /** T-136 (D-69): the storefront's accent; checkout stays neutral (UI-10). */
    accent: text("accent", { enum: ACCENTS }).notNull().default("ink"),
    /**
     * T-136 (D-69): the store logo, rendered at upload like a product image (D-54) under `<storeId>/logo-<version>-<w>.webp`.
     * `logo_width`/`logo_height` are null when there is no logo. The version only grows, so a new logo never reuses a key.
     */
    logoVersion: integer("logo_version").notNull().default(0),
    logoWidth: integer("logo_width"),
    logoHeight: integer("logo_height"),
    /** T-182 (C55): what the store itself chooses to publish; every field optional and never copied from the pickup address or a login e-mail. The two networks hold the account name only, so a link can lead nowhere but to the network's own host. */
    publicAddress: text("public_address"),
    publicCity: text("public_city"),
    publicEmail: text("public_email"),
    instagram: text("instagram"),
    tiktok: text("tiktok"),
    /** T-170: new product reviews are shown at once; false (the default) keeps them waiting until the seller shows them. */
    reviewsAutoShow: boolean("reviews_auto_show").notNull().default(false),
    /** Optional default expiry in days for newly issued digital grants (D-31 OPEN-G4: null = no default expiry). */
    digitalGrantExpiryDays: integer("digital_grant_expiry_days"),
    /** T-117 (D-37): stores that existed when migration 0027 ran keep shipping on the platform account until T-118; a new store ships only on its own Mengantar account. Set by the migration and the platform role only — never by the seller (not in `appColumns`). */
    legacyPlatformShipping: boolean("legacy_platform_shipping").notNull().default(false),
    /** R-05: the last WIB day of a holiday pause, that day included; null or a day that has passed = open. Nothing clears it: `closedThrough` compares it with the clock. */
    closedUntil: date("closed_until", { mode: "string" }),
    /** What the seller tells buyers during the pause: one line of plain text, shown escaped. */
    closedMessage: text("closed_message"),
    createdAt: createdAt(),
  },
  (t) => [
    check("store_status_chk", sql`${t.status} in ('active', 'suspended')`),
    check("store_slug_chk", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    // T-70: a store can never hold a reserved host label (08 DOM-5). Adding this check is also the pre-activation check: the migration
    // fails, naming the constraint, while any existing store still uses one.
    check("store_slug_not_reserved_chk", sql`${t.slug} not in (${sql.raw(RESERVED_HOST_LABEL_LIST.map((l) => `'${l}'`).join(", "))})`),
    check("store_theme_chk", sql`${t.theme} in ('responsive', 'mobile')`),
    // IS NOT DISTINCT FROM, not `=`: with no custom theme given that would be null, and a check that is null passes.
    check("store_template_chk", sql`${t.template} in (${quoted(TEMPLATES)}) or ${t.template} is not distinct from ${t.customTemplate}`),
    check("store_custom_template_chk", sql`${t.customTemplate} in (${quoted(CUSTOM_TEMPLATES)})`),
    check("store_theme_config_chk", sql`jsonb_typeof(${t.themeConfig}) = 'object'`),
    check("store_accent_chk", sql`${t.accent} in (${sql.raw(ACCENTS.map((a) => `'${a}'`).join(", "))})`),
    check(
      "store_logo_chk",
      sql`${t.logoVersion} >= 0 and (${t.logoWidth} is null) = (${t.logoHeight} is null) and (${t.logoWidth} is null or (${t.logoVersion} > 0 and ${t.logoWidth} between 1 and 10000 and ${t.logoHeight} between 1 and 10000))`,
    ),
    check("store_whatsapp_chk", sql`${t.whatsapp} is null or ${t.whatsapp} ~ '^62[0-9]{8,13}$'`),
    check(
      "store_public_contact_chk",
      sql`(${t.publicAddress} is null or char_length(btrim(${t.publicAddress})) between 1 and 300) and (${t.publicCity} is null or char_length(btrim(${t.publicCity})) between 1 and 100) and (${t.publicEmail} is null or (${t.publicEmail} ~ '^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' and char_length(${t.publicEmail}) <= 254))`,
    ),
    check("store_social_chk", sql`(${t.instagram} is null or ${t.instagram} ~ '^[a-z0-9_][a-z0-9._]{0,29}$') and (${t.tiktok} is null or ${t.tiktok} ~ '^[a-z0-9._]{2,24}$')`),
    check("store_closed_message_chk", sql`${t.closedMessage} is null or (${t.closedUntil} is not null and char_length(btrim(${t.closedMessage})) between 1 and 160)`),
    check("store_digital_expiry_chk", sql`${t.digitalGrantExpiryDays} is null or ${t.digitalGrantExpiryDays} between 1 and 3650`),
  ],
);

/** Platform operators (Super Admin). Never granted through seller membership. */
export const platformOperator = pgTable("platform_operator", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  /** T-63 (SA-38): a deactivated operator has no scope at all (`operatorScope` returns null); the row stays so the identity remains staff (never an `accounts.*` target). */
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
});

export const membership = pgTable(
  "membership",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "staff"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.userId] }),
    index("membership_user_idx").on(t.userId),
    check("membership_role_chk", sql`${t.role} in ('owner', 'staff')`),
  ],
);

// ---------------------------------------------------------------------------
// Catalog. Every store-owned row carries store_id; child rows use compound
// (store_id, parent_id) foreign keys so a relation can never cross stores.
// ---------------------------------------------------------------------------
export const PRODUCT_KINDS = ["physical", "digital"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

// T-44 (PR-24, DATA-8): Google Product Taxonomy reference rows, the same for every store (shared-read).
// The numeric Google id is the key, so a refresh keeps every stored product.google_category_id.
export const productTaxonomy = pgTable(
  "product_taxonomy",
  {
    id: integer("id").primaryKey(),
    path: text("path").notNull(),
    name: text("name").notNull(),
    parentId: integer("parent_id").references((): AnyPgColumn => productTaxonomy.id),
    isLeaf: boolean("is_leaf").notNull(),
  },
  (t) => [check("product_taxonomy_id_chk", sql`${t.id} > 0`), index("product_taxonomy_parent_idx").on(t.parentId)],
);

/** Feed values both Google Merchant and Meta accept (T-44). */
export const PRODUCT_GENDERS = ["male", "female", "unisex"] as const;
export const PRODUCT_AGE_GROUPS = ["newborn", "infant", "toddler", "kids", "adult"] as const;

export const product = pgTable(
  "product",
  {
    id: id(),
    catalogId: catalogId(),
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    title: text("title").notNull(),
    // Optional readable slug. Canonical slug = slug ?? catalogId (DATA-5); all-digit
    // slugs are reserved for ids, so a path segment is never ambiguous. Old slugs live
    // on as aliases (product_slug_alias) that redirect to the canonical slug.
    slug: text("slug"),
    description: text("description").notNull().default(""),
    /** T-111 (ADR-0016 decision 1): applies to every variant; changeable only while no order line refers to this product. */
    kind: text("kind", { enum: PRODUCT_KINDS }).notNull().default("physical"),
    status: text("status", { enum: ["draft", "active", "archived"] }).notNull().default("draft"),
    // T-44 catalog feed attributes, all optional. google_category_path is the path read from product_taxonomy when the id was set.
    googleCategoryId: integer("google_category_id").references(() => productTaxonomy.id),
    googleCategoryPath: text("google_category_path"),
    brand: text("brand"),
    gtin: text("gtin"),
    mpn: text("mpn"),
    gender: text("gender", { enum: PRODUCT_GENDERS }),
    ageGroup: text("age_group", { enum: PRODUCT_AGE_GROUPS }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("product_store_id_uq").on(t.storeId, t.id),
    unique("product_store_slug_uq").on(t.storeId, t.slug),
    check("product_kind_chk", sql`${t.kind} in ('physical', 'digital')`),
    check("product_status_chk", sql`${t.status} in ('draft', 'active', 'archived')`),
    check("product_slug_chk", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and ${t.slug} !~ '^[0-9]+$'`),
    check("product_catalog_id_chk", sql`${t.catalogId} >= 10000`),
    check("product_google_category_chk", sql`(${t.googleCategoryId} is null) = (${t.googleCategoryPath} is null)`),
    check("product_brand_chk", sql`char_length(${t.brand}) between 1 and 70`),
    check("product_gtin_chk", sql`${t.gtin} ~ '^([0-9]{8}|[0-9]{12,14})$'`),
    check("product_mpn_chk", sql`char_length(${t.mpn}) between 1 and 70`),
    check("product_gender_chk", sql`${t.gender} in ('male', 'female', 'unisex')`),
    check("product_age_group_chk", sql`${t.ageGroup} in ('newborn', 'infant', 'toddler', 'kids', 'adult')`),
  ],
);

export const variant = pgTable(
  "variant",
  {
    id: id(),
    catalogId: catalogId(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    title: text("title").notNull(),
    sku: text("sku"),
    price: idr("price").notNull(),
    stock: integer("stock").notNull().default(0),
    /** T-111 (ADR-0016 decision 2): false = unlimited stock (digital default); physical variants always keep true (enforced by variant_kind_guard). */
    trackStock: boolean("track_stock").notNull().default(true),
    /** Parcel weight of one unit in grams (T-61); mandatory > 0 for physical variants, NULL for digital (enforced by variant_kind_guard). */
    weightGrams: integer("weight_grams"),
    /** T-44 feed attributes (Google: up to 100 characters, several values joined by "/"). */
    color: text("color"),
    size: text("size"),
    /** N-16: not for sale anywhere, but never deleted: orders, stock history and the audit keep pointing at it. Set only by `setVariantHidden`, whose rules keep one variant visible. */
    hidden: boolean("hidden").notNull().default(false),
    /** T-213: from this many pieces of this variant in one cart, each costs `bulkPrice`. Both or neither; read only through `quantity-price.ts`. */
    bulkMinQuantity: integer("bulk_min_quantity"),
    bulkPrice: idr("bulk_price_idr"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("variant_store_id_uq").on(t.storeId, t.id),
    foreignKey({ name: "variant_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }),
    index("variant_product_idx").on(t.storeId, t.productId),
    check("variant_price_chk", sql`${t.price} >= 0`),
    check("variant_bulk_chk", sql`(${t.bulkMinQuantity} is null) = (${t.bulkPrice} is null) and (${t.bulkMinQuantity} is null or (${t.bulkMinQuantity} between 2 and 99 and ${t.bulkPrice} > 0))`),
    check("variant_stock_chk", sql`${t.stock} >= 0`),
    check("variant_weight_chk", sql`${t.weightGrams} is null or ${t.weightGrams} > 0`),
    check("variant_catalog_id_chk", sql`${t.catalogId} >= 10000`),
    check("variant_color_chk", sql`char_length(${t.color}) between 1 and 100`),
    check("variant_size_chk", sql`char_length(${t.size}) between 1 and 100`),
  ],
);

// ---------------------------------------------------------------------------
// Cart (store-bound, server-side; the random uuid is the buyer's capability).
// ---------------------------------------------------------------------------
export const cart = pgTable(
  "cart",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    /** T-180: where the visit that made this cart came from (`TRAFFIC_SOURCES`); null = not known. */
    source: text("source"),
    /** T-204 S-09: the landing page whose order form last put something in this cart; the server finds it, the browser never names an id. Null = none. */
    landingPageId: bigint("landing_page_id", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [unique("cart_store_id_uq").on(t.storeId, t.id), foreignKey({ name: "cart_landing_page_fk", columns: [t.storeId, t.landingPageId], foreignColumns: [landingPage.storeId, landingPage.id] }), check("cart_source_chk", sql`${t.source} in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other')`)],
);

export const cartLine = pgTable(
  "cart_line",
  {
    cartId: uuid("cart_id").notNull(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.cartId, t.variantId] }),
    foreignKey({ name: "cart_line_cart_fk", columns: [t.storeId, t.cartId], foreignColumns: [cart.storeId, cart.id] }).onDelete("cascade"),
    foreignKey({ name: "cart_line_variant_fk", columns: [t.storeId, t.variantId], foreignColumns: [variant.storeId, variant.id] }).onDelete("cascade"),
    check("cart_line_qty_chk", sql`${t.quantity} between 1 and 99`),
  ],
);

// ---------------------------------------------------------------------------
// Orders: immutable commercial snapshot (DATA-2).
// ---------------------------------------------------------------------------
export const ORDER_STATUSES = ["awaiting_confirmation", "on_hold", "awaiting_payment", "placed", "processing", "shipped", "completed", "cancelled", "returned"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** Indonesian label per status; the one place both the admin UI and user-facing messages read from. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_confirmation: "Menunggu konfirmasi",
  on_hold: "Ditahan",
  awaiting_payment: "Menunggu pembayaran",
  placed: "Baru",
  processing: "Diproses",
  shipped: "Dikirim",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  returned: "Dikembalikan (RTS)",
};

export const order = pgTable(
  "order",
  {
    id: id(),
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    // One order per checked-out cart; the cart id is also the buyer's capability for the outcome page.
    cartId: uuid("cart_id").notNull().unique(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    // Lifecycle (docs/tracks/orders.md, T-35): COD starts in awaiting_confirmation → (hold → on_hold) → confirm → placed,
    // or reject → cancelled; transfer starts in awaiting_payment → pay → placed → processing → shipped → completed;
    // awaiting_payment/placed/processing → cancelled. Every cancellation restocks once. Transitions only via orders.ts.
    status: text("status", { enum: ORDER_STATUSES }).notNull(),
    // T-113: `bank_transfer` = the seller's own bank account (ADR-0013 decision 35); `manual_transfer` keeps meaning a provider channel (QRIS/VA).
    paymentMethod: text("payment_method", { enum: ["cod", "manual_transfer", "bank_transfer"] }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Seller confirmed the COD order (T-35); null for transfer orders and unconfirmed ones. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    trackingNumber: text("tracking_number"),
    buyerName: text("buyer_name").notNull(),
    buyerPhone: text("buyer_phone").notNull(),
    /** Optional for physical-only; required when `hasDigital` (ADR-0016 decision 8). */
    buyerEmail: text("buyer_email"),
    /** T-111 (ADR-0016): physical/digital composition frozen at submit; at least one is true. */
    hasPhysical: boolean("has_physical").notNull().default(true),
    hasDigital: boolean("has_digital").notNull().default(false),
    /** Nullable ONLY when `hasPhysical = false` (enforced by `order_shipping_presence_chk`). */
    shippingAddress: text("shipping_address"),
    // Shipping snapshot (T-34, Q-12): provider courier key + label, route area ids, and the
    // fee split. `shipping_fee` is what the buyer pays = provider cost + platform margin. NULL when `!hasPhysical`.
    shippingAccountId: bigint("shipping_account_id", { mode: "number" }),
    shippingAccountKind: text("shipping_account_kind", { enum: ["partner_managed", "platform_master", "seller_owned"] }),
    /** T-105 (ADR-0013 decision 11, C-P10): created under a sandbox account; never counted in sales figures or affiliate commission. Set once at submit. */
    testOrder: boolean("test_order").notNull().default(false),
    /** T-180: copied from the cart at submit, for "sales by source"; null = not known (older orders). `chat` (T-182) = entered by the seller; a cart cannot carry it, so no buyer's browser can claim it. Never used for money or commission. */
    source: text("source"),
    /** T-204 S-09: copied from the cart at submit, for "results per landing page"; null = none, or older than T-204. Never used for money or commission. */
    landingPageId: bigint("landing_page_id", { mode: "number" }),
    /** T-222: "Ubah pesanan": the order this one took the place of, ended in the same transaction. Set once at submit; the database accepts only a cancelled, unpaid order of this store. */
    replacesOrderId: bigint("replaces_order_id", { mode: "number" }),
    courierCode: text("courier_code"),
    courier: text("courier"),
    originAreaId: text("origin_area_id"),
    destinationAreaId: text("destination_area_id"),
    destinationAreaLabel: text("destination_area_label"),
    weightKg: integer("weight_kg"),
    shippingProviderCost: idr("shipping_provider_cost").notNull().default(0),
    shippingMargin: idr("shipping_margin").notNull().default(0),
    subtotal: idr("subtotal").notNull(),
    /** What the buyer pays for shipping AFTER a store-funded shipping discount (T-46): `shipping_fee + shipping_discount = provider cost + margin`. */
    shippingFee: idr("shipping_fee").notNull().default(0),
    /** Store-funded goods discount (vouchers, flash-sale price overrides) and shipping discount, copied from the immutable financial snapshot (T-46, BILL-4). */
    goodsDiscount: idr("goods_discount").notNull().default(0),
    shippingDiscount: idr("shipping_discount").notNull().default(0),
    total: idr("total").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("order_store_id_uq").on(t.storeId, t.id),
    index("order_store_status_idx").on(t.storeId, t.status, t.id),
    unique("order_idempotency_uq").on(t.storeId, t.idempotencyKey),
    foreignKey({ name: "order_landing_page_fk", columns: [t.storeId, t.landingPageId], foreignColumns: [landingPage.storeId, landingPage.id] }),
    foreignKey({ name: "order_replaces_fk", columns: [t.storeId, t.replacesOrderId], foreignColumns: [t.storeId, t.id] }),
    // One order is replaced at most once, whatever two tabs do.
    uniqueIndex("order_replaces_uq").on(t.storeId, t.replacesOrderId).where(sql`${t.replacesOrderId} is not null`),
    check("order_replaces_chk", sql`${t.replacesOrderId} <> ${t.id}`),
    foreignKey({ name: "order_shipping_account_fk", columns: [t.storeId, t.shippingAccountId, t.shippingAccountKind], foreignColumns: [storeShippingAccount.storeId, storeShippingAccount.id, storeShippingAccount.kind] }),
    check("order_kind_chk", sql`${t.hasPhysical} or ${t.hasDigital}`),
    check(
      "order_shipping_presence_chk",
      sql`(${t.hasPhysical} and ${t.shippingAddress} is not null and ${t.shippingAccountId} is not null and ${t.shippingAccountKind} is not null and ${t.courierCode} is not null and ${t.courier} is not null and ${t.originAreaId} is not null and ${t.destinationAreaId} is not null and ${t.destinationAreaLabel} is not null and ${t.weightKg} is not null)
        or (not ${t.hasPhysical} and ${t.shippingAddress} is null and ${t.shippingAccountId} is null and ${t.shippingAccountKind} is null and ${t.courierCode} is null and ${t.courier} is null and ${t.originAreaId} is null and ${t.destinationAreaId} is null and ${t.destinationAreaLabel} is null and ${t.weightKg} is null and ${t.trackingNumber} is null and ${t.shippingProviderCost} = 0 and ${t.shippingMargin} = 0 and ${t.shippingFee} = 0 and ${t.shippingDiscount} = 0)`,
    ),
    // T-111 (ADR-0016 decisions 7 and 8): digital lines forbid COD and require buyer e-mail (redaction clears email while stamping buyer_name = '[dihapus]').
    check("order_digital_rules_chk", sql`not ${t.hasDigital} or (${t.paymentMethod} <> 'cod' and (${t.buyerEmail} is not null or ${t.buyerName} = '[dihapus]'))`),
    // The immutable financial snapshot (`order_financials`) re-checks these figures against the exact BILL-4 allocation identity.
    check("order_total_chk", sql`${t.total} = ${t.subtotal} - ${t.goodsDiscount} + ${t.shippingFee} and ${t.subtotal} >= 0 and ${t.shippingFee} >= 0 and ${t.goodsDiscount} >= 0 and ${t.goodsDiscount} <= ${t.subtotal}`),
    check(
      "order_shipping_fee_chk",
      sql`${t.shippingFee} + ${t.shippingDiscount} = ${t.shippingProviderCost} + ${t.shippingMargin} and ${t.shippingDiscount} >= 0 and ${t.shippingDiscount} <= ${t.shippingProviderCost} and ${t.shippingProviderCost} >= 0 and ${t.shippingMargin} >= 0 and (not ${t.hasPhysical} or ${t.weightKg} >= 1)`,
    ),
    check("order_area_chk", sql`not ${t.hasPhysical} or (${t.originAreaId} ~ '^[a-f0-9]{24}$' and ${t.destinationAreaId} ~ '^[a-f0-9]{24}$')`),
    check(
      "order_status_chk",
      sql`${t.status} in ('awaiting_confirmation', 'on_hold', 'awaiting_payment', 'placed', 'processing', 'shipped', 'completed', 'cancelled', 'returned')`,
    ),
    // Confirmation states belong to COD only.
    check("order_cod_state_chk", sql`${t.paymentMethod} = 'cod' or ${t.status} not in ('awaiting_confirmation', 'on_hold')`),
    // Physical/mixed orders need a tracking number when shipped or completed; digital-only orders complete on payment with no tracking number.
    check("order_shipped_chk", sql`(${t.status} <> 'shipped' or (${t.hasPhysical} and ${t.trackingNumber} is not null)) and (${t.status} <> 'completed' or not ${t.hasPhysical} or ${t.trackingNumber} is not null)`),
    check("order_payment_chk", sql`${t.paymentMethod} in ('cod', 'manual_transfer', 'bank_transfer')`),
    check("order_source_chk", sql`${t.source} in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other', 'chat')`),
  ],
);

export const orderLine = pgTable(
  "order_line",
  {
    orderId: bigint("order_id", { mode: "number" }).notNull(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    variantId: bigint("variant_id", { mode: "number" }).notNull(),
    // Snapshot of the variant's external catalog id as a string (PR-12/PR-20 content id); never re-read from variant.
    variantCatalogId: text("variant_catalog_id").notNull(),
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title").notNull(),
    /** T-111: product kind and stock-tracking mode frozen at submit (restock skips lines with trackStock = false). */
    productKind: text("product_kind", { enum: PRODUCT_KINDS }).notNull().default("physical"),
    trackStock: boolean("track_stock").notNull().default(true),
    unitPrice: idr("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotal: idr("line_total").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.variantId] }),
    foreignKey({ name: "order_line_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [order.storeId, order.id] }),
    foreignKey({ name: "order_line_variant_fk", columns: [t.storeId, t.variantId], foreignColumns: [variant.storeId, variant.id] }),
    check("order_line_chk", sql`${t.quantity} > 0 and ${t.lineTotal} = ${t.unitPrice} * ${t.quantity} and ${t.productKind} in ('physical', 'digital') and (${t.productKind} <> 'physical' or ${t.trackStock})`),
  ],
);

// ---------------------------------------------------------------------------
// Audit (append-only by convention in M1; IAM-5).
// ---------------------------------------------------------------------------
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorUserId: text("actor_user_id").notNull(),
    storeId: bigint("store_id", { mode: "number" }),
    action: text("action").notNull(),
    reason: text("reason"),
    actorCapability: text("actor_capability"),
    purposeCode: text("purpose_code"),
    caseId: text("case_id"),
    subjectKind: text("subject_kind"),
    subjectId: text("subject_id"),
    accessLevel: text("access_level", { enum: ["masked", "full", "export", "write"] }),
    outcome: text("outcome", { enum: ["allowed", "denied"] }),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_store_idx").on(t.storeId, t.createdAt),
    index("audit_actor_idx").on(t.actorUserId, t.createdAt),
    index("audit_subject_idx").on(t.subjectKind, t.subjectId, t.createdAt),
    check("audit_access_level_chk", sql`${t.accessLevel} is null or ${t.accessLevel} in ('masked', 'full', 'export', 'write')`),
    check("audit_outcome_chk", sql`${t.outcome} is null or ${t.outcome} in ('allowed', 'denied')`),
  ],
);

// M2 track tables live in their own files so parallel branches merge cleanly.
export * from "./seller/commerce/schema-orders.ts";
export * from "./seller/commerce/schema-notes.ts";
export * from "./seller/commerce/schema-digital.ts";
export * from "./platform/schema-accounts.ts";
export * from "./platform/schema-terms.ts";
export * from "./platform/schema-domains.ts";
export * from "./ops/schema-ops.ts";
export * from "./storefront/schema-content.ts";
export * from "./storefront/schema-channels.ts";
export * from "./ops/jobs/schema-jobs.ts";
export * from "./shipping/schema-shipping.ts";
export * from "./seller/commerce/schema-catalog.ts";
export * from "./seller/commerce/schema-abuse.ts";
export * from "./ops/jobs/schema-notify.ts";
export * from "./storefront/schema-signals.ts";
export * from "./shipping/schema-fulfillment.ts";
export * from "./storefront/schema-feeds.ts";
export * from "./storefront/schema-landing.ts";
export * from "./storefront/schema-menus.ts";
export * from "./storefront/schema-reviews.ts";
export * from "./storefront/schema-traffic.ts";
export * from "./seller/commerce/schema-privacy.ts";
export * from "./seller/commerce/schema-abandoned.ts";
export * from "./payments/schema-payments.ts";
export * from "./ops/schema-console.ts";
export * from "./ops/schema-notice.ts";
export * from "./ops/schema-governance.ts";
export * from "./tax/schema-tax.ts";
export * from "./ledger/schema-ledger.ts";
export * from "./billing/schema-billing.ts";
export * from "./buyer/schema-buyer.ts";
export * from "./promotions/schema-promotions.ts";
export * from "./shipping/schema-accounts.ts";
export * from "./affiliate/schema-affiliate.ts";
