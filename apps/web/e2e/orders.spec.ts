import { expect, type Page } from "@playwright/test";
import { answerDialog, changeStock, chooseDestination, headerMenu, login, shipByHand, test, testPhone, evidence } from "./helpers";

/** Phone of the most recent buyKaos() order (fresh per order: checkout rate-limits per phone). */
let phone = "";

/** Buyer places a COD/transfer order for the seeded "Kaos Katun Basic" variant; returns the order id. */
async function buyKaos(page: Page, variant: "M" | "L", qty: number, payment: "cod" | "manual_transfer") {
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  await page.getByRole("radio", { name: new RegExp(`^${variant}\\b`) }).check();
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill(String(qty));
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Budi Santoso");
  phone = testPhone();
  await page.getByLabel("Nomor HP").fill(phone);
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await page.locator(`input[name="paymentMethod"][value="${payment}"]`).check();
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const id = (await page.getByTestId("order-id").textContent())!.replace("#", "");
  expect(id).toMatch(/^[0-9]+$/);
  return id;
}

const inventoryRow = (page: Page, variant: string) =>
  page.getByRole("row").filter({ hasText: "Kaos Katun Basic" }).filter({ hasText: `· ${variant}` });
const stockOf = async (page: Page, variant: string) => {
  await page.goto("/seller/inventory");
  return Number(await inventoryRow(page, variant).getByTestId("stock").textContent());
};

