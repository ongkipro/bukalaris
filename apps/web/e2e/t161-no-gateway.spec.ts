import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { chooseDestination, evidence, login, seedFixtureStore, testPhone, test } from "./helpers";

// T-161 (D-79): with PAYMENT_GATEWAY absent (the default server), buyers see only COD and bank transfer and complete both,
// every buyer/seller/operator screen has none of AutoLaris / QRIS / virtual account in its visible text and no link to a
// gateway screen, /seller/payments/transactions answers 404 when no gateway payments exist, historical gateway orders stay
// readable, and POST /api/payments/autolaris/callback answers 404 before rate limiting or logging.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
const FORBIDDEN = /autolaris|qris|virtual\s+account/i;

function dbNode<T = unknown>(body: string, extraEnv: Record<string, string> = {}): T {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const plat = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    await plat.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], {
    cwd: DB_CWD,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

const orderLink = (orderId: number) => {
  const exp = Math.floor((Date.now() + 3_600_000) / 1000);
  const sig = createHmac("sha256", process.env.ORDER_LINK_SECRET!).update(`order-link:${orderId}.${exp}`).digest("base64url");
  return `/o/${orderId}.${exp}.${sig}`;
};

/** Visible text check: no AutoLaris, QRIS or virtual account, and no link to a gateway page. */
async function assertNoGatewayVisible(page: Page, label: string, opts: { selector?: string; excludeSelectors?: string[] } = {}) {
  const text = await page.evaluate(({ selector, excludeSelectors }) => {
    const root = selector ? document.querySelector(selector) : document.body;
    if (!root) return "";
    // Clone visible DOM excluding immutable versioned terms textarea (Contract 4) or unowned widgets when requested.
    if (!excludeSelectors || excludeSelectors.length === 0) return (root as HTMLElement).innerText;
    const hidden: { el: HTMLElement; prev: string }[] = [];
    for (const sel of excludeSelectors) {
      for (const node of root.querySelectorAll<HTMLElement>(sel)) {
        hidden.push({ el: node, prev: node.style.display });
        node.style.display = "none";
      }
    }
    try {
      return (root as HTMLElement).innerText;
    } finally {
      for (const h of hidden) h.el.style.display = h.prev;
    }
  }, opts);
  expect(text, `${label} must not mention AutoLaris, QRIS or virtual account`).not.toMatch(FORBIDDEN);
  if (!opts.selector) {
    await expect(page.locator('a[href*="/seller/payments/transactions"]'), `${label} must not link to gateway transactions`).toHaveCount(0);
  }
}

/** Seed a seller-owned store ready for Mengantar COD + bank transfer, with accepted seller terms v1 and one active physical product. */
function seedLaunchStore(slug: string, email: string) {
  return dbNode<{ storeId: number; productSlug: string }>(`
    const { sellerContext, storefrontScope } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { setPickupArea, setPickupAddress } = await import("./src/shipping/shipping.ts");
    const { saveCourierRules } = await import("./src/shipping/rules.ts");
    const { confirmDedicatedAccount } = await import("./src/shipping/sync.ts");
    const { sealCredential, keyFingerprint, keyHint } = await import("./src/shipping/credentials.ts");
    const { acceptSellerTerms } = await import("./src/platform/terms.ts");
    const { searchDestinationAreas } = await import("./src/seller/commerce/checkout.ts");
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = $1", [${JSON.stringify(email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(slug)}]);
    const ctx = await sellerContext(app, u.id, Number(s.id));
    await acceptSellerTerms(ctx.scope, { version: 1, agreed: true });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const mkey = "E2E-T161-MENGANTAR-" + Date.now() + "-0123456789";
    const [sacc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [s.id, "store:" + s.id]);
    const sealed = sealCredential("shipping_credentials", mkey, Number(s.id), Number(sacc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [sealed.sealedKey, sealed.keyId, keyFingerprint("shipping_credentials", mkey), keyHint(mkey), sacc.id]);
    await confirmDedicatedAccount(ctx.scope, { confirmed: true });
    await setPickupAddress(ctx.scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(ctx.scope, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
    await admin.$client.begin(async (tx) => {
      const [p] = await tx.unsafe("insert into store_step_up_proof (store_id, user_id, session_id, action_key, subject_kind, subject_id, expires_at, consumed_at) values ($1, $2, 'e2e-t161', 'integrations.bank_account', 'store', 'bank_transfer', now() + interval '5 minutes', now()) returning id", [s.id, u.id]);
      await tx.unsafe("insert into store_bank_account (store_id, bank_code, account_number, holder_name, created_by, step_up_ref) values ($1, 'BCA', '1234567890', 'Toko Launch', $2, $3)", [s.id, u.id, p.id]);
    });
    const productId = await createProduct(ctx.scope, { title: "Kaos Launch ${slug.slice(-6)}", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    const sf = await storefrontScope(app, ${JSON.stringify(slug)});
    await searchDestinationAreas("menteng", undefined, sf);
    const [p] = await admin.$client.unsafe("select slug from product where id = $1", [productId]);
    return { storeId: Number(s.id), productSlug: p.slug ?? String(productId) };
  `);
}

test("no-gateway launch: buyer completes COD and bank transfer, all screens hide gateway words, callback answers 404, and historical gateway orders stay readable", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const store = seedFixtureStore("t161");
  const { productSlug, storeId } = seedLaunchStore(store.slug, store.email);

  // 1. Callback route answers 404 before body read, rate limit or system_log.
  const cbBefore = dbNode<{ rl: number; sl: number }>(`
    const [rl] = await admin.$client.unsafe("select count(*)::int as n from rate_limit where key like 'autolaris-cb:%'");
    const [sl] = await admin.$client.unsafe("select count(*)::int as n from system_log where module = 'api.payments' and operation = 'autolaris.callback'");
    return { rl: Number(rl.n), sl: Number(sl.n) };
  `);
  const cbRes = await page.request.post("/api/payments/autolaris/callback?cb=123456.badtoken", { data: { reff_id: "123456", amount: 100000, status: "PAID" } });
  expect(cbRes.status()).toBe(404);
  const cbAfter = dbNode<{ rl: number; sl: number }>(`
    const [rl] = await admin.$client.unsafe("select count(*)::int as n from rate_limit where key like 'autolaris-cb:%'");
    const [sl] = await admin.$client.unsafe("select count(*)::int as n from system_log where module = 'api.payments' and operation = 'autolaris.callback'");
    return { rl: Number(rl.n), sl: Number(sl.n) };
  `);
  expect(cbAfter).toEqual(cbBefore);

  // 2. Buyer: sees only COD and bank transfer on /checkout and completes both.
  const buy = async (method: "cod" | "bank_transfer") => {
    const ctx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
    const bp = await ctx.newPage();
    try {
      await bp.goto(`/s/${store.slug}/products/${productSlug}`);
      await bp.getByRole("button", { name: "Tambah ke keranjang" }).click();
      await bp.getByRole("link", { name: "Checkout" }).click();
      await chooseDestination(bp);
      await expect(bp.locator('input[name="paymentMethod"][value="cod"]')).toHaveCount(1);
      await expect(bp.locator('input[name="paymentMethod"][value="bank_transfer"]')).toHaveCount(1);
      await expect(bp.locator('input[name="paymentMethod"][value="manual_transfer"]')).toHaveCount(0);
      await expect(bp.locator('input[name="paymentChannel"]')).toHaveCount(0);
      await assertNoGatewayVisible(bp, `/checkout (${method})`);
      if (method === "cod") await evidence(bp, info, "t161-checkout-no-gateway");

      await bp.locator(`input[name="paymentMethod"][value="${method}"]`).check();
      await bp.getByLabel("Nama").fill("Budi Pembeli");
      await bp.getByLabel("Nomor HP").fill(testPhone());
      await bp.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 12, Menteng, Jakarta");
      await bp.getByRole("button", { name: "Buat pesanan" }).click();
      await expect(bp.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible();
      const orderId = Number((await bp.getByTestId("order-id").textContent())!.replace("#", ""));
      await assertNoGatewayVisible(bp, `/checkout/confirmation (${method})`);
      if (method === "bank_transfer") {
        await expect(bp.getByText("1234567890")).toBeVisible();
        await evidence(bp, info, "t161-confirmation-bank");
      }
      await bp.goto(orderLink(orderId));
      await expect(bp.getByTestId("order-id")).toHaveText(`#${orderId}`);
      await assertNoGatewayVisible(bp, `/o/[token] (${method})`);
      return orderId;
    } finally {
      await ctx.close();
    }
  };
  const codOrderId = await buy("cod");
  const bankOrderId = await buy("bank_transfer");

  // 3. Seller screens: confirm bank transfer so refund form & collected figures are visible, then check every seller page.
  await login(page, store.email, "/seller");

  await page.goto("/seller/payments");
  await expect(page.getByRole("heading", { name: "Akun & rekening", level: 1 })).toBeVisible();
  await expect(page.getByTestId("provider-autolaris")).toHaveCount(0);
  await expect(page.getByTestId("readiness-payment")).toHaveCount(0);
  await assertNoGatewayVisible(page, "/seller/payments");
  await evidence(page, info, "t161-seller-payments");

  expect((await page.goto("/seller/payments/transactions"))?.status()).toBe(404);

  // Confirm bank transfer order so seller order page renders refund form and finance/dashboard render collected amounts.
  await page.goto(`/seller/orders/${bankOrderId}`);
  await assertNoGatewayVisible(page, "/seller/orders/[id] (bank awaiting)");
  const confirmForm = page.getByRole("form", { name: "Konfirmasi transfer bank" });
  await confirmForm.getByLabel("Alasan").fill(`Dana diterima di mutasi BCA ref TRF-${bankOrderId}`);
  await confirmForm.getByRole("button", { name: "Konfirmasi transfer diterima" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Baru");
  // Refund form is now visible: must not mention AutoLaris or list autolaris as a refund method option.
  await expect(page.locator('select[name="method"] option[value="autolaris"]')).toHaveCount(0);
  await assertNoGatewayVisible(page, "/seller/orders/[id] (bank paid)");
  await evidence(page, info, "t161-seller-order-paid");

  await page.goto(`/seller/orders/${codOrderId}`);
  await assertNoGatewayVisible(page, "/seller/orders/[id] (cod)");

  await page.goto("/seller/finance");
  await assertNoGatewayVisible(page, "/seller/finance");
  await evidence(page, info, "t161-seller-finance");

  // The whole overview. Both orders are test orders: they stand in the flow, and no money panel counts them.
  await page.goto("/seller");
  await expect(page.getByTestId("flow-order")).toBeVisible();
  await expect(page.getByTestId("dashboard-collected")).toHaveCount(0);
  await assertNoGatewayVisible(page, "/seller");

  await page.goto("/seller/privacy");
  await assertNoGatewayVisible(page, "/seller/privacy");

  await page.goto("/seller/billing");
  await expect(page.getByTestId("billing-pay-form")).toHaveCount(0);
  // T-197: without a gateway and without an account to transfer to, the unpaid invoice sends the seller to the team
  if (await page.getByRole("button", { name: "Buat tagihan" }).count()) await page.getByRole("button", { name: "Buat tagihan" }).click();
  await expect(page.getByTestId("billing-team-note")).toContainText("Pembayaran langganan diatur langsung bersama tim Bukalaris.");
  await assertNoGatewayVisible(page, "/seller/billing");
  await evidence(page, info, "t161-seller-billing");

  // T-203: the unpaid invoice on paper. Without an account to transfer to it names none; with one it says where the money goes and with which text.
  const unpaid = dbNode<{ id: string; number: string }>(`return (await admin.$client.unsafe("select id, number from subscription_invoice where store_id = $1 and status = 'pending'", [${storeId}]))[0];`);
  const sheet = page.getByTestId("invoice-sheet");
  await page.goto(`/seller/billing/invoices/${unpaid.id}/cetak`);
  await expect(page.getByTestId("invoice-sheet-status")).toHaveText("Menunggu pembayaran");
  await expect(page.getByTestId("invoice-sheet-transfer")).toHaveCount(0);
  dbNode(`await admin.$client.unsafe("insert into billing_transfer_account (bank, account_number, holder, reason, created_by) values ('Bank Contoh', '1234567890', 'Penerima Contoh', 'e2e', 'e2e')");`);
  try {
    await page.reload();
    await expect(page.getByTestId("invoice-sheet-transfer")).toContainText("Bank Contoh");
    await expect(page.getByTestId("invoice-sheet-transfer")).toContainText(unpaid.number);
    for (const amount of await sheet.locator("dd.whitespace-nowrap").all()) expect((await amount.boundingBox())!.height).toBeLessThan(30); // one line, at 320 px too
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await assertNoGatewayVisible(page, "/seller/billing/invoices/[id]/cetak");
    await evidence(page, info, "t203-invoice-unpaid");
  } finally {
    dbNode(`await admin.$client.unsafe("truncate billing_transfer_account");`); // one setting for the whole platform: other specs expect it unset
  }

  await page.goto("/seller/products/new");
  await assertNoGatewayVisible(page, "/seller/products/new");

  // 4. Operator screens: none of the three words in visible text (immutable v1 seller terms textarea excluded per Contract 4).
  await page.context().clearCookies();
  await login(page, "admin@bukalaris.local", "/admin");

  await page.goto("/admin/settings");
  await assertNoGatewayVisible(page, "/admin/settings", { excludeSelectors: ["#terms-body"] });

  await page.goto("/admin/settings/providers");
  await expect(page.getByTestId("provider-autolaris")).toHaveCount(0);
  await expect(page.getByTestId("autolaris-production")).toHaveCount(0);
  await assertNoGatewayVisible(page, "/admin/settings/providers");
  await evidence(page, info, "t161-admin-providers");

  await page.goto("/admin/ops");
  await expect(page.getByTestId("webhook-autolaris.callback")).toHaveCount(0);
  await assertNoGatewayVisible(page, "/admin/ops");

  await page.goto("/admin/money");
  await assertNoGatewayVisible(page, "/admin/money");

  await page.goto("/admin/money/anomalies");
  await assertNoGatewayVisible(page, "/admin/money/anomalies");

  await page.goto("/admin/payouts");
  await assertNoGatewayVisible(page, "/admin/payouts");

  // 5. Historical gateway order stays readable for buyer, seller and operator (and /seller/payments/transactions returns 200 for a store with gateway rows).
  const hist = seedFixtureStore("t161h");
  const histOrderId = dbNode<number>(`
    const { sellerContext, storefrontScope } = await import("./src/platform/scoped.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { setPickupArea, setPickupAddress, shippingOptions } = await import("./src/shipping/shipping.ts");
    const { saveCourierRules, formatShippingQuote } = await import("./src/shipping/rules.ts");
    const { confirmDedicatedAccount } = await import("./src/shipping/sync.ts");
    const { sealCredential, keyFingerprint, keyHint } = await import("./src/shipping/credentials.ts");
    const { acceptSellerTerms } = await import("./src/platform/terms.ts");
    const { setCartLine } = await import("./src/storefront/storefront.ts");
    const { placeOrder } = await import("./src/seller/commerce/checkout.ts");
    const [u] = await admin.$client.unsafe("select id from \\"user\\" where email = $1", [${JSON.stringify(hist.email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(hist.slug)}]);
    const ctx = await sellerContext(app, u.id, Number(s.id));
    await acceptSellerTerms(ctx.scope, { version: 1, agreed: true });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const mkey = "E2E-T161H-MENGANTAR-" + Date.now() + "-0123456789";
    const [sacc] = await admin.$client.unsafe("insert into store_shipping_account (store_id, kind, status, external_user_id, environment) values ($1, 'seller_owned', 'needs_key', $2, 'sandbox') returning id", [s.id, "store:" + s.id]);
    const ms = sealCredential("shipping_credentials", mkey, Number(s.id), Number(sacc.id), "seller_owned");
    await admin.$client.unsafe("update store_shipping_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now() where id = $5",
      [ms.sealedKey, ms.keyId, keyFingerprint("shipping_credentials", mkey), keyHint(mkey), sacc.id]);
    await confirmDedicatedAccount(ctx.scope, { confirmed: true });
    await setPickupAddress(ctx.scope, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
    await saveCourierRules(ctx.scope, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
    const pkey = "E2E-T161H-AUTOLARIS-" + Date.now() + "-0123456789";
    const [pacc] = await admin.$client.unsafe("insert into store_payment_account (store_id, environment, status) values ($1, 'sandbox', 'needs_key') returning id", [s.id]);
    const ps = sealCredential("payment_credentials", pkey, Number(s.id), Number(pacc.id), "autolaris");
    await admin.$client.unsafe("update store_payment_account set sealed_key = $1, key_id = $2, sealed_at = now(), key_fingerprint = $3, key_hint = $4, status = 'active', last_result = 'ready', last_checked_at = now(), origin_area_id = '3517100', destination_area_id = '3518010', shipper_email = 'hist@example.invalid', sender_address = 'Jl. Braga No. 1, Bandung', payment_only_confirmed_at = now(), payment_only_confirmed_by = $5 where id = $6",
      [ps.sealedKey, ps.keyId, keyFingerprint("payment_credentials", pkey), keyHint(pkey), u.id, pacc.id]);
    const productId = await createProduct(ctx.scope, { title: "Kaos Hist ${hist.slug.slice(-6)}", status: "active", variant: { title: "M", price: 100000, stock: 5, weightGrams: 1000 } });
    const sf = await storefrontScope(app, ${JSON.stringify(hist.slug)});
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1 limit 1", [productId]);
    const cartId = await setCartLine(sf, undefined, { variantId: Number(v.id), quantity: 1 }, "add");
    const quote = await shippingOptions(sf, "b1b1b1b1b1b1b1b1b1b1b1b1", { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100000 });
    const { orderId } = await placeOrder(app, cartId, {
      idempotencyKey: crypto.randomUUID(), buyerName: "Budi Lama", buyerPhone: ${JSON.stringify(testPhone())},
      shippingAddress: "Jl. Merdeka No. 9, Menteng, Jakarta", destinationAreaId: "b1b1b1b1b1b1b1b1b1b1b1b1",
      destinationAreaLabel: "Menteng, Menteng, Jakarta Pusat, DKI Jakarta 10310", courier: "JNE",
      paymentMethod: "manual_transfer", paymentChannel: "VABCA", shippingQuote: formatShippingQuote(quote.options),
    });
    return orderId;
  `, { PAYMENT_GATEWAY: "autolaris" });

  // Buyer signed link stays readable with no retry/recheck buttons.
  const bCtx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
  const bp = await bCtx.newPage();
  expect((await bp.goto(orderLink(histOrderId)))?.status()).toBe(200);
  await expect(bp.getByTestId("order-id")).toHaveText(`#${histOrderId}`);
  await expect(bp.getByTestId("payment-actions")).toHaveCount(0);
  await bCtx.close();

  // Seller order detail and /seller/payments/transactions stay readable when gateway rows exist (without recheck button).
  await page.context().clearCookies();
  await login(page, hist.email, "/seller");
  expect((await page.goto(`/seller/orders/${histOrderId}`))?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: `Pesanan #${histOrderId}` })).toBeVisible();
  expect((await page.goto("/seller/payments/transactions"))?.status()).toBe(200);
  await expect(page.getByTestId(`attempt-${histOrderId}-1`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cek status sekarang" })).toHaveCount(0);
});
