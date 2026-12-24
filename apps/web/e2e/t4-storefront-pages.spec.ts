import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { PNG } from "pngjs";
import { activateNoJs, evidence, seedFixtureStore, test } from "./helpers";

// D-51 and D-91: the storefront home (SF-01, newest first) and collection (SF-02, D-46 sort) grids show 24 products. "Muat lagi" grows the
// list in place; its link is the real next page by cursor, for a browser without JavaScript and for a crawler; a refused or used-up cursor shows page one with a neutral notice, never an error page; pages that repeat other
// content say noindex. One disposable store per worker, so the product count is exact whatever other specs add to the seed stores.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
function node<T>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

const N = 26; // 24 and two more
const title = (i: number) => `Produk T4 ${String(i).padStart(2, "0")}`;
const price = (i: number) => 10_000 + ((i * 15) % N) * 1_000; // 26 distinct prices, 10 000 .. 35 000, not in creation order

/**
 * Products 1..26 created one after the other through the seller services (so product 26 is the newest), a published collection
 * holding them in reverse order, and a cover image on product 2 (page 2 of the home grid), stored where the web server reads
 * MEDIA_DIR (playwright.config.ts).
 */
function seedCatalog(slug: string, email: string) {
  const cover = new PNG({ width: 64, height: 64 });
  for (let i = 0; i < cover.data.length; i += 4) cover.data.set([200, 110, 40, 255], i);
  node(`
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { addProductMedia, createCollection } = await import("./src/storefront/content.ts");
    const { mkdir, writeFile } = await import("node:fs/promises");
    const { dirname, join } = await import("node:path");
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(slug)}]);
    const { scope } = await sellerContext(app, u.id, Number(s.id));
    const ids = [];
    for (const [title, price] of ${JSON.stringify(Array.from({ length: N }, (_, k) => [title(k + 1), price(k + 1)]))})
      ids.push(await createProduct(scope, { title, status: "active", variant: { title: "U", price, stock: 5, weightGrams: 100 } }));
    await createCollection(scope, { title: "Semua T4", slug: "semua", status: "published", productIds: [...ids].reverse() });
    const bytes = Buffer.from(${JSON.stringify(PNG.sync.write(cover).toString("base64"))}, "base64");
    // D-54: the upload is stored as its rendered files (each WebP width and the JPEG), each under its own key.
    await addProductMedia(scope, ids[1], bytes, "Foto Produk T4 02", async (files) => {
      for (const file of files) {
        const p = join(${JSON.stringify(resolve("var/e2e-media"))}, file.key);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, file.bytes);
      }
    });
  `);
}

let home = "";
let store: ReturnType<typeof seedFixtureStore> = { email: "", slug: "", name: "" };
test.beforeAll(() => {
  store = seedFixtureStore("t4");
  seedCatalog(store.slug, store.email);
  home = `/s/${store.slug}`;
});

const grid = (page: Page) => page.getByTestId("product-grid");
const titles = (page: Page) => grid(page).locator("h3").allTextContents();
const prices = async (page: Page) => (await grid(page).locator("li p.tabular-nums").allTextContents()).map((t) => Number(t.replace(/\D/g, "")));
const pager = (page: Page) => page.getByRole("navigation", { name: "Halaman produk" });
const sortTabs = (page: Page) => page.getByRole("navigation", { name: "Urutkan" });
const currentSort = (page: Page) => sortTabs(page).locator('[aria-current="page"]');
const next = (page: Page) => pager(page).getByRole("link", { name: "Muat lagi" });
const range = (from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, k) => (from <= to ? from + k : from - k));
const staleNotice = "Tautan halaman ini sudah tidak berlaku";
/** True when the page carries a robots meta tag with noindex (streamed metadata may sit in <body>; the selector finds it anywhere). */
const noindex = async (page: Page) =>
  (await page.locator('meta[name="robots"]').evaluateAll((els) => els.map((e) => e.getAttribute("content") ?? ""))).some((c) => c.includes("noindex"));
/** The page by cursor behind the "Muat lagi" link of `url`: what a browser without JavaScript opens. */
async function nextUrl(page: Page, url: string) {
  await page.goto(url);
  return (await next(page).getAttribute("href"))!;
}
/** A well-formed home cursor after which nothing is left: `newest` with a key at the epoch, before every product. */
const exhaustedHomeCursor = Buffer.from("newest..1.10000").toString("base64url");

