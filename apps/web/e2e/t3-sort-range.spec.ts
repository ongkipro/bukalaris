import { expect, type Page } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// SC-01 custom date range and SF-03/SF-04 storefront sort: URL state, server validation, keyboard path.
const prices = async (page: Page) =>
  (await page.getByTestId("product-grid").locator("li p.tabular-nums").allTextContents()).map((t) => Number(t.replace(/\D/g, "")));
const wibToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const wibDaysAgo = (n: number) => new Date(Date.now() + 7 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);

test("seller overview: a custom WIB date range from the form, and a refused range falls back to today with a reason", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller");
  await page.getByText("Rentang tanggal", { exact: true }).click();
  await page.getByLabel("Dari").fill(wibDaysAgo(6));
  await page.getByLabel("Sampai").fill(wibToday());
  await page.getByLabel("Sampai").press("Enter");
  await expect(page).toHaveURL(new RegExp(`/seller\\?from=${wibDaysAgo(6)}&to=${wibToday()}$`));
  await expect(page.getByTestId("period-range")).toContainText("Rentang tanggal:");
  await expect(page.getByLabel("Dari")).toHaveValue(wibDaysAgo(6));
  await expect(page.getByRole("link", { name: "7 hari" })).not.toHaveAttribute("aria-current", "page");
  await evidence(page, info, "t3-03-dashboard-custom-range");

  await page.goto(`/seller?from=${wibToday()}&to=${wibDaysAgo(3)}`); // reversed
  await expect(page.getByRole("alert").filter({ hasText: "Rentang tanggal tidak valid" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hari ini" })).toHaveAttribute("aria-current", "page");
  await page.goto("/seller?from=2026-02-30&to=2026-03-01");
  await expect(page.getByRole("alert").filter({ hasText: "Rentang tanggal tidak valid" })).toBeVisible();
});

test("storefront search: sort by price keeps the query, an unknown sort falls back to the default", async ({ page }, info) => {
  await page.goto("/s/toko-a/search?q=a");
  await expect(page.getByRole("status")).toContainText("hasil untuk");
  const select = page.getByLabel("Urutkan");
  await expect(select).toHaveValue("default");
  await select.selectOption("price_asc");
  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect(page).toHaveURL(/\/s\/toko-a\/search\?q=a&sort=price_asc$/);
  const asc = await prices(page);
  expect(asc.length).toBeGreaterThan(1);
  expect(asc).toEqual([...asc].sort((x, y) => x - y));
  await evidence(page, info, "t3-04-search-sort");

  await page.goto("/s/toko-a/search?q=a&sort=price_desc");
  const desc = await prices(page);
  expect(desc).toEqual([...desc].sort((x, y) => y - x));
  await page.goto("/s/toko-a/search?q=a&sort=bogus");
  await expect(page.getByLabel("Urutkan")).toHaveValue("default");
});
