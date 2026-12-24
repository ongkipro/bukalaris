import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { SellerScope, StorefrontScope } from "../src/platform/scoped.ts";
import { withStore } from "../src/platform/tenant.ts";
import { savePromoHub } from "../src/promotions/manage.ts";
import { promoHubTitle } from "../src/promotions/storefront.ts";
import { auditLog, collection, storeMenu, storeMenuItem } from "../src/schema.ts";
import { createCollection, createPage, listPublishedCollections, listPublishedPages, unpublishPage, updateCollection, updatePage } from "../src/storefront/content.ts";
import { createLandingPage, getLandingPage, publishLandingPage, unpublishLandingPage } from "../src/storefront/landing.ts";
import { automaticMenus, getMenus, MENU_STALE_EDIT, publishedMenus, resetMenu, saveMenu, type MenuItem } from "../src/storefront/menus.ts";
import { admin, db, makeStore, platform } from "./helpers.ts";

// T-170 (SC-09): the store's own header and footer menu. Every service call runs as bukalaris_app inside the store's RLS context.

type Store = Awaited<ReturnType<typeof makeStore>>;
const promo = (s: Store, enabled: boolean) =>
  savePromoHub(s.owner, { enabled, title: "Promo akhir tahun", subtitle: "", bannerMediaId: null, bannerCtaLabel: "", bannerCtaHref: "", freeShipEnabled: false, freeShipThresholdIdr: 0, percentRounding: "floor", featuredCollectionIds: [] });
const page = (s: Store, title: string, slug: string, status: "draft" | "published" = "published") => createPage(s.owner, { title, slug, body: "Isi halaman", status });
const cat = (s: Store, title: string, slug: string, status: "draft" | "published" = "published") => createCollection(s.owner, { title, slug, description: "", status, productIds: [] });
async function landing(s: Store, slug: string, publish: boolean) {
  const id = await createLandingPage(s.owner, { title: "Promo Kaos", slug });
  if (publish) await publishLandingPage(s.owner, id, (await getLandingPage(s.owner, id))!.draftRevisionId);
  return id;
}
/** What the storefront header and footer draw: the store's own menu, or the automatic one (as `storeShell`). */
async function seen(sf: StorefrontScope) {
  const [own, promoTitle, collections, pages] = [await publishedMenus(sf), await promoHubTitle(sf), await listPublishedCollections(sf), await listPublishedPages(sf)];
  const auto = automaticMenus({ promo: promoTitle, collections, pages });
  return { header: own.header ?? auto.header, footer: own.footer ?? auto.footer };
}
const links = (items: { label: string; href: string }[]) => items.map((i) => `${i.label} ${i.href}`);
/** The editor's items as it sends them back. */
const input = (items: MenuItem[]): Parameters<typeof saveMenu>[2] => items.map(({ label, target, targetId, url, children }) => ({ label, target, targetId, url, children: children.map((c) => ({ label: c.label, target: c.target, targetId: c.targetId, url: c.url })) }));
const home = { label: "Beranda", target: "home" };
const web = (label: string, url = "https://contoh.com") => ({ label, target: "url", url });

