import { expect } from "@playwright/test";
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

test("a logo uploaded on the seller host is shown there and on the store host, each image with its own CSP", async ({ page }) => {
  const { email, slug, name } = seedFixtureStore("t136h");
  const storeOrigin = `http://${slug}.localhost:${HOST_PORT}`;

  await login(page, email);
  expect(new URL(page.url()).origin).toBe(APP_ORIGIN);

  await page.goto(`${APP_ORIGIN}/seller/settings`);
  const png = await sharp({ create: { width: 600, height: 150, channels: 4, background: { r: 0, g: 121, b: 128, alpha: 1 } } }).png().toBuffer();
  await page.getByLabel("Pilih berkas logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Unggah logo" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const settingsLogo = page.getByTestId("settings-logo-image");
  await expect(settingsLogo).toHaveAttribute("src", "/seller/settings/logo/1");
  await expect.poll(() => settingsLogo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  const seller = await page.request.get(`${APP_ORIGIN}/seller/settings/logo/1`);
  expect(seller.status()).toBe(200);
  expect(seller.headers()["content-security-policy"]).toBe(IMAGE_CSP);
  expect(seller.headers()["cache-control"]).toBe("private, no-store");
  // The storefront path is not served here, which is why HTTP-37 exists.
  expect((await page.request.get(`${APP_ORIGIN}/s/${slug}/logo/1`)).status()).toBe(404);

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
});
