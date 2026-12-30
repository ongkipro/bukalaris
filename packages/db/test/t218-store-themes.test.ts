import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { auditLog, membership, product, store, TEMPLATES } from "../src/schema.ts";
import { createProduct } from "../src/seller/commerce/catalog.ts";
import { addProductMedia, addStoreImage, createCollection, getPublicMedia, getStorefrontStore, getStoreSettings, listStoreImages, removeStoreImage, saveStoreTheme, updateStoreTemplate } from "../src/storefront/content.ts";
import { collectionCovers, storeImage } from "../src/storefront/home.ts";
import { appendBlock, createLandingPage, getLandingPage, getPublishedLandingPage, newBlock, publishLandingPage, saveDraft, unpublishLandingPage } from "../src/storefront/landing.ts";
import { HOME_PARTS, type Look, lookOf, NO_CONTENT, offeredLook, parseContent, parseLook, type ThemeContent, themeOf, THEMES } from "../src/storefront/theme.ts";
import { db, makeStore, makeUser, platform, seller } from "./helpers.ts";
import { image } from "./images.ts";

type S = Awaited<ReturnType<typeof makeStore>>;
type T = (typeof TEMPLATES)[number];
/** What the form of `/seller/theme/atur` sends for a theme. */
const form = (t: T, over: Partial<Look> = {}) => offeredLook(t, { ...THEMES[t].look, ...over });
const save = (s: S, t: T, look: Partial<Look> = {}, content: Partial<ThemeContent> = {}, who = s.owner) =>
  saveStoreTheme(who, { template: t, theme: "responsive", accent: "ink", look: form(t, look), content: { ...NO_CONTENT, ...content } }, null);
const upload = async (s: S, alt = "Cerita") => (await addStoreImage(s.owner, await image(900, 600), alt)).id;
const isPublic = async (s: S, id: number) => (await getPublicMedia(s.sf, id)) !== null;
const story = (mediaId: number | null) => ({ story: { mediaId, title: "Dari rumah", text: "Dibuat sendiri." } });

describe("D-116: the rules of the three themes", () => {
  it("every theme has its own look, which its own form accepts, and offers only parts that exist", () => {
    expect(TEMPLATES).toEqual(["etalase", "minimalis", "galeri"]);
    for (const t of TEMPLATES) {
      const { look, offers, parts } = THEMES[t];
      expect(parseLook(t, form(t))).toEqual(look);
      for (const [key, values] of Object.entries(offers)) expect([t, key, values]).toEqual([t, key, expect.arrayContaining([look[key as keyof typeof offers]])]);
      expect(parts.every((p) => HOME_PARTS.includes(p)) && look.parts.every((p) => parts.includes(p)) && look.parts.includes("produk")).toBe(true);
    }
  });

  it("a save refuses a choice the theme does not offer, a missing or unknown one, and an order without the product list", () => {
    const refused = (t: T, raw: unknown) => expect(() => parseLook(t, raw)).toThrow();
    refused("etalase", form("etalase", { photo: "asli" }));
    refused("etalase", { ...form("etalase"), logo: "tengah" });
    refused("etalase", { ...form("etalase"), asing: 1 });
    refused("minimalis", { ...form("minimalis"), heading: undefined });
    refused("galeri", form("galeri", { parts: ["flash"] }));
    refused("galeri", form("galeri", { parts: ["flash", "flash", "produk"] }));
    refused("galeri", form("galeri", { parts: ["koleksi", "produk"] }));
    refused("galeri", null);
    for (const bad of [{ ...NO_CONTENT, announcement: "x".repeat(101) }, { ...NO_CONTENT, featured: 0 }, { ...NO_CONTENT, story: { mediaId: null, title: "x".repeat(81), text: "" } }, { ...NO_CONTENT, story: { mediaId: null, title: "", text: "x".repeat(601) } }, {}])
      expect(() => parseContent(bad)).toThrow();
    expect(parseContent({ ...NO_CONTENT, announcement: "  Libur \n 1 Januari " }).announcement).toBe("Libur 1 Januari");
  });

  it("reading never fails: what is missing, unknown or no longer offered takes the theme's own value", () => {
    for (const raw of [undefined, null, 1, "x", [], { looks: 1 }, { looks: { etalase: [] }, content: "x" }]) expect(themeOf("etalase", raw)).toEqual({ look: THEMES.etalase.look, content: NO_CONTENT });
    expect(lookOf("etalase", { corner: "bulat", photo: "asli", logo: "tengah", wide: 5, parts: ["ulasan", "koleksi", "ulasan", "asing"] })).toEqual({ ...THEMES.etalase.look, corner: "bulat", parts: ["ulasan", "produk"] });
  });
});

