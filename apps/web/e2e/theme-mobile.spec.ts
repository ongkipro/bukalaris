import { expect } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, evidence, expectCheckout, testPhone, test } from "./helpers";

// T-10: the full buyer purchase path in the `mobile` theme (a 480 CSS px column at every viewport), run at 320 px, 480 px and desktop.
// Workers run one at a time (playwright.config.ts), so switching toko-a's theme here and back afterwards cannot leak into another spec.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
let original = "responsive";
test.beforeAll(async () => {
  original = (await sql`select theme from store where slug = 'toko-a'`)[0]!.theme as string;
  await sql`update store set theme = 'mobile' where slug = 'toko-a'`;
});
test.afterAll(async () => { await sql`update store set theme = ${original} where slug = 'toko-a'`; await sql.end(); });

test("mobile theme: storefront → cart → checkout → confirmation inside a 480 px column, keyboard add to cart, no horizontal scroll", async ({ page }, info) => {
  const noOverflow = () => page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth);
  await page.goto("/s/toko-a");
  await expect(page.locator('[data-theme="mobile"] .sf-shell')).toHaveCount(1); // the mobile theme, not a narrow viewport of the responsive one
  const shell = page.locator(".sf-shell").first();
  expect((await shell.boundingBox())!.width).toBeLessThanOrEqual(480);
  expect(await noOverflow()).toBe(true);

  await page.getByRole("link", { name: /Kaos Katun Basic/ }).click();
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).press("Enter"); // keyboard activation
  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
  await expect(page.locator("header").getByRole("link", { name: "Keranjang, 1 barang", exact: true })).toBeVisible();
  expect(await noOverflow()).toBe(true);
  await page.getByRole("link", { name: "Checkout" }).click();

  await expectCheckout(page, "Toko Ayu");
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Sari Mobile");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 2, Bandung 40111");
  expect(await noOverflow()).toBe(true);
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  await expect(page.getByTestId("order-total")).toHaveText(/^Rp\s?\d/);
  expect(await noOverflow()).toBe(true);
  await evidence(page, info, "t10-mobile-theme-confirmation");
});
