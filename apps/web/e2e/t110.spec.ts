import { expect, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import postgres from "postgres";
import { answerDialog, chooseDestination, evidence, login, openSummary, testPhone, totp, test, withoutCounter } from "./helpers";

// T-110 (ADR-0015 decisions 1, 2 and 5 to 8): seller affiliate screens (SC-30), affiliate portal (AF-01, AF-03, AF-06,
// AF-09, AF-11) and Owner console arrears queue & freeze (SA-55), at mobile-320 and desktop. Inspects raw HTTP responses
// (not only visible text) for buyer data and unmasked bank details. Synthetic contacts only.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const DB_CWD = resolve(process.cwd(), "../../packages/db");

/** Complete an order via the real provider transition so ledger sale booking and affiliate triggers stay invariant-clean for t37. */
function completeOrderViaProvider(storeId: number, orderId: number) {
  const script = `
    import { createDb } from "./src/client.ts";
    import { withStore } from "./src/platform/tenant.ts";
    import { applyProviderTransition } from "./src/seller/commerce/orders.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    try {
      await withStore(db, ${storeId}, (tx) => applyProviderTransition(tx, ${storeId}, ${orderId}, "completed", { source: "provider", note: "t110 e2e" }));
    } finally {
      await db.$client.end();
    }
  `;
  execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, stdio: "inherit" });
}

let seq = 0;
const proj = (info: TestInfo) => (info.project.name === "desktop" ? "D" : "M");
const unique = (info: TestInfo, what: string) => `${what}${proj(info)}${Date.now().toString(36)}${(seq++).toString(36)}`;

test.beforeAll(async () => {
  await sql`delete from rate_limit where key like 'aff-signup:%' or key like 'aff-stepup:%'`;
});

test.afterAll(async () => {
  // Restore clean seed state for subsequent specs in the shared E2E database.
  await sql`update affiliate_programme_freeze set lifted_at = now(), lifted_by = 't110-cleanup', lift_reason = 'e2e cleanup' where lifted_at is null`;
  await sql`update affiliate_seller_policy set participation = 'closed', auto_approve = false`;
  await sql`update affiliate_policy set arrears_days = 14 where id = 1`;
  await sql.end();
});

async function affiliateLogin(page: Page, email: string, password: string, secret?: string, expire = false) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.goto("/affiliate/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Kata sandi").fill(password);
    await page.getByRole("button", { name: "Masuk" }).click();
    const outcome = await Promise.race([
      page.waitForURL((u) => u.pathname === "/affiliate").then(() => "ok" as const),
      page.getByText("Terlalu banyak percobaan").waitFor().then(() => "429" as const),
      page.getByLabel("Kode autentikator").waitFor().then(() => "totp" as const),
    ]);
    if (outcome === "ok") return;
    if (outcome === "totp") {
      if (!secret) throw new Error("unexpected TOTP prompt without secret");
      if (expire) {
        // U30: a two-factor step that ran out leads back to the sign-in, with the address kept.
        expire = false;
        await page.context().clearCookies({ name: /two_factor/ });
        await page.getByLabel("Kode autentikator").fill(totp(secret));
        await page.getByRole("button", { name: "Verifikasi" }).click();
        await expect(page.getByText("Sesi verifikasi habis. Masuk lagi.")).toBeVisible();
        await expect(page.getByLabel("Email")).toHaveValue(email);
        await expect(page.getByLabel("Kata sandi")).toBeVisible();
        continue;
      }
      await page.getByLabel("Kode autentikator").fill(totp(secret));
      await page.getByRole("button", { name: "Verifikasi" }).click();
      await page.waitForURL((u) => u.pathname === "/affiliate");
      return;
    }
    await page.waitForTimeout(11_000);
  }
  throw new Error("affiliate login kept being rate limited");
}

