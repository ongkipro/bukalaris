import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { evidence, inMenu, login, seedFixtureStore, test } from "./helpers";

const DB_CWD = resolve(process.cwd(), "../../packages/db");

/** Seeds one active product and one published collection in a fresh fixture store via the real services. */
function seedCatalog(slug: string, email: string): { productSlug: string; collectionTitle: string } {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { createCollection } = await import("./src/storefront/content.ts");
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(slug)}]);
    const ctx = await sellerContext(app, u.id, Number(s.id));
    const productId = await createProduct(ctx.scope, {
      title: "Kemeja Linen Butik",
      slug: "kemeja-linen-butik",
      description: "Kemeja linen ringan dengan potongan santai.",
      status: "active",
      variant: { title: "M", price: 245000, stock: 12, weightGrams: 350 },
    });
    await createCollection(ctx.scope, {
      title: "Pilihan Musim",
      slug: "pilihan-musim",
      status: "published",
      productIds: [productId],
    });
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify({ productSlug: "kemeja-linen-butik", collectionTitle: "Pilihan Musim" }));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], {
    cwd: DB_CWD,
    env: process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2));
}

/** Turns the promo page on with a 3:1 banner, stored on the store's product as the seller's own form does it. */
function seedBanner(slug: string, email: string) {
  const script = `
    import { mkdir, readFile, writeFile } from "node:fs/promises";
    import { dirname, join } from "node:path";
    const persist = async (files) => {
      for (const f of files) {
        const path = join("../../apps/web/var/e2e-media", f.key);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, f.bytes);
      }
    };
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { addProductMedia } = await import("./src/storefront/content.ts");
    const { savePromoHub } = await import("./src/promotions/manage.ts");
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(slug)}]);
    const [p] = await admin.$client.unsafe("select id from product where store_id = $1", [s.id]);
    const { scope } = await sellerContext(app, u.id, Number(s.id));
    const banner = await addProductMedia(scope, Number(p.id), await readFile("./src/demo/images/demo-mode-harian/banner.webp"), "Banner promo", persist);
    await savePromoHub(scope, { enabled: true, title: "Promo Pekan Ini", subtitle: "", bannerMediaId: banner.id, bannerCtaLabel: "", bannerCtaHref: "", freeShipEnabled: false, freeShipThresholdIdr: 0, percentRounding: "floor", featuredCollectionIds: [] });
    await admin.$client.end();
    await app.$client.end();
  `;
  execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, stdio: ["ignore", "pipe", "inherit"] });
}

test("Etalase shows the promo banner on the home page, linked to the promo page, and not in the product's gallery", async ({ page }) => {
  const { email, slug, name } = seedFixtureStore("strip");
  const { productSlug } = seedCatalog(slug, email);
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByTestId("promo-strip")).toHaveCount(0);
  seedBanner(slug, email);
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const strip = page.getByTestId("promo-strip");
  await expect(strip.getByRole("img")).toHaveAttribute("width", "1500");
  await page.goto(`/s/${slug}/products/${productSlug}`);
  await expect(page.getByRole("img", { name: "Banner promo" })).toHaveCount(0);
  await page.goto(`/s/${slug}`);
  await strip.click();
  await expect(page).toHaveURL(new RegExp(`/s/${slug}/promo$`));
  await expect(page.getByRole("heading", { level: 1, name: "Promo Pekan Ini" })).toBeVisible();
});

