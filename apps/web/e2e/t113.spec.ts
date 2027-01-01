import { expect, type Page } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { chooseDestination, evidence, login, seedFixtureStore, testPhone, test } from "./helpers";

// T-113 (ADR-0013 section 10, decisions 35 to 39): bank transfer to the seller's own bank account, at 320 px and desktop. A disposable store per
// project on its own (fake, sandbox) Mengantar account with one listed bank account; the buyer orders by bank transfer, sees the account and the
// exact total, uploads a proof on the signed order-status page; the public media route cannot serve it; the seller downloads it, confirms the
// transfer with a reason, and the buyer sees the order paid.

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

/** Locks one order from another connection until the returned function is called; reading it stays possible. */
async function holdOrder(orderId: number): Promise<() => Promise<void>> {
  const child = spawn("node", ["--input-type=module", "-e", `
    import postgres from "postgres";
    const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1 });
    await sql.begin(async (tx) => {
      await tx.unsafe('select 1 from "order" where id = ${orderId} for update');
      console.log("held");
      await new Promise((done) => process.stdin.once("data", done));
    });
    await sql.end();
    process.exit(0);
  `], { cwd: DB_CWD, env: process.env, stdio: ["pipe", "pipe", "inherit"] });
  const ended = once(child, "exit");
  await Promise.race([once(child.stdout, "data"), ended.then(([code]) => { throw new Error(`the order was not locked (exit ${code})`); })]);
  return async () => { child.stdin.write("release\n"); expect((await ended)[0]).toBe(0); };
}

/**
 * The store's product and pickup, its own Mengantar account (sealed with the real code, dedicated account confirmed) and one bank account. The
 * account row is written as the superuser in one transaction with a step-up proof consumed in it, the shape the database guard accepts; the owner's
 * step-up UI is T-104's spec and the step-up rule of this list is proven in test/t113-bank-transfer.test.ts.
 */
