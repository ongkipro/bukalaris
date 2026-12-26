// T-180 / D-96: the store's own visit counters. Daily totals only: no visitor id, no address, no browser string, no page address, so nothing here
// is personal data. Re-exported by schema.ts; RLS and grants live in the hand-written part of migration 0047.
import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { product, store } from "../schema.ts";
import { landingPage } from "./schema-landing.ts";

/** Where a visit came from, decided once at its start. `other` = another site or an unknown campaign. */
export const TRAFFIC_SOURCES = ["direct", "search", "social", "whatsapp", "meta_ads", "google_ads", "tiktok_ads", "affiliate", "other"] as const;
export type TrafficSource = (typeof TRAFFIC_SOURCES)[number];
/** What an order may carry: a visit's source, or `chat` for an order the seller entered (T-182). Never a visit or cart source. */
export const ORDER_SOURCES = [...TRAFFIC_SOURCES, "chat"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];
export const TRAFFIC_DEVICES = ["phone", "tablet", "desktop"] as const;
export type TrafficDevice = (typeof TRAFFIC_DEVICES)[number];

/** One row per store, Asia/Jakarta day, source and device. A visit is one browser tab session, counted once; each later step is counted once per visit. */
export const storeTrafficDaily = pgTable(
  "store_traffic_daily",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    day: date("day").notNull(),
    source: text("source", { enum: TRAFFIC_SOURCES }).notNull(),
    device: text("device", { enum: TRAFFIC_DEVICES }).notNull(),
    visits: integer("visits").notNull().default(0),
    /** Visits that opened at least one product, put something in the cart, opened the checkout. */
    productVisits: integer("product_visits").notNull().default(0),
    cartVisits: integer("cart_visits").notNull().default(0),
    checkoutVisits: integer("checkout_visits").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.day, t.source, t.device] }),
    check("store_traffic_daily_enum_chk", sql`${t.source} in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other') and ${t.device} in ('phone', 'tablet', 'desktop')`),
    check("store_traffic_daily_count_chk", sql`${t.visits} >= 0 and ${t.productVisits} >= 0 and ${t.cartVisits} >= 0 and ${t.checkoutVisits} >= 0`),
  ],
);

/** Views and additions to the cart per product and Asia/Jakarta day, each counted once per visit and product. */
export const productTrafficDaily = pgTable(
  "product_traffic_daily",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    day: date("day").notNull(),
    views: integer("views").notNull().default(0),
    cartAdds: integer("cart_adds").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.day, t.productId] }),
    foreignKey({ name: "product_traffic_daily_product_fk", columns: [t.storeId, t.productId], foreignColumns: [product.storeId, product.id] }),
    check("product_traffic_daily_count_chk", sql`${t.views} >= 0 and ${t.cartAdds} >= 0`),
  ],
);

/** Visits that opened a landing page, per Asia/Jakarta day, each counted once per visit and page (T-204 S-09). Only the page's id: nothing about the visitor. */
export const landingTrafficDaily = pgTable(
  "landing_traffic_daily",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    landingPageId: bigint("landing_page_id", { mode: "number" }).notNull(),
    day: date("day").notNull(),
    visits: integer("visits").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.day, t.landingPageId] }),
    foreignKey({ name: "landing_traffic_daily_page_fk", columns: [t.storeId, t.landingPageId], foreignColumns: [landingPage.storeId, landingPage.id] }),
    check("landing_traffic_daily_count_chk", sql`${t.visits} >= 0`),
  ],
);
