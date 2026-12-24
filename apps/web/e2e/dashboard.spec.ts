import { expect, type Page } from "@playwright/test";
import { chooseDestination, evidence, inMenu, login, openPeriods, testPhone, test } from "./helpers";

/**
 * T-41, T-180 — Seller overview at /seller: period switcher (WIB), figures and drill down, the flow of orders and their next step (D-105),
 * the "new orders" button, best sellers, empty state; owner and staff; nav active state only on the exact path.
 * Toko B (seed) has no pickup area so it can never have orders → its dashboard is the empty state.
 */

const nav = (page: Page) => page.getByRole("navigation", { name: "Seller", exact: true });
const periods = (page: Page) => page.getByRole("navigation", { name: "Periode" });

/** One COD order for Toko A through the hosted checkout, as a buyer would. */
async function placeCodOrder(page: Page) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1 RT 02 RW 05, Jakarta 10310");
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
}

test("empty store: explicit empty state, every queue finished, no list without orders", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await page.goto("/seller");
  await expect(page.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
  await inMenu(page, () => expect(nav(page).getByRole("link", { name: "Ringkasan" })).toHaveAttribute("aria-current", "page"));
  // The store never had an order: one line says so, no period with zeros and no "all done".
  await expect(page.getByText(/Belum ada pesanan hari ini|semua pesanan sudah beres/)).toHaveCount(0);
  await expect(page.getByTestId("flow-confirm")).toHaveText(/^0/);
  await expect(page.getByTestId("kpi-orders")).toHaveCount(0);
  await expect(page.getByTestId("work-done")).toHaveText("Pesanan pertamamu muncul di sini.");
  await expect(page.getByTestId("flow-order")).toHaveCount(0);
  await evidence(page, info, "97-dashboard-empty");
  // An address that names a period still answers for it.
  await page.goto("/seller?period=30d");
  await openPeriods(page);
  await expect(periods(page).getByRole("link", { name: "30 hari" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Belum ada pesanan dalam 30 hari terakhir")).toBeVisible();
});

test("owner: a new COD order shows in the KPIs and in the flow; period switch by keyboard; staff sees the same", async ({ page }, info) => {
  await placeCodOrder(page);

  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller");
  await expect(page.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("period-range")).toHaveText(/^Periode: Hari ini · \d+ \S+ WIB$/);
  // At least this order waits, and its stage is the open one; the link to the list works without JavaScript too.
  const stage = page.getByTestId("flow-confirm").getByRole("link", { name: /^[1-9]\d* Konfirmasi$/ });
  await expect(stage).toHaveAttribute("href", "/seller/orders?tab=konfirmasi");
  await expect(stage).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("flow-order")).toContainText("Rp");
  await expect(page.getByTestId("kpi-orders")).toBeVisible();
  await expect(page.getByTestId("kpi-goods")).toContainText("Rp");
  await expect(page.getByTestId("kpi-goods")).toContainText("Nilai barang");
  await expect(page.getByRole("region", { name: "Penjualan", exact: true })).toContainText("Termasuk yang belum dibayar"); // the figure is not money received
  // T-89: the new COD order is outstanding cash, inside the gross value of the period.
  await expect(page.getByTestId("money-states")).toContainText("COD belum masuk");
  await expect(page.getByTestId("money-order-value")).toContainText("Rp");
  const counted = await page.getByTestId("kpi-orders").locator("span").nth(1).textContent();
  await expect(page.getByTestId("money-states")).toContainText(`${counted} pesanan`); // the same orders as in the sales panel: cancelled ones are in neither
  await expect(page.getByTestId("dashboard-collected")).toContainText("Dari pesanan di periode ini");
  // A figure opens exactly the orders it counts.
  await expect(page.getByTestId("money-states").getByRole("link", { name: `${counted} pesanan` })).toHaveAttribute("href", /^\/seller\/orders\?period=(\d{4}-\d{2}-\d{2})\.\.\1&counted=1$/);
  await expect(page.getByTestId("home-export")).toHaveAttribute("href", "/seller/analytics/export?period=today");
  await expect(page.getByTestId("kpi-shipping")).toContainText("Rp");
  await expect(page.getByTestId("kpi-cod-confirmed")).toContainText("COD dikonfirmasi");
  await expect(page.getByRole("region", { name: "Paling laku hari ini" }).getByRole("link", { name: "Kaos Katun Basic" })).toBeVisible();
  await expect(page.getByTestId("fact-source")).toContainText(/[1-9]\d* pesanan hari ini/);
  await expect(page.getByRole("img", { name: /^Nilai barang per jam/ })).toBeVisible(); // one day is drawn hour by hour
  await evidence(page, info, "98-dashboard-today");

  // Keyboard: focus the active period link, Tab to "7 hari", Enter switches the period (URL state).
  await openPeriods(page);
  await periods(page).getByRole("link", { name: "Hari ini" }).focus();
  await page.keyboard.press("Tab");
  await expect(periods(page).getByRole("link", { name: "7 hari" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/seller\?period=7d$/);
  await openPeriods(page);
  await expect(periods(page).getByRole("link", { name: "7 hari" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("period-range")).toContainText("7 hari");
  await expect(page.getByTestId("period-range")).toContainText("WIB");
  await expect(page.getByTestId("kpi-orders")).toBeVisible();
  await evidence(page, info, "99-dashboard-7d");

  // Nav: "Ringkasan" is current only on /seller itself.
  await page.getByTestId("flow-open").getByRole("link", { name: /^Lihat \d+ / }).or(page.getByTestId("flow-order").getByRole("heading").getByRole("link")).first().click();
  await expect(page).toHaveURL(/\/seller\/orders(\?tab=konfirmasi|\/\d+)$/);
  await inMenu(page, () => expect(nav(page).getByRole("link", { name: "Ringkasan" })).not.toHaveAttribute("aria-current", "page"));
  await inMenu(page, () => expect(nav(page).getByRole("link", { name: "Pesanan", exact: true })).toHaveAttribute("aria-current", "page"));

  // Unknown period falls back to today instead of erroring.
  await page.goto("/seller?period=year");
  await openPeriods(page);
  await expect(periods(page).getByRole("link", { name: "Hari ini" })).toHaveAttribute("aria-current", "page");

  // Staff reads the same overview (orders.read is owner + staff).
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller");
  await expect(page.getByRole("heading", { name: "Ringkasan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("kpi-orders")).toBeVisible();
});

test("drill down, new orders and the next step: a day opens hour by hour, rows move only when asked, an order is confirmed on the page", async ({ page, browser }, info) => {
  await placeCodOrder(page);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.clock.install();
  await page.goto("/seller?period=7d");
  const inStage = async (stage: string) => Number((await page.getByTestId(`flow-${stage}`).getByRole("link").first().textContent())!.match(/^\d+/)![0]);
  const [confirm, process] = [await inStage("confirm"), await inStage("process")];
  expect(confirm).toBeGreaterThan(0);

  const buyer = await browser.newContext();
  await placeCodOrder(await buyer.newPage());
  await buyer.close();
  await page.clock.runFor(61_000);
  const more = page.getByTestId("new-orders");
  await expect(more).toContainText("1 pesanan baru, muat ulang");
  expect(await inStage("confirm")).toBe(confirm); // nothing moved by itself
  await more.click();
  await expect(more).toHaveCount(0);
  await expect.poll(() => inStage("confirm")).toBe(confirm + 1);
  await expect(page.getByTestId("flow-confirm").getByRole("link").first()).toBeFocused();

  // A stage and an order open in place.
  await page.getByTestId("flow-done").getByRole("link").first().click();
  await expect(page.getByTestId("flow-done").getByRole("link").first()).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/\/seller\?period=7d$/);
  await page.getByTestId("flow-confirm").getByRole("link").first().click();
  const opened = page.getByTestId("flow-order");
  const first = await opened.getAttribute("aria-label");
  await page.getByRole("link", { name: /pesanan #\d+.*Cek COD/ }).filter({ visible: true }).last().click();
  await expect(opened).not.toHaveAttribute("aria-label", first!);

  // After a step the next order of the stage is open, with the focus on it.
  const id = (await opened.getAttribute("aria-label"))!.replace("Pesanan #", "");
  await opened.getByRole("button", { name: `Konfirmasi pesanan #${id}` }).click();
  await expect(page.getByRole("status").filter({ hasText: `Pesanan #${id} dikonfirmasi.` })).toBeVisible();
  await expect(page).toHaveURL(/\/seller\?period=7d&/); // the period stays
  await expect.poll(async () => [await inStage("confirm"), await inStage("process")]).toEqual([confirm, process + 1]);
  await expect(opened).not.toHaveAttribute("aria-label", `Pesanan #${id}`);
  await expect(page.getByTestId("flow-open").locator(":focus")).toHaveCount(1);
  await evidence(page, info, "t180-home-recent");

  await page.getByRole("img", { name: /^Nilai barang per hari/ }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/seller\?from=(\d{4}-\d{2}-\d{2})&to=\1&dari=7d$/);
  await expect(page.getByRole("img", { name: /^Nilai barang per jam/ })).toBeVisible();
  await page.getByRole("link", { name: "Kembali ke 7 hari" }).click();
  await expect(page).toHaveURL(/\/seller\?period=7d$/);
});
