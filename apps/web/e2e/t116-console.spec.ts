import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { evidence, login, test } from "./helpers";

// Owner console SA-34 seller terms (T-116 remainder): an operator with `settings.manage` records the adviser review of the
// current version (the seller's draft badge clears) and publishes a new version (draft again, every store asked to accept);
// an identical republish is refused. Specs run one at a time (workers: 1), and afterEach restores version 1 without a review.

const DB_CWD = resolve(process.cwd(), "../../packages/db");

function sql(statement: string) {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    await admin.$client.unsafe(${JSON.stringify(statement)});
    await admin.$client.end();
  `;
  execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, stdio: ["ignore", "ignore", "inherit"] });
}

// One simple-protocol string = one implicit transaction: a failing statement rolls back the whole reset, the triggers never stay disabled.
// The seller never accepts v2 here, so no acceptance row references a deleted version (acceptances are append-only, guarded by a trigger).
const resetTerms = () =>
  sql(`alter table seller_terms_review disable trigger seller_terms_review_append_only; delete from seller_terms_review; alter table seller_terms_review enable trigger seller_terms_review_append_only;
       alter table seller_terms_version disable trigger seller_terms_version_append_only; delete from seller_terms_version where version > 1; alter table seller_terms_version enable trigger seller_terms_version_append_only;`);

test.describe("Owner console seller terms (SA-34, T-116)", () => {
  test.beforeEach(resetTerms);
  test.afterEach(resetTerms);

  test("record the adviser review, publish a new version, refuse an identical one; the seller sees each state", async ({ page, browser }, info) => {
    const sellerCtx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
    const seller = await sellerCtx.newPage();
    await login(seller, "owner-a@bukalaris.local", "/seller");
    await seller.goto("/seller/payments");
    await expect(seller.getByTestId("terms-draft-badge")).toBeVisible();

    await login(page, "admin@bukalaris.local", "/admin");
    await page.goto("/admin/settings");
    await expect(page.getByTestId("console-terms")).toContainText("Versi 1");
    await expect(page.getByTestId("console-terms-draft")).toBeVisible();

    // Review: name, date (not in the future), note.
    await page.getByRole("link", { name: "Catat tinjauan penasihat" }).click();
    const review = page.getByRole("form", { name: "Catat tinjauan penasihat untuk versi 1" });
    await review.getByLabel("Nama penasihat privasi/hukum").fill("Penasihat Hukum Uji");
    await review.getByLabel("Tanggal tinjauan").fill("2026-12-01");
    await review.getByLabel("Catatan tinjauan").fill("Ditinjau tanpa perubahan untuk pilot");
    await review.getByRole("button", { name: "Catat tinjauan" }).click();
    await expect(page.getByRole("status")).toContainText("Tinjauan penasihat tercatat");
    await expect(page.getByTestId("console-terms-reviewed")).toBeVisible();
    await expect(page.getByTestId("console-terms")).toContainText("Penasihat Hukum Uji");
    await evidence(page, info, "t116c-01-reviewed");
    await seller.reload();
    await expect(seller.getByTestId("terms-reviewed-badge")).toBeVisible();
    await expect(seller.getByTestId("terms-draft-badge")).toHaveCount(0);

    // Publishing the unchanged text is refused; nothing is inserted.
    const openPublish = () => page.getByRole("link", { name: "Terbitkan versi baru" }).click();
    await openPublish();
    const publish = page.getByRole("form", { name: "Terbitkan versi syarat penjual baru" });
    await publish.getByLabel("Alasan penerbitan").fill("Terbit ulang tanpa perubahan");
    await publish.getByRole("button", { name: "Terbitkan versi 2" }).click();
    await expect(page.locator("p[role=alert]")).toContainText("Judul dan isi sama dengan versi 1");
    await expect(page.getByTestId("console-terms")).toContainText("Versi 1");

    // A changed text becomes version 2, a draft again; the seller is asked to accept it.
    await openPublish();
    await publish.getByLabel("Isi syarat (teks biasa)").fill(
      "Versi kedua syarat penjual untuk uji konsol: akun milik penjual, catatan platform, uang pengiriman, data pembeli, dan hak konten digital.",
    );
    await publish.getByLabel("Alasan penerbitan").fill("Pembaruan redaksi untuk uji");
    await publish.getByRole("button", { name: "Terbitkan versi 2" }).click();
    await expect(page.getByRole("status")).toContainText("Syarat penjual versi 2 terbit sebagai draf");
    await expect(page.getByTestId("console-terms")).toContainText("Versi 2");
    await expect(page.getByTestId("console-terms-draft")).toBeVisible();
    await evidence(page, info, "t116c-02-published");
    await seller.reload();
    await expect(seller.getByTestId("seller-terms")).toContainText("Versi 2");
    await expect(seller.getByTestId("terms-draft-badge")).toBeVisible();
    await expect(seller.getByTestId("terms-status-badge")).toHaveText("Belum disetujui");
    await sellerCtx.close();
  });
});
