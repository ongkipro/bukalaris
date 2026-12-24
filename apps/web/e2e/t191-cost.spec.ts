import { expect } from "@playwright/test";
import { login, test } from "./helpers";

test("the owner fills in what a variant costs in the product's one form, sees the margin while typing, and staff never get it", async ({ page }, info) => {
  const title = `Kaos Modal ${info.project.name} ${Date.now()}`;
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill(title);
  await page.getByLabel("Harga (Rp)").fill("100000");
  await page.getByLabel("Stok").fill("5");
  await page.getByLabel("Berat (gram)").fill("300");
  await page.getByRole("button", { name: "Simpan produk", exact: true }).click();
  const cost = page.getByRole("textbox", { name: `Harga modal ${title}` });
  const margin = page.getByTestId("variant-margin");
  await expect(cost).toHaveValue("");
  await expect(margin).toBeEmpty();
  const editor = page.url().split(/[?#]/)[0]!;

  await cost.fill("43.217");
  await expect(margin).toHaveText(/^Margin Rp\s56\.783 · 57%$/);
  await cost.fill("110000");
  await expect(margin).toHaveText(/^Margin −Rp\s10\.000 · −10%$/);

  // Taking it back empties the field and its margin.
  await page.getByTestId("save-bar").getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("button", { name: "Buang", exact: true }).click();
  await expect(cost).toHaveValue("");
  await expect(margin).toBeEmpty();

  // A refusal keeps what was typed, in this field and in the others.
  await page.getByLabel("Judul produk").fill(`${title} B`);
  await cost.fill("45,5");
  await page.getByRole("button", { name: "Simpan produk", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Isi harga modal dengan angka" })).toBeVisible();
  await expect(cost).toHaveValue("45,5");
  await expect(page.getByLabel("Judul produk")).toHaveValue(`${title} B`);

  await cost.fill("43.217");
  await page.getByRole("button", { name: "Simpan produk", exact: true }).click();
  await page.waitForURL(/saved=1/);
  const saved = page.getByRole("textbox", { name: `Harga modal ${title} B` });
  await expect(saved).toHaveValue("43217");
  await expect(page.getByTestId("save-bar")).not.toContainText("Belum disimpan");
  const width = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect((await saved.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.setViewportSize(width);

  await page.goto(`/seller/inventory?q=${encodeURIComponent(title)}`);
  await expect(page.getByTestId("stock-value")).toHaveText(/Nilai stok Rp\s216\.085$/);

  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  for (const path of [editor, `${editor}?panel=varian-baru`, `/seller/inventory?q=${encodeURIComponent(title)}`]) {
    const res = await page.goto(path);
    expect(res!.status()).toBe(200);
    expect(await res!.text(), path).not.toMatch(/43\.?217|56\.?783|216\.?085|Harga modal|Nilai stok/);
  }
});
