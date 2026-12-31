import { describe, expect, it } from "vitest";
import { getMenus, publishedMenus, resetMenu, saveMenu } from "../src/storefront/menus.ts";
import {
  addStoreImage,
  createPage,
  getPage,
  getPublicMedia,
  getPublishedPage,
  getPublishedPost,
  hasPublishedPosts,
  listPages,
  listPostCategories,
  listPublishedPages,
  listPublishedPosts,
  removeStoreImage,
  storefrontSitemap,
  unpublishPage,
  updatePage,
} from "../src/storefront/content.ts";
import { makeStore } from "./helpers.ts";
import { image } from "./images.ts";

const post = (title: string, more: Record<string, unknown> = {}) => ({ kind: "post", title, slug: "", body: `Isi ${title}.`, status: "published", ...more });

describe("the blog of a store (D-122)", () => {
  it("shows published articles apart from pages, and only the live text", async () => {
    const s = await makeStore("toko-a");
    expect(await hasPublishedPosts(s.sf)).toBe(false);
    const draft = await createPage(s.owner, post("Cara Merawat Kaos", { status: "draft" }));
    expect(await hasPublishedPosts(s.sf)).toBe(false);
    expect(await getPublishedPost(s.sf, "cara-merawat-kaos")).toBeNull();
    await updatePage(s.owner, draft, { title: "Cara Merawat Kaos", slug: "cara-merawat-kaos", body: "Cuci dingin.", intent: "publish" });
    await createPage(s.owner, { title: "Tentang", slug: "tentang", body: "Kami.", status: "published" });
    // An article is no page and a page no article, on either side.
    expect((await listPublishedPages(s.sf)).map((p) => p.slug)).toEqual(["tentang"]);
    expect(await getPublishedPage(s.sf, "cara-merawat-kaos")).toBeNull();
    expect(await getPublishedPost(s.sf, "tentang")).toBeNull();
    expect((await listPages(s.owner)).map((p) => p.slug)).toEqual(["tentang"]);
    expect((await listPages(s.owner, "post")).map((p) => p.slug)).toEqual(["cara-merawat-kaos"]);
    expect(await getPage(s.owner, draft, "page")).toBeNull();
    // A saved draft stays with the seller; the first day stays through later publishes.
    const first = (await getPublishedPost(s.sf, "cara-merawat-kaos"))!;
    await updatePage(s.owner, draft, { title: "Judul baru", slug: "cara-merawat-kaos", body: "Draf.", intent: "save" });
    expect(await getPublishedPost(s.sf, "cara-merawat-kaos")).toMatchObject({ title: "Cara Merawat Kaos", body: "Cuci dingin." });
    await updatePage(s.owner, draft, { title: "Judul baru", slug: "cara-merawat-kaos", body: "Baru.", intent: "publish" });
    const second = (await getPublishedPost(s.sf, "cara-merawat-kaos"))!;
    expect(second).toMatchObject({ title: "Judul baru", body: "Baru.", firstPublishedAt: first.firstPublishedAt });
    expect(second.publishedAt.getTime()).toBeGreaterThan(first.publishedAt.getTime());
    expect((await storefrontSitemap(s.sf)).map((e) => e.path)).toEqual(expect.arrayContaining(["/blog", "/blog/cara-merawat-kaos", "/tentang"]));
    // Another store sees none of it.
    const b = await makeStore("toko-b");
    expect([await hasPublishedPosts(b.sf), await getPublishedPost(b.sf, "cara-merawat-kaos"), await getPage(b.owner, draft)]).toEqual([false, null, null]);
    await unpublishPage(s.owner, draft);
    expect(await getPublishedPost(s.sf, "cara-merawat-kaos")).toBeNull();
    expect((await storefrontSitemap(s.sf)).map((e) => e.path)).not.toContain("/blog");
  });

  it("groups articles by one category and pages through them, newest first", async () => {
    const s = await makeStore("toko-a");
    for (const [t, c] of [["Satu", "Resep"], ["Dua", " Tips  Dapur "], ["Tiga", "resep"], ["Empat", ""]] as const) await createPage(s.owner, post(t, { category: c }));
    await createPage(s.owner, post("Draf", { status: "draft", category: "Rahasia" }));
    expect((await listPostCategories(s.sf)).map((c) => c.slug).sort()).toEqual(["resep", "tips-dapur"]);
    const titles = async (o: Parameters<typeof listPublishedPosts>[1]) => { const r = await listPublishedPosts(s.sf, o); return [r.total, ...r.posts.map((p) => p.title)]; };
    expect(await titles({})).toEqual([4, "Empat", "Tiga", "Dua", "Satu"]);
    expect(await titles({ limit: 3, page: 2 })).toEqual([4, "Satu"]);
    expect(await titles({ category: "resep" })).toEqual([2, "Tiga", "Satu"]);
    expect(await titles({ category: "rahasia" })).toEqual([0]);
    await expect(createPage(s.owner, post("X", { category: "!!!" }))).rejects.toThrow("Nama kategori harus berisi huruf");
    await expect(createPage(s.owner, { title: "Halaman", slug: "halaman-x", category: "Resep" })).rejects.toMatchObject({ code: "page_kind" });
  });

  it("opens a cover to buyers only while its article is live, keeps it in the library, and takes no other store's", async () => {
    const [s, b] = [await makeStore("toko-a"), await makeStore("toko-b")];
    const cover = await addStoreImage(s.owner, await image(1200, 800), "Kaos dijemur");
    const id = await createPage(s.owner, post("Sampul", { status: "draft", coverMediaId: String(cover.id) }));
    expect(await getPublicMedia(s.sf, cover.id)).toBeNull();
    await updatePage(s.owner, id, { title: "Sampul", slug: "sampul", body: "Isi.", intent: "publish" }); // a save that leaves the cover out keeps it
    expect((await getPublishedPost(s.sf, "sampul"))!.cover).toMatchObject({ id: cover.id, alt: "Kaos dijemur" });
    expect(await getPublicMedia(s.sf, cover.id)).not.toBeNull();
    await expect(removeStoreImage(s.owner, cover.id)).rejects.toThrow("Artikel “Sampul”");
    await expect(createPage(b.owner, post("Curi", { coverMediaId: cover.id }))).rejects.toMatchObject({ code: "not_found" });
    await expect(createPage(s.owner, { title: "Halaman", slug: "halaman-y", coverMediaId: cover.id })).rejects.toMatchObject({ code: "page_kind" });
    await updatePage(s.owner, id, { title: "Sampul", slug: "sampul", body: "Isi.", coverMediaId: "", intent: "save" });
    await removeStoreImage(s.owner, cover.id);
  });

  it("stands in the menu by itself once there is an article, and as an item of an edited menu", async () => {
    const s = await makeStore("toko-a");
    const id = await createPage(s.owner, post("Satu"));
    expect((await getMenus(s.owner)).header.items.map((i) => [i.label, i.target])).toContainEqual(["Blog", "blog"]);
    await saveMenu(s.owner, "header", [{ label: "Bacaan", target: "blog" }]);
    expect((await publishedMenus(s.sf)).header).toEqual([{ label: "Bacaan", href: "/blog", children: [] }]);
    await unpublishPage(s.owner, id);
    expect((await publishedMenus(s.sf)).header).toEqual([]);
    await resetMenu(s.owner, "header");
    expect((await getMenus(s.owner)).header.items.map((i) => i.target)).not.toContain("blog");
  });

  it("refuses a page the word of another address of the store", async () => {
    const s = await makeStore("toko-a");
    for (const slug of ["produk", "kategori", "cari", "keranjang", "promo", "blog", "checkout"]) await expect(createPage(s.owner, { title: "X", slug }), slug).rejects.toThrow("dicadangkan");
    expect((await getPage(s.owner, await createPage(s.owner, { title: "Promo", slug: "" })))!.slug).toBe("promo-2");
  });
});
