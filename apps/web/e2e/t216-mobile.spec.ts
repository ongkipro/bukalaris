import { expect, type Page } from "@playwright/test";
import { chooseDestination, test } from "./helpers";

/** T-216 (D-114): the buyer's way on a phone. On a wide screen none of the phone parts may appear. */
const tabs = (page: Page) => page.getByRole("navigation", { name: "Pintasan toko" });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("the bottom bar leads through the store and gives way to the buy, cart and order bars", async ({ page }, info) => {
  const phone = info.project.name !== "desktop";
  await page.goto("/s/toko-a");
  await expect(page.locator("header").getByRole("searchbox", { name: "Cari produk" })).toBeVisible();
  await fits(page);
  if (!phone) {
    await expect(tabs(page)).toBeHidden();
  } else {
    await expect(tabs(page).getByRole("link", { name: "Beranda" })).toHaveAttribute("aria-current", "page");
    await expect(tabs(page)).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByRole("button", { name: "Buka menu" })).toHaveCount(1); // in one place only
    await tabs(page).getByRole("button", { name: "Buka menu" }).click();
    await expect(page.getByRole("navigation", { name: "Navigasi toko" })).toBeVisible();
    await page.keyboard.press("Escape");
    await tabs(page).getByRole("link", { name: /^(Kategori|Cari)$/ }).click();
    await expect(page).toHaveURL(/\/s\/toko-a\/search$/);
    await expect(page.getByRole("heading", { name: "Produk terbaru" })).toBeVisible();
    await expect(page.getByTestId("product-grid").getByRole("listitem").first()).toBeVisible();
    await fits(page);
  }

  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await expect(tabs(page)).toBeHidden();
  await expect(page.getByTestId("buy-bar")).toBeInViewport({ ratio: phone ? 0.99 : 0.1 });
  await expect(page.getByRole("link", { name: "Semua produk" })).toBeVisible();
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  const checkout = page.getByRole("link", { name: "Checkout" });
  await expect(checkout).toBeInViewport({ ratio: 0.99 });
  await expect(tabs(page)).toBeHidden();
  if (phone) {
    // The total and the button share one line that ends on the page's margin.
    const [total, button] = [(await page.getByTestId("cart-subtotal").boundingBox())!, (await checkout.boundingBox())!];
    expect(button.x).toBeGreaterThan(total.x + total.width);
    expect(Math.round(button.x + button.width)).toBe(page.viewportSize()!.width - 16);
  }
  await checkout.click();

  const order = page.getByRole("button", { name: "Buat pesanan" });
  if (phone) {
    await expect(order).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByText("Belum termasuk ongkir", { exact: true })).toBeVisible();
  }
  await chooseDestination(page);
  if (phone) {
    // A field reached by keyboard or script never ends up under the bar.
    const address = page.getByLabel(/Alamat lengkap/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await address.focus();
    const [field, bar] = [(await address.boundingBox())!, (await page.locator("[data-order-bar]").boundingBox())!];
    expect(field.y + field.height).toBeLessThanOrEqual(bar.y);
    await expect(page.getByRole("heading", { name: "Rincian pembayaran" })).toBeVisible();
    // The bar states the server's total, the same as the summary.
    const total = (await page.getByTestId("promo-total").textContent())!;
    await expect(page.locator("[data-order-bar]")).toContainText(total);
  } else {
    await expect(page.getByRole("heading", { name: "Rincian pembayaran" })).toBeHidden();
  }
  await fits(page);
});