describe("T-170 automatic menu", () => {
  it("a store that never edited a menu keeps the navigation derived from its published collections and pages", async () => {
    const s = await makeStore("toko-a");
    await promo(s, true);
    await cat(s, "Kaos", "kaos");
    await cat(s, "Rahasia", "rahasia", "draft");
    await page(s, "Cara Pesan", "cara-pesan");
    await page(s, "Draf", "draf", "draft");
    expect(await publishedMenus(s.sf)).toEqual({ header: null, footer: null });
    const shown = await seen(s.sf);
    expect(links(shown.header)).toEqual(["Promo /promo", "Kaos /collections/kaos", "Cara Pesan /pages/cara-pesan"]);
    expect(links(shown.footer)).toEqual(["Cara Pesan /pages/cara-pesan"]);
    const { header, footer } = await getMenus(s.owner);
    expect(header).toMatchObject({ custom: false, updatedAt: "" });
    expect(header.items.map((i) => [i.label, i.target, i.live])).toEqual([["Promo", "promo", true], ["Kaos", "collection", true], ["Cara Pesan", "page", true]]);
    expect(footer).toMatchObject({ custom: false, items: [{ label: "Cara Pesan", target: "page", title: "Cara Pesan" }] });
  });

  it("the first save starts from that list, the other menu stays automatic, and a reset returns to it", async () => {
    const s = await makeStore("toko-a");
    await cat(s, "Kaos", "kaos");
    await page(s, "Cara Pesan", "cara-pesan");
    const first = (await getMenus(s.owner)).header;
    await saveMenu(s.owner, "header", [...input(first.items) as object[], home], { expectedUpdatedAt: first.updatedAt });
    expect(links((await seen(s.sf)).header)).toEqual(["Kaos /collections/kaos", "Cara Pesan /pages/cara-pesan", "Beranda "]);

    // The seller's own list no longer follows the catalog; the untouched footer does.
    await cat(s, "Celana", "celana");
    await page(s, "Kontak", "kontak");
    expect(links((await seen(s.sf)).header)).toEqual(["Kaos /collections/kaos", "Cara Pesan /pages/cara-pesan", "Beranda "]);
    expect(links((await seen(s.sf)).footer)).toEqual(["Cara Pesan /pages/cara-pesan", "Kontak /pages/kontak"]);

    const edited = (await getMenus(s.owner)).header;
    expect(edited.custom).toBe(true);
    await resetMenu(s.owner, "header", { expectedUpdatedAt: edited.updatedAt });
    expect(links((await seen(s.sf)).header)).toEqual(["Kaos /collections/kaos", "Celana /collections/celana", "Cara Pesan /pages/cara-pesan", "Kontak /pages/kontak"]);
    expect(await platform.select().from(storeMenuItem)).toEqual([]);
    await resetMenu(s.owner, "header"); // already automatic: nothing to forget, nothing to audit
    const actions = (await platform.select({ action: auditLog.action }).from(auditLog).where(sql`${auditLog.action} like 'menu.%'`).orderBy(auditLog.id)).map((a) => a.action);
    expect(actions).toEqual(["menu.save:header", "menu.reset:header"]);
  });

  it("an emptied menu shows nothing; it does not fall back to the automatic one", async () => {
    const s = await makeStore("toko-a");
    await page(s, "Cara Pesan", "cara-pesan");
    await saveMenu(s.owner, "footer", []);
    expect((await seen(s.sf)).footer).toEqual([]);
    expect((await getMenus(s.owner)).footer).toMatchObject({ custom: true, items: [] });
  });

  it("more automatic items than a menu holds are all listed; saving them is refused with the reason, and a long title is cut to fit", async () => {
    const s = await makeStore("toko-a");
    const long = "Koleksi pakaian muslim keluarga untuk Lebaran";
    for (let i = 1; i <= 9; i++) await cat(s, i === 1 ? long : `Koleksi ${i}`, `koleksi-${i}`);
    const { items } = (await getMenus(s.owner)).header;
    expect(items).toHaveLength(9);
    expect(items[0]).toMatchObject({ label: long.slice(0, 40).trim(), title: long });
    expect((await seen(s.sf)).header[0]!.label, "the page itself is unchanged").toBe(long);
    await expect(saveMenu(s.owner, "header", input(items))).rejects.toThrow(/maksimal 8 item utama supaya tetap mudah dibaca/);
    await saveMenu(s.owner, "header", input(items.slice(0, 8)));
    expect((await seen(s.sf)).header).toHaveLength(8);
  });
});

