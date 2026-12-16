import { expect, type Locator } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import sharp from "sharp";
import { login, seedFixtureStore, test } from "./helpers";

// T-136 (D-69) on split hosts, as production runs: the seller host serves no storefront path, so Seller Admin shows the logo through
// its own route (HTTP-37); the store host serves the public route (HTTP-36) at `/logo/<version>`. Both image routes keep their own
// sandboxing CSP: the proxy's page CSP is not laid over them (proxy.ts IMAGE_ROUTE).
const HOST_PORT = Number(process.env.E2E_PORT ?? 3100) + 3;
const APP_ORIGIN = `http://app.localhost:${HOST_PORT}`;
// The session is the seller host's own (DOM-6); `login` retries the production sign-in limit.
test.use({ trace: "off", baseURL: APP_ORIGIN });
const IMAGE_CSP = "default-src 'none'; sandbox";

const DB_CWD = resolve(process.cwd(), "../../packages/db");
/** One statement as the database superuser: fixture changes no route makes (suspending a store, dropping a membership). */
function adminSql(text: string, ...params: string[]) {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    await admin.$client.unsafe(${JSON.stringify(text)}, ${JSON.stringify(params)});
    await admin.$client.end();
  `;
  execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, stdio: ["ignore", "inherit", "inherit"] });
}

const logoPng = () => sharp({ create: { width: 600, height: 150, channels: 4, background: { r: 0, g: 121, b: 128, alpha: 1 } } }).png().toBuffer();
const loaded = (img: Locator) => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);

test("a logo uploaded on the seller host is shown there and on the store host, each image with its own CSP", async ({ page }) => {
  const { email, slug, name } = seedFixtureStore("t136h");
  const storeOrigin = `http://${slug}.localhost:${HOST_PORT}`;

  await login(page, email);
  expect(new URL(page.url()).origin).toBe(APP_ORIGIN);

  await page.goto(`${APP_ORIGIN}/seller/settings`);
  await page.getByLabel("Pilih berkas logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logoPng() });
  await page.getByRole("button", { name: "Unggah logo" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const settingsLogo = page.getByTestId("settings-logo-image");
  await expect(settingsLogo).toHaveAttribute("src", "/seller/settings/logo/1");
  await expect.poll(() => loaded(settingsLogo)).toBe(true);

  // A refused upload (an SVG is never accepted) keeps the logo the store shows.
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="10"><rect width="40" height="10"/></svg>');
  await page.getByLabel("Pilih berkas logo").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: svg });
  await page.getByRole("button", { name: "Ganti logo" }).click();
  // Filtered: Next's route announcer is an `alert` too.
  await expect(page.getByRole("alert").filter({ hasText: "Berkas harus gambar JPG, PNG atau WebP." })).toBeVisible();
  await expect(settingsLogo).toHaveAttribute("src", "/seller/settings/logo/1");
  await expect.poll(() => loaded(settingsLogo)).toBe(true);

  const seller = await page.request.get(`${APP_ORIGIN}/seller/settings/logo/1`);
  expect(seller.status()).toBe(200);
  expect(seller.headers()["content-security-policy"]).toBe(IMAGE_CSP);
  expect(seller.headers()["cache-control"]).toBe("private, no-store");
  // The storefront path is not served here, which is why HTTP-37 exists. A path shaped like an image route on a host that does not
  // serve it is a 404 page, which keeps the page CSP (T-136 review finding 3; before, the proxy left these without any CSP).
  for (const url of [`${APP_ORIGIN}/s/${slug}/logo/1`, `${APP_ORIGIN}/logo/1`, `${storeOrigin}/seller/settings/logo/1`]) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(404);
    expect(res.headers()["content-security-policy"], url).toContain("'nonce-");
  }

  await page.goto(`${storeOrigin}/`);
  const logo = page.getByTestId("store-logo");
  await expect(logo).toHaveAttribute("alt", name);
  await expect(logo).toHaveAttribute("src", "/logo/1");
  await expect.poll(() => logo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const pub = await page.request.get(`${storeOrigin}/logo/1?w=320`);
  expect(pub.status()).toBe(200);
  expect(pub.headers()["content-type"]).toBe("image/webp");
  expect(pub.headers()["content-security-policy"]).toBe(IMAGE_CSP);
  // A page on the same host still gets the page CSP with its nonce.
  expect((await page.request.get(`${storeOrigin}/`)).headers()["content-security-policy"]).toContain("'nonce-");

  // HTTP-36 serves an active store's logo only.
  adminSql("update store set status = 'suspended' where slug = $1", slug);
  expect((await page.request.get(`${storeOrigin}/logo/1`)).status(), "a suspended store's logo").toBe(404);
  adminSql("update store set status = 'active' where slug = $1", slug);
  expect((await page.request.get(`${storeOrigin}/logo/1`)).status()).toBe(200);
});

test("the Seller Admin logo route reads a switched store only while the seller is its member, and answers 403 without a store", async ({ page }) => {
  const own = seedFixtureStore("t136m");
  const other = seedFixtureStore("t136n");
  adminSql(`insert into membership (store_id, user_id, role) select s.id, u.id, 'owner' from store s, "user" u where s.slug = $1 and u.email = $2`, other.slug, own.email);
  const drop = (slug: string) =>
    adminSql(`delete from membership m using store s, "user" u where m.store_id = s.id and m.user_id = u.id and s.slug = $1 and u.email = $2`, slug, own.email);

  // The first store (stores in id order) gets the logo; the second has none.
  await login(page, own.email);
  await page.goto(`${APP_ORIGIN}/seller/settings`);
  await page.getByLabel("Pilih berkas logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logoPng() });
  await page.getByRole("button", { name: "Unggah logo" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const route = `${APP_ORIGIN}/seller/settings/logo/1`;
  expect((await page.request.get(route)).status()).toBe(200);

  await page.getByLabel("Toko aktif").selectOption({ label: other.name });
  await page.getByRole("button", { name: "Ganti", exact: true }).click();
  await expect(page.getByText(`${other.name} · Pemilik`)).toBeVisible();
  expect((await page.request.get(route)).status(), "the switched store has no logo").toBe(404);

  // The store cookie still names the second store, but the seller is no longer its member: the route reads the seller's own store.
  drop(other.slug);
  const back = await page.request.get(route);
  expect(back.status(), "the preference is honoured only with membership").toBe(200);
  expect(back.headers()["content-type"]).toBe("image/jpeg");

  drop(own.slug);
  expect((await page.request.get(route)).status(), "a signed-in user without a store").toBe(403);
});
