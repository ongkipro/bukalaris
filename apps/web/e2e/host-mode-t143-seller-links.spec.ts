import { expect, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import sharp from "sharp";
import { login, seedFixtureStore, test } from "./helpers";

// T-143 (DOM-5, docs/08 link origins): the seller host serves Seller Admin only, so its links to the store's public pages carry the
// store's configured address (`storeLinks`) and the images it draws come from Seller Admin routes. The product image route follows
// the store the seller switched to, like every Seller Admin page.
const HOST_PORT = Number(process.env.E2E_PORT ?? 3100) + 3;
const APP_ORIGIN = `http://app.localhost:${HOST_PORT}`;
// The host-mode server's store root is plain `localhost`: `storeLinks` then gives the one-host path on the platform origin.
const storefront = (slug: string) => `http://localhost:${HOST_PORT}/s/${slug}`;
// The session is the seller host's own (DOM-6); `login` retries the production sign-in limit.
test.use({ trace: "off", baseURL: APP_ORIGIN });

const DB_CWD = resolve(process.cwd(), "../../packages/db");
/** Runs `body` with `admin` (bypasses RLS, lookups only), `app` (the application role) and `platform` (operator services). */
function seed<T>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const platform = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const { operatorScope, sellerContext } = await import("./src/platform/scoped.ts");
    const { createStore } = await import("./src/platform/platform.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const userId = async (email) => (await admin.$client.unsafe('select id from "user" where email = $1', [email]))[0].id;
    const storeId = async (slug) => Number((await admin.$client.unsafe("select id from store where slug = $1", [slug]))[0].id);
    const out = await (async () => { ${body} })();
    for (const d of [admin, app, platform]) await d.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

const product = (title: string, slug: string, status: "active" | "draft") =>
  JSON.stringify({ title, slug, status, variant: { title: "M", price: 85000, stock: 5, weightGrams: 300 } });

const photo = () => sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 0, g: 121, b: 128 } } }).jpeg().toBuffer();

/** Uploads a photo in the product editor and returns its thumbnail (the Seller Admin image route at the smallest width). */
async function uploadPhoto(page: Page, productId: number, alt: string): Promise<Locator> {
  await page.goto(`/seller/products/${productId}`);
  await page.getByLabel("Berkas gambar").setInputFiles({ name: "kaos.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await page.getByLabel("Teks alternatif", { exact: true }).fill(alt);
  await page.getByRole("button", { name: "Unggah gambar" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  return page.getByTestId("product-images").getByRole("img", { name: alt });
}

const loaded = (img: Locator) => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);

test("Seller Admin links reach the store at its public address", async ({ page }) => {
  const { email, slug, name } = seedFixtureStore("t143l");
  await login(page, email);
  expect(new URL(page.url()).origin).toBe(APP_ORIGIN);

  // The top bar's "Lihat toko" leaves the seller host for the store's address, which serves the store.
  const visit = page.getByRole("link", { name: "Lihat toko" });
  await expect(visit).toHaveAttribute("href", storefront(slug));
  // The path the link used to carry is not served on the seller host.
  expect((await page.request.get(`${APP_ORIGIN}/s/${slug}`)).status()).toBe(404);
  await visit.click();
  await expect(page).toHaveURL(storefront(slug));
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // Settings shows and links the same address.
  await page.goto(`${APP_ORIGIN}/seller/settings`);
  await expect(page.getByRole("link", { name: storefront(slug), exact: true })).toHaveAttribute("href", storefront(slug));
});

test("the theme preview draws product images through Seller Admin on the seller host", async ({ page }) => {
  const { email, slug, name } = seedFixtureStore("t143p");
  const productId = seed<number>(`
    const ctx = await sellerContext(app, await userId(${JSON.stringify(email)}), await storeId(${JSON.stringify(slug)}));
    return createProduct(ctx.scope, ${product("Kaos T143", "kaos-t143", "active")});
  `);
  await login(page, email);
  await uploadPhoto(page, productId, "Kaos T143 tampak depan");

  // The preview is inert (no accessible roles inside), so its image is found by CSS.
  await page.goto(`${APP_ORIGIN}/seller/settings/preview`);
  const preview = page.getByTestId("theme-preview");
  await expect(preview.getByText(name).first()).toBeVisible();
  const cover = preview.locator('img[alt="Kaos T143 tampak depan"]');
  await expect(cover).toHaveAttribute("src", new RegExp(`^/seller/products/${productId}/media/[0-9]+$`));
  await expect.poll(() => loaded(cover)).toBe(true);
});

test("after switching to a second store, its product images load in Seller Admin", async ({ page }) => {
  const { email, slug } = seedFixtureStore("t143s");
  const second = `${slug}-b`;
  const secondName = `Toko kedua ${slug}`;
  // The second store is created after the first, so the first stays the default until the seller switches (stores in id order).
  const productId = seed<number>(`
    const op = await operatorScope(platform, (await admin.$client.unsafe("select id from \\"user\\" where email = 'admin@bukalaris.local'"))[0].id);
    const owner = await userId(${JSON.stringify(email)});
    const id = await createStore(op, { slug: ${JSON.stringify(second)}, name: ${JSON.stringify(secondName)}, ownerUserId: owner });
    const ctx = await sellerContext(app, owner, Number(id));
    return createProduct(ctx.scope, ${product("Kaos toko kedua", "kaos-kedua", "draft")});
  `);

  await login(page, email);
  await page.getByLabel("Toko aktif").selectOption({ label: secondName });
  await page.getByRole("button", { name: "Ganti" }).click();
  await expect(page.getByText(`${secondName} · Pemilik`)).toBeVisible();

  const thumb = await uploadPhoto(page, productId, "Kaos toko kedua tampak depan");
  const src = (await thumb.getAttribute("src")) ?? "";
  expect(src).toMatch(new RegExp(`^/seller/products/${productId}/media/[0-9]+\\?w=320$`));
  // The image route reads the same store preference as the page: before T-143 it took the first store and answered 404.
  expect((await page.request.get(src)).status()).toBe(200);
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(320);
});
