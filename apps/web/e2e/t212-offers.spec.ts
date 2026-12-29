import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { evidence, login, openSummary, seedFixtureStore, test } from "./helpers";

// T-212 and T-213: the price a buyer is shown is the price of the order. A landing page names the running flash price and plays a video only after a tap;
// the quantity price set in the variant panel shows on the product page, in the cart and at checkout. The rules are tested in packages/db/test.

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
let ids = { product: 0, bulk: 0 };
test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  store = seedFixtureStore("t212");
  ids = asOwner(store, `
    const { addVariant, createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { createLandingPageFromProduct, getLandingPage, saveDraft, publishLandingPage, newBlock } = await import("./src/storefront/landing.ts");
    const { saveFlashSale } = await import("./src/promotions/manage.ts");
    const product = await createProduct(scope, { title: "Kemeja Linen", slug: "kemeja-linen", status: "active", variant: { title: "M", price: 150000, stock: 20, weightGrams: 300 } });
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1", [product]);
    await addVariant(scope, product, { title: "L", price: 150000, stock: 20, weightGrams: 300, bulkMinQuantity: "4", bulkPrice: "120000" });
    await saveFlashSale(scope, { title: "Kilat", startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() + 7200000), items: [{ variantId: Number(v.id), salePriceIdr: 99000, stockCap: 5 }] });
    const page = await createLandingPageFromProduct(scope, product);
    const now = await getLandingPage(scope, page);
    const doc = now.draft.document;
    const revision = await saveDraft(scope, page, now.draftRevisionId, { ...doc, blocks: [doc.blocks[0], { ...newBlock("video"), videoId: "https://youtu.be/aqz-KE-bpKQ", title: "Cara pakai" }, ...doc.blocks.slice(1)] });
    await publishLandingPage(scope, page, revision);
    const bulk = await createProduct(scope, { title: "Kaos Grosir", slug: "kaos-grosir", status: "active", variant: { title: "Default", price: 100000, stock: 50, weightGrams: 200 } });
    return { product, bulk };
  `);
});

const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

test("a landing page shows the flash price and the quantity price, and asks YouTube for nothing before the tap", async ({ page }, info) => {
  const youtube: string[] = [];
  const violations: string[] = [];
  page.on("console", (m) => { if (/content security policy/i.test(m.text())) violations.push(m.text()); });
  await page.route(/youtube/, (r) => { youtube.push(r.request().url()); return r.fulfill({ contentType: "text/html", body: "<title>video</title>" }); });
  await page.goto(`/s/${store.slug}/lp/kemeja-linen`);
  const order = page.locator("#order");
  await expect(page.getByTestId("lp-flash")).toContainText("Flash sale");
  await expect(page.getByTestId("lp-flash").getByRole("timer")).toBeVisible();
  const m = order.locator("label", { hasText: "sisa 5 dengan harga ini" });
  await expect(m).toContainText("Rp 99.000");
  await expect(m.locator("s")).toContainText("Rp 150.000");
  await expect(order.getByTestId("lp-bulk")).toHaveText("Beli 4 pcs atau lebih, Rp 120.000/pcs");
  await fits(page);
  await evidence(page, info, "t212-landing-flash");

  expect(youtube).toEqual([]);
  const video = page.getByTestId("lp-video");
  // Pictures and covers run to both edges of the page's column (T-217).
  const edges = (sel: string) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
  expect(await edges("[data-testid=lp-video]")).toEqual(await edges("#lp-main"));
  await expect(video.locator("iframe")).toHaveCount(0);
  await video.getByRole("link", { name: "Putar video: Cara pakai" }).click();
  await expect(video.locator("iframe")).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ\?/);
  await expect.poll(() => youtube.length).toBeGreaterThan(0);
  expect(violations).toEqual([]);

  // Four of L: the checkout charges the price the page named.
  await order.getByRole("radio", { name: /^L/ }).check();
  await order.getByRole("spinbutton", { name: "Jumlah" }).fill("4");
  await order.getByRole("button", { name: "Lanjut ke checkout" }).click();
  await expect(page).toHaveURL(/\/checkout\?store=/);
  await openSummary(page);
  await expect(page.getByText("Rp 480.000").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("harga grosir Rp 120.000/pcs").filter({ visible: true }).first()).toBeVisible();
  await evidence(page, info, "t213-checkout");
});

test("the seller adds the video block and sets a quantity price; the shop and the cart follow", async ({ page }, info) => {
  await login(page, store.email);
  // --- Video block: another address is refused in place, a link is kept as its id.
  await page.goto("/seller/landing-pages");
  await page.getByRole("link", { name: "Kemeja Linen", exact: true }).first().click();
  await page.getByTestId("block-video").first().getByRole("link", { name: /^Ubah blok/ }).click();
  const block = page.getByRole("dialog");
  await block.getByLabel("Link YouTube").fill("https://vimeo.com/1");
  await block.getByRole("button", { name: /Simpan blok/ }).click();
  await expect(page.locator("p[role=alert]").first()).toContainText("YouTube");
  if (!(await block.isVisible())) await page.getByTestId("block-video").first().getByRole("link", { name: /^Ubah blok/ }).click();
  await block.getByLabel("Link YouTube").fill("https://www.youtube.com/shorts/aqz-KE-bpKQ");
  await evidence(page, info, "t212-video-block");
  await block.getByRole("button", { name: /Simpan blok/ }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");

  // --- Quantity price.
  await page.goto(`/seller/products/${ids.bulk}`);
  const open = () => page.getByRole("link", { name: "Ubah varian Default" }).click();
  await open();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Mulai beli (pcs)").fill("3");
  await panel.getByRole("button", { name: "Simpan varian" }).click();
  await expect(page.locator("p[role=alert]").first()).toContainText("dua-duanya");
  await page.goto(`/seller/products/${ids.bulk}`);
  await open();
  await panel.getByLabel("Mulai beli (pcs)").fill("3");
  await panel.getByLabel("Harga grosir per pcs (Rp)").fill("80000");
  await fits(page);
  await evidence(page, info, "t213-variant-panel");
  await panel.getByRole("button", { name: "Simpan varian" }).click();
  await expect(page.getByTestId("variant-bulk")).toHaveText("Grosir 3+ pcs: Rp 80.000/pcs");
  await evidence(page, info, "t213-variant-row");

  // --- Product page and cart, two pieces and then three.
  await page.goto(`/s/${store.slug}/products/kaos-grosir`);
  await expect(page.getByTestId("bulk-price")).toHaveText("Beli 3 pcs atau lebih, Rp 80.000/pcs");
  await evidence(page, info, "t213-product");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("2");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByTestId("bulk-next")).toHaveText("Beli 3 pcs atau lebih jadi Rp 80.000/pcs");
  await expect(page.getByText("Rp 200.000").first()).toBeVisible();
  await evidence(page, info, "t213-cart-before");
  await page.getByRole("button", { name: /^Tambah jumlah/ }).first().click();
  await expect(page.getByTestId("bulk-applied")).toHaveText("Harga grosir");
  await expect(page.getByText("Rp 240.000").first()).toBeVisible();
  await expect(page.getByTestId("bulk-next")).toHaveCount(0);
  await fits(page);
  await evidence(page, info, "t213-cart");
});
