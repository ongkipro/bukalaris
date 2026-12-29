import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "../src/platform/tenant.ts";
import { savePromoHub } from "../src/promotions/manage.ts";
import { storefrontBanner, storefrontPromotions } from "../src/promotions/storefront.ts";
import { auditLog, media, product } from "../src/schema.ts";
import {
  addProductMedia,
  addStoreImage,
  getPublicMedia,
  getSellerImage,
  getStorefrontStore,
  getStoreSettings,
  listStoreImages,
  MEDIA_MAX_PER_PRODUCT,
  MEDIA_MAX_PER_STORE,
  moveMediaUp,
  removeProductMedia,
  removeStoreImage,
  socialUrl,
  storeContactInput,
  updateMediaAlt,
  updateStoreProfile,
} from "../src/storefront/content.ts";
import { appendBlock, createLandingPage, getLandingPage, getPublishedLandingPage, listStoreMedia, newBlock, publishLandingPage, removeBlock, saveDraft, unpublishLandingPage } from "../src/storefront/landing.ts";
import { db, makeStore, platform } from "./helpers.ts";
import { image } from "./images.ts";

type S = Awaited<ReturnType<typeof makeStore>>;
const upload = async (s: S, alt = "Banner") => addStoreImage(s.owner, await image(1200, 400), alt);
const hub = (s: S, bannerMediaId: number | null, enabled = true) =>
  savePromoHub(s.owner, { enabled, title: "Promo", subtitle: "", bannerMediaId, bannerCtaLabel: "", bannerCtaHref: "", freeShipEnabled: false, freeShipThresholdIdr: 0, percentRounding: "floor", featuredCollectionIds: [] });
const isPublic = async (s: S, id: number) => (await getPublicMedia(s.sf, id)) !== null;
const draft = async (s: S, pageId: number) => (await getLandingPage(s.owner, pageId))!.draft;
/** A landing page whose draft shows the image; returns the page and the block. */
async function landingWith(s: S, mediaId: number, slug = "promo") {
  const pageId = await createLandingPage(s.owner, { title: "Promo Kaos", slug });
  const { id: rev, document } = await draft(s, pageId);
  const block = { ...newBlock("image"), mediaId } as never as { id: string };
  await saveDraft(s.owner, pageId, rev, appendBlock(document, block as never));
  return { pageId, blockId: block.id };
}