test("home: newest products first, 24 of them; load more adds the rest in place and keeps the address shareable", async ({ page }, info) => {
  await page.goto(home);
  expect(await titles(page)).toEqual(range(26, 3).map(title));
  await expect(pager(page).getByRole("link", { name: "Kembali ke awal" })).toHaveCount(0);
  await expect(pager(page)).toContainText("24 produk ditampilkan");
  await expect(next(page)).toHaveAttribute("rel", "next");
  await expect(next(page)).toHaveAttribute("href", /\?cursor=[A-Za-z0-9_-]+$/);
  await expect(page.getByRole("heading", { level: 2, name: "Produk", exact: true })).toBeVisible(); // the store name is the h1 here
  await expect(page.locator("header").getByRole("link", { name: "Keranjang", exact: true })).toBeVisible(); // no count at 0
  await evidence(page, info, "t4-home-page-1");

  await next(page).click();
  await expect(page).toHaveURL(new RegExp(`${home}\\?tampil=48$`));
  await expect(grid(page).getByRole("listitem")).toHaveCount(26);
  expect(await titles(page)).toEqual(range(26, 1).map(title)); // the first 24 stay where they were
  await expect(pager(page)).toContainText("Semua 26 produk sudah ditampilkan");
  await expect(next(page)).toHaveCount(0);
  await evidence(page, info, "t4-home-all");
  await page.reload(); // the address alone brings the longer list back
  await expect(grid(page).getByRole("listitem")).toHaveCount(26);
});

test("home by cursor: the second page holds the rest and leads back to the start", async ({ page }, info) => {
  await page.goto(await nextUrl(page, home));
  expect(await titles(page)).toEqual([title(2), title(1)]);
  await expect(page.getByRole("heading", { level: 1, name: "Produk", exact: true })).toBeVisible();
  const cover = grid(page).getByRole("img", { name: "Foto Produk T4 02" });
  await expect(cover).toBeVisible();
  // D-54: a 64 px upload is stored at its own width only (never enlarged), so the one srcset candidate is the 64 px WebP.
  // naturalWidth is density-corrected under `sizes`, so it follows the card width: check the decoded file instead.
  await expect.poll(() => cover.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && new URL(el.currentSrc).searchParams.get("w"))).toBe("64");
  await expect(next(page)).toHaveCount(0); // last page
  await expect(page.getByText(/^[0-9]+\+? produk$/)).toHaveCount(0); // no count on a later page
  await evidence(page, info, "t4-home-page-2");
  await pager(page).getByRole("link", { name: "Kembali ke awal" }).click();
  await expect(page).toHaveURL(new RegExp(`${home}$`));
  await expect(grid(page).getByRole("listitem")).toHaveCount(24);
});

test("search: 24 results, then load more in place; the words stay in the field", async ({ page }) => {
  await page.goto(`${home}/search?q=${encodeURIComponent("Produk T4")}`);
  await expect(page.locator("h3")).toHaveCount(24);
  await page.getByRole("link", { name: "Muat lagi" }).click();
  await expect(page).toHaveURL(/tampil=48/);
  await expect(page.locator("h3")).toHaveCount(26);
  await expect(page.getByRole("link", { name: "Muat lagi" })).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toHaveValue("Produk T4"); // one field in sight: the header's on a wide page, the page's own on a phone
});

test("load more and the way back keep every element id unique, so the search label names its own field", async ({ page }) => {
  const duplicateIds = () => page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id).filter((id, i, all) => all.indexOf(id) !== i));
  await page.goto(home);
  await next(page).click();
  await expect(grid(page).getByRole("listitem")).toHaveCount(26);
  expect(await duplicateIds()).toEqual([]);

  await page.goto(`${home}/collections/semua?sort=price_asc`);
  await next(page).click();
  await expect(page).toHaveURL(/sort=price_asc&tampil=48$/);
  await expect(grid(page).getByRole("listitem")).toHaveCount(26);
  expect(await duplicateIds()).toEqual([]);
  await expect(currentSort(page)).toHaveText("Harga naik");
});

test("collection: the sort survives load more and the page by cursor; a new sort starts at page one", async ({ page }, info) => {
  await page.goto(`${home}/collections/semua`);
  expect(await titles(page)).toEqual(range(26, 3).map(title)); // the seller's order
  await sortTabs(page).getByRole("link", { name: "Harga naik" }).click();
  await expect(page).toHaveURL(/\/collections\/semua\?sort=price_asc$/);
  await expect(currentSort(page)).toHaveText("Harga naik");
  const first = await prices(page);
  const byCursor = (await next(page).getAttribute("href"))!;
  await next(page).click();
  await expect(grid(page).getByRole("listitem")).toHaveCount(26);
  expect(await prices(page)).toEqual(range(10, 35).map((k) => k * 1_000));
  await page.goto(byCursor);
  await expect(page).toHaveURL(/\/collections\/semua\?sort=price_asc&cursor=[A-Za-z0-9_-]+$/);
  await expect(currentSort(page)).toHaveText("Harga naik");
  expect([...first, ...(await prices(page))]).toEqual(range(10, 35).map((k) => k * 1_000));
  await evidence(page, info, "t4-collection-sorted-page-2");

  // The sort tabs carry no cursor: a cursor kept across a sort change would be refused, so the new sort opens at its page one.
  await sortTabs(page).getByRole("link", { name: "Terbaru" }).click();
  await expect(page).toHaveURL(/\/collections\/semua\?sort=newest$/);
  await expect(currentSort(page)).toHaveText("Terbaru");
  expect(await titles(page)).toEqual(range(26, 3).map(title));
  await expect(page.getByRole("status").filter({ hasText: staleNotice })).toHaveCount(0);
});

