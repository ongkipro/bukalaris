import { expect, type Page } from "@playwright/test";
import { activateNoJs, chooseDestination, evidence, login, test, testPhone } from "./helpers";

// T-191: "Catatan toko" on the order and the customer, and never on the buyer's page.

async function buyCod(page: Page, name: string, phone: string) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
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

test("staff leaves a note on an order and on its customer, sees both on the order, deletes one; the buyer's page shows none", async ({ page }, info) => {
  const id = await buyCod(page, `Nota ${info.project.name}`, testPhone());
  const buyerPage = page.url();
  await login(page, "staff-a@bukalaris.local");
  await page.goto(`/seller/orders/${id}?back=${encodeURIComponent("/seller/orders?tab=konfirmasi")}`);
  const notes = page.getByTestId("store-notes");
  const field = notes.getByRole("textbox", { name: "Catatan toko" });

  // A refusal keeps what was typed.
  await field.fill("   ");
  await notes.getByRole("button", { name: "Simpan catatan" }).click();
  await expect(notes.getByRole("alert")).toHaveText("Tulis catatannya dulu.");
  await expect(field).toHaveValue("   ");

  await field.fill("Bungkus kado, pita biru");
  await notes.getByRole("button", { name: "Simpan catatan" }).click();
  await expect(notes.getByRole("listitem")).toHaveCount(1);
  await expect(notes.getByRole("listitem")).toContainText("Bungkus kado, pita biru");
  await expect(field).toHaveValue("");
  await expect(page).toHaveURL(/back=%2Fseller%2Forders%3Ftab%3Dkonfirmasi/); // still tied to its list

  await page.getByTestId("order-customer").click();
  await expect(notes.getByRole("listitem")).toHaveCount(0);
  await field.fill("Suka minta kirim sore");
  await notes.getByRole("button", { name: "Simpan catatan" }).click();
  await expect(notes.getByRole("listitem")).toContainText("Suka minta kirim sore");
  await evidence(page, info, "t191-notes-customer");

  await page.goto(`/seller/orders/${id}`);
  await expect(notes.getByRole("listitem")).toHaveCount(2);
  await expect(notes.getByRole("listitem").first()).toContainText("Tentang pelanggan");
  await evidence(page, info, "t191-notes-order");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll at 320 px").toBe(true);
  await page.setViewportSize(size);

  await page.goto(`/seller/orders?q=${id}`);
  await expect(page.getByTestId("order-row").filter({ hasText: `#${id}` }).getByTestId("order-has-note")).toHaveCount(1);

  await page.goto(`/seller/orders/${id}`);
  await notes.getByRole("listitem").filter({ hasText: "Bungkus kado" }).getByRole("button", { name: /^Hapus/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hapus catatan" }).click();
  await expect(notes.getByRole("listitem")).toHaveCount(1);
  await expect(notes).not.toContainText("Bungkus kado");

  await page.goto(buyerPage);
  await expect(page.getByTestId("order-id")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Suka minta kirim sore");
});

test("without JavaScript a note is saved", async ({ browser, page: signIn, baseURL }, info) => {
  const id = await buyCod(signIn, `Nota Tanpa Skrip ${info.project.name}`, testPhone());
  await login(signIn, "staff-a@bukalaris.local");
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 320, height: 700 }, storageState: await signIn.context().storageState() });
  const page = await context.newPage();
  await page.goto(`/seller/orders/${id}`);
  const notes = page.getByTestId("store-notes");
  await notes.getByRole("textbox", { name: "Catatan toko" }).fill("Tanpa skrip");
  await activateNoJs(notes.getByRole("button", { name: "Simpan catatan" }));
  await expect(notes.getByRole("listitem")).toContainText("Tanpa skrip");
  await context.close();
});