describe("T-170 targets", () => {
  it("every kind of target opens where it should, sub-items included", async () => {
    const s = await makeStore("toko-a");
    await promo(s, true);
    const [collectionId, pageId, landingId] = [await cat(s, "Kaos", "kaos"), await page(s, "Cara Pesan", "cara-pesan"), await landing(s, "promo-kaos", true)];
    await saveMenu(s.owner, "header", [
      home,
      { label: "Belanja", target: "products", children: [{ label: "Kaos", target: "collection", targetId: collectionId }, { label: "Spesial", target: "landing", targetId: landingId }] },
      { label: "Promo", target: "promo" },
      { label: "Bantuan", target: "page", targetId: pageId },
      web("Instagram", " https://instagram.com/contoh?ref=1 "),
    ]);
    const { header } = await seen(s.sf);
    expect(links(header)).toEqual(["Beranda ", "Belanja #produk", "Promo /promo", "Bantuan /pages/cara-pesan", "Instagram https://instagram.com/contoh?ref=1"]);
    expect(links(header[1]!.children)).toEqual(["Kaos /collections/kaos", "Spesial /lp/promo-kaos"]);
  });

  it("an item whose target is not published is hidden from buyers with its sub-items and marked in the editor, and comes back with it", async () => {
    const s = await makeStore("toko-a");
    const [collectionId, pageId, landingId] = [await cat(s, "Kaos", "kaos"), await page(s, "Cara Pesan", "cara-pesan"), await landing(s, "promo-kaos", true)];
    await promo(s, true);
    const items = [
      { label: "Bantuan", target: "page", targetId: pageId, children: [web("Blog")] },
      { label: "Kaos", target: "collection", targetId: collectionId },
      { label: "Spesial", target: "landing", targetId: landingId },
      { label: "Promo", target: "promo" },
      { ...home, children: [{ label: "Kaos", target: "collection", targetId: collectionId }] },
    ];
    await saveMenu(s.owner, "header", items);
    expect((await seen(s.sf)).header).toHaveLength(5);

    await unpublishPage(s.owner, pageId);
    await updateCollection(s.owner, collectionId, { title: "Kaos", slug: "kaos", description: "", status: "draft", productIds: [] });
    await unpublishLandingPage(s.owner, landingId);
    await promo(s, false);
    expect(await seen(s.sf)).toMatchObject({ header: [{ label: "Beranda", children: [] }] });
    const inEditor = (await getMenus(s.owner)).header.items;
    expect(inEditor.map((i) => [i.label, i.live])).toEqual([["Bantuan", false], ["Kaos", false], ["Spesial", false], ["Promo", false], ["Beranda", true]]);
    expect(inEditor[4]!.children).toMatchObject([{ label: "Kaos", live: false, title: "Kaos" }]);

    await updatePage(s.owner, pageId, { title: "Cara Pesan", slug: "cara-pesan", body: "Isi halaman", intent: "publish" });
    expect((await seen(s.sf)).header.map((i) => [i.label, i.children.length])).toEqual([["Bantuan", 1], ["Beranda", 0]]);
  });

  it("an item goes with its target, and its sub-items with it", async () => {
    const s = await makeStore("toko-a");
    const collectionId = await cat(s, "Kaos", "kaos");
    await saveMenu(s.owner, "header", [{ label: "Kaos", target: "collection", targetId: collectionId, children: [web("Blog")] }, home]);
    await admin.delete(collection).where(eq(collection.id, collectionId));
    expect((await getMenus(s.owner)).header.items.map((i) => i.label)).toEqual(["Beranda"]);
    expect(await platform.select({ label: storeMenuItem.label }).from(storeMenuItem)).toEqual([{ label: "Beranda" }]);
  });

  it("a web address must be a full https address, for the service and for the database", async () => {
    const s = await makeStore("toko-a");
    for (const url of ["http://contoh.com", "javascript:alert(1)", "//contoh.com", "/pages/x", "contoh.com", "https://", "https://a:b@contoh.com", "https://contoh.com/a b", "data:text/html,x", "", undefined]) {
      await expect(saveMenu(s.owner, "footer", [{ label: "Blog", target: "url", url }]), String(url)).rejects.toMatchObject({ code: "invalid_url", message: expect.stringMatching(/"Blog".*https:\/\//) });
    }
    expect(await platform.select().from(storeMenu)).toEqual([]);
    await saveMenu(s.owner, "footer", [web("Blog")]);
    const direct = (url: string) => admin.insert(storeMenuItem).values({ storeId: s.storeId, menu: "footer", position: 1, label: "X", target: "url", url });
    for (const url of ["http://contoh.com", "javascript:alert(1)", "https://a@b.com"]) await expect(direct(url), url).rejects.toMatchObject({ cause: { constraint_name: "store_menu_item_url_chk" } });
    // A target is exactly the column it names, and only the header has a second level.
    await expect(admin.insert(storeMenuItem).values({ storeId: s.storeId, menu: "footer", position: 1, label: "X", target: "home", url: "https://contoh.com" })).rejects.toMatchObject({ cause: { constraint_name: "store_menu_item_target_chk" } });
    const [parent] = await platform.select({ id: storeMenuItem.id }).from(storeMenuItem);
    await expect(admin.insert(storeMenuItem).values({ storeId: s.storeId, menu: "footer", parentId: parent!.id, position: 0, label: "X", target: "home" })).rejects.toMatchObject({ cause: { constraint_name: "store_menu_item_level_chk" } });
  });

  it("limits say why: 8 items, 10 sub-items, 40 characters, sub-items only in the header, a target that needs choosing", async () => {
    const s = await makeStore("toko-a");
    const refuse = (menu: string, items: unknown, why: RegExp) => expect(saveMenu(s.owner, menu, items)).rejects.toThrow(why);
    await refuse("header", Array(9).fill(home), /maksimal 8 item utama supaya .* layar HP/);
    await refuse("header", [{ ...home, children: Array(11).fill(home) }], /Submenu maksimal 10 item supaya .* layar HP/);
    await refuse("header", [{ ...home, label: "x".repeat(41) }], /maksimal 40 karakter supaya tidak terpotong/);
    await refuse("header", [{ ...home, label: "  " }], /wajib diisi/);
    await refuse("header", [{ ...home, children: [{ ...home, children: [home] }] }], /children/); // a third level is not a shape the editor can send
    await refuse("footer", Array(9).fill(home), /footer maksimal 8 item supaya/);
    await refuse("footer", [{ ...home, children: [home] }], /hanya tersedia di menu header/);
    await refuse("footer", [{ label: "Bantuan", target: "page" }], /Pilih tujuan untuk item "Bantuan"/);
    await refuse("sidebar", [home], /Menu tidak dikenal/);
    expect(await platform.select().from(storeMenu)).toEqual([]);
    await saveMenu(s.owner, "header", Array(8).fill({ ...home, label: "x".repeat(40), children: Array(10).fill(home) }));
    expect(await platform.select().from(storeMenuItem)).toHaveLength(88);
  });
});

describe("T-170 access and concurrency", () => {
  it("two stores: a menu never points into another store, and neither store reads, replaces or resets the other's", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const foreign = { collection: await cat(b, "Milik B", "milik-b"), page: await page(b, "Halaman B", "halaman-b"), landing: await landing(b, "landing-b", true) };
    await saveMenu(b.owner, "header", [{ label: "Milik B", target: "collection", targetId: foreign.collection }]);
    await saveMenu(a.owner, "header", [home]);
    for (const [target, targetId] of Object.entries(foreign)) {
      await expect(saveMenu(a.owner, "header", [{ label: "Curi", target, targetId }]), target).rejects.toMatchObject({ code: "foreign_target" });
    }
    expect((await getMenus(a.owner)).header.items.map((i) => i.label), "a refused save leaves the menu as it was").toEqual(["Beranda"]);
    // The database holds the rule without the service, for any role.
    await expect(admin.insert(storeMenuItem).values({ storeId: a.storeId, menu: "header", position: 1, label: "Curi", target: "page", pageId: foreign.page })).rejects.toMatchObject({ cause: { constraint_name: "store_menu_item_page_fk" } });

    await resetMenu(a.owner, "header");
    await saveMenu(a.owner, "header", [web("Punya A")]);
    expect(links((await seen(b.sf)).header)).toEqual(["Milik B /collections/milik-b"]);
    expect(links((await seen(a.sf)).header)).toEqual(["Punya A https://contoh.com/"]);
    expect((await getMenus(b.owner)).header.items).toMatchObject([{ label: "Milik B", title: "Milik B" }]);
    // The service's own store filter alone: the platform pool is not bound by row-level security.
    const bare = <T extends SellerScope | StorefrontScope>(scope: T): T => ({ ...scope, exec: platform });
    expect(links((await publishedMenus(bare(a.sf))).header!)).toEqual(["Punya A https://contoh.com/"]);
    expect((await getMenus(bare(a.owner))).header.items.map((i) => i.label)).toEqual(["Punya A"]);
    await saveMenu(bare(a.owner), "header", [home]);
    await resetMenu(bare(a.owner), "header");
    await saveMenu(bare(a.owner), "header", [web("Punya A")]);
    expect((await getMenus(b.owner)).header.items.map((i) => i.label)).toEqual(["Milik B"]);
    // Row-level security alone, with no store filter in the statement: A's context sees and deletes A's rows only.
    const visible = await withStore(db, a.storeId, async (tx) => {
      await tx.delete(storeMenuItem);
      return tx.select({ storeId: storeMenu.storeId }).from(storeMenu);
    });
    expect(visible).toEqual([{ storeId: a.storeId }]);
    expect(await platform.select({ storeId: storeMenuItem.storeId }).from(storeMenuItem)).toEqual([{ storeId: b.storeId }]);
  });

  it("a save or reset from a page drawn before the last change is refused, two first saves at once included", async () => {
    const s = await makeStore("toko-a");
    const stale = { code: "stale_edit", message: MENU_STALE_EDIT };
    const both = await Promise.allSettled([saveMenu(s.owner, "header", [home], { expectedUpdatedAt: "" }), saveMenu(s.owner, "header", [web("Blog")], { expectedUpdatedAt: "" })]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: stale });
    expect(await platform.select().from(storeMenuItem)).toHaveLength(1);

    const drawn = (await getMenus(s.owner)).header.updatedAt;
    await saveMenu(s.owner, "header", [home, web("Blog")], { expectedUpdatedAt: drawn });
    await expect(saveMenu(s.owner, "header", [], { expectedUpdatedAt: drawn })).rejects.toMatchObject(stale);
    await expect(resetMenu(s.owner, "header", { expectedUpdatedAt: drawn })).rejects.toMatchObject(stale);
    expect(links((await seen(s.sf)).header)).toEqual(["Beranda ", "Blog https://contoh.com/"]);
    await resetMenu(s.owner, "header", { expectedUpdatedAt: (await getMenus(s.owner)).header.updatedAt });
    await expect(saveMenu(s.owner, "header", [home], { expectedUpdatedAt: drawn }), "reset meanwhile").rejects.toMatchObject(stale);
  });

  it("an unpaid subscription reads the menus and changes none", async () => {
    const s = await makeStore("toko-a");
    const unpaid: SellerScope = { ...s.owner, billing: { ...s.owner.billing, writable: false } };
    await expect(saveMenu(unpaid, "header", [home])).rejects.toMatchObject({ code: "billing_read_only" });
    await expect(resetMenu(unpaid, "header")).rejects.toMatchObject({ code: "billing_read_only" });
    expect((await getMenus(unpaid)).header.custom).toBe(false);
  });
});
