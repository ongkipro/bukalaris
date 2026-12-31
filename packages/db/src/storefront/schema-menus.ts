// T-170 (SC-09): a store's own header and footer menu. A `store_menu` row says the seller edited that menu; without one the storefront derives the
// navigation from the published collections and pages. Every target inside the store is a compound (store_id, target_id) foreign key, so an item can
// never point into another store and goes with its target. Re-exported by schema.ts.
import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, integer, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";
import { store } from "../schema.ts";
import { collection, page } from "./schema-content.ts";
import { landingPage } from "./schema-landing.ts";

export const MENUS = ["header", "footer"] as const;
export type MenuId = (typeof MENUS)[number];
export const MENU_TARGETS = ["home", "products", "promo", "blog", "collection", "page", "landing", "url"] as const;
export type MenuTarget = (typeof MENU_TARGETS)[number];

const list = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const storeMenu = pgTable(
  "store_menu",
  {
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    menu: text("menu", { enum: MENUS }).notNull(),
    /** Moves with every save: the editor's stale-edit check (as SC-03 and SC-07, D-44, D-48). */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.menu] }), check("store_menu_menu_chk", sql`${t.menu} in (${list(MENUS)})`)],
);

export const storeMenuItem = pgTable(
  "store_menu_item",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull(),
    menu: text("menu", { enum: MENUS }).notNull(),
    /** The top-level item this one opens under; header only, and the service writes one level. */
    parentId: bigint("parent_id", { mode: "number" }),
    position: integer("position").notNull(),
    label: text("label").notNull(),
    target: text("target", { enum: MENU_TARGETS }).notNull(),
    collectionId: bigint("collection_id", { mode: "number" }),
    pageId: bigint("page_id", { mode: "number" }),
    landingPageId: bigint("landing_page_id", { mode: "number" }),
    url: text("url"),
  },
  (t) => [
    unique("store_menu_item_menu_id_uq").on(t.storeId, t.menu, t.id),
    foreignKey({ name: "store_menu_item_menu_fk", columns: [t.storeId, t.menu], foreignColumns: [storeMenu.storeId, storeMenu.menu] }).onDelete("cascade"),
    foreignKey({ name: "store_menu_item_parent_fk", columns: [t.storeId, t.menu, t.parentId], foreignColumns: [t.storeId, t.menu, t.id] }).onDelete("cascade"),
    foreignKey({ name: "store_menu_item_collection_fk", columns: [t.storeId, t.collectionId], foreignColumns: [collection.storeId, collection.id] }).onDelete("cascade"),
    foreignKey({ name: "store_menu_item_page_fk", columns: [t.storeId, t.pageId], foreignColumns: [page.storeId, page.id] }).onDelete("cascade"),
    foreignKey({ name: "store_menu_item_landing_fk", columns: [t.storeId, t.landingPageId], foreignColumns: [landingPage.storeId, landingPage.id] }).onDelete("cascade"),
    check("store_menu_item_text_chk", sql`length(btrim(${t.label})) between 1 and 40 and ${t.position} >= 0`),
    check("store_menu_item_level_chk", sql`${t.parentId} is null or ${t.menu} = 'header'`),
    check(
      "store_menu_item_target_chk",
      sql`${t.target} in (${list(MENU_TARGETS)}) and (${t.target} = 'collection') = (${t.collectionId} is not null) and (${t.target} = 'page') = (${t.pageId} is not null) and (${t.target} = 'landing') = (${t.landingPageId} is not null) and (${t.target} = 'url') = (${t.url} is not null)`,
    ),
    // The same shape as a digital access link (0026): https only, no credentials, no blank.
    check("store_menu_item_url_chk", sql`${t.url} is null or (length(${t.url}) <= 2000 and ${t.url} ~ '^https://[^/\\s@]+(:[0-9]+)?(/[^\\s]*)?$')`),
  ],
);