test("owner previews and applies Butik theme, buyer sees data-template=butik on home and product page, staff sees theme read-only", async ({ page }, info) => {
  const { email, slug, name } = seedFixtureStore("theme");
  const { productSlug, collectionTitle } = seedCatalog(slug, email);

  const templateOf = async (url: string) => {
    const html = await (await page.request.get(url)).text();
    return /data-template="(\w+)"/.exec(html)?.[1];
  };
  expect(await templateOf(`/s/${slug}`)).toBe("etalase");

  await login(page, email);
  await page.goto("/seller/theme");
  await expect(page.getByRole("heading", { name: "Tema", level: 2 })).toBeVisible();
  await expect(page.getByTestId("template-active-etalase")).toHaveText("Dipakai");
  await evidence(page, info, "theme-picker-etalase");

  // Preview Butik without saving: preview frame uses Butik while public storefront stays on Etalase.
  await page.getByTestId("settings-preview-template-butik").click();
  await expect(page).toHaveURL(/\/seller\/settings\/preview\?template=butik$/);
  const frame = page.getByTestId("theme-preview");
  await expect(frame).toHaveAttribute("data-preview-template", "butik");
  await expect(frame.locator('[data-template="butik"]')).toHaveCount(1);
  await expect(frame).toHaveJSProperty("inert", true);
  expect(await templateOf(`/s/${slug}`)).toBe("etalase");
  expect(await templateOf(`/s/${slug}?template=butik`)).toBe("etalase");
  await evidence(page, info, "theme-preview-butik");

  // Use it from the preview itself.
  await page.getByRole("button", { name: "Pakai", exact: true }).click();
  await expect(page).toHaveURL(/\/seller\/theme\?saved=1$/);
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(page.getByTestId("template-active-butik")).toHaveText("Dipakai");
  await expect(page.getByRole("radio", { name: /Butik/ })).toBeChecked();

  // Storefront home renders with data-template="butik".
  await page.goto(`/s/${slug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-template", "butik");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("link", { name: collectionTitle }).first()).toBeVisible();
  await expect(page.getByTestId("product-grid").getByRole("heading", { name: "Kemeja Linen Butik" })).toBeVisible();
  await evidence(page, info, "theme-butik-home");

  // Product page renders with data-template="butik" and keeps price and buy bar intact.
  await page.goto(`/s/${slug}/products/${productSlug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-template", "butik");
  await expect(page.getByRole("heading", { level: 1, name: "Kemeja Linen Butik" })).toBeVisible();
  await expect(page.getByTestId("price")).toContainText(/Rp\s*245\.000/);
  await expect(page.getByTestId("buy-bar")).toBeVisible();
  await expect(page.getByRole("button", { name: /keranjang/i })).toBeVisible();
  await evidence(page, info, "theme-butik-product");

  // Staff sees /seller/theme read-only: active badge visible, no preview or apply controls.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/theme");
  await expect(page.getByRole("heading", { name: "Tema", level: 2 })).toBeVisible();
  await expect(page.getByText("Dipakai", { exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Etalase/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("theme-preview")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Pratinjau/ })).toHaveCount(0);
});

test("plugin page shows available store features and coming-soon plugins for owner and staff", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller");
  await inMenu(page, async () => {
    await page.getByRole("navigation", { name: "Seller", exact: true }).getByRole("link", { name: "Plugin", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/plugins$/);
  await expect(page.getByRole("heading", { level: 1, name: "Plugin" })).toBeVisible();
  await expect(page.getByText("Plugin tambahan belum bisa dipasang.")).toBeVisible();

  const available = page.getByTestId("plugins-available");
  await expect(available.getByRole("heading", { name: "Sudah tersedia di tokomu" })).toBeVisible();
  for (const href of ["/seller/payments", "/seller/marketing", "/seller/channels", "/seller/marketing#feed", "/seller/settings#profile", "/seller/finance/income"]) {
    await expect(available.locator(`a[href="${href}"]`)).toHaveCount(1);
  }

  const coming = page.getByTestId("plugins-coming");
  await expect(coming.getByRole("heading", { name: "Segera hadir" })).toBeVisible();
  for (const name of ["Payment gateway", "Notifikasi WhatsApp ke pembeli", "Sinkronisasi stok marketplace", "Live chat"]) {
    await expect(coming.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(coming.getByText("Segera hadir", { exact: true })).toHaveCount(1); // the heading says it once for all items
  await expect(coming.getByRole("listitem")).toHaveCount(4);
  await expect(coming.locator("button, a, input, [role=switch]")).toHaveCount(0);
  await evidence(page, info, "seller-plugins-owner");

  // Staff sees the page, gets owner-only notes instead of dead links, and keeps the settings link.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/plugins");
  await expect(page.getByRole("heading", { level: 1, name: "Plugin" })).toBeVisible();
  const staffAvailable = page.getByTestId("plugins-available");
  for (const href of ["/seller/payments", "/seller/marketing", "/seller/channels", "/seller/marketing#feed", "/seller/finance/income"]) {
    await expect(staffAvailable.locator(`a[href="${href}"]`)).toHaveCount(0);
  }
  await expect(staffAvailable.locator('a[href="/seller/settings#profile"]')).toHaveCount(1);
  await expect(staffAvailable.getByText("Diatur pemilik toko", { exact: true })).toHaveCount(5);
  await expect(page.getByTestId("plugins-coming").locator("button, a, input, [role=switch]")).toHaveCount(0);
  await evidence(page, info, "seller-plugins-staff");
});
