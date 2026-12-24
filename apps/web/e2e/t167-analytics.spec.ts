import { expect, type Page, type TestInfo } from "@playwright/test";
import { chooseDestination, evidence, inMenu, login, openPeriods, test, testPhone } from "./helpers";

async function evidenceAllWidths(page: Page, info: TestInfo, step: string) {
  await evidence(page, info, step);
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 390, height: 844 });
    await evidence(page, info, `${step}-w390`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

async function buyCod(page: Page) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Analitik Pembeli");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Thamrin No. 5 RT 02 RW 01, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
}

async function openAnalyticsFromMenu(page: Page) {
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    await nav.getByRole("link", { name: "Analitik", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/analytics$/);
  await expect(page.getByRole("heading", { name: "Analitik", level: 1 })).toBeVisible();
}

/** One part of the page (T-180); the period stays. */
async function openPart(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Bagian analitik" }).getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`bagian=${name.toLowerCase()}`));
}

test("empty store shows 'Belum cukup data' for zero-denominator rates and accessible empty chart", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await openAnalyticsFromMenu(page);
  await expect(page.getByTestId("daily-chart").locator("svg[role='img']")).toHaveCount(1);
  await expect(page.getByTestId("kpi-goods")).toContainText("Rp 0");
  await expect(page.getByTestId("kpi-orders")).toContainText("0");
  await expect(page.getByTestId("kpi-average")).toContainText("—"); // no order: nothing to average, which is not Rp 0
  await expect(page.getByTestId("daily-chart-caption")).toContainText("Belum ada pesanan");
  // Production CSP forbids inline `style` attributes in server-rendered markup.
  expect(await page.locator("main [style]").count()).toBe(0);
  await evidenceAllWidths(page, info, "t167-analytics-empty");
  await openPart(page, "Pengiriman");
  await expect(page.getByTestId("analytics-cod")).toContainText("Belum cukup data");
  await openPart(page, "Pelanggan");
  await expect(page.getByTestId("analytics-customers")).toContainText("Belum ada pembeli");
  await openPart(page, "Promosi");
  await expect(page.getByTestId("analytics-vouchers")).toContainText("Belum ada voucher");
});

