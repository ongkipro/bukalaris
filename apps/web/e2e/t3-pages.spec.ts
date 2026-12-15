import { expect } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// T-3 SC-07/SC-08 (D-48): a published CMS page keeps its live version while the seller edits a draft; publishing,
// discarding and unpublishing are explicit, and a save from a stale tab is refused.
test("a published page keeps its live text until the seller publishes the draft, and can be discarded or unpublished", async ({ page, context }, info) => {
  const tag = `${info.project.name}-${Date.now()}`;
  const slug = `cara-pesan-${tag}`;
  const live = `/s/toko-a/pages/${slug}`;
  await login(page, "owner-a@bukalaris.local");

  await page.goto("/seller/pages/new");
  await page.getByLabel("Judul halaman").fill(`Cara Pesan ${tag}`);
  await page.getByLabel("Slug URL").fill(slug);
  await page.getByLabel("Isi").fill("Versi satu.");
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Simpan halaman" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const editor = page.url().split("?")[0]!;

  // Save a draft: the storefront still shows version one, the editor says the draft is ahead.
  await page.getByLabel("Isi").fill("Versi dua, masih draf.");
  await page.getByRole("button", { name: "Simpan draf" }).click();
  await expect(page.getByRole("status")).toContainText("halaman live belum berubah");
  await expect(page.getByTestId("page-draft-ahead")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pratinjau draf (belum terbit)" })).toBeVisible();
  await expect(page.getByText("slug baru langsung berlaku saat disimpan")).toBeVisible(); // review P2: the slug is not part of the draft
  await evidence(page, info, "t3p-01-draft-ahead");
  const buyer = await context.browser()!.newPage();
  await buyer.goto(live);
  await expect(buyer.getByText("Versi satu.")).toBeVisible();
  await expect(buyer.getByText("Versi dua")).toHaveCount(0);

  // A second tab opened now, then the first tab publishes: the second tab's save is refused.
  const other = await context.newPage();
  await other.goto(editor);
  await page.getByRole("button", { name: "Simpan & terbitkan" }).click();
  await expect(page.getByRole("status")).toHaveText("Halaman diterbitkan. Toko sekarang menampilkan versi ini.");
  await expect(page.getByTestId("page-draft-ahead")).toHaveCount(0);
  await buyer.reload();
  await expect(buyer.getByText("Versi dua, masih draf.")).toBeVisible();
  await other.getByLabel("Isi").fill("Timpa dari tab lama.");
  await other.getByRole("button", { name: "Simpan draf" }).click();
  await expect(other.locator("p[role=alert]")).toContainText("sudah diubah di tempat lain");
  await evidence(other, info, "t3p-02-stale-save");
  await other.close();

  // Discard a draft: back to the live text.
  await page.getByLabel("Isi").fill("Versi tiga yang dibatalkan.");
  await page.getByRole("button", { name: "Simpan draf" }).click();
  await expect(page.getByTestId("page-draft-ahead")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Batalkan perubahan" }).click();
  await expect(page.getByRole("status")).toHaveText("Perubahan dibatalkan. Draf kembali ke versi terbit terakhir.");
  await expect(page.getByLabel("Isi")).toHaveValue("Versi dua, masih draf.");

  // Unpublish: the storefront answers 404, the draft stays in the editor.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Tarik dari toko" }).click();
  await expect(page.getByRole("status")).toHaveText("Halaman ditarik dari toko. Draf dan versi terbit terakhir tetap tersimpan.");
  await expect(page.getByLabel("Isi")).toHaveValue("Versi dua, masih draf.");
  await evidence(page, info, "t3p-03-unpublished");
  expect((await buyer.goto(live))?.status()).toBe(404);
  await buyer.close();
});
