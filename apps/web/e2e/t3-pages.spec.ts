import { expect } from "@playwright/test";
import { evidence, login, test, openMore } from "./helpers";

// T-3 SC-07/SC-08 (D-48): a published CMS page keeps its live version while the seller edits a draft; publishing,
// discarding and unpublishing are explicit, and a save from a stale tab is refused.
test("a published page keeps its live text until the seller publishes the draft, and can be discarded or unpublished", async ({ page, context }, info) => {
  const tag = `${info.project.name}-${Date.now()}`;
  const slug = `cara-pesan-${tag}`;
  const live = `/s/toko-a/pages/${slug}`;
  await login(page, "owner-a@bukalaris.local");

  await page.goto("/seller/pages/new");
  await page.getByLabel("Judul halaman").fill(`Cara Pesan ${tag}`);
  await page.getByLabel("Alamat link").fill(slug);
  await page.getByRole("textbox", { name: "Isi", exact: true }).fill("Versi satu.");
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Simpan halaman" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  const editor = page.url().split("?")[0]!;

  // Save a draft: the storefront still shows version one, the editor says the draft is ahead.
  await page.getByRole("textbox", { name: "Isi", exact: true }).fill("Versi dua, masih draf.");
  await page.getByRole("button", { name: "Simpan draf" }).click();
  await expect(page.getByRole("status")).toContainText("Judul dan isi di toko belum berubah");
  await expect(page.getByTestId("page-draft-ahead")).toBeVisible();
  await expect(page.getByTestId("page-preview")).toContainText("Versi dua, masih draf.");
  await openMore(page);
  await expect(page.getByText("Alamat baru langsung berlaku saat disimpan")).toBeVisible(); // review P2: the slug is not part of the draft
  await evidence(page, info, "t3p-01-draft-ahead");
  const buyer = await context.browser()!.newPage();
  await buyer.goto(live);
  await expect(buyer.getByText("Versi satu.")).toBeVisible();
  await expect(buyer.getByText("Versi dua")).toHaveCount(0);

  // A second tab opened now, then the first tab publishes: the second tab's save is refused.
  const other = await context.newPage();
  await other.goto(editor);
  await page.getByRole("button", { name: "Simpan & terbitkan" }).click();
  await expect(page.getByRole("status")).toHaveText("Halaman terbit.");
  await expect(page.getByTestId("page-draft-ahead")).toHaveCount(0);
  await buyer.reload();
  await expect(buyer.getByText("Versi dua, masih draf.")).toBeVisible();
  await other.getByRole("textbox", { name: "Isi", exact: true }).fill("Timpa dari tab lama.");
  await other.getByRole("button", { name: "Simpan draf" }).click();
  await expect(other.locator("p[role=alert]")).toContainText("sudah diubah di tempat lain");
  await evidence(other, info, "t3p-02-stale-save");
  await other.close();

  // Discard a draft: back to the live text.
  await page.getByRole("textbox", { name: "Isi", exact: true }).fill("Versi tiga yang dibatalkan.");
  await page.getByRole("button", { name: "Simpan draf" }).click();
  await expect(page.getByTestId("page-draft-ahead")).toBeVisible();
  await page.getByRole("button", { name: `Aksi lain untuk Cara Pesan ${tag}` }).click();
  await page.getByRole("menuitem", { name: "Batalkan perubahan" }).click();
  await expect(page.getByRole("status")).toHaveText("Perubahan dibatalkan. Draf kembali ke versi terbit terakhir.");
  await expect(page.getByRole("textbox", { name: "Isi", exact: true })).toHaveValue("Versi dua, masih draf.");

  // Unpublish: the storefront answers 404, the draft stays in the editor.
  await page.getByRole("button", { name: `Aksi lain untuk Cara Pesan ${tag}` }).click();
  await page.getByRole("menuitem", { name: "Tarik dari toko" }).click();
  await expect(page.getByRole("status")).toHaveText("Halaman ditarik dari toko. Draf dan versi terbit terakhir tetap tersimpan.");
  await expect(page.getByRole("textbox", { name: "Isi", exact: true })).toHaveValue("Versi dua, masih draf.");
  await evidence(page, info, "t3p-03-unpublished");
  expect((await buyer.goto(live))?.status()).toBe(404);
  await buyer.close();
});

test("a page with a heading, bold text, a list and a link is made with the buttons; HTML in it stays text", async ({ page }, info) => {
  const slug = `tombol-${info.project.name}-${Date.now()}`;
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/pages/new");
  await page.getByLabel("Judul halaman").fill("Dengan tombol");
  await page.getByLabel("Alamat link").fill(slug);
  const text = page.getByRole("textbox", { name: "Isi", exact: true });
  const select = (part: string) => text.evaluate((el: HTMLTextAreaElement, p) => { el.focus(); el.setSelectionRange(el.value.indexOf(p), el.value.indexOf(p) + p.length); }, part);
  await text.fill("Jam buka\nSenin\nSelasa\n\nTanya kami di sini. <b>x</b>");
  await select("Jam buka");
  await page.getByRole("button", { name: "Judul bagian" }).click();
  await select("Senin\nSelasa");
  await page.getByRole("button", { name: "Daftar" }).click();
  await select("kami");
  await page.getByRole("button", { name: "Tebal" }).click();
  await select("di sini");
  await page.getByRole("button", { name: "Tautan" }).click();
  await page.getByLabel("Alamat tujuan").fill("contoh.com");
  await page.keyboard.press("Enter"); // does not save the page
  await expect(text).toHaveValue("# Jam buka\n- Senin\n- Selasa\n\nTanya **kami** [di sini](https://contoh.com). <b>x</b>");
  await page.getByRole("button", { name: "Simpan halaman" }).click();
  const preview = page.getByTestId("page-preview");
  await expect(preview.locator("h2")).toHaveText("Jam buka");
  await expect(preview.locator("li")).toHaveText(["Senin", "Selasa"]);
  await expect(preview.locator('a[href="https://contoh.com"]')).toHaveText("di sini");
  await expect(preview).toContainText("<b>x</b>");
  await evidence(page, info, "t3p-04-buttons");
});
