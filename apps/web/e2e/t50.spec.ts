import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodeQr, evidence, inMenu, login, test } from "./helpers";

// T-50 (platform subscription billing, seller access policy, Owner console billing) against the FAKE AutoLaris adapter. The worker (second Playwright
// webServer) creates the payment instruction. Database facts and time travel use the superuser URL of the disposable e2e database, never the app under test.
// Settlement paths (callback replay, exact amount, expiry) are proven against PostgreSQL in packages/db/test/t50-*.test.ts: the fake inquiry answers
// "pending" here, so nothing in this file can settle an invoice, which is the point of "a payment return is not settlement".
const DB_CWD = resolve(process.cwd(), "../../packages/db");

function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { eq, sql } from "drizzle-orm";
    import { account, membership, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { createStore } from "./src/platform/platform.ts";
    import { operatorScope } from "./src/platform/scoped.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await db.$client.end();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string) => runDb<T>(`return await admin.$client.unsafe(${JSON.stringify(statement)});`);

/** A fresh store with its own owner account and its own subscription (the trigger bootstraps it), unique per call. */
function seedStore(slug: string, ownerEmail: string): number {
  return runDb<number>(`
    const adminUser = (await admin.$client.unsafe("select id from \\"user\\" where email = 'admin@bukalaris.local'"))[0].id;
    const op = await operatorScope(db, adminUser);
    const id = randomUUID();
    await db.insert(user).values({ id, email: ${JSON.stringify(ownerEmail)}, name: "Pemilik ${slug}", emailVerified: true });
    await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
    return await createStore(op, { slug: ${JSON.stringify(slug)}, name: "Toko ${slug}", ownerUserId: id });
  `);
}
/** An operator holding exactly these capabilities. */
function seedOperator(email: string, caps: string[]) {
  runDb(`
    if (!(await db.select().from(user).where(eq(user.email, ${JSON.stringify(email)}))).length) {
      const id = randomUUID();
      await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
      await db.insert(platformOperator).values({ userId: id });
      await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t50" });
    }
  `);
}
/** Time travel: end the trial `days` ago (the immutable-column trigger is lifted around this one update; the trigger is the subject of the database tests). */
function endTrial(storeId: number, days: number) {
  q(`alter table store_subscription disable trigger store_subscription_guard`);
  q(`update store_subscription set trial_ends_at = now() - interval '${days} days', billing_anchor_date = ((now() - interval '${days} days') at time zone 'Asia/Jakarta')::date, status = 'trial', past_due_at = null, grace_ends_at = null, current_period_start = null, current_period_end = null where store_id = ${storeId}`);
  q(`alter table store_subscription enable trigger store_subscription_guard`);
}
const unique = (info: { project: { name: string } }) => `${info.project.name === "mobile-320" ? "m" : "d"}${Date.now().toString(36)}`;
// The hourly cron creates the period-0 invoice of a store whose trial nears its end, which would race the
// "no invoice yet" assertions below: freeze it for this file (the post-restore switch) and release it afterwards. The cycle itself is proven in t50-cycle.test.ts.
test.beforeAll(() => { q(`update billing_control set jobs_frozen = true`); });
test.afterAll(() => { q(`update billing_control set jobs_frozen = false`); });
const count = (statement: string) => Number(q<{ n: string }[]>(statement)[0]!.n);

async function loginOwner(page: Page, email: string) {
  await login(page, email, "/seller");
  await page.goto("/seller/billing");
}

test("seller billing: trial status and plan, a double Pay gives one invoice and one live instruction, the return page never says paid, keyboard flow", async ({ page }, info) => {
  const slug = `bill-${unique(info)}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  await loginOwner(page, email);
  await expect(page).toHaveTitle(/^(\(\d+\+?\) )?Langganan — Bukalaris$/);
  await expect(page.getByRole("heading", { name: "Langganan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("billing-state")).toHaveText("Masa coba");
  await expect(page.getByTestId("billing-summary")).toContainText("Masa coba sampai");
  await expect(page.getByTestId("billing-status")).toContainText(/Rp\s?125\.000 per bulan/);
  await expect(page.getByTestId("billing-status")).toContainText("Belum termasuk PPN");
  // T-197: four terms, each with its price per month, PPN, total and what it saves; one month is the first choice
  for (const [term, total] of [["1", "138.750"], ["3", "399.600"], ["6", "765.900"], ["12", "1.387.500"]] as const) await expect(page.getByTestId(`term-${term}`)).toContainText(total);
  await expect(page.getByTestId("term-12")).toContainText(/hemat Rp\s?250\.000/);
  await expect(page.getByTestId("term-1").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("billing-banner")).toHaveCount(0); // writable: no restriction banner
  await inMenu(page, () => expect(page.getByRole("link", { name: "Langganan", exact: true })).toBeVisible());
  await expect(page.getByText("Belum ada tagihan")).toBeVisible(); // an empty history differs from no filter matches
  await evidence(page, info, "t50-billing-trial");

  // Another term replaces the unpaid invoice; coming back to one month makes a new one, and only one stays open.
  await page.getByTestId("term-3").click();
  await page.getByRole("button", { name: "Buat tagihan" }).click();
  await expect(page.getByTestId("billing-pay")).toContainText(/Rp\s?399\.600 untuk 3 bulan/);
  await page.getByTestId("term-1").click();
  await page.getByRole("button", { name: "Ganti tagihan" }).click();
  await expect(page.getByTestId("billing-pay")).toContainText(/Rp\s?138\.750 untuk 1 bulan/);
  expect(q<{ status: string; void_reason: string | null; term_months: number }[]>(`select status, void_reason, term_months from subscription_invoice where store_id = ${storeId} order by created_at`)).toEqual([{ status: "void", void_reason: "term_changed", term_months: 3 }, { status: "pending", void_reason: null, term_months: 1 }]);

  // Keyboard-only: focus the channel select, Tab to the button, Enter. Then a second click of the same action from a stale form (double submit).
  await page.getByLabel("Metode pembayaran").selectOption("QRIS");
  await page.getByLabel("Metode pembayaran").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Bayar sekarang" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/seller\/billing\/invoices\/[0-9a-f-]{36}\?returned=1/);
  const invoiceUrl = page.url();
  await expect(page.getByTestId("billing-returned")).toContainText("Menunggu verifikasi pembayaran"); // returning from Pay is not settlement
  await expect(page.getByTestId("invoice-status")).toHaveText("Menunggu pembayaran");
  await expect(page.getByTestId("invoice-total")).toHaveText(/Rp\s?138\.750/);
  await expect(page.getByTestId("invoice-ppn")).toHaveText(/Rp\s?13\.750/);
  const pay = page.getByRole("button", { name: /Buat instruksi baru|Bayar sekarang/ });
  await Promise.all([pay.click(), page.waitForURL(/returned=1/)]); // second submit of the same period

  // One invoice, one reference, one live attempt, one instruction job, even after two submits.
  expect(count(`select count(*) as n from subscription_invoice where store_id = ${storeId} and status <> 'void'`)).toBe(1);
  expect(count(`select count(*) as n from subscription_payment_attempt where store_id = ${storeId}`)).toBe(1);
  expect(count(`select count(*) as n from job where kind = 'subscription.instruction' and store_id = ${storeId}`)).toBe(1);

  // The worker stores the instruction; the page never polls, so reload until it is there. The QR payload reaches the page byte for byte.
  await expect.poll(async () => { await page.goto(invoiceUrl); return page.getByTestId("billing-instruction").count(); }, { timeout: 20_000, intervals: [500, 1000] }).toBe(1);
  await expect(page.getByTestId("billing-qr")).toHaveValue("000201010212\n  QRIS-BYTES-UNCHANGED-6304ABCD ");
  expect(await decodeQr(page.getByTestId("billing-qr-image"))).toBe("000201010212\n  QRIS-BYTES-UNCHANGED-6304ABCD "); // T-78: scannable, same bytes
  await expect(page.getByTestId("billing-qr-image")).toHaveAccessibleName(/Kode QRIS untuk membayar Rp\s?138\.750/);
  await expect(page.getByTestId("billing-attempt-status")).toHaveText("Menunggu pembayaran");
  const a = q<{ channel_code: string; owner_kind: string; request_state: string; status: string; total_idr: string }[]>(`select * from subscription_payment_attempt where store_id = ${storeId}`)[0]!;
  expect(a).toMatchObject({ channel_code: "QRIS", owner_kind: "subscription_invoice", request_state: "accepted", status: "pending", total_idr: "138750" });
  await expect(page.getByText(/autolaris/i)).toHaveCount(0); // white label
  await evidence(page, info, "t50-invoice-instruction");

  // Back keeps the filter context and the pending instruction is reused from the list page.
  await page.goto("/seller/billing");
  const filter = page.getByRole("navigation", { name: "Filter tagihan" });
  await filter.getByRole("link", { name: "Menunggu pembayaran" }).click();
  await expect(page).toHaveURL(/\/seller\/billing\?status=pending$/);
  await expect(filter.getByRole("link", { name: "Menunggu pembayaran" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("billing-invoices").getByTestId("billing-invoice-row")).toHaveCount(1);
  await expect(page.getByTestId("billing-instruction")).toBeVisible();
  await page.getByTestId("billing-invoices").getByRole("link").first().click();
  await page.getByRole("link", { name: "Kembali ke langganan" }).click();
  await expect(page).toHaveURL(/\/seller\/billing\?status=pending$/);
  await page.goto("/seller/billing?status=paid");
  await expect(page.getByText("Tidak ada tagihan dengan status ini")).toBeVisible(); // filtered empty, not "no invoices"
  await evidence(page, info, "t50-billing-filtered-empty");
});

test("past due: a banner, Seller Admin writes denied by the server, billing and payment still usable, storefront and data intact", async ({ page, request }, info) => {
  const slug = `late-${unique(info)}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  endTrial(storeId, 4); // 1 day past the 3-day grace? trial ended 4 days ago, grace 3 days: suspended (billing)
  await login(page, email, "/seller");
  await page.goto("/seller/settings");
  await expect(page.getByTestId("billing-banner")).toContainText("Langganan habis");
  await expect(page.getByTestId("billing-banner")).toContainText("hanya bisa dibaca");
  await evidence(page, info, "t50-readonly-banner");

  // A direct write (the real form action) is refused by the server with the billing reason; nothing changes.
  await page.getByLabel("Nama toko").fill("Nama Diubah");
  await expect(page.getByRole("button", { name: "Simpan", exact: true })).toHaveCount(0); // no promise of a save that is refused
  await expect(page.getByRole("link", { name: "Perpanjang untuk mengubah" })).toHaveAttribute("href", "/seller/billing");
  await page.getByLabel("Nama toko").evaluate((el) => (el as HTMLInputElement).form!.requestSubmit());
  await expect(page.locator("p[role=alert]")).toContainText("hanya bisa dibaca");
  expect(q<{ name: string }[]>(`select name from store where id = ${storeId}`)[0]!.name).toBe(`Toko ${slug}`);

  // The billing page stays usable and tells the truth: status, deadline, and Pay.
  await page.goto("/seller/billing");
  await expect(page.getByTestId("billing-state")).toHaveText("Langganan habis");
  await expect(page.getByTestId("billing-readonly-note")).toContainText("tetap berjalan");
  await page.getByRole("button", { name: "Buat tagihan" }).click();
  await page.getByRole("button", { name: "Bayar sekarang" }).click();
  await page.waitForURL(/\/seller\/billing\/invoices\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("invoice-status")).toHaveText("Menunggu pembayaran");
  await evidence(page, info, "t50-readonly-pay");

  // Buyer-facing and data surfaces are untouched by a billing-only restriction.
  expect((await request.get(`/s/${slug}`)).status()).toBe(200);
  await page.goto("/seller/privacy");
  await expect(page.getByRole("heading", { name: /Data pembeli/ })).toBeVisible();
  await page.goto("/seller/products");
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();
  expect(count(`select count(*) as n from store where id = ${storeId} and status = 'active' and suspended_at is null`)).toBe(1); // billing never sets the operator timestamp

  // D-49: every Seller Admin screen still opens (the owner-only reads behind a write capability used to throw billing_read_only
  // and show the error boundary on payments, channels, members, marketing and the shipping account).
  for (const path of SELLER_SCREENS) {
    expect((await page.goto(path))?.status(), path).toBe(200); // a 404 or an error page would not be 200
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
    await expect(page.getByText("Halaman ini sedang tidak bisa ditampilkan"), path).toHaveCount(0);
  }
  // A pickup-area search is refused with the billing reason on the page itself, not an error page (T-164: only a store with a courier account
  // has the search; this one is put on the platform account, the pre-0027 model).
  q(`update store set legacy_platform_shipping = true where id = ${storeId}`);
  await page.goto("/seller/shipping?q=jakarta");
  await expect(page.locator("#q-error")).toContainText("hanya bisa dibaca");
  await expect(page.getByText("Halaman ini sedang tidak bisa ditampilkan")).toHaveCount(0);

  // Taking access away still works while read-only: a pending invitation is revoked through the real form action.
  const invitee = `calon-${slug}@y.test`;
  q(`insert into store_invitation (store_id, email, role, token_hash, invited_by, expires_at)
     select ${storeId}, '${invitee}', 'staff', 'e2e-${slug}', user_id, now() + interval '7 days' from membership where store_id = ${storeId} and role = 'owner'`);
  await page.goto("/seller/members");
  await page.getByRole("button", { name: `Batalkan undangan ${invitee}` }).click();
  await expect(page.getByRole("button", { name: `Batalkan undangan ${invitee}` })).toHaveCount(0);
  expect(count(`select count(*) as n from store_invitation where store_id = ${storeId} and email = '${invitee}' and revoked_at is not null`)).toBe(1);
  await evidence(page, info, "t50-readonly-revoke");
});

/**
 * Every static Seller Admin route, read from the page files so a new screen is covered without editing this list. Dynamic ones need a row id;
 * the gateway's transaction list is a 404 for a store that never used the gateway (D-79).
 */
const SELLER_ROOT = resolve(process.cwd(), "src/app/(seller)/seller");
const SELLER_SCREENS = readdirSync(SELLER_ROOT, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)page\.tsx$/.test(file) && !file.includes("["))
  .map((file) => `/seller/${file}`.replace(/\/page\.tsx$/, ""))
  .filter((route) => route !== "/seller/payments/transactions")
  .sort();

