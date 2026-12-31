import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { activateNoJs, chooseDestination, evidence, headerMenu, login, seedFixtureStore, testPhone, test } from "./helpers";

// The order work queues, at desktop and 320 px: money to give back, goods to check, a parcel in trouble, a booking under way and the bill of a transfer.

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
    const productId = await createProduct(ctx.scope, { title: "Kaos Antrean ${slug.slice(-6)}", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const mkey = "E2E-QUEUE-MENGANTAR-" + Date.now() + "-0123456789abcdef";
    const [sacc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [s.id, "store:" + s.id]);
    const sealed = sealCredential("shipping_credentials", mkey, Number(s.id), Number(sacc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [sealed.sealedKey, sealed.keyId, keyFingerprint("shipping_credentials", mkey), keyHint(mkey), sacc.id]);
    await confirmDedicatedAccount(ctx.scope, { confirmed: true });
    await setPickupAddress(ctx.scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(ctx.scope, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
    await admin.$client.begin(async (tx) => {
      const [p] = await tx.unsafe("insert into store_step_up_proof (store_id, user_id, session_id, action_key, subject_kind, subject_id, expires_at, consumed_at) values ($1, $2, 'e2e-queue', 'integrations.bank_account', 'store', 'bank_transfer', now() + interval '5 minutes', now()) returning id", [s.id, u.id]);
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
  await bp.goto(`/s/${slug}/produk/${productSlug}`);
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

/** Superuser with the guards off, for a state only a provider can reach; a disposable database. */
const force = (statements: string) => node(`
  await admin.$client.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    await tx.unsafe(${JSON.stringify(statements)});
  });
`);
const store = (prefix: string) => {
  const s = seedFixtureStore(prefix);
  return { ...s, ...bankTransferStore(s.slug, s.email, `71${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(10, "0")) };
};

test("an unpaid transfer without a unique code leaves its status readable on a phone", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = store("qlist");
  const { ctx, orderId } = await buy(browser, page, info, s.slug, s.productSlug, "bank_transfer");
  await ctx.close();
  await login(page, s.email, "/seller");
  await page.goto("/seller/orders");
  const row = page.getByTestId("order-row").filter({ hasText: `#${orderId}` });
  await expect(row).toBeVisible();
  await noSideScroll(page);
  // The status is shown whole: nothing wider than the cell, and no word broken over two lines; also beside an amount of eight digits.
  const cell = row.locator('td[data-place="state"]');
  const broken = () => cell.evaluate((td) => {
    const bad = [td, ...td.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => `${e.tagName} ${e.scrollWidth}>${e.clientWidth}`);
    const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const w of n.textContent!.matchAll(/\S+/g)) {
      const r = document.createRange();
      r.setStart(n, w.index); r.setEnd(n, w.index + w[0].length);
      if (new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size > 1) bad.push(w[0]);
    }
    return bad;
  });
  expect(await broken()).toEqual([]);
  force(`update order_financials set goods_proceeds_idr = 12488000, sale_amount_idr = 12488000, payable_idr = 12488000 + shipping_charged_idr where order_id = ${orderId}`);
  await page.reload();
  await expect(row).toContainText("12.500.000");
  await evidence(page, info, "queue-transfer-row");
  expect(await broken()).toEqual([]);
  await noSideScroll(page);
});

/** One order, seen by its owner. */
async function ordered(browser: Browser, page: Page, info: TestInfo, prefix: string, method: "cod" | "bank_transfer") {
  const s = store(prefix);
  const { ctx, orderId } = await buy(browser, page, info, s.slug, s.productSlug, method);
  await ctx.close();
  await login(page, s.email, "/seller");
  return { ...s, orderId };
}
const parcel = (s: { storeId: number; orderId: number }, order: string, status: string, provider: string | null) => force(`
  update "order" set status = '${order}', confirmed_at = now(), tracking_number = ${provider ? `'JNE-${s.orderId}'` : "null"} where id = ${s.orderId};
  insert into shipment (store_id, order_id, requested_by, courier_code, origin_area_id, destination_area_id, weight_kg, status, provider_status, provider_status_at, tracking_number, booked_at, provider_order_id, paid)
    values (${s.storeId}, ${s.orderId}, 'e2e', 'JNE', 'a', 'b', 1, '${status}', ${provider ? `'${provider}', now(), 'JNE-${s.orderId}', now(), 'E2E-${s.orderId}', true` : "null, null, null, null, null, false"});
`);

test("a paid order that was cancelled waits under Perlu refund until all of it went back", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = await ordered(browser, page, info, "qrefund", "bank_transfer");
  force(`update "order" set status = 'cancelled', paid_at = now() where id = ${s.orderId}`);
  await page.goto("/seller");
  await page.getByTestId("count-refundsOpen").getByRole("link").click();
  await expect(page).toHaveURL(/\/seller\/orders\/returns\?tab=refund$/);
  const row = page.getByTestId("return-row");
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("refund-owed")).toHaveText("Perlu refund");
  await expect(page.getByRole("navigation", { name: "Filter status pembatalan dan retur" }).getByRole("link", { name: /Perlu refund/ })).toContainText("1");
  await noSideScroll(page);
  await evidence(page, info, "queue-refund");
  await page.goto("/seller/orders?tab=batal");
  await expect(page.getByTestId("refund-owed")).toBeVisible();
  await page.goto("/seller/orders/returns?tab=refund");
  await row.getByRole("button", { name: `Aksi lain untuk pesanan #${s.orderId}` }).click();
  await page.getByRole("menuitem", { name: "Catat refund" }).click();
  await expect(page).toHaveURL(new RegExp(`/seller/orders/${s.orderId}\\?back=.*#money$`));
  await page.getByTestId("order-money").getByRole("link", { name: "Catat refund" }).click();
  const form = page.getByRole("dialog").locator("form");
  await form.getByLabel(/Jumlah/).fill((await form.innerText()).match(/Sisa yang bisa dicatat: Rp\s*([\d.]+)/)![1]!.replaceAll(".", ""));
  await form.getByLabel(/Alasan/).fill("Barang habis, dana sudah dikembalikan");
  await form.getByRole("button", { name: /Catat|Simpan/ }).click();
  await expect(page.getByText("Refund tercatat pada pesanan ini.")).toBeVisible();
  await page.goto("/seller/orders/returns?tab=refund");
  await expect(row).toHaveCount(0);
  await expect(page.getByText("Tidak ada pesanan di tab “Perlu refund”")).toBeVisible();
  await page.goto("/seller");
  await expect(page.getByTestId("count-refundsOpen")).toHaveCount(0);
});

test("the buyer of a parcel in trouble is one tap away on a phone", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = await ordered(browser, page, info, "qparcel", "cod");
  parcel(s, "shipped", "in_transit", "ON PROCESS");
  await page.goto(`/seller/orders/${s.orderId}`);
  await expect(page.getByTestId("order-status")).toHaveText("Dikirim");
  const bar = page.getByTestId("order-step-bar");
  await expect(bar).toHaveCount(0); // a parcel on its way needs nobody
  force(`update shipment set status = 'problem', provider_status = 'UNDELIVERED' where order_id = ${s.orderId}`);
  await page.reload();
  if (info.project.name === "desktop") await expect(bar).toBeHidden();
  else {
    await expect(bar).toBeInViewport();
    await expect(bar.getByRole("link", { name: "Telepon pembeli" })).toHaveAttribute("href", /^tel:/);
    await expect(bar.getByRole("link", { name: "WhatsApp pembeli" })).toHaveAttribute("href", /^https:\/\/wa\.me\/62.*belum%20berhasil%20diantar/);
    for (const link of await bar.getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await noSideScroll(page);
  await evidence(page, info, "queue-parcel-trouble");

  // The buyer can say when, from the page of the order (T-234).
  force(`update store set whatsapp = '6281234567890' where id = ${s.storeId}`);
  await page.getByRole("button", { name: "Buat tautan status" }).click();
  const status = decodeURIComponent((await page.getByTestId("send-status-link").getAttribute("href"))!.replaceAll("+", " ")).match(/\/o\/[\w.-]+/)![0];
  await page.goto(status);
  await expect(page.getByTestId("order-contact")).toHaveText("Atur pengantaran ulang");
  expect(decodeURIComponent((await page.getByTestId("order-contact").getAttribute("href"))!)).toContain(`pesanan #${s.orderId} belum berhasil diantar. Saya bisa menerima`);
});

test("an order that waits for the courier's answer shows it by itself, and never while something is typed or the tab is hidden", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const s = await ordered(browser, page, info, "qwatch", "cod");
  parcel(s, "processing", "queued", null);
  await page.goto(`/seller/orders/${s.orderId}`);
  const watch = page.getByTestId("result-watch");
  const status = page.getByTestId("shipment-status");
  await expect(watch).toContainText("Menunggu jawaban kurir");
  await noSideScroll(page);
  await evidence(page, info, "queue-watch");
  let reads = 0;
  page.on("request", (r) => { if (r.headers()["rsc"] === "1" && !r.headers()["next-router-prefetch"] && new URL(r.url()).pathname === `/seller/orders/${s.orderId}`) reads += 1; });
  const before = await status.textContent();

  const note = page.locator("textarea").first();
  await note.fill("Pembeli minta dikirim sore");
  reads = 0;
  force(`update shipment set status = 'booked', paid = true, provider_order_id = 'E2E-${s.orderId}', tracking_number = 'JNE-${s.orderId}', booked_at = now() where order_id = ${s.orderId}`);
  await page.waitForTimeout(7_000);
  expect(reads).toBe(0);
  await expect(note).toHaveValue("Pembeli minta dikirim sore");
  await expect(status).toHaveText(before!);

  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => true }));
  await note.fill("");
  await page.waitForTimeout(7_000);
  expect(reads).toBe(0);
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => false }));
  await expect(watch).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("shipment-resi")).toHaveText(`JNE-${s.orderId}`);
  const settled = reads;
  await page.waitForTimeout(7_000);
  expect(reads).toBe(settled); // nothing to wait for any more

  // No answer: it stops after ten readings and leaves the next one to the seller.
  force(`update shipment set status = 'queued', provider_order_id = null, tracking_number = null, paid = false, booked_at = null where order_id = ${s.orderId}`);
  await page.reload();
  reads = 0;
  await expect(watch).toContainText("Belum ada jawaban dari kurir.", { timeout: 45_000 });
  expect(reads).toBe(10);
  await page.waitForTimeout(7_000);
  expect(reads).toBe(10);
  await watch.getByRole("button", { name: "Cek lagi" }).click();
  await expect(watch).toContainText("Menunggu jawaban kurir");
});

