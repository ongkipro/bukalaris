import { expect, type Locator } from "@playwright/test";
import sharp from "sharp";
import { evidence, login, seedFixtureStore, test } from "./helpers";

// T-182: what a store publishes about itself (C55) and images that belong to the store, not to a product (C56).

const banner = () => sharp({ create: { width: 1200, height: 400, channels: 3, background: { r: 40, g: 90, b: 160 } } }).png().toBuffer();
const loaded = (img: Locator) => expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

test("the public contact is empty at first, then stands in the footer as plain links", async ({ page }, info) => {
  const { email, slug } = seedFixtureStore("t182kontak");
  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("store-contact")).toHaveCount(0);

  await login(page, email);
  await page.goto("/seller/settings");
  const form = page.getByRole("group", { name: "Kontak publik" });
  for (const label of ["Alamat", "Kota", "Email", "Instagram", "TikTok"]) await expect(form.getByLabel(label)).toHaveValue("");
  await form.getByLabel("Instagram").fill("https://evil.example/tokoku");
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Instagram");
  await expect(form.getByLabel("Instagram")).toHaveValue("https://evil.example/tokoku"); // a refused save keeps what was typed

  await form.getByLabel("Alamat").fill("Jl. Mawar 1");
  await form.getByLabel("Kota").fill("Bandung");
  await form.getByLabel("Email").fill("halo@tokoku.example");
  await form.getByLabel("Instagram").fill("https://www.instagram.com/Toko.Ku/");
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(form.getByLabel("Instagram")).toHaveValue("@toko.ku");
  await evidence(page, info, "t182-settings-contact");

  await page.goto(`/s/${slug}`);
  const contact = page.getByTestId("store-contact");
  await expect(contact).toContainText("Jl. Mawar 1, Bandung");
  await expect(contact.getByRole("link", { name: "halo@tokoku.example" })).toHaveAttribute("href", "mailto:halo@tokoku.example");
  await expect(contact.getByRole("link", { name: "Instagram" })).toHaveAttribute("href", "https://www.instagram.com/toko.ku/");
  await expect(contact.getByRole("link", { name: "TikTok" })).toHaveCount(0);
  await contact.scrollIntoViewIfNeeded();
  await evidence(page, info, "t182-footer-contact");
});

test("a banner is uploaded where it is chosen, is public only while the promo page shows it, and is deleted only when unused", async ({ page }, info) => {
  const { email, slug } = seedFixtureStore("t182gambar");
  await login(page, email);
  await page.goto("/seller/promotions/hub");
  const hub = page.getByRole("form", { name: "Pengaturan halaman promo" });
  await hub.getByLabel("Tampilkan halaman promo di toko").check();
  await hub.getByLabel("Judul", { exact: true }).fill("Promo Akhir Tahun");
  await hub.getByText("Unggah gambar baru").click();
  await hub.getByLabel("Gambar baru").setInputFiles({ name: "banner.png", mimeType: "image/png", buffer: await banner() });
  await hub.getByLabel("Teks alternatif").fill("Banner akhir tahun");
  await hub.getByRole("button", { name: "Unggah gambar" }).click();
  await expect(hub.getByRole("radio", { name: "Banner akhir tahun" })).toBeChecked();
  await expect(hub.getByLabel("Judul", { exact: true })).toHaveValue("Promo Akhir Tahun"); // nothing typed is lost
  const id = await hub.getByRole("radio", { name: "Banner akhir tahun" }).getAttribute("value");
  const url = `/s/${slug}/media/${id}`;
  expect((await page.request.get(url)).status(), "an upload alone is not public").toBe(404);
  await hub.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(hub.getByText("Promo disimpan")).toBeVisible();
  await expect(hub.getByRole("radio", { name: "Banner akhir tahun" })).toBeChecked();
  await evidence(page, info, "t182-hub-picker");

  const served = await page.request.get(url);
  expect(served.status()).toBe(200);
  expect(served.headers()["cache-control"]).toBe("private, max-age=300");
  expect(served.headers()["content-security-policy"]).toContain("sandbox");
  await page.goto(`/s/${slug}/promo`);
  await loaded(page.getByRole("img", { name: "Banner akhir tahun" }));

  // The theme preview runs on the seller's own image route.
  await page.goto("/seller/settings/preview");
  await loaded(page.getByTestId("theme-preview").locator(`img[src="/seller/media/${id}"]`));

  await page.goto("/seller/media");
  const item = page.getByTestId("store-images").getByRole("listitem");
  await expect(item).toContainText("Dipakai di Halaman promo");
  await loaded(item.getByRole("img"));
  await evidence(page, info, "t182-store-images");
  await item.getByRole("button", { name: "Aksi Banner akhir tahun" }).click();
  await expect(page.getByRole("menuitem", { name: "Ubah teks alternatif" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Hapus gambar" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto("/seller/promotions/hub");
  await hub.locator("label", { hasText: "Tanpa gambar" }).click(); // the picture is what a person clicks
  await expect(hub.getByRole("radio", { name: "Tanpa gambar" })).toBeChecked();
  await hub.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(hub.getByText("Promo disimpan")).toBeVisible();
  expect((await page.request.get(url)).status(), "no longer shown, no longer public").toBe(404);

  await page.goto("/seller/media");
  await expect(item).toContainText("Belum dipakai");
  await item.getByRole("button", { name: "Aksi Banner akhir tahun" }).click();
  await page.getByRole("menuitem", { name: "Hapus gambar" }).click(); // the confirmation is accepted by the shared fixture
  await expect(page.getByText("Belum ada gambar")).toBeVisible();
});

test("the library works without a picker, and a landing page block takes its image", async ({ page }) => {
  const { email, slug } = seedFixtureStore("t182lp");
  await login(page, email);
  await page.goto("/seller/media");
  await page.getByLabel("Gambar baru").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: await banner() });
  await page.getByLabel("Teks alternatif").fill("Suasana toko");
  await page.getByRole("button", { name: "Unggah gambar" }).click();
  await expect(page.getByTestId("store-images").getByRole("img", { name: "Suasana toko" })).toBeVisible();

  await page.goto("/seller/landing-pages/new");
  await page.getByRole("textbox", { name: "Judul", exact: true }).fill("Tentang toko");
  await page.getByLabel("Alamat link").fill("tentang-toko");
  await page.getByRole("button", { name: "Buat dan lanjut mengedit" }).click();
  await page.getByTestId("block-hero").getByRole("link", { name: /^Ubah blok/ }).click();
  const panel = page.getByRole("dialog");
  await panel.locator("label", { hasText: "Suasana toko" }).click();
  await expect(panel.getByRole("radio", { name: "Suasana toko" })).toBeChecked();
  await panel.getByRole("button", { name: /Simpan blok/ }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("2");
  await page.getByRole("link", { name: "Pratinjau draf" }).click();
  await loaded(page.getByTestId("lp-preview").getByRole("img", { name: "Suasana toko" }));
  await page.getByRole("link", { name: "Kembali ke editor" }).click();
  await page.getByRole("button", { name: "Terbitkan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Landing page terbit.");
  await page.goto(`/s/${slug}/lp/tentang-toko`);
  await loaded(page.getByRole("img", { name: "Suasana toko" }));
});
