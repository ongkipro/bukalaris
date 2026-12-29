import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { activateNoJs, evidence, seedFixtureStore, test } from "./helpers";

// What a buyer can know and do before checkout: free shipping in cart and promo page and the payment note (C10; "Bisa COD" on a store with its own
// courier account is in t105.spec.ts), a WhatsApp question that names the product and "Bagikan" (C11), specifications (C37), and the price and stock
// filter of a collection and a search (C39). The rules themselves are tested in packages/db/test/storefront-offers.test.ts.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
/** Runs `body` as the owner of the fixture store, through the seller services. */
function asOwner<T>(store: { slug: string; email: string }, body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(store.email)}]);
    const { scope } = await sellerContext(app, u.id);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

let store: ReturnType<typeof seedFixtureStore> = { email: "", slug: "", name: "" };
let home = "";
const N = 30;
const hub = (freeShipEnabled: boolean) =>
  asOwner(store, `
    const { savePromoHub } = await import("./src/promotions/manage.ts");
    await savePromoHub(scope, { enabled: true, title: "Promo uji", subtitle: "", bannerMediaId: null, bannerCtaLabel: "", bannerCtaHref: "", freeShipEnabled: ${freeShipEnabled}, freeShipThresholdIdr: 250000, percentRounding: "floor", featuredCollectionIds: [] });
  `);
test.beforeAll(() => {
  store = seedFixtureStore("offers");
  home = `/s/${store.slug}`;
  // Barang 01..30 cost 10.000..300.000; 05 is sold out, and 30 is on a flash sale for 15.000.
  asOwner(store, `
    const { addVariant, createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { updateProductFeedAttributes } = await import("./src/seller/commerce/taxonomy.ts");
    const { createCollection, updateStoreProfile } = await import("./src/storefront/content.ts");
    const { saveFlashSale } = await import("./src/promotions/manage.ts");
    const ids = [];
    for (let i = 1; i <= ${N}; i++) ids.push(await createProduct(scope, { title: "Barang " + String(i).padStart(2, "0"), status: "active", variant: { title: "U", price: i * 10000, stock: i === 5 ? 0 : 20, weightGrams: 100 } }));
    await createCollection(scope, { title: "Semua", slug: "semua", status: "published", productIds: ids });
    await createCollection(scope, { title: "Sedikit", slug: "sedikit", status: "published", productIds: ids.slice(0, 3) });
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1", [ids[${N - 1}]]);
    await saveFlashSale(scope, { title: "Kilat", startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() + 86400000), items: [{ variantId: Number(v.id), salePriceIdr: 15000, stockCap: null }] });
    const tee = await createProduct(scope, { title: "Kaos Uji", slug: "kaos-uji", status: "active", variant: { title: "M", price: 70000, stock: 20, weightGrams: 250, color: "Hitam", size: "M" } });
    await addVariant(scope, tee, { title: "L", price: 70000, stock: 20, weightGrams: 1200, color: "Hitam", size: "L" });
    await updateProductFeedAttributes(scope, tee, { brand: "Kapas", gender: "unisex" });
    await updateStoreProfile(scope, { name: ${JSON.stringify(store.name)}, description: "", whatsapp: "081234567890", publicAddress: "", publicCity: "", publicEmail: "", instagram: "", tiktok: "" });
  `);
  hub(true);
});