describe("C55: public contact and social accounts", () => {
  const parse = (over: Record<string, string>) => storeContactInput.safeParse({ publicAddress: "", publicCity: "", publicEmail: "", instagram: "", tiktok: "", ...over });

  it("takes an account name or its own https address, and refuses every other address", () => {
    for (const v of ["toko.ayu", "@Toko.Ayu", "https://www.instagram.com/toko.ayu/", "https://instagram.com/toko.ayu?igsh=x#y", "instagram.com/toko.ayu"]) expect([v, parse({ instagram: v }).data?.instagram]).toEqual([v, "toko.ayu"]);
    for (const v of ["tokoayu", "@tokoayu", "https://www.tiktok.com/@tokoayu", "tiktok.com/@TokoAyu?lang=id"]) expect([v, parse({ tiktok: v }).data?.tiktok]).toEqual([v, "tokoayu"]);
    for (const v of [
      "http://instagram.com/toko", "https://evil.example/toko", "https://instagram.com.evil.example/toko", "https://instagram.com@evil.example/toko", "https://user:pw@instagram.com/toko", "https://instagram.com:8443/toko",
      "https://evilinstagram.com/toko", "https://m.instagram.com/toko", "//evil.example/toko", "javascript:alert(1)", "https://www.instagram.com/p/abc", "https://www.instagram.com/", "https://www.tiktok.com/@toko", "toko ayu", "toko\"onclick", "..", "instagram.com", "www.instagram.com",
    ]) expect([v, parse({ instagram: v }).success]).toEqual([v, false]);
    for (const v of ["https://vm.tiktok.com/abc", "https://www.tiktok.com/toko", "https://www.instagram.com/toko", "http://www.tiktok.com/@toko", "a", "tiktok.com", "WWW.tiktok.com"]) expect([v, parse({ tiktok: v }).success]).toEqual([v, false]);
    expect(socialUrl("instagram", "toko.ayu")).toBe("https://www.instagram.com/toko.ayu/");
    expect(socialUrl("tiktok", "toko")).toBe("https://www.tiktok.com/@toko");
    for (const v of ["bukan email", "a@b.example?bcc=c@d.example", "a@b"]) expect([v, parse({ publicEmail: v }).success]).toEqual([v, false]);
  });

  it("starts empty and is written by the owner only, together with the profile: one refused field saves nothing", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const empty = { publicAddress: null, publicCity: null, publicEmail: null, instagram: null, tiktok: null };
    expect(await getStorefrontStore(a.sf)).toMatchObject(empty);
    const typed = { name: "Toko A", description: "Kaos.", whatsapp: "081234567890", publicAddress: " Jl. Mawar 1\nRT 2 ", publicCity: "Bandung", publicEmail: "halo@toko-a.example", instagram: "@toko.a", tiktok: "" };
    const before = await getStoreSettings(a.owner);
    await expect(updateStoreProfile({ ...a.owner, role: "staff" }, typed)).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateStoreProfile(a.owner, { ...typed, instagram: "https://evil.example/toko" })).rejects.toThrow(/Instagram/);
    expect(await getStoreSettings(a.owner)).toEqual(before);
    await updateStoreProfile(a.owner, typed);
    const saved = { publicAddress: "Jl. Mawar 1 RT 2", publicCity: "Bandung", publicEmail: "halo@toko-a.example", instagram: "toko.a", tiktok: null };
    expect(await getStorefrontStore(a.sf)).toMatchObject({ ...saved, description: "Kaos.", whatsapp: "6281234567890" });
    expect(await getStorefrontStore(b.sf)).toMatchObject(empty);
    for (const whatsapp of ["0812-3456-7890", "+62 812 3456 7890", "+62 0812 3456 7890"]) {
      await updateStoreProfile(a.owner, { ...typed, whatsapp });
      expect([whatsapp, (await getStoreSettings(a.owner)).whatsapp]).toEqual([whatsapp, "6281234567890"]);
    }
    await updateStoreProfile(a.owner, { ...typed, publicAddress: "", publicCity: " ", publicEmail: "", instagram: "", tiktok: "" });
    expect(await getStorefrontStore(a.sf)).toMatchObject(empty);
  });

  it("SET-4: a tab left open writes only what was changed in it; the audit names the fields, never a value", async () => {
    const s = await makeStore("toko-a");
    const shown = { name: "Toko A", description: "Baris 1\nBaris 2", whatsapp: "6281234567890", publicAddress: "", publicCity: "Bandung", publicEmail: "lama@toko-a.example", instagram: "", tiktok: "" };
    await updateStoreProfile(s.owner, shown);
    await updateStoreProfile(s.owner, { ...shown, whatsapp: "081299998888", publicEmail: "baru@toko-a.example" }, shown);
    const reasons = async () => (await platform.select({ reason: auditLog.reason }).from(auditLog).where(eq(auditLog.action, "store.settings")).orderBy(auditLog.id)).map((r) => r.reason);
    expect((await reasons()).at(-1)).toBe("fields=whatsapp,publicEmail");
    await updateStoreProfile(s.owner, { ...shown, description: "Baris 1\r\nBaris 2", publicCity: "Cimahi" }, shown); // the old tab; a form sends \r\n
    expect(await getStorefrontStore(s.sf)).toMatchObject({ whatsapp: "6281299998888", publicEmail: "baru@toko-a.example", publicCity: "Cimahi" });
    expect((await reasons()).at(-1)).toBe("fields=publicCity");
    const rows = (await reasons()).length;
    await updateStoreProfile(s.owner, { ...shown, whatsapp: "0812-3456-7890" }, shown); // the same number, written otherwise
    expect(await reasons()).toHaveLength(rows);
    await updateStoreProfile(s.owner, { ...shown, publicCity: "" }, shown); // emptied is a change
    expect((await getStorefrontStore(s.sf))!.publicCity).toBeNull();
  });
});

