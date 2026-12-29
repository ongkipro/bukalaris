import { expect, type Locator } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import sharp from "sharp";
import { chooseDestination, evidence, login, seedFixtureStore, test } from "./helpers";

// T-136 (UI-1, D-69): the owner of a fresh fixture store picks the teal accent and uploads a logo in Settings. The storefront then draws
// the logo in place of the name and its primary action, link underlines and focus outline in teal; checkout shows the logo but keeps
// the neutral platform tokens (UI-10). Removing the logo brings the name back and the old logo URL answers 404.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
/** One active product (and the pickup area checkout needs) in the fixture store, through the real services as the store's owner. */
function seedProduct(slug: string, email: string): { productSlug: string } {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { setPickupArea } = await import("./src/shipping/shipping.ts");
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = $1", [${JSON.stringify(email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(slug)}]);
    const ctx = await sellerContext(app, u.id, Number(s.id));
    await createProduct(ctx.scope, { title: "Kaos T136", slug: "kaos-t136", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify({ productSlug: "kaos-t136" }));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2));
}

/** A wordmark-shaped logo (4:1, transparent background), rendered to PNG here; the app itself never reads SVG. */
const logoPng = () =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="200"><rect x="8" y="40" width="120" height="120" rx="28" fill="#007980"/><text x="160" y="132" font-family="sans-serif" font-size="96" font-weight="700" fill="#0a0a0a">Kaos T136</text></svg>`,
    ),
  )
    .png()
    .toBuffer();

const TEAL = "rgb(0, 121, 128)";
const loaded = (img: Locator) => expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
const style = (l: Locator, prop: "backgroundColor" | "color" | "textDecorationColor") => l.evaluate((el, p) => getComputedStyle(el)[p], prop);
const outline = (l: Locator) => () => l.evaluate((el) => `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineWidth} ${getComputedStyle(el).outlineColor}`);

test("the owner's accent and logo restyle the storefront; checkout shows the logo in its own colours; removal brings the name back", async ({ page }, info) => {
  const { email, slug, name } = seedFixtureStore("t136");
  const { productSlug } = seedProduct(slug, email);

  // Settings: each accent is drawn as the store's own button; the owner picks teal and saves.
  await login(page, email);
  await page.goto("/seller/theme/atur");
  const accents = page.getByRole("group", { name: "Warna aksen toko" });
  await expect(accents.getByRole("radio")).toHaveCount(6);
  await expect(accents.getByRole("radio", { name: /Hitam/ })).toBeChecked();
  const tealOption = accents.locator("label", { has: page.getByRole("radio", { name: /Toska/ }) });
  expect(await style(tealOption.locator("[data-swatch]"), "backgroundColor"), "the teal option shows the teal of the store").toBe(TEAL);
  await tealOption.click();
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(accents.getByRole("radio", { name: /Toska/ })).toBeChecked();

  // Logo: uploaded through the form, shown from the Seller Admin route (the seller host serves no storefront path).
  await page.getByLabel("Logo baru").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logoPng() });
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const settingsLogo = page.getByTestId("settings-logo-image");
  await loaded(settingsLogo);
  await expect(settingsLogo).toHaveAttribute("src", "/seller/settings/logo/1");
  await page.evaluate(() => window.scrollTo(0, 0)); // the save lands on #logo; a full-page capture of a scrolled page draws the sticky top bar mid-page
  await evidence(page, info, "t136-seller-settings");

  // Storefront: the logo stands for the name (its text alternative), in teal tokens.
  await page.goto(`/s/${slug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-store-accent", "teal");
  const logo = page.getByTestId("store-logo");
  await expect(logo).toHaveAttribute("alt", name);
  await expect(page.locator("header").getByRole("link", { name })).toHaveCount(1);
  await loaded(logo);
  expect(await page.locator('link[rel="icon"]').evaluateAll((links) => links.map((l) => l.getAttribute("href"))), "the logo is the icon of the tab").toEqual([`/s/${slug}/logo/1`]);
  const box = (await logo.boundingBox())!;
  expect(box.height, "the logo is drawn 32 or 40 px high").toBeLessThanOrEqual(40);
  expect(box.width, "and never wider than 240 px").toBeLessThanOrEqual(240);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const menuButton = page.locator("header").getByRole("button", { name: "Buka menu" }); // on a phone page with the bottom bar it stands there (D-114)
  if (await menuButton.isVisible()) {
    // On a phone, in a store with a menu, its button stands before the logo.
    await expect(menuButton).toBeFocused();
    await page.keyboard.press("Tab");
  }
  await expect(page.locator("header a").first()).toBeFocused();
  await expect.poll(outline(page.locator("header a").first()), { timeout: 2_000 }).toBe(`solid 2px ${TEAL}`);
  expect(await style(page.locator("header a").first(), "textDecorationColor"), "link underlines take the accent").toBe(TEAL);
  await evidence(page, info, "t136-storefront-home");

  await page.goto(`/s/${slug}/products/${productSlug}`);
  const add = page.getByRole("button", { name: "Tambah ke keranjang" });
  const buy = page.getByRole("button", { name: "Beli sekarang" }); // the filled one of the two
  expect(await style(buy, "backgroundColor")).toBe(TEAL);
  expect(await style(buy, "color")).toBe("rgb(255, 255, 255)");
  await evidence(page, info, "t136-storefront-product");
  await add.click();
  const checkoutLink = page.getByRole("link", { name: "Checkout" });
  expect(await style(checkoutLink, "backgroundColor")).toBe(TEAL);
  if (info.project.name === "desktop") {
    // A pointer hover takes the accent's measured hover colour (darker), not the default lighter mix that would drop the label below 4.5:1.
    await checkoutLink.hover();
    await expect.poll(() => style(checkoutLink, "backgroundColor"), { timeout: 2_000 }).toBe("rgb(0, 103, 109)");
  }

  // Checkout: the store's logo identifies the seller; nothing of its accent comes along (UI-10).
  await checkoutLink.click();
  await expect(page).toHaveURL(/\/checkout\?store=/);
  const frameLogo = page.getByTestId("buyer-store-logo");
  await expect(frameLogo).toHaveAttribute("alt", name);
  await loaded(frameLogo);
  await expect(page.locator("[data-store-accent]")).toHaveCount(0);
  expect(await page.locator(".buyer-ui").evaluate((el) => getComputedStyle(el).getPropertyValue("--primary").trim())).toBe("#2563eb"); // the checkout's own blue (D-89)
  await evidence(page, info, "t136-checkout");
  // Past the destination step the courier and payment choices appear: their radios carry the checkout's blue, never the store's accent.
  await chooseDestination(page);
  const fills = await page.locator("input[type=radio]").evaluateAll((els) => els.map((el) => getComputedStyle(el).accentColor));
  expect(fills.length, "checkout shows choices").toBeGreaterThan(0);
  expect(new Set(fills)).toEqual(new Set(["rgb(37, 99, 235)"]));
  await evidence(page, info, "t136-checkout-choices");

  // The logo route: the current version only, immutable, sandboxed; any other version is 404.
  const current = await page.request.get(`/s/${slug}/logo/1?w=320`);
  expect(current.status()).toBe(200);
  expect(current.headers()["content-type"]).toBe("image/webp");
  expect(current.headers()["cache-control"]).toContain("immutable");
  expect(current.headers()["content-security-policy"]).toBe("default-src 'none'; sandbox");
  expect((await page.request.get(`/s/${slug}/logo/2`)).status()).toBe(404);
  expect((await page.request.get(`/s/${slug}/logo/1?w=777`)).status()).toBe(404);

  // Removal: the name is back in the header, and the old URL is gone.
  await page.goto("/seller/theme/atur");
  await page.getByLabel("Hapus logo").click();
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(page.getByTestId("settings-logo-image")).toHaveCount(0);
  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("store-logo")).toHaveCount(0);
  await expect(page.locator("header a").first()).toHaveText(name);
  expect((await page.request.get(`/s/${slug}/logo/1`)).status()).toBe(404);
});
