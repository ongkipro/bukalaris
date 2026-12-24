import { expect, type Page, type TestInfo } from "@playwright/test";
import { answerDialog, chooseDestination, headerMenu, inMenu, login, test, testPhone, evidence } from "./helpers";

async function evidenceAllWidths(page: Page, info: TestInfo, step: string) {
  await evidence(page, info, step);
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 390, height: 844 });
    await evidence(page, info, `${step}-w390`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

async function buyCod(page: Page, buyerName: string, phone: string, email?: string) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(buyerName);
  await page.getByLabel("Nomor HP").fill(phone);
  if (email) await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel("Alamat lengkap").fill("Jl. Sabang No. 8 RT 03 RW 04, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

async function openCustomersFromMenu(page: Page) {
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    await nav.getByRole("link", { name: "Pelanggan", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/customers$/);
  await expect(page.getByRole("heading", { name: "Pelanggan", level: 1 })).toBeVisible();
}

test("empty store shows empty state on /seller/customers", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await openCustomersFromMenu(page);
  await expect(page.getByText("Belum ada pelanggan")).toBeVisible();
  await evidenceAllWidths(page, info, "t166-customers-empty");
});

test("owner and staff browse customers by segment, search, sort, open numeric detail URL, and /seller/customers/carts stays intact", async ({ page }, info) => {
  const phoneA = testPhone();
  const phoneAIntl = `+62${phoneA.slice(1)}`;
  const tag = info.project.name.replace(/[^a-z0-9]/gi, "");
  const nameA = `Dewi Pelanggan ${tag}`;
  const firstOrderA = await buyCod(page, nameA, phoneA, `dewi-${tag}@example.com`);
  await buyCod(page, nameA, phoneAIntl, `dewi-${tag}@example.com`);

  const phoneB = testPhone();
  const nameB = `Rudi Berisiko ${tag}`;
  const riskyOrder = await buyCod(page, nameB, phoneB);

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");

  // Reject Rudi's COD order so he lands in the `Berisiko COD` segment.
  await page.goto(`/seller/orders/${riskyOrder}`);
  await headerMenu(page, "Tolak pesanan");
  await answerDialog(page, "Alasan penolakan", "Tidak bisa dihubungi untuk konfirmasi");
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");

  await openCustomersFromMenu(page);
  const rows = page.getByTestId("customer-row");
  await expect(rows.filter({ hasText: nameA })).toBeVisible();
  await expect(rows.filter({ hasText: nameB })).toBeVisible();
  await evidenceAllWidths(page, info, "t166-customers-list");

  // URL hygiene: every customer link carries only the numeric id, never a phone number.
  const linkA = rows.filter({ hasText: nameA }).getByRole("link", { name: nameA, exact: true });
  const hrefA = await linkA.getAttribute("href");
  expect(hrefA).toBe(`/seller/customers/${firstOrderA}`);
  expect(hrefA).not.toContain(phoneA.slice(-6));

  // Segment tab filtering.
  const tabs = page.getByRole("navigation", { name: "Filter segmen pelanggan" });
  await tabs.getByRole("link", { name: /^Berisiko COD/ }).click();
  await expect(page).toHaveURL(/segment=risky/);
  await expect(page.getByTestId("segment-description")).toBeVisible();
  await expect(rows.filter({ hasText: nameB })).toBeVisible();
  await expect(rows.filter({ hasText: nameA })).toHaveCount(0);

  // Back to all, sort by order count, and live search by phone.
  await tabs.getByRole("link", { name: /^Semua/ }).click();
  await expect(page).not.toHaveURL(/segment=/); // the new page is in place, so the menu it opens is not replaced
  if ((page.viewportSize()?.width ?? 0) >= 1024) await page.getByRole("columnheader", { name: "Pesanan", exact: true }).getByRole("link").click();
  else {
    await page.getByRole("button", { name: /^Urutkan:/ }).click(); // the only control of this list, so it stands in the toolbar itself
    await page.getByRole("menuitem", { name: "Pesanan terbanyak" }).click();
  }
  await expect(page).toHaveURL(/sort=orders/);
  await expect(page.locator("th[aria-sort]")).toHaveCount(1);

  await page.getByRole("textbox", { name: "Cari pelanggan" }).fill(nameA);
  await expect(page).toHaveURL(/q=/);
  await expect(rows.filter({ hasText: nameA })).toBeVisible();
  await expect(rows.filter({ hasText: nameB })).toHaveCount(0);

  // Open detail page: facts, phone tel: link, areas, orders.
  await rows.filter({ hasText: nameA }).getByRole("link", { name: nameA, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/customers/${firstOrderA}\\?back=`));
  await expect(page.getByRole("heading", { name: nameA, level: 1 })).toBeVisible();
  await expect(page.getByTestId("customer-phone-link")).toHaveAttribute("href", /^tel:\+?\d+$/);
  await expect(page.getByTestId("buyer-whatsapp")).toHaveAttribute("href", /^https:\/\/wa\.me\/62\d+/);
  await expect(page.getByTestId("customer-area")).toContainText("Menteng"); // one area: no panel of its own
  await expect(page.getByTestId("customer-order-row")).toHaveCount(2);
  await evidenceAllWidths(page, info, "t166-customer-detail");
  // T-192: back to the same search and sort; from the whole list the next customer is one step away.
  await page.getByRole("link", { name: "Semua pelanggan" }).click();
  await expect(page).toHaveURL(/sort=orders/);
  await expect(page.getByRole("textbox", { name: "Cari pelanggan" })).toHaveValue(nameA);
  await page.goto("/seller/customers");
  const second = await rows.nth(1).getByRole("link").first().innerText();
  await rows.first().getByRole("link").first().click();
  await page.getByRole("navigation", { name: "Sebelum dan sesudah" }).getByRole("link").last().click();
  await expect(page.getByRole("heading", { name: second, level: 1 })).toBeVisible();

  // Phone-like URL segment is never resolved (404).
  expect((await page.goto(`/seller/customers/${phoneA}`))?.status()).toBe(404);
  // Existing abandoned carts page under /seller/customers/carts keeps working.
  await page.goto("/seller/customers/carts");
  await expect(page.getByRole("heading", { name: "Keranjang tertinggal", level: 1 })).toBeVisible();

  // Foreign store owner cannot read Toko A's customer detail (404).
  await page.context().clearCookies();
  await login(page, "owner-b@bukalaris.local");
  expect((await page.goto(`/seller/customers/${firstOrderA}`))?.status()).toBe(404);

  // Staff opens both the list and detail page cleanly.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await openCustomersFromMenu(page);
  await expect(page.getByTestId("customer-row").filter({ hasText: nameA })).toBeVisible();
  await page.goto(`/seller/customers/${firstOrderA}`);
  await expect(page.getByRole("heading", { name: nameA, level: 1 })).toBeVisible();
  await evidence(page, info, "t166-customer-staff");
});
