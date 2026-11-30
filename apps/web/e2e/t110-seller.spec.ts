import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { evidence, login, seedFixtureStore, seedFixtureUser, testPhone } from "./helpers";

// T-110 Seller Admin affiliate screens (SC-30, SC-35 to SC-37; ADR-0015 decisions 1, 2, 4 to 9; D-38, D-39) at 320 px and desktop:
// the owner accepts the DRAFT programme terms, opens the programme with a default rate, approves an applicant (planted by SQL, like t52.spec), and with a
// payable commission (a real checkout with the affiliate's code, delivered, released by the real job) records a correction and a payment with the typed
// bank data, reverses it, pays again and sees the statement move to paid. Staff reads the same screens without a write control and never receives the
// unmasked account number. Every response body is inspected for the buyer's data and the unmasked number, not only the visible text.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
/** Fixture code in a child process on the disposable e2e database (superuser `admin`, application role `app`, platform role `platform`). No live provider: the Mengantar key is blanked. */
function node<T>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const platform = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    await platform.$client.end();
    process.stdout.write("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, encoding: "utf8", env: { ...process.env, MENGANTAR_API_KEY: "" }, stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}

const ACCOUNT = "0098765432101"; // the affiliate's receiving account: unmasked only for the owner while a commission is payable
const MASKED = `••••${ACCOUNT.slice(-4)}`;
const BUYER = { name: "Ratna Pembeli Rahasia", address: "Jl. Kenanga Rahasia No. 110, Bandung 40111" };

/** Every body the server sends for a page: the HTML and the RSC payload. */
async function bodiesOf(page: Page, path: string) {
  const variants: Record<string, string>[] = [{}, { RSC: "1" }];
  return Promise.all(variants.map(async (headers) => (await page.request.get(path, { headers })).text()));
}

test("owner opens the programme, approves an applicant, records, reverses and records a payment; staff only reads; no buyer data or unmasked account leaks", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const store = seedFixtureStore("t110s");
  const tag = `${info.project.name === "desktop" ? "D" : "M"}${Date.now().toString(36)}`.toUpperCase();
  const fx = node<{ storeId: number; ownerId: string; variantId: number; affiliateId: number; code: string }>(`
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { setPickupArea } = await import("./src/shipping/shipping.ts");
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(store.email)}]);
    const [s] = await admin.$client.unsafe("select id from store where slug = $1", [${JSON.stringify(store.slug)}]);
    const ctx = await sellerContext(app, u.id, Number(s.id));
    if (!ctx.ok) throw new Error(ctx.reason);
    const productId = await createProduct(ctx.scope, { title: "Tas Anyaman T110", status: "active", variant: { title: "Sedang", price: 200000, stock: 20, weightGrams: 800 } });
    await setPickupArea(ctx.scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1", [productId]);
    // A synthetic affiliate with a code, a pending application to this store and bank details (the bank guard needs the affiliate's own step-up: bypassed for the fixture only).
    const userId = "t110-" + ${JSON.stringify(tag.toLowerCase())};
    await admin.$client.unsafe('insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)', [userId, "Afiliasi T110", userId + "@example.com"]);
    const [a] = await admin.$client.unsafe("insert into affiliate (user_id, display_name, contact_phone) values ($1, 'Rina Ulasan', '6281299110110') returning id", [userId]);
    await admin.$client.unsafe("update affiliate set status = 'active' where id = $1", [a.id]);
    const code = "T110" + ${JSON.stringify(tag)};
    await admin.$client.unsafe("insert into affiliate_code (affiliate_id, code) values ($1, $2)", [a.id, code]);
    await admin.$client.unsafe("insert into affiliate_membership (store_id, affiliate_id, status, display_name, channels, application_note, notice_version) values ($1, $2, 'pending', 'Rina Ulasan', $3, 'Saya mengulas tas dan aksesori.', 1)", [s.id, a.id, ["https://www.instagram.com/rina.ulasan"]]);
    await admin.$client.begin(async (tx) => {
      await tx.unsafe("alter table affiliate_bank_account disable trigger affiliate_bank_account_guard");
      await tx.unsafe("insert into affiliate_bank_account (affiliate_id, bank_code, account_number, holder_name, step_up_session_id) values ($1, 'BRI', $2, 'Rina Ulasan', 'e2e-t110')", [a.id, ${JSON.stringify(ACCOUNT)}]);
      await tx.unsafe("alter table affiliate_bank_account enable trigger affiliate_bank_account_guard");
    });
    return { storeId: Number(s.id), ownerId: u.id, variantId: Number(v.id), affiliateId: Number(a.id), code };
  `);
  const staffEmail = seedFixtureUser("t110-staff");
  node(`await admin.$client.unsafe('insert into membership (store_id, user_id, role) select $1, id, $2 from "user" where email = $3', [${fx.storeId}, "staff", ${JSON.stringify(staffEmail)}]);`);

  // 1. SC-30: the DRAFT terms, acceptance, then the programme opens at 10 %.
  await login(page, store.email, "/seller");
  await page.getByRole("navigation").getByRole("link", { name: "Afiliasi", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Afiliasi", level: 1 })).toBeVisible();
  await expect(page.getByTestId("programme-state")).toHaveText("Program ditutup");
  await expect(page.getByTestId("terms-draft-note")).toContainText("DRAF");
  await expect(page.getByTestId("seller-pays")).toContainText("tidak memegang, tidak menjamin dan tidak menalangi");
  await expect(page.getByTestId("affiliate-policy")).toContainText("Batas platform 1 % sampai 50 %");
  // opening before accepting the terms is refused by the service
  const policy = page.getByRole("form", { name: "Simpan pengaturan program afiliasi" });
  await policy.getByLabel("Status program").selectOption("open");
  await policy.getByLabel("Komisi standar (%)").fill("10");
  await policy.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Setujui syarat program afiliasi");
  const terms = page.getByRole("form", { name: "Setujui syarat program afiliasi" });
  await terms.getByRole("checkbox").check();
  await terms.getByRole("button", { name: "Setujui syarat" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Syarat program afiliasi disetujui");
  await expect(page.getByTestId("terms-status")).toHaveText("Disetujui (v1)");
  await policy.getByLabel("Status program").selectOption("open");
  await policy.getByLabel("Komisi standar (%)").fill("10");
  await policy.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Pengaturan program afiliasi tersimpan");
  await expect(page.getByTestId("programme-state")).toHaveText("Program dibuka");
  await expect(page.getByTestId("default-rate")).toHaveText("10 %");
  await evidence(page, info, "t110-programme", "t110");

  // 2. SC-35: the planted applicant is approved.
  await page.getByRole("link", { name: "Afiliator", exact: true }).click();
  const row = page.getByTestId(`membership-${fx.affiliateId}`);
  await expect(row).toContainText("Rina Ulasan");
  await expect(row).toContainText("Menunggu tinjauan");
  await expect(row).toContainText("instagram.com/rina.ulasan");
  await evidence(page, info, "t110-applicant", "t110");
  await row.getByRole("button", { name: "Setujui" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Afiliator disetujui");
  await expect(row).toContainText("Aktif");
  await expect(row.getByRole("button", { name: "Tangguhkan" })).toBeVisible();

  // 3. A payable commission: a real checkout with the affiliate's code, delivered, back-dated past the hold and released by the real job.
  const phone = testPhone();
  const commission = node<{ commissionId: number; amount: number }>(`
    const { randomUUID } = await import("node:crypto");
    const { storefrontScope, sellerContext } = await import("./src/platform/scoped.ts");
    const { setCartLine } = await import("./src/storefront/storefront.ts");
    const { placeOrder } = await import("./src/seller/commerce/checkout.ts");
    const { transitionOrder, applyProviderTransition } = await import("./src/seller/commerce/orders.ts");
    const { withStore } = await import("./src/platform/tenant.ts");
    const { releasePayableCommissions } = await import("./src/affiliate/jobs.ts");
    const sf = await storefrontScope(app, ${JSON.stringify(store.slug)});
    const cartId = await setCartLine(sf, undefined, { variantId: ${fx.variantId}, quantity: 1 }, "add");
    const { orderId } = await placeOrder(app, cartId, {
      idempotencyKey: randomUUID(), buyerName: ${JSON.stringify(BUYER.name)}, buyerPhone: ${JSON.stringify(phone)}, shippingAddress: ${JSON.stringify(BUYER.address)},
      destinationAreaId: "b1b1b1b1b1b1b1b1b1b1b1b1", destinationAreaLabel: "Menteng, Menteng, Jakarta Pusat, DKI Jakarta 10310", courier: "JNE", paymentMethod: "cod",
      affiliateCode: ${JSON.stringify(fx.code)},
    });
    const ctx = await sellerContext(app, ${JSON.stringify(fx.ownerId)}, ${fx.storeId});
    if (!ctx.ok) throw new Error(ctx.reason);
    await transitionOrder(ctx.scope, orderId, "confirm");
    await transitionOrder(ctx.scope, orderId, "process");
    await transitionOrder(ctx.scope, orderId, "ship", { trackingNumber: "T110-" + orderId });
    await withStore(platform, ${fx.storeId}, (tx) => applyProviderTransition(tx, ${fx.storeId}, orderId, "completed", { source: "provider", note: "e2e t110" }));
    await admin.$client.begin(async (tx) => {
      await tx.unsafe("alter table affiliate_commission disable trigger affiliate_commission_guard");
      await tx.unsafe("update affiliate_commission set delivered_at = now() - make_interval(days => hold_days + 2), payable_at = now() - interval '2 days' where order_id = $1", [orderId]);
      await tx.unsafe("alter table affiliate_commission enable trigger affiliate_commission_guard");
    });
    await releasePayableCommissions(platform);
    const [c] = await admin.$client.unsafe("select id, commission_idr, status from affiliate_commission where order_id = $1", [orderId]);
    if (c?.status !== "payable") throw new Error("commission not payable: " + c?.status);
    return { commissionId: Number(c.id), amount: Number(c.commission_idr) };
  `);
  expect(commission.amount).toBe(20_000); // 10 % of 200.000
  const detail = `/seller/affiliates/statement/${fx.affiliateId}`;

  // 4. Staff (separate session): reads the programme, members and statement, sees no write control and only the masked account.
  const staffCtx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()!, isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch });
  const staff = await staffCtx.newPage();
  await login(staff, staffEmail, "/seller");
  await staff.goto("/seller/affiliates");
  await expect(staff.getByTestId("read-only-note")).toBeVisible();
  await expect(staff.locator("main form")).toHaveCount(0); // no affiliate form at all for staff
  await expect(staff.getByRole("button", { name: /Simpan pengaturan|Setujui syarat|Kecualikan|Blokir/ })).toHaveCount(0);
  await staff.goto("/seller/affiliates/members");
  await expect(staff.getByTestId(`membership-${fx.affiliateId}`)).toContainText("Aktif");
  await expect(staff.locator("main form")).toHaveCount(0);
  await staff.goto(detail);
  await expect(staff.getByTestId("pair-payable")).toHaveText(/20\.000/);
  await expect(staff.getByTestId("payee-account")).toHaveText(MASKED);
  await expect(staff.getByTestId("record-payment")).toHaveCount(0);
  await expect(staff.locator("main form")).toHaveCount(0);
  await evidence(staff, info, "t110-staff-statement", "t110");
  for (const path of ["/seller/affiliates", "/seller/affiliates/members", "/seller/affiliates/statement", detail]) {
    for (const body of await bodiesOf(staff, path)) {
      expect(body, `${path} (staff)`).not.toContain(ACCOUNT);
      for (const secret of [BUYER.name, BUYER.address, phone]) expect(body, `${path} (staff)`).not.toContain(secret);
    }
  }
  await staffCtx.close();

  // 5. SC-36 / SC-37 as the owner: payable, unmasked account while owed, a correction with the buyer-data warning, then a payment with typed bank data.
  await page.goto("/seller/affiliates/statement");
  await expect(page.getByTestId(`summary-${fx.affiliateId}`)).toContainText("Siap dibayar (1)");
  await page.getByTestId(`summary-${fx.affiliateId}`).getByRole("link", { name: "Rincian dan pembayaran" }).click();
  await expect(page).toHaveURL(new RegExp(`${detail}$`));
  await expect(page.getByTestId("payee-account")).toHaveText(ACCOUNT); // revealed: the owner and a payable commission (audited)
  await expect(page.getByTestId("no-buyer-data-warning")).toContainText("Jangan tulis data pembeli");
  const correction = page.getByRole("form", { name: "Catat koreksi" });
  await correction.getByLabel("Jenis koreksi").selectOption("deduct");
  await correction.getByLabel("Jumlah (Rp)").fill("2.500");
  await correction.getByLabel("Alasan").fill("Selisih ongkir yang disepakati");
  await correction.getByRole("button", { name: "Catat koreksi" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Koreksi tercatat");
  await expect(page.getByTestId("open-corrections")).toContainText("Selisih ongkir");
  await expect(page.getByTestId("payment-total-amount")).toHaveText(/17\.500/);
  await evidence(page, info, "t110-record-payment", "t110");

  const pay = async (amount: string, reference: string) => {
    const form = page.getByRole("form", { name: "Catat pembayaran komisi" });
    await form.getByLabel("Jumlah yang ditransfer (Rp)").fill(amount);
    await form.getByLabel("Bank pengirim").selectOption("BCA");
    await form.getByLabel("Nama pemilik rekening pengirim").fill("Pemilik Toko T110");
    await form.getByLabel("Bank penerima").selectOption("BRI");
    await form.getByLabel("Nomor rekening penerima").fill(ACCOUNT);
    await form.getByLabel("Nomor referensi transaksi bank").fill(reference);
    await form.getByRole("button", { name: "Catat pembayaran" }).click();
  };
  // a typed amount that does not match the commissions plus corrections is refused by the database (BKAP1) and nothing moves
  await pay("20000", `REF-${tag}-0`);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Jumlah pembayaran harus sama");
  expect(node<string>(`return (await admin.$client.unsafe("select status from affiliate_commission where id = $1", [${commission.commissionId}]))[0].status;`)).toBe("payable");
  await pay("17.500", `REF-${tag}-1`);
  await expect(page.getByRole("main").getByRole("status")).toContainText("Pembayaran tercatat");
  await expect(page.getByTestId("pair-paid")).toHaveText(/20\.000/);
  await expect(page.getByTestId("pair-payable")).toHaveText(/Rp\s*0/);
  await expect(page.getByTestId(`line-${commission.commissionId}`)).toContainText("Sudah dibayar");

  // 6. Reverse it behind ConfirmSubmit: the commission is payable again and the correction open again; then pay once more.
  const firstPayment = page.getByTestId("payments").locator("li").first();
  await firstPayment.getByLabel("Alasan pembatalan").fill("Nomor referensi salah ketik");
  page.once("dialog", (d) => d.accept());
  await firstPayment.getByRole("button", { name: "Batalkan pembayaran" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Pembayaran dibatalkan");
  await expect(page.getByTestId("pair-payable")).toHaveText(/20\.000/);
  await expect(page.getByTestId("payment-total-amount")).toHaveText(/17\.500/);
  await pay("17500", `REF-${tag}-2`);
  await expect(page.getByRole("main").getByRole("status")).toContainText("Pembayaran tercatat");
  await expect(page.getByTestId("pair-paid")).toHaveText(/20\.000/);
  const db = node<{ status: string; payments: number; reversals: number; reveals: number }>(`
    const [c] = await admin.$client.unsafe("select status from affiliate_commission where id = $1", [${commission.commissionId}]);
    const [p] = await admin.$client.unsafe("select count(*) filter (where kind = 'payment')::int as payments, count(*) filter (where kind = 'reversal')::int as reversals from affiliate_payment where store_id = $1", [${fx.storeId}]);
    const [r] = await admin.$client.unsafe("select count(*)::int as n from audit_log where store_id = $1 and action = 'affiliate.bank_details.reveal'", [${fx.storeId}]);
    return { status: c.status, payments: p.payments, reversals: p.reversals, reveals: r.n };
  `);
  expect(db).toMatchObject({ status: "paid", payments: 2, reversals: 1 });
  expect(db.reveals).toBeGreaterThan(0); // every unmasked read is audited
  // nothing is payable any more: even the owner gets the masked account, and no response carries buyer data or the full number
  await expect(page.getByTestId("payee-account")).toHaveText(MASKED);
  await expect(page.getByTestId("payments")).toContainText(MASKED);
  await evidence(page, info, "t110-statement-paid", "t110");
  for (const path of ["/seller/affiliates/members", "/seller/affiliates/statement", detail]) {
    for (const body of await bodiesOf(page, path)) {
      expect(body, path).not.toContain(ACCOUNT);
      for (const secret of [BUYER.name, BUYER.address, phone]) expect(body, path).not.toContain(secret);
    }
  }
  await page.goto("/seller/affiliates/statement");
  await expect(page.getByTestId(`summary-${fx.affiliateId}`)).toContainText("Dibayar, menunggu konfirmasi (1)");
  await evidence(page, info, "t110-statement-summary", "t110");
});
