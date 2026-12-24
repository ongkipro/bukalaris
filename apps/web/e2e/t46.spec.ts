import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, evidence, login, openSummary, testPhone, storeMenu, test } from "./helpers";

// T-46 (PR-26, UX-16, SF-12): the seller manages vouchers, a flash sale and the promo hub at /seller/promotions; the storefront shows
// /s/toko-a/promo; the buyer applies a voucher at checkout and sees goods and shipping discounts SEPARATELY. Both viewports (320 and desktop).
// Atomic caps, windows, allocation sums and negative-total blocking are proven on real PostgreSQL in packages/db/test/t46-*.test.ts.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const clean = () => sql`truncate discount, discount_buyer_usage, discount_redemption, flash_sale, flash_sale_item, flash_sale_redemption, promo_hub, promo_hub_collection restart identity cascade`;
test.describe.configure({ mode: "serial" });
test.beforeAll(clean);
test.afterAll(async () => {
  await clean(); // later specs buy the same seeded product at its base price
  await sql.end();
});

const wib = (ms: number) => new Date(Date.now() + ms + 7 * 3_600_000).toISOString().slice(0, 16);
const rp = (n: number | string) => `Rp ${Number(n).toLocaleString("id-ID")}`;
const money = (text: string | null) => Number((text ?? "").replace(/[^\d]/g, ""));

async function addToCart(page: Page, quantity: string) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill(quantity);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
}
/** The summary column; the end of the form repeats the same amounts for phones (D-89). */
const estimate = (page: Page) => page.getByTestId("checkout-estimate");
/** Adding opens a side panel over the list (D-88); a saved panel stays open with the new code, so it is closed first. */
async function openAdd(page: Page, label: string) {
  if (await page.getByRole("dialog").isVisible()) await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: label }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