test("one message tells the buyer how to pay a transfer, and the form of a chat order announces the unique code", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = await ordered(browser, page, info, "qpay", "bank_transfer");
  await page.goto(`/seller/orders/${s.orderId}`);
  const due = (await page.getByTestId("bank-transfer-due").innerText()).replace(/\s/g, " ");
  const message = page.getByTestId("bank-transfer-message");
  await expect(page.getByRole("button", { name: "Buat tautan status" })).toHaveCount(0); // one place, one message
  await message.getByRole("button", { name: "Buat pesan pembayaran" }).click();
  const link = message.getByTestId("send-status-link");
  await expect(link).toHaveText("Kirim lewat WhatsApp");
  const text = new URL((await link.getAttribute("href"))!).searchParams.get("text")!;
  expect(text).toContain(`Mohon transfer ${due} ke BCA `);
  expect(text).toMatch(/ sebelum .+ WIB\. .+ https?:\/\/\S+\/o\/\S+$/);
  await noSideScroll(page);
  await evidence(page, info, "queue-pay-message");

  const variant = node<number>(`const [v] = await admin.$client.unsafe("select id from variant where store_id = ${s.storeId}"); return Number(v.id);`);
  const form = async () => {
    await page.goto(`/seller/orders/new?i${variant}=1&q=menteng`);
    await page.getByRole("link", { name: /^Pilih Menteng/ }).first().click();
    await expect(page.getByText("Transfer bank ke rekening toko")).toBeVisible();
  };
  await form();
  await expect(page.getByTestId("chat-order-code")).toHaveCount(0);
  force(`insert into store_bank_transfer (store_id, enabled, payment_window_hours, unique_code) values (${s.storeId}, true, 24, true) on conflict (store_id) do update set unique_code = true`);
  await form();
  await expect(page.getByTestId("chat-order-code")).toContainText("kode unik Rp 1 sampai Rp 999");
  await noSideScroll(page);
  await evidence(page, info, "queue-chat-order-code");
});

