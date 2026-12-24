import { expect, type Page } from "@playwright/test";
import { inFilters, login, test } from "./helpers";

/** T-192, shared parts of the consoles: search that failed, keys on every list, the search field and the address, phone chips, touch targets. */
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;
test.beforeEach(({ page }) => login(page, "owner-a@bukalaris.local"));

test("U9: a failed search says so and is tried again", async ({ page }) => {
  await page.goto("/seller/products");
  let broken = true;
  await page.route(/\/seller\/search\?q=/, (route) => (broken ? route.fulfill({ status: 503, body: "" }) : route.continue()));
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Pencarian" });
  await dialog.getByRole("combobox").fill("kaos katun");
  await expect(dialog.getByRole("alert")).toContainText("Gagal mencari data.");
  await expect(dialog.getByText("Tidak ada hasil")).toHaveCount(0);
  broken = false;
  await dialog.getByRole("button", { name: "Coba lagi" }).click();
  await expect(dialog.getByRole("option", { name: /Kaos Katun/ }).first()).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("U20: the arrows walk a list no page asked them for, and move from tab to tab; the focused row is clear of the bars", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "keys are for the wide list");
  await page.goto("/seller/inventory");
  const rows = page.locator("#main tr[data-href]");
  const held = page.locator("#main tr[data-href]:has(a:focus)");
  await expect(rows.first()).toBeVisible();
  await expect(async () => {
    await page.keyboard.press("ArrowDown");
    await expect(held).toHaveCount(1, { timeout: 500 });
  }).toPass();
  const n = await rows.count();
  for (let i = 0; i < n; i++) await page.keyboard.press("j");
  for (let i = 0; i < n; i++) await page.keyboard.press("k");
  const top = (await held.boundingBox())!.y;
  expect(top).toBeGreaterThanOrEqual((await page.locator("#main thead").first().boundingBox())!.y + 39);

  const tabs = page.getByRole("navigation", { name: "Filter inventaris" }).getByRole("link");
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.first()).toBeFocused();
});

test("U21: the search field follows the address; on a phone what is chosen stands as chips and the sheet closes after a choice of order", async ({ page }) => {
  await page.goto("/seller/products");
  const field = page.getByLabel("Cari nama, SKU, atau ID produk");
  await page.getByRole("navigation", { name: "Filter produk" }).getByRole("link", { name: /^Semua/ }).click();
  await field.fill("kaos");
  await expect(page).toHaveURL(/[?&]q=kaos/);
  await field.fill("tidak-ada-ini");
  await expect(page).toHaveURL(/[?&]q=tidak-ada-ini/);
  await page.getByRole("main").getByRole("link", { name: /^(Lihat semua|Hapus)/ }).first().click(); // under the empty list
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(field).toHaveValue("");

  if (!phone(page)) return;
  await page.goto("/seller/inventory");
  await inFilters(page, async () => {
    await page.getByRole("dialog", { name: "Filter" }).getByLabel("Status produk").selectOption("active");
    await expect(page).toHaveURL(/status=active/);
  });
  const chip = page.getByTestId("filter-chips").getByRole("link", { name: "Hapus filter Status produk" });
  await expect(chip).toContainText("Status produk: ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await chip.click();
  await expect(page).not.toHaveURL(/status=/);
  await expect(chip).toHaveCount(0);

  await page.getByRole("button", { name: /^Filter/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filter" });
  await sheet.getByRole("button", { name: /^Urutkan/ }).click();
  await page.getByRole("menuitem", { name: "Paling laku" }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/sort=sold/);
});

test("U22: the buttons of the top bar are 44 px on a phone", async ({ page }) => {
  test.skip(!phone(page), "a phone rule");
  await page.goto("/seller/products");
  const small = await page.locator("header[data-shell-bar]").evaluate((bar) => [...bar.querySelectorAll("button")].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 0 && (b.width < 44 || b.height < 44)).length);
  expect(small).toBe(0);
});