describe("C56: the store's own images", () => {
  it("an upload gets the product photo's checks and widths, stays private, and belongs to its store", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    await expect(addStoreImage(a.owner, new TextEncoder().encode("<svg/>"), "")).rejects.toMatchObject({ code: "bad_type" });
    await expect(addStoreImage(a.owner, new Uint8Array(5 * 1024 * 1024 + 1), "")).rejects.toMatchObject({ code: "too_large" });
    const m = await upload(a);
    expect(m.keys).toEqual([320, 640, 960, 1200].map((w) => `${a.storeId}/${m.id}-${w}.webp`).concat(`${a.storeId}/${m.id}-1200.jpg`));
    expect(await isPublic(a, m.id)).toBe(false);
    expect(await getSellerImage(a.owner, m.id)).toEqual({ id: m.id, storeId: a.storeId, width: 1200 });
    expect(await getSellerImage(b.owner, m.id)).toBeNull();
    expect(await listStoreImages(a.owner)).toEqual([{ id: m.id, alt: "Banner", width: 1200, height: 400, uses: [] }]);
    expect(await listStoreImages(b.owner)).toEqual([]);
    await expect(removeStoreImage(b.owner, m.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(hub(b, m.id)).rejects.toMatchObject({ code: "foreign_media" });
    await expect(landingWith(b, m.id)).rejects.toMatchObject({ code: "foreign_media" });
    await updateMediaAlt(a.owner, m.id, "Banner baru");
    const photo = await addProductMedia(a.owner, a.productId, await image(400, 400), "Kaos");
    expect((await listStoreMedia(a.owner)).map((x) => [x.id, x.productId, x.alt])).toEqual([[m.id, null, "Banner baru"], [photo.id, a.productId, "Kaos"]]);
  });

  it("a banner makes its image public only while the promo page is on", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const m = await upload(a);
    await hub(a, m.id, false);
    expect(await isPublic(a, m.id)).toBe(false);
    expect(await storefrontBanner(a.sf)).toBeNull();
    await hub(a, m.id);
    expect(await getPublicMedia(a.sf, m.id)).toEqual({ id: m.id, storeId: a.storeId, width: 1200, productStatus: null });
    expect(await getPublicMedia(b.sf, m.id)).toBeNull();
    expect(await storefrontBanner(a.sf)).toMatchObject({ productId: null, image: { id: m.id, alt: "Banner", width: 1200, height: 400 } });
    expect((await storefrontPromotions(a.sf))?.banner?.id).toBe(m.id);
    await hub(a, null);
    expect(await isPublic(a, m.id)).toBe(false);
  });

  it("a landing page makes its image public only with the published revision", async () => {
    const a = await makeStore("toko-a");
    const m = await upload(a);
    const { pageId, blockId } = await landingWith(a, m.id);
    expect(await isPublic(a, m.id)).toBe(false); // a draft publishes nothing
    await publishLandingPage(a.owner, pageId, (await draft(a, pageId)).id);
    expect(await isPublic(a, m.id)).toBe(true);
    expect((await getPublishedLandingPage(a.sf, "promo"))?.media.get(m.id)).toMatchObject({ id: m.id, productId: null });
    const { id: rev, document } = await draft(a, pageId);
    const next = await upload(a, "Berikutnya");
    const without = await saveDraft(a.owner, pageId, rev, appendBlock(removeBlock(document, blockId), { ...newBlock("image"), mediaId: next.id } as never));
    expect(await isPublic(a, next.id)).toBe(false); // only in the draft of a page that is online
    expect(await isPublic(a, m.id)).toBe(true); // buyers still see the published revision
    await expect(removeStoreImage(a.owner, m.id)).rejects.toMatchObject({ code: "media_in_use" });
    await publishLandingPage(a.owner, pageId, without);
    expect([await isPublic(a, m.id), await isPublic(a, next.id)]).toEqual([false, true]);
    await unpublishLandingPage(a.owner, pageId);
    expect(await isPublic(a, next.id)).toBe(false);
  });

  it("deletes only an unused image: a draft, a switched-off banner and a published page all hold it", async () => {
    const a = await makeStore("toko-a");
    const m = await upload(a);
    await hub(a, m.id, false);
    const { pageId, blockId } = await landingWith(a, m.id);
    expect((await listStoreImages(a.owner))[0]!.uses).toEqual([{ kind: "promo" }, { kind: "landing", id: pageId, title: "Promo Kaos" }]);
    await expect(removeStoreImage(a.owner, m.id)).rejects.toThrow(/Halaman promo/);
    await hub(a, null);
    await expect(removeStoreImage(a.owner, m.id)).rejects.toThrow(/Promo Kaos/);
    await expect(removeProductMedia(a.owner, m.id)).rejects.toMatchObject({ code: "not_found" }); // the product photo route is no way around it
    await expect(moveMediaUp(a.owner, m.id)).rejects.toMatchObject({ code: "not_found" });
    const { id: rev, document } = await draft(a, pageId);
    await saveDraft(a.owner, pageId, rev, removeBlock(document, blockId));
    expect(await removeStoreImage(a.owner, m.id)).toEqual(m.keys);
    expect(await listStoreImages(a.owner)).toEqual([]);
    const photo = await addProductMedia(a.owner, a.productId, await image(400, 400), "");
    await expect(removeStoreImage(a.owner, photo.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("a delete waits for a landing page save that names the image, then sees the use", async () => {
    const a = await makeStore("toko-a");
    const m = await upload(a);
    const pageId = await createLandingPage(a.owner, { title: "Promo", slug: "promo" });
    const { id: rev, document } = await draft(a, pageId);
    let removal!: Promise<unknown>;
    await withStore(db, a.storeId, async (tx) => {
      await saveDraft({ ...a.owner, exec: tx }, pageId, rev, appendBlock(document, { ...newBlock("image"), mediaId: m.id } as never));
      removal = removeStoreImage(a.owner, m.id).then(() => "deleted", (e: { code?: string }) => e.code);
      await expect.poll(async () => Number((await platform.execute(sql`select count(*) as n from pg_locks where not granted`))[0]!.n)).toBeGreaterThan(0).catch(() => undefined);
    });
    expect(await removal).toBe("media_in_use");
  });

  it("holds the limit per store, apart from product photos and from other stores, also for two uploads at once", async () => {
    const [a, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const row = (s: S) => ({ storeId: s.storeId, productId: null, position: 0, mime: "image/webp" as const, width: 100, height: 100, bytes: 10 });
    await platform.insert(media).values(Array.from({ length: MEDIA_MAX_PER_STORE - 1 }, () => row(a)));
    // The second upload starts while the first has inserted its row but not committed.
    let second!: Promise<unknown>;
    const first = addStoreImage(a.owner, await image(1200, 400), "", async () => {
      second = upload(a);
      second.catch(() => undefined);
      await Promise.race([second.catch(() => undefined), new Promise((done) => setTimeout(done, 1500))]);
    });
    await first;
    const two = await Promise.allSettled([first, second]);
    expect(two.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(two.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "too_many" } });
    await expect(upload(a)).rejects.toMatchObject({ code: "too_many" });
    await upload(b);
    await addProductMedia(a.owner, a.productId, await image(100, 100), "");
    expect(MEDIA_MAX_PER_PRODUCT).toBe(10);
  });

  it("product photos keep their rule: public with the active product, whatever uses them", async () => {
    const a = await makeStore("toko-a");
    const photo = await addProductMedia(a.owner, a.productId, await image(1200, 400), "");
    expect(await getPublicMedia(a.sf, photo.id)).toMatchObject({ productStatus: "active" });
    await hub(a, photo.id);
    await platform.update(product).set({ status: "draft" }).where(eq(product.id, a.productId));
    expect(await getPublicMedia(a.sf, photo.id)).toMatchObject({ productStatus: "draft" }); // the route answers 404 for it
    expect(await storefrontBanner(a.sf)).toBeNull();
  });
});
