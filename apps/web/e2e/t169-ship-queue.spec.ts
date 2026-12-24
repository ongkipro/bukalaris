import { expect, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, chooseFilter, evidence, inMenu, login, test, testPhone } from "./helpers";

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

async function evidenceAllWidths(page: Page, info: TestInfo, step: string) {
  await evidence(page, info, step);
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 390, height: 844 });
    await evidence(page, info, `${step}-w390`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

async function buyCod(page: Page, buyerName: string, qty = 1) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill(String(qty));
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

async function openShipFromMenu(page: Page) {
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    const expand = nav.getByRole("button", { name: "Buka menu Pesanan" });
    if (await expand.isVisible()) await expand.click();
    await nav.getByRole("link", { name: "Pengiriman massal", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/orders\/ship$/);
  await expect(page.getByRole("heading", { name: "Pengiriman massal", level: 1 })).toBeVisible();
}

test("empty store shows clean empty state on /seller/orders/ship", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await openShipFromMenu(page);
  await expect(page.getByText("Tidak ada paket yang menunggu dikirim")).toBeVisible();
  await evidenceAllWidths(page, info, "t169-ship-empty");
});

test("owner and staff use bulk shipping queue: FIFO order, state tabs, courier filter, problem reason, and multi-select booking/slips", async ({ page }, info) => {
  const firstId = await buyCod(page, "Antrean Pertama", 2);
  const secondId = await buyCod(page, "Antrean Kedua", 1);

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");

  // Confirm both orders so they enter the shipping queue (`placed` -> `needs_booking`).
  for (const id of [firstId, secondId]) {
    await page.goto(`/seller/orders/${id}`);
    await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
    await expect(page.getByTestId("order-status")).toHaveText("Baru");
  }

  // Simulate a failed shipment on the second order so the `problem` tab and reason text are rendered from real rows.
  const [{ store_id: storeId }] = await sql<{ store_id: number }[]>`select store_id from "order" where id = ${secondId}`;
  const [{ id: ownerId }] = await sql<{ id: string }[]>`select id from "user" where email = 'owner-a@bukalaris.local'`;
  await sql`
    insert into shipment (store_id, order_id, requested_by, courier_code, origin_area_id, destination_area_id, weight_kg, cod_amount, status, last_error)
    values (${storeId}, ${secondId}, ${ownerId}, 'JNE', 'a1a1a1a1a1a1a1a1a1a1a1a1', 'a2a2a2a2a2a2a2a2a2a2a2a2', 1, 106500, 'failed', 'Saldo akun kurir tidak mencukupi untuk booking')
  `;

  // The queue opens on what waits for a booking; everything is one tab away.
  await openShipFromMenu(page);
  const rows = page.getByTestId("ship-row");
  const tabs = page.getByRole("navigation", { name: "Filter status pengiriman" });
  await expect(tabs.getByRole("link", { name: /Perlu booking/ })).toHaveAttribute("aria-current", /page|true/);
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${secondId} `) }) })).toHaveCount(0);
  await tabs.getByRole("link", { name: /^Semua/ }).click();
  await expect(page).toHaveURL(/state=all/);
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) })).toBeVisible();
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${secondId} `) }) })).toBeVisible();

  // FIFO ordering: the older order must appear above the newer one.
  const numbers = (await rows.getByRole("link", { name: /^#\d+ / }).allTextContents()).map((t) => t.split(" ")[0]);
  const posFirst = numbers.indexOf(`#${firstId}`);
  const posSecond = numbers.indexOf(`#${secondId}`);
  expect(posFirst).toBeGreaterThanOrEqual(0);
  expect(posSecond).toBeGreaterThan(posFirst);

  // Parcel metadata: items, weight, area, COD amount, and problem reason.
  const firstRow = rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) });
  await expect(firstRow.getByTestId("ship-parcel")).toContainText("2 barang · 2 kg");
  await expect(firstRow.getByTestId("ship-area")).toContainText("Menteng");
  await expect(firstRow.getByTestId("ship-cod")).toContainText("Rp");

  const secondRow = rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${secondId} `) }) });
  await expect(secondRow.getByTestId("ship-queue-state")).toHaveText("Perlu perhatian");
  // The row tells where the booking stands and leads to the order, which tells why.
  await expect(secondRow.getByTestId("ship-reason")).toHaveText("Booking gagal");
  await evidenceAllWidths(page, info, "t169-ship-queue");
  await secondRow.getByTestId("ship-reason").click();
  await expect(page.getByTestId("shipment-error")).toContainText("Saldo akun kurir tidak mencukupi");
  await page.goto("/seller/orders/ship");

  // State tabs filter rows cleanly.
  await tabs.getByRole("link", { name: /Perlu perhatian/ }).click();
  await expect(page).toHaveURL(/state=problem/);
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${secondId} `) }) })).toBeVisible();
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) })).toHaveCount(0);

  // A parcel the courier could not deliver says so, with the time of that report; without a time none is shown.
  await sql`update shipment set status = 'problem', provider_order_id = ${`E2E-PROBLEM-${secondId}`}, provider_status = 'UNDELIVERED', provider_status_at = '2026-12-20T03:00:00Z', last_error = null where order_id = ${secondId}`;
  await page.reload();
  await expect(secondRow.getByTestId("ship-reason")).toHaveText("Gagal diantar, kurir akan mencoba lagi");
  await expect(secondRow.getByTestId("ship-problem-at")).toHaveText("sejak 20 Des 2026");
  await secondRow.getByRole("button", { name: `Aksi lain untuk pesanan #${secondId}` }).click();
  await expect(page.getByRole("menuitem", { name: "WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/62812\d+\?text=/);
  await page.keyboard.press("Escape");
  await evidence(page, info, "t169-ship-problem");
  await sql`update shipment set provider_status = 'PICKUP FAILED', provider_status_at = null where order_id = ${secondId}`;
  await page.reload();
  await expect(secondRow.getByTestId("ship-reason")).toHaveText("Pickup gagal");
  await expect(secondRow.getByTestId("ship-problem-at")).toHaveCount(0);

  // A parcel that comes back and one that stands still have a tab each, with the age of the last courier update.
  for (const [status, tab] of [["RETURN IN PROGRESS", "Balik ke toko"], ["ON TRANSIT", "Tidak bergerak"]] as const) {
    await sql`update shipment set status = 'in_transit', provider_status = ${status}, provider_status_at = now() - interval '5 days 1 hour' where order_id = ${secondId}`;
    await page.reload();
    await tabs.getByRole("link", { name: new RegExp(tab) }).click();
    await expect(secondRow.getByTestId("ship-queue-state")).toHaveText(tab);
    await expect(secondRow.getByTestId("ship-last-update")).toHaveText("kabar terakhir 5 hari 1 jam lalu");
    await evidence(page, info, `t187-ship-${status === "ON TRANSIT" ? "stuck" : "returning"}`);
  }

  await tabs.getByRole("link", { name: /Perlu booking/ }).click();
  await expect(page).toHaveURL(/state=needs_booking/);
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) })).toBeVisible();

  // Courier filter via ListToolbar.
  await chooseFilter(page, "Kurir", "JNE Express");
  await expect(page).toHaveURL(/courier=JNE/);
  await expect(rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) })).toBeVisible();

  // One press ticks every row that needs a booking.
  await page.getByRole("button", { name: "Pilih semua yang perlu booking" }).click();
  await expect(page.getByLabel(`Pilih pesanan #${firstId}`, { exact: true })).toBeChecked();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Batal pilih" }).click();

  // Multi-select opens the bulk action bar, booking panel, and packing slips.
  await page.getByLabel(`Pilih pesanan #${firstId}`, { exact: true }).check();
  const bulkBar = page.getByTestId("bulk-bar");
  await expect(bulkBar).toContainText("1 dipilih");
  await bulkBar.getByRole("button", { name: "Booking" }).click();
  await expect(page.getByRole("heading", { name: "Booking 1 pesanan" })).toBeVisible();
  await page.getByRole("button", { name: "Tutup" }).click();

  await bulkBar.getByRole("button", { name: "Cetak slip" }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/orders/print\\?ids=${firstId}$`));
  await expect(page.getByRole("heading", { name: "Slip pengemasan" })).toBeVisible();

  // Staff has `orders.fulfill` and opens the same queue from the menu.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await openShipFromMenu(page);
  await expect(page.getByTestId("ship-row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${firstId} `) }) })).toBeVisible();
  await evidence(page, info, "t169-ship-staff");
});
