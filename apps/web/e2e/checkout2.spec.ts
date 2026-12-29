import { expect, type Page } from "@playwright/test";
import { answerDialog, chooseDestination, headerMenu, login, test, testPhone, evidence, expectCheckout } from "./helpers";

// checkout2 track (T-34 phase 2, T-35, T-30). The e2e server has no MENGANTAR_* env,
// so every quote comes from the fake adapter: no network call leaves the test.

async function fillRecipient(page: Page, phone = testPhone(), address = "Jl. Merdeka No. 1 RT 02 RW 05, Bandung 40111") {
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(phone);
  await page.getByLabel("Alamat lengkap").fill(address);
}

const courierRadios = (page: Page) => page.getByRole("group", { name: "Pengiriman", exact: true }).getByRole("radio");
/** SiCepat refuses COD here and COD is the only way to pay, so the page does not let a buyer choose it; the server must refuse it on its own. */
const forceSiCepat = (page: Page) =>
  page.getByRole("radio", { name: /SiCepat/ }).evaluate((el: HTMLInputElement) => {
    el.disabled = false;
    el.checked = true;
  });

/** Submit the checkout form and wait for the refusal: every one arrives as a newly sealed notice in the address, and what was typed stays. */
async function submitExpectingError(page: Page) {
  const before = page.url();
  await page.waitForTimeout(1_020 - (Date.now() % 1_000)); // the seal counts in seconds: the same refusal within one second has the same address
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByLabel("Nama")).toHaveValue("Budi Santoso");
  return page.getByRole("main").getByRole("alert");
}

async function cartWithKaos(page: Page) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Ayu");
}

test("checkout quotes couriers per destination area; COD gating and the server re-quote hold", async ({ page }, info) => {
  await cartWithKaos(page);
  // No courier or payment before a destination is chosen; the order button then asks for it.
  await expect(courierRadios(page)).toHaveCount(0);
  await expect(page.locator("input[name=paymentMethod]")).toHaveCount(0);
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByLabel("Kecamatan tujuan")).toBeFocused();
  await page.getByLabel("Kecamatan tujuan").fill("bandung");
  await page.getByRole("button", { name: "Cari kecamatan" }).click();
  await expect(page.getByRole("list", { name: "Hasil pencarian kecamatan" }).getByRole("listitem")).toHaveCount(2);
  await evidence(page, info, "60-checkout-area-search");

  // The kecamatan has three kelurahan: none is chosen for the buyer, and no courier is quoted before one is.
  await page.getByRole("link", { name: /^Pilih Bandung Wetan/ }).click();
  const village = page.getByLabel("Kelurahan / desa");
  await expect(village.getByRole("option")).toHaveText(["Pilih kelurahan", "Cihapit", "Citarum", "Tamansari"]);
  await expect(page.getByLabel("Kecamatan tujuan")).toHaveValue("Bandung Wetan, Bandung");
  await expect(village).toBeFocused();
  await expect(courierRadios(page)).toHaveCount(0);
  await village.selectOption("Citarum");
  await expect(page.getByLabel("Kode pos")).toHaveValue("40115");
  await village.selectOption("Cihapit");
  await expect(page.getByLabel("Kode pos")).toHaveValue("40114");
  // Unsupported POS is hidden; SiCepat refuses COD; JNE (supports COD) is preselected.
  await expect(courierRadios(page)).toHaveCount(2);
  await expect(page.getByText(/POS Indonesia/)).toHaveCount(0);
  await expect(page.getByRole("radio", { name: /JNE Express/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /SiCepat/ })).toHaveAccessibleName(/Tidak melayani COD/);
  await expect(page.getByRole("radio", { name: /SiCepat/ })).toBeDisabled();
  await expect(page.getByTestId("checkout-estimate")).toContainText("Rp 106.500"); // 89.000 + COD ongkir 17.500, before the order exists
  await evidence(page, info, "61-checkout-courier-options");

  // The server re-quotes and rejects COD on a courier that refuses it, keeping the chosen area.
  await forceSiCepat(page);
  await fillRecipient(page);
  await expect(await submitExpectingError(page)).toContainText("tidak melayani COD");
  await expect(page.getByLabel("Kelurahan / desa").locator("option:checked")).toHaveText("Cihapit");
  await expect(page.getByLabel("Kode pos")).toHaveValue("40114");
  await expect(page.getByLabel("Alamat lengkap")).not.toHaveValue(""); // nothing has to be typed twice

  // JNE COD is fine: 89.000 + COD ongkir 17.500 -> 106.500.
  await page.getByRole("radio", { name: /JNE Express/ }).check();
  await fillRecipient(page);
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  await expect(page.getByTestId("shipping-route")).toContainText("JNE Express (simulasi)");
  await expect(page.getByTestId("shipping-route")).toContainText("Cihapit, Bandung Wetan");
  await expect(page.getByTestId("order-shipping")).toHaveText("Rp 17.500");
  await expect(page.getByTestId("order-total")).toHaveText("Rp 106.500");
  await evidence(page, info, "62-checkout-confirmation-cod");
});