async function buyOnTokoA(page: Page, o: { buyerName: string; phone: string; buyerEmail?: string; startAt?: string; code?: string }) {
  await page.goto(o.startAt ?? "/s/toko-a");
  await page.getByRole("link", { name: /Kaos Katun Basic/ }).first().click();
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await chooseDestination(page);
  await page.getByLabel("Nama").fill(o.buyerName);
  await page.getByLabel("Nomor HP").fill(o.phone);
  if (o.buyerEmail) await page.getByLabel(/Email/).fill(o.buyerEmail);
  await page.getByLabel("Alamat lengkap").fill("Jl. Melati No. 110, Jakarta Pusat 10310");
  if (o.code !== undefined) {
    await openSummary(page);
    await page.getByLabel("Kode afiliasi (opsional)").fill(o.code);
  }
  await page.getByRole("button", { name: "Buat pesanan" }).click();
  await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible({ timeout: 30_000 });
  return Number((await page.getByTestId("order-id").textContent())!.replace("#", ""));
}

/** Move an order to completed via the real provider transition and release its affiliate commission to payable, optionally aged into arrears. */
async function makeCommissionPayable(orderId: number, payableDaysAgo = 1) {
  const [ord] = await sql`select store_id from "order" where id = ${orderId}`;
  const storeId = Number(ord!.store_id);
  await sql`update "order" set status = 'placed' where id = ${orderId}`;
  await sql`update "order" set status = 'shipped', tracking_number = ${`T110-${orderId}`} where id = ${orderId}`;
  completeOrderViaProvider(storeId, orderId);
  await sql.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    await tx`
      update affiliate_commission
         set delivered_at = now() - make_interval(days => hold_days + ${payableDaysAgo}),
             payable_at = now() - make_interval(days => ${payableDaysAgo})
       where order_id = ${orderId} and status = 'pending'
    `;
  });
  await sql`update affiliate_commission set status = 'payable' where order_id = ${orderId} and status = 'pending'`;
  const [row] = await sql`select id, commission_idr, status from affiliate_commission where order_id = ${orderId}`;
  expect(row?.status).toBe("payable");
  return { commissionId: Number(row!.id), commissionIdr: Number(row!.commission_idr) };
}

/** Fetch the raw HTML response of a path with the current browser context's cookies (for leakage inspection). */
async function rawHtml(page: Page, path: string): Promise<string> {
  const res = await page.request.get(path);
  expect(res.status(), `GET ${path}`).toBe(200);
  return res.text();
}