test("owner and staff see the parts for one period: chart with its figures as a table, products, areas, COD denominators, the days in the address and the CSV", async ({ page }, info) => {
  await buyCod(page);

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await openAnalyticsFromMenu(page);

  // Inline SVG chart: figure + figcaption + details table + zero inline styles.
  const chart = page.getByTestId("daily-chart");
  await expect(chart.locator("svg[role='img']")).toHaveCount(1); // one line at a time, each on its own axis (D-92)
  await expect(chart.getByRole("img", { name: /^Nilai barang per hari/ })).toBeVisible();
  const orders = page.getByTestId("kpi-orders");
  const total = await orders.textContent();
  await orders.click();
  await expect(orders).toHaveAttribute("aria-pressed", "true");
  const line = chart.getByRole("img", { name: /^Pesanan per hari/ });
  await line.focus();
  await page.keyboard.press("ArrowLeft"); // the last day first: today, with the order just placed
  await expect(orders).toContainText(new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date()));
  await expect(page.getByTestId("kpi-goods")).toContainText(/Rp\s?[1-9]/);
  await line.blur();
  await expect(orders).toHaveText(total!);
  await expect(chart).toContainText("Pesanan diretur");
  await expect(page.getByTestId("analytics-statuses")).toContainText("Menunggu konfirmasi");
  await expect(page.getByTestId("analytics-statuses").getByRole("link", { name: "Menunggu konfirmasi" })).toHaveAttribute("href", /^\/seller\/orders\?status=awaiting_confirmation&period=\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}&counted=1$/); // the same days, not all days of the order list
  await expect(chart).toContainText("Barang terjual");
  await expect(page.getByTestId("daily-chart-caption")).toContainText("pesanan");
  expect(await page.locator("main [style]").count()).toBe(0);

  await page.getByText("Lihat angka", { exact: true }).click();
  await expect(chart.getByRole("table", { name: /Nilai barang, Pesanan, .* per hari/ })).toBeVisible();
  await page.getByText("Lihat angka", { exact: true }).click();
  await expect(page.getByTestId("trend-orders")).toHaveAttribute("href", /^\/seller\/orders\?period=\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}&counted=1$/);
  await expect(page.getByTestId("analytics-basis")).toHaveText(/^Dibanding .+ · Sampai pukul \d\d\.\d\d WIB$/);

  await evidenceAllWidths(page, info, "t167-analytics-30d");

  // Enter on a day opens that day, hour by hour.
  await line.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/seller\/analytics\?from=(\d{4}-\d\d-\d\d)&to=\1&dari=30d$/);
  await expect(chart.getByRole("img", { name: /per jam/ })).toBeVisible();
  await page.getByRole("link", { name: "Kembali ke 30 hari" }).click();
  await expect(page).toHaveURL(/\/seller\/analytics\?period=30d$/);

  // The period stays when the part changes, and the part when the period changes.
  await page.goto("/seller/analytics");
  const periods = page.getByRole("navigation", { name: "Periode" });
  await openPeriods(page);
  await periods.getByRole("link", { name: "7 hari" }).click();
  await expect(page).toHaveURL(/\/seller\/analytics\?period=7d$/);
  await openPart(page, "Produk");
  await expect(page).toHaveURL(/bagian=produk&period=7d$/);
  await openPeriods(page);
  await expect(periods.getByRole("link", { name: "7 hari" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("analytics-products")).toContainText("Kaos Katun Basic");
  await evidenceAllWidths(page, info, "t180-analytics-products");
  await openPart(page, "Pengiriman");
  await expect(page.getByTestId("analytics-areas")).toContainText("Jakarta");
  await expect(page.getByTestId("analytics-cod")).toContainText("pesanan COD");
  await expect(page.getByTestId("analytics-cod")).toContainText("COD selesai atau diretur");
  await openPart(page, "Pelanggan");
  await expect(page.getByTestId("analytics-customers")).toContainText("Pembeli baru");
  await openPeriods(page);
  await periods.getByRole("link", { name: "90 hari" }).click();
  await expect(page).toHaveURL(/bagian=pelanggan&period=90d$/);

  const todayWib = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  await page.getByTestId("period-open").click();
  await page.getByLabel("Dari").fill(todayWib);
  await page.getByLabel("Sampai").fill(todayWib);
  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect(page).toHaveURL(new RegExp(`bagian=pelanggan&from=${todayWib}&to=${todayWib}`));

  // The file holds the part and the days on the page, names no buyer, and is refused rather than silently cut to other days.
  const file = await page.request.get((await page.getByTestId("analytics-export").getAttribute("href"))!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("text/csv");
  expect(file.headers()["content-disposition"]).toContain(`analitik-pelanggan-toko-a-${todayWib}-${todayWib}.csv`);
  const csv = await file.text();
  expect(csv).toContain('"Ringkasan","Pembeli",');
  expect(csv).not.toContain("Analitik Pembeli");
  const refused = await page.request.get("/seller/analytics/export?from=2026-05-10&to=2026-05-01", { maxRedirects: 0 });
  expect(refused.headers()["content-type"] ?? "").not.toContain("text/csv");
  expect(refused.headers().location).toContain("/seller/analytics?error=");
  expect((await page.request.fetch("/seller/analytics/export", { method: "HEAD" })).status()).toBe(405);

  // Invalid custom range falls back gracefully with an alert.
  await page.goto("/seller/analytics?from=2026-05-10&to=2026-05-01");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Rentang tanggal tidak valid");

  // Staff can open analytics from the menu (orders.read).
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await openAnalyticsFromMenu(page);
  await expect(page.getByTestId("daily-chart").locator("svg[role='img']")).toHaveCount(1);
  await expect(page.getByTestId("daily-chart").getByRole("button", { pressed: true })).toHaveCount(1);
  await evidence(page, info, "t167-analytics-staff");
});
