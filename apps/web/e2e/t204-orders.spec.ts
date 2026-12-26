import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import postgres from "postgres";
import { activateNoJs, chooseDestination, evidence, expectCheckout, login, shipByHand, testPhone, test } from "./helpers";

// T-204: an order from an abandoned cart (S-05), the total worked out by the server before it is saved (S-06), another variant of the same product before the
// booking (S-07) and the hand-over list for the courier (S-02). The rules and races are proven on PostgreSQL in packages/db/test/t204-g-orders.test.ts.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const DB_CWD = resolve(process.cwd(), "../../packages/db");
const OWNER = "owner-a@bukalaris.local";
const SLUG = "kaos-ganti-varian";
const node = (args: string[]) => execFileSync("node", args, { cwd: DB_CWD, env: { ...process.env, DATABASE_URL: url, PLATFORM_DATABASE_URL: process.env.E2E_PLATFORM_DATABASE_URL }, stdio: "pipe" });

test.beforeAll(async () => {
  if ((await sql`select 1 from product where slug = ${SLUG}`).length) return;
  node(["--input-type=module", "-e", `
    const { createDb } = await import("./src/client.ts");
    const { addVariant, createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const db = createDb(process.env.DATABASE_URL);
    const [u] = await db.$client\`select id from "user" where email = '${OWNER}'\`;
    const { scope } = await sellerContext(db, u.id);
    const id = await createProduct(scope, { title: "Kaos Ganti Varian", slug: "${SLUG}", status: "active", variant: { title: "Hitam", price: 70000, stock: 50, weightGrams: 1000 } });
    await addVariant(scope, id, { title: "Putih", price: 70000, stock: 50, weightGrams: 1000 });
    await addVariant(scope, id, { title: "Merah premium", price: 90000, stock: 50, weightGrams: 1000 });
    const { saveVoucher } = await import("./src/promotions/manage.ts");
    await saveVoucher(scope, { kind: "percent", scope: "all", value: 1000, code: "HITUNG10", startsAt: new Date(Date.now() - 864e5), endsAt: new Date(Date.now() + 864e6) });
    await db.$client.end();
  `]);
});
test.afterAll(() => sql.end());

const stockOf = async (title: string) => Number((await sql`select v.stock from variant v join product p on p.id = v.product_id where p.slug = ${SLUG} and v.title = ${title}`)[0]!.stock);

/** A buyer types the checkout and leaves; the sweep then finds the session idle. */
async function leaveCart(page: Page, name: string) {
  await page.goto(`/s/toko-a/products/${SLUG}`);
  await page.getByRole("spinbutton", { name: "Jumlah" }).fill("2");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Ayu");
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  const row = async () => (await sql`select id, shipping_address from checkout_session where buyer_name = ${name}`)[0];
  await expect.poll(async () => (await row())?.shipping_address, { timeout: 15_000 }).toBe("Jl. Merdeka No. 1, Bandung 40111");
  const { id } = (await row())!;
  await sql`update checkout_session set updated_at = now() - interval '70 minutes' where id = ${id}`;
  node(["src/cleanup.ts"]);
  await page.context().clearCookies();
  return Number(id);
}

