import { expect } from "@playwright/test";
import { chooseDestination, evidence, expectCheckout, testPhone, test } from "./helpers";

test("buyer: storefront → cart → hosted checkout → confirmation", async ({ page }, info) => {
  await page.goto("/s/toko-a");
  await expect(page.getByRole("heading", { name: "Produk" })).toBeVisible();
  await evidence(page, info, "10-storefront-home");

  await page.getByRole("link", { name: /Kaos Katun Basic/ }).click();
  await expect(page).toHaveURL(/\/products\/kaos-katun-basic$/);
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("2");
  await evidence(page, info, "11-storefront-product");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();

  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
  await expect(page.getByTestId("cart-subtotal")).toHaveText("Rp 178.000");
  await evidence(page, info, "12-cart");
  await page.getByRole("link", { name: "Checkout" }).click();

  await expectCheckout(page, "Toko Ayu");
  await expect(page.getByTestId("checkout-estimate").getByTestId("subtotal")).toHaveText("Rp 178.000");
  await chooseDestination(page);
  // A tampered hidden price field is ignored: the server derives totals.
  await page.locator("form").last().evaluate((f) => {
    const i = document.createElement("input");
    i.type = "hidden";
    i.name = "total";
    i.value = "1";
    f.appendChild(i);
  });
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await evidence(page, info, "13-checkout");
  await page.getByRole("button", { name: "Buat pesanan" }).click();

  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  // 2 units × 1 kg = 2 kg: 178.000 + fake JNE COD 15.494 + 5.000 (2nd kg) + platform margin (Rp 2.000, rounded up to Rp 500) = 22.500
  await expect(page.getByTestId("order-shipping")).toHaveText("Rp 22.500");
  await expect(page.getByTestId("order-total")).toHaveText("Rp 200.500");
  await expect(page.getByRole("status")).toContainText("COD");
  await evidence(page, info, "14-confirmation");

  // The order outcome is bound to this buyer's cookie, not the order number.
  const url = page.url();
  // T-160: a COD buyer without an e-mail reaches the status page from here; its signed link works without the cookie.
  const status = await page.getByTestId("order-status-link").getAttribute("href");
  await page.context().clearCookies();
  expect((await page.goto(url))?.status()).toBe(404);
  await page.goto(status!);
  await expect(page.getByText("Menunggu konfirmasi penjual")).toBeVisible();
});

test("carts of two stores coexist in path mode and checkout uses the right one", async ({ page }) => {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Kaos Katun Basic" })).toBeVisible();

  await page.goto("/s/toko-b");
  await page.getByRole("link", { name: /Kopi Arabika/ }).click();
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Kopi Arabika 250g" })).toBeVisible();

  // Store A's cart is still there (previously a single cookie silently replaced it).
  await page.goto("/s/toko-a/cart");
  await expect(page.getByRole("link", { name: "Kaos Katun Basic" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Kopi Arabika/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Checkout" }).click();
  await expect(page).toHaveURL(/\/checkout\?store=toko-a$/);
  await expectCheckout(page, "Toko Ayu");
  await expect(page.getByRole("main")).toContainText(/Kaos Katun Basic\s*M × 1/);

  await page.goto("/checkout?store=toko-b");
  await expectCheckout(page, "Toko Bima");
  await expect(page.getByRole("main")).toContainText(/Kopi Arabika 250g\s*Biji × 1/);
});

test("a buyer removes a cart line with its own button", async ({ page }) => {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
  await page.getByRole("button", { name: /^Hapus Kaos Katun Basic/ }).click();
  await expect(page.getByText("Keranjang masih kosong.")).toBeVisible();
});