test("the Mengantar balance stands on the shipping queue and in Keuangan with the time it was read, and never for staff", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const s = await ordered(browser, page, info, "qbalance", "cod");
  force(`update "order" set status = 'processing', confirmed_at = now() where id = ${s.orderId}`);
  const balance = page.getByTestId("courier-balance");
  await page.goto("/seller/orders/ship");
  await expect(balance).toContainText("Saldo Mengantar belum dibaca");
  force(`update store_shipping_sync set account_read_at = now(), balance_idr = 1234567 where store_id = ${s.storeId}`);
  for (const path of ["/seller/finance", "/seller/orders/ship"]) {
    await page.goto(path);
    await expect(balance).toHaveText(/^Saldo Mengantar Rp\s1\.234\.567, dibaca .+\. Rincian$/);
    await noSideScroll(page);
    await evidence(page, info, `queue-balance-${path.split("/").pop()}`);
  }
  await balance.getByRole("link", { name: "Rincian" }).click();
  await expect(page).toHaveURL(/\/seller\/shipping\/account#money$/);
  await expect(page.getByTestId("mengantar-balance")).toHaveText(/1\.234\.567/);
  // A reading of an account that was replaced since is no reading of this one.
  force(`update store_shipping_sync set account_read_at = dedicated_confirmed_at - interval '1 day' where store_id = ${s.storeId}`);
  await page.goto("/seller/orders/ship");
  await expect(balance).toContainText("belum dibaca");
  force(`update store_shipping_sync set account_read_at = now() where store_id = ${s.storeId}; update membership set role = 'staff' where store_id = ${s.storeId}`);
  await page.goto("/seller/orders/ship");
  await expect(page.getByTestId("ship-row")).toHaveCount(1);
  await expect(balance).toHaveCount(0);
  await expect(page.getByText("1.234.567")).toHaveCount(0);
});