function bankTransferStore(slug: string, email: string, accountNumber: string, couriers = [{ courierCode: "JNE", enabled: true, codEnabled: false }]) {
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
    const productId = await createProduct(ctx.scope, { title: "Kaos T113 ${slug.slice(-6)}", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const mkey = "E2E-T113-MENGANTAR-" + Date.now() + "-0123456789abcdef";
    const [sacc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [s.id, "store:" + s.id]);
    const sealed = sealCredential("shipping_credentials", mkey, Number(s.id), Number(sacc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [sealed.sealedKey, sealed.keyId, keyFingerprint("shipping_credentials", mkey), keyHint(mkey), sacc.id]);
    await confirmDedicatedAccount(ctx.scope, { confirmed: true });
    await setPickupAddress(ctx.scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(ctx.scope, { couriers: ${JSON.stringify(couriers)} });
    await admin.$client.begin(async (tx) => {
      const [p] = await tx.unsafe("insert into store_step_up_proof (store_id, user_id, session_id, action_key, subject_kind, subject_id, expires_at, consumed_at) values ($1, $2, 'e2e-t113', 'integrations.bank_account', 'store', 'bank_transfer', now() + interval '5 minutes', now()) returning id", [s.id, u.id]);
      await tx.unsafe("insert into store_bank_account (store_id, bank_code, account_number, holder_name, created_by, step_up_ref) values ($1, 'BCA', $2, 'Budi Pemilik', $3, $4)", [s.id, '${accountNumber}', u.id, p.id]);
    });
    const [prod] = await admin.$client.unsafe("select coalesce(slug, catalog_id::text) as slug from product where id = $1", [productId]);
    return { storeId: Number(s.id), productSlug: prod.slug };
  `);
}
const status = (page: Page) => page.getByRole("main").getByRole("status").and(page.locator(":not(.loading-late)"));
/** A 1x1 PNG: the proof check reads the type and the dimensions from the bytes. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("bank transfer: the buyer pays the seller's own account and sends a private proof, the seller confirms with a reason, the buyer sees the order paid", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const account = `70${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(10, "0");
  const store = seedFixtureStore("t113");
  const { productSlug } = bankTransferStore(store.slug, store.email, account);

  // Seller: the payments screen shows the listed account and bank transfer as ready.
  await login(page, store.email, "/seller");
  await page.goto("/seller/payments");
  await expect(page.getByTestId("bank-accounts")).toContainText(account);
  await expect(page.getByTestId("readiness-bank")).toContainText("Siap");
  await evidence(page, info, "t113-seller-bank-accounts");

  // Buyer: checkout offers bank transfer; the confirmation shows the account and the exact total (no unique code).
  const buyerCtx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
  const bp = await buyerCtx.newPage();
  await bp.goto(`/s/${store.slug}/produk/${productSlug}`);
  await bp.getByRole("spinbutton", { name: "Jumlah" }).fill("1");
  await bp.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await bp.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(bp);
  await bp.getByLabel("Nama").fill("Budi Santoso");
  await bp.getByLabel("Nomor HP").fill(testPhone());
  await bp.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await bp.locator('input[name="paymentMethod"][value="bank_transfer"]').check();
  await evidence(bp, info, "t113-checkout-bank-transfer");
  await bp.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(bp.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
  const orderId = Number((await bp.getByTestId("order-id").textContent())!.replace("#", ""));
  const total = (await bp.getByTestId("order-total").textContent())!.trim();
  await expect(bp.getByTestId("bank-account")).toContainText(account);
  await expect(bp.getByTestId("bank-transfer-total")).toHaveText(total);
  await evidence(bp, info, "t113-confirmation-bank-transfer");
  // T-214: once the window is over the account is gone, so nobody pays an order that is about to be cancelled. The append-only guard is off for this one write.
  const windowEnds = (when: string) => node(`await admin.$client.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    await tx.unsafe("update order_bank_transfer set expires_at = ${when} where order_id = ${orderId}");
  }); return null;`);
  // The sweep of the worker cancels an expired order within a minute. It waits for the order's row, and looks again once it has it.
  const release = await holdOrder(orderId);
  windowEnds("created_at + interval '1 millisecond'");
  await bp.reload();
  await expect(bp.getByTestId("bank-transfer-expired")).toContainText("Jangan transfer lagi");
  await expect(bp.getByRole("main")).not.toContainText(account);
  await evidence(bp, info, "t214-confirmation-expired");
  windowEnds("created_at + interval '1 day'");
  await release();
  await bp.reload();
  await expect(bp.getByTestId("bank-account")).toContainText(account);

  // The signed order-status page: upload a proof; the order is still waiting for payment.
  await bp.getByTestId("order-status-link").click();
  await expect(bp.getByTestId("bank-transfer-section")).toBeVisible();
  await bp.getByLabel(/Foto bukti transfer/).setInputFiles({ name: "bukti.png", mimeType: "image/png", buffer: PNG });
  await bp.getByRole("button", { name: "Kirim bukti transfer" }).click();
  await expect(bp.getByTestId("proof-waiting")).toContainText("Jangan transfer lagi");
  await expect(bp.getByRole("main")).not.toContainText(account); // nothing asks for the money again
  await expect(bp.getByTestId("order-status")).toHaveText("Menunggu pembayaran");
  await evidence(bp, info, "t113-order-status-proof-sent");
  const proofHref = (await bp.getByRole("link", { name: "Unduh foto 1" }).getAttribute("href"))!;
  const proofId = proofHref.split("/").at(-2)!;
  const own = await bp.request.get(proofHref);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(own.headers()["content-security-policy"]).toContain("sandbox");
  // The public media route never serves a proof (by its id or by its key), and another order's link cannot reach it.
  for (const path of [`/s/${store.slug}/media/${proofId}`, `/s/${store.slug}/media/${encodeURIComponent(proofHref)}`]) expect((await bp.request.get(path)).status()).toBe(404);

  // Seller: download the proof (finance role), confirm the transfer with a reason.
  await page.goto(`/seller/orders/${orderId}`);
  const section = page.getByTestId("bank-transfer");
  await expect(section).toContainText(account);
  await expect(section.getByTestId("seller-proof-status")).toHaveText("Terkirim, menunggu penjual");
  const sellerFile = await page.request.get((await section.getByTestId("seller-proof-file").getAttribute("href"))!);
  expect(sellerFile.status()).toBe(200);
  expect(sellerFile.headers()["content-disposition"]).toMatch(/^attachment;/);
  await expect(page.getByRole("button", { name: "Tandai sudah dibayar" })).toHaveCount(0);
  await evidence(page, info, "t113-seller-order-proof");
  const confirm = page.getByRole("form", { name: "Konfirmasi transfer bank" });
  await confirm.getByLabel("Alasan").fill("Dana masuk di mutasi BCA hari ini");
  await confirm.getByRole("button", { name: "Konfirmasi transfer diterima" }).click();
  await expect(status(page)).toContainText("Transfer bank dikonfirmasi");
  await expect(page.getByTestId("bank-transfer-confirmation")).toContainText("Dana masuk di mutasi BCA hari ini");

  // Buyer: the order is paid.
  await bp.reload();
  await expect(bp.getByTestId("bank-transfer-confirmed")).toBeVisible();
  await expect(bp.getByTestId("order-status")).not.toHaveText("Menunggu pembayaran");
  await evidence(bp, info, "t113-order-status-paid");
  await buyerCtx.close();
});

test("COD stays chosen: a courier without COD is locked until the buyer pays another way, and COD moves such a courier (T-237, D-132)", async ({ page, browser }, info) => {
  const store = seedFixtureStore("t237");
  const { productSlug, storeId } = bankTransferStore(store.slug, store.email, `71${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(10, "0"), [
    { courierCode: "JNE", enabled: true, codEnabled: true },
    { courierCode: "SiCepat", enabled: true, codEnabled: true }, // the seller allows it, the courier refuses COD on this route
  ]);
  await page.goto(`/s/${store.slug}/produk/${productSlug}`);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  const jne = page.getByRole("radio", { name: /JNE Express/ });
  const sicepat = page.getByRole("radio", { name: /SiCepat/ });
  const cod = page.getByRole("radio", { name: "Bayar di tempat (COD)" });
  const transfer = page.getByRole("radio", { name: "Transfer bank" });
  const why = page.getByTestId("choice-follow");
  // It opens with a courier that serves the chosen payment.
  await expect(jne).toBeChecked();
  await expect(cod).toBeChecked();
  await expect(sicepat).toHaveAccessibleName(/Tidak melayani COD/);
  await expect(why).toHaveCount(0);
  // Locked while COD is chosen, with the reason and the way out.
  await expect(sicepat).toBeDisabled();
  await expect(page.getByTestId("courier-step")).toHaveAccessibleDescription("Kurir tanpa COD bisa dipilih kalau kamu bayar dengan transfer bank.");
  await evidence(page, info, "t237-courier-without-cod");

  // Without JavaScript nothing can unlock it, so nothing is locked: a transfer order with this courier stays possible.
  const plain = await browser.newContext({ baseURL: info.project.use.baseURL!, javaScriptEnabled: false, storageState: await page.context().storageState() });
  const pp = await plain.newPage();
  await pp.goto(page.url());
  await expect(pp.getByRole("radio", { name: /SiCepat/ })).toBeEnabled();
  await plain.close();

  await transfer.check();
  await sicepat.check();
  await expect(transfer).toBeChecked();
  await expect(why).toHaveCount(0);
  await cod.check();
  await expect(jne).toBeChecked();
  await expect(why).toHaveText("SiCepat Ekspres tidak melayani COD, jadi kurir diganti ke JNE Express.");
  await expect(sicepat).toBeDisabled();
  // A pair that works changes nothing else, and the reason goes.
  await transfer.check();
  await expect(jne).toBeChecked();
  await expect(why).toHaveCount(0);

  // The server still refuses the pair when a browser sends it anyway.
  await page.getByLabel("Nama").fill("Budi Santoso");
  await page.getByLabel("Nomor HP").fill(testPhone());
  await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 1, Bandung 40111");
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLInputElement>("input[name=courier], input[name=paymentMethod]")) if (el.value === "cod" || el.dataset.courierLabel?.startsWith("SiCepat")) { el.disabled = false; el.checked = true; }
  });
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("main").getByRole("alert").first()).toContainText("tidak melayani COD");
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toHaveCount(0);

  // It holds too while the cart itself is refused and no total exists: two in the cart, one left in the flash sale.
  node(`await admin.$client.begin(async (tx) => {
    const [f] = await tx.unsafe("insert into flash_sale (store_id, title, starts_at, ends_at) values (${storeId}, 'T237', now() - interval '1 minute', now() + interval '1 hour') returning id");
    await tx.unsafe("insert into flash_sale_item (store_id, flash_sale_id, product_id, variant_id, sale_price_idr, stock_cap) select store_id, " + f.id + ", product_id, id, 90000, 1 from variant where store_id = ${storeId}");
  }); return null;`);
  await page.goto(`/s/${store.slug}/produk/${productSlug}`);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await expect(page.getByRole("alert").filter({ hasText: "Kuota flash sale tidak cukup" }).first()).toBeVisible();
  await expect(sicepat).toBeDisabled();
  await transfer.check();
  await sicepat.check();
  await cod.check();
  await expect(jne).toBeChecked();
  await expect(sicepat).toBeDisabled();
});
