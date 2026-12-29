import { expect, test, type Page } from "@playwright/test"; // not the shared `test`: it answers every question by itself, and here the answer matters
import postgres from "postgres";
import { activateNoJs, inFilters, login, openMore, showInStore } from "./helpers";

// The catalogue tools of a seller: no product on sale at Rp0, many variants at once, the question before unsaved text is lost, the search in a
// collection, sorting and status changes for several products, and products from a CSV file.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const tag = `W2${Date.now().toString(36)}`;

test.afterAll(async () => {
  // Leave the store's catalogue as the other specs expect it.
  await sql`update product set status = 'archived' where title like ${`${tag}%`}`;
  await sql.end();
});
test.beforeEach(({ page }) => login(page, "owner-a@bukalaris.local"));

const main = (page: Page) => page.getByRole("main");
const question = (page: Page) => page.getByRole("alertdialog", { name: "Tinggalkan halaman ini?" });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
async function newProduct(page: Page, title: string, price: string) {
  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill(title);
  await page.getByLabel("Harga (Rp)").fill(price);
  await page.getByLabel("Berat (gram)").fill("200");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
}

test("a product on sale has a price: the browser says so on the field, the server for a draft at Rp0", async ({ page }, info) => {
  const title = `${tag} Tanpa Harga ${info.project.name}`;
  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill(title);
  await page.getByLabel("Berat (gram)").fill("200");
  await page.getByLabel("Harga (Rp)").fill("0");
  await openMore(page);
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  expect(await page.getByLabel("Harga (Rp)").evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
  await expect(page.getByLabel("Judul produk")).toHaveValue(title); // nothing typed is lost
  await page.getByLabel("Status").selectOption("draft");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await showInStore(page);
  await expect(main(page).getByRole("alert")).toContainText("masih Rp0");
});

test("two colours in two sizes are four variants with one save; a second run adds none", async ({ page }, info) => {
  await newProduct(page, `${tag} Kaos ${info.project.name}`, "50000");
  await page.getByRole("link", { name: "Tambah banyak" }).click();
  const panel = page.getByRole("dialog", { name: "Tambah banyak varian" });
  await panel.getByLabel("Warna").fill("Hitam, Putih");
  await panel.getByLabel("Ukuran").fill("M, L");
  await panel.getByLabel("Harga (Rp)", { exact: true }).fill("75000");
  await panel.getByLabel("Berat (gram)", { exact: true }).fill("250");
  await panel.getByLabel("Stok", { exact: true }).fill("3");
  await expect(panel.getByTestId("batch-row")).toHaveCount(4);
  await panel.getByLabel("Harga (Rp) Putih / L", { exact: true }).fill("80000");
  await noSideScroll(page);
  await panel.getByRole("button", { name: "Tambah 4 varian" }).click();
  await expect(panel).toBeHidden();
  await expect(main(page).getByRole("status").filter({ hasText: "Varian Default disembunyikan" })).toBeVisible();
  const rows = page.getByTestId("variant-row");
  await expect(rows).toHaveCount(5);
  await expect(rows.filter({ hasText: "Putih / L" })).toContainText(/Rp\s?80\.000/);
  await expect(rows.filter({ hasText: "Hitam / M" })).toContainText(/Rp\s?75\.000/);

  await page.getByRole("link", { name: "Tambah banyak" }).click();
  await panel.getByLabel("Warna").fill("hitam, PUTIH");
  await panel.getByLabel("Ukuran").fill("m, l");
  await expect(panel).toContainText("0 varian baru, 4 sudah ada dan dilewati.");
  await expect(panel.getByRole("button", { name: "Tambah varian" })).toBeDisabled();
});

test("a price typed in the variant table is kept by the save button of the page; Escape puts the old one back", async ({ page }, info) => {
  await newProduct(page, `${tag} Celana ${info.project.name}`, "50000");
  const price = page.getByRole("button", { name: /^Ubah harga / });
  const field = page.getByTestId("variant-row").locator("input[data-saves-itself]"); // not the cost field beside it
  await price.click();
  await field.fill("65000");
  await page.getByRole("button", { name: "Simpan produk" }).click();
  await expect(price).toHaveText(/Rp\s?65\.000/);
  await page.reload();
  await expect(price).toHaveText(/Rp\s?65\.000/);
  await price.click();
  await field.fill("70000");
  await field.press("Escape");
  await expect(price).toHaveText(/Rp\s?65\.000/);
  await page.reload();
  await expect(price).toHaveText(/Rp\s?65\.000/);
});

test("leaving a product with unsaved text asks first; not when nothing changed or just after saving", async ({ page }, info) => {
  const title = `${tag} Tas ${info.project.name}`;
  await newProduct(page, title, "50000");
  const back = main(page).getByRole("link", { name: "Semua produk" });
  const text = page.getByLabel("Deskripsi", { exact: true });

  const save = page.getByRole("button", { name: "Simpan produk" });
  const bar = page.getByTestId("save-bar");
  await expect(save).toHaveCount(1);
  await expect(bar.getByText("Belum disimpan")).toHaveCount(0);
  await text.fill("Salah ketik");
  await expect(bar.getByText("Belum disimpan")).toBeVisible();
  await expect(save).toHaveCount(1);
  await bar.getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("alertdialog", { name: "Buang isian?" }).getByRole("button", { name: "Buang" }).click();
  await expect(text).toHaveValue("");
  await expect(bar.getByText("Belum disimpan")).toHaveCount(0);

  // Another change of the same product (its status, from the header) leaves the typed text alone.
  await text.fill("Belum selesai");
  await page.getByRole("button", { name: "Draf, ubah tampilan di toko" }).click();
  await page.getByRole("menuitem", { name: "Tampilkan di toko" }).click();
  await expect(page.getByRole("button", { name: "Aktif, ubah tampilan di toko" })).toBeVisible();
  await expect(text).toHaveValue("Belum selesai");
  const address = page.url();

  await text.fill("Deskripsi panjang\ndua baris");
  await back.click();
  await question(page).getByRole("button", { name: "Batal" }).click();
  await expect(question(page)).toBeHidden();
  expect(page.url()).toBe(address);
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");
  // The back button of a phone: a step within this product (before its status changed) keeps the text and asks nothing; the step that leaves it asks the same.
  await page.evaluate(() => history.back());
  await expect(page).not.toHaveURL(address);
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");
  const earlier = page.url();
  await page.evaluate(() => history.back());
  await question(page).getByRole("button", { name: "Batal" }).click();
  await expect(question(page)).toBeHidden();
  expect(page.url()).toBe(earlier);
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");

  await page.getByRole("button", { name: "Simpan produk" }).click();
  await expect(page.getByText("Tersimpan.")).toBeVisible();
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");
  await back.click(); // just saved
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");
  await text.fill("Belum disimpan");
  await page.evaluate(() => history.back());
  await question(page).getByRole("button", { name: "Tinggalkan" }).click();
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(text).toHaveValue("Deskripsi panjang\ndua baris");
  await back.click(); // nothing changed
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();

  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill("Belum disimpan");
  await back.click();
  await question(page).getByRole("button", { name: "Tinggalkan" }).click();
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();

  await page.goto("/seller/products/new");
  await page.getByLabel("Judul produk").fill("Belum disimpan");
  const asked = page.waitForEvent("dialog");
  const reload = page.reload().catch(() => null);
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
  await reload;
});

test("a panel with typed text asks before Escape, X and back; an untouched one closes at once", async ({ page }, info) => {
  await newProduct(page, `${tag} Panel ${info.project.name}`, "50000");
  const opener = page.getByRole("link", { name: "Tambah banyak" });
  const panel = page.getByRole("dialog", { name: "Tambah banyak varian" });
  const asks = page.getByRole("alertdialog", { name: "Buang isian?" });
  await opener.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(asks).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await panel.getByLabel("Warna").fill("Hitam");
  await panel.getByLabel("Warna").fill(""); // taken away again: nothing to lose
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(asks).toHaveCount(0);

  await opener.click();
  await panel.getByLabel("Warna").fill("Hitam");
  for (const leave of [() => page.keyboard.press("Escape"), () => panel.getByRole("button", { name: "Tutup", exact: true }).click(), () => page.evaluate(() => history.back())]) {
    await leave();
    await asks.getByRole("button", { name: "Lanjut isi" }).click();
    await expect(asks).toBeHidden();
    await expect(panel.getByLabel("Warna")).toHaveValue("Hitam");
    await expect(page).toHaveURL(/[?&]panel=/);
  }
  await page.evaluate(() => history.back());
  await asks.getByRole("button", { name: "Buang" }).click();
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]panel=/);
});