test("typing another kecamatan drops the chosen one; a kelurahan or postal code finds its place at once", async ({ page }) => {
  await cartWithKaos(page);
  await chooseDestination(page, "menteng");
  await expect(page.getByLabel("Kode pos")).toHaveValue("10310"); // the only kelurahan of that kecamatan is filled in
  await expect(courierRadios(page)).toHaveCount(2);
  await page.getByLabel("Kecamatan tujuan").pressSequentially(" x");
  await expect(courierRadios(page)).toHaveCount(0);
  await expect(page.locator("input[name=destinationAreaId]")).toHaveCount(0);
  await expect(page.getByLabel("Kelurahan / desa")).toBeDisabled();
  for (const [keyword, name] of [["tamansari", "Tamansari"], ["40115", "Citarum"]] as const) {
    await page.getByLabel("Kecamatan tujuan").fill(keyword);
    await page.getByRole("link", { name: new RegExp(`^Pilih ${name}, Bandung Wetan`) }).click();
    await expect(page.getByLabel("Kelurahan / desa").locator("option:checked")).toHaveText(name);
    await expect(courierRadios(page)).toHaveCount(2);
  }
});

test("a store without a pickup area cannot be checked out; an area without COD hides COD", async ({ page }, info) => {
  // Toko B (seed) has no pickup area: the buyer is told before filling anything.
  await page.goto("/s/toko-b");
  await page.getByRole("link", { name: /Kopi Arabika/ }).click();
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Bima");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("belum mengatur alamat jemput");
  await expect(page.getByTestId("store-way-out").getByRole("link", { name: "Kembali ke toko" })).toHaveAttribute("href", /\/s\/toko-b$/);
  await expect(page.getByLabel("Kecamatan tujuan")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Buat pesanan" })).toHaveCount(0);
  await evidence(page, info, "63-checkout-no-pickup-area");

  // Toko A to a destination where every courier refuses COD: couriers listed, COD not offered; without a gateway or bank transfer, checkout disables submit.
  await cartWithKaos(page);
  await chooseDestination(page, "wamena", /^Pilih Wamena/);
  await expect(courierRadios(page)).toHaveCount(2);
  await expect(page.getByRole("radio", { name: /Bayar di tempat/ })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: /^Bayar online/ })).toHaveCount(0);
  await expect(page.getByText("COD tidak tersedia untuk area ini.")).toBeVisible();
  await expect(page.getByTestId("no-payment-method")).toBeVisible();
  await expect(page.getByRole("button", { name: "Buat pesanan" })).toBeDisabled();
  await evidence(page, info, "64-checkout-no-cod-area");
});

