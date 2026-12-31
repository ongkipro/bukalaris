import { expect } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// D-121, D-122: a store page stands at the root of the store, articles have their own list, and the addresses of before lead to the new ones.
test("a seller publishes an article and buyers find it by list, category and address", async ({ page, context }, info) => {
  const tag = `${info.project.name}-${Date.now()}`;
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/blog/new");
  await page.getByLabel("Judul artikel").fill(`Merawat Kaos ${tag}`);
  await page.getByLabel("Kategori (opsional)").fill(`Rawat ${tag}`);
  await page.getByRole("textbox", { name: "Isi", exact: true }).fill("Cuci dengan air biasa, lalu jemur di tempat teduh.");
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Simpan artikel" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");

  const buyer = await context.browser()!.newPage();
  const slug = `merawat-kaos-${tag}`.toLowerCase();
  expect((await buyer.goto("/s/toko-a/blog"))!.status()).toBe(200);
  await buyer.getByRole("navigation", { name: "Kategori blog" }).getByRole("link", { name: `Rawat ${tag}` }).click();
  await expect(buyer).toHaveURL(new RegExp(`/s/toko-a/blog/kategori/rawat-${tag.toLowerCase()}$`));
  await buyer.getByRole("link", { name: `Merawat Kaos ${tag}` }).first().click();
  await expect(buyer).toHaveURL(new RegExp(`/s/toko-a/blog/${slug}$`));
  await expect(buyer.getByRole("heading", { level: 1 })).toHaveText(`Merawat Kaos ${tag}`);
  await expect(buyer.getByText("Cuci dengan air biasa")).toBeVisible();
  const data = await buyer.locator('script[type="application/ld+json"]').allTextContents();
  expect(data.map((t) => (JSON.parse(t) as { "@type": string })["@type"])).toEqual(expect.arrayContaining(["BreadcrumbList", "BlogPosting"]));
  expect(await buyer.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await evidence(buyer, info, "t228-article");
  // An article is no page of the store's root, and an unknown category is nothing.
  expect((await buyer.request.get(`/s/toko-a/${slug}`)).status()).toBe(404);
  expect((await buyer.request.get("/s/toko-a/blog/kategori/tidak-ada")).status()).toBe(404);
  await buyer.close();
});

test("English addresses answer one 308 to the Indonesian one and keep the query", async ({ request }) => {
  for (const [old, now] of [
    ["/products/kaos?ref=ig", "/produk/kaos?ref=ig"],
    ["/collections/baru", "/kategori/baru"],
    ["/pages/tentang-kami", "/tentang-kami"],
    ["/search?q=kaos", "/cari?q=kaos"],
    ["/cart", "/keranjang"],
  ] as const) {
    const res = await request.get(`/s/toko-a${old}`, { maxRedirects: 0 });
    expect(res.status(), old).toBe(308);
    expect(new URL(res.headers()["location"]!, "http://localhost").pathname + new URL(res.headers()["location"]!, "http://localhost").search).toBe(`/s/toko-a${now}`);
  }
});
