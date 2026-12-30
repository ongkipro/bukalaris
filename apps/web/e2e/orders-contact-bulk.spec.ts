import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { answerDialog, chooseDestination, chooseFilter, headerMenu, inFilters, login, shipByHand, test, testPhone, evidence } from "./helpers";

// The daily COD work: the buyer confirms by WhatsApp, the seller chats, sends the status link, confirms several orders at once and finds them again.

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const STORE_PHONE = "6281200001111";
let before: string | null = null;
test.beforeAll(async () => {
  const [store] = await sql<{ whatsapp: string | null }[]>`select whatsapp from store where slug = 'toko-a'`;
  before = store!.whatsapp;
  await sql`update store set whatsapp = ${STORE_PHONE} where slug = 'toko-a'`;
});
test.afterAll(async () => {
  await sql`update store set whatsapp = ${before} where slug = 'toko-a'`;
  await sql`delete from page where slug = 'kebijakan-pengembalian' and store_id = (select id from store where slug = 'toko-a')`;
  await sql.end();
});

async function buyCod(page: Page, name: string, phone = testPhone()) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Nomor HP").fill(phone);
  await page.getByLabel("Alamat lengkap").fill("Jl. Sabang No. 8 RT 03 RW 04, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}
const chatOf = async (page: Page, testId: string) => {
  const href = new URL((await page.getByTestId(testId).getAttribute("href"))!);
  return { to: href.origin + href.pathname, text: href.searchParams.get("text") ?? "" };
};
const row = (page: Page, id: number) => page.getByTestId("order-row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${id} `) }) });

test("the buyer confirms by WhatsApp, the seller answers and sends the status link, and a sent parcel has a way to complain", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const phone = testPhone();
  const id = await buyCod(page, "Rina Tautan", phone);
  await expect(page.getByTestId("order-contact")).toHaveText("Konfirmasi lewat WhatsApp");
  const confirm = await chatOf(page, "order-contact");
  expect(confirm.to).toBe(`https://wa.me/${STORE_PHONE}`);
  expect(confirm.text).toMatch(new RegExp(`saya konfirmasi pesanan #${id}, total Rp [\\d.]+ bayar di tempat \\(COD\\)\\.$`));
  expect(confirm.text).not.toContain("Rina");
  await evidence(page, info, "contact-buyer-confirm");

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto(`/seller/orders/${id}`);
  const chat = await chatOf(page, "buyer-whatsapp");
  expect(chat.to).toBe(`https://wa.me/62${phone.slice(1)}`);
  expect(chat.text).toContain("Halo Rina, kami dari Toko Ayu");
  expect(chat.text).toContain(`pesanan #${id}`);
  expect(chat.text).toContain("Total COD Rp");
  await expect(page.getByTestId("order-customer")).toHaveAttribute("href", `/seller/customers/${id}`);
  await expect(page.getByTestId("send-status-link")).toHaveCount(0); // made on request only
  await page.getByRole("button", { name: "Buat tautan status" }).click();
  const sent = (await chatOf(page, "send-status-link")).text;
  const status = /https?:\/\/\S+\/o\/\S+$/.exec(sent)![0];
  await expect(page.getByRole("button", { name: "Salin tautan status" })).toBeVisible();
  await evidence(page, info, "contact-seller-order");

  // On another device, without the order cookie.
  const phoneBrowser = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: { width: 320, height: 720 } });
  const buyer = await phoneBrowser.newPage();
  const path = new URL(status).pathname;
  await buyer.goto(path);
  await expect(buyer.getByTestId("order-id")).toHaveText(`#${id}`);
  await expect(buyer.getByTestId("order-contact")).toHaveText("Konfirmasi lewat WhatsApp");

  if ((page.viewportSize()?.width ?? 0) < 640) {
    // On a phone the call, the chat and the next step stand together within reach.
    const bar = page.getByTestId("order-step-bar");
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole("link", { name: "Telepon pembeli" })).toHaveAttribute("href", `tel:${phone}`);
    await expect(bar.getByRole("link", { name: "WhatsApp pembeli" })).toHaveAttribute("href", /^https:\/\/wa\.me\//);
    await evidence(page, info, "t192-order-step-bar");
  }
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await buyer.reload();
  await expect(buyer.getByTestId("order-contact")).toHaveText("Hubungi penjual lewat WhatsApp");
  await expect(buyer.getByTestId("return-policy")).toHaveCount(0);

  await page.getByRole("button", { name: "Proses pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Diproses");
  await shipByHand(page, "RESI-CHAT-1");
  await expect(page.getByTestId("order-status")).toHaveText("Dikirim");
  await expect(page.getByTestId("order-step-bar")).toHaveCount(0); // no next step, no bar
  await page.getByRole("button", { name: "Buat tautan status" }).click(); // the earlier one told the earlier status
  expect((await chatOf(page, "send-status-link")).text).toContain("RESI-CHAT-1.");
  await buyer.reload();
  await expect(buyer.getByTestId("order-contact")).toHaveText("Hubungi penjual lewat WhatsApp"); // a complaint only once the goods are there
  expect((await chatOf(buyer, "order-contact")).text).toContain(`saya mau tanya pesanan #${id}.`);
  await expect(buyer.getByTestId("return-policy")).toHaveCount(0); // not published
  await sql`insert into page (store_id, title, slug, body, status, published_title, published_body, published_at)
    select id, 'Kebijakan pengembalian', 'kebijakan-pengembalian', 'Aturan toko.', 'published', 'Kebijakan pengembalian', 'Aturan toko.', now() from store where slug = 'toko-a'
    on conflict (store_id, slug) do update set status = 'published', published_title = excluded.published_title, published_body = excluded.published_body, published_at = now()`;
  await buyer.reload();
  await evidence(buyer, info, "contact-buyer-problem");
  await buyer.getByTestId("return-policy").click();
  await expect(buyer.getByRole("heading", { name: "Kebijakan pengembalian" })).toBeVisible();
  await phoneBrowser.close();

  // The same link in the menus of the lists.
  await page.goto("/seller/customers");
  await page.getByRole("button", { name: "Aksi lain untuk Rina Tautan" }).first().click();
  await expect(page.getByRole("menuitem", { name: "WhatsApp" })).toHaveAttribute("href", `https://wa.me/62${phone.slice(1)}`);
});