test("a refused or used-up cursor shows page one with a neutral status notice, never an error page", async ({ page }, info) => {
  const sortedCursor = new URL(await nextUrl(page, `${home}/collections/semua?sort=price_asc`), "http://x").searchParams.get("cursor")!;
  for (const url of [
    `${home}?cursor=bukan-kursor`, // malformed
    `${home}/collections/semua?sort=newest&cursor=${sortedCursor}`, // issued for another sort
    `${home}/collections/semua?cursor=12345`, // a bare id (the Storefront API's cursor) where an opaque one is due
    `${home}?cursor=${exhaustedHomeCursor}`, // well formed, nothing after it
  ]) {
    const res = await page.goto(url);
    expect(res!.status(), url).toBe(200);
    await expect(page.getByRole("status").filter({ hasText: staleNotice }), url).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: staleNotice }), url).toHaveCount(0);
    await expect(grid(page).getByRole("listitem"), url).toHaveCount(24);
    await expect(pager(page).getByRole("link", { name: "Kembali ke awal" }), url).toHaveCount(0);
  }
  await evidence(page, info, "t4-bad-cursor");
});

test("robots: a refused cursor's page one says noindex, follow", async ({ page }) => {
  for (const url of [`${home}?cursor=bukan-kursor`, `${home}/collections/semua?cursor=bukan-kursor`]) {
    await page.goto(url);
    await expect(page.getByText(staleNotice), url).toBeVisible(); // the notice page, whatever its role (checked above)
    expect(await noindex(page), url).toBe(true);
    expect(await page.locator('meta[name="robots"]').first().getAttribute("content"), url).toBe("noindex, follow");
  }
});

test("robots: a re-sorted collection says noindex, follow on every page", async ({ page }) => {
  const page2 = await nextUrl(page, `${home}/collections/semua?sort=price_asc`);
  for (const url of [`${home}/collections/semua?sort=price_asc`, page2, `${home}/collections/semua?sort=newest`]) {
    await page.goto(url);
    expect(await noindex(page), url).toBe(true);
  }
});

test("robots: a longer list repeats the pages by cursor, so it says noindex, follow", async ({ page }) => {
  for (const url of [`${home}?tampil=48`, `${home}/collections/semua?tampil=48`]) {
    await page.goto(url);
    await expect(grid(page).getByRole("listitem"), url).toHaveCount(26);
    expect(await noindex(page), url).toBe(true);
  }
});

test("robots: the home and the collection in its own order stay indexable on every page", async ({ page }) => {
  const homePage2 = await nextUrl(page, home);
  const collectionPage2 = await nextUrl(page, `${home}/collections/semua`);
  for (const url of [home, homePage2, `${home}/collections/semua`, collectionPage2]) {
    await page.goto(url);
    await expect(grid(page), url).toBeVisible();
    expect(await noindex(page), url).toBe(false);
  }
});

test("metadata: the store's own name and description, never the platform's; a store without a description has none", async ({ page }) => {
  const description = page.locator('meta[name="description"]');
  const setDescription = (text: string) => node(`await admin.$client.unsafe("update store set description = $1 where slug = $2", [${JSON.stringify(text)}, ${JSON.stringify(store.slug)}]);`);
  await page.goto(home);
  await expect(page).toHaveTitle(store.name);
  await expect(description).toHaveCount(0);
  await page.goto(`${home}/collections/semua`);
  await expect(page).toHaveTitle(`Semua T4 — ${store.name}`);
  await expect(description).toHaveCount(0);
  setDescription("Kopi  dan\nteh pilihan.");
  try {
    for (const url of [home, `${home}/collections/semua`]) {
      await page.goto(url);
      await expect(description, url).toHaveAttribute("content", "Kopi dan teh pilihan.");
    }
  } finally {
    setDescription("");
  }
});

test("a collection that is not published, a slug that cannot be one, or a slug in another case is a 404", async ({ page }) => {
  for (const url of [`${home}/collections/tidak-ada`, `${home}/collections/tidak-ada?sort=price_asc&cursor=abc`, `${home}/collections/Bukan_Slug`, `${home}/collections/SEMUA`]) {
    const res = await page.goto(url);
    expect(res!.status(), url).toBe(404);
  }
});

test("without JavaScript the same links page through the home and a sorted collection", async ({ page, browser, baseURL }) => {
  const noJs = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: page.viewportSize() ?? undefined });
  const p = await noJs.newPage();
  await p.goto(home);
  await activateNoJs(next(p));
  await expect(p).toHaveURL(/\?cursor=/);
  await expect(grid(p).getByRole("listitem")).toHaveCount(2);

  await p.goto(`${home}/collections/semua?sort=price_desc`);
  await activateNoJs(next(p));
  await expect(p).toHaveURL(/\/collections\/semua\?sort=price_desc&cursor=[A-Za-z0-9_-]+$/);
  expect(await prices(p)).toEqual([11_000, 10_000]);
  await activateNoJs(pager(p).getByRole("link", { name: "Kembali ke awal" }));
  await expect(p).toHaveURL(/\/collections\/semua\?sort=price_desc$/);
  expect((await prices(p))[0]).toBe(35_000);
  await noJs.close();
});