test("store A cannot open store B's invoice (not found)", async ({ page }, info) => {
  const slug = `iso-${unique(info)}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  const { id: invoiceId, number } = runDb<{ id: string; number: string }>(`
    const { ensureSubscriptionInvoice } = await import("./src/billing/invoices.ts");
    const r = await ensureSubscriptionInvoice(db, { storeId: ${storeId}, source: "operator", actor: "e2e", periodIndex: 0 });
    return { id: r.invoice.id, number: r.invoice.number };
  `);
  await login(page, "owner-b@bukalaris.local", "/seller");
  const res = await page.goto(`/seller/billing/invoices/${invoiceId}`);
  expect(res?.status()).toBe(404);
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(page.getByText(invoiceId)).toHaveCount(0);
  await page.goto("/seller/billing");
  await expect(page.getByText(number)).toHaveCount(0); // B's own history does not list A's invoice
});

test("Owner console: manual create returns the seller's invoice (never a duplicate), PPN is on with its switch at hand, a viewer cannot change anything", async ({ page }, info) => {
  const tag = unique(info);
  const slug = `own-${tag}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  const manager = `bill-mgr-${tag}@bukalaris.local`;
  const viewer = `bill-view-${tag}@bukalaris.local`;
  seedOperator(manager, ["dashboard.read", "billing.read", "billing.manage", "tax.manage", "tenants.read"]);
  seedOperator(viewer, ["dashboard.read", "billing.read"]);
  // The seller's invoice exists first (the creator the seller Pay path uses).
  const first = runDb<{ id: string }>(`
    const { ensureSubscriptionInvoice } = await import("./src/billing/invoices.ts");
    return (await ensureSubscriptionInvoice(db, { storeId: ${storeId}, source: "seller", actor: "e2e", periodIndex: 0 })).invoice;
  `);

  await login(page, manager, "/admin");
  await page.goto("/admin/billing?tab=paket");
  await expect(page.getByRole("heading", { name: "Langganan dan tagihan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("billing-plan")).toContainText(/1 bulan: Rp\s125\.000/);
  await expect(page.getByTestId("plan-prices")).toContainText(/1 tahun: Rp\s1\.250\.000/);
  await expect(page.getByTestId("billing-ppn-state")).toHaveText("Menyala");
  await expect(page.getByTestId("billing-ppn-pkp")).toContainText("hanya boleh dipungut oleh PKP");
  await expect(page.getByTestId("billing-account")).toContainText("Belum diisi");
  await page.goto(`/admin/billing?after=${storeId - 1}`); // an address from before the tabs opens the store list
  await page.getByLabel("Cari toko").fill(slug);
  await page.getByLabel("Cari toko").press("Enter");
  await expect(page.getByTestId("billing-store-row")).toHaveCount(1);
  await expect(page.getByTestId("billing-store-row")).toContainText(`Toko ${slug}`);
  await evidence(page, info, "t50-admin-billing");

  await page.getByRole("link", { name: "Buat tagihan" }).click();
  const make = page.getByRole("dialog", { name: "Buat tagihan manual" });
  await make.getByLabel("Cari toko").fill(slug);
  await make.getByLabel("Cari toko").press("Enter");
  await make.getByRole("link", { name: `Toko ${slug}` }).click();
  const taken = make.getByTestId("period-taken").getByRole("link", { name: /Sudah ada tagihan 1 bulan/ });
  await expect(taken).toHaveAttribute("href", `/admin/billing/invoices/${first.id}`);
  expect(count(`select count(*) as n from subscription_invoice where store_id = ${storeId}`)).toBe(1);

  await taken.click();
  await expect(page.getByTestId("admin-invoice-coverage")).toHaveText("Belum diberikan");
  await expect(page.getByRole("heading", { name: "Catat pembayaran transfer" })).toBeVisible();
  await evidence(page, info, "t50-admin-invoice");

  // D-53 review: ?requested= and ?invoice= are echoed only in the shape the actions write (a numeric approval id, a UUID); a crafted text shows nothing.
  const crafted = "Akun Anda diblokir. Hubungi 0812-0000-0000.";
  await page.goto(`/admin/billing/invoices/${first.id}?requested=${encodeURIComponent(crafted)}`);
  await expect(page.getByTestId("admin-invoice-coverage")).toHaveText("Belum diberikan");
  await expect(page.getByText(crafted)).toHaveCount(0);
  await page.goto(`/admin/billing?requested=${encodeURIComponent(crafted)}&invoice=${encodeURIComponent(crafted)}&created=1`);
  await expect(page.getByRole("heading", { name: "Langganan dan tagihan", level: 1 })).toBeVisible();
  await expect(page.getByTestId("billing-created")).toHaveCount(0);
  await expect(page.getByText(crafted)).toHaveCount(0);

  // PPN is on (T-197); the switch asks for a reason and the tick. Its refusals and both ways are proven in t50-console.test.ts: the switch is platform-wide.
  await page.goto("/admin/billing?tab=paket");
  await page.getByRole("link", { name: "Ubah PPN" }).click();
  await expect(page.getByLabel(/Saya paham/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Matikan PPN" })).toBeVisible();

  // A viewer sees the page but none of the change forms, and the server refuses a forged call (the gate names the missing capability).
  await page.context().clearCookies();
  await login(page, viewer, "/admin");
  await page.goto("/admin/billing");
  await expect(page.getByRole("heading", { name: "Langganan dan tagihan", level: 1 })).toBeVisible();
  // The forms live in side panels: no way to open one, and no form when the address asks for it.
  for (const [panel, button] of [["tagihan", "Buat tagihan"], ["ppn", /Nyalakan PPN|Matikan PPN/]] as const) {
    await page.goto(`/admin/billing?tab=paket&panel=${panel}`);
    await expect(page.getByTestId("billing-plan")).toBeVisible();
    await expect(page.getByRole("link", { name: /^(Buat tagihan|Beri masa gratis|Ubah harga|Ubah hari|Ubah PPN|Atur penjadwal)$/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: button })).toHaveCount(0);
  }
  await page.goto(`/admin/billing/invoices/${first.id}`);
  await expect(page.getByRole("button", { name: "Batalkan" })).toHaveCount(0);
  await evidence(page, info, "t50-admin-viewer");
});

test("T-195: a bank transfer is asked for, approved by another person who sees the amount and the period, and makes the store active", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const tag = unique(info);
  const slug = `trf-${tag}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  endTrial(storeId, 1);
  const invoice = runDb<{ id: string }>(`
    const { ensureSubscriptionInvoice } = await import("./src/billing/invoices.ts");
    return (await ensureSubscriptionInvoice(db, { storeId: ${storeId}, source: "operator", actor: "e2e" })).invoice;
  `);
  const [asker, approver] = [`trf-ask-${tag}@bukalaris.local`, `trf-ok-${tag}@bukalaris.local`];
  for (const who of [asker, approver]) seedOperator(who, ["dashboard.read", "billing.read", "billing.manage", "tax.manage"]);

  await login(page, asker, "/admin");
  await page.goto(`/admin/billing/invoices/${invoice.id}`);
  const ask = page.getByRole("form", { name: "Ajukan pelunasan transfer" });
  await ask.getByLabel("Nomor referensi transfer dari bank").fill(`BCA ref ${tag}`);
  await ask.getByLabel("Tanggal transfer").fill("2026-10-28");
  await ask.getByLabel("Alasan").fill("Penjual membayar lewat transfer");
  await evidence(page, info, "t195-transfer-ask");
  await ask.getByRole("button", { name: "Ajukan pelunasan" }).click();
  const step = page.getByTestId("approval-step");
  await expect(step).toContainText("Menunggu orang kedua");
  await expect(step).toContainText(/Rp\s?138\.750/);
  await expect(step).toContainText("28 Okt 2026");
  await expect(step.getByRole("button", { name: "Tandai lunas" })).toHaveCount(0);
  const approval = /#(\d+)/.exec(await step.innerText())![1]!;

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const second = await ctx.newPage();
  await login(second, approver, "/admin");
  await second.goto("/admin/approvals");
  const request = second.getByTestId(`approval-${approval}`);
  await expect(request).toContainText("pelunasan lewat transfer yang menambah masa aktif");
  const facts = request.getByTestId("approval-facts");
  await expect(facts).toContainText(/Rp\s?138\.750/);
  await expect(facts).toContainText("Masa aktif sampai sebelum");
  await expect(facts).toContainText("28 Okt 2026");
  await evidence(second, info, "t195-transfer-approve");
  await request.getByLabel("Alasan keputusan").fill("Cocok dengan mutasi bank");
  await request.getByRole("button", { name: "Setujui" }).click();
  await expect(second.getByRole("status")).toContainText("Keputusan tersimpan");
  await ctx.close();

  await page.goto(`/admin/billing/invoices/${invoice.id}`);
  await step.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(page.getByTestId("admin-invoice-coverage")).toContainText("Diberikan");
  await expect(page.getByTestId("admin-invoice-source")).toContainText("Transfer bank");
  await expect(page.getByTestId("admin-invoice-source")).toContainText(`BCA ref ${tag}`);
  await evidence(page, info, "t195-transfer-paid");

  await page.context().clearCookies();
  await loginOwner(page, email);
  await expect(page.getByTestId("billing-state")).toHaveText("Aktif");
  await expect(page.getByTestId("billing-banner")).toHaveCount(0);
  await page.goto(`/seller/billing/invoices/${invoice.id}`);
  await expect(page.getByTestId("invoice-status")).toHaveText("Lunas");
  await expect(page.getByTestId("invoice-source")).toHaveText("Transfer bank, dicatat tim Bukalaris");
  await evidence(page, info, "t195-seller-invoice");

  // T-203: the same invoice on one sheet to print. The amounts are the stored ones, nothing asks for a payment any more, and on paper the console is gone.
  await page.getByRole("link", { name: "Cetak tagihan" }).click();
  const sheet = page.getByTestId("invoice-sheet");
  await expect(sheet).toContainText("CV Teknologi Memakmurkan Negeri");
  await expect(sheet).toContainText(`Toko ${slug}`);
  await expect(page.getByTestId("invoice-sheet-status")).toHaveText("Lunas");
  await expect(page.getByTestId("invoice-sheet-total")).toHaveText(/^Rp\s?138\.750$/);
  await expect(sheet).toContainText("bukan faktur pajak");
  await expect(page.getByTestId("invoice-sheet-transfer")).toHaveCount(0);
  await evidence(page, info, "t203-invoice-sheet");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Cetak" })).toBeHidden();
  await expect(sheet).toBeVisible();
  await evidence(page, info, "t203-invoice-print");
  await page.emulateMedia({ media: null });

  // T-202: the seller gives its tax data. A session that changed meanwhile is refused in the panel, with what was typed still there.
  const nik = "3171234567890123";
  await page.goto("/seller/billing?panel=pajak");
  const tax = page.getByRole("form", { name: "Data pajak" });
  await tax.getByLabel("NIK atau NPWP (16 digit)").fill(nik);
  await tax.getByLabel("Nama terdaftar").fill("Pembeli Contoh");
  await tax.getByLabel("Alamat terdaftar").fill("Jalan Contoh Nomor 1, Kota Contoh");
  await tax.locator("input[name=_csrf]").evaluate((el: HTMLInputElement) => { el.dataset.good = el.value; el.value = "stale"; });
  await tax.getByRole("button", { name: "Simpan data pajak" }).click();
  await expect(tax.getByRole("alert")).toContainText("Sesi formulir berubah");
  await expect(tax.getByLabel("NIK atau NPWP (16 digit)")).toHaveValue(nik);
  await expect(tax.getByLabel("Alamat terdaftar")).toHaveValue("Jalan Contoh Nomor 1, Kota Contoh");
  await tax.locator("input[name=_csrf]").evaluate((el: HTMLInputElement) => { el.value = el.dataset.good!; });
  await tax.getByRole("button", { name: "Simpan data pajak" }).click();
  await expect(page.getByTestId("tax-data-last4")).toHaveText("Berakhir 0123");
  expect(await page.content()).not.toContain(nik);

  // The operator downloads the list with the full data, then records the faktur; the seller sees its number.
  const desk = await browser.newContext({ baseURL: info.project.use.baseURL });
  const op = await desk.newPage();
  await login(op, asker, "/admin");
  await op.goto("/admin/billing/faktur?panel=unduh");
  const list = op.getByRole("form", { name: "Unduh daftar faktur" });
  await list.getByLabel("Uang masuk dari").fill("2026-10-28");
  await list.getByLabel("Alasan").fill("Membuat faktur bulan ini");
  const file = op.waitForEvent("download");
  await list.getByRole("button", { name: "Unduh CSV" }).click();
  const csv = readFileSync(await (await file).path(), "utf8");
  expect(csv).toContain(`"'${nik}","Pembeli Contoh"`);
  await expect(list.getByRole("status")).toContainText("tagihan terunduh");
  let files = 0;
  op.on("download", () => files++);
  await list.getByLabel("Uang masuk dari").fill("2025-01-01");
  await list.getByLabel("Sampai").fill("2025-01-02");
  await list.getByRole("button", { name: "Unduh CSV" }).click();
  await expect(list.getByRole("status")).toContainText("Tidak ada tagihan yang butuh faktur");
  expect(files).toBe(0);

  // Without JavaScript the same form is a plain one: a refusal comes back as the page, not as JSON.
  const plain = await browser.newContext({ baseURL: info.project.use.baseURL, javaScriptEnabled: false, storageState: await desk.storageState() });
  const bare = await plain.newPage();
  await bare.goto("/admin/billing/faktur?panel=unduh");
  await bare.getByLabel("Uang masuk dari").fill("2026-12-20");
  await bare.getByLabel("Sampai").fill("2026-12-01");
  await bare.getByLabel("Alasan").fill("Rentang yang terbalik");
  await bare.getByRole("button", { name: "Unduh CSV" }).press("Enter");
  await expect(bare).toHaveURL(/\/admin\/billing\/faktur\?panel=unduh/);
  await expect(bare.getByRole("alert")).toContainText("Tanggal akhir harus sama dengan atau setelah tanggal awal");
  await plain.close();

  await op.goto(`/admin/billing/invoices/${invoice.id}`);
  const record = op.getByRole("form", { name: "Catat faktur pajak" });
  const number = `04${String(Date.now()).padStart(15, "0")}`;
  await record.getByLabel("Nomor faktur dari Coretax (17 digit)").fill(number);
  await record.getByLabel("Tanggal faktur").fill(new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10));
  await record.getByRole("button", { name: "Catat faktur" }).click();
  await expect(op.getByTestId("faktur-number")).toHaveText(number);
  await evidence(op, info, "t202-faktur-recorded");
  await desk.close();
  await page.goto(`/seller/billing/invoices/${invoice.id}`);
  await expect(page.locator("main")).toContainText(number);
});

test("invoice CSV export (SC-31, HTTP-29): the own store's invoices with the figures of the invoice page, never another store's, a refused range back on the form, audited", async ({ page, request }, info) => {
  const slug = `csv-${unique(info)}`;
  const email = `${slug}@bukalaris.local`;
  const storeId = seedStore(slug, email);
  const otherId = seedStore(`${slug}-b`, `${slug}-b@bukalaris.local`);
  const invoiceOf = (id: number) =>
    runDb<{ number: string; periodStart: string; periodEnd: string; totalIdr: number }>(`
      const { ensureSubscriptionInvoice } = await import("./src/billing/invoices.ts");
      return (await ensureSubscriptionInvoice(db, { storeId: ${id}, source: "seller", actor: "e2e", periodIndex: 0 })).invoice;
    `);
  const mine = invoiceOf(storeId);
  const theirs = invoiceOf(otherId);
  await loginOwner(page, email);
  await page.getByRole("link", { name: "Unduh CSV" }).click();
  await expect(page.getByRole("heading", { name: "Unduh tagihan langganan", level: 1 })).toBeVisible();
  await evidence(page, info, "t71-export-form");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^invoice-langganan-${slug}-\\d{4}-01-01-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
  const file = readFileSync(await download.path(), "utf8");
  expect(file.startsWith("\uFEFF")).toBe(true); // UTF-8 byte order mark for Excel
  const lines = file.slice(1).trimEnd().split("\r\n");
  expect(lines[0]).toBe('"nomor_tagihan","jenis","status","periode_mulai","periode_sampai","lama_bulan","harga","dpp_nilai_lain","tarif_persen","ppn","total","dibuat","jatuh_tempo","dibayar","cara_bayar","dibatalkan","alasan_batal"');
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(`"${mine.number}","Langganan","Menunggu pembayaran","${mine.periodStart}","${new Date(Date.parse(mine.periodEnd) - 86_400_000).toISOString().slice(0, 10)}"`);
  expect(lines[1]).toContain(`"${mine.totalIdr}"`);
  expect(lines.join("\n")).not.toContain(theirs.number);

  // A reversed range is refused by the server (the browser cannot check two fields): back on the form, the reason shown, the dates kept.
  await page.getByLabel("Dari tanggal").fill("2026-05-01");
  await page.getByLabel("Sampai tanggal").fill("2026-04-30");
  await page.getByRole("button", { name: "Unduh CSV" }).click();
  await expect(page.getByRole("alert")).toContainText("Tanggal akhir harus sama dengan atau setelah tanggal awal.");
  await expect(page.getByLabel("Dari tanggal")).toHaveValue("2026-05-01");
  await evidence(page, info, "t71-export-refused");

  const res = await page.request.get("/seller/billing/invoices/export?from=2026-01-01&to=2026-01-31");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  expect(res.headers()["cache-control"]).toBe("no-store");
  // Only the seller's own request runs the export: a HEAD (link checker, download manager) and a navigation from another site get no file and no
  // audit row; without a session the route sends the browser to sign in.
  const url = "/seller/billing/invoices/export?from=2026-01-01&to=2026-01-31";
  expect((await page.request.head(url)).status()).toBe(405);
  const crossSite = await page.request.get(url, { headers: { "sec-fetch-site": "cross-site" }, maxRedirects: 0 });
  expect(crossSite.status()).toBe(307);
  expect(crossSite.headers()["location"]).toBe("/seller/billing/export?from=2026-01-01&to=2026-01-31");
  const anonymous = await request.get(url, { maxRedirects: 0 });
  expect(anonymous.status()).toBe(307);
  expect(anonymous.headers()["location"]).toMatch(/^\/login\b/);
  expect(count(`select count(*) as n from audit_log where store_id = ${storeId} and action = 'billing.invoices.export' and access_level = 'export'`)).toBe(2);
  expect(count(`select count(*) as n from audit_log where store_id = ${otherId} and action = 'billing.invoices.export'`)).toBe(0);
});