test("a product opened right after typing in the search stays open", async ({ page }, info) => {
  const title = `${tag} Cepat ${info.project.name}`;
  await newProduct(page, title, "50000");
  await page.goto("/seller/products");
  await page.waitForLoadState("networkidle");
  const link = page.getByRole("link", { name: title, exact: true });
  await expect(link).toBeVisible();
  // The product takes longer to arrive than the 300 ms the search waits, as on a slow phone.
  await page.route(/\/seller\/products\/\d+\?.*_rsc=/, async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.continue();
  });
  await page.getByLabel("Cari nama, SKU, atau ID produk").fill(title);
  await link.evaluate((a: HTMLAnchorElement) => a.click());
  await expect(page.getByLabel("Judul produk")).toHaveValue(title);
  await expect(page).toHaveURL(/\/seller\/products\/\d+$/);
});

test("without JavaScript the list is filtered by a form and sorted by links", async ({ page, browser }, info) => {
  await newProduct(page, `${tag} Polos ${info.project.name}`, "50000");
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, javaScriptEnabled: false, viewport: page.viewportSize(), storageState: await page.context().storageState() });
  const plain = await ctx.newPage();
  await plain.goto(`/seller/products?q=${tag}`);
  await plain.getByRole("combobox", { name: "Jenis", exact: true }).selectOption("physical");
  await activateNoJs(plain.getByRole("button", { name: "Terapkan" }));
  await expect(plain).toHaveURL(/kind=physical/);
  await expect(plain).toHaveURL(new RegExp(`q=${tag}`));
  await activateNoJs(plain.locator("summary", { hasText: "Urutkan: Terbaru" }));
  await activateNoJs(plain.getByRole("link", { name: "Harga terendah" }));
  await expect(plain).toHaveURL(/sort=price/);
  await expect(plain).toHaveURL(/kind=physical/);
  await ctx.close();
});