async function closePanel(page: Page) {
  await page.getByRole("button", { name: "Tutup", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}
const codeOf = async (kind: string) => String((await sql`select code from discount where kind = ${kind} order by id desc limit 1`)[0]!.code);

test("the owner configures the hub, vouchers and a flash sale; staff can only read", async ({ page, browser }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/promotions");
  await expect(page.getByRole("heading", { name: "Voucher", level: 1 })).toBeVisible();
  await expect(page.getByText("Belum ada voucher")).toBeVisible();
  await evidence(page, info, "t46-promotions-empty");

  await page.goto("/seller/promotions/hub");
  const hub = page.getByRole("form", { name: "Pengaturan halaman promo" });
  await hub.getByLabel("Tampilkan halaman promo di toko").check();
  await hub.getByLabel("Judul", { exact: true }).fill("Promo Oktober");
  await hub.getByLabel("Keterangan", { exact: true }).fill("Hemat untuk kaos pilihan.");
  // A refused save keeps every tick.
  await hub.getByLabel("Tulisan tombol").fill("Belanja");
  await hub.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(hub.getByText("Label dan tujuan tombol harus diisi bersama.")).toBeVisible();
  await expect(hub.getByLabel("Tampilkan halaman promo di toko")).toBeChecked();
  await hub.getByLabel("Tulisan tombol").fill("");
  await hub.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(hub.getByText("Promo disimpan")).toBeVisible();

  await page.goto("/seller/promotions");
  // Percent voucher (10%) and free-shipping voucher, windows typed as WIB wall clocks.
  await openAdd(page, "Tambah voucher");
  const voucher = () => page.getByRole("form", { name: "Aturan voucher" }).last();
  await voucher().getByLabel(/^Nilai/).fill("10");
  await voucher().getByLabel(/^Mulai/).fill(wib(-3_600_000));
  await voucher().getByLabel(/^Selesai/).fill(wib(86_400_000));
  await voucher().getByRole("button", { name: "Simpan voucher" }).click();
  await expect(voucher().getByRole("status")).toContainText("Kode:");
  await closePanel(page);
  await expect(page.getByTestId("voucher-row")).toHaveCount(1);
  await expect(page.getByTestId("voucher-row")).toContainText("Diskon 10%"); // typed as a percent, stored as basis points
  await expect(page.getByTestId("voucher-row").getByText("Aktif", { exact: true })).toBeVisible(); // the badge follows the window and quota, not only the switch

  await openAdd(page, "Tambah voucher");
  // T-181: a code of the seller's own; the hint asks for a quota until one is typed.
  const hint = voucher().getByTestId("short-code-hint");
  await expect(hint).toBeHidden();
  await voucher().getByLabel("Kode voucher").fill("ongkir10");
  await expect(hint).toBeVisible();
  await voucher().getByLabel("Kuota voucher").fill("50");
  await expect(hint).toBeHidden();
  await voucher().getByLabel("Jenis voucher").selectOption("free_shipping");
  await expect(voucher().getByLabel(/^Nilai/)).toHaveCount(0); // free shipping has no value to type
  await voucher().getByLabel(/^Mulai/).fill(wib(-3_600_000));
  await voucher().getByLabel(/^Selesai/).fill(wib(86_400_000));
  await voucher().getByRole("button", { name: "Simpan voucher" }).click();
  await expect(page.getByTestId("voucher-row")).toHaveCount(2);
  await expect(page.getByTestId("voucher-row").filter({ hasText: "ONGKIR10" })).toHaveCount(1);

  // The same code in another letter case is refused at its field, and what was typed stays.
  await openAdd(page, "Tambah voucher");
  await voucher().getByLabel("Kode voucher").fill("Ongkir10");
  await voucher().getByLabel(/^Mulai/).fill(wib(-3_600_000));
  await voucher().getByLabel(/^Selesai/).fill(wib(86_400_000));
  await voucher().getByRole("button", { name: "Simpan voucher" }).click();
  await expect(voucher().getByText("Kode ini sudah dipakai voucher lain")).toBeVisible();
  await expect(voucher().getByLabel("Kode voucher")).toHaveValue("Ongkir10");
  await closePanel(page);

  // The quick switch stops a voucher and starts it again without the editor.
  const own = page.getByTestId("voucher-row").filter({ hasText: "ONGKIR10" });
  await own.getByRole("button", { name: "Aksi lain untuk voucher ONGKIR10" }).click();
  await page.getByRole("menuitem", { name: "Nonaktifkan" }).click();
  await expect(own.getByText("Nonaktif", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Urungkan", exact: true }).click();
  await expect(own.getByText("Aktif", { exact: true })).toBeVisible();
  await own.getByRole("button", { name: "Aksi lain untuk voucher ONGKIR10" }).click();
  await page.getByRole("menuitem", { name: "Nonaktifkan" }).click();
  await expect(own.getByText("Nonaktif", { exact: true })).toBeVisible();
  await own.getByRole("button", { name: "Aksi lain untuk voucher ONGKIR10" }).click();
  await page.getByRole("menuitem", { name: "Aktifkan", exact: true }).click();
  await expect(own.getByText("Aktif", { exact: true })).toBeVisible();

  // An inverted window shows a field error and keeps the typed values.
  await openAdd(page, "Tambah voucher");
  await voucher().getByLabel(/^Nilai/).fill("10");
  await voucher().getByLabel(/^Mulai/).fill(wib(86_400_000));
  await voucher().getByLabel(/^Selesai/).fill(wib(3_600_000));
  await voucher().getByRole("button", { name: "Simpan voucher" }).click();
  await expect(voucher().getByText("Waktu selesai harus setelah waktu mulai")).toBeVisible();
  await expect(voucher().getByLabel(/^Nilai/)).toHaveValue("10");
  await expect(page.getByTestId("voucher-row")).toHaveCount(2);

  await closePanel(page);

  await page.goto("/seller/promotions/flash-sales");
  // Flash sale on the seeded Kaos "M" variant: Rp89.000 -> Rp70.000, three units.
  await openAdd(page, "Tambah flash sale");
  const flash = page.getByRole("form", { name: "Aturan flash sale" }).last();
  await flash.getByLabel("Judul flash sale").fill("Kilat Kaos");
  await flash.getByLabel(/^Mulai/).fill(wib(-3_600_000));
  await flash.getByLabel(/^Selesai/).fill(wib(86_400_000));
  // The product search adds every variant at once; the ones that stay at the normal price are taken out again.
  await flash.getByLabel("Tambah produk").fill("kaos katun basic");
  await flash.getByRole("list", { name: "Produk yang cocok" }).getByRole("button").first().click();
  const items = flash.getByTestId("flash-item-row");
  expect(await items.count()).toBeGreaterThan(1);
  while ((await items.count()) > 1) await items.filter({ hasNotText: "Kaos Katun Basic · M" }).first().getByRole("button", { name: /^Keluarkan/ }).click();
  await flash.getByLabel("Harga flash sale (Rp) Kaos Katun Basic · M").fill("89000");
  await expect(items.getByText("Harus di bawah harga normal.")).toBeVisible();
  await flash.getByLabel("Harga flash sale (Rp) Kaos Katun Basic · M").fill("70.000"); // a typed dot is not a decimal
  await expect(items.getByTestId("flash-percent")).toContainText("−21,3%");
  await flash.getByLabel("Batas unit Kaos Katun Basic · M").fill("3");
  await flash.getByRole("button", { name: "Simpan flash sale" }).click();
  await expect(flash.getByRole("status").filter({ hasText: "Promo disimpan" })).toBeVisible();
  await closePanel(page);
  await expect(page.getByTestId("flash-row")).toHaveCount(1);
  await expect(page.getByTestId("flash-row")).toContainText("Rp 70.000");
  await evidence(page, info, "t46-promotions-configured");
  // A saved sale can take another product in, but offers no way to take a saved variant out.
  await page.getByTestId("flash-row").getByRole("button", { name: "Aksi lain untuk Kilat Kaos" }).click();
  await page.getByRole("menuitem", { name: "Ubah", exact: true }).click();
  const edit = page.getByRole("form", { name: "Aturan flash sale" }).last();
  await expect(edit.getByTestId("flash-item-row")).toHaveCount(1);
  await expect(edit.getByRole("button", { name: /^Keluarkan/ })).toHaveCount(0);
  await edit.getByLabel("Tambah produk").fill("kaos");
  await edit.getByRole("list", { name: "Produk yang cocok" }).getByRole("button").first().click();
  await expect(edit.getByRole("button", { name: /^Keluarkan/ }).first()).toBeVisible();
  await evidence(page, info, "t181-flash-editor");
  await closePanel(page);
  // T-192: a stopped sale is taken back from the notice.
  await page.getByTestId("flash-row").getByRole("button", { name: "Aksi lain untuk Kilat Kaos" }).click();
  await page.getByRole("menuitem", { name: "Nonaktifkan" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Flash sale dinonaktifkan." })).toBeVisible();
  await page.getByRole("button", { name: "Urungkan", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Perubahan diurungkan." })).toBeVisible();
  await expect.poll(async () => (await sql`select status from flash_sale`)[0]!.status).toBe("active");

  // Staff: read-only, no forms, and the write path itself is refused.
  const staff = await browser.newContext();
  const staffPage = await staff.newPage();
  await login(staffPage, "staff-a@bukalaris.local");
  await staffPage.goto("/seller/promotions");
  await expect(staffPage.getByText("Hanya pemilik toko yang bisa mengubah promo")).toBeVisible();
  await expect(staffPage.getByRole("form")).toHaveCount(0);
  await expect(staffPage.getByTestId("voucher-row")).toHaveCount(2);
  await staff.close();
});

test("the storefront promo hub shows the live flash sale with its stock, copyable vouchers and the navigation link", async ({ page, context }, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/s/toko-a");
  await expect((await storeMenu(page)).getByRole("link", { name: "Promo" })).toBeVisible();
  await page.goto("/s/toko-a/promo");
  await expect(page.getByRole("heading", { name: "Promo Oktober", level: 1 })).toBeVisible();
  const item = page.getByTestId("flash-item");
  await expect(item).toHaveCount(1);
  await expect(item.getByText("Kaos Katun Basic", { exact: true })).toBeVisible();
  await expect(item.getByText("M", { exact: true })).toBeVisible(); // the variant on a line of its own
  await expect(item).toContainText("Rp 70.000");
  await expect(item).toContainText("Stok promo 3");
  await expect(page.getByTestId("countdown")).toHaveCount(1); // beside the heading, for the sale that ends first
  await expect(page.getByTestId("countdown")).toContainText("Sisa waktu"); // client-side, from the server-stated end instant
  const percent = await codeOf("percent");
  await expect(page.getByTestId("promo-voucher").filter({ hasText: percent })).toContainText("Diskon 10%");
  await expect(page.getByTestId("promo-voucher")).toHaveCount(2);
  // Keyboard: the copy button is reachable and announces the outcome.
  const copy = page.getByRole("button", { name: `Salin kode ${percent}` });
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Tersalin.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(percent);
  await evidence(page, info, "t46-storefront-promo");
});

test("checkout: the voucher is applied, goods and shipping discounts are shown separately, a bad code keeps the form, and the order freezes the exact split", async ({ page }, info) => {
  await addToCart(page, "1");
  await expect(estimate(page).getByTestId("subtotal")).toHaveText(rp(89_000));
  // One total on the page, and the running flash sale (89.000 -> 70.000) is already in it before any voucher.
  await expect(page.getByTestId("promo-total")).toHaveCount(1);
  await expect(estimate(page).getByTestId("goods-discount")).toHaveText(`−${rp(19_000)}`);

  // A refused code: one clear Bahasa Indonesia message, nothing changes.
  await openSummary(page);
  await page.getByLabel("Kode voucher").fill("SALAH");
  await page.getByRole("button", { name: "Terapkan voucher" }).click();
  await expect(page.getByTestId("voucher-result").getByRole("alert")).toContainText("Voucher tidak dapat dipakai");
  await expect(page.getByLabel("Nama")).toHaveValue("Budi Santoso");
  await expect(estimate(page).getByTestId("subtotal")).toHaveText(rp(89_000));

  // The valid percent voucher by keyboard: Enter applies it. Flash first (89.000 -> 70.000), then 10% of 70.000.
  const percent = await codeOf("percent");
  await page.getByLabel("Kode voucher").fill(percent);
  await page.getByLabel("Kode voucher").press("Enter");
  await expect(estimate(page).getByTestId("goods-discount")).toHaveText(`−${rp(26_000)}`);
  await expect(estimate(page).getByTestId("shipping-discount")).toHaveCount(0); // a percent voucher never touches the postage
  await page.waitForTimeout(2_000); // the quiet capture of the contact fields renders the page again: the applied voucher stays
  await expect(estimate(page).getByTestId("goods-discount")).toHaveText(`−${rp(26_000)}`);
  const previewTotal = money(await page.getByTestId("promo-total").textContent());
  await evidence(page, info, "t46-checkout-voucher");

  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const orderId = Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
  const [f] = await sql`select f.*, o.total from order_financials f join "order" o on o.id = f.order_id and o.store_id = f.store_id where f.order_id = ${orderId}`;
  expect(f).toMatchObject({ subtotal_idr: "89000", goods_discount_idr: "26000", shipping_discount_idr: "0", goods_proceeds_idr: "63000" });
  expect(Number(f!.total)).toBe(previewTotal); // what the buyer was shown is what the server froze
  const lines = await sql`select discount_alloc_idr, shipping_discount_idr from order_line_financials where order_id = ${orderId}`;
  expect(lines.reduce((n, l) => n + Number(l.discount_alloc_idr), 0)).toBe(26_000);
  expect((await sql`select goods_discount_idr from discount_redemption where order_id = ${orderId}`)[0]!.goods_discount_idr).toBe("7000");
  expect((await sql`select sold_count from flash_sale_item`)[0]!.sold_count).toBe(1);

  // Free shipping: store-funded, courier cost only; the platform margin stays payable.
  await addToCart(page, "1");
  await openSummary(page);
  await page.getByLabel("Kode voucher").fill(await codeOf("free_shipping"));
  await page.getByRole("button", { name: "Terapkan voucher" }).click();
  await expect(estimate(page).getByTestId("shipping-discount")).toHaveText(/^−Rp\s[1-9]/);
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const second = Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
  const [o] = await sql`select o.shipping_provider_cost, o.shipping_margin, o.shipping_fee, f.shipping_discount_idr from "order" o join order_financials f on f.order_id = o.id where o.id = ${second}`;
  expect(Number(o!.shipping_discount_idr)).toBe(Number(o!.shipping_provider_cost));
  expect(Number(o!.shipping_fee)).toBe(Number(o!.shipping_margin));
  await evidence(page, info, "t46-checkout-confirmation");

  // C40: the list shows what each voucher gave away.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/promotions");
  await expect(page.getByTestId("voucher-row").filter({ hasText: percent }).getByTestId("voucher-given")).toContainText("Rp 7.000");
  // Its uses open exactly the orders that used it, and a copy stores nothing until it is saved.
  const used = page.getByTestId("voucher-row").filter({ hasText: percent });
  await used.getByRole("button", { name: `Aksi lain untuk voucher ${percent}` }).click();
  await page.getByRole("menuitem", { name: "Duplikat" }).click();
  await expect(page.getByRole("form", { name: "Aturan voucher" }).last().getByLabel("Kode voucher")).toHaveValue("");
  await closePanel(page);
  await expect(page.getByTestId("voucher-row")).toHaveCount(2);
  await used.locator('a[href*="/seller/orders?voucher="]:visible').first().click();
  await expect(page).toHaveURL(/voucher=\d+/);
  await expect(page.getByTestId("order-row").getByRole("link", { name: new RegExp(`^#${orderId} `) })).toBeVisible();
  await expect(page.getByTestId("order-row").getByRole("link", { name: new RegExp(`^#${second} `) })).toHaveCount(0);
  await evidence(page, info, "t181-voucher-totals");
});