test("full seller-run affiliate lifecycle: register, apply, approve, earn, record payment, confirm, dispute/reverse, arrears and freeze", async ({ page }, info) => {
  test.setTimeout(240_000);
  const tag = unique(info, "t110");
  const affEmail = `${tag.toLowerCase()}@example.com`;
  const affName = `Afiliator ${tag}`;
  const affPhone = testPhone();
  const affPassword = "affiliate-pass-123";
  const bankNumber = "998877665544";
  const bankMasked = "••••5544";
  const buyerName = `Pembeli ${tag}`;
  const buyerPhone = testPhone();
  const buyerEmail = `buyer-${tag.toLowerCase()}@example.com`;
  const buyerPhoneCanonical = `62${buyerPhone.slice(1)}`;
  const affCode = `T110${tag.slice(-6)}`.toUpperCase().replace(/[^A-Z0-9]/g, "X");

  // ── 1. Seller enables programme, accepts terms, sets rates (SC-30) ───────────────────────────────────────────
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  // Non-affiliate seller visiting /affiliate renders ShellNotice cleanly without an unhandled error (S-3).
  await page.goto("/affiliate");
  await expect(page.getByRole("heading", { name: /belum terdaftar sebagai akun afiliasi/ })).toBeVisible();
  await page.goto("/seller/affiliates?tab=program");
  await expect(page.getByRole("heading", { name: "Program afiliasi toko", exact: true })).toBeVisible();
  await expect(page.getByTestId("seller-pays-note")).toContainText("Komisi kamu bayar langsung ke afiliator. Bukalaris tidak memegang uangnya.");

  // Accept programme terms if not already accepted in an earlier viewport project.
  const acceptBtn = page.getByRole("button", { name: "Setujui syarat program" });
  if (await acceptBtn.isVisible()) {
    await page.getByRole("checkbox", { name: /menyetujui syarat program afiliasi/ }).check();
    await acceptBtn.click();
    await expect(page.getByTestId("aff-terms-status")).toContainText("Disetujui");
  }

  // Open programme at 10% default rate (manual review: autoApprove off).
  await page.getByLabel("Status program").selectOption("open");
  await page.getByLabel("Tarif komisi standar (%)").fill("10");
  const autoBox = page.getByRole("checkbox", { name: /Setujui pendaftar baru otomatis/ });
  if (await autoBox.isChecked()) await autoBox.uncheck();
  await page.getByRole("button", { name: "Simpan pengaturan program" }).click();
  await expect(page.getByTestId("programme-status-badge")).toContainText("Program aktif");
  await evidence(page, info, "t110-01-seller-settings");

  // ── 2. Affiliate registers once via AF-11 & verifies email ───────────────────────────────────────────────────
  await page.context().clearCookies();
  await page.goto("/affiliate/apply");
  await expect(page.getByTestId("apply-seller-pays-notice")).toContainText("dibayarkan langsung oleh penjual toko");
  await evidence(page, info, "t110-02-affiliate-apply");

  await page.getByLabel("Nama tampilan").fill(affName);
  await page.getByLabel("Email").fill(affEmail);
  await page.getByLabel("Nomor HP / WhatsApp").fill(affPhone);
  await page.getByLabel("Kata sandi", { exact: true }).fill(affPassword);
  await page.getByLabel("Konfirmasi kata sandi").fill(`${affPassword}x`);
  await page.getByRole("checkbox", { name: /komisi afiliasi dibayarkan langsung oleh penjual/ }).check();
  await page.getByRole("button", { name: "Daftar akun afiliasi" }).click();
  // Refused: the reason stands under its field and everything but the password is still there (T-190).
  await expect(page.getByLabel("Konfirmasi kata sandi")).toHaveAccessibleDescription("Konfirmasi kata sandi tidak sama.");
  await expect(page.getByLabel("Nama tampilan")).toHaveValue(affName);
  await expect(page.getByLabel("Email")).toHaveValue(affEmail);
  await expect(page.getByLabel("Nomor HP / WhatsApp")).toHaveValue(affPhone);
  await expect(page.getByRole("checkbox", { name: /komisi afiliasi dibayarkan langsung oleh penjual/ })).toBeChecked();
  await expect(page.getByLabel("Kata sandi", { exact: true })).toHaveValue("");
  await page.getByLabel("Kata sandi", { exact: true }).fill(affPassword);
  await page.getByLabel("Konfirmasi kata sandi").fill(affPassword);
  await page.getByRole("button", { name: "Daftar akun afiliasi" }).click();
  await expect(page.getByTestId("signup-queued")).toBeVisible();

  // Read single-use verification link from mail_outbox and activate the affiliate account.
  const [verifyMail] = await sql`select text_body from mail_outbox where to_email = ${affEmail} order by id desc limit 1`;
  const match = /\/affiliate\/apply\/verify\/([A-Za-z0-9_-]+)/.exec(verifyMail?.text_body ?? "");
  expect(match, "verification link in mail_outbox").not.toBeNull();
  await page.goto(`/affiliate/apply/verify/${match![1]}`);
  // D-53 (T-156): the page names the address the link was sent to, never the display name the applicant typed.
  await expect(page.locator("form").getByText("Aktifkan akun afiliasi untuk")).toContainText(affEmail);
  await expect(page.locator("main")).not.toContainText(affName);
  await page.getByRole("button", { name: "Verifikasi dan aktifkan akun" }).click();
  await expect(page).toHaveURL(/\/affiliate\/login\?verified=1/);

  // ── 3. Affiliate logs in, applies to toko-a, enrols TOTP & saves bank details ────────────────────────────────
  await affiliateLogin(page, affEmail, affPassword);
  await expect(page.getByTestId("affiliate-seller-pays-notice")).toContainText("dibayarkan langsung oleh penjual toko");
  await page.getByRole("region", { name: "Toko", exact: true }).getByRole("link", { name: "Ajukan ke toko" }).click();
  await expect(page.getByTestId("affiliate-notice-box")).toBeVisible();

  // Apply to toko-a.
  const [target] = await sql`select id from store where slug = 'toko-a'`;
  await page.getByLabel("Pilih toko yang membuka program").selectOption(String(target!.id));
  await page.getByLabel(/Kanal promosi/).fill("Instagram @afiliator, YouTube");
  await page.getByLabel(/Catatan pengajuan/).fill("Ulasan produk harian");
  await page.getByRole("checkbox", { name: /menyetujui pemberitahuan afiliator/ }).check();
  await page.getByRole("button", { name: "Ajukan bergabung ke toko" }).click();
  await expect(page.getByText("Menunggu persetujuan", { exact: true })).toBeVisible();

  // Enrol TOTP on /affiliate/profile and save bank details with fresh step-up.
  await page.goto("/affiliate/profile");
  await page.getByRole("textbox", { name: "Kata sandi", exact: true }).fill(affPassword);
  await page.getByRole("button", { name: "Mulai aktivasi" }).click();
  const totpSecret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Kode 6 digit dari aplikasi").fill(totp(totpSecret));
  await page.getByRole("button", { name: "Verifikasi dan aktifkan" }).click();
  const continueLink = page.getByRole("link", { name: /Lanjut ke Portal Afiliasi/ });
  await expect(continueLink).toBeVisible();
  // Clicking the completion link performs a full navigation so MFA status refreshes cleanly (S-5).
  await continueLink.click();
  await expect(page.getByTestId("affiliate-mfa-status")).toContainText("Aktif");
  const saveBank = async () => {
    await page.getByLabel("Bank", { exact: true }).selectOption("BCA");
    await page.getByLabel("Nomor rekening").fill(bankNumber);
    await page.getByLabel("Nama pemilik rekening").fill(affName);
    await page.getByLabel(/Kode verifikasi dua langkah/).fill(totp(totpSecret));
    await page.getByRole("button", { name: "Simpan rekening" }).click();
  };
  // T-90: a step-up that cannot be counted is refused before the code is looked at, and nothing is saved.
  await withoutCounter(sql, async () => {
    await saveBank();
    await expect(page.getByRole("alert").filter({ hasText: "Layanan sedang sibuk" })).toBeVisible();
  });
  await expect(page.getByTestId("own-bank-masked")).toHaveCount(0);
  await saveBank();
  await expect(page.getByTestId("own-bank-masked")).toHaveText(bankMasked);

  // Raw HTML inspection on /affiliate/profile: masked only, NEVER unmasked bank number.
  const profileRaw = await rawHtml(page, "/affiliate/profile");
  expect(profileRaw).toContain(bankMasked);
  expect(profileRaw).not.toContain(bankNumber);
  expect(profileRaw).not.toContain(affPhone);

  // ── 4. Seller reviews applicant (no email/phone/bank in HTML) & approves ─────────────────────────────────────
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  const sellerOverviewRaw = await rawHtml(page, "/seller/affiliates?tab=afiliator");
  expect(sellerOverviewRaw).toContain(affName);
  expect(sellerOverviewRaw).not.toContain(affEmail);
  expect(sellerOverviewRaw).not.toContain(affPhone);
  expect(sellerOverviewRaw).not.toContain(bankNumber);

  await page.goto("/seller/affiliates?tab=afiliator");
  const [affRow] = await sql`select id from affiliate where display_name = ${affName}`;
  const affiliateId = Number(affRow!.id);
  const [memRow] = await sql`select id from affiliate_membership where affiliate_id = ${affiliateId} and store_id = (select id from store where slug = 'toko-a')`;
  const membershipId = Number(memRow!.id);
  await page.getByTestId(`membership-${membershipId}`).getByRole("button", { name: "Setujui" }).click();
  await expect(page.getByTestId(`membership-status-${membershipId}`)).toHaveText("Aktif");

  // ── 5. Affiliate creates link & typed code (AF-03) ───────────────────────────────────────────────────────────
  await page.context().clearCookies();
  await affiliateLogin(page, affEmail, affPassword, totpSecret, true);
  await page.goto("/affiliate/links?panel=baru");
  const [storeA] = await sql`select id from store where slug = 'toko-a'`;
  const storeAId = Number(storeA!.id);
  await page.getByTestId("create-link-form").getByRole("button", { name: "Buat tautan" }).click();
  await expect(page.getByText("Tautan afiliasi dibuat.")).toBeVisible();
  const linkUrl = (await page.locator('[data-testid^="own-link-url-"]').first().textContent())!.trim();
  const linkPath = new URL(linkUrl, "http://localhost").pathname;

  await page.getByRole("link", { name: "Buat kode" }).click();
  await page.getByLabel("Kode baru").fill(affCode);
  await page.getByRole("button", { name: "Buat kode" }).click();
  await expect(page.locator('[data-testid^="own-code-value-"]').filter({ hasText: affCode })).toBeVisible();
  await evidence(page, info, "t110-03-affiliate-links");

  // ── 6. Buyer clicks link, places order -> delivered -> payable ───────────────────────────────────────────────
  await page.context().clearCookies();
  await page.goto(linkPath);
  await expect(page).toHaveURL(/\/s\/toko-a$/);
  const order1Id = await buyOnTokoA(page, { buyerName, phone: buyerPhone, buyerEmail });
  const c1 = await makeCommissionPayable(order1Id, 1);

  // ── 7. Privacy inspection: affiliate sees statement with ZERO buyer PII / order id / unmasked bank ──────────
  await page.context().clearCookies();
  await affiliateLogin(page, affEmail, affPassword, totpSecret);
  const affRawBeforePay = await rawHtml(page, "/affiliate");
  expect(affRawBeforePay).toContain("Toko A");
  expect(affRawBeforePay).toContain("dibayarkan langsung oleh penjual toko");
  expect(affRawBeforePay).not.toContain(buyerName);
  expect(affRawBeforePay).not.toContain(buyerPhone);
  expect(affRawBeforePay).not.toContain(buyerPhoneCanonical);
  expect(affRawBeforePay).not.toContain(buyerEmail);
  expect(affRawBeforePay).not.toContain("Jl. Melati No. 110");
  expect(affRawBeforePay).not.toContain("order_id");
  expect(affRawBeforePay).not.toContain("orderId");
  expect(affRawBeforePay).not.toContain(affPhone);
  expect(affRawBeforePay).not.toContain(bankNumber);

  // Staff sees masked bank details only and NO payment form.
  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local", "/seller");
  const staffDetailRaw = await rawHtml(page, `/seller/affiliates/${affiliateId}`);
  expect(staffDetailRaw).toContain(bankMasked);
  expect(staffDetailRaw).not.toContain(bankNumber);
  await page.goto(`/seller/affiliates/${affiliateId}`);
  await expect(page.getByTestId("record-payment-section")).toHaveCount(0);

  // ── 8. Seller owner sees unmasked bank while payable, records payment, then bank re-masks ────────────────────
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  // Overview never leaks unmasked bank details.
  const ownerOverviewRaw = await rawHtml(page, "/seller/affiliates");
  expect(ownerOverviewRaw).not.toContain(bankNumber);

  await page.goto(`/seller/affiliates/${affiliateId}`);
  await expect(page.getByTestId("payee-bank-account")).toBeVisible();
  await expect(page.getByTestId("payee-bank-account")).toContainText(bankNumber);
  await expect(page.getByTestId("affiliate-detail-summary")).toContainText("Harus dibayar");
  await expect(page.getByRole("button", { name: "Simpan catatan pembayaran" })).toBeVisible();
  await evidence(page, info, "t110-04-seller-detail");

  // Record a manual correction (+1.000) and verify it automatically applies to the next payment net amount.
  await page.getByTestId("record-correction-section").getByRole("link", { name: "Catat koreksi" }).click();
  const correctionSection = page.getByRole("form", { name: "Catat koreksi komisi" });
  await correctionSection.getByLabel("Jenis koreksi").selectOption("add");
  await correctionSection.getByLabel(/Nominal koreksi/).fill("1000");
  await correctionSection.getByLabel("Alasan koreksi").fill("Bonus kampanye bulanan");
  await correctionSection.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByText(/Koreksi manual dicatat/)).toBeVisible();
  await expect(page.getByTestId("affiliate-detail-summary")).toContainText("koreksi terbuka Rp 1.000");
  await expect(page.getByTestId("payment-total-amount")).toContainText("Rp");

  const payRef1 = `TRF-${tag}-01`;
  await page.getByLabel("Jumlah ditransfer (IDR)").fill(String(c1.commissionIdr + 1000));
  await page.getByLabel("Bank pengirim").selectOption("BCA");
  await page.getByLabel("Nama pemilik rekening pengirim").fill("Pemilik Toko A");
  await page.getByLabel("Bank penerima").selectOption("BCA");
  await expect(page.getByLabel("Nomor rekening penerima", { exact: true })).toHaveValue(bankNumber);
  await page.getByLabel("Nomor referensi transaksi bank").fill(payRef1);
  await page.getByRole("button", { name: "Simpan catatan pembayaran" }).click();
  await expect(page.getByText(/Pembayaran dicatat\. Menunggu konfirmasi afiliator/)).toBeVisible();

  // After payment (no payable left), unmasked bank number is gone from raw HTML.
  const ownerDetailAfterPayRaw = await rawHtml(page, `/seller/affiliates/${affiliateId}`);
  expect(ownerDetailAfterPayRaw).toContain(bankMasked);
  expect(ownerDetailAfterPayRaw).not.toContain(bankNumber);

  // ── 9. Affiliate confirms payment ───────────────────────────────────────────────────
  await page.context().clearCookies();
  await affiliateLogin(page, affEmail, affPassword, totpSecret);
  // Raw HTML inspection AFTER payment is recorded: masked bank appears, NEVER unmasked bank, buyer PII, order id, or affiliate phone.
  const affRawAfterPay = await rawHtml(page, "/affiliate");
  expect(affRawAfterPay).toContain(bankMasked);
  expect(affRawAfterPay).toContain("Bonus kampanye bulanan");
  expect(affRawAfterPay).not.toContain(bankNumber);
  expect(affRawAfterPay).not.toContain(affPhone);
  expect(affRawAfterPay).not.toContain(buyerName);
  expect(affRawAfterPay).not.toContain(buyerPhone);
  expect(affRawAfterPay).not.toContain(buyerEmail);
  expect(affRawAfterPay).not.toContain("order_id");
  expect(affRawAfterPay).not.toContain("orderId");

  await page.goto("/affiliate");
  await expect(page.getByText(payRef1).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Konfirmasi diterima" })).toBeVisible();
  // U12: the money in "Sudah dibayar toko" is confirmed where it is read, and the reader comes back to the same list.
  await page.getByTestId("affiliate-states-section").getByRole("link", { name: "Sudah dibayar toko", exact: true }).click();
  await page.getByTestId(`commission-${c1.commissionId}`).getByRole("link", { name: "Toko Ayu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Konfirmasi diterima" }).click();
  await expect(page.getByText("Penerimaan pembayaran dikonfirmasi.")).toBeVisible();
  await expect(page).toHaveURL(/\/affiliate\/commissions\?status=paid&saved=payment_confirmed/);
  await page.goto("/affiliate/commissions");
  await expect(page.getByTestId(`commission-${c1.commissionId}`)).toContainText("Sudah kamu terima");
  await page.goto("/affiliate");
  await evidence(page, info, "t110-05-affiliate-statement");

  // ── 10. Second order: dispute by affiliate, then reversal by seller ──────────────────────────────────────────
  await page.context().clearCookies();
  const order2Id = await buyOnTokoA(page, { buyerName: `Pembeli2 ${tag}`, phone: testPhone(), code: affCode });
  const c2 = await makeCommissionPayable(order2Id, 1);

  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto(`/seller/affiliates/${affiliateId}`);
  const payRef2 = `TRF-${tag}-02`;
  await page.getByLabel("Jumlah ditransfer (IDR)").fill(String(c2.commissionIdr));
  await page.getByLabel("Nama pemilik rekening pengirim").fill("Pemilik Toko A");
  await page.getByLabel("Nomor rekening penerima", { exact: true }).fill(bankNumber);
  await page.getByLabel("Nomor referensi transaksi bank").fill(payRef2);
  await page.getByRole("button", { name: "Simpan catatan pembayaran" }).click();
  await expect(page.getByText(payRef2).first()).toBeVisible();

  await page.context().clearCookies();
  await affiliateLogin(page, affEmail, affPassword, totpSecret);
  await page.goto("/affiliate");
  const [pay2Row] = await sql`select id from affiliate_payment where bank_reference = ${payRef2}`;
  const pay2Id = Number(pay2Row!.id);
  const pay2Card = page.getByTestId(`aff-payment-${pay2Id}`);
  await pay2Card.getByRole("button", { name: "Sengketakan" }).click();
  await answerDialog(page, "Alasan sengketa", "Dana belum masuk rekening");
  await expect(page.getByTestId(`aff-payment-response-${pay2Id}`)).toHaveText("Disengketakan");
  // The home never calls a payment the affiliate denies paid: the ribbon names it as the ledger does.
  await expect(page.getByTestId("affiliate-states-section").getByRole("link", { name: "Disengketakan", exact: true })).toBeVisible();
  await expect(page.getByTestId("affiliate-states-section").getByRole("link", { name: "Sudah kamu terima", exact: true })).toBeVisible();

  // Seller reverses the disputed payment so the commission returns to payable.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto(`/seller/affiliates/${affiliateId}`);
  const sellerPay2Card = page.getByTestId(`seller-payment-${pay2Id}`);
  await expect(sellerPay2Card).toContainText("Disengketakan");
  await sellerPay2Card.getByRole("button", { name: "Batalkan catatan" }).click();
  await answerDialog(page, "Alasan pembatalan", "Transfer gagal, akan ditransfer ulang");
  await expect(page.getByText(/Catatan pembayaran dibatalkan/)).toBeVisible();

  // ── 11. Arrears after configured age -> Owner console queue -> freeze & unfreeze (SA-55) ────────────────────
  // Age c2's payable_at past 14 days so toko-a enters arrears.
  await sql.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    await tx`update affiliate_commission set delivered_at = now() - interval '19 days', payable_at = now() - interval '16 days' where id = ${c2.commissionId}`;
  });

  // Affiliate statement shows arrears badge.
  await page.context().clearCookies();
  await affiliateLogin(page, affEmail, affPassword, totpSecret);
  await page.goto("/affiliate");
  await expect(page.getByTestId(`aff-arrears-${storeAId}`)).toBeVisible();
  // The home sums by state and month and links to the ledger (AF-12); the CSV (HTTP-43) holds the rows the filter shows, and nothing for anyone else.
  await expect(page.getByTestId("affiliate-states-section").getByRole("link", { name: "Siap dibayar", exact: true })).toBeVisible();
  await expect(page.getByTestId("aff-stores-total")).toContainText("Total 2 komisi");
  await page.getByTestId("affiliate-trend-section").getByRole("link", { name: "Semua komisi" }).click();
  await expect(page).toHaveURL(/\/affiliate\/commissions$/);
  await expect(page.locator('[data-testid^="commission-"]')).toHaveCount(2);
  await page.getByRole("navigation", { name: "Filter status komisi" }).getByRole("link", { name: /^Siap dibayar/ }).click();
  await expect(page).toHaveURL(/status=payable/);
  await expect(page.locator('[data-testid^="commission-"]')).toHaveCount(1);
  await expect(page.getByTestId(`commission-${c2.commissionId}`)).toContainText("Menunggak");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll").toBe(true);
  await evidence(page, info, "t110-08-affiliate-ledger");
  const csvPath = (await page.getByTestId("commissions-export").getAttribute("href"))!;
  const csv = await page.request.get(csvPath);
  expect(csv.headers()["cache-control"]).toBe("no-store");
  expect(csv.headers()["content-disposition"]).toContain("attachment");
  const csvText = await csv.text();
  expect(csvText.trimEnd().split("\r\n")).toHaveLength(2);
  expect(csvText).toContain(`"${c2.commissionId}","Toko Ayu"`);
  expect(csvText).not.toContain(tag);
  expect((await page.request.head(csvPath)).status()).toBe(405);
  await page.goto("/affiliate/commissions?status=void");
  await expect(page.getByText("Tidak ada komisi dengan filter ini")).toBeVisible();
  await page.context().clearCookies();
  const signedOut = await page.request.get(csvPath, { maxRedirects: 0 });
  expect([303, 307]).toContain(signedOut.status());
  expect(await signedOut.text()).not.toContain("Toko A");

  // Owner console opens SA-55, sees toko-a in arrears (no personal data in raw HTML!), freezes programme.
  await page.context().clearCookies();
  await login(page, "admin@bukalaris.local", "/admin");
  const adminArrearsRaw = await rawHtml(page, "/admin/affiliates/arrears");
  expect(adminArrearsRaw).toContain("Toko A");
  expect(adminArrearsRaw).not.toContain(affEmail);
  expect(adminArrearsRaw).not.toContain(affPhone);
  expect(adminArrearsRaw).not.toContain(bankNumber);
  expect(adminArrearsRaw).not.toContain(buyerName);
  expect(adminArrearsRaw).not.toContain(buyerPhone);
  expect(adminArrearsRaw).not.toContain(buyerEmail);

  await page.goto("/admin/affiliates/arrears");
  const arrearsItem = page.getByTestId(`arrears-store-${storeAId}`);
  await expect(arrearsItem).toBeVisible();
  await evidence(page, info, "t110-06-admin-arrears");

  await arrearsItem.getByRole("button", { name: "Bekukan program" }).click();
  await answerDialog(page, "Alasan pembekuan", "Tunggakan komisi melewati 14 hari");
  await expect(page.getByTestId(`arrears-frozen-status-${storeAId}`)).toHaveText("Dibekukan");
  await expect(page.getByTestId(`arrears-store-${storeAId}`)).toHaveCount(1); // one row, in arrears and frozen

  // Frozen store attributes nothing on a fresh checkout using the active member's code.
  await page.context().clearCookies();
  const frozenOrderId = await buyOnTokoA(page, { buyerName: `PembeliBeku ${tag}`, phone: testPhone(), code: affCode });
  const frozenAttr = await sql`select id from affiliate_attribution where order_id = ${frozenOrderId}`;
  expect(frozenAttr).toHaveLength(0);

  // Seller Admin shows the frozen banner.
  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto("/seller/affiliates");
  await expect(page.getByTestId("programme-frozen-banner")).toBeVisible();

  // Owner console lifts the freeze and verifies arrears-days setting works.
  await page.context().clearCookies();
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/affiliates/arrears");
  const frozenCard = page.getByTestId(`arrears-store-${storeAId}`);
  await frozenCard.getByRole("button", { name: "Cabut pembekuan" }).click();
  await answerDialog(page, "Alasan pencabutan pembekuan", "Penjual berkomitmen menyelesaikan tunggakan");
  await expect(page.getByTestId(`arrears-frozen-status-${storeAId}`)).toHaveText("Aktif");

  // Changing arrears_days to 30 clears the 16-day arrears item; restoring to 14 brings it back.
  const openLimit = page.getByTestId("arrears-policy-section").getByRole("link", { name: "Ubah batas" });
  const policySection = page.getByRole("dialog", { name: "Ubah batas tunggakan" });
  await openLimit.click();
  await policySection.getByLabel(/Batas hari/).fill("30");
  await policySection.getByLabel(/Alasan perubahan/).fill("Uji batas tunggakan 30 hari");
  await policySection.getByRole("button", { name: "Simpan batas hari" }).click();
  await expect(page.getByTestId("policy-arrears-days")).toHaveText("30 hari");
  await expect(page.getByTestId(`arrears-store-${storeAId}`)).toHaveCount(0);

  await openLimit.click();
  await policySection.getByLabel(/Batas hari/).fill("14");
  await policySection.getByLabel(/Alasan perubahan/).fill("Kembalikan batas tunggakan 14 hari");
  await policySection.getByRole("button", { name: "Simpan batas hari" }).click();
  await expect(page.getByTestId("policy-arrears-days")).toHaveText("14 hari");
  await expect(page.getByTestId(`arrears-store-${storeAId}`)).toBeVisible();

  // Seller suspends the member with a reason.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto("/seller/affiliates?tab=afiliator");
  const memCard = page.getByTestId(`membership-${membershipId}`);
  await memCard.getByRole("button", { name: /^Ubah status .+: Aktif$/ }).click();
  await page.getByRole("menuitem", { name: "Tangguhkan" }).click();
  await answerDialog(page, "Alasan penangguhan", "Evaluasi kanal promosi");
  await expect(page.getByTestId(`membership-status-${membershipId}`)).toHaveText("Ditangguhkan");
});