// T-222: "Ubah pesanan" of a transfer nobody paid yet.
test("an unpaid transfer is changed: it stays a transfer, the buyer's page of the old one asks for no money, and the new one waits for its own", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const s = store("qubah");
  const { ctx, bp, orderId } = await buy(browser, page, info, s.slug, s.productSlug, "bank_transfer");
  await login(page, s.email);
  await page.goto(`/seller/orders/${orderId}`);
  await headerMenu(page, "Ubah pesanan");
  await expect(page.getByTestId("replace-note")).toContainText(`Pastikan pembeli belum mentransfer untuk pesanan #${orderId}.`);
  await expect(page.getByRole("radio", { name: /^Transfer bank/ })).toBeChecked();
  const quantity = page.getByRole("spinbutton", { name: /^Jumlah Kaos Antrean/ });
  await quantity.fill("2");
  await quantity.blur();
  await expect(page.getByTestId("replaced-total")).toContainText("naik");
  await expect(page.getByRole("radio", { name: /^Transfer bank/ })).toBeChecked();
  await noSideScroll(page);
  await evidence(page, info, "t222-transfer-form");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/\d+\?saved=diubah$/);
  const made = Number(page.url().match(/orders\/(\d+)/)![1]);
  await expect(page.getByTestId("order-status")).toHaveText("Menunggu pembayaran");

  // The buyer who still has the first confirmation open must not pay for it.
  await bp.reload();
  await expect(bp.getByRole("main")).toContainText(`#${made}`);
  await expect(bp.getByRole("heading", { name: "Pesanan diubah" })).toBeVisible();
  await expect(bp.getByRole("main")).not.toContainText(/BCA|Budi Pemilik/);
  await evidence(bp, info, "t222-transfer-buyer");
  await ctx.close();

  // An order of the paused gateway is a transfer in the form too, never cash on delivery by itself.
  force(`update "order" set payment_method = 'manual_transfer' where id = ${made}`);
  await page.goto(`/seller/orders/new?from=${made}&ganti=1`);
  await expect(page.getByRole("radio", { name: /^Transfer bank/ })).toBeChecked();
});

test("without JavaScript an order is changed too: the total is worked out first, then saved", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const s = store("qpolos");
  const { ctx: buyer, orderId } = await buy(browser, page, info, s.slug, s.productSlug, "cod");
  await buyer.close();
  await login(page, s.email);
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL!, javaScriptEnabled: false, viewport: page.viewportSize(), storageState: await page.context().storageState() });
  const plain = await ctx.newPage();
  await plain.goto(`/seller/orders/new?from=${orderId}&ganti=1`);
  await plain.getByRole("spinbutton", { name: /^Jumlah Kaos Antrean/ }).fill("2");
  await activateNoJs(plain.getByRole("button", { name: "Perbarui jumlah" }));
  await expect(plain.getByTestId("chat-order-subtotal")).toContainText("200.000");
  await expect(plain.getByLabel("Nama", { exact: true })).toHaveValue("Budi Santoso");
  await activateNoJs(plain.getByRole("button", { name: "Hitung total" }));
  await expect(plain.getByTestId("replaced-total")).toBeVisible();
  await expect(plain.getByTestId("replaced-total")).toContainText("naik");
  await activateNoJs(plain.getByRole("button", { name: "Simpan perubahan" }));
  await expect(plain).toHaveURL(/\/seller\/orders\/\d+\?saved=diubah$/);
  await expect(plain.getByTestId("replace-link")).toContainText(`Pengganti pesanan #${orderId}.`);
  await ctx.close();
});
