import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { evidence, login, test } from "./helpers";

/** T-206 to T-208: a price that waits for its date, a notice that also goes by e-mail, and how long data is kept. */
const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
/** Every other spec reads the seeded price, no band above Seller Admin, and nothing that deletes. */
const clear = async () => {
  await sql`delete from subscription_price_schedule`;
  await sql`delete from platform_notice`;
  await sql`delete from job where kind = 'notice.mail'`;
  await sql`delete from retention_policy where class = 'job'`;
};
test.beforeEach(clear);
test.afterAll(async () => { await clear(); await sql.end(); });

/** `evidence` measures the page as the project has it; this one the narrowest phone, a side panel included. */
async function fitsAt320(page: Page) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("[role=dialog]")].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  await page.setViewportSize(size);
}

test("a dearer price needs a date two weeks ahead; the waiting price shows in the console and to the seller, not as the price of now", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/billing?panel=harga");
  const panel = page.getByRole("dialog", { name: "Ubah harga paket" });
  const [plan] = await sql<{ m: number }[]>`select monthly_dpp_idr::int as m from subscription_plan where effective_from <= now() order by version desc limit 1`;
  const month = panel.getByLabel("Harga 1 bulan (Rp)");
  await expect(month).toHaveValue(String(plan!.m));
  await month.fill(String(plan!.m + 10_000));
  await panel.getByLabel("Alasan").fill("uji harga naik");
  await fitsAt320(page);
  await panel.getByRole("button", { name: "Ajukan harga" }).click();
  await expect(panel.getByRole("alert")).toContainText("14 hari");
  await expect(month).toHaveValue(String(plan!.m + 10_000));
  await evidence(page, info, "t206-price-refused");
  expect((await sql`select 1 from subscription_price_schedule`).length).toBe(0);

  await sql`insert into subscription_price_schedule (monthly_dpp_idr, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, starts_at, reason, created_by)
    select monthly_dpp_idr + 10000, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, now() + interval '20 days', 'e2e', 'e2e' from subscription_plan where effective_from <= now() order by version desc limit 1`;
  const rupiah = (n: number) => new RegExp(`Rp\\s${n.toLocaleString("id-ID").replaceAll(".", "\\.")}`);
  await page.goto("/admin/billing?tab=paket");
  await expect(page.getByTestId("plan-prices")).toContainText(rupiah(plan!.m));
  const waiting = page.getByTestId("plan-waiting");
  await expect(waiting).toContainText(rupiah(plan!.m + 10_000));
  await expect(waiting).toContainText("Umumkan ke penjual paling lambat");
  await expect(waiting.getByRole("link", { name: "buat pengumuman" })).toHaveAttribute("href", "/admin/notices?panel=baru");
  await fitsAt320(page);
  await evidence(page, info, "t206-price-waiting");

  const seller = await page.context().browser()!.newContext();
  const shop = await seller.newPage();
  await login(shop, "owner-a@bukalaris.local");
  await shop.goto("/seller/billing");
  await expect(shop.getByTestId("billing-coming-price")).toContainText(rupiah(plan!.m + 10_000));
  await fitsAt320(shop);
  await evidence(shop, info, "t206-price-seller");
  await seller.close();

  await waiting.getByRole("link", { name: "Batalkan" }).click();
  const back = page.getByRole("dialog", { name: "Batalkan harga terjadwal" });
  await back.getByLabel("Alasan").fill("uji batal");
  await back.getByRole("button", { name: "Batalkan harga terjadwal" }).click();
  await expect(waiting).toHaveCount(0);
});

test("a scheduled notice says it also goes by e-mail, and queues nothing before it starts", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/notices?panel=baru");
  const panel = page.getByRole("dialog", { name: "Pengumuman baru" });
  const wib = (ms: number) => new Date(Date.now() + ms + 7 * 3_600_000).toISOString().slice(0, 16);
  await panel.getByLabel("Judul").fill("Harga berubah");
  await panel.getByLabel("Isi", { exact: true }).fill("Lihat halaman langganan.");
  await panel.getByLabel("Mulai (WIB)").fill(wib(3_600_000));
  await panel.getByLabel("Selesai (WIB)").fill(wib(7_200_000));
  const mail = panel.getByRole("checkbox", { name: /Kirim juga lewat email/ });
  await expect(mail).not.toBeChecked();
  await mail.check();
  await fitsAt320(page);
  await evidence(page, info, "t207-notice-form");
  await panel.getByRole("button", { name: "Terbitkan" }).click();
  await expect(page.getByTestId("notice-row")).toContainText("Juga lewat email, saat mulai");
  expect(await sql`select by_mail, mails_queued from platform_notice`).toEqual([{ by_mail: true, mails_queued: 0 }]);
  await fitsAt320(page);
  await evidence(page, info, "t207-notice-row");
});

test("retention: no period is filled in, too short is refused, the count comes before the confirmation, and it can be turned off again", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/ops");
  const row = page.getByTestId("retention-job");
  await expect(row).toContainText("Tidak dihapus");
  await expect(page.getByTestId("retention-audit_log").getByRole("link")).toHaveCount(0);
  await fitsAt320(page);
  await page.getByTestId("retention").scrollIntoViewIfNeeded();
  await evidence(page, info, "t208-retention");

  const open = () => row.getByRole("link", { name: "Atur masa simpan Job selesai" }).click();
  await open();
  const panel = page.getByRole("dialog", { name: "Masa simpan: Job selesai" });
  const days = panel.getByLabel("Simpan berapa hari");
  await expect(days).toHaveValue("");
  await expect(panel).toContainText("Paling pendek 3 hari.");
  await page.goto("/admin/ops?panel=simpan-job&hari=2"); // past the browser's own check
  await expect(panel.getByRole("alert")).toContainText("Paling pendek 3 hari.");
  await expect(panel.getByTestId("retention-count")).toHaveCount(0);
  await days.fill("400");
  await panel.getByRole("button", { name: "Lanjut" }).click();
  await expect(panel.getByTestId("retention-count")).toHaveText("Belum ada");
  await expect(panel).toContainText("Baris yang lebih tua dari 400 hari dihapus permanen");
  await fitsAt320(page);
  await evidence(page, info, "t208-retention-confirm");
  expect((await sql`select 1 from retention_policy where class = 'job'`).length).toBe(0);
  await panel.getByLabel("Alasan").fill("uji masa simpan");
  await panel.getByRole("button", { name: "Simpan masa simpan" }).click(); // the dialog is confirmed by the helper
  await expect(row).toContainText("400 hari");
  await expect(row).toContainText("uji masa simpan");

  await open();
  await panel.getByLabel("Alasan").fill("uji selesai");
  await panel.getByRole("button", { name: "Jangan hapus lagi" }).click();
  await expect(row).toContainText("Tidak dihapus");
});
