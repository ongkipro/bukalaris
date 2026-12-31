import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { chooseDestination, DEV_PASSWORD, evidence, expectCheckout, login, openStep, seedFixtureStore, test, testPhone, totp } from "./helpers";

// T-205, lane availability: hide a variant (N-16), close the store for a holiday (R-05), and the setup links of "Akun & rekening" (N-04, N-08).
function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    import { addVariant, createProduct } from "./src/seller/commerce/catalog.ts";
    import { setPickupAddress, setPickupArea } from "./src/shipping/shipping.ts";
    import { appendBlock, createLandingPage, getLandingPage, newBlock, publishLandingPage, saveDraft } from "./src/storefront/landing.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: resolve(process.cwd(), "../../packages/db"), env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string) => runDb<T[]>(`return await admin.$client.unsafe(${JSON.stringify(statement)});`);

/** A store with one shirt in M and L, and a landing page that sells it. */
function shop(prefix: string) {
  const s = seedFixtureStore(prefix);
  const made = runDb<{ storeId: number; productId: number }>(`
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = '${s.email}'");
    const { scope } = await sellerContext(admin, u.id);
    await setPickupArea(scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    await setPickupAddress(scope, { addressText: "Jl. Braga No. 1, Bandung" });
    const productId = await createProduct(scope, { title: "Kaos Libur", slug: "kaos-libur", status: "active", variant: { title: "Ukuran M", price: 80000, stock: 9, weightGrams: 500 } });
    await addVariant(scope, productId, { title: "Ukuran L", price: 85000, stock: 9, weightGrams: 500 });
    const id = await createLandingPage(scope, { title: "Promo Libur", slug: "promo-libur" });
    const p = await getLandingPage(scope, id);
    await publishLandingPage(scope, id, await saveDraft(scope, id, p.draft.id, appendBlock(p.draft.document, { ...newBlock("order"), productId })));
    return { storeId: scope.storeId, productId };
  `);
  return { ...s, ...made, home: `/s/${s.slug}` };
}
/** A WIB day, as the date field holds it. */
const day = (ahead: number) => new Date(Date.now() + 7 * 3_600_000 + ahead * 86_400_000).toISOString().slice(0, 10);
const notice = (page: Page) => page.getByRole("main").getByRole("status").first();

