import { expect, test as plain, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { evidence, inMenu, login, seedFixtureStore, test } from "./helpers";

const DB_CWD = resolve(process.cwd(), "../../packages/db");

function adminSql(text: string, ...params: string[]) {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    await admin.$client.unsafe(${JSON.stringify(text)}, ${JSON.stringify(params)});
    await admin.$client.end();
  `;
  execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, stdio: ["ignore", "inherit", "inherit"] });
}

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

const templateOf = async (page: Page, url: string) => /data-template="(\w+)"/.exec(await (await page.request.get(url)).text())?.[1];

test("owner puts another theme in use with one click, from its card or its preview; a draft in the address never reaches the shop", async ({ page }, info) => {
  const { email, slug, name } = seedFixtureStore("theme");
  const { productSlug, collectionTitle } = seedCatalog(slug, email);
  expect(await templateOf(page, `/s/${slug}`)).toBe("etalase");

  await login(page, email);
  await page.goto("/seller/theme");
  await expect(page.getByRole("heading", { level: 1, name: "Pilih tema" })).toBeVisible();
  await expect(page.getByTestId("template-active-etalase")).toHaveText("Dipakai");
  await evidence(page, info, "theme-picker-etalase");

  await page.getByRole("link", { name: "Pratinjau Minimalis" }).click();
  await expect(page).toHaveURL(/\/seller\/settings\/preview\?template=minimalis$/);
  const frame = page.getByTestId("theme-preview");
  await expect(frame).toHaveAttribute("data-preview-template", "minimalis");
  await expect(frame).toHaveJSProperty("inert", true);
  for (const q of ["", "?template=minimalis", "?tema=minimalis", "?draft=minimalis"]) expect(await templateOf(page, `/s/${slug}${q}`)).toBe("etalase");

  await page.getByRole("button", { name: "Pakai tema ini" }).click();
  await expect(page.getByRole("status")).toContainText("Toko sekarang memakai tema Minimalis.");
  await expect(page.getByTestId("template-active-minimalis")).toHaveText("Dipakai");

  await page.goto(`/s/${slug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-template", "minimalis");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("link", { name: collectionTitle }).first()).toBeAttached();
  await page.goto(`/s/${slug}/products/${productSlug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-template", "minimalis");
  await expect(page.getByTestId("price")).toContainText(/Rp\s*245\.000/);
  await expect(page.getByTestId("buy-bar")).toBeVisible();

  await page.goto("/seller/theme");
  await page.getByRole("button", { name: "Pakai tema ini Galeri" }).click();
  await expect(page.getByRole("status")).toContainText("Toko sekarang memakai tema Galeri.");
  expect(await templateOf(page, `/s/${slug}`)).toBe("galeri");
});

test("owner sets a theme up beside a live preview; the shop changes only with the save", async ({ page }, info) => {
  const { email, slug } = seedFixtureStore("atur");
  const { collectionTitle } = seedCatalog(slug, email);
  await login(page, email);
  await page.goto("/seller/theme");
  await page.getByRole("link", { name: "Atur Minimalis" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Atur tema Minimalis" })).toBeVisible();

  const rows = page.getByTestId("home-part");
  const row = (label: string) => rows.filter({ hasText: label });
  const names = () => rows.evaluateAll((all) => all.map((r) => r.querySelector<HTMLInputElement>("[name=look-parts]")!.value));
  expect(await names()).toEqual(["banner", "pilihan", "koleksi", "cerita", "produk", "voucher", "flash", "ulasan"]);
  await expect(row("Banner promo").getByRole("link")).toHaveAttribute("href", "/seller/promotions/hub");
  await expect(row("Semua produk").getByRole("switch")).toHaveCount(0);

  // The order, by keyboard: the button keeps the focus while its part moves.
  const up = page.getByRole("button", { name: "Naikkan Cerita toko" });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  expect((await names()).slice(0, 4)).toEqual(["banner", "cerita", "pilihan", "koleksi"]);
  await page.getByRole("switch", { name: "Semua koleksi" }).uncheck();
  await page.getByRole("group", { name: "Sudut" }).getByText("Bulat").click();
  await page.getByLabel("Pengumuman di atas toko").fill("Gratis ongkir minggu ini");
  await page.getByLabel("Koleksi pilihan", { exact: true }).and(page.locator("select")).selectOption({ label: collectionTitle });
  await page.getByLabel("Judul cerita").fill("Dijahit di Bandung");
  await expect(row("Cerita toko").getByRole("link")).toBeHidden();

  const frame = page.getByTestId("theme-preview");
  await expect(frame.getByTestId("announcement")).toHaveText("Gratis ongkir minggu ini");
  await expect(frame.locator(".sf")).toHaveAttribute("data-corner", "bulat");
  await expect(frame.getByText("Dijahit di Bandung")).toBeAttached();
  await expect(frame.getByTestId("home-picks")).toHaveCount(1);
  await expect(frame).toHaveJSProperty("inert", true);
  await page.getByRole("button", { name: "Komputer" }).click();
  await expect.poll(() => frame.locator(".sf-shell").evaluate((el) => (el as HTMLElement).offsetWidth)).toBeGreaterThan(1200);
  const narrow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(narrow, "the scaled preview never widens the page").toBe(true);
  await evidence(page, info, "theme-atur-draft");

  const before = await (await page.request.get(`/s/${slug}`)).text();
  expect(before).toContain('data-template="etalase"');
  expect(before).not.toContain("Gratis ongkir minggu ini");

  // The theme's own look comes back without a save; the content stays.
  await page.getByRole("button", { name: "Kembali ke bawaan tema" }).click();
  expect((await names()).slice(0, 4)).toEqual(["banner", "pilihan", "koleksi", "cerita"]);
  await expect(frame.locator(".sf")).toHaveAttribute("data-corner", "siku");
  await page.getByRole("group", { name: "Sudut" }).getByText("Bulat").click();
  await page.getByRole("button", { name: "Turunkan Banner promo" }).click();

  // A refused save keeps what was typed.
  const announcement = page.getByLabel("Pengumuman di atas toko");
  await announcement.evaluate((el) => el.removeAttribute("maxlength"));
  await announcement.fill("a".repeat(101));
  await page.getByRole("button", { name: "Simpan dan pakai tema ini" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Pengumuman maksimal 100 karakter." })).toBeVisible();
  await expect(announcement).toHaveValue("a".repeat(101));
  expect((await names())[0]).toBe("pilihan");
  await expect(page.getByRole("radio", { name: "Bulat" })).toBeChecked();
  expect(await templateOf(page, `/s/${slug}`)).toBe("etalase");

  await announcement.fill("Gratis ongkir minggu ini");
  await page.getByRole("button", { name: "Simpan dan pakai tema ini" }).click();
  await expect(page.getByRole("status")).toHaveText("Toko sekarang memakai tema Minimalis.");
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toBeVisible();
  expect((await names()).slice(0, 2)).toEqual(["pilihan", "banner"]);

  await page.goto(`/s/${slug}`);
  await expect(page.locator(".sf")).toHaveAttribute("data-template", "minimalis");
  await expect(page.locator(".sf")).toHaveAttribute("data-corner", "bulat");
  await expect(page.getByTestId("announcement")).toHaveText("Gratis ongkir minggu ini");
  await expect(page.getByTestId("home-picks")).toBeVisible();
  await expect(page.getByTestId("home-story")).toContainText("Dijahit di Bandung");
  await evidence(page, info, "theme-atur-saved");
});

// `plain`: the shared `test` answers every question by itself.
plain("another theme is not opened over unsaved changes without asking", async ({ page }) => {
  const { email } = seedFixtureStore("temajaga");
  await login(page, email);
  await page.goto("/seller/theme/atur?tema=galeri", { waitUntil: "networkidle" });
  await page.getByLabel("Pengumuman di atas toko").fill("Belum disimpan");
  await inMenu(page, () => page.getByRole("navigation", { name: "Seller", exact: true }).getByRole("link", { name: "Atur tema", exact: true }).click());
  await expect(page.locator("#shell-nav:popover-open"), "the phone's menu does not cover the question").toHaveCount(0);
  const ask = page.getByRole("alertdialog", { name: "Tinggalkan halaman ini?" });
  await expect(ask).toContainText("Perubahan yang belum disimpan akan hilang.");
  await ask.getByRole("button", { name: "Tinggalkan" }).click();
  await expect(page).toHaveURL(/\/seller\/theme\/atur$/);
  await expect(page.getByLabel("Pengumuman di atas toko")).toHaveValue("");
});

test("a store with many collections never widens the page, in any theme", async ({ page }) => {
  const { slug } = seedFixtureStore("koleksi");
  adminSql(`insert into collection (store_id, title, slug, status) select s.id, 'Koleksi nama panjang ' || n, 'koleksi-' || n, 'published' from store s, generate_series(1, 9) n where s.slug = $1`, slug);
  for (const template of ["etalase", "minimalis", "galeri"]) {
    adminSql("update store set template = $2 where slug = $1", slug, template);
    for (const path of ["", "/collections/koleksi-9"]) {
      await page.goto(`/s/${slug}${path}`);
      await expect(page.getByText("Koleksi nama panjang 9").first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${template}${path}`).toBe(0);
    }
  }
});

