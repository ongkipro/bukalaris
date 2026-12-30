import { expect, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { chooseDestination, enrolTotpViaApi, evidence, login, seedFixtureStore, testPhone, totp, test, openStep } from "./helpers";

// T-105 (ADR-0013 sections 4 and 7, SC-22 and SC-09): a store on its OWN Mengantar account, end to end on the fake seller client (no origin is
// configured, so no request leaves the process). The owner connects the key (T-104 screen), registers the pickup address, switches couriers
// and COD on, blocks a province for COD; the buyer sees only the enabled couriers and no COD to the blocked province; the owner books with a
// drop-off and the worker issues the resi. A disposable store and owner per project (TOTP enrolment is persistent auth state, T-82).

const DB_CWD = resolve(process.cwd(), "../../packages/db");
function q<T>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { createProduct } from "./src/seller/commerce/catalog.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    import { setPickupArea } from "./src/shipping/shipping.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

const main = (page: Page) => page.getByRole("main");
/** Submit a server-action form and wait for its POST, then load the page afresh: every form on the page starts from the saved state. */
async function saveAndReload(page: Page, form: Locator, button: string, path: string) {
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === path), form.getByRole("button", { name: button }).click()]);
  await page.goto(path);
}
/** Load `path` afresh until the worker has applied the expected state (a fresh navigation, never a reload racing a pending action). */
const reloadUntil = (page: Page, path: string, testId: string, text: string | RegExp) =>
  expect
    .poll(
      async () => {
        await page.goto(path);
        return (await page.getByTestId(testId).textContent())?.trim() ?? "";
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toMatch(text);

/** The kecamatan step alone: its kelurahan are then to be picked. */
async function chooseKecamatan(page: Page, keyword: string, pick: RegExp) {
  await page.getByLabel("Kecamatan tujuan").fill(keyword);
  await page.getByRole("button", { name: "Cari kecamatan" }).click();
  await page.getByRole("link", { name: pick }).click();
  await expect(page.getByLabel("Kelurahan / desa")).toBeEnabled();
}

/** A TOTP code of the next window (the enrolment just spent the current one). */
const nextCode = (secret: string) => totp(secret, Date.now() + 30_000);

test("a store on its own courier account: pickup registered, couriers and COD filtered for the buyer, booked with a drop-off on the store's key", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const store = seedFixtureStore("t105");
  const product = q<{ slug: string }>(`
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = '${store.email}'");
    const ctx = await sellerContext(app, u.id);
    if (!ctx.ok) throw new Error(ctx.reason);
    const id = await createProduct(ctx.scope, { title: "Kaos Uji Kurir", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const [p] = await admin.$client.unsafe("select coalesce(slug, catalog_id::text) as slug from product where id = " + id); // canonical segment: slug, else catalog id
    return { slug: p.slug };
  `);

  // 1. The owner connects the store's own key in sandbox (T-104 screen, step-up with a TOTP code).
  await login(page, store.email, "/seller");
  const secret = await enrolTotpViaApi(page, store.email);
  await page.goto("/seller/payments");
  // T-116: owner accepts the current seller terms before saving a provider key.
  const termsForm = page.getByRole("form", { name: "Setujui syarat penjual" });
  await termsForm.getByRole("checkbox").check();
  await termsForm.getByRole("button", { name: "Setujui syarat penjual" }).click();
  await expect(main(page).getByRole("status")).toContainText("Persetujuan syarat penjual tercatat");
  await openStep(page, "mengantar");
  const mengantar = page.getByRole("form", { name: "Simpan kunci Mengantar" });
  await mengantar.getByLabel("Lingkungan").selectOption("sandbox");
  await mengantar.getByLabel("Kunci API").fill(`T105-E2E-${info.project.name}-key-0123456789abcdef`);
  await mengantar.getByLabel(/Kode verifikasi/).fill(nextCode(secret));
  await mengantar.getByRole("button", { name: "Simpan dan cek" }).click();
  await expect(main(page).getByRole("status")).toContainText("Kunci lolos pengecekan");

  // 2. Shipping page: not ready until the pickup address is registered with that account.
  await page.goto("/seller/shipping");
  await expect(page.getByTestId("shipping-ready")).toHaveText("Belum siap");
  await expect(page.getByTestId("shipping-gaps")).toContainText("Alamat jemput belum terdaftar");
  const pickup = page.getByRole("form", { name: "Alamat jemput" });
  await pickup.getByLabel("Alamat jemput lengkap").fill("Jl. Braga No. 10, samping toko roti");
  await pickup.getByLabel("Nama penanggung jawab").fill("Budi Pemilik");
  await pickup.getByLabel("Nomor HP penanggung jawab").fill("081234567890");
  await saveAndReload(page, pickup, "Simpan dan daftarkan alamat", "/seller/shipping");
  // T-115 (ADR-0013 decision 41): shipping is ready only once the owner confirmed the account as new and dedicated to this store.
  await expect(page.getByTestId("shipping-ready")).toHaveText("Belum siap");
  await page.goto("/seller/shipping/account");
  const dedicated = page.getByRole("form", { name: "Konfirmasi akun khusus" });
  await dedicated.getByRole("checkbox").check();
  await saveAndReload(page, dedicated, "Konfirmasi akun khusus", "/seller/shipping/account");
  await page.goto("/seller/shipping");
  await expect(page.getByTestId("shipping-ready")).toHaveText("Belum ada kurir"); // a new store starts with every courier off

  // 3. Couriers: JNE with COD, SiCepat without; every other courier stays closed. COD blocked to DKI Jakarta.
  const couriers = page.getByRole("form", { name: "Kurir dan COD" });
  await couriers.getByLabel("Aktifkan JNE Express").check();
  await couriers.getByLabel("COD JNE Express").check();
  await couriers.getByLabel("Aktifkan SiCepat Ekspres").check();
  await expect(couriers.getByLabel("COD Anteraja")).toBeDisabled(); // no COD on a courier that is off
  await expect(couriers.getByLabel("Terima COD (bayar di tempat)")).toBeChecked();
  await couriers.locator("summary").filter({ hasText: "Provinsi tanpa COD" }).click();
  await couriers.getByLabel(/^DKI Jakarta/).check();
  await couriers.getByLabel("Biaya COD ditanggung").selectOption("seller");
  await saveAndReload(page, couriers, "Simpan", "/seller/shipping"); // one save writes all of it
  await expect(page.getByTestId("shipping-ready")).toHaveText("Siap kirim");
  await expect(couriers.getByText("2 kurir nyala, COD di 1")).toBeVisible();
  await expect(couriers.getByLabel("COD JNE Express")).toBeChecked();
  await expect(couriers.getByLabel(/^DKI Jakarta/)).toBeChecked();
  await expect(couriers.getByLabel("Biaya COD ditanggung")).toHaveValue("seller");
  await expect(couriers.getByLabel("Aktifkan Anteraja")).not.toBeChecked();
  await evidence(page, info, "t105-seller-shipping");

  // 4. The buyer (another browser context): only the enabled couriers, at the public rate; no COD to the blocked province.
  const buyerContext = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: page.viewportSize()!, isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch });
  const buyerPage = await buyerContext.newPage();
  await buyerPage.goto(`/s/${store.slug}/products/${product.slug}`);
  await expect(buyerPage.getByTestId("payment-note")).toHaveText("Bisa COD di area yang dilayani kurir."); // C10: JNE takes COD; no bank account is listed
  await buyerPage.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await buyerPage.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await buyerPage.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(buyerPage);
  const courierNames = buyerPage.locator('input[name="courier"]');
  await expect(courierNames).toHaveCount(2);
  await expect(buyerPage.locator('input[name="courier"][value="anteraja"]')).toHaveCount(0);
  await expect(buyerPage.locator("label").filter({ hasText: "JNE Express" })).toContainText(/Rp\s?12\.000/); // JNE at the public rate of the fake account, no margin
  await expect(buyerPage.locator('input[name="paymentMethod"][value="cod"]')).toHaveCount(0);
  await expect(buyerPage.getByText("COD tidak tersedia untuk area ini.")).toBeVisible();
  await evidence(buyerPage, info, "t105-checkout-no-cod");

  // The address steps ask the courier account once per keyword: typing, then the whole kecamatan. Picking a kelurahan and loading the page again ask nothing.
  const bucket = (kind: "area" | "quote") => `'seller-${kind}:store:' || (select id from store where slug = '${store.slug}')`;
  const asked = () => q<number>(`const [r] = await admin.$client.unsafe("select coalesce(sum(count), 0)::int as n from rate_limit where key = ${bucket("area")}"); return r.n;`);
  const before = asked();
  await chooseKecamatan(buyerPage, "bandung wetan", /^Pilih Bandung Wetan/);
  await buyerPage.getByLabel("Nama").fill("Budi Santoso");
  // A quote that fails (here: its limit is used up, in this window and the next) offers to ask again in place.
  q(`await admin.$client.unsafe("insert into rate_limit (key, window_start, count) select ${bucket("quote")}, to_timestamp((floor(extract(epoch from now()) / 600) + n) * 600), 6000 from generate_series(0, 1) n on conflict (key, window_start) do update set count = excluded.count");`);
  await buyerPage.getByLabel("Kelurahan / desa").selectOption({ label: "Citarum" });
  const courierStep = buyerPage.getByTestId("courier-step");
  await expect(courierStep.getByRole("alert")).toContainText("Terlalu banyak percobaan");
  const retry = courierStep.getByRole("link", { name: "Coba lagi" });
  expect(new URL((await retry.getAttribute("href"))!, buyerPage.url()).searchParams.toString()).toBe(new URL(buyerPage.url()).searchParams.toString());
  await evidence(buyerPage, info, "t105-quote-retry");
  q(`await admin.$client.unsafe("delete from rate_limit where key = ${bucket("quote")}");`);
  await retry.click();
  await expect(courierStep.locator("label").filter({ hasText: "JNE Express" })).toContainText("1–2 hari");
  await expect(retry).toHaveCount(0);
  await expect(buyerPage.getByLabel("Nama")).toHaveValue("Budi Santoso");
  expect(asked() - before).toBe(2);

  // Another province: COD on JNE only (SiCepat refuses COD on the route). The buyer orders COD with JNE.
  await chooseDestination(buyerPage, "gubeng", /^Pilih Gubeng/);
  await expect(buyerPage.locator('input[name="paymentMethod"][value="cod"]')).toHaveCount(1);
  await buyerPage.locator('input[name="courier"][value="JNE"]').check();
  await buyerPage.getByLabel("Nama").fill("Budi Santoso");
  await buyerPage.getByLabel("Nomor HP").fill(testPhone());
  await buyerPage.getByLabel("Alamat lengkap").fill("Jl. Gubeng No. 5, Surabaya 60281");
  await buyerPage.locator('input[name="paymentMethod"][value="cod"]').check();
  await buyerPage.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(buyerPage.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const orderId = (await buyerPage.getByTestId("order-id").textContent())!.replace("#", "");
  await buyerContext.close();

  // 5. The owner confirms and books with a drop-off on the store's own account; the worker issues the resi.
  const orderPath = `/seller/orders/${orderId}`;
  await page.goto(orderPath);
  await saveAndReload(page, page.getByRole("main"), "Konfirmasi pesanan", orderPath);
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await expect(page.getByTestId("cod-locked")).toHaveCount(0); // the platform COD gate does not apply to the store's own account
  const book = page.getByRole("form", { name: "Booking pengiriman" });
  await book.getByLabel("Antar sendiri ke agen kurir").check();
  await evidence(page, info, "t105-order-book");
  await saveAndReload(page, book, "Booking sekarang", orderPath);
  await reloadUntil(page, orderPath, "order-status", "Dikirim");
  await expect(page.getByTestId("shipment-resi")).toHaveText(/^FAKE-JNE-/);
  await expect(page.getByTestId("shipment-status")).toHaveText("Resi terbit, menunggu pickup");
  await expect(page.getByTestId("order-shipping-account")).toHaveText("Akun Mengantar: milik toko");
  await evidence(page, info, "t105-order-booked");
});

test("Owner console: the production switch for sellers' Mengantar keys stays closed until a sandbox pass is recorded", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/shipping?tab=akses");
  const section = page.getByTestId("mengantar-production");
  await expect(section.getByRole("heading", { name: "Panggilan produksi pada akun Mengantar milik penjual" })).toBeVisible();
  // No spec records a sandbox pass, so the switch is closed and opening it is not offered; the page says what comes first (the service refuses too: t105 of the database tests).
  await expect(section.getByTestId("production-state")).toHaveText("Tertutup");
  await expect(section.getByTestId("sandbox-pass")).toHaveText("Belum ada uji sandbox yang tercatat.");
  await expect(section).toContainText("Catat uji sandbox dulu.");
  await expect(section.getByRole("link", { name: "Ajukan pembukaan" })).toHaveCount(0);
  await expect(page.getByTestId("production-state")).toHaveText("Tertutup");
  await evidence(page, info, "t105-admin-production-switch");
});
