import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { pgCode } from "../ops/capabilities.ts";
import { DomainError, requireCap, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { promoHubTitle } from "../promotions/storefront.ts";
import { auditLog, collection, landingPage, page, promoHub, storeMenu, storeMenuItem } from "../schema.ts";
import { validateAccessUrl } from "../seller/commerce/digital.ts";
import { hasPublishedPosts, listPublishedCollections, listPublishedPages } from "./content.ts";
import { MENU_TARGETS, MENUS, type MenuId, type MenuTarget } from "./schema-menus.ts";

export { MENU_TARGETS, MENUS, type MenuId, type MenuTarget } from "./schema-menus.ts";

// T-170 (SC-09): the store's header and footer menu. A store that never edited a menu has no `store_menu` row and keeps the navigation derived
// from its published collections and pages; the first save starts from that list, a reset deletes the row and returns to it.

export const MENU_MAX_ITEMS = 8;
export const MENU_MAX_CHILDREN = 10;
export const MENU_LABEL_MAX = 40;
export const MENU_STALE_EDIT = "Menu ini sudah diubah di tempat lain setelah kamu membukanya. Halaman ini sekarang menampilkan versi terbaru; ulangi perubahanmu.";

/** One entry as the storefront draws it. `href`: "" is the store's home, "#…" a place on it, "/…" a path of the store, anything else a full https address. */
export type MenuEntry = { label: string; href: string; children: MenuEntry[] };
/** The same entry in the editor: where it points, the target's own title, and whether buyers can open it now. */
export type MenuItem = { label: string; target: MenuTarget; targetId: number | null; url: string | null; slug: string | null; title: string | null; live: boolean; children: MenuItem[] };
type Published = { id: number; slug: string; title: string };
/** What the automatic navigation is derived from; `promo` is the promo page's title while the page is on, `blog` whether an article is published. */
export type MenuSource = { promo: string | null; blog: boolean; collections: Published[]; pages: Published[] };

const ROOTS: Partial<Record<MenuTarget, string>> = { collection: "/kategori/", page: "/", landing: "/lp/" };
const hrefOf = (i: MenuItem) => (i.target === "url" ? i.url! : i.target === "promo" || i.target === "blog" ? `/${i.target}` : i.target === "products" ? "#produk" : i.target === "home" ? "" : `${ROOTS[i.target]}${i.slug}`);
/** For buyers: an item whose target is not published is left out, and so is everything under it. */
const entries = (items: MenuItem[]): MenuEntry[] => items.filter((i) => i.live).map((i) => ({ label: i.label, href: hrefOf(i), children: entries(i.children) }));

const automaticItem = (target: MenuTarget, label: string, at?: Published): MenuItem => ({ label, target, targetId: at?.id ?? null, url: null, slug: at?.slug ?? null, title: at?.title ?? null, live: true, children: [] });
function automaticItems({ promo, blog, collections, pages }: MenuSource): Record<MenuId, MenuItem[]> {
  const footer = [...pages.map((p) => automaticItem("page", p.title, p)), ...(blog ? [automaticItem("blog", "Blog")] : [])];
  return { header: [...(promo ? [automaticItem("promo", "Promo")] : []), ...collections.map((c) => automaticItem("collection", c.title, c)), ...footer], footer };
}

/** Both menus of a store that never edited them: the promo page, then every published collection and page in the header, the pages in the footer. */
export function automaticMenus(source: MenuSource): Record<MenuId, MenuEntry[]> {
  const { header, footer } = automaticItems(source);
  return { header: entries(header), footer: entries(footer) };
}

/** The menus this store edited, in one query; a menu without its row is absent, an emptied one has no items. */
async function readMenus(tx: Executor, storeId: number): Promise<Partial<Record<MenuId, { updatedAt: string; items: MenuItem[] }>>> {
  const rows = await tx
    .select({
      menu: storeMenu.menu,
      updatedAt: storeMenu.updatedAt,
      id: storeMenuItem.id,
      parentId: storeMenuItem.parentId,
      label: storeMenuItem.label,
      target: storeMenuItem.target,
      url: storeMenuItem.url,
      targetId: sql<number | null>`coalesce(${collection.id}, ${page.id}, ${landingPage.id})`.mapWith(Number),
      slug: sql<string | null>`coalesce(${collection.slug}, ${page.slug}, ${landingPage.slug})`,
      title: sql<string | null>`coalesce(${collection.title}, ${page.title}, ${landingPage.title})`,
      live: sql<boolean>`case ${storeMenuItem.target} when 'collection' then ${collection.status} = 'published' when 'page' then ${page.status} = 'published' when 'landing' then ${landingPage.status} = 'published' when 'promo' then coalesce(${promoHub.enabled}, false) when 'blog' then exists (select 1 from page post where post.store_id = ${storeMenu.storeId} and post.kind = 'post' and post.status = 'published') else true end`,
    })
    .from(storeMenu)
    .leftJoin(storeMenuItem, and(eq(storeMenuItem.storeId, storeMenu.storeId), eq(storeMenuItem.menu, storeMenu.menu)))
    .leftJoin(collection, and(eq(collection.storeId, storeMenuItem.storeId), eq(collection.id, storeMenuItem.collectionId)))
    .leftJoin(page, and(eq(page.storeId, storeMenuItem.storeId), eq(page.id, storeMenuItem.pageId)))
    .leftJoin(landingPage, and(eq(landingPage.storeId, storeMenuItem.storeId), eq(landingPage.id, storeMenuItem.landingPageId)))
    .leftJoin(promoHub, eq(promoHub.storeId, storeMenu.storeId))
    .where(eq(storeMenu.storeId, storeId))
    .orderBy(asc(storeMenuItem.position), asc(storeMenuItem.id));
  const under = (menu: MenuId, parentId: number | null): MenuItem[] =>
    rows
      .filter((r) => r.id !== null && r.menu === menu && r.parentId === parentId)
      .map(({ id, label, target, targetId, url, slug, title, live }) => ({ label: label!, target: target!, targetId, url, slug, title, live, children: parentId === null ? under(menu, id) : [] }));
  return Object.fromEntries(rows.map((r) => [r.menu, { updatedAt: r.updatedAt.toISOString(), items: under(r.menu, null) }]));
}

/** Storefront: the menus this store edited, as buyers see them; null for one that is still automatic (`automaticMenus`). */
export async function publishedMenus(scope: StorefrontScope): Promise<Record<MenuId, MenuEntry[] | null>> {
  const own = await inStore(scope, ({ exec }) => readMenus(exec, scope.storeId));
  return { header: own.header ? entries(own.header.items) : null, footer: own.footer ? entries(own.footer.items) : null };
}

/** A name of at most `MENU_LABEL_MAX`, never ending in half an emoji. */
const cut = (label: string) => label.slice(0, MENU_LABEL_MAX).replace(/[\ud800-\udbff]$/, "").trim();

export type EditableMenu = { custom: boolean; /** For `expectedUpdatedAt`; "" while the menu is automatic. */ updatedAt: string; items: MenuItem[] };
/**
 * Both menus for the editor. A menu the store never edited comes as its automatic list, with every name cut to the limit of a saved item, so saving it
 * unchanged is never refused for a title the seller typed elsewhere. The list may hold more than `MENU_MAX_ITEMS` items: the save says so.
 */
export async function getMenus(scope: SellerScope): Promise<Record<MenuId, EditableMenu>> {
  requireCap(scope, "catalog.read");
  return inStore(scope, async (scope) => {
    const own = await readMenus(scope.exec, scope.storeId);
    const automatic = automaticItems({ promo: await promoHubTitle(scope), collections: await listPublishedCollections(scope), pages: await listPublishedPages(scope), blog: await hasPublishedPosts(scope) });
    const menu = (id: MenuId): EditableMenu =>
      own[id] ? { custom: true, ...own[id] } : { custom: false, updatedAt: "", items: automatic[id].map((i) => ({ ...i, label: cut(i.label) })) };
    return { header: menu("header"), footer: menu("footer") };
  });
}

const menuId = z.enum(MENUS, "Menu tidak dikenal.");
const fields = {
  label: z.string("Nama item wajib diisi.").trim().min(1, "Nama item wajib diisi.").max(MENU_LABEL_MAX, `Nama item maksimal ${MENU_LABEL_MAX} karakter supaya tidak terpotong di layar HP.`),
  target: z.enum(MENU_TARGETS, "Pilih tujuan item."),
  targetId: z.coerce.number().int().positive().nullish(),
  url: z.string().nullish(),
};
const child = z.strictObject(fields);
const top = z.strictObject({ ...fields, children: z.array(child).max(MENU_MAX_CHILDREN, `Submenu maksimal ${MENU_MAX_CHILDREN} item supaya daftarnya tetap mudah dibaca di layar HP.`).default([]) });
const menuItems = {
  header: z.array(top).max(MENU_MAX_ITEMS, `Menu header maksimal ${MENU_MAX_ITEMS} item utama supaya tetap mudah dibaca di layar HP. Jadikan sebagian sebagai submenu atau hapus.`),
  footer: z
    .array(top)
    .max(MENU_MAX_ITEMS, `Menu footer maksimal ${MENU_MAX_ITEMS} item supaya tetap ringkas di layar HP. Hapus sebagian.`)
    .refine((items) => items.every((i) => i.children.length === 0), "Submenu hanya tersedia di menu header."),
};
export type MenuItemInput = z.input<typeof top>;

/** The stored target of one item. A target of the store is checked by its foreign key, a web address here and by the table. */
function targetColumns(i: z.output<typeof child>) {
  if (i.target in ROOTS && !i.targetId) throw new DomainError("target_required", `Pilih tujuan untuk item "${i.label}".`);
  const idFor = (target: MenuTarget) => (i.target === target ? i.targetId : null);
  let url: string | null = null;
  if (i.target === "url")
    try {
      url = validateAccessUrl(i.url ?? "").url;
    } catch {
      throw new DomainError("invalid_url", `Alamat web untuk item "${i.label}" harus lengkap dan diawali https://, misalnya https://contoh.com.`);
    }
  return { label: i.label, target: i.target, collectionId: idFor("collection"), pageId: idFor("page"), landingPageId: idFor("landing"), url };
}

const isMenu = (storeId: number, menu: MenuId) => and(eq(storeMenu.storeId, storeId), eq(storeMenu.menu, menu));
const stale = () => new DomainError("stale_edit", MENU_STALE_EDIT);
/** Lock the menu and refuse a change from a page drawn before the last one (as SC-03, D-44); true when the store edited this menu before. */
async function lockMenu(tx: Executor, storeId: number, menu: MenuId, expected: string | undefined): Promise<boolean> {
  const [row] = await tx.select({ updatedAt: storeMenu.updatedAt }).from(storeMenu).where(isMenu(storeId, menu)).for("update");
  if (expected !== undefined && expected !== (row?.updatedAt.toISOString() ?? "")) throw stale();
  return row !== undefined;
}

/** Replace one menu with `rawItems`, in their order. `expectedUpdatedAt`: the `updatedAt` the editor was drawn with ("" for the automatic menu). */
export async function saveMenu(scope: SellerScope, rawMenu: unknown, rawItems: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  const menu = menuId.parse(rawMenu);
  const items = menuItems[menu].parse(rawItems);
  const rows = (list: z.output<typeof child>[], parentId: number | null) => list.map((i, position) => ({ ...targetColumns(i), storeId: scope.storeId, menu, parentId, position }));
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const updatedAt = new Date();
      if (await lockMenu(tx, scope.storeId, menu, opts.expectedUpdatedAt)) {
        await tx.update(storeMenu).set({ updatedAt }).where(isMenu(scope.storeId, menu));
        await tx.delete(storeMenuItem).where(and(eq(storeMenuItem.storeId, scope.storeId), eq(storeMenuItem.menu, menu)));
      } else {
        const [first] = await tx.insert(storeMenu).values({ storeId: scope.storeId, menu, updatedAt }).onConflictDoNothing().returning({ menu: storeMenu.menu });
        if (!first) throw stale(); // two first saves at once: the other one won
      }
      if (items.length > 0) {
        const tops = await tx.insert(storeMenuItem).values(rows(items, null)).returning({ id: storeMenuItem.id, position: storeMenuItem.position });
        const children = tops.flatMap((t) => rows(items[t.position]!.children, t.id));
        if (children.length > 0) await tx.insert(storeMenuItem).values(children);
      }
      await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `menu.save:${menu}` });
    });
  } catch (err) {
    if (pgCode(err) === "23503") throw new DomainError("foreign_target", "Tujuan salah satu item tidak ditemukan di toko ini. Pilih tujuan lain, lalu simpan lagi.");
    throw err;
  }
}

/** The menus one form sends, all or none. */
export async function saveMenus(scope: SellerScope, menus: Partial<Record<MenuId, { items: unknown; expectedUpdatedAt?: string }>>): Promise<void> {
  requireCap(scope, "catalog.write");
  await inStore(scope, async (own) => {
    for (const menu of MENUS) if (menus[menu]) await saveMenu(own, menu, menus[menu].items, menus[menu]);
  });
}

/** "Kembalikan ke otomatis": forget the store's own menu; the storefront derives it from the published collections and pages again. */
export async function resetMenu(scope: SellerScope, rawMenu: unknown, opts: { expectedUpdatedAt?: string } = {}): Promise<void> {
  requireCap(scope, "catalog.write");
  const menu = menuId.parse(rawMenu);
  await inStore(scope, async ({ exec: tx }) => {
    if (!(await lockMenu(tx, scope.storeId, menu, opts.expectedUpdatedAt))) return;
    await tx.delete(storeMenu).where(isMenu(scope.storeId, menu)); // its items go with it
    await tx.insert(auditLog).values({ actorUserId: scope.userId, storeId: scope.storeId, action: `menu.reset:${menu}` });
  });
}
