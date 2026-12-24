import { expect, type Page } from "@playwright/test";
import { chooseDestination, evidence, inFilters, login, test, testPhone } from "./helpers";

/** T-177 (D-92): the figures of the home page draw their own line, the status badge is the place to change a status, and the orders have a board. */
async function buyKaos(page: Page) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

const card = (page: Page, id: number) => page.getByRole("article", { name: `Pesanan #${id}`, exact: true });
const column = (page: Page, name: string) => page.getByRole("group", { name: "Papan pesanan" }).getByRole("region", { name: new RegExp(`^${name}`) }); // the count follows the name

test("home: a figure draws its own line, and a day read with the arrow keys replaces the totals until the chart is left", async ({ page }, info) => {
  await buyKaos(page);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller?period=7d");
  const goods = page.getByTestId("kpi-goods");
  const orders = page.getByTestId("kpi-orders");
  await expect(goods).toHaveAttribute("aria-pressed", "true");
  const total = await orders.textContent();
  await orders.click();
  await expect(orders).toHaveAttribute("aria-pressed", "true");
  await expect(goods).toHaveAttribute("aria-pressed", "false");
  const chart = page.getByRole("img", { name: /^Pesanan per hari/ });
  await chart.focus();
  await page.keyboard.press("ArrowLeft"); // the last day first
  const today = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date());
  await expect(orders).toContainText(today);
  await page.keyboard.press("ArrowLeft");
  await expect(orders).not.toContainText(today);
  await evidence(page, info, "t177-home-chart");
  await chart.blur();
  await expect(orders).toHaveText(total!);
});

test("orders: the status badge confirms an order, the board moves it on by button and by dragging, and refuses any other column", async ({ page }, info) => {
  const id = await buyKaos(page);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  const row = page.getByTestId("order-row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${id} `) }) });
  await row.getByRole("button", { name: `Ubah status pesanan #${id}: Menunggu konfirmasi` }).click();
  await page.getByRole("menuitem", { name: "Konfirmasi", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(`Pesanan #${id} dikonfirmasi.`);
  await expect(row.getByText("Baru", { exact: true })).toBeVisible();

  await inFilters(page, async () => {
    await page.getByRole("navigation", { name: "Tampilan" }).getByRole("link", { name: "Papan" }).click();
    await expect(page).toHaveURL(/[?&]view=board/);
  });
  await page.goto(`/seller/orders?view=board&q=${id}`); // a column holds its ten oldest
  await expect(column(page, "Siap diproses").getByRole("article", { name: `Pesanan #${id}`, exact: true })).toBeVisible();
  await evidence(page, info, "t177-board");
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await card(page, id).dragTo(column(page, "Dikirim")); // not its next step: nothing happens
    await expect(column(page, "Siap diproses").getByRole("article", { name: `Pesanan #${id}`, exact: true })).toBeVisible();
    await card(page, id).dragTo(column(page, "Siap dikirim"));
  } else {
    await card(page, id).getByRole("button", { name: `Proses pesanan #${id}` }).click();
  }
  await expect(page.getByRole("status")).toHaveText(`Pesanan #${id} mulai diproses.`);
  await expect(page).toHaveURL(/view=board/); // the step returns to the board
  await expect(column(page, "Siap dikirim").getByRole("article", { name: `Pesanan #${id}`, exact: true })).toBeVisible();
  // The parcel needs a waybill, so the card opens the order instead of moving by itself.
  await card(page, id).getByRole("link", { name: `Kirim pesanan #${id}` }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/orders/${id}(\\?back=[^#]*)?#actions$`));
});

test("orders by keyboard: the arrows walk the rows, X ticks only inside the list, Enter opens, and no single letter acts on the page", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "keys are for the wide list");
  const older = await buyKaos(page);
  const newer = await buyKaos(page);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  const link = (id: number) => page.getByTestId("order-row").getByRole("link", { name: new RegExp(`^#${id} `) });
  const focusedRow = page.locator('tr[data-href]:has(a:focus)');
  await expect(link(newer)).toBeVisible();
  for (const key of ["c", "/", "x", "j"]) await page.keyboard.press(key); // outside the list a letter does nothing
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(focusedRow).toHaveCount(0);
  await expect(async () => {
    await page.keyboard.press("ArrowDown"); // the newest order is the first row
    await expect(focusedRow).toHaveAttribute("data-href", `/seller/orders/${newer}`, { timeout: 500 });
  }).toPass();
  await page.keyboard.press("j");
  await expect(focusedRow).toHaveAttribute("data-href", `/seller/orders/${older}`);
  await page.keyboard.press("ArrowUp");
  await expect(focusedRow).toHaveAttribute("data-href", `/seller/orders/${newer}`);
  // Shift ticks the range the arrow walks over, and lets go what it leaves again.
  const box = (id: number) => page.getByLabel(`Pilih pesanan #${id}`, { exact: true });
  await page.keyboard.press("Shift+ArrowDown");
  await expect(box(newer)).toBeChecked();
  await expect(box(older)).toBeChecked();
  await expect(page.getByTestId("bulk-bar")).toContainText("2 dipilih di halaman ini");
  await page.keyboard.press("Shift+ArrowUp");
  await expect(box(older)).not.toBeChecked();
  await expect(box(newer)).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0);
  await box(newer).click();
  await box(older).click({ modifiers: ["Shift"] });
  await expect(page.getByTestId("bulk-bar")).toContainText("2 dipilih di halaman ini");
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Batal pilih" }).click();
  // Back from the order, its row has the focus again.
  await link(newer).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/seller/orders/${newer}$`));
  await page.goBack();
  await expect(focusedRow).toHaveAttribute("data-href", `/seller/orders/${newer}`);
});
