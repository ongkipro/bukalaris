import { expect } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// Shipping track (T-34). The e2e server has no MENGANTAR_* env, so the pages run
// on the fake adapter: no network call leaves the test. Since T-48 a margin change needs a second operator's approval
// (four-eyes `shipping.margin`); the full request, approve, apply cycle is `t48.spec.ts`.

test("operator form: the preview follows the stored rule, a request alone and invalid input leave it as it is", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/shipping?tab=tarif");
  await expect(page.getByRole("heading", { name: "Kurir dan ongkir", level: 1 })).toBeVisible();
  const row = page.getByTestId("margin-preview").filter({ hasText: "Rp 22.320" });
  await expect(row).toContainText("Rp 2.180"); // default Rp 2.000 flat, rounded up to Rp 500: 22.320 -> 24.500
  await expect(row).toContainText("Rp 24.500");
  await evidence(page, info, "40-admin-shipping");

  // The rule is changed in a panel that can only ask: there is no field for an approval number and no way to save directly.
  await page.getByRole("link", { name: "Ubah margin" }).click();
  const form = page.getByRole("form", { name: "Ubah margin" });
  await expect(form.getByRole("button")).toHaveText(["Ajukan perubahan"]);
  await form.getByLabel("Margin tetap (Rp)").fill("-5");
  await form.getByLabel("Margin tetap (Rp)").evaluate((el: HTMLInputElement) => el.removeAttribute("min"));
  await form.getByRole("button", { name: "Ajukan perubahan" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(row).toContainText("Rp 24.500");
  await expect(page.getByText("Riwayat perubahan margin")).toBeVisible();
});

test("owner searches an area, picks it, saves the pickup address; staff can only view", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/shipping");
  await expect(page.getByRole("heading", { name: "Pengiriman" })).toBeVisible();
  // The seeded store has no pickup area until the first project of this run sets one; once set, the change form starts folded.
  const changePickup = page.getByText("Ubah alamat jemput");
  if (await changePickup.isVisible()) await changePickup.click();
  if (await page.getByTestId("pickup-area").getByText("Belum diatur").isVisible()) {
    await expect(page.getByLabel("Alamat jemput lengkap")).toBeDisabled();
  }

  await page.getByLabel(/Cari area/).fill("bandung");
  await page.getByRole("button", { name: "Cari", exact: true }).click();
  const results = page.getByRole("list", { name: "Hasil pencarian area" }).getByRole("listitem");
  await expect(results).toHaveCount(4);
  await evidence(page, info, "42-seller-shipping-search");

  // Choosing an area saves nothing yet: it is saved together with its address.
  await page.getByRole("link", { name: /^Pilih Cihapit/ }).click();
  await expect(page.getByLabel("Alamat jemput lengkap")).toHaveValue(""); // never the address of the old area
  await page.getByRole("link", { name: "Ganti area" }).click();
  await page.getByRole("link", { name: /^Pilih Braga/ }).click();
  await expect(page.getByRole("form", { name: "Alamat jemput" })).toContainText("Braga, Sumur Bandung, Bandung, Jawa Barat 40111");
  await page.getByLabel("Alamat jemput lengkap").fill(`Jl. Braga No. 10, samping toko roti (${info.project.name})`);
  await page.getByRole("button", { name: "Simpan alamat" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(page.getByTestId("pickup-area")).toContainText("Braga, Sumur Bandung, Bandung, Jawa Barat 40111");
  await expect(page.getByTestId("pickup-area")).toContainText(`Jl. Braga No. 10, samping toko roti (${info.project.name})`);
  await evidence(page, info, "43-seller-shipping-saved");

  // Staff of the same store: read-only view, no forms.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/shipping");
  await expect(page.getByTestId("pickup-area")).toContainText("Braga, Sumur Bandung");
  await expect(page.getByRole("button", { name: "Cari", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Alamat jemput lengkap")).toHaveCount(0);

  // Another store's owner does not see store A's pickup area (TEN-1, browser path).
  await page.context().clearCookies();
  await login(page, "owner-b@bukalaris.local");
  await page.goto("/seller/shipping");
  await expect(page.getByTestId("pickup-area")).toContainText("Belum diatur");
});
