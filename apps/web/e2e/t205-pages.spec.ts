import { expect, type Page } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// T-205: what the seller reads about ad events (N-10) and the first-month answers of Bantuan (N-15).
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("Pemasaran says when each event leaves, for COD and for a transfer", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/marketing");
  const times = page.getByTestId("event-times");
  await times.getByText("Kapan event dikirim").click();
  await expect(times.getByRole("term")).toHaveText(["ViewContent", "AddToCart", "InitiateCheckout", "Purchase, COD", "Purchase, transfer", "Pesanan dari chat"]);
  await expect(times).toContainText("Begitu pesanan dibuat, sebelum kamu konfirmasi.");
  await expect(times).toContainText("Setelah pembayarannya tercatat lunas.");
  expect(await fits(page)).toBe(true);
  await times.scrollIntoViewIfNeeded();
  await evidence(page, info, "t205-marketing-events");
});

test("the console search finds a first-month question and opens its answer, which leads to the right part of the page", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill("webhook Mengantar wajib");
  await dialog.getByRole("option", { name: /Apakah webhook Mengantar wajib dipasang/ }).click();
  await expect(page).toHaveURL(/\/seller\/help#tanya-webhook$/);
  const answer = page.locator("#tanya-webhook");
  await expect(answer).toHaveJSProperty("open", true);
  await expect(answer.getByRole("link", { name: "Buka webhook Mengantar" })).toHaveAttribute("href", "/seller/shipping/account#webhook");
  for (const id of ["tanya-hp-hilang", "tanya-booking-belum-pasti", "tanya-retur", "tanya-pixel"]) await page.locator(`#${id} summary`).click();
  expect(await fits(page)).toBe(true);
  await evidence(page, info, "t205-help");
  await page.locator("#tanya-kunci-mengantar summary").click();
  await page.getByRole("link", { name: "Buka Akun Mengantar" }).click();
  await expect(page.locator("details#mengantar")).toHaveJSProperty("open", true);
});
