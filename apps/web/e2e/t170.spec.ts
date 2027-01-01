import { expect, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { activateNoJs, chooseDestination, evidence, login, seedFixtureStore, storeMenu, test, testPhone } from "./helpers";

// T-170: the store's own menu and product reviews, as the buyer meets them. Facts the buyer cannot make (a delivery, the seller's side) go
// through the real services in a child process on the disposable e2e database.
const DB_CWD = resolve(process.cwd(), "../../packages/db");
function runDb<T = unknown>(ownerEmail: string, body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    import { withStore } from "./src/platform/tenant.ts";
    import { createProduct } from "./src/seller/commerce/catalog.ts";
    import { applyProviderTransition } from "./src/seller/commerce/orders.ts";
    import { createCollection, createPage } from "./src/storefront/content.ts";
    import { saveMenu } from "./src/storefront/menus.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const [u] = await db.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(ownerEmail)}]);
    const { scope } = await sellerContext(db, u.id);
    const out = await (async () => { ${body} })();
    await db.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const orderLink = (orderId: number) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `/o/${orderId}.${exp}.${createHmac("sha256", process.env.ORDER_LINK_SECRET!).update(`order-link:${orderId}.${exp}`).digest("base64url")}`;
};

/** The same page at a common phone width too (desktop and 320 px are the projects). */
async function look(page: Page, info: TestInfo, step: string) {
  await evidence(page, info, step);
  if (info.project.name !== "mobile-320") return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await evidence(page, info, `${step}-390`);
  await page.setViewportSize(size);
}

test("the seller edits the header menu in one save, buyers see it, and a reset returns to the automatic menu", async ({ page }, info) => {
  test.setTimeout(120_000);
  const shop = seedFixtureStore("t170-nav");
  runDb(shop.email, `
    await createCollection(scope, { title: "Kaos", slug: "kaos", description: "", status: "published", productIds: [] });
    await createCollection(scope, { title: "Celana", slug: "celana", description: "", status: "published", productIds: [] });
    await createPage(scope, { title: "Rahasia", slug: "rahasia", body: "x", status: "draft" });
  `);
  await login(page, shop.email);
  await page.goto("/seller/navigation");
  const header = page.getByTestId("menu-header");
  const items = header.getByTestId("menu-item");
  await expect(header).toContainText("Otomatis berisi");
  await expect(items).toHaveCount(2);
  await expect(header.getByRole("button", { name: "Kembalikan ke otomatis" })).toHaveCount(0);

  // Order by keyboard: the button keeps the focus at the end of the list.
  const down = header.getByRole("button", { name: "Turunkan Kaos" });
  if ((await items.first().textContent())!.includes("Kaos")) {
    await down.focus();
    await page.keyboard.press("Enter");
    await expect(down).toBeFocused();
  }
  await expect(items.first()).toContainText("Celana");
  // Kaos goes under Celana, a web address and an unpublished page beside it.
  await header.getByRole("button", { name: "Aksi lain untuk Kaos" }).click();
  await page.getByRole("menuitem", { name: "Jadikan submenu Celana" }).click();
  await expect(header.getByRole("list", { name: "Submenu Celana" })).toContainText("Kaos");
  await header.getByRole("button", { name: "Tambah item" }).click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Tujuan").selectOption("url");
  await panel.getByLabel("Alamat web").fill("https://example.com/blog");
  await panel.getByLabel("Nama di menu").fill("Blog");
  await look(page, info, "t170-nav-panel");
  await panel.getByRole("button", { name: "Tambahkan" }).click();
  await header.getByRole("button", { name: "Tambah item" }).click();
  await panel.getByLabel("Tujuan").selectOption({ label: "Rahasia (belum terbit)" });
  await expect(panel.getByLabel("Nama di menu"), "the name follows the target").toHaveValue("Rahasia");
  await panel.getByRole("button", { name: "Tambahkan" }).click();
  await expect(items.filter({ hasText: "Rahasia" })).toContainText("Tidak tampil");
  await look(page, info, "t170-nav-editor");
  await page.getByRole("button", { name: "Simpan menu", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Menu tersimpan.");
  await expect(header).toContainText("Diatur sendiri.");
  await expect(items).toHaveCount(4);
  await expect(page.getByTestId("menu-footer")).toContainText("Otomatis berisi");

  await page.goto(`/s/${shop.slug}`);
  const nav = await storeMenu(page);
  await expect(nav.getByRole("link", { name: "Blog" })).toBeVisible();
  await expect(nav.getByText("Rahasia")).toHaveCount(0);
  await nav.locator("summary").click();
  await expect(nav.getByRole("link", { name: "Kaos", exact: true })).toBeVisible();

  await page.goto("/seller/navigation");
  await header.getByRole("button", { name: "Kembalikan ke otomatis" }).click();
  await expect(page.getByRole("status")).toContainText("kembali mengikuti");
  await page.goto(`/s/${shop.slug}`);
  await storeMenu(page);
  await expect(nav.locator("summary")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Kaos", exact: true })).toBeVisible();
});

test("staff open both pages with the same rights", async ({ page }) => {
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/navigation");
  await expect(page.getByRole("heading", { level: 1, name: "Navigasi" })).toBeVisible();
  await expect(page.getByTestId("menu-header").getByRole("button", { name: "Tambah item" })).toBeVisible();
  await page.goto("/seller/customers/reviews");
  await expect(page.getByRole("heading", { level: 1, name: "Ulasan" })).toBeVisible();
  await page.getByRole("button", { name: "Lainnya", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /^(Langsung tampilkan ulasan baru|Cek ulasan baru dulu)/ })).toBeVisible();
});

test("the store's own menu: sub-menu by click, keyboard and without scripts, closed by Escape; an unpublished target is not drawn", async ({ page, browser }, info) => {
  const shop = seedFixtureStore("t170-menu");
  runDb(shop.email, `
    const kaos = await createCollection(scope, { title: "Kaos", slug: "kaos", description: "", status: "published", productIds: [] });
    const polos = await createCollection(scope, { title: "Kaos polos", slug: "kaos-polos", description: "", status: "published", productIds: [] });
    const draft = await createPage(scope, { title: "Rahasia", slug: "rahasia", body: "x", status: "draft" });
    await createPage(scope, { title: "Cara pesan", slug: "cara-pesan", body: "x", status: "published" });
    await saveMenu(scope, "header", [
      { label: "Beranda", target: "home" },
      { label: "Kaos", target: "collection", targetId: kaos, children: [{ label: "Polos", target: "collection", targetId: polos }, { label: "Blog", target: "url", url: "https://example.com/blog" }] },
      { label: "Rahasia", target: "page", targetId: draft },
    ]);
  `);
  await page.goto(`/s/${shop.slug}`);
  const nav = await storeMenu(page);
  const opener = nav.locator("summary");
  const sub = nav.getByRole("link", { name: "Polos" });
  await expect(nav.getByRole("link", { name: "Beranda" })).toBeVisible();
  await expect(nav.getByText("Rahasia")).toHaveCount(0);
  await expect(sub).toBeHidden();
  await opener.click();
  await expect(sub).toBeVisible();
  await expect(nav.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "https://example.com/blog");
  await evidence(page, info, "t170-menu-open");
  await page.keyboard.press("Escape");
  await expect(sub).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sub).toBeVisible();
  await sub.click();
  await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}/kategori/kaos-polos$`));
  await expect(nav.getByRole("link", { name: "Polos" })).toBeHidden();
  // The footer was never edited: it still follows the published pages.
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Cara pesan" })).toBeVisible();

  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: page.viewportSize() });
  const plain = await ctx.newPage();
  await plain.goto(new URL(`/s/${shop.slug}`, page.url()).href);
  const plainNav = await storeMenu(plain, activateNoJs);
  await activateNoJs(plainNav.locator("summary"));
  await expect(plainNav.getByRole("link", { name: "Polos" })).toBeVisible();
  await ctx.close();
});

test("a buyer reviews a delivered order; the product page shows it once the seller shows and answers it", async ({ page }, info) => {
  test.setTimeout(120_000);
  const OWNER = "owner-a@bukalaris.local";
  const title = `Kaos Ulasan ${info.project.name} ${Date.now().toString(36)}`;
  const slug = `ulasan-${info.project.name}-${Date.now().toString(36)}`;
  runDb(OWNER, `return createProduct(scope, { title: ${JSON.stringify(title)}, slug: ${JSON.stringify(slug)}, status: "active", variant: { title: "M", price: 50000, stock: 5, weightGrams: 200 } });`);
  const product = `/s/toko-a/produk/${slug}`;

  await page.goto(product);
  await expect(page.getByTestId("rating-link")).toHaveCount(0);
  await expect(page.getByTestId("product-reviews")).toHaveCount(0);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const orderId = Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));

  const link = orderLink(orderId);
  await page.goto(link);
  await expect(page.getByTestId("review-section"), "no review before the parcel arrived").toHaveCount(0);
  runDb(OWNER, `
    await db.$client.unsafe(\`update "order" set status = 'placed' where id = ${orderId}\`);
    await db.$client.unsafe(\`update "order" set status = 'shipped', tracking_number = 'T170-${orderId}' where id = ${orderId}\`);
    await withStore(db, scope.storeId, (tx) => applyProviderTransition(tx, scope.storeId, ${orderId}, "completed", { source: "provider", note: "t170 e2e" }));
  `);

  await page.goto(link);
  const section = page.getByTestId("review-section");
  const words = "Bahannya adem.</script><script>window.__pwned=1</script>";
  await section.getByRole("radio", { name: "4" }).focus();
  await page.keyboard.press("Space");
  await expect(section.getByRole("radio", { name: "4" })).toBeChecked();
  await section.getByLabel(/Ceritamu/).fill(words);
  await evidence(page, info, "t170-review-form");
  // A refusal keeps what was typed (T-235): the length limit of the field is taken away, so the service refuses.
  await section.getByLabel(/Ceritamu/).evaluate((el) => el.removeAttribute("maxlength"));
  await section.getByLabel(/Ceritamu/).fill("a".repeat(1001));
  await section.getByRole("button", { name: "Kirim ulasan" }).click();
  await expect(section.getByRole("alert")).toBeVisible();
  await expect(section.getByLabel(/Ceritamu/)).toHaveValue("a".repeat(1001));
  await expect(section.getByRole("radio", { name: "4" })).toBeChecked();
  await section.getByLabel(/Ceritamu/).fill(words);
  await section.getByRole("button", { name: "Kirim ulasan" }).click();
  await expect(section.getByRole("status")).toHaveText("Ulasanmu tersimpan.");
  await expect(section.getByTestId("review-state")).toContainText("Menunggu persetujuan penjual");
  await expect(section).toContainText("4 dari 5");
  await page.goto(product);
  await expect(page.getByTestId("product-reviews"), "a waiting review is not public").toHaveCount(0);

  await login(page, OWNER);
  await page.goto("/seller/customers/reviews?status=waiting");
  await page.getByLabel("Cari ulasan").fill(title);
  const row = page.getByTestId("review-row");
  await expect(page).toHaveURL(/q=/);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(words);
  await look(page, info, "t170-seller-reviews");
  await row.getByRole("button", { name: /^Tampilkan/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ulasan ditampilkan" })).toBeVisible();
  await page.goto(`/seller/customers/reviews?q=${encodeURIComponent(title)}`);
  await expect(row.getByTestId("review-status")).toHaveText("Tampil");
  await expect(page.getByTestId("review-average")).toContainText("4,0 dari 1 ulasan");
  await row.getByRole("link", { name: /^Balas/ }).click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Balasan toko").fill("Terima kasih, Kak.");
  await look(page, info, "t170-seller-reply");
  await panel.getByRole("button", { name: "Simpan balasan" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toContainText("Terima kasih, Kak.");
  await page.goto(product);
  await expect(page.getByTestId("rating-link")).toContainText("4,0");
  await expect(page.getByTestId("rating-link")).toContainText("(1 ulasan)");
  const review = page.getByTestId("product-review");
  await expect(review).toContainText("Budi S.");
  await expect(review).toContainText(words);
  await expect(review).toContainText("Terima kasih, Kak.");
  await expect(page.getByText("Santoso")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned), "buyer text never runs").toBeUndefined();
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
  expect(ld).toMatchObject({ aggregateRating: { ratingValue: 4, reviewCount: 1 }, review: [{ author: { name: "Budi S." }, reviewBody: words }] });
  await evidence(page, info, "t170-product-reviews");

  await page.goto(link);
  await expect(section).toContainText("Terima kasih, Kak.");
  await expect(section.getByText("Ubah ulasan"), "an answered review is closed").toHaveCount(0);

  // Hiding takes it off the product page; the seller keeps it in the list.
  await page.goto(`/seller/customers/reviews?q=${encodeURIComponent(title)}`);
  await row.getByRole("button", { name: /^Aksi lain/ }).click();
  await page.getByRole("menuitem", { name: "Sembunyikan" }).click();
  await expect(row.getByTestId("review-status")).toHaveText("Disembunyikan");
  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(row.getByTestId("review-status")).toHaveText("Tampil");
  await row.getByRole("button", { name: /^Aksi lain/ }).click();
  await page.getByRole("menuitem", { name: "Sembunyikan" }).click();
  await expect(row.getByTestId("review-status")).toHaveText("Disembunyikan");
  await page.goto(product);
  await expect(page.getByTestId("product-reviews")).toHaveCount(0);
});
