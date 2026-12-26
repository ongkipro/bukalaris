import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { chooseDestination, evidence, login, seedFixtureStore, testPhone, test } from "./helpers";

// T-204, lane finance, at desktop and 320 px: the owner notes that the courier paid out COD and takes one note back (S-03);
// the buyer of a transfer order sees the unique code and more time once the owner gives it (S-04, S-08).

const DB_CWD = resolve(process.cwd(), "../../packages/db");
function node<T>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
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

/** A store on its own (sandbox) Mengantar account with one listed bank account, as in t113.spec.ts, with COD on. */
function bankTransferStore(slug: string, email: string, accountNumber: string) {
  return node<{ storeId: number; productSlug: string }>(`
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { setPickupArea, setPickupAddress } = await import("./src/shipping/shipping.ts");
    const { sealCredential, keyFingerprint, keyHint } = await import("./src/shipping/credentials.ts");
    const { saveCourierRules } = await import("./src/shipping/rules.ts");
    const { confirmDedicatedAccount } = await import("./src/shipping/sync.ts");
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = '${email}'");
    const [s] = await admin.$client.unsafe("select id from store where slug = '${slug}'");
    const ctx = await sellerContext(app, u.id, Number(s.id));
    const productId = await createProduct(ctx.scope, { title: "Kaos T204 ${slug.slice(-6)}", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const mkey = "E2E-T204-MENGANTAR-" + Date.now() + "-0123456789abcdef";
    const [sacc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [s.id, "store:" + s.id]);
    const sealed = sealCredential("shipping_credentials", mkey, Number(s.id), Number(sacc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [sealed.sealedKey, sealed.keyId, keyFingerprint("shipping_credentials", mkey), keyHint(mkey), sacc.id]);
    await confirmDedicatedAccount(ctx.scope, { confirmed: true });
    await setPickupAddress(ctx.scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(ctx.scope, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
    await admin.$client.begin(async (tx) => {
      const [p] = await tx.unsafe("insert into store_step_up_proof (store_id, user_id, session_id, action_key, subject_kind, subject_id, expires_at, consumed_at) values ($1, $2, 'e2e-t204', 'integrations.bank_account', 'store', 'bank_transfer', now() + interval '5 minutes', now()) returning id", [s.id, u.id]);
      await tx.unsafe("insert into store_bank_account (store_id, bank_code, account_number, holder_name, created_by, step_up_ref) values ($1, 'BCA', $2, 'Budi Pemilik', $3, $4)", [s.id, '${accountNumber}', u.id, p.id]);
    });
    const [prod] = await admin.$client.unsafe("select coalesce(slug, catalog_id::text) as slug from product where id = $1", [productId]);
    return { storeId: Number(s.id), productSlug: prod.slug };
  `);
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function buy(browser: Browser, page: Page, info: TestInfo, slug: string, productSlug: string, method: "cod" | "bank_transfer") {
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
  const bp = await ctx.newPage();
  await bp.goto(`/s/${slug}/products/${productSlug}`);
  await bp.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await bp.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await bp.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(bp);
  await bp.getByLabel("Nama").fill("Budi Santoso");
  await bp.getByLabel("Nomor HP").fill(testPhone());
  await bp.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await bp.locator(`input[name="paymentMethod"][value="${method}"]`).check();
  await bp.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(bp.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  return { ctx, bp, orderId: Number((await bp.getByTestId("order-id").textContent())!.replace("#", "")) };
}

/** The courier's word, `days` ago. A sandbox order is a test order and never on a money screen, so the mark is taken off; superuser, guards off, disposable database. */
const deliver = (ids: number[], days: number) => node(`
  await admin.$client.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    await tx.unsafe("update \\"order\\" set status = 'completed', tracking_number = 'T204-' || id, test_order = false, confirmed_at = now(), paid_at = now() - interval '${days} days' where id in (${ids.join(",")})");
  });
`);

test("the owner notes a COD payout for several orders and takes one back with a reason", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const store = seedFixtureStore("t204c");
  const { productSlug } = bankTransferStore(store.slug, store.email, `71${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(10, "0"));
  const ids: number[] = [];
  for (let i = 0; i < 2; i++) {
    const o = await buy(browser, page, info, store.slug, productSlug, "cod");
    ids.push(o.orderId);
    await o.ctx.close();
  }
  const [first, second] = ids as [number, number];
  deliver([first], 5);
  deliver([second], 2);

  await login(page, store.email, "/seller");
  await page.goto("/seller/finance");
  await expect(page.getByTestId("finance-courier")).toBeVisible();
  await noSideScroll(page);
  await evidence(page, info, "t204-finance-with-courier");
  await page.getByTestId("finance-cod-payout").click();
  await expect(page.getByRole("heading", { name: "COD di kurir", level: 1 })).toBeVisible();
  const rows = page.getByTestId("cod-payout-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(`#${first}`); // oldest first
  await expect(rows.first().getByTestId("cod-payout-when")).toHaveText("5 hari");
  await noSideScroll(page);
  await evidence(page, info, "t204-cod-waiting");

  const form = page.getByRole("form", { name: "Tandai COD sudah cair" });
  await form.getByRole("button", { name: /Tandai sudah cair/ }).click();
  await expect(form.getByRole("alert")).toContainText("Pilih minimal satu pesanan");
  await form.getByRole("button", { name: "Pilih semua di halaman ini" }).click();
  await form.getByLabel(/Nomor referensi/).fill("PAY-2026-77");
  await form.getByRole("button", { name: "Tandai sudah cair (2)" }).click();
  await expect(page.getByText("Tidak ada COD yang menunggu cair")).toBeVisible();

  await page.getByRole("link", { name: /Sudah cair/ }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("PAY-2026-77");
  await evidence(page, info, "t204-cod-received");
  await page.getByRole("button", { name: `Aksi lain untuk pesanan #${second}` }).click();
  await page.getByRole("menuitem", { name: /Batalkan catatan cair/ }).click();
  await page.getByRole("alertdialog").getByLabel("Alasan").fill("Salah pilih pesanan");
  await page.getByRole("alertdialog").getByRole("button", { name: "Batalkan catatan" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(`#${second}`);

  await page.goto(`/seller/orders/${second}`);
  await expect(page.getByTestId("order-cod-payouts")).toContainText("Salah pilih pesanan");
  await page.goto(`/seller/orders/${first}`);
  await expect(page.getByText("COD sudah cair").first()).toBeVisible();
  await noSideScroll(page);
  await evidence(page, info, "t204-order-paid-out");
  await page.goto("/seller/finance/income");
  await expect(page.getByTestId("income-with-courier")).toBeVisible();
  await noSideScroll(page);
  await evidence(page, info, "t204-income");
});

test("the owner turns on the unique code, the buyer transfers that amount, and the owner gives more time", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const store = seedFixtureStore("t204u");
  const { productSlug } = bankTransferStore(store.slug, store.email, `72${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(10, "0"));
  await login(page, store.email, "/seller");
  await page.goto("/seller/payments");
  const settings = page.getByRole("form", { name: "Pengaturan transfer bank" });
  const code = settings.getByRole("switch", { name: "Tambah kode unik ke jumlah transfer" });
  const step = page.getByTestId("readiness-bank");
  const unfold = async () => { if ((await step.getAttribute("open")) === null) await step.locator("summary").first().click(); };
  await unfold();
  await expect(code).not.toBeChecked();
  await code.click();
  await settings.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByRole("main").getByRole("status").first()).toBeVisible();
  await unfold();
  await expect(code).toBeChecked();
  await noSideScroll(page);
  await evidence(page, info, "t204-code-setting");

  const digits = async (p: Page, id: string) => Number((await p.getByTestId(id).first().textContent())!.replace(/\D/g, ""));
  const { ctx, bp, orderId } = await buy(browser, page, info, store.slug, productSlug, "bank_transfer");
  const [total, extra, due] = [await digits(bp, "order-total"), await digits(bp, "bank-transfer-code"), await digits(bp, "bank-transfer-total")];
  expect(extra).toBeGreaterThanOrEqual(1);
  expect(extra).toBeLessThanOrEqual(999);
  expect(due).toBe(total + extra);
  await noSideScroll(bp);
  await evidence(bp, info, "t204-code-confirmation");
  await bp.getByTestId("order-status-link").click();
  expect(await digits(bp, "bank-transfer-total")).toBe(due);
  const until = (await bp.getByTestId("bank-transfer-expiry").textContent())!;

  await page.goto(`/seller/orders?q=${due}`);
  // The row says the amount; on a phone, where the status needs the room, only the code.
  expect(Number((await page.getByTestId("order-transfer").innerText()).replace(/\D/g, ""))).toBe(info.project.name === "desktop" ? due : extra);
  await noSideScroll(page);
  await evidence(page, info, "t204-code-orders");
  await page.goto(`/seller/orders/${orderId}`);
  expect(await digits(page, "bank-transfer-due")).toBe(due);
  expect(await digits(page, "bank-transfer-check")).toBe(due);
  expect(await digits(page, "order-unique-code")).toBe(extra);
  const extend = page.getByRole("form", { name: "Perpanjang batas waktu bayar" });
  await extend.getByLabel("Tambah waktu bayar").selectOption("2");
  await extend.getByRole("button", { name: "Perpanjang" }).click();
  await expect(page.getByTestId("bank-transfer-extended")).toContainText("Sudah diperpanjang 2 hari");
  await noSideScroll(page);
  await evidence(page, info, "t204-extended");
  await bp.reload();
  await expect(bp.getByTestId("bank-transfer-expiry")).not.toHaveText(until);
  await evidence(bp, info, "t204-extended-buyer");
  await ctx.close();
});