const names = (page: Page) => page.getByTestId("product-grid").locator("h3").allTextContents();
const filter = (page: Page) => page.getByTestId("product-filter");
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("free shipping is said on the promo page and counted down in the cart, and goes away with the rule", async ({ page }, info) => {
  await page.goto(`${home}/promo`);
  await expect(page.getByTestId("free-shipping")).toHaveText(/^Gratis ongkir mulai belanja Rp\s250\.000 setelah diskon, selama ongkirnya tidak melebihi nilai barang\.$/);
  await page.goto(`${home}/products/kaos-uji`);
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("3");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByTestId("free-shipping")).toHaveText(/^Kurang Rp\s40\.000 lagi untuk gratis ongkir\.$/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await evidence(page, info, "offers-cart-free-shipping");
  await page.getByRole("spinbutton", { name: "Jumlah Kaos Uji" }).fill("4");
  await page.getByRole("spinbutton", { name: "Jumlah Kaos Uji" }).press("Enter");
  await expect(page.getByTestId("free-shipping")).toHaveText("Belanja ini gratis ongkir, selama ongkirnya tidak melebihi nilai barang.");
  hub(false);
  try {
    await page.reload();
    await expect(page.getByTestId("cart-subtotal")).toBeVisible();
    await expect(page.getByTestId("free-shipping")).toHaveCount(0);
    await page.goto(`${home}/promo`);
    await expect(page.getByTestId("free-shipping")).toHaveCount(0);
  } finally {
    hub(true);
  }
});

test("the product page: specifications, a question that names the product, one way to share, and no COD promise without a ready courier account", async ({ page }, info) => {
  // A browser without a share sheet copies the address.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true });
    Object.defineProperty(Navigator.prototype, "clipboard", { value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) }, configurable: true });
  });
  await page.goto(`${home}/products/kaos-uji`);
  await expect(page.getByTestId("payment-note")).toHaveCount(0);
  const specs = page.getByTestId("product-specs");
  await expect(specs.locator("dt")).toHaveText(["Merek", "Warna", "Ukuran", "Gender", "Berat"]);
  await expect(specs.locator("dd")).toHaveText(["Kapas", "Hitam", "M, L", "Unisex", "250 g – 1,2 kg"]);
  const url = `${new URL(page.url()).origin}${home}/products/kaos-uji`;
  const main = page.getByRole("main");
  await expect(main.locator('a[href*="wa.me"]')).toHaveCount(1);
  const text = new URL((await main.getByRole("link", { name: "Tanya penjual" }).getAttribute("href"))!).searchParams.get("text")!;
  expect(text).toBe(`Halo ${store.name}, saya mau tanya Kaos Uji\n${url}`);
  await main.getByRole("button", { name: "Salin tautan" }).click();
  await expect(main.getByText("Tautan tersalin.")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(url);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await evidence(page, info, "offers-product");
});

test("the product page hands its title and address to the phone's share sheet", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "share", { value: async (d: ShareData) => void ((window as unknown as { shared: ShareData }).shared = d), configurable: true });
  });
  await page.goto(`${home}/products/kaos-uji`);
  await page.getByRole("button", { name: "Bagikan" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: ShareData }).shared)).toEqual({ title: "Kaos Uji", url: page.url() });
});