test("seller sees COD risk reasons, holds, confirms, and rejects (restock) before anything ships", async ({ page }, info) => {
  const phone = `0813${info.project.name === "desktop" ? "7" : "3"}0001234`; // own phone per project: never the shared seed number
  const buy = async (address?: string) => {
    await page.context().clearCookies();
    await cartWithKaos(page);
    await chooseDestination(page);
    await fillRecipient(page, phone, address);
    await page.getByRole("button", { name: "Buat pesanan" }).click();
    await expect(page.getByRole("status")).toContainText("konfirmasi");
    return (await page.getByTestId("order-id").textContent())!.replace("#", "");
  };
  const stockRow = page.getByRole("row").filter({ hasText: "Kaos Katun Basic" }).filter({ hasText: "· M" });

  const first = await buy("Gang Mawar dekat masjid"); // no house number → address risk
  const second = await buy();
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/inventory");
  const before = Number(await stockRow.getByTestId("stock").textContent());

  await page.goto(`/seller/orders/${first}`);
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
  const risk = page.getByTestId("cod-risk");
  await expect(risk.getByRole("listitem")).toHaveCount(2);
  await expect(risk).toContainText("1 pesanan lain dengan nomor HP ini masih menunggu konfirmasi");
  await expect(risk).toContainText("Alamat terlalu pendek atau tanpa nomor rumah");
  await expect(page.getByRole("button", { name: "Proses pesanan" })).toHaveCount(0); // nothing ships unconfirmed
  await evidence(page, info, "65-seller-cod-awaiting");

  await headerMenu(page, "Tahan pesanan");
  await answerDialog(page, "Alasan penahanan", "Nomor belum bisa dihubungi");
  await expect(page.getByTestId("order-status")).toHaveText("Ditahan");
  await page.getByRole("button", { name: "Lainnya", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Tolak pesanan" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Tahan pesanan" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Nomor belum bisa dihubungi")).toBeVisible();
  await evidence(page, info, "66-seller-cod-on-hold");
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await expect(page.getByTestId("cod-risk")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Proses pesanan" })).toBeVisible();

  // The second order: the first is confirmed now, so no signal; rejecting it restocks once.
  await page.goto(`/seller/orders/${second}`);
  await expect(page.getByTestId("cod-risk")).toContainText("Tidak ada sinyal risiko");
  await headerMenu(page, "Tolak pesanan");
  await answerDialog(page, "Alasan penolakan", "Pembeli tidak mengakui pesanan");
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");
  await expect(page.getByRole("button", { name: "Konfirmasi pesanan" })).toHaveCount(0);
  await expect(page.getByText("Pembeli tidak mengakui pesanan")).toBeVisible();
  await evidence(page, info, "67-seller-cod-rejected");
  await page.goto("/seller/inventory");
  await expect(stockRow.getByTestId("stock")).toHaveText(String(before + 1));

  // A third order from the same phone now carries the repeat signal.
  const third = await buy();
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto(`/seller/orders/${third}`);
  await expect(page.getByTestId("cod-risk")).toContainText("1 pesanan sebelumnya dengan nomor HP ini dibatalkan atau ditolak");
  await evidence(page, info, "68-seller-cod-repeat-risk");
});

test("order submission is rate limited per cart with a retryable message (T-30)", async ({ page }, info) => {
  const phone = `0813${info.project.name === "desktop" ? "8" : "5"}5550000`; // per project: the per-phone window (10 / 10 min) spans both projects
  await cartWithKaos(page);
  await chooseDestination(page);
  // T-123: `orderCart` is a fixed 60 s window aligned to the clock minute (platform/rate-limit.ts). Six submits take up to ~8 s; started
  // close to a minute boundary, the sixth lands in a fresh window and places the order (CI run 45610573281: 12:37:58 → 12:38:05).
  // Start the burst inside one window; the web server and this runner share the clock.
  const left = 60 - new Date().getUTCSeconds();
  if (left < 25) await page.waitForTimeout(left * 1000 + 500);
  // Five refused attempts (COD on a courier that refuses it) count; the sixth is stopped by the limiter before quoting.
  for (let i = 0; i < 5; i++) {
    await forceSiCepat(page);
    await fillRecipient(page, phone);
    await expect(await submitExpectingError(page)).toContainText("tidak melayani COD");
  }
  await page.getByRole("radio", { name: /JNE Express/ }).check();
  await fillRecipient(page, phone);
  await expect(await submitExpectingError(page)).toContainText(/Terlalu banyak percobaan\. Coba lagi dalam \d+ detik\./);
  await expect(page.getByTestId("destination-area")).toBeVisible(); // the buyer keeps the chosen area
  await evidence(page, info, "69-checkout-rate-limited");
});