describe("D-116: a store's themes", () => {
  it("each theme keeps its own look while another is in use; the content shows in all of them", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "etalase", look: THEMES.etalase.look, content: NO_CONTENT });
    const col = await createCollection(a.owner, { title: "Baru", slug: "baru", status: "published", productIds: [a.productId] });
    await save(a, "minimalis", { heading: "serif", parts: ["banner", "produk"] }, { announcement: "Kirim tiap hari kerja", featured: col });
    const content = { ...NO_CONTENT, announcement: "Kirim tiap hari kerja", featured: col };
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis", look: { heading: "serif", parts: ["banner", "produk"], wide: "4" }, content });
    await updateStoreTemplate(a.owner, { template: "galeri" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "galeri", look: THEMES.galeri.look, content });
    await save(a, "galeri", { corner: "siku" }, content);
    await updateStoreTemplate(a.owner, { template: "minimalis" });
    expect(await getStorefrontStore(a.sf)).toMatchObject({ template: "minimalis", look: { heading: "serif", corner: "siku" }, content });
    expect((await getStoreSettings(a.owner)).themeConfig.looks).toMatchObject({ minimalis: { heading: "serif" }, galeri: { corner: "siku", heading: "sans" } });
    expect(await getStorefrontStore(b.sf)).toMatchObject({ template: "etalase", content: NO_CONTENT });
    const audit = await platform.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.storeId, a.storeId)).orderBy(asc(auditLog.id));
    expect(audit.map((r) => r.action).filter((x) => /^store\.t(heme|emplate):/.test(x))).toEqual(["store.theme:minimalis/responsive/ink", "store.template:galeri", "store.theme:galeri/responsive/ink", "store.template:minimalis"]);
  });

  it("only the owner saves, and only with a collection and an image of this store; a refused save changes nothing", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: a.storeId, userId: staffId, role: "staff" });
    const foreign = await createCollection(b.owner, { title: "Baru", slug: "baru", status: "published", productIds: [] });
    const photo = await addProductMedia(a.owner, a.productId, await image(400, 400), "Kaos");
    await expect(save(a, "galeri", {}, {}, await seller(staffId))).rejects.toMatchObject({ code: "forbidden" });
    await expect(save(a, "galeri", {}, { featured: foreign })).rejects.toMatchObject({ code: "not_found" });
    await expect(save(a, "galeri", {}, story(await upload(b)))).rejects.toMatchObject({ code: "not_found" });
    await expect(save(a, "galeri", {}, story(photo.id))).rejects.toMatchObject({ code: "not_found" });
    expect(await getStoreSettings(a.owner)).toMatchObject({ template: "etalase", themeConfig: {} });
    // The app role reaches this column in its own store only, and the database refuses a config that is no object.
    expect(await withStore(db, a.storeId, (tx) => tx.update(store).set({ themeConfig: {} }).where(eq(store.id, b.storeId)).returning({ id: store.id }))).toEqual([]);
    await expect(platform.update(store).set({ themeConfig: [] as never }).where(eq(store.id, a.storeId))).rejects.toMatchObject({ cause: { constraint_name: "store_theme_config_chk" } });
  });

  it("the picture of the story is public only while the theme in use shows the story, and is never deleted under it", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const m = await upload(a);
    expect(await isPublic(a, m)).toBe(false);
    await save(a, "etalase", { parts: ["cerita", "produk"] }, story(m));
    expect([await isPublic(a, m), await getPublicMedia(b.sf, m)]).toEqual([true, null]);
    await save(a, "etalase", { parts: ["produk"] }, story(m));
    expect(await isPublic(a, m)).toBe(false);
    await updateStoreTemplate(a.owner, { template: "minimalis" }); // never saved: its own parts show the story
    expect([THEMES.minimalis.look.parts.includes("cerita"), await isPublic(a, m)]).toEqual([true, true]);
    await updateStoreTemplate(a.owner, { template: "galeri" });
    expect([THEMES.galeri.look.parts.includes("cerita"), await isPublic(a, m)]).toEqual([false, false]);
    expect((await listStoreImages(a.owner))[0]!.uses).toEqual([{ kind: "theme" }]);
    await expect(removeStoreImage(a.owner, m)).rejects.toThrow(/Cerita toko di Tema/);
    await save(a, "galeri");
    expect(await removeStoreImage(a.owner, m)).toHaveLength(4); // 320, 640 and 900 px, and the JPEG
    expect(await storeImage(a.sf, m)).toBeNull();
  });

  it("the parts read only what a buyer may see: covers of published collections and an image of the library", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const topi = await createProduct(a.owner, { title: "Topi", status: "active", variant: { title: "M", price: 50_000, stock: 5, weightGrams: 200 } });
    const [first, hat] = [await addProductMedia(a.owner, a.productId, await image(400, 400), "Kaos"), await addProductMedia(a.owner, topi, await image(300, 400), "Topi")];
    const open = await createCollection(a.owner, { title: "Baru", slug: "baru", status: "published", productIds: [topi, a.productId] });
    await createCollection(a.owner, { title: "Draf", slug: "draf", status: "draft", productIds: [a.productId] });
    expect(await collectionCovers(a.sf)).toEqual(new Map([[open, { id: hat.id, alt: "Topi", width: 300, height: 400, productId: topi }]]));
    await platform.update(product).set({ status: "draft" }).where(eq(product.id, topi));
    expect((await collectionCovers(a.sf)).get(open)?.id).toBe(first.id);
    expect(await collectionCovers(b.sf)).toEqual(new Map());
    const m = await upload(a);
    expect([await storeImage(a.sf, m), await storeImage(a.sf, first.id), await storeImage(b.sf, m)]).toEqual([{ id: m, alt: "Cerita", width: 900, height: 600 }, null, null]);
  });
});