test("a collection is narrowed by the price shown now and by stock; load more keeps it, and each choice can be taken away", async ({ page }, info) => {
  await page.goto(`${home}/collections/semua`);
  await filter(page).getByText("Filter", { exact: true }).click();
  await page.getByLabel("Harga tertinggi").fill("50.000");
  await page.getByLabel("Hanya yang tersedia").check();
  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect(page).toHaveURL(/maks=50\.000&tersedia=1$/);
  expect(await names(page)).toEqual(["Barang 01", "Barang 02", "Barang 03", "Barang 04", "Barang 30"]); // 05 is sold out, 30 costs 15.000 now
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await evidence(page, info, "offers-filter");
  await filter(page).getByRole("link", { name: "Hapus filter Yang tersedia" }).click();
  await expect(page).toHaveURL(/\/collections\/semua\?maks=50000$/);
  await expect(page.getByTestId("product-grid").getByRole("listitem")).toHaveCount(6);

  await page.goto(`${home}/collections/semua?min=20000`);
  await expect(page.getByTestId("product-grid").getByRole("listitem")).toHaveCount(24);
  await page.getByRole("link", { name: "Muat lagi" }).click();
  await expect(page).toHaveURL(/min=20000&tampil=48$/);
  await expect(page.getByTestId("product-grid").getByRole("listitem")).toHaveCount(28); // not 01, nor 30 at its sale price

  await page.goto(`${home}/collections/semua?min=900000`);
  await expect(page.getByText("Tidak ada produk yang cocok dengan filter.")).toBeVisible();
  await page.getByRole("link", { name: "Hapus filter", exact: true }).click();
  await expect(page).toHaveURL(/\/collections\/semua$/);
  await page.goto(`${home}/collections/semua?min=abc&maks=-1`); // no amounts: not a filter
  await expect(page.getByTestId("product-grid").getByRole("listitem")).toHaveCount(24);
  await expect(filter(page).getByRole("link")).toHaveCount(0);
  await page.goto(`${home}/collections/sedikit`);
  await expect(page.getByTestId("product-grid").getByRole("listitem")).toHaveCount(3);
  await expect(filter(page)).toHaveCount(0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the filter of a search is a plain form, the next page stays inside it, and the WhatsApp question works", async ({ page }) => {
    await page.goto(`${home}/search?q=barang&sort=price_desc`);
    await activateNoJs(filter(page).locator("summary"));
    await page.getByLabel("Harga terendah").fill("290000");
    await activateNoJs(page.getByRole("button", { name: "Terapkan" }));
    await expect(page).toHaveURL(/q=barang&sort=price_desc&min=290000&maks=$/);
    expect(await names(page)).toEqual(["Barang 29"]);
    await page.goto(`${home}/collections/semua?min=20000`);
    await activateNoJs(page.getByRole("link", { name: "Muat lagi" }));
    await expect(page).toHaveURL(/min=20000&cursor=/);
    expect(await names(page)).toEqual(["Barang 26", "Barang 27", "Barang 28", "Barang 29"]);
    await page.goto(`${home}/products/kaos-uji`);
    await expect(page.getByRole("main").getByRole("link", { name: "Tanya penjual" })).toHaveAttribute("href", /Kaos%20Uji/);
    await expect(page.getByRole("button", { name: /Bagikan|Salin tautan/ })).toBeHidden();
  });
});

test("the variants carry no price; the price and the flash sale above follow the chosen one", async ({ page, browser }, info) => {
  const slug = `sepatu-${info.project.name}-${info.retry}`;
  asOwner(store, `
    const { addVariant, createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { saveFlashSale } = await import("./src/promotions/manage.ts");
    const id = await createProduct(scope, { title: "Sepatu Uji", slug: "${slug}", status: "active", variant: { title: "Nomor 42", price: 90000, stock: 20, weightGrams: 250 } });
    await addVariant(scope, id, { title: "Nomor 40", price: 80000, stock: 20, weightGrams: 250 });
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1 and price = 80000", [id]);
    await saveFlashSale(scope, { title: "Kilat sepatu", startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() + 86400000), items: [{ variantId: Number(v.id), salePriceIdr: 60000, stockCap: null }] });
  `);
  await page.goto(`${home}/products/${slug}`);
  const price = page.getByTestId("price");
  const variants = page.getByRole("group", { name: "Varian" });
  await expect(variants.getByText(/Rp/).filter({ visible: true })).toHaveCount(0);
  await expect(variants.getByRole("radio", { name: "Nomor 40" })).toBeChecked(); // the cheapest, whose price the card names
  await expect(price).toContainText(/^Rp\s60\.000/);
  await expect(price).toContainText(/Harga normal Rp\s80\.000/);
  await expect(page.getByTestId("flash-note")).toBeVisible();
  await variants.getByRole("radio", { name: "Nomor 42" }).check();
  await expect(price).toHaveText(/^Rp\s90\.000$/);
  await expect(page.getByTestId("flash-note")).toHaveCount(0);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByTestId("cart-subtotal")).toHaveText(/^Rp\s90\.000$/);

  // Without JavaScript the price above cannot follow, so each variant names its own.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const still = await plain.newPage();
  await still.goto(`${home}/products/${slug}`);
  await expect(still.getByRole("group", { name: "Varian" }).getByText(/^Rp/).filter({ visible: true })).toHaveText([/90\.000/, /60\.000/]);
  await plain.close();
});
