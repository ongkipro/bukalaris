import { expect } from "@playwright/test";
import { answerDialog, evidence, login, test } from "./helpers";

test("operator suspends a store (storefront blocked) and reactivates it", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/stores?sort=id"); // the seed stores are the oldest
  const row = page.getByRole("row").filter({ hasText: "/toko-b" });
  // C-06: suspending happens on the store's own page, in a panel that asks for its name and a reason.
  await row.getByRole("button", { name: /^Aksi lain untuk/ }).click(); // the menu a phone shows too
  await page.getByRole("menuitem", { name: "Tangguhkan" }).click();
  const box = page.getByRole("dialog", { name: "Tangguhkan toko?" });
  const name = (await box.locator("#storeName-help strong").textContent())!;
  await box.getByLabel("Alasan penangguhan").fill(`E2E ${info.project.name}: verifikasi dokumen`);
  await box.getByLabel("Pesan untuk pemilik").fill("Dokumen toko sedang diperiksa.");
  await box.getByLabel("Ketik nama toko").fill(`${name} salah`);
  await box.getByRole("button", { name: "Tangguhkan toko" }).click();
  await expect(page.getByText("Nama toko tidak cocok. Tidak ada yang berubah.")).toBeVisible();
  await page.goto(page.url().replace(/\?.*/, "?panel=tangguhkan"));
  await box.getByLabel("Ketik nama toko").fill(name);
  await box.getByLabel("Alasan penangguhan").fill(`E2E ${info.project.name}: verifikasi dokumen`);
  await box.getByLabel("Pesan untuk pemilik").fill("Dokumen toko sedang diperiksa.");
  await box.getByRole("button", { name: "Tangguhkan toko" }).click();
  await expect(page.getByRole("status")).toContainText("Tersimpan");
  await page.goto("/admin/stores?sort=id");
  const suspended = row.getByText("Ditangguhkan", { exact: true }).filter({ visible: true }); // the badge stands in another cell on a phone
  await expect(suspended).toHaveCount(1);
  await evidence(page, info, "20-admin-suspended");

  const blocked = await page.request.get("/s/toko-b");
  expect(blocked.status()).toBe(404);

  await row.getByRole("button", { name: /^Aksi lain untuk/ }).click();
  await page.getByRole("menuitem", { name: "Aktifkan kembali" }).click();
  await answerDialog(page, "Alasan pengaktifan kembali", `E2E ${info.project.name}: selesai`);
  await expect(page.getByRole("status")).toContainText("Tersimpan");
  await expect(suspended).toHaveCount(0);
  expect((await page.request.get("/s/toko-b")).status()).toBe(200);
});

test("a seller cannot open the Owner console", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/admin");
  await expect(page.getByText("Akses ditolak.")).toBeVisible();
  await expect(page.getByText("/toko-b")).toHaveCount(0);
});
