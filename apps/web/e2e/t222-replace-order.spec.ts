import { expect } from "@playwright/test";
import { headerMenu, login, evidence, test, testPhone } from "./helpers";

// T-222 "Ubah pesanan": an open order is changed in the form of chat orders; both orders and the buyer's page say which one counts.

test("a member changes an open order: the new total beside the old one, one replacement, and the old order leads to it", async ({ page, browser, baseURL }, info) => {
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/orders/new?cari=Kaos+Katun+Basic&q=menteng");
  await page.getByRole("link", { name: /^Tambah Kaos Katun Basic/ }).first().click();
  await page.getByRole("link", { name: /^Pilih Menteng/ }).click();
  await page.getByLabel("Nama", { exact: true }).fill("Pembeli Berubah");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
  await page.getByRole("radio", { name: /JNE/ }).check();
  await page.getByRole("radio", { name: "Bayar di tempat (COD)" }).check();
  const before = (await page.getByTestId("chat-order-total").textContent())!;
  await page.getByRole("button", { name: "Catat pesanan" }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat$/);
  const old = page.url().match(/orders\/(\d+)/)![1]!;

  await headerMenu(page, "Ubah pesanan");
  await expect(page.getByRole("heading", { name: `Ubah pesanan #${old}`, level: 1 })).toBeVisible();
  await expect(page.getByTestId("replace-note")).toContainText(`pesanan #${old} ditutup dan diganti pesanan baru`);
  // Everything of the old order stands there already, the choice of courier and payment too.
  await expect(page.getByLabel("Nama", { exact: true })).toHaveValue("Pembeli Berubah");
  await expect(page.getByRole("radio", { name: /JNE/ })).toBeChecked();
  await expect(page.getByTestId("replaced-total")).toContainText(before);
  await expect(page.getByTestId("replaced-total")).not.toContainText(/naik|turun/);
  const quantity = page.getByRole("spinbutton", { name: /^Jumlah Kaos Katun Basic/ });
  await quantity.fill("2");
  await quantity.blur();
  await expect(page.getByTestId("replaced-total")).toContainText("naik");
  await evidence(page, info, "t222-form");
  // The form of a moment before a colleague's correction starts over instead of undoing it; what is chosen in the address goes.
  const chosen = page.url();
  await page.goto(chosen.replace(/sejak=\d+/, "sejak=1"));
  await expect(page.getByRole("alert").filter({ hasText: `Pesanan #${old} baru saja diubah orang lain.` })).toBeVisible();
  await page.getByRole("link", { name: "Mulai lagi" }).click();
  await expect(page.getByRole("spinbutton", { name: /^Jumlah Kaos Katun Basic/ })).toHaveValue("1");
  await page.goto(chosen);
  await expect(page.getByTestId("replaced-total")).toContainText("naik");
  const now = (await page.getByTestId("chat-order-total").textContent())!;
  const form = page.url();
  await page.getByRole("button", { name: "Simpan perubahan" }).click();

  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=diubah$/);
  const made = page.url().match(/orders\/(\d+)/)![1]!;
  await expect(page.getByTestId("replace-link")).toHaveText(`Pengganti pesanan #${old}.`);
  await expect(page.getByText(now).first()).toBeVisible();
  await page.getByTestId("replace-link").getByRole("link").click();
  await expect(page.getByTestId("replace-link")).toContainText(`Diganti oleh pesanan #${made}.`);
  await evidence(page, info, "t222-old");

  // The buyer's page of the old order says which order counts.
  await page.getByRole("button", { name: "Buat tautan status" }).click();
  const href = (await page.getByTestId("send-status-link").getAttribute("href"))!;
  const status = decodeURIComponent(href.replaceAll("+", " ")).match(/\/o\/[\w.-]+/)![0];
  const buyer = await (await browser.newContext({ baseURL, viewport: page.viewportSize() ?? undefined })).newPage();
  await buyer.goto(status);
  await expect(buyer.getByTestId("order-status")).toHaveText(`Diganti pesanan #${made}`);
  await expect(buyer.getByTestId("cancel-reason")).toContainText(`Yang berlaku sekarang pesanan #${made}`);
  await evidence(buyer, info, "t222-buyer");
  await buyer.context().close();

  // The form left open in another tab does not make a second replacement.
  await page.goto(form);
  await expect(page.getByRole("alert").filter({ hasText: `Pesanan #${old} sudah diganti pesanan #${made}.` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Simpan perubahan" })).toHaveCount(0);
  await page.getByRole("link", { name: `Buka pesanan #${made}` }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu konfirmasi");
});