test("several orders are confirmed together, a refused one is named, and a mixed choice has a button with its own count per step", async ({ page }, info) => {
  test.setTimeout(120_000);
  const ids = [await buyCod(page, "Bareng Satu"), await buyCod(page, "Bareng Dua"), await buyCod(page, "Bareng Tiga")] as const;
  const [first, second, placed] = ids;
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders?q=Bareng");
  await row(page, placed).getByRole("button", { name: `Konfirmasi pesanan #${placed}` }).click();
  await expect(page.getByRole("status")).toHaveText(`Pesanan #${placed} dikonfirmasi.`);

  const bar = page.getByTestId("bulk-bar");
  const tick = (id: number) => page.getByLabel(`Pilih pesanan #${id}`, { exact: true });
  await tick(first).check();
  await tick(placed).check();
  await expect(bar).toContainText("2 dipilih");
  for (const name of ["Konfirmasi (1)", "Proses (1)", "Booking (1)"]) await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await tick(placed).uncheck();
  await tick(second).check();
  await expect(bar.getByRole("button", { name: "Booking" })).toHaveCount(0); // nothing to book before the confirmation
  await evidence(page, info, "bulk-step-bar");
  await bar.getByRole("button", { name: "Konfirmasi" }).click();
  // Meanwhile somebody else rejects one of them.
  const other = await page.context().newPage();
  await other.goto(`/seller/orders/${second}`);
  await headerMenu(other, "Tolak pesanan");
  await answerDialog(other, "Alasan penolakan", "Nomor tidak aktif");
  await expect(other.getByTestId("order-status")).toHaveText("Dibatalkan");
  await other.close();
  await page.getByRole("button", { name: "Konfirmasi sekarang" }).click();
  const results = page.getByTestId("bulk-results").getByRole("listitem");
  await expect(results.filter({ hasText: `#${first}` })).toContainText("Berhasil");
  await expect(results.filter({ hasText: `#${second}` })).toContainText("Tidak dikonfirmasi");
  await expect(results.filter({ hasText: `#${second}` })).toContainText("Dibatalkan");
  await evidence(page, info, "bulk-step-results");
  await page.getByRole("button", { name: "Selesai" }).click();
  await expect(row(page, first).getByText("Baru", { exact: true })).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("several new orders are rejected with one reason, and an open order has a receipt that is no tax invoice", async ({ page }, info) => {
  test.setTimeout(120_000);
  const [first, second, kept] = [await buyCod(page, "Tolak Satu"), await buyCod(page, "Tolak Dua"), await buyCod(page, `Tolak Tiga ${"x".repeat(80)}`)]; // one long word must not widen the receipt
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders?q=Tolak");
  for (const id of [first, second]) await page.getByLabel(`Pilih pesanan #${id}`, { exact: true }).check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Tolak (2)", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Tolak 2 pesanan" });
  await panel.getByRole("button", { name: "Tidak bisa dihubungi" }).click();
  await expect(panel.getByLabel("Alasan untuk semuanya")).toHaveValue("Tidak bisa dihubungi");
  await evidence(page, info, "t200-bulk-reject");
  await panel.getByRole("button", { name: "Tolak sekarang" }).click();
  await expect(page.getByTestId("bulk-results").getByRole("listitem").filter({ hasText: "Ditolak." })).toHaveCount(2);
  await panel.getByRole("button", { name: "Selesai" }).click();
  for (const id of [first, second]) await expect(row(page, id).getByText("Dibatalkan", { exact: true })).toBeVisible();

  await page.goto(`/seller/orders/${kept}`);
  await headerMenu(page, "Cetak nota");
  const receipt = page.getByTestId("receipt");
  await expect(receipt).toContainText("Tolak Tiga");
  await expect(receipt).toContainText("Kaos Katun Basic");
  await expect(receipt).toContainText("bukan faktur pajak");
  await expect(receipt).not.toContainText(/PPN|NPWP/);
  await expect(page.getByTestId("receipt-paid")).toContainText("Bayar ke kurir saat barang tiba.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await evidence(page, info, "t200-receipt");
  await page.goto(`/seller/orders/${first}/receipt`);
  await expect(page.getByText("jadi tidak ada notanya")).toBeVisible();
  await expect(receipt).toHaveCount(0);
});

test("the stock list is downloaded with the filter of the page; a request from another site is sent back", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/inventory?q=kaos");
  const href = "/seller/inventory/export?q=kaos";
  await page.getByRole("button", { name: "Lainnya", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Unduh CSV" })).toHaveAttribute("href", href);
  const res = await page.request.get(href);
  expect(res.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="stok-toko-a-\d{4}-\d{2}-\d{2}\.csv"$/);
  const text = await res.text();
  expect(text).toContain('"product","variant","sku","product_status","price_idr","cost_idr","stock"');
  expect(text).toContain("Kaos Katun Basic");
  expect((await page.request.get(href, { headers: { "Sec-Fetch-Site": "cross-site" }, maxRedirects: 0 })).status()).toBe(307);
  expect((await page.request.head(href)).status()).toBe(405);
});

test("orders are found by product, courier and date, tab counts follow, and Ctrl K finds the customer and the full lists", async ({ page }, info) => {
  const phone = testPhone();
  const id = await buyCod(page, "Cari Pelanggan", phone);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders?q=Cari+Pelanggan");
  if ((page.viewportSize()?.width ?? 0) < 640) {
    // Two choices in the sheet without waiting for the list between them: both count.
    await inFilters(page, async () => {
      const field = (label: string) => page.getByRole("dialog", { name: "Filter" }).getByLabel(label, { exact: true });
      await field("Kurir").selectOption("JNE");
      await field("Tanggal").selectOption("today");
      await expect(page).toHaveURL(/courier=JNE/);
      await expect(page).toHaveURL(/period=today/);
    });
    await page.goto("/seller/orders?q=Cari+Pelanggan");
  }
  await chooseFilter(page, "Kurir", "JNE Express");
  await expect(page).toHaveURL(/courier=JNE/);
  await chooseFilter(page, "Tanggal", "Hari ini");
  await expect(page).toHaveURL(/period=today/);
  await inFilters(page, async () => {
    await expect(page.getByRole("link", { name: "Hapus filter Kurir" })).toBeVisible();
    await page.getByRole("link", { name: "Hapus filter Tanggal" }).click(); // the other filter and the search stay
    await expect(page).not.toHaveURL(/period=/);
  });
  await expect(page).toHaveURL(/q=Cari\+Pelanggan/);
  await expect(page).toHaveURL(/courier=JNE/);
  await chooseFilter(page, "Tanggal", "Hari ini");
  await expect(page).toHaveURL(/period=today/);
  await expect(row(page, id)).toBeVisible();
  const rows = await page.getByTestId("order-row").count();
  await expect(page.getByRole("navigation", { name: "Filter status" }).getByRole("link", { name: /^Semua/ })).toContainText(String(rows));
  await evidence(page, info, "orders-filtered");
  await expect(page.getByTestId("orders-sum")).toContainText(`${rows} pesanan`);
  await page.goto("/seller/orders?q=kaos+katun&period=today");
  await expect(row(page, id)).toBeVisible();
  await page.goto("/seller/orders?q=tidak-ada-barang-ini");
  await expect(page.getByLabel("Cari pesanan")).toHaveValue("tidak-ada-barang-ini"); // an empty result keeps the way back

  // The shortcut is only heard once the page has its scripts.
  const dialog = page.getByRole("dialog", { name: "Pencarian" });
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await dialog.getByRole("combobox").fill(phone);
  await expect(dialog.getByRole("option", { name: /Lihat semua di Pesanan/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /Lihat semua di Pelanggan/ })).toBeVisible();
  await evidence(page, info, "palette-customer");
  await dialog.getByRole("option", { name: new RegExp(`^Cari Pelanggan.*${phone}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/customers/${id}$`));
  await expect(page.getByTestId("buyer-whatsapp")).toHaveAttribute("href", `https://wa.me/62${phone.slice(1)}`);
});
