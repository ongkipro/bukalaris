import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { chooseDestination, login, openMore, test, testPhone } from "./helpers";

// T-226, lane S: flows that ended badly. A cart the checkout must refuse says so before the form is filled in, and a refused form keeps what was typed.

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

const cartWith = async (page: Page, title: string) => {
  await page.goto(`/s/toko-a/produk/${title}`);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
};

test("a cart above the stock does not lead to a checkout that must refuse it", async ({ page }) => {
  // The run starts this product at 1000 pieces and a cart line holds 99, so the shortage is made here and undone.
  const stock = (n: number) => sql`update variant set stock = ${n} where product_id = (select id from product where slug = 'kaos-katun-basic' and store_id = (select id from store where slug = 'toko-a'))`;
  await stock(5);
  try {
    await cartWith(page, "kaos-katun-basic");
    const quantity = page.getByLabel(/^Jumlah Kaos Katun Basic/);
    await quantity.fill("99");
    await quantity.press("Enter");
    await expect(page.getByText(/^Stok tersisa \d+; kurangi jumlah sebelum checkout\.$/)).toBeVisible();
    await expect(page.getByTestId("cart-short")).toBeVisible();
    await expect(page.getByRole("link", { name: "Checkout", exact: true })).toHaveCount(0);
    await quantity.fill("1");
    await quantity.press("Enter");
    await expect(page.getByRole("link", { name: "Checkout", exact: true })).toBeVisible();
    await expect(page.getByTestId("cart-short")).toHaveCount(0);
  } finally {
    await stock(1000);
  }
});

test("a landing page and its blocks keep what was typed when they are refused", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  const tag = Date.now().toString(36);
  await page.goto("/seller/landing-pages/new");
  const title = page.getByRole("textbox", { name: "Judul", exact: true });
  await title.fill(`Promo ${tag}`);
  await page.getByLabel("Alamat link").fill("cart"); // a reserved address
  await page.getByRole("button", { name: "Buat dan lanjut mengedit" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("dicadangkan");
  await expect(title).toHaveValue(`Promo ${tag}`);
  await page.getByLabel("Alamat link").fill(`promo-${tag}`);
  await page.getByRole("button", { name: "Buat dan lanjut mengedit" }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("1");

  await page.getByLabel("Tambah blok").selectOption("video");
  await page.getByRole("button", { name: "Tambah blok" }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("2");
  await page.getByTestId("block-video").getByRole("link", { name: /^Ubah blok/ }).click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Judul video").fill("Cara memakai");
  await panel.getByLabel("Link YouTube").fill("https://vimeo.com/1");
  await panel.getByRole("button", { name: /Simpan blok/ }).click();
  await expect(panel.getByRole("alert")).toContainText("YouTube");
  await expect(panel.getByLabel("Judul video")).toHaveValue("Cara memakai");
  await panel.getByLabel("Link YouTube").fill("https://www.youtube.com/shorts/aqz-KE-bpKQ");
  await panel.getByRole("button", { name: /Simpan blok/ }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("3");
});

test("a refused access link stays in its form", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill(`Ebook ${Date.now().toString(36)}`);
  await openMore(page);
  await page.getByLabel("Jenis produk").selectOption("digital");
  await page.getByLabel("Harga (Rp)").fill("25000");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  const form = page.getByRole("form", { name: "Tambah tautan akses" });
  await form.getByLabel("Label tautan").fill("Unduh PDF");
  await form.getByLabel("Tautan https://").fill("https://localhost/berkas");
  await form.getByRole("button", { name: "Tambah tautan" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.getByLabel("Label tautan")).toHaveValue("Unduh PDF");
  await expect(form.getByLabel("Tautan https://")).toHaveValue("https://localhost/berkas");
});

test("a refused redaction keeps its ticks and its reason", async ({ page }) => {
  const phone = testPhone();
  await cartWith(page, "kaos-katun-basic");
  await page.getByRole("link", { name: "Checkout", exact: true }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill("Uji Hapus");
  await page.getByLabel("Nomor HP").fill(phone);
  await page.getByLabel("Alamat lengkap").fill("Jl. Uji No. 5, Bandung 40111");
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const id = (await page.getByTestId("order-id").innerText()).replace("#", "");
  await page.context().clearCookies();

  await login(page, "owner-a@bukalaris.local");
  await page.goto(`/seller/privacy?q=${phone}`);
  const tick = page.getByLabel(`Pilih pesanan #${id}`);
  const reason = page.getByLabel("Alasan (wajib bila tetap hapus)");
  await tick.check();
  await reason.fill("Diminta pembeli lewat WhatsApp");
  await page.getByRole("button", { name: "Hapus data terpilih" }).click();
  await expect(page.getByTestId("privacy-results").getByRole("alert")).toContainText("belum selesai/dibatalkan");
  await expect(tick).toBeChecked();
  await expect(reason).toHaveValue("Diminta pembeli lewat WhatsApp");
  await page.getByLabel(/Tetap hapus pesanan/).check();
  await page.getByRole("button", { name: "Hapus data terpilih" }).click();
  await expect(page.getByRole("main").getByRole("status").and(page.locator(":not(.loading-late)"))).toContainText("Data kontak 1 pesanan dihapus permanen.");
});

test("a double click on the button of a confirm dialog sends the form once", async ({ page }) => {
  // The helper confirms every dialog with one click; this one adds the second click of a double click.
  await page.addInitScript(() => addEventListener("click", (e) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-confirm]") : null;
    if (button && !button.dataset.twice) { button.dataset.twice = "1"; setTimeout(() => button.click(), 30); }
  }));
  await login(page, "owner-a@bukalaris.local");
  const tag = Date.now().toString(36);
  await page.goto("/seller/landing-pages/new");
  await page.getByRole("textbox", { name: "Judul", exact: true }).fill(`Klik ${tag}`);
  await page.getByLabel("Alamat link").fill(`klik-${tag}`);
  await page.getByRole("button", { name: "Buat dan lanjut mengedit" }).click();
  await page.getByLabel("Tambah blok").selectOption("video");
  await page.getByRole("button", { name: "Tambah blok" }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("2");
  let sent = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/seller/landing-pages/")) sent++; });
  await page.getByTestId("block-video").getByRole("button", { name: "Hapus blok" }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("3");
  await expect(page.getByTestId("block-video")).toHaveCount(0);
  await page.waitForTimeout(1_000); // a second request would leave right after the first answer
  expect(sent).toBe(1);
});

test("a refused channel keeps what was typed and names the field", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/channels?panel=baru");
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Nama").fill("Website uji");
  await panel.getByLabel("Alamat website").fill("http://toko.example");
  await panel.getByRole("button", { name: "Buat channel" }).click();
  await expect(panel.getByRole("alert")).toContainText("Alamat website harus diawali https://");
  await expect(panel.getByLabel("Nama")).toHaveValue("Website uji");
  await expect(panel.getByLabel("Alamat website")).toHaveValue("http://toko.example");
});