test("a hidden variant leaves the shop and the open cart says so; the last one that shows stays", async ({ page, browser }, info) => {
  const s = shop("sembunyi");
  const context = await browser.newContext({ viewport: page.viewportSize(), baseURL: info.project.use.baseURL });
  const buyer = await context.newPage();
  await buyer.goto(`${s.home}/produk/kaos-libur`);
  await buyer.getByRole("radio", { name: /Ukuran L/ }).check();
  await buyer.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await expect(buyer.getByRole("link", { name: "Checkout" })).toBeVisible();

  await login(page, s.email);
  await page.goto(`/seller/products/${s.productId}`);
  const menu = async (title: string) => { await page.getByRole("button", { name: `Aksi untuk varian ${title}` }).click(); };
  await menu("Ukuran L");
  await page.getByRole("menuitem", { name: "Sembunyikan" }).click();
  await expect(notice(page)).toContainText("Varian disembunyikan.");
  const row = page.getByTestId("variant-row").filter({ hasText: "Ukuran L" });
  await expect(row).toContainText("Disembunyikan");
  await evidence(page, info, "t205-variant-hidden");
  await menu("Ukuran M");
  await expect(page.getByRole("menuitem", { name: /Sembunyikan/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  await buyer.reload();
  await expect(buyer.getByText("Varian ini sedang tidak dijual. Hapus dari keranjang.")).toBeVisible();
  await expect(buyer.getByRole("link", { name: "Checkout" })).toHaveCount(0);
  await evidence(buyer, info, "t205-cart-hidden-variant");
  for (const path of [`${s.home}/produk/kaos-libur`, `${s.home}/lp/promo-libur`]) {
    await buyer.goto(path);
    await expect(buyer.getByText("Kaos Libur").first()).toBeVisible();
    expect(await buyer.content(), path).not.toContain("Ukuran L"); // structured data and page payload included
  }

  await menu("Ukuran L");
  await page.getByRole("menuitem", { name: "Tampilkan lagi" }).click();
  await expect(notice(page)).toContainText("Varian tampil lagi di toko.");
  await buyer.goto(`${s.home}/produk/kaos-libur`);
  await expect(buyer.getByText("Ukuran L", { exact: true })).toBeVisible();
  await context.close();
});

test("a store closed for a holiday stays readable, takes no order, and opens again by itself or by hand", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = shop("libur");
  const context = await browser.newContext({ viewport: page.viewportSize(), baseURL: info.project.use.baseURL });
  const buyer = await context.newPage();
  // A checkout that was open and filled in before the store closed.
  await buyer.goto(`${s.home}/produk/kaos-libur`);
  await buyer.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await buyer.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(buyer, s.name);
  await chooseDestination(buyer);
  await buyer.getByLabel("Nama").fill("Budi Santoso");
  await buyer.getByLabel("Nomor HP").fill(testPhone());
  await buyer.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");

  await expect(buyer.getByRole("button", { name: "Buat pesanan" })).toBeVisible();

  await login(page, s.email);
  await page.goto("/seller/settings");
  const form = page.getByRole("form", { name: "Tutup sementara" });
  await form.getByLabel("Tutup sampai").fill(day(3));
  await form.getByLabel("Pesan untuk pembeli (opsional)").fill("<b>Kami libur</b> Lebaran");
  await form.getByRole("button", { name: "Tutup toko" }).click();
  await expect(notice(page)).toContainText("Toko ditutup sementara.");
  await expect(page.locator("#tutup")).toContainText("Tutup sampai");
  await page.locator("#tutup").scrollIntoViewIfNeeded();
  await evidence(page, info, "t205-settings-closed");

  // The page that was still open: either a save of the typed contact has already replaced its form by the closed notice, or the server refuses the order.
  const send = buyer.getByRole("button", { name: "Buat pesanan" });
  await send.click({ timeout: 3_000 }).catch(() => {});
  await expect(buyer.getByRole("main")).toContainText(/toko (sedang )?tutup|tutup sampai/i);
  await expect(buyer.getByRole("heading", { name: "Pesanan diterima" })).toHaveCount(0);
  expect(q(`select id from "order" where store_id = ${s.storeId}`)).toEqual([]);
  await buyer.goto(`/checkout?store=${s.slug}`);
  await expect(buyer.getByRole("heading", { name: "Toko sedang tutup" })).toBeVisible();
  await evidence(buyer, info, "t205-checkout-closed");

  for (const [step, path] of [["product", `${s.home}/produk/kaos-libur`], ["landing", `${s.home}/lp/promo-libur`], ["cart", `${s.home}/keranjang`]] as const) {
    await buyer.goto(path);
    await expect(buyer.getByTestId("store-paused")).toContainText("<b>Kami libur</b> Lebaran"); // text, never markup
    await expect(buyer.getByTestId("paused-buy")).toContainText("Belum bisa dipesan.");
    await expect(buyer.getByRole("button", { name: /keranjang$|Beli sekarang|Lanjut ke checkout/ })).toHaveCount(0);
    await expect(buyer.getByRole("link", { name: "Checkout" })).toHaveCount(0);
    if (step === "product") expect((await buyer.locator('script[type="application/ld+json"]').allTextContents()).join()).toContain("schema.org/OutOfStock"); // T-209
    await evidence(buyer, info, `t205-closed-${step}`);
  }

  // The last closed day has passed: nothing ran, and the very next page load sells again.
  q(`update store set closed_until = ((now() at time zone 'Asia/Jakarta')::date - 1) where id = ${s.storeId}`);
  await buyer.goto(`${s.home}/produk/kaos-libur`);
  await expect(buyer.getByTestId("store-paused")).toHaveCount(0);
  await expect(buyer.getByRole("button", { name: "Beli sekarang" })).toBeVisible();
  expect((await buyer.locator('script[type="application/ld+json"]').allTextContents()).join()).toContain("schema.org/InStock");

  q(`update store set closed_until = ((now() at time zone 'Asia/Jakarta')::date + 5) where id = ${s.storeId}`);
  await page.goto("/seller/settings");
  await page.getByRole("button", { name: "Buka sekarang" }).click();
  await expect(notice(page)).toContainText("Toko dibuka lagi.");
  await buyer.goto(`${s.home}/keranjang`);
  await expect(buyer.getByRole("link", { name: "Checkout" })).toBeVisible();
  await context.close();
});

test("Akun & rekening: no form asks for a code nobody has, and each setup gap leads to its screen", async ({ page }, info) => {
  test.setTimeout(120_000);
  const s = seedFixtureStore("kunci", { legacy: false });
  await login(page, s.email);
  await page.goto("/seller/payments");
  await openStep(page, "mengantar");
  await openStep(page, "rekening");
  await expect(page.locator('input[name="code"]')).toHaveCount(0);
  await expect(page.getByTestId("mfa-link")).toHaveCount(2);
  await evidence(page, info, "t205-payments-no-mfa");

  // The link leads to the switch, and the switch leads back.
  await page.getByTestId("mfa-link").first().getByRole("link").click();
  await page.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
  await page.getByRole("button", { name: "Mulai aktivasi" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Kode 6 digit dari aplikasi").fill(totp(secret));
  await page.getByRole("button", { name: "Verifikasi dan aktifkan" }).click();
  await page.getByRole("link", { name: /^Lanjut ke/ }).click();
  await expect(page).toHaveURL(/\/seller\/payments$/);
  await expect(page.getByTestId("mfa-link")).toHaveCount(0);

  const terms = page.getByRole("form", { name: "Setujui syarat penjual" });
  await terms.getByRole("checkbox").check();
  await terms.getByRole("button", { name: "Setujui syarat penjual" }).click();
  await expect(notice(page)).toContainText("Persetujuan syarat penjual tercatat");
  await openStep(page, "mengantar");
  const key = page.getByRole("form", { name: "Simpan kunci Mengantar" });
  await key.getByLabel("Kunci API").fill("CANARY-MA-t205-e2e-key-0123456789abcdef");
  await key.getByLabel(/Kode verifikasi/).fill(totp(secret, Date.now() + 30_000));
  await key.getByRole("button", { name: "Simpan dan cek" }).click();
  await expect(notice(page)).toContainText("Kunci lolos pengecekan");
  const gaps = page.getByTestId("mengantar-gaps");
  const links = gaps.getByRole("link");
  expect(await links.count()).toBeGreaterThan(0);
  await expect(links).toHaveCount(await gaps.getByRole("listitem").count());
  await evidence(page, info, "t205-payments-gaps");
  for (const href of await links.evaluateAll((all) => all.map((a) => a.getAttribute("href")!))) {
    await page.goto(href);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const anchor = href.split("#")[1];
    if (anchor) await expect(page.locator(`#${anchor}`)).toBeVisible();
  }
});
