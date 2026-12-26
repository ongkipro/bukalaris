import { expect, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";
import { answerDialog, chooseDestination, headerMenu, inMenu, login, shipByHand, test, testPhone, evidence } from "./helpers";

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

async function buyCod(page: Page, buyerName: string) {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(buyerName);
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Kebon Sirih No. 15, Jakarta 10310");
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

async function openReturnsFromMenu(page: Page) {
  await inMenu(page, async () => {
    const nav = page.getByRole("navigation", { name: "Seller", exact: true });
    const expand = nav.getByRole("button", { name: "Buka menu Pesanan" });
    if (await expand.isVisible()) await expand.click();
    await nav.getByRole("link", { name: "Pembatalan & retur", exact: true }).click();
  });
  await expect(page).toHaveURL(/\/seller\/orders\/returns$/);
  await expect(page.getByRole("heading", { name: "Pembatalan & retur", level: 1 })).toBeVisible();
}

test("empty store shows clean empty state on /seller/orders/returns", async ({ page }, info) => {
  await login(page, "owner-b@bukalaris.local");
  await openReturnsFromMenu(page);
  await expect(page.getByText("Belum ada pembatalan atau retur")).toBeVisible();
  await evidenceAllWidths(page, info, "t169-returns-empty");
});

test("owner and staff see cancelled and returned orders with history reasons and tab filters", async ({ page }, info) => {
  const cancelledId = await buyCod(page, "Pembeli Batal");
  const returnedId = await buyCod(page, "Pembeli Retur");

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");

  // Reject the first COD order through the UI with an explicit reason.
  await page.goto(`/seller/orders/${cancelledId}`);
  await headerMenu(page, "Tolak pesanan");
  await answerDialog(page, "Alasan penolakan", "Pembeli salah pilih ukuran kaos");
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");

  // Ship the second order then mark it returned with a courier RTS reason in history.
  await page.goto(`/seller/orders/${returnedId}`);
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await page.getByRole("button", { name: "Proses pesanan" }).click();
  await shipByHand(page, `RTS-${returnedId}`);
  await expect(page.getByTestId("order-status")).toHaveText("Dikirim");
  const [{ store_id: storeId }] = await sql<{ store_id: number }[]>`select store_id from "order" where id = ${returnedId}`;
  // The move writes the goods to check (T-194), so it needs the store's context like every writer.
  await sql.begin(async (tx) => {
    await tx`select set_config('app.store_id', ${String(storeId)}, true)`;
    await tx`update "order" set status = 'returned', updated_at = now() where id = ${returnedId}`;
  });
  await sql`
    insert into order_status_history (store_id, order_id, from_status, to_status, actor_user_id, note)
    values (${storeId}, ${returnedId}, 'shipped', 'returned', 'system:provider-status', 'Penerima menolak paket saat kurir datang (status kurir)')
  `;

  await openReturnsFromMenu(page);
  const rows = page.getByTestId("return-row");
  const cancelRow = rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${cancelledId} `) }) });
  const returnRow = rows.filter({ has: page.getByRole("link", { name: new RegExp(`^#${returnedId} `) }) });
  await expect(cancelRow).toBeVisible();
  await expect(cancelRow.getByTestId("return-reason")).toContainText("Pembeli salah pilih ukuran kaos");
  await expect(returnRow).toBeVisible();
  await expect(returnRow.getByTestId("return-reason")).toContainText("Penerima menolak paket saat kurir datang");
  await expect(page.getByTestId("returns-sum")).toContainText(/^\d+ pesanan · Rp/);
  await expect(returnRow).toContainText("JNE");
  await returnRow.getByRole("button", { name: `Aksi lain untuk pesanan #${returnedId}` }).click();
  await expect(page.getByRole("menuitem", { name: "WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/62/);
  await page.keyboard.press("Escape");
  await evidenceAllWidths(page, info, "t169-returns-list");

  const tabs = page.getByRole("navigation", { name: "Filter status pembatalan dan retur" });
  await tabs.getByRole("link", { name: /^Dibatalkan/ }).click();
  await expect(page).toHaveURL(/tab=cancelled/);
  await expect(cancelRow).toBeVisible();
  await expect(returnRow).toHaveCount(0);

  await tabs.getByRole("link", { name: /^Diretur/ }).click();
  await expect(page).toHaveURL(/tab=returned/);
  await expect(returnRow).toBeVisible();
  await expect(cancelRow).toHaveCount(0);

  // Staff sees the same cancelled and returned list from the menu.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await openReturnsFromMenu(page);
  await expect(page.getByTestId("return-row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${returnedId} `) }) })).toBeVisible();
  await evidence(page, info, "t169-returns-staff");

  // T-194: the goods wait for a check, found from the overview; damaged ones never go back to stock.
  const stock = async () => (await sql<{ stock: number }[]>`select v.stock from variant v join order_line l on l.variant_id = v.id where l.order_id = ${returnedId}`)[0]!.stock;
  const before = await stock();
  await page.goto("/seller");
  await page.getByRole("link", { name: /Retur perlu dicek/ }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/returns\?tab=dicek/);
  await page.goto(`/seller/orders/${returnedId}`);
  const check = page.getByRole("form", { name: "Cek barang retur" });
  await expect(check.getByRole("button", { name: "Layak jual" })).toBeVisible();
  await evidenceAllWidths(page, info, "t194-return-check");
  await check.getByRole("button", { name: "Rusak" }).click();
  await expect(page.getByTestId("return-result")).toHaveText("Retur: 0 layak jual, 1 rusak");
  await expect(check).toHaveCount(0);
  expect(await stock()).toBe(before);
});