test("buyer places an order → seller sees it, processes, ships and completes it", async ({ page }, info) => {
  const id = await buyKaos(page, "M", 1, "cod");

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  await expect(page.getByRole("heading", { name: "Pesanan", level: 1 })).toBeVisible();
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${id} `) }) });
  await expect(row.getByText("Menunggu konfirmasi")).toBeVisible(); // T-35: COD waits for the seller
  await evidence(page, info, "30-seller-orders");

  // Status filter keeps only matching orders.
  await page.getByRole("link", { name: "Selesai" }).click();
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name: new RegExp(`^#${id} `) }) })).toHaveCount(0);
  await page.getByRole("link", { name: /^Semua/ }).click();
  await row.getByRole("link", { name: new RegExp(`^#${id} `) }).click();

  await expect(page.getByRole("heading", { name: `Pesanan #${id}` })).toBeVisible();
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await expect(page.getByText("Budi Santoso")).toBeVisible();
  await expect(page.getByText(phone)).toBeVisible();
  await expect(page.getByText(/Kaos Katun Basic · M/)).toBeVisible();
  await expect(page.getByTestId("order-total")).toHaveText("Rp 106.500"); // 89.000 + COD ongkir 17.500
  await evidence(page, info, "31-seller-order-new");

  await page.getByRole("button", { name: "Proses pesanan" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(page.getByTestId("order-status")).toHaveText("Diproses");

  await shipByHand(page, `JNE-${id}-${info.project.name}`);
  await expect(page.getByTestId("order-status")).toHaveText("Dikirim");
  await expect(page.getByTestId("tracking")).toHaveText(`JNE-${id}-${info.project.name}`);
  // Cancel is no longer offered once shipped.
  await page.getByRole("button", { name: "Lainnya", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Cetak slip" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Batalkan pesanan" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await evidence(page, info, "32-seller-order-shipped");

  // T-37 (D-14): the seller can no longer mark an order completed: delivery comes from the courier (or a four-eyes manual completion in the
  // Owner console), because completion releases the seller's money. Nothing is left for the seller to do after shipping.
  await expect(page.getByRole("button", { name: "Tandai selesai" })).toHaveCount(0);
  const history = page.getByTestId("order-timeline").getByRole("listitem").filter({ hasText: /Pesanan dibuat|oleh / });
  await expect(history).toHaveCount(4); // created + confirm + process + ship
  await expect(history.first()).toContainText("Dikirim");
  // Nothing left to do for the order; a fresh status link for the buyer can still be made (T-181).
  await expect(page.getByRole("main").getByRole("button", { name: /^(Konfirmasi|Proses|Kirim|Booking) / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Buat tautan status" })).toBeVisible();

  // Another store's owner cannot open this order (TEN-1, browser path).
  await page.context().clearCookies();
  await login(page, "owner-b@bukalaris.local");
  expect((await page.goto(`/seller/orders/${id}`))?.status()).toBe(404);
  await page.goto("/seller/orders");
  await expect(page.getByText(`#${id}`)).toHaveCount(0);
});

test("seller confirms a COD order, cancels it (stock returns once) and adjusts inventory", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  const before = await stockOf(page, "L");

  const id = await buyKaos(page, "L", 2, "cod");
  expect(await stockOf(page, "L")).toBe(before - 2);

  await page.goto(`/seller/orders/${id}`);
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");

  // Cancelling asks for its reason; leaving the dialog, or an empty reason, changes nothing.
  await headerMenu(page, "Batalkan pesanan");
  const dialog = page.getByRole("alertdialog");
  await dialog.locator("[data-confirm]").click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await headerMenu(page, "Batalkan pesanan");
  await answerDialog(page, "Alasan pembatalan", "Pembeli minta batal via WA");
  await expect(page.getByTestId("order-status")).toHaveText("Dibatalkan");
  await expect(page.getByText("Pembeli minta batal via WA")).toBeVisible();
  await expect(page.getByRole("region", { name: "Kirim paket" })).toHaveCount(0);
  await evidence(page, info, "33-seller-order-cancelled");

  expect(await stockOf(page, "L")).toBe(before);
  const log = page.getByRole("region", { name: "Riwayat penyesuaian" }).getByRole("listitem").first();
  await expect(log).toContainText("+2");
  await expect(log).toContainText(`pesanan #${id}`);

  // Manual adjustment: +3 with a reason, then an over-decrement is rejected and leaves stock intact.
  const row = inventoryRow(page, "L");
  await changeStock(page, row, "Tambah", 3, "Restock supplier");
  await expect(row).toContainText(`${before.toLocaleString("id-ID")} jadi ${(before + 3).toLocaleString("id-ID")}`);
  await expect(inventoryRow(page, "L").getByTestId("stock")).toHaveText(String(before + 3));
  await evidence(page, info, "34-seller-inventory");

  // One more than the current stock, so it over-decrements whatever the seeded level is.
  await changeStock(page, inventoryRow(page, "L"), "Kurang", before + 3 + 1, "Salah hitung");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Stok tidak cukup");
  await page.keyboard.press("Escape");
  await expect(inventoryRow(page, "L").getByTestId("stock")).toHaveText(String(before + 3));
});

test("the shelf count saves many variants at once and refuses a row whose stock changed since it was shown; low stock has its own tab (T-181)", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  const [m, l] = [await stockOf(page, "M"), await stockOf(page, "L")];
  await page.getByRole("link", { name: "Hitung stok" }).click();
  await expect(page.getByRole("heading", { name: "Hitung stok", level: 1 })).toBeVisible();
  const row = (variant: string) => page.getByRole("row").filter({ hasText: "Kaos Katun Basic" }).filter({ has: page.getByText(new RegExp(`^${variant}( |$)`)) });
  const field = (variant: string) => row(variant).getByRole("textbox");
  await field("M").fill("4");
  await field("L").fill(String(l + 2));

  // Meanwhile the stock of L changes in another tab.
  const other = await page.context().newPage();
  await other.goto("/seller/inventory");
  await changeStock(other, inventoryRow(other, "L"), "Tambah", 1, "Barang datang");
  await expect(inventoryRow(other, "L").getByTestId("stock")).toHaveText(String(l + 1));
  await other.close();

  await page.getByRole("button", { name: "Simpan hasil hitung" }).click();
  await expect(page.getByRole("status").filter({ hasText: "stok disimpan" })).toContainText("1 stok disimpan. 1 belum");
  const changed = `Tadi diisi ${(l + 2).toLocaleString("id-ID")}, stok berubah jadi ${(l + 1).toLocaleString("id-ID")}. Hitung lagi.`;
  await expect(row("L")).toContainText(changed);
  await expect(field("L")).toHaveValue(""); // the old number cannot be sent again by accident
  await expect(field("M")).toHaveValue("");
  await evidence(page, info, "t181-stock-count");
  // Saving again without a new count writes nothing, and the warning outlives the error.
  await page.getByRole("button", { name: "Simpan hasil hitung" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Isi hasil hitung minimal satu varian.");
  await expect(row("L")).toContainText(changed);
  await expect(row("L").getByTestId("count-seen")).toHaveText((l + 1).toLocaleString("id-ID"));
  await field("L").fill(String(l));
  await page.getByRole("button", { name: "Simpan hasil hitung" }).click();
  await expect(page.getByRole("status").filter({ hasText: "stok disimpan" })).toHaveText("1 stok disimpan.");

  await page.getByRole("link", { name: "Selesai" }).click();
  await page.getByRole("navigation", { name: "Filter inventaris" }).getByRole("link", { name: /^Menipis/ }).click();
  await expect(page).toHaveURL(/tab=menipis/);
  await expect(page.getByText("Sisa 5 atau kurang, atau habis dalam 14 hari.")).toBeVisible();
  await expect(inventoryRow(page, "M").getByTestId("stock")).toHaveText("4");
  await expect(inventoryRow(page, "L")).toHaveCount(l >= 1 && l <= 5 ? 1 : 0);
  await evidence(page, info, "t181-low-stock");

  // Later specs buy these variants: the seeded levels come back the same way.
  await page.goto("/seller/inventory?mode=hitung");
  await field("M").fill(String(m));
  await page.getByRole("button", { name: "Simpan hasil hitung" }).click();
  await expect(page.getByRole("status").filter({ hasText: "stok disimpan" })).toHaveText("1 stok disimpan.");
});