test("staff read the theme pages; a preview or a save posted by staff is refused", async ({ page, browser }) => {
  const { email, slug } = seedFixtureStore("temastaf");
  // The same person first owns the store, so the browser holds a real form, and is made staff before sending it.
  await login(page, email);
  await page.goto("/seller/theme/atur?tema=galeri", { waitUntil: "networkidle" }); // the request below is the script's
  const asked = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/seller/theme/atur"));
  await page.getByLabel("Pengumuman di atas toko").fill("Dari staf");
  const preview = await asked;
  await expect(page.getByTestId("theme-preview").getByTestId("announcement")).toHaveText("Dari staf");
  // One change is one drawing: the answer renders the page again, which must not ask for the next one.
  let more = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/seller/theme/atur")) more++; });
  await page.waitForTimeout(1000);
  expect(more, "drawings after the first").toBeLessThanOrEqual(1);
  const again = async () => (await page.request.post(preview.url(), { headers: await preview.allHeaders(), data: preview.postDataBuffer()! })).text();
  expect(await again(), "the same request draws the draft for an owner").toContain("Dari staf");
  adminSql(`update membership m set role = 'staff' from store s, "user" u where m.store_id = s.id and m.user_id = u.id and s.slug = $1 and u.email = $2`, slug, email);
  const refused = await again();
  expect(refused).not.toContain("Dari staf");
  expect(refused).not.toContain("theme-preview");
  await page.getByRole("button", { name: "Simpan dan pakai tema ini" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Akses ditolak." })).toBeVisible();
  const shop = await (await page.request.get(`/s/${slug}`)).text();
  expect(shop).toContain('data-template="etalase"');
  expect(shop).not.toContain("Dari staf");

  const other = await browser.newContext();
  const p2 = await other.newPage();
  await login(p2, "staff-a@bukalaris.local");
  await p2.goto("/seller/theme");
  await expect(p2.getByText("Dipakai", { exact: true })).toBeVisible();
  await expect(p2.getByRole("button", { name: /Pakai tema ini/ })).toHaveCount(0);
  await expect(p2.getByRole("main").getByRole("link", { name: /Pratinjau|Atur/ })).toHaveCount(0);
  await p2.goto("/seller/theme/atur");
  await expect(p2.getByText("Hanya pemilik toko yang bisa mengubah tema.")).toBeVisible();
  await expect(p2.getByLabel("Pengumuman di atas toko")).toBeDisabled();
  await expect(p2.getByRole("button", { name: /Simpan|Naikkan|bawaan/ })).toHaveCount(0);
  await expect(p2.getByTestId("theme-preview")).toHaveCount(0);
  await other.close();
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
