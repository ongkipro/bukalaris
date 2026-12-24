import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { activateNoJs, evidence, login, test } from "./helpers";

/** T-191: a notice from the Owner console to every seller: typed with a preview, shown as one band, put away per browser, ended. */
const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
const clear = () => sql`delete from platform_notice`;
const put = (title: string, tone: "info" | "warning") => sql`insert into platform_notice (title, body, tone, starts_at, ends_at, created_by) values (${title}, 'Lihat https://contoh.id', ${tone}, now() - interval '1 minute', now() + interval '1 hour', 'e2e')`;
const band = (page: Page) => page.getByRole("complementary", { name: "Pengumuman Bukalaris" });
test.beforeEach(clear);
test.afterAll(async () => { await clear(); await sql.end(); }); // every other spec looks at Seller Admin without a band

test("the console publishes with a preview and ends it; a refused form keeps its words", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/notices?panel=baru");
  const panel = page.getByRole("dialog", { name: "Pengumuman baru" });
  await panel.getByLabel("Judul").fill("<b>Kurir</b> gangguan");
  await panel.getByLabel("Isi", { exact: true }).fill("Booking tertunda.");
  await panel.getByLabel("Jenis").selectOption("warning");
  await expect(panel.getByRole("complementary", { name: "Pratinjau pengumuman" })).toContainText("<b>Kurir</b> gangguan");
  const wib = (ms: number) => new Date(Date.now() + ms + 7 * 3_600_000).toISOString().slice(0, 16);
  await panel.getByLabel("Selesai (WIB)").fill(wib(-3_600_000));
  await panel.getByRole("button", { name: "Terbitkan" }).click();
  await expect(panel.getByRole("alert")).toContainText("Waktu selesai harus setelah waktu mulai.");
  await expect(panel.getByLabel("Judul")).toHaveValue("<b>Kurir</b> gangguan");
  await expect(panel.getByLabel("Jenis")).toHaveValue("warning");
  await panel.getByLabel("Selesai (WIB)").fill(wib(3_600_000));
  await panel.getByRole("button", { name: "Terbitkan" }).click();
  const row = page.getByTestId("notice-row");
  await expect(row).toContainText("Berjalan");
  await evidence(page, info, "t191-notice-console");
  await row.getByRole("button", { name: "Akhiri" }).click(); // the dialog is confirmed by the helper
  await expect(row).toContainText("Selesai");
  await expect(row.getByRole("button", { name: "Akhiri" })).toHaveCount(0);
});

test("one band on every seller page, the rest folded; put away stays away in this browser", async ({ page }, info) => {
  await put("Kabar biasa", "info");
  await put("Kurir gangguan", "warning");
  await login(page, "owner-a@bukalaris.local");
  for (const path of ["/seller", "/seller/orders", "/seller/settings"]) {
    await page.goto(path);
    await expect(band(page)).toHaveCount(1);
    await expect(band(page).getByText("Kurir gangguan")).toBeVisible();
    await expect(band(page).getByText("Kabar biasa")).toBeHidden();
  }
  await expect(band(page).getByRole("link")).toHaveCount(0); // an address in the text stays text
  await band(page).getByText("1 lainnya").click();
  await expect(band(page).getByText("Kabar biasa")).toBeVisible();
  await evidence(page, info, "t191-notice-seller");
  await band(page).getByRole("button", { name: "Sembunyikan pengumuman: Kurir gangguan" }).click();
  await expect(band(page)).not.toContainText("Kurir gangguan");
  await page.reload();
  await expect(band(page).getByText("Kabar biasa")).toBeVisible();
  await expect(band(page)).not.toContainText("Kurir gangguan");
  await band(page).getByRole("button", { name: "Sembunyikan pengumuman: Kabar biasa" }).click();
  await expect(band(page)).toHaveCount(0);
});

test("without JavaScript the band stands and folds out, with no dead button", async ({ page, browser, baseURL }) => {
  await put("Kabar biasa", "info");
  await put("Kurir gangguan", "warning");
  await login(page, "owner-a@bukalaris.local");
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL!, storageState: await page.context().storageState() });
  const plain = await context.newPage();
  await plain.goto("/seller/orders");
  await expect(band(plain).getByText("Kurir gangguan")).toBeVisible();
  await expect(band(plain).getByRole("button")).toHaveCount(0);
  await activateNoJs(band(plain).getByText("1 lainnya"));
  await expect(band(plain).getByText("Kabar biasa")).toBeVisible();
  await context.close();
});

test("a notice that cannot be read leaves the page standing without the band", async ({ page }) => {
  await put("Kurir gangguan", "warning");
  await login(page, "owner-a@bukalaris.local");
  await sql`revoke select on platform_notice from bukalaris_app`;
  try {
    await page.goto("/seller/orders");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(band(page)).toHaveCount(0);
  } finally {
    await sql`grant select on platform_notice to bukalaris_app`;
  }
});
