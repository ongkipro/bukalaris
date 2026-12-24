import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, foreignKey, index, integer, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { orderFinancials, product, store, user } from "../schema.ts";
import { AFFILIATE_ARREARS_DAYS_DEFAULT } from "./settings.ts";

// Platform-owned affiliate programme, phase 1 (T-52, ADR-0009, DATA-11). Three groups, three isolation classes
// (isolation-registry.ts): seller-owned opt-in settings keep the store policy (`tenant`); the affiliate's own records carry the
// own-affiliate policy on the transaction-local `app.affiliate_id` (`affiliate`); the discovery projection, the programme limits
// and the risk counters are `platform` / `shared-read` records. Every write to an affiliate-class table that checkout or the click
// entry point makes goes through a SECURITY DEFINER function of the T-52 migration section (the app role holds no INSERT there),
// and nothing in this file holds buyer contact or order identifiers on a column an affiliate may read.
//
// Out of scope here: wallet, ledger and payouts (T-53), the portal, storefronts and Owner console screens (T-54).

export const AFFILIATE_STATUSES = ["pending", "active", "rejected", "suspended", "closed"] as const;
export const OFFER_STATUSES = ["active", "paused", "withdrawn"] as const;
export const SELECTOR_STATUSES = ["active", "revoked"] as const;
export const ATTRIBUTION_METHODS = ["code", "link"] as const;
export const ATTRIBUTION_STATUSES = ["pending", "credited", "paid_out", "void"] as const;
/** T-108 (ADR-0015 decision 1): an affiliate's membership of one store's programme. */
export const MEMBERSHIP_STATUSES = ["pending", "active", "rejected", "suspended"] as const;
/** T-108 (ADR-0015 decision 4): the seller's obligation per attributed order. T-108 writes pending, void and payable; paid, confirmed and disputed belong to T-109. */
export const COMMISSION_STATUSES = ["pending", "void", "payable", "paid", "confirmed", "disputed"] as const;
/** T-109 (ADR-0015 decision 5): a seller-recorded payment, or the reversing record that undoes one (a recorded payment is never edited). */
export const PAYMENT_KINDS = ["payment", "reversal"] as const;
/** T-109 (D-39): the bank transaction data of decision 5 describes a bank transfer; another method is a later decision (the CHECK lists one value). */
export const PAYMENT_METHODS = ["bank_transfer"] as const;
/** T-109 (ADR-0015 decision 4): the affiliate's answer to one recorded payment, once (D-39: per payment, not per commission). */
export const PAYMENT_RESPONSES = ["confirmed", "disputed"] as const;
/** T-109 (ADR-0015 decision 8): the seller's programme terms (accepted when enabling) and the affiliate notice (accepted when applying). */
export const TERMS_KINDS = ["programme", "notice"] as const;
/** The only product origin of phase 1 (T-56 external sources are deferred). It never describes how an attribution was won. */
export const AFFILIATE_SOURCE = "bukalaris" as const;
/** Phase-1 fraud counters (SEC-20, SA-18): written only by the definer functions that observe the event. */
export const COUNTER_KINDS = ["click_captured", "self_referral_suppressed", "click_refused_rate", "click_non_navigation", "code_failure"] as const;
export type CounterKind = (typeof COUNTER_KINDS)[number];

const quoted = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
const idr = (name: string) => bigint(name, { mode: "number" });
const ident = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const storeKey = () => bigint("store_id", { mode: "number" }).notNull();
const affiliateKey = () => bigint("affiliate_id", { mode: "number" }).notNull();

// ── affiliate class ──────────────────────────────────────────────────────────────────────────────────────────

