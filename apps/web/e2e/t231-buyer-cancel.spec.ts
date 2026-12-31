import { expect, type Page } from "@playwright/test";
import { evidence, login, test, testPhone } from "./helpers";

// T-231 (D-124): the buyer ends an order from its status page until the seller confirms it, and finds the way back to the store.

/** A COD order entered by the store, and the address of its status page. */
async function codOrder(page: Page, name: string) {
  await page.goto("/seller/orders/new?cari=Kaos+Katun+Basic&q=menteng");
  await page.getByRole("link", { name: /^Tambah Kaos Katun Basic/ }).first().click();
  await page.getByRole("link", { name: /^Pilih Menteng/ }).click();
  await page.getByLabel("Nama", { exact: true }).fill(name);
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
  await page.getByRole("radio", { name: /JNE/ }).check();
  await page.getByRole("radio", { name: "Bayar di tempat (COD)" }).check();
  await page.getByRole("button", { name: "Catat pesanan" }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat$/);
  const order = page.url().split("?")[0]!;
  await page.getByRole("button", { name: "Buat tautan status" }).click();
  const href = (await page.getByTestId("send-status-link").getAttribute("href"))!;
  return { order, status: decodeURIComponent(href.replaceAll("+", " ")).match(/\/o\/[\w.-]+/)![0] };
}

test("the buyer cancels before the seller confirms, also without scripts; a confirmed order offers no way to", async ({ page, browser, baseURL }, info) => {
  await login(page, "staff-a@bukalaris.local");
  const viewport = page.viewportSize() ?? undefined;
  const first = await codOrder(page, "Pembeli Batal");
  const buyer = await (await browser.newContext({ baseURL, viewport })).newPage();
  await buyer.goto(first.status);
  await buyer.getByText("Batalkan pesanan ini", { exact: true }).click();
  await buyer.getByLabel("Kenapa dibatalkan?").selectOption({ label: "Terpesan dua kali" });
  await evidence(buyer, info, "t231-form");
  // Before hydration the button posts the form by itself (the case without scripts below); with them a dialog asks first, which helpers.ts accepts.
  await buyer.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "Batalkan pesanan" && Object.keys(b).some((k) => k.startsWith("__reactProps"))));
  await buyer.getByRole("button", { name: "Batalkan pesanan", exact: true }).click();
  await expect(buyer.getByText("Kamu sudah membatalkan pesanan ini. Penjual tidak akan mengirimnya.")).toBeVisible();
  await expect(buyer.getByText("Batalkan pesanan ini", { exact: true })).toHaveCount(0);
  expect(await buyer.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await evidence(buyer, info, "t231-cancelled");

  // The address of this page opens the order, so the store never learns it from the link back.
  await buyer.getByTestId("back-to-store").click();
  await expect(buyer).not.toHaveURL(/\/o\//);
  expect(await buyer.evaluate(() => document.referrer)).toBe("");
  await buyer.context().close();

  await page.goto(first.order);
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");
  await expect(page.getByText("Dibatalkan pembeli: Terpesan dua kali").first()).toBeVisible();
  await evidence(page, info, "t231-seller");

  const second = await codOrder(page, "Pembeli Tanpa Skrip");
  const plain = await (await browser.newContext({ baseURL, viewport, javaScriptEnabled: false })).newPage();
  await plain.goto(second.status);
  await plain.getByText("Batalkan pesanan ini", { exact: true }).click();
  await plain.getByLabel("Kenapa dibatalkan?").selectOption("mind");
  await plain.getByRole("button", { name: "Batalkan pesanan", exact: true }).click();
  await expect(plain.getByText("Kamu sudah membatalkan pesanan ini.")).toBeVisible();

  // Left open while the seller confirms: the page answers instead of ending the order.
  const third = await codOrder(page, "Pembeli Terlambat");
  await plain.goto(third.status);
  await plain.getByText("Batalkan pesanan ini", { exact: true }).click();
  await plain.getByLabel("Kenapa dibatalkan?").selectOption("mind");
  await page.goto(third.order);
  await page.getByRole("button", { name: /^Konfirmasi/ }).first().click();
  await expect(page.getByTestId("order-status")).not.toHaveText("Menunggu konfirmasi");
  await plain.getByRole("button", { name: "Batalkan pesanan", exact: true }).click();
  await expect(plain.getByRole("alert")).toContainText("sudah diproses penjual");
  await expect(plain.getByText("Batalkan pesanan ini", { exact: true })).toHaveCount(0);
  await plain.context().close();
});
