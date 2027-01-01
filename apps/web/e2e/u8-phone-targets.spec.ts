import { expect } from "@playwright/test";
import { test } from "./helpers";

/** Buyer findings of the staging audit: targets of 44 px on a phone. */
test("the quantity field and the copy button of the 404 page are 44 px high on a phone", async ({ page }, info) => {
  test.skip(info.project.name === "desktop", "touch targets are a phone rule");
  await page.goto("/s/toko-a/produk/kaos-katun-basic");
  expect((await page.getByRole("spinbutton").first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.goto("/halaman-tidak-ada");
  expect((await page.getByRole("button", { name: "Salin kode permintaan" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