test("a collection is filled by search, ordered by keyboard, and what was taken out comes back", async ({ page, browser }, info) => {
  const names = ["Apel", "Belimbing", "Ceri"].map((n) => `${tag} ${n} ${info.project.name}`);
  for (const name of names) await newProduct(page, name, "10000");
  await page.goto("/seller/collections/new");
  const slug = `${tag}-${info.project.name}`.toLowerCase();
  await page.getByLabel("Judul koleksi").fill(`${tag} Buah`);
  await page.getByLabel("Alamat link").fill(slug);
  const search = page.getByRole("searchbox", { name: "Cari produk" });
  const rows = page.getByTestId("collection-product");
  const [apel, belimbing, ceri] = names as [string, string, string];
  await search.fill(apel);
  await search.press("Enter"); // takes the first one found, and does not save the form
  await expect(page).toHaveURL(/collections\/new/);
  await expect(rows).toHaveText([new RegExp(apel)]);
  for (const name of [belimbing, ceri]) {
    await search.fill(name);
    await page.getByRole("button", { name: `Tambahkan ${name}`, exact: true }).click();
  }
  const up = page.getByRole("button", { name: `Naikkan ${ceri}` });
  await up.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  await expect(rows).toHaveText([new RegExp(ceri), new RegExp(apel), new RegExp(belimbing)]);
  await noSideScroll(page);
  await page.getByRole("button", { name: "Simpan koleksi" }).click();
  await expect(page.getByTestId("collection-id")).toBeVisible();
  const saved = () => sql<{ title: string }[]>`select p.title from collection c join collection_product cp on cp.collection_id = c.id join product p on p.id = cp.product_id where c.slug = ${slug} order by cp.position`.then((r) => r.map((x) => x.title));
  expect(await saved()).toEqual([ceri, apel, belimbing]);

  // Without JavaScript the same buttons send one change each.
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, javaScriptEnabled: false, viewport: page.viewportSize(), storageState: await page.context().storageState() });
  const plain = await ctx.newPage();
  await plain.goto(page.url().split("?")[0]!);
  await activateNoJs(plain.getByRole("button", { name: `Turunkan ${ceri}` }));
  await expect(plain.getByTestId("collection-product")).toHaveText([new RegExp(apel), new RegExp(ceri), new RegExp(belimbing)]);
  await ctx.close();

  await page.reload();
  await page.getByRole("button", { name: `Keluarkan ${ceri}` }).click();
  await page.getByRole("button", { name: "Simpan koleksi" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Urungkan", exact: true }).click();
  await expect(rows).toHaveText([new RegExp(apel), new RegExp(ceri), new RegExp(belimbing)]);
  await sql`delete from collection where slug = ${slug}`;
});

