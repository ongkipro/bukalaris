import { expect, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, evidence, inMenu, login, openPeriods, test, testPhone } from "./helpers";

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

async function evidenceAllWidths(page: Page, info: TestInfo, step: string) {
  await evidence(page, info, step);
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 390, height: 844 });
    await evidence(page, info, `${step}-w390`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

async function buyCod(page: Page, buyerName: string) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(buyerName);
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Sudirman No. 20 RT 01 RW 02, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

async function openIncomeFromMenu(page: Page) {
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    const expand = nav.getByRole("button", { name: "Buka menu Keuangan" });
    if (await expand.isVisible()) await expand.click();
    await nav.getByRole("link", { name: "Penghasilan", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/finance\/income$/);
  await expect(page.getByRole("heading", { name: "Penghasilan", level: 1 })).toBeVisible();
}

test("empty store shows clean empty state on /seller/finance/income", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await openIncomeFromMenu(page);
  await expect(page.getByText("Belum ada pesanan di periode ini")).toBeVisible();
  await evidenceAllWidths(page, info, "t168-income-empty");
});

test("owner reads per-order income, filters by period and money state, downloads CSV with export guards; staff is denied on page and CSV", async ({ page, request }, info) => {
  const unpaidCodId = await buyCod(page, `Pembeli${"x".repeat(80)}`); // a buyer may type a name without a space: it wraps instead of pushing the page
  const paidCodId = await buyCod(page, "Pembeli COD Selesai");

  // Step the second COD order legally through the guard to delivered + paid so both `cod_outstanding` (net still to come) and `cod_collected` (net > 0) appear.
  await sql`update "order" set status = 'placed', confirmed_at = now(), updated_at = now() where id = ${paidCodId}`;
  await sql`update "order" set status = 'processing', updated_at = now() where id = ${paidCodId}`;
  await sql`update "order" set status = 'shipped', tracking_number = ${`DEL-${paidCodId}`}, updated_at = now() where id = ${paidCodId}`;
  await sql`update "order" set status = 'completed', paid_at = now(), updated_at = now() where id = ${paidCodId}`;

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await openIncomeFromMenu(page);

  const rows = page.getByTestId("income-row");
  const paidRow = rows.filter({ has: page.getByRole("link", { name: `#${paidCodId}`, exact: true }) });
  const unpaidRow = rows.filter({ has: page.getByRole("link", { name: `#${unpaidCodId}`, exact: true }) });
  await expect(paidRow).toBeVisible();
  await expect(paidRow.getByTestId("income-net")).toContainText("Rp 89.000");
  await expect(unpaidRow).toBeVisible();
  await expect(unpaidRow.getByTestId("income-net")).toContainText("Rp 89.000belum dibayar"); // what the store keeps once the buyer pays
  await expect(page.getByTestId("income-foot")).toContainText("dari pesanan 30 hari terakhir");
  await evidenceAllWidths(page, info, "t168-income-list");

  // Money-state tabs filter cleanly.
  const stateTabs = page.getByRole("navigation", { name: "Filter status uang pesanan" });
  await stateTabs.getByRole("link", { name: /^COD ditagih kurir/ }).click();
  await expect(page).toHaveURL(/state=cod_collected/);
  await expect(paidRow).toBeVisible();
  await expect(unpaidRow).toHaveCount(0);

  await stateTabs.getByRole("link", { name: /^COD belum ditagih/ }).click();
  await expect(page).toHaveURL(/state=cod_outstanding/);
  await expect(unpaidRow).toBeVisible();
  await expect(paidRow).toHaveCount(0);

  // Period picker updates URL while keeping the state tab.
  const periods = page.getByRole("navigation", { name: "Periode" });
  await openPeriods(page);
  await periods.getByRole("link", { name: "7 hari" }).click();
  await expect(page).toHaveURL(/period=7d/);
  await expect(page).toHaveURL(/state=cod_outstanding/);

  // T-181: the methods of the period; a row filters the orders below and the tabs keep it.
  const methods = page.getByTestId("income-methods");
  await methods.getByRole("link", { name: "COD", exact: true }).click();
  await expect(page).toHaveURL(/method=cod/);
  await expect(page).toHaveURL(/state=cod_outstanding/);
  await expect(methods.getByRole("link", { name: "COD", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(unpaidRow).toBeVisible();
  await page.getByRole("link", { name: "Semua metode" }).click();
  await expect(page).not.toHaveURL(/method=/);

  // T-192: the search narrows the rows and the totals together.
  await page.goto("/seller/finance/income");
  await page.getByRole("textbox", { name: "Cari pesanan" }).fill(`#${paidCodId}`);
  await expect(page).toHaveURL(/q=/);
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId("income-foot")).toContainText("Total 1 pesanan");
  await expect(paidRow.getByRole("link", { name: `#${paidCodId}`, exact: true })).toHaveAttribute("href", /\?back=.*q%3D/);

  // CSV export route: headers, BOM + content, HEAD 405, cross-site redirect, invalid range redirect, anonymous redirect.
  const exportUrl = "/seller/finance/income/export?period=30d";
  const csvRes = await page.request.get(exportUrl);
  expect(csvRes.status()).toBe(200);
  expect(csvRes.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  expect(csvRes.headers()["cache-control"]).toBe("no-store");
  expect(csvRes.headers()["x-content-type-options"]).toBe("nosniff");
  expect(csvRes.headers()["content-disposition"]).toMatch(/^attachment; filename="penghasilan-toko-a-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv"$/);
  const body = await csvRes.text();
  expect(body.startsWith("\uFEFF")).toBe(true);
  expect(body).toContain('"order_id","created_at_wib"');
  expect(body).toContain(`"${paidCodId}"`);

  expect((await page.request.head(exportUrl)).status()).toBe(405);
  const crossSite = await page.request.get(exportUrl, { headers: { "sec-fetch-site": "cross-site" }, maxRedirects: 0 });
  expect(crossSite.status()).toBe(307);
  expect(crossSite.headers()["location"]).toBe("/seller/finance/income?period=30d");

  const badRange = await page.request.get("/seller/finance/income/export?from=2026-05-10&to=2026-05-01", { maxRedirects: 0 });
  expect(badRange.status()).toBe(307);
  expect(badRange.headers()["location"]).toContain("/seller/finance/income?");
  expect(badRange.headers()["location"]).toContain("error=");

  const anon = await request.get(exportUrl, { maxRedirects: 0 });
  expect(anon.status()).toBe(307);
  expect(anon.headers()["location"]).toContain("/login");

  // Staff: Keuangan hidden in menu, direct page visit shows denied note (no income data), CSV download returns 403.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    await expect(nav.getByRole("link", { name: "Penghasilan" })).toHaveCount(0);
  });
  await page.goto("/seller/finance/income");
  await expect(page.getByRole("heading", { name: "Penghasilan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("income-denied")).toBeVisible();
  await expect(page.getByTestId("income-row")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Lainnya", exact: true })).toHaveCount(0);
  await evidenceAllWidths(page, info, "t168-income-staff-denied");

  const staffCsv = await page.request.get(exportUrl);
  expect(staffCsv.status()).toBe(403);
});
