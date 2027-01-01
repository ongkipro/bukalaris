import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, evidence, login, test, testPhone } from "./helpers";

// The wave 3 order screens: what one order brings (C43), the orders as CSV (C44) and stores in the console search (C22). Cancelling a booking, the
// tickets and the labels of several parcels need a store on its own courier account: t162.spec.ts.

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

async function buyCod(page: Page, buyerName: string) {
  await page.goto("/s/toko-a/produk/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(buyerName);
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

test("the owner sees what an order brings and downloads the filtered orders; staff see and get neither", async ({ page, request }, info) => {
  const buyer = `Pembeli Unduh ${Date.now()}`;
  const id = await buyCod(page, buyer);
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");

  // Unpaid is "not received yet", never an amount.
  await page.goto(`/seller/orders/${id}`);
  await expect(page.getByTestId("order-net")).toHaveText("Belum diterima");
  for (const [from, set] of [["placed", sql`confirmed_at = now()`], ["processing", sql`confirmed_at = confirmed_at`], ["shipped", sql`tracking_number = ${`W3-${id}`}`], ["completed", sql`paid_at = now()`]] as const) {
    await sql`update "order" set status = ${from}, ${set}, updated_at = now() where id = ${id}`;
  }
  await page.goto(`/seller/orders/${id}`);
  await expect(page.getByTestId("order-net")).toHaveText(/^Rp\s?\d/);
  await evidence(page, info, "w3-order-net");

  await page.goto(`/seller/orders?q=${encodeURIComponent(buyer)}`);
  await page.getByRole("button", { name: "Lainnya", exact: true }).click();
  const link = page.getByRole("menuitem", { name: "Unduh CSV" });
  await evidence(page, info, "w3-orders-export");
  const href = (await link.getAttribute("href"))!;
  const csv = await page.request.get(href);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  expect(csv.headers()["cache-control"]).toBe("no-store");
  expect(csv.headers()["content-disposition"]).toMatch(/^attachment; filename="pesanan-toko-a-\d{4}-\d{2}-\d{2}\.csv"$/);
  const lines = (await csv.text()).trimEnd().split("\r\n");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(`"${id}"`);
  expect((await page.request.head(href)).status()).toBe(405);
  const crossSite = await page.request.get(href, { headers: { "sec-fetch-site": "cross-site" }, maxRedirects: 0 });
  expect(crossSite.status()).toBe(307);
  expect((await request.get(href, { maxRedirects: 0 })).headers()["location"]).toContain("/login");

  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto(`/seller/orders/${id}`);
  await expect(page.getByTestId("order-status")).toBeVisible();
  await expect(page.getByTestId("order-net")).toHaveCount(0);
  await page.goto("/seller/orders");
  await expect(link).toHaveCount(0);
  expect((await page.request.get(href)).status()).toBe(403);
});

test("the console search finds a store and leads to the full search", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin");
  const search = async (text: string) => {
    // A key pressed before the page listens is lost, so it is pressed again until the search is open.
    await expect(async () => {
      if (!(await page.getByRole("combobox").isVisible())) await page.keyboard.press("Control+k");
      await expect(page.getByRole("combobox")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole("combobox").fill(text);
  };
  await search("toko-a");
  await expect(page.getByRole("option", { name: /toko-a · ID \d+/ })).toBeVisible();
  await evidence(page, info, "w3-console-search");
  await page.getByRole("option", { name: "Cari toko “toko-a”" }).click();
  await expect(page).toHaveURL(/\/admin\/stores\?q=toko-a$/);
  await expect(page.getByRole("combobox")).toBeHidden(); // the first palette is still closing, and would take the next fill
  await search("toko-a");
  await page.getByRole("option", { name: /toko-a · ID \d+/ }).click();
  await expect(page).toHaveURL(/\/admin\/stores\/\d+$/);
});
