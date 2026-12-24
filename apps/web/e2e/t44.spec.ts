import { expect, type Page } from "@playwright/test";
import { evidence, login, test } from "./helpers";

// T-44 (PR-24, UX-10): Google category picker and feed attributes on SC-03, and their feed output. Every change is undone at the
// end, so the spec runs again on the next project and feeds.spec keeps its expectations.

async function openProduct(page: Page, name: string) {
  await page.goto("/seller/products");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByTestId("feed-attributes-section")).toBeVisible();
}
const section = (page: Page) => page.getByTestId("feed-attributes-section");
const save = async (page: Page) => {
  await section(page).getByRole("button", { name: "Simpan atribut katalog" }).click();
};

test("one-click suggestion and the search dialog set the Google category; GTIN is checked; the feeds carry the attributes", async ({ page, request }, info) => {
  await login(page, "owner-a@bukalaris.local");

  // Suggestion: "Topi (draf)" → Hats (173), one click, kept after reload.
  await openProduct(page, "Topi (draf)");
  await expect(section(page)).not.toHaveAttribute("open", "");
  await section(page).locator("summary").click();
  await expect(section(page).getByTestId("category-selected")).toHaveText("Belum dipilih");
  await section(page).getByTestId("category-use-suggestion").click();
  await expect(section(page).getByTestId("category-selected")).toContainText("Apparel & Accessories > Clothing Accessories > Hats #173");
  await save(page);
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(section(page).getByTestId("category-selected")).toContainText("Hats #173");
  await expect(section(page).getByTestId("category-use-suggestion")).toHaveCount(0);
  await evidence(page, info, "t44-category-suggested");

  // A wrong check digit is refused with a message and nothing is lost.
  await section(page).getByLabel("GTIN / barcode").fill("4006381333932");
  await save(page);
  await expect(page.getByRole("alert").filter({ hasText: "digit pemeriksa" })).toBeVisible();
  await expect(section(page).getByTestId("category-selected")).toContainText("Hats #173");

  // Clear again (idempotent across projects).
  await section(page).getByRole("button", { name: "Hapus kategori" }).click();
  await section(page).getByLabel("GTIN / barcode").fill("");
  await save(page);
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(section(page).getByTestId("category-selected")).toHaveText("Belum dipilih");

  // Search dialog on the active "Kaos Katun Basic": pick Shirts & Tops, add an MPN, then read both feeds.
  await openProduct(page, "Kaos Katun Basic");
  await section(page).locator("summary").click();
  await section(page).getByRole("button", { name: "Cari kategori" }).click();
  const dialog = page.getByRole("dialog", { name: "Pilih kategori Google" });
  await dialog.getByRole("searchbox", { name: "Cari kategori Google" }).fill("clothing shirts");
  await dialog.getByRole("button", { name: /^Apparel & Accessories > Clothing > Shirts & Tops #212$/ }).click();
  await expect(dialog).toBeHidden();
  await section(page).getByLabel("MPN").fill("KAOS-BASIC");
  await section(page).getByLabel("Gender").selectOption("unisex");
  await save(page);
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  await expect(section(page).getByTestId("category-selected")).toContainText("Shirts & Tops #212");
  await expect(section(page).getByLabel("MPN")).toHaveValue("KAOS-BASIC");
  await evidence(page, info, "t44-feed-attributes");

  // The feeds list only products with a cover image; content.spec uploads this one's, so run it first when running this spec alone.
  try {
    await page.goto("/seller/marketing");
    const feed = page.getByTestId("feed-section");
    await feed.getByRole("button", { name: /Buat (ulang )?token feed/ }).click();
    const google = await request.get(await feed.getByTestId("feed-url-google").innerText());
    const meta = await request.get(await feed.getByTestId("feed-url-meta").innerText());
    const xml = await google.text();
    const kaos = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]!).filter((i) => i.includes("<g:title>Kaos Katun Basic - "));
    expect(kaos.length).toBeGreaterThanOrEqual(2);
    for (const i of kaos) {
      expect(i).toContain("<g:google_product_category>212</g:google_product_category>");
      expect(i).toContain("<g:mpn>KAOS-BASIC</g:mpn>");
      expect(i).toContain("<g:gender>unisex</g:gender>");
      expect(i).not.toContain("<g:identifier_exists>");
    }
    // Other products without GTIN or MPN say so.
    const others = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]!).filter((i) => !i.includes("<g:title>Kaos Katun Basic - "));
    for (const i of others) expect(i).toContain("<g:identifier_exists>no</g:identifier_exists>");
    const csv = await meta.text();
    const kaosRow = csv.split("\r\n").find((l) => l.includes(`"Kaos Katun Basic - `))!;
    expect(kaosRow).toContain(`"Toko Ayu","212","","KAOS-BASIC","",`);
  } finally {
    await openProduct(page, "Kaos Katun Basic");
    if ((await section(page).getAttribute("open")) === null) await section(page).locator("summary").click();
    await section(page).getByRole("button", { name: "Hapus kategori" }).click();
    await section(page).getByLabel("MPN").fill("");
    await section(page).getByLabel("Gender").selectOption("");
    await save(page);
    await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  }
});