describe("T-219: the photo of a testimonial", () => {
  it("is an image of this store, public only with the published page, and held by it", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const m = await upload(a, "Kaos di rumah Rina");
    const page = async (s: S, mediaId: number | null) => {
      const pageId = await createLandingPage(s.owner, { title: "Promo Kaos", slug: "promo" });
      const { id: rev, document } = (await getLandingPage(s.owner, pageId))!.draft;
      return { pageId, rev: await saveDraft(s.owner, pageId, rev, appendBlock(document, { ...newBlock("testimonials"), items: [{ quote: "Bahannya adem.", name: "Rina", note: "", mediaId }] } as never)) };
    };
    await expect(page(b, m)).rejects.toMatchObject({ code: "foreign_media" });
    const { pageId, rev } = await page(a, m);
    expect(await isPublic(a, m)).toBe(false);
    await expect(removeStoreImage(a.owner, m)).rejects.toThrow(/Promo Kaos/);
    await publishLandingPage(a.owner, pageId, rev);
    expect([await isPublic(a, m), (await getPublishedLandingPage(a.sf, "promo"))?.media.get(m)?.alt]).toEqual([true, "Kaos di rumah Rina"]);
    await unpublishLandingPage(a.owner, pageId);
    expect(await isPublic(a, m)).toBe(false);
  });
});