test("price and stock change in their cell: Enter saves, Escape restores, Rp0 on sale is refused, a stock that moved is shown and not overwritten", async ({ page }, info) => {
  const name = `${tag} Sel ${info.project.name}`;
  await newProduct(page, name, "50000");
  await showInStore(page);
  await expect(page.getByRole("button", { name: "Aktif, ubah tampilan di toko" })).toBeVisible();
  await page.goto(`/seller/products?q=${encodeURIComponent(name)}`);
  const row = page.getByTestId("product-row");
  const cell = (what: "harga" | "stok") => row.getByRole("button", { name: new RegExp(`^Ubah ${what} `) });
  const field = (what: "Harga" | "Stok") => row.getByRole("textbox", { name: new RegExp(`^${what} `) });
  await cell("harga").click();
  await field("Harga").fill("60000");
  await page.keyboard.press("Enter");
  await expect(cell("harga")).toHaveText(/Rp\s60\.000/);
  await expect(cell("harga")).toBeFocused();
  await page.keyboard.press("Enter");
  await field("Harga").fill("1");
  await page.keyboard.press("Escape");
  await expect(cell("harga")).toHaveText(/Rp\s60\.000/);
  await cell("harga").click();
  await field("Harga").fill("0");
  await page.keyboard.press("Enter");
  await expect(row.getByRole("status").filter({ hasText: /\S/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await sql`update variant set stock = 9 where product_id = (select id from product where title = ${name})`;
  if ((page.viewportSize()?.width ?? 0) < 640) return noSideScroll(page); // a phone row has no stock cell; the product's page changes it
  await cell("stok").click();
  await field("Stok").fill("3");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Sudah berubah jadi 9.");
  expect((await sql`select stock, price::int as price from variant where product_id = (select id from product where title = ${name})`)[0]).toEqual({ stock: 9, price: 60_000 });
  await noSideScroll(page);
});

test("the list is sorted by price, and several products change status with a reason for the one that may not", async ({ page }, info) => {
  const base = `${tag} Status ${info.project.name}`;
  await newProduct(page, `${base} mahal`, "90000");
  await newProduct(page, `${base} murah`, "20000");
  await newProduct(page, `${base} kosong`, "0");
  await page.goto(`/seller/products?q=${encodeURIComponent(base)}`);
  await inFilters(page, async () => {
    await page.getByRole("button", { name: "Urutkan: Terbaru" }).click();
    await page.getByRole("menuitem", { name: "Harga terendah" }).click();
    await expect(page).toHaveURL(/sort=price/);
  });
  const rows = page.getByTestId("product-row");
  await expect(rows).toHaveText([/kosong/, /murah/, /mahal/]);
  await noSideScroll(page);

  await page.getByRole("checkbox", { name: `Pilih ${base} mahal` }).check();
  await page.getByRole("checkbox", { name: `Pilih ${base} murah` }).check();
  await page.getByRole("checkbox", { name: `Pilih ${base} kosong` }).check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Aktifkan" }).click();
  await expect(page.getByText("2 dari 3 produk diaktifkan.")).toBeVisible();
  const refused = page.getByRole("list", { name: "Produk yang tidak berubah" });
  await expect(refused.getByRole("listitem")).toHaveCount(1);
  await expect(refused).toContainText(`${base} kosong`);
  await expect(refused).toContainText("masih Rp0");
  await expect(rows.filter({ hasText: "murah" })).toContainText("Aktif");
  await expect(rows.filter({ hasText: "kosong" })).toContainText("Draf");
  // The refused one stays ticked, so it can be tried again; the others are let go.
  await expect(page.getByTestId("bulk-bar")).toContainText("1 dipilih di halaman ini");
  await expect(page.getByRole("checkbox", { name: `Pilih ${base} kosong` })).toBeChecked();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Batal pilih" }).click();
  await expect(page.getByTestId("bulk-bar")).toBeHidden();

  await page.getByRole("checkbox", { name: `Pilih ${base} mahal` }).check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Arsipkan" }).click();
  await expect(rows.filter({ hasText: "mahal" })).toContainText("Diarsipkan");
  await page.getByRole("button", { name: "Urungkan", exact: true }).click();
  await expect(rows.filter({ hasText: "mahal" })).toContainText("Aktif"); // back to its own state, not to a draft
});

test("the answer stays when every product of the tab has changed", async ({ page }, info) => {
  const base = `${tag} Habis ${info.project.name}`;
  await newProduct(page, `${base} satu`, "10000");
  await newProduct(page, `${base} dua`, "20000");
  await page.goto(`/seller/products?tab=draft&q=${encodeURIComponent(base)}`);
  await expect(page.getByTestId("product-row")).toHaveCount(2);
  await page.getByRole("checkbox", { name: `Pilih ${base} satu` }).check();
  await page.getByRole("checkbox", { name: `Pilih ${base} dua` }).check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Aktifkan" }).click();
  await expect(page.getByText("Tidak ada produk yang cocok")).toBeVisible();
  await expect(page.getByText("2 dari 2 produk diaktifkan.")).toBeVisible();
  await expect(page.getByTestId("bulk-bar")).toBeHidden();
});

test("a CSV file is checked row by row, then becomes drafts", async ({ page }, info) => {
  const name = `${tag} Impor ${info.project.name}`;
  const file = (...rows: string[]) => ({ name: "produk.csv", mimeType: "text/csv", buffer: Buffer.from(["nama;harga;stok;berat_gram;warna", ...rows].join("\r\n")) });
  await page.goto("/seller/products?panel=impor");
  const panel = page.getByRole("dialog", { name: "Impor produk dari CSV" });
  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "Unduh contoh file" }).click();
  expect((await download).suggestedFilename()).toBe("contoh-produk.csv");

  await panel.getByLabel("File CSV").setInputFiles(file(`${name};75.000;5;200;Hitam`, `${name};75,000;5;200;Putih`));
  await panel.getByRole("button", { name: "Periksa file" }).click();
  await expect(panel).toContainText("1 dari 2 baris perlu diperbaiki");
  await expect(panel.getByTestId("import-row").nth(1)).toContainText("“75,000” tidak terbaca");
  await expect(panel.getByRole("button", { name: "Simpan sebagai draf" })).toHaveCount(0);
  await noSideScroll(page);

  await panel.getByRole("button", { name: "Pilih file lain" }).click();
  await panel.getByLabel("File CSV").setInputFiles(file(`${name};75.000;5;200;Hitam`, `${name};80.000;5;200;Putih`));
  await panel.getByRole("button", { name: "Periksa file" }).click();
  await expect(panel).toContainText("1 produk, 2 varian. Semua masuk sebagai draf.");
  await panel.getByRole("button", { name: "Simpan sebagai draf" }).click();
  await expect(page).toHaveURL(/tab=draft/);
  await expect(page.getByTestId("product-row").filter({ hasText: name })).toContainText("Draf");
  expect(await sql`select p.status, v.price::int as price, v.color from product p join variant v on v.product_id = p.id where p.title = ${name} order by v.id`).toEqual([
    { status: "draft", price: 75_000, color: "Hitam" },
    { status: "draft", price: 80_000, color: "Putih" },
  ]);
});