test("an abandoned cart becomes an order; its variant is changed, it is shipped and stands on the hand-over list", async ({ page }, info) => {
  test.setTimeout(120_000);
  const name = `Keranjang ${info.project.name}`;
  const session = await leaveCart(page, name);
  await login(page, OWNER);
  await page.goto("/seller/customers/carts");
  await evidence(page, info, "t204-carts");
  await page.getByRole("link", { name: `Buat pesanan dari keranjang ${name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/orders/new\\?cart=${session}$`)); // the row, never the buyer
  await expect(page.getByTestId("chat-order-lines").getByRole("listitem")).toHaveCount(1);
  await page.getByRole("textbox", { name: "Cari kelurahan atau kecamatan" }).fill("menteng");
  await page.getByRole("link", { name: /^Pilih Menteng/ }).click();
  await expect(page.getByLabel("Nama", { exact: true })).toHaveValue(name);
  await expect(page.getByLabel("Alamat lengkap")).toHaveValue("Jl. Merdeka No. 1, Bandung 40111");
  expect(decodeURIComponent(page.url())).not.toContain(name);
  await page.getByRole("radio", { name: /JNE/ }).check();
  await page.getByRole("radio", { name: "Transfer bank ke rekening toko" }).or(page.getByRole("radio", { name: "Bayar di tempat (COD)" })).first().check();
  const total = (await page.getByTestId("chat-order-total").textContent())!;
  await evidence(page, info, "t204-cart-order");
  await page.getByRole("button", { name: "Catat pesanan" }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat$/);
  await expect(page.getByText(total).first()).toBeVisible();
  const id = /orders\/(\d+)/.exec(page.url())![1]!;
  expect((await sql`select status, buyer_name from checkout_session where id = ${session}`)[0]).toEqual({ status: "recovered", buyer_name: null });
  // The cart has its order: a second one is not offered.
  await page.goto(`/seller/orders/new?cart=${session}`);
  await expect(page.getByRole("alert").filter({ hasText: "Keranjang ini tidak ada lagi di daftar" })).toBeVisible();

  // S-07: only the variant at the same price is offered.
  const [black, white] = [await stockOf("Hitam"), await stockOf("Putih")];
  await page.goto(`/seller/orders/${id}`);
  await page.getByRole("link", { name: /^Ganti varian/ }).click();
  const panel = page.getByRole("dialog", { name: "Ganti varian" });
  await expect(panel.getByRole("radio")).toHaveCount(1);
  await panel.getByRole("radio", { name: /Putih/ }).check();
  await evidence(page, info, "t204-variant-panel");
  await panel.getByRole("button", { name: "Ganti varian" }).click();
  await expect(page.getByText("Varian diganti dan stoknya disesuaikan.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Kaos Ganti Varian · Putih" })).toBeVisible();
  await expect(page.getByText("Varian diganti: ").first()).toBeVisible();
  expect([await stockOf("Hitam"), await stockOf("Putih")]).toEqual([black + 2, white - 2]);
  await evidence(page, info, "t204-variant-changed");

  // S-02: once it has a waybill it stands on the list of its courier.
  await page.getByRole("button", { name: "Konfirmasi pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  await page.getByRole("button", { name: "Proses pesanan" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Diproses");
  await shipByHand(page, `UJI-${id}`);
  await expect(page.getByTestId("order-status")).toHaveText("Dikirim");
  await page.goto(`/seller/orders/${id}`);
  await expect(page.getByRole("link", { name: /^Ganti varian/ })).toHaveCount(0);
  await page.goto(`/seller/orders/print?ids=${id}`);
  const sheet = page.getByRole("article", { name: "Serah terima JNE" });
  await expect(sheet).toContainText(`UJI-${id}`);
  await expect(sheet).toContainText(name);
  await expect(sheet).not.toContainText("Jl. Merdeka");
  await expect(sheet.getByTestId("hand-over-count")).toHaveText("1");
  await expect(sheet.getByTestId("hand-over-cod")).toHaveText(total);
  await evidence(page, info, "t204-hand-over");
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole("button", { name: "Cetak", exact: true })).toBeHidden();
  await page.emulateMedia({ media: null });
});

for (const js of [true, false])
  test(`"Hitung total" shows the total with the voucher ${js ? "with" : "without"} JavaScript, and that total is saved`, async ({ browser, page: signIn, baseURL }, info) => {
    const used = async () => (await sql`select count(*)::int as n from discount_redemption r join discount v on v.id = r.discount_id where v.code = 'HITUNG10'`)[0]!.n as number;
    await login(signIn, OWNER);
    const context = await browser.newContext({ baseURL, javaScriptEnabled: js, viewport: signIn.viewportSize() ?? undefined, storageState: await signIn.context().storageState() });
    const page = await context.newPage();
    const act = (target: ReturnType<Page["getByRole"]>) => (js ? target.click() : activateNoJs(target));
    const variantId = (await sql`select v.id from variant v join product p on p.id = v.product_id where p.slug = ${SLUG} and v.title = 'Hitam'`)[0]!.id;
    await page.goto(`/seller/orders/new?i${variantId}=1&q=menteng`);
    await act(page.getByRole("link", { name: /^Pilih Menteng/ }));
    await page.getByLabel("Nama", { exact: true }).fill("Hitung Dulu");
    await page.getByLabel("Nomor HP").fill(testPhone());
    await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12 RT 01 RW 02, Jakarta 10310");
    await page.getByLabel("Kode voucher (opsional)").fill("HITUNG10");
    const [before, stock] = [await used(), await stockOf("Hitam")];
    await act(page.getByRole("button", { name: "Hitung total" }));
    const sum = page.getByTestId("chat-order-sum");
    await expect(sum).toContainText("Diskon barang");
    await expect(sum).toContainText("Rp 7.000");
    await expect(page.getByLabel("Nama", { exact: true })).toHaveValue("Hitung Dulu");
    expect([await used(), await stockOf("Hitam")]).toEqual([before, stock]); // nothing is taken by looking
    const total = (await page.getByTestId("chat-order-total").textContent())!;
    await evidence(page, info, `t204-hitung-${js ? "js" : "nojs"}`);
    await act(page.getByRole("button", { name: "Catat pesanan" }));
    await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=chat/);
    const id = /orders\/(\d+)/.exec(page.url())![1]!;
    const saved = (await sql`select total from "order" where id = ${id}`)[0]!;
    expect(Number(total.replace(/\D/g, ""))).toBe(Number(saved.total));
    expect(await used()).toBe(before + 1);
    await context.close();
  });