/** Platform affiliate account: a separate account type with its own login (IAM-13), never a seller membership and never owned by a store. */
export const affiliate = pgTable(
  "affiliate",
  {
    id: ident(),
    /** The authenticated account of the affiliate surface (`user`); one account, one affiliate. */
    userId: text("user_id").notNull().unique().references(() => user.id),
    displayName: text("display_name").notNull(),
    /** Canonical Indonesian mobile (`628…`, the T-57 normalisation): the self-referral comparison value. Protected: no public projection carries it. */
    contactPhone: text("contact_phone").notNull(),
    status: text("status", { enum: AFFILIATE_STATUSES }).notNull().default("active"),
    statusReason: text("status_reason"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamptz("reviewed_at"),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("affiliate_status_chk", sql`${t.status} in (${quoted(AFFILIATE_STATUSES)})`),
    check("affiliate_phone_chk", sql`${t.contactPhone} ~ '^628[0-9]{7,12}$'`),
    check("affiliate_name_chk", sql`char_length(btrim(${t.displayName})) between 2 and 80`),
    check("affiliate_reason_chk", sql`${t.status} not in ('rejected', 'suspended', 'closed') or char_length(btrim(coalesce(${t.statusReason}, ''))) between 1 and 500`),
  ],
);

/** A public promotion link (HTTP-27 `GET /r/<token>`): a selector for a destination, never authentication. Suspension is derived from the affiliate row, so reactivation restores the links. */
export const affiliateLink = pgTable(
  "affiliate_link",
  {
    id: ident(),
    affiliateId: affiliateKey().references(() => affiliate.id),
    token: text("token").notNull().unique(),
    storeId: storeKey().references(() => store.id),
    /** Optional product destination (an offer of the same store, compound FK); NULL sends the buyer to the store front page. */
    offerId: bigint("offer_id", { mode: "number" }),
    /** T-182 (C58): any product of the same store as the destination, with or without an offer row (compound FK); never together with `offer_id`. */
    productId: bigint("product_id", { mode: "number" }),
    /** The affiliate's own name for the link; the only field that may change besides the revocation. */
    label: text("label"),
    source: text("source").notNull().default(AFFILIATE_SOURCE),
    status: text("status", { enum: SELECTOR_STATUSES }).notNull().default("active"),
    /** Capture window of the link itself; a click already captured stays valid for its own window. */
    expiresAt: timestamptz("expires_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    revokedAt: timestamptz("revoked_at"),
  },
  (t) => [
    unique("affiliate_link_owner_uq").on(t.affiliateId, t.id),
    unique("affiliate_link_target_uq").on(t.id, t.affiliateId, t.storeId),
    foreignKey({ name: "affiliate_link_offer_fk", columns: [t.storeId, t.offerId], foreignColumns: [affiliateOffer.storeId, affiliateOffer.id] }),
    foreignKey({ name: "affiliate_link_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }),
    check("affiliate_link_destination_chk", sql`${t.offerId} is null or ${t.productId} is null`),
    check("affiliate_link_label_chk", sql`${t.label} is null or char_length(btrim(${t.label})) between 1 and 60`),
    index("affiliate_link_affiliate_idx").on(t.affiliateId, t.id),
    check("affiliate_link_token_chk", sql`${t.token} ~ '^[A-Za-z0-9_-]{16,64}$'`),
    check("affiliate_link_source_chk", sql`${t.source} = 'bukalaris'`),
    check("affiliate_link_status_chk", sql`${t.status} in (${quoted(SELECTOR_STATUSES)}) and (${t.status} = 'revoked') = (${t.revokedAt} is not null)`),
  ],
);

/** A typed affiliate code: globally unique in its normalised form (upper-case letters and digits, 4 to 24). */
export const affiliateCode = pgTable(
  "affiliate_code",
  {
    id: ident(),
    affiliateId: affiliateKey().references(() => affiliate.id),
    code: text("code").notNull().unique(),
    status: text("status", { enum: SELECTOR_STATUSES }).notNull().default("active"),
    expiresAt: timestamptz("expires_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    revokedAt: timestamptz("revoked_at"),
  },
  (t) => [
    unique("affiliate_code_owner_uq").on(t.affiliateId, t.id),
    check("affiliate_code_form_chk", sql`${t.code} ~ '^[A-Z0-9]{4,24}$'`),
    check("affiliate_code_status_chk", sql`${t.status} in (${quoted(SELECTOR_STATUSES)}) and (${t.status} = 'revoked') = (${t.revokedAt} is not null)`),
  ],
);

/**
 * A server-captured click: opaque id, the link's affiliate and store (matching-affiliate and matching-store foreign keys), server capture
 * and expiry times. No buyer identity, address, user agent, referrer, URL or fingerprint (PRIV-7). Immutable; deleted only by the
 * retention function `retention_purge_affiliate_click`, which first detaches the attribution evidence that points at it.
 */
export const affiliateClick = pgTable(
  "affiliate_click",
  {
    id: text("id").primaryKey(),
    linkId: bigint("link_id", { mode: "number" }).notNull(),
    affiliateId: affiliateKey(),
    storeId: storeKey(),
    offerId: bigint("offer_id", { mode: "number" }),
    capturedAt: timestamptz("captured_at").notNull().defaultNow(),
    /** `captured_at` + the attribution window of that moment: later policy changes never extend or shorten a click that exists. */
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (t) => [
    unique("affiliate_click_target_uq").on(t.id, t.affiliateId, t.storeId),
    foreignKey({ name: "affiliate_click_link_fk", columns: [t.linkId, t.affiliateId, t.storeId], foreignColumns: [affiliateLink.id, affiliateLink.affiliateId, affiliateLink.storeId] }),
    index("affiliate_click_affiliate_idx").on(t.affiliateId, t.capturedAt),
    index("affiliate_click_captured_idx").on(t.capturedAt),
    check("affiliate_click_id_chk", sql`${t.id} ~ '^c[0-9a-f]{32}$'`),
    check("affiliate_click_window_chk", sql`${t.expiresAt} > ${t.capturedAt}`),
  ],
);

/**
 * One commission obligation per order (`UNIQUE(order_id)`), frozen with the order. The amounts are derived inside the database from the
 * immutable `order_financials` / `order_line_financials` snapshot, never typed in. `click_id` is detached (NULL + `click_detached_at`)
 * when the raw click is retired; nothing else on the row ever changes except the T-53 state columns.
 */
export const affiliateAttribution = pgTable(
  "affiliate_attribution",
  {
    id: ident(),
    orderId: bigint("order_id", { mode: "number" }).notNull().unique("affiliate_attribution_order_uq"),
    storeId: storeKey(),
    affiliateId: affiliateKey().references(() => affiliate.id),
    source: text("source").notNull().default(AFFILIATE_SOURCE),
    method: text("method", { enum: ATTRIBUTION_METHODS }).notNull(),
    codeId: bigint("code_id", { mode: "number" }),
    clickId: text("click_id"),
    clickDetachedAt: timestamptz("click_detached_at"),
    /** Policy snapshots (ADR-0009 section 2): what applied when the order was placed. */
    windowDays: integer("window_days").notNull(),
    holdDays: integer("hold_days").notNull(),
    policyRevision: integer("policy_revision").notNull(),
    sellerPolicyRevision: integer("seller_policy_revision").notNull(),
    commissionBaseIdr: idr("commission_base_idr").notNull(),
    commissionIdr: idr("commission_idr").notNull(),
    status: text("status", { enum: ATTRIBUTION_STATUSES }).notNull().default("pending"),
    /** Set once by T-53 when the order is delivered and its sale released, plus the snapshotted hold. */
    eligibleAt: timestamptz("eligible_at"),
    creditRef: text("credit_ref"),
    voidReason: text("void_reason"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "affiliate_attribution_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [orderFinancials.storeId, orderFinancials.orderId] }),
    foreignKey({ name: "affiliate_attribution_code_fk", columns: [t.affiliateId, t.codeId], foreignColumns: [affiliateCode.affiliateId, affiliateCode.id] }),
    foreignKey({ name: "affiliate_attribution_click_fk", columns: [t.clickId, t.affiliateId, t.storeId], foreignColumns: [affiliateClick.id, affiliateClick.affiliateId, affiliateClick.storeId] }),
    index("affiliate_attribution_affiliate_idx").on(t.affiliateId, t.id),
    check("affiliate_attribution_source_chk", sql`${t.source} = 'bukalaris'`),
    check("affiliate_attribution_method_chk", sql`${t.method} in (${quoted(ATTRIBUTION_METHODS)}) and ((${t.method} = 'code') = (${t.codeId} is not null))`),
    check("affiliate_attribution_click_chk", sql`${t.clickId} is null or ${t.clickDetachedAt} is null`),
    check("affiliate_attribution_amounts_chk", sql`${t.commissionIdr} > 0 and ${t.commissionBaseIdr} >= ${t.commissionIdr} and ${t.windowDays} >= 1 and ${t.holdDays} >= 0 and ${t.policyRevision} >= 1 and ${t.sellerPolicyRevision} >= 1`),
    check("affiliate_attribution_status_chk", sql`${t.status} in (${quoted(ATTRIBUTION_STATUSES)}) and (${t.status} <> 'void' or ${t.voidReason} is not null) and (${t.status} in ('pending', 'void') or ${t.eligibleAt} is not null)`),
  ],
);

// ── tenant class: the seller's own opt-in settings ───────────────────────────────────────────────────────────

/** One per store: closed by default (no row = closed). The default rate is NULL until the seller chooses one: there is no invented initial rate. */
export const affiliateSellerPolicy = pgTable(
  "affiliate_seller_policy",
  {
    storeId: storeKey().primaryKey().references(() => store.id),
    participation: text("participation", { enum: ["closed", "open"] }).notNull().default("closed"),
    defaultRateBps: integer("default_rate_bps"),
    /** T-108 (D-31 OPEN-A5): applications become active without review. Off by default; the seller switches it per store. */
    autoApprove: boolean("auto_approve").notNull().default(false),
    revision: integer("revision").notNull().default(1),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("affiliate_seller_policy_state_chk", sql`${t.participation} in ('closed', 'open')`),
    check("affiliate_seller_policy_rate_chk", sql`${t.defaultRateBps} is null or ${t.defaultRateBps} between 0 and 10000`),
  ],
);

/** A product the seller opted in; `(store_id, source, product_id)` is unique and the product is the store's own (compound FK). */
export const affiliateOffer = pgTable(
  "affiliate_offer",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    source: text("source").notNull().default(AFFILIATE_SOURCE),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    status: text("status", { enum: OFFER_STATUSES }).notNull().default("active"),
    /** Per-product override in basis points; NULL means the store default. */
    rateBps: integer("rate_bps"),
    /** Source revision of the projection: bumped by every write. The offer's own writers and the product trigger bump it in their transaction; a price, stock, variant or image change does through the touch job after its commit (D-50, D-67). */
    revision: integer("revision").notNull().default(1),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_offer_store_id_uq").on(t.storeId, t.id),
    unique("affiliate_offer_product_uq").on(t.storeId, t.source, t.productId),
    foreignKey({ name: "affiliate_offer_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }),
    index("affiliate_offer_product_idx").on(t.storeId, t.productId),
    check("affiliate_offer_source_chk", sql`${t.source} = 'bukalaris'`),
    check("affiliate_offer_status_chk", sql`${t.status} in (${quoted(OFFER_STATUSES)})`),
    check("affiliate_offer_rate_chk", sql`${t.rateBps} is null or ${t.rateBps} between 0 and 10000`),
  ],
);

/** A seller's block of one platform affiliate, for its own store only: a block stops new attribution there and rewrites nothing that was earned. */
export const affiliateBlock = pgTable(
  "affiliate_block",
  {
    storeId: storeKey().references(() => store.id),
    affiliateId: affiliateKey().references(() => affiliate.id),
    reason: text("reason").notNull(),
    blockedBy: text("blocked_by").notNull(),
    blockedAt: timestamptz("blocked_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "affiliate_block_pk", columns: [t.storeId, t.affiliateId] }),
    check("affiliate_block_reason_chk", sql`char_length(btrim(${t.reason})) between 1 and 300`),
  ],
);

/**
 * T-108 (ADR-0015 decision 1, C-A4): one affiliate's membership of one store's programme; `UNIQUE(store_id, affiliate_id)` is the "one open application per
 * affiliate and store" of RL-AFF-STORE-APPLY. Created only by `affiliate_apply()` (definer, the affiliate's own context); the seller moves the state through
 * five column grants under the store policy. `display_name`, `channels` and `application_note` are the application as submitted: the whole C-A4 projection
 * the seller reviews (no e-mail, phone or tax identity), so the seller never reads the affiliate account itself. The affiliate reads its own rows only through
 * `affiliate_own_memberships()`.
 */
export const affiliateMembership = pgTable(
  "affiliate_membership",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    affiliateId: affiliateKey().references(() => affiliate.id),
    status: text("status", { enum: MEMBERSHIP_STATUSES }).notNull().default("pending"),
    displayName: text("display_name").notNull(),
    channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
    applicationNote: text("application_note"),
    /** T-109 (ADR-0015 decision 8): the affiliate-notice version the affiliate accepted with this application (NULL only for applications before 0029). */
    noticeVersion: integer("notice_version"),
    statusReason: text("status_reason"),
    /** T-182 (C60): the seller wrote `status_reason` in a form that says the affiliate reads it. False for every reason written before; set by the review itself. */
    reasonShared: boolean("reason_shared").notNull().default(false),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamptz("reviewed_at"),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_membership_store_affiliate_uq").on(t.storeId, t.affiliateId),
    index("affiliate_membership_affiliate_idx").on(t.affiliateId),
    check("affiliate_membership_status_chk", sql`${t.status} in (${quoted(MEMBERSHIP_STATUSES)}) and (${t.status} = 'pending' or ${t.reviewedAt} is not null)`),
    check("affiliate_membership_reason_chk", sql`${t.status} not in ('rejected', 'suspended') or char_length(btrim(coalesce(${t.statusReason}, ''))) between 1 and 300`),
    check("affiliate_membership_shared_chk", sql`not ${t.reasonShared} or ${t.statusReason} is not null`),
    check("affiliate_membership_application_chk", sql`char_length(btrim(${t.displayName})) between 2 and 80 and cardinality(${t.channels}) <= 5 and (${t.applicationNote} is null or char_length(${t.applicationNote}) <= 500)`),
  ],
);

/**
 * T-108 (ADR-0015 decision 4): the seller's commission obligation, one per attributed order (`UNIQUE(order_id)`, and the order must carry an attribution).
 * Written with the attribution by `affiliate_record_attribution()`, equal to it (guard); never a ledger entry and never platform money. The order status
 * trigger stamps delivery (`delivered_at`, `payable_at` = delivery + the snapshotted hold) and voids on a cancel or return before delivery; the
 * `affiliate.commission.release` job moves it to `payable` once `payable_at` has passed. `paid`, `confirmed` and `disputed` are T-109.
 */
export const affiliateCommission = pgTable(
  "affiliate_commission",
  {
    id: ident(),
    storeId: storeKey(),
    orderId: bigint("order_id", { mode: "number" }).notNull().unique("affiliate_commission_order_uq"),
    affiliateId: affiliateKey().references(() => affiliate.id),
    commissionBaseIdr: idr("commission_base_idr").notNull(),
    commissionIdr: idr("commission_idr").notNull(),
    /** Snapshot of `affiliate_hold_days` at order time (from the attribution). */
    holdDays: integer("hold_days").notNull(),
    status: text("status", { enum: COMMISSION_STATUSES }).notNull().default("pending"),
    deliveredAt: timestamptz("delivered_at"),
    payableAt: timestamptz("payable_at"),
    voidReason: text("void_reason"),
    voidedAt: timestamptz("voided_at"),
    /** T-109: the one non-reversed payment that covers it (set with `paid`, cleared when that payment is reversed); the coverage history is `affiliate_payment_item`. */
    paymentId: bigint("payment_id", { mode: "number" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_commission_store_id_uq").on(t.storeId, t.id),
    foreignKey({ name: "affiliate_commission_payment_fk", columns: [t.storeId, t.paymentId], foreignColumns: [affiliatePayment.storeId, affiliatePayment.id] }),
    check("affiliate_commission_payment_chk", sql`(${t.status} in ('paid', 'confirmed', 'disputed')) = (${t.paymentId} is not null)`),
    foreignKey({ name: "affiliate_commission_order_fk", columns: [t.storeId, t.orderId], foreignColumns: [orderFinancials.storeId, orderFinancials.orderId] }),
    foreignKey({ name: "affiliate_commission_attribution_fk", columns: [t.orderId], foreignColumns: [affiliateAttribution.orderId] }),
    index("affiliate_commission_store_idx").on(t.storeId, t.status),
    index("affiliate_commission_affiliate_idx").on(t.affiliateId, t.id),
    index("affiliate_commission_due_idx").on(t.status, t.payableAt),
    check("affiliate_commission_amounts_chk", sql`${t.commissionIdr} > 0 and ${t.commissionBaseIdr} >= ${t.commissionIdr} and ${t.holdDays} >= 0`),
    check(
      "affiliate_commission_status_chk",
      sql`${t.status} in (${quoted(COMMISSION_STATUSES)}) and (${t.deliveredAt} is null) = (${t.payableAt} is null) and (${t.status} in ('pending', 'void') or ${t.deliveredAt} is not null) and ((${t.status} = 'void') = (${t.voidReason} is not null and ${t.voidedAt} is not null))`,
    ),
  ],
);

// ── platform / shared-read class ─────────────────────────────────────────────────────────────────────────────

/**
 * The discovery read model (DATA-11): public seller and product fields of active opted-in offers, filled and withdrawn by the
 * `affiliate.catalog.project` job. `(source_revision, seller_policy_revision)` only ever grows (trigger), so a stale or replayed event cannot undo a newer
 * withdrawal. Nothing here is authoritative: checkout rechecks the live seller tables.
 */
export const affiliateCatalog = pgTable(
  "affiliate_catalog",
  {
    source: text("source").notNull().default(AFFILIATE_SOURCE),
    offerId: bigint("offer_id", { mode: "number" }).notNull(),
    storeId: storeKey(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    storeSlug: text("store_slug").notNull(),
    storeName: text("store_name").notNull(),
    productTitle: text("product_title").notNull(),
    /** URL segment of the product on the storefront (the slug, else the catalog id: DATA-5). */
    productPath: text("product_path").notNull(),
    priceFromIdr: idr("price_from_idr"),
    inStock: boolean("in_stock").notNull().default(false),
    imageMediaId: bigint("image_media_id", { mode: "number" }),
    /** Effective commission rate at projection time (public by design, IAM-3); NULL when the offer is not active. */
    rateBps: integer("rate_bps"),
    active: boolean("active").notNull().default(false),
    sourceRevision: integer("source_revision").notNull(),
    /** Revision of the store's affiliate policy at projection (0 = the store has none): a policy change reprojects every offer without touching the offer rows. */
    sellerPolicyRevision: integer("seller_policy_revision").notNull().default(0),
    projectedAt: timestamptz("projected_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_catalog_offer_pk").on(t.source, t.offerId),
    unique("affiliate_catalog_product_uq").on(t.source, t.storeId, t.productId),
    foreignKey({ name: "affiliate_catalog_offer_fk", columns: [t.storeId, t.offerId], foreignColumns: [affiliateOffer.storeId, affiliateOffer.id] }),
    index("affiliate_catalog_active_idx").on(t.active, t.storeId, t.productId),
    check("affiliate_catalog_source_chk", sql`${t.source} = 'bukalaris'`),
    check("affiliate_catalog_active_chk", sql`not ${t.active} or (${t.rateBps} is not null and ${t.priceFromIdr} is not null)`),
  ],
);

/** The programme limits (one row). The defaults are NAMED settings (settings.ts) that no owner has decided; the writer is T-54's console. */
export const affiliatePolicy = pgTable(
  "affiliate_policy",
  {
    id: smallint("id").primaryKey().default(1),
    minRateBps: integer("min_rate_bps").notNull(),
    maxRateBps: integer("max_rate_bps").notNull(),
    attributionWindowDays: integer("attribution_window_days").notNull(),
    holdDays: integer("hold_days").notNull(),
    /** T-109 (ADR-0015 decision 7): a `payable` commission older than this many days (since `payable_at`) is in arrears. Owner-configurable. */
    arrearsDays: integer("arrears_days").notNull().default(AFFILIATE_ARREARS_DAYS_DEFAULT),
    revision: integer("revision").notNull().default(1),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("affiliate_policy_arrears_chk", sql`${t.arrearsDays} between 1 and 365`),
    check("affiliate_policy_singleton_chk", sql`${t.id} = 1`),
    check("affiliate_policy_rate_chk", sql`${t.minRateBps} >= 0 and ${t.minRateBps} <= ${t.maxRateBps} and ${t.maxRateBps} <= 10000`),
    check("affiliate_policy_window_chk", sql`${t.attributionWindowDays} between 1 and 365 and ${t.holdDays} between 0 and 90`),
  ],
);

/** Daily per-affiliate fraud counters (SEC-20 phase 1); `affiliate_id` NULL = platform-wide (a failed code has no affiliate). Written by the definer functions that see the event. */
export const affiliateCounter = pgTable(
  "affiliate_counter",
  {
    day: date("day", { mode: "string" }).notNull(),
    kind: text("kind", { enum: COUNTER_KINDS }).notNull(),
    affiliateId: bigint("affiliate_id", { mode: "number" }).references(() => affiliate.id),
    n: idr("n").notNull().default(0),
  },
  (t) => [
    uniqueIndex("affiliate_counter_uq").on(t.day, t.kind, sql`coalesce(${t.affiliateId}, 0)`),
    check("affiliate_counter_kind_chk", sql`${t.kind} in (${quoted(COUNTER_KINDS)}) and ${t.n} >= 0`),
  ],
);

// ── T-109 (ADR-0015 decisions 5 to 9; D-39): payment records, corrections, the affiliate's answer, the frozen programme, terms and bank details ───────

/**
 * One seller payment to one affiliate for one store (decision 5), or the reversing record of one (`kind = 'reversal'`, negative amount, no bank data).
 * Written by the seller (store policy); never updated or deleted by any role (guard). Its amount equals the sum of its items (covered commissions and
 * applied corrections), checked at COMMIT (`affiliate_payment_sum_check`). The receiving account is stored as typed and masked by every projection.
 */
export const affiliatePayment = pgTable(
  "affiliate_payment",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    affiliateId: affiliateKey().references(() => affiliate.id),
    kind: text("kind", { enum: PAYMENT_KINDS }).notNull().default("payment"),
    reversesPaymentId: bigint("reverses_payment_id", { mode: "number" }).unique("affiliate_payment_reverses_uq"),
    amountIdr: idr("amount_idr").notNull(),
    method: text("method", { enum: PAYMENT_METHODS }),
    payerBankCode: text("payer_bank_code"),
    payerAccountName: text("payer_account_name"),
    payeeBankCode: text("payee_bank_code"),
    payeeAccountNumber: text("payee_account_number"),
    bankReference: text("bank_reference"),
    /** Transfer date and time as the seller typed it from the bank's record (decision 5). */
    transferredAt: timestamptz("transferred_at"),
    /** Reversal only: why the payment is undone. */
    reason: text("reason"),
    recordedBy: text("recorded_by").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_payment_store_id_uq").on(t.storeId, t.id),
    foreignKey({ name: "affiliate_payment_reverses_fk", columns: [t.storeId, t.reversesPaymentId], foreignColumns: [t.storeId, t.id] }),
    index("affiliate_payment_pair_idx").on(t.storeId, t.affiliateId, t.id),
    index("affiliate_payment_affiliate_idx").on(t.affiliateId, t.id),
    check(
      "affiliate_payment_shape_chk",
      sql`(${t.kind} = 'payment' and ${t.reversesPaymentId} is null and ${t.amountIdr} > 0 and ${t.reason} is null and ${t.method} in (${quoted(PAYMENT_METHODS)})
        and ${t.payerBankCode} ~ '^[A-Z0-9]{2,12}$' and ${t.payeeBankCode} ~ '^[A-Z0-9]{2,12}$' and ${t.payeeAccountNumber} ~ '^[0-9]{5,24}$'
        and char_length(btrim(${t.payerAccountName})) between 2 and 120 and char_length(btrim(${t.bankReference})) between 3 and 64 and ${t.transferredAt} is not null)
      or (${t.kind} = 'reversal' and ${t.reversesPaymentId} is not null and ${t.amountIdr} < 0 and char_length(btrim(coalesce(${t.reason}, ''))) between 1 and 300 and ${t.method} is null
        and ${t.payerBankCode} is null and ${t.payerAccountName} is null and ${t.payeeBankCode} is null and ${t.payeeAccountNumber} is null and ${t.bankReference} is null and ${t.transferredAt} is null)`,
    ),
    check("affiliate_payment_actor_chk", sql`char_length(btrim(${t.recordedBy})) between 1 and 120`),
  ],
);

/**
 * A manual correction against the affiliate's next payment (decision 4; D-38 A: a return after `payable` is never reversed automatically). Negative
 * deducts, positive adds. `payment_id` is the non-reversed payment that applied it (set by the item, cleared by that payment's reversal); every other
 * column is frozen. Visible to both sides (statement).
 */
export const affiliateCorrection = pgTable(
  "affiliate_correction",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    affiliateId: affiliateKey().references(() => affiliate.id),
    /** The obligation it corrects, when it is about one (for example the order returned after it became payable). */
    commissionId: bigint("commission_id", { mode: "number" }),
    amountIdr: idr("amount_idr").notNull(),
    reason: text("reason").notNull(),
    paymentId: bigint("payment_id", { mode: "number" }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_correction_store_id_uq").on(t.storeId, t.id),
    foreignKey({ name: "affiliate_correction_commission_fk", columns: [t.storeId, t.commissionId], foreignColumns: [affiliateCommission.storeId, affiliateCommission.id] }),
    foreignKey({ name: "affiliate_correction_payment_fk", columns: [t.storeId, t.paymentId], foreignColumns: [affiliatePayment.storeId, affiliatePayment.id] }),
    index("affiliate_correction_pair_idx").on(t.storeId, t.affiliateId, t.id),
    check("affiliate_correction_chk", sql`${t.amountIdr} <> 0 and char_length(btrim(${t.reason})) between 1 and 300 and char_length(btrim(${t.createdBy})) between 1 and 120`),
  ],
);

/** What one payment covers: exactly one commission (its full amount) or one correction (its amount). Inserted only in the payment's own transaction; immutable. */
export const affiliatePaymentItem = pgTable(
  "affiliate_payment_item",
  {
    id: ident(),
    storeId: storeKey(),
    paymentId: bigint("payment_id", { mode: "number" }).notNull(),
    commissionId: bigint("commission_id", { mode: "number" }),
    correctionId: bigint("correction_id", { mode: "number" }),
    amountIdr: idr("amount_idr").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "affiliate_payment_item_payment_fk", columns: [t.storeId, t.paymentId], foreignColumns: [affiliatePayment.storeId, affiliatePayment.id] }),
    foreignKey({ name: "affiliate_payment_item_commission_fk", columns: [t.storeId, t.commissionId], foreignColumns: [affiliateCommission.storeId, affiliateCommission.id] }),
    foreignKey({ name: "affiliate_payment_item_correction_fk", columns: [t.storeId, t.correctionId], foreignColumns: [affiliateCorrection.storeId, affiliateCorrection.id] }),
    unique("affiliate_payment_item_commission_uq").on(t.paymentId, t.commissionId),
    unique("affiliate_payment_item_correction_uq").on(t.paymentId, t.correctionId),
    index("affiliate_payment_item_commission_idx").on(t.commissionId),
    check("affiliate_payment_item_chk", sql`((${t.commissionId} is null) <> (${t.correctionId} is null)) and ${t.amountIdr} <> 0 and (${t.commissionId} is null or ${t.amountIdr} > 0)`),
  ],
);

/** The affiliate's one answer to one payment (D-39: per payment): `confirmed`, or `disputed` with a short reason. Written by `affiliate_respond_payment()`; immutable. */
export const affiliatePaymentResponse = pgTable(
  "affiliate_payment_response",
  {
    paymentId: bigint("payment_id", { mode: "number" }).primaryKey(),
    storeId: storeKey(),
    affiliateId: affiliateKey().references(() => affiliate.id),
    outcome: text("outcome", { enum: PAYMENT_RESPONSES }).notNull(),
    reason: text("reason"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "affiliate_payment_response_payment_fk", columns: [t.storeId, t.paymentId], foreignColumns: [affiliatePayment.storeId, affiliatePayment.id] }),
    check(
      "affiliate_payment_response_chk",
      sql`${t.outcome} in (${quoted(PAYMENT_RESPONSES)}) and ((${t.outcome} = 'disputed') = (${t.reason} is not null)) and (${t.reason} is null or char_length(btrim(${t.reason})) between 3 and 300)`,
    ),
  ],
);

/**
 * An Owner console freeze of one store's programme (decision 7, C-A8): while a row has no `lifted_at`, the store takes no new membership and no new
 * attribution; existing obligations stay payable. One open freeze per store; lifting stamps the row once. The seller reads its own rows.
 */
export const affiliateProgrammeFreeze = pgTable(
  "affiliate_programme_freeze",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    reason: text("reason").notNull(),
    frozenBy: text("frozen_by").notNull(),
    frozenAt: timestamptz("frozen_at").notNull().defaultNow(),
    liftReason: text("lift_reason"),
    liftedBy: text("lifted_by"),
    liftedAt: timestamptz("lifted_at"),
  },
  (t) => [
    uniqueIndex("affiliate_programme_freeze_open_uq").on(t.storeId).where(sql`${t.liftedAt} is null`),
    check(
      "affiliate_programme_freeze_chk",
      sql`char_length(btrim(${t.reason})) between 1 and 300 and char_length(btrim(${t.frozenBy})) between 1 and 120
        and ((${t.liftedAt} is null) = (${t.liftedBy} is null)) and ((${t.liftedAt} is null) = (${t.liftReason} is null))
        and (${t.liftReason} is null or char_length(btrim(${t.liftReason})) between 1 and 300)`,
    ),
  ],
);

/** Versioned terms texts (decision 8): the seller's programme terms and the affiliate notice. Append-only; seeded by migration 0029 as drafts. */
export const affiliateTermsVersion = pgTable(
  "affiliate_terms_version",
  {
    kind: text("kind", { enum: TERMS_KINDS }).notNull(),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    /** Plain Indonesian text, rendered as text, never HTML. */
    body: text("body").notNull(),
    /** True until the owner-approved copy replaces it (ADR-0015 decision 8 asks for owner-approved wording). */
    draft: boolean("draft").notNull().default(true),
    createdBy: text("created_by").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "affiliate_terms_version_pk", columns: [t.kind, t.version] }),
    check("affiliate_terms_version_chk", sql`${t.kind} in (${quoted(TERMS_KINDS)}) and ${t.version} >= 1 and char_length(btrim(${t.title})) between 5 and 200 and char_length(btrim(${t.body})) between 50 and 20000`),
  ],
);

/** The store owner's acceptance of one programme-terms version when enabling the programme (store policy, append-only). */
export const affiliateTermsAcceptance = pgTable(
  "affiliate_terms_acceptance",
  {
    id: ident(),
    storeId: storeKey().references(() => store.id),
    kind: text("kind").notNull().default("programme"),
    version: integer("version").notNull(),
    acceptedBy: text("accepted_by").notNull(),
    acceptedAt: timestamptz("accepted_at").notNull().defaultNow(),
  },
  (t) => [
    unique("affiliate_terms_acceptance_uq").on(t.storeId, t.kind, t.version),
    foreignKey({ name: "affiliate_terms_acceptance_version_fk", columns: [t.kind, t.version], foreignColumns: [affiliateTermsVersion.kind, affiliateTermsVersion.version] }),
    check("affiliate_terms_acceptance_chk", sql`${t.kind} = 'programme' and char_length(btrim(${t.acceptedBy})) between 1 and 120`),
  ],
);

/**
 * The affiliate's bank details (decision 9, C-A7): append-only, the newest row is current. Inserted only with a fresh second-factor verification of the
 * affiliate's own session (guard), which also writes the audit row and the e-mail notice. Shown unmasked only to the paying store's finance role through
 * `affiliate_payee_account()`; masked everywhere else.
 */
export const affiliateBankAccount = pgTable(
  "affiliate_bank_account",
  {
    id: ident(),
    affiliateId: affiliateKey().references(() => affiliate.id),
    bankCode: text("bank_code").notNull(),
    accountNumber: text("account_number").notNull(),
    holderName: text("holder_name").notNull(),
    /** The affiliate session whose fresh second-factor verification authorised this change (the guard re-checks it). */
    stepUpSessionId: text("step_up_session_id").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("affiliate_bank_account_affiliate_idx").on(t.affiliateId, t.id),
    check("affiliate_bank_account_chk", sql`${t.bankCode} ~ '^[A-Z0-9]{2,12}$' and ${t.accountNumber} ~ '^[0-9]{5,24}$' and char_length(btrim(${t.holderName})) between 2 and 120`),
  ],
);
