import { expect, type Browser } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { chooseFilter, DEV_PASSWORD, evidence, inFilters, login, test, testPhone } from "./helpers";

// Owner console, second wave (C15 to C21, C23). Fixtures are seeded and facts read through the platform and superuser URLs of the disposable
// e2e database, never through the application under test.
const DB_CWD = resolve(process.cwd(), "../../packages/db");
function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { registerAffiliate } from "./src/affiliate/accounts.ts";
    import { ensureSubscriptionInvoice } from "./src/billing/invoices.ts";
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
const person = (email: string) => `
  const id = randomUUID();
  await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
  await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(${JSON.stringify(DEV_PASSWORD)}) });`;
function seedStaff(email: string, caps: string[]) {
  runDb(`${person(email)}
    await db.insert(platformOperator).values({ userId: id });
    await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture w2" });`);
}
/** A new store that is not set up yet. */
const seedStore = (slug: string, name: string) =>
  runDb<number>(`${person(`${slug}@bukalaris.local`)}
    const op = await operatorScope(db, (await admin.$client.unsafe("select id from \\"user\\" where email = 'admin@bukalaris.local'"))[0].id);
    return await createStore(op, { slug: ${JSON.stringify(slug)}, name: ${JSON.stringify(name)}, ownerUserId: id });`);
const unique = (info: { project: { name: string } }) => `${info.project.name === "mobile-320" ? "m" : "d"}${Date.now().toString(36)}`;

// The hourly cron would create the period-0 invoice of a fresh store at any moment; the tests below create their own.
test.beforeAll(() => { q(`update billing_control set jobs_frozen = true`); });
test.afterAll(() => { q(`update billing_control set jobs_frozen = false`); });

test("a store's invoice is found by clicks, and its page says what is open", async ({ page }, info) => {
  const u = unique(info);
  const [slug, name] = [`w2-${u}`, `Toko W2 ${u}`];
  const id = seedStore(slug, name);
  const number = runDb<string>(`return (await ensureSubscriptionInvoice(db, { storeId: ${id}, source: "operator", actor: "e2e", periodIndex: 0 })).invoice.number;`);
  await login(page, "admin@bukalaris.local", "/admin");

  await page.goto("/admin/stores");
  await page.getByLabel("Cari toko").fill(slug);
  const row = page.getByRole("row").filter({ hasText: `/${slug}` });
  await expect(row.getByTestId("store-subscription")).toContainText("Masa coba");
  await expect(row.getByTestId("store-orders")).toContainText("0");
  await expect(row).toContainText("Belum pernah");
  await evidence(page, info, "w2-owner-stores");
  await row.getByRole("link", { name }).click();

  const panel = page.getByTestId("store-readiness");
  await expect(panel).toContainText("Masa coba");
  await expect(panel.getByTestId("step-terms")).toContainText("Setujui syarat penjual: belum");
  await expect(panel).toContainText("Belum pernah");
  await evidence(page, info, "w2-owner-store-readiness");

  await panel.getByRole("link", { name: "Lihat tagihan" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/billing\\?store=${id}#tagihan$`));
  const bill = page.getByTestId("invoice-row");
  await expect(bill).toHaveCount(1);
  await expect(bill).toContainText(number);
  await chooseFilter(page, "Status", "Dibayar");
  await expect(page.getByText("Tidak ada tagihan yang cocok")).toBeVisible();
  await chooseFilter(page, "Status", "Menunggu");
  await expect(bill).toHaveCount(1);
  await evidence(page, info, "w2-owner-invoices");
  await bill.getByRole("link", { name: number }).click();
  await expect(page).toHaveURL(/\/admin\/billing\/invoices\/[0-9a-f-]{36}(\?back=|$)/);
});

test("a free period is asked for, approved by another person and run without typing a number", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const u = unique(info);
  const id = seedStore(`w2g-${u}`, `Toko Gratis ${u}`);
  const approverEmail = `w2-approver-${u}@bukalaris.local`;
  seedStaff(approverEmail, ["dashboard.read", "billing.manage", "billing.read"]);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto(`/admin/stores/${id}`);
  const comp = page.getByTestId("store-comp");
  await comp.getByRole("link", { name: "Beri masa gratis" }).click();
  const ask = page.getByRole("form", { name: "Ajukan masa gratis" });
  await expect(ask).toContainText(/\d{4} sampai \d/);
  await evidence(page, info, "w2-owner-comp-ask");
  await ask.getByLabel("Alasan masa gratis").fill("Kompensasi gangguan layanan");
  await ask.getByRole("button", { name: "Ajukan masa gratis" }).click();
  await expect(comp).toContainText("Menunggu orang kedua");
  await expect(comp.getByRole("button", { name: "Jalankan masa gratis" })).toHaveCount(0);
  const approval = /#(\d+)/.exec(await comp.innerText())![1]!;

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const second = await ctx.newPage();
  await login(second, approverEmail, "/admin");
  await second.goto("/admin/approvals");
  const request = second.getByTestId(`approval-${approval}`);
  await request.getByLabel("Alasan keputusan").fill("Disepakati bersama");
  await request.getByRole("button", { name: "Setujui" }).click();
  await expect(second.getByRole("status")).toContainText("Keputusan tersimpan");
  await ctx.close();

  await page.goto(`/admin/stores/${id}`);
  await expect(comp).toContainText("Siap dijalankan");
  await expect(comp).toContainText("Kompensasi gangguan layanan");
  await comp.getByRole("button", { name: "Jalankan masa gratis" }).click();
  await expect(page.getByRole("status")).toContainText("Masa gratis berjalan.");
  await expect(page.getByTestId("store-readiness")).toContainText("Berlangganan");
  expect(q<{ kind: string; status: string }[]>(`select kind, status from subscription_invoice where store_id = ${id}`)).toEqual([{ kind: "comp", status: "paid" }]);
});

test("an ad signal that failed is on top, and a simulated one is never shown as sent", async ({ page }, info) => {
  const u = unique(info);
  const [bad, ok] = [seedStore(`w2s-${u}`, `Toko Gagal ${u}`), seedStore(`w2t-${u}`, `Toko Simulasi ${u}`)];
  q(`insert into signal_event (store_id, provider, event_id, event_name, status, payload) select ${bad}, 'meta', 'w2-' || g, 'ViewContent', 'failed', '{}'::jsonb from generate_series(1, 999) g`);
  q(`insert into signal_event (store_id, provider, event_id, event_name, status, payload) values (${ok}, 'meta', 'w2-sim', 'ViewContent', 'simulated', '{}'::jsonb)`);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/ops#signals");
  const rows = page.getByTestId("signal-row");
  await expect(rows.first()).toContainText(/999/);
  await expect(rows.filter({ hasText: `Toko Simulasi ${u}` })).toContainText("Belum pernah");
  await evidence(page, info, "w2-owner-signals");
  q(`delete from signal_event where store_id in (${bad}, ${ok})`);
});

test("an affiliate is found by id over all accounts, and a contact never enters an address", async ({ page }, info) => {
  const u = unique(info);
  const id = runDb<number>(`
    const id = randomUUID();
    await db.insert(user).values({ id, email: ${JSON.stringify(`w2-aff-${u}@bukalaris.local`)}, name: "Sari Melati", emailVerified: true });
    return await registerAffiliate(db, { userId: id, displayName: "Sari Melati", phone: ${JSON.stringify(testPhone())} });`);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/affiliates");
  await page.getByLabel("Cari akun afiliator").fill(String(id));
  await expect(page).toHaveURL(new RegExp(`q=${id}`));
  await expect(page.getByTestId(`afiliasi-${id}`)).toContainText("S*** M***");
  // Typed with pauses longer than the search delay, then submitted: no request carries any part of it.
  const sent: string[] = [];
  page.on("request", (r) => { sent.push(r.url()); });
  const box = page.getByLabel("Cari akun afiliator");
  for (const steps of [["0812", "0812 3456", "0812 3456 7890"], ["+62 812", "+62 812 3456"], ["6281234", "628123456789"], ["w2@contoh", "w2@contoh.id"]]) {
    for (const text of steps) {
      await box.fill(text);
      await expect(page.getByRole("status")).toContainText("Cari akun");
      await page.waitForTimeout(500);
    }
    await box.press("Enter");
  }
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(new RegExp(`/admin/affiliates\\?q=${id}$`));
  expect(sent.filter((url) => /[?&]q=(?!\d{1,6}(&|$))/.test(url))).toEqual([]);
  await evidence(page, info, "w2-owner-affiliate-contact");
  // Without the toolbar's help (an address typed by hand) the server drops it.
  await page.goto(`/admin/affiliates?q=${encodeURIComponent(`w2-aff-${u}@bukalaris.local`)}`);
  await expect(page).toHaveURL(/\/admin\/affiliates\?contact=1$/);
  await expect(page.getByRole("status")).toContainText("Cari akun");
});

test("without JavaScript a contact is not submitted from the affiliate search", async ({ page, browser }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, javaScriptEnabled: false, storageState: await page.context().storageState() });
  const plain = await ctx.newPage();
  const sent: string[] = [];
  plain.on("request", (r) => { sent.push(r.url()); });
  await plain.goto("/admin/affiliates?contact=1");
  const box = plain.getByLabel("Cari akun afiliator");
  for (const text of ["sari@contoh.id", "0812 3456"]) {
    await box.fill(text);
    await box.press("Enter");
    await plain.waitForTimeout(500);
  }
  expect(sent.filter((url) => url.includes("q="))).toEqual([]);
  await box.fill("TOKO1");
  await box.press("Enter");
  await expect(plain).toHaveURL(/q=TOKO1/);
  await ctx.close();
});

test("the overview shows the orders of all stores as the sellers' money and leads to the stores", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin");
  const card = page.getByTestId("card-orders");
  await expect(card.getByTestId("orders-value")).toContainText("uang penjual, bukan pendapatan Bukalaris");
  await expect(page.getByTestId("card-subscriptions")).toBeVisible();
  await expect(page.getByTestId("invoices-received")).toContainText(/tagihan.*Rp/);
  await expect(page.getByTestId("invoices-pending").getByRole("link")).toHaveAttribute("href", "/admin/billing?status=pending");
  await expect(page.getByTestId("card-new-stores")).toBeVisible();
  await evidence(page, info, "w2-owner-home");
  await card.getByRole("link", { name: "30 hari" }).click();
  await expect(page).toHaveURL(/\/admin\?days=30$/);
  await page.goto("/admin/stores?sort=orders");
  await inFilters(page, () => expect(page.getByRole("button", { name: "Urutkan: Pesanan terbanyak" })).toBeVisible());
});

test("T-192: a refused form keeps its text, Back and next stay in the filtered list, several risk flags take one reason, records are found by number", async ({ page }, info) => {
  const u = unique(info);
  const [a, b] = [seedStore(`r1-${u}`, `Risiko satu ${u}`), seedStore(`r2-${u}`, `Risiko dua ${u}`)];
  const number = runDb<string>(`return (await ensureSubscriptionInvoice(db, { storeId: ${a}, source: "operator", actor: "e2e", periodIndex: 0 })).invoice.number;`);
  q(`do $$ begin
    alter table store_subscription disable trigger store_subscription_guard;
    update store_subscription set status = 'past_due', past_due_at = now() - interval '2 days', grace_ends_at = now() + interval '5 days' where store_id in (${a}, ${b});
    alter table store_subscription enable trigger store_subscription_guard;
  end $$`);
  const admin = `(select id from "user" where email = 'admin@bukalaris.local')`;
  const cases = q<{ id: string; case_number: string }[]>(`insert into support_case (title, opened_by_user_id) select 'Kasus ${u} ' || n, ${admin} from generate_series(1, 2) n returning id, case_number`);
  await login(page, "admin@bukalaris.local", "/admin");

  // Search answers with the records themselves.
  const hits = async (text: string) => ((await (await page.request.get(`/admin/search?q=${encodeURIComponent(text)}`)).json()) as { hits: { kind: string; href: string }[] }).hits;
  expect(await hits(cases[0]!.case_number)).toContainEqual(expect.objectContaining({ kind: "case", href: `/admin/cases/${cases[0]!.id}` }));
  expect(await hits(number)).toContainEqual(expect.objectContaining({ kind: "invoice" }));

  // Back and next keep the list.
  await page.goto(`/admin/cases?q=${u}`);
  await page.locator('main a[href*="/admin/cases/"][href*="back="]').first().click();
  await expect(page).toHaveURL(/\/admin\/cases\/\d+\?back=/);
  const first = new URL(page.url()).pathname;
  await page.getByRole("navigation", { name: "Sebelum dan sesudah" }).getByRole("link").first().click();
  await expect(page).toHaveURL((url) => url.pathname !== first && url.pathname.startsWith("/admin/cases/") && url.searchParams.has("back"));
  await page.getByRole("link", { name: "Semua kasus" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/cases\\?q=${u}$`));

  // One reason for both stores; a reason of spaces is refused by the server and stays.
  await page.goto(`/admin/risk?q=${u}`);
  for (const id of [a, b]) await page.getByTestId(`risk-${id}-subscription_past_due`).getByRole("checkbox").check();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Akui" }).click();
  const panel = page.getByRole("dialog", { name: "Akui 2 tanda" });
  await panel.getByLabel("Alasan").fill("      ");
  await panel.getByRole("button", { name: "Akui" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.getByLabel("Alasan")).toHaveValue("      ");
  await panel.getByLabel("Alasan").fill("sudah dihubungi semua");
  await evidence(page, info, "t192-owner-risk");
  await panel.getByRole("button", { name: "Akui" }).click();
  await expect(page.getByTestId(`risk-${a}-subscription_past_due`)).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  expect(Number(q<{ n: string }[]>(`select count(*) as n from audit_log where action = 'risk.ack' and subject_id in ('${a}', '${b}')`)[0]!.n)).toBe(2);
});

test("a store's page: name and address are corrected while it has no orders, the team keeps notes, and the mail counts are readable", async ({ page }, info) => {
  const u = unique(info);
  const slug = `t199-${u}`;
  const id = seedStore(slug, `Toko Salah ${u}`);
  q(`update store set whatsapp = '6281200001111', public_email = 'halo@toko.example' where id = ${id}`);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto(`/admin/stores/${id}`);
  const identity = page.getByTestId("store-identity");
  await expect(identity.getByRole("link", { name: "+6281200001111" })).toHaveAttribute("href", "https://wa.me/6281200001111");
  await expect(identity.getByRole("link", { name: "halo@toko.example" })).toBeVisible();

  await identity.getByRole("link", { name: "Ubah" }).click();
  const panel = page.getByRole("dialog", { name: "Ubah nama atau alamat toko" });
  await panel.getByLabel("Alamat toko").fill("admin");
  await panel.getByLabel("Alasan").fill("salah ketik waktu dibuat");
  await panel.getByRole("button", { name: "Simpan" }).click();
  await expect(panel.getByRole("alert")).toContainText("dicadangkan");
  await panel.getByLabel("Nama toko").fill(`Toko Benar ${u}`);
  await panel.getByLabel("Alamat toko").fill(`${slug}-baru`);
  await panel.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`Toko Benar ${u}`);
  await expect(identity).toContainText(`${slug}-baru`);
  expect((await page.request.get(`/s/${slug}`)).status()).toBe(404);

  const notes = page.getByTestId("store-notes");
  await notes.getByLabel("Tambah catatan").fill("Pemilik minta dihubungi di 081234567890");
  await notes.getByRole("button", { name: "Simpan catatan" }).click();
  await expect(notes).toContainText("Pemilik minta dihubungi di [digits]");
  await expect(notes.getByLabel("Tambah catatan")).toHaveValue("");
  await expect(page.getByTestId("subscription-history")).toContainText("Masa coba dimulai");
  await evidence(page, info, "t199-store");

  await page.goto("/admin/ops");
  await expect(page.locator("#mail")).toContainText("Email keluar");
});

test("the requester takes back an own approval request", async ({ page }, info) => {
  const u = unique(info);
  const email = `t199-asker-${u}@bukalaris.local`;
  seedStaff(email, ["payouts.process"]);
  const target = `p-${u}`;
  const id = runDb<number>(`
    const { requestApproval } = await import("./src/ops/capabilities-approvals.ts");
    const op = await operatorScope(db, (await admin.$client.unsafe("select id from \\"user\\" where email = '${email}'"))[0].id);
    return (await requestApproval(op, { actionKey: "payout.approve_transfer", targetKind: "payout", targetId: "${target}", payload: { amountIdr: 250000 }, reason: "pencairan e2e" })).id;`);
  await login(page, email, "/admin");
  await page.goto("/admin/approvals?tab=mine");
  const item = page.getByTestId(`approval-${id}`);
  await item.getByRole("button", { name: "Batalkan permintaan" }).click();
  const dialog = page.getByRole("alertdialog", { name: `Batalkan permintaan #${id}?` });
  await dialog.getByLabel("Alasan").fill("jumlahnya salah");
  await dialog.getByRole("button", { name: "Batalkan permintaan" }).click();
  await expect(page.getByRole("status")).toContainText("Permintaan dibatalkan");
  await expect(item.getByRole("button", { name: "Batalkan permintaan" })).toHaveCount(0);
  expect(q<{ status: string }[]>(`select status from approval_request where id = ${id}`)[0]!.status).toBe("cancelled");
});

/** A second person decides an open request in Persetujuan. */
async function approveAs(browser: Browser, baseURL: string | undefined, email: string, approval: string) {
  const ctx = await browser.newContext({ baseURL });
  const second = await ctx.newPage();
  await login(second, email, "/admin");
  await second.goto("/admin/approvals");
  const request = second.getByTestId(`approval-${approval}`);
  await request.getByLabel("Alasan keputusan").fill("Disepakati bersama");
  await request.getByRole("button", { name: "Setujui" }).click();
  await expect(second.getByRole("status")).toContainText("Keputusan tersimpan");
  await ctx.close();
}

test("T-198: a trial is made longer, the store becomes VIP with a second person, the seller sees it is free, and one person ends it", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const u = unique(info);
  const [slug, name] = [`w2v-${u}`, `Toko VIP ${u}`];
  const id = seedStore(slug, name);
  const approverEmail = `w2-vip-ok-${u}@bukalaris.local`;
  seedStaff(approverEmail, ["dashboard.read", "billing.manage", "billing.read"]);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto(`/admin/stores/${id}`);
  const vip = page.getByTestId("store-vip");

  // One person and a reason; the trial of 14 days becomes 24.
  await vip.getByRole("link", { name: "Perpanjang masa coba" }).click();
  const longer = page.getByRole("form", { name: "Perpanjang masa coba" });
  await longer.getByLabel("Tambahan hari").fill("10");
  await longer.getByLabel("Alasan").fill("Penjual minta waktu menata produk");
  await longer.getByRole("button", { name: "Perpanjang" }).click();
  await expect(page.getByRole("status")).toContainText("Masa coba ditambah 10 hari.");
  expect(q<{ days: number }[]>(`select round(extract(epoch from trial_ends_at - created_at) / 86400)::int as days from store_subscription where store_id = ${id}`)[0]!.days).toBe(24);

  // An unpaid invoice stands; asking for VIP says what happens to the time that is left.
  runDb(`await ensureSubscriptionInvoice(db, { storeId: ${id}, source: "operator", actor: "e2e", periodIndex: 0 });`);
  await page.goto(`/admin/stores/${id}`);
  await vip.getByRole("link", { name: "Jadikan VIP" }).click();
  const ask = page.getByRole("form", { name: "Ajukan VIP" });
  await expect(ask).toContainText("disimpan dan berjalan lagi setelah VIP selesai");
  await ask.getByLabel("Alasan").fill("Toko teman yang menguji Bukalaris");
  await evidence(page, info, "t198-vip-ask");
  await ask.getByRole("button", { name: "Ajukan VIP" }).click();
  const step = vip.getByTestId("approval-step");
  await expect(step).toContainText("Menunggu orang kedua");
  await expect(step).toContainText("Tanpa batas");
  await expect(step.getByRole("button", { name: "Jadikan VIP" })).toHaveCount(0);
  await approveAs(browser, info.project.use.baseURL, approverEmail, /#(\d+)/.exec(await step.innerText())![1]!);

  await page.goto(`/admin/stores/${id}`);
  await step.getByRole("button", { name: "Jadikan VIP" }).click();
  await expect(page.getByRole("status")).toContainText("Toko ini sekarang VIP.");
  await expect(vip).toContainText("Toko teman yang menguji Bukalaris");
  await expect(page.getByTestId("store-comp")).toHaveCount(0); // a VIP store is free already
  await page.goto(`/admin/billing?panel=comp&toko=${id}`);
  await expect(page.getByTestId("comp-vip")).toBeVisible();
  await page.goto(`/admin/stores/${id}`);
  await evidence(page, info, "t198-vip-store");
  expect(q<{ status: string; void_reason: string }[]>(`select status, void_reason from subscription_invoice where store_id = ${id}`)).toEqual([{ status: "void", void_reason: "vip" }]);

  await page.goto(`/admin/stores?q=${slug}&billing=vip`);
  await expect(page.getByRole("row").filter({ hasText: `/${slug}` }).getByTestId("store-subscription")).toContainText("VIP");

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: page.viewportSize() });
  const seller = await ctx.newPage();
  await login(seller, `${slug}@bukalaris.local`, "/seller");
  await seller.goto("/seller/billing");
  await expect(seller.getByTestId("billing-state")).toHaveText("VIP, gratis");
  await expect(seller.getByTestId("billing-summary")).toContainText("Tanpa batas waktu");
  await expect(seller.getByTestId("billing-terms")).toHaveCount(0); // nothing to choose or to pay
  await expect(seller.getByTestId("billing-pay")).toHaveCount(0);
  await expect(seller.getByText("Toko teman yang menguji Bukalaris")).toHaveCount(0); // the reason is the team's
  await evidence(seller, info, "t198-seller-vip");

  await page.goto(`/admin/stores/${id}`);
  await vip.getByRole("link", { name: "Akhiri VIP" }).click();
  const end = page.getByRole("form", { name: "Akhiri VIP" });
  await expect(end).toContainText("Masa VIP tidak ditagih.");
  await end.getByLabel("Alasan").fill("Uji coba selesai");
  await end.getByRole("button", { name: "Akhiri VIP" }).click();
  await expect(page.getByRole("status")).toContainText("VIP diakhiri.");

  await seller.goto("/seller/billing");
  await expect(seller.getByTestId("billing-state")).toHaveText("Aktif");
  await expect(seller.getByTestId("billing-after-vip")).toContainText("tidak ditagih");
  await expect(seller.getByTestId("billing-banner")).toHaveCount(0);
  await evidence(seller, info, "t198-seller-after-vip");
  await ctx.close();
});

test("T-198: a store is created with a VIP request, and a request without a reason creates nothing", async ({ page }, info) => {
  const u = unique(info);
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/stores/new");
  await page.getByLabel("Nama toko").fill(`Toko Baru VIP ${u}`);
  await page.getByLabel("Alamat link").fill(`w2n-${u}`);
  await page.getByLabel("Email pemilik").fill(`w2n-${u}@example.com`);
  await page.locator("summary", { hasText: "Toko VIP, gratis" }).click();
  const fields = page.getByTestId("new-store-vip");
  await fields.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Buat toko" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Alasan minimal 5 karakter.");
  expect(q(`select id from store where slug = 'w2n-${u}'`)).toEqual([]);
  await fields.getByLabel("Alasan").fill("Toko milik tim sendiri");
  await evidence(page, info, "t198-new-store-vip");
  await page.getByRole("button", { name: "Buat toko" }).click();
  await expect(page.getByTestId("store-vip").getByTestId("approval-step")).toContainText("Menunggu orang kedua");
});

test("T-197: the account sellers transfer to is set by two people, and the unpaid invoice then says where, how much and what to write", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const u = unique(info);
  const slug = `w2a-${u}`;
  seedStore(slug, `Toko Transfer ${u}`);
  const approverEmail = `w2-acc-ok-${u}@bukalaris.local`;
  seedStaff(approverEmail, ["dashboard.read", "billing.manage", "billing.read"]);
  try {
    await login(page, "admin@bukalaris.local", "/admin");
    await page.goto("/admin/billing?tab=paket");
    await expect(page.getByTestId("billing-account")).toContainText("Belum diisi");
    await page.getByRole("link", { name: "Isi rekening" }).click();
    const ask = page.getByRole("form", { name: "Ajukan rekening tujuan" });
    await ask.getByLabel("Bank").fill("Bank Contoh");
    await ask.getByLabel("Nomor rekening").fill("123 456 7890");
    await ask.getByLabel("Atas nama").fill("PT Contoh Fiktif");
    await ask.getByLabel("Alasan").fill("Rekening pertama");
    await ask.getByRole("button", { name: "Ajukan rekening" }).click();
    const step = page.getByTestId("approval-step");
    await expect(step).toContainText("1234567890");
    await expect(page.getByTestId("billing-account")).toContainText("Belum diisi"); // not on one person's word
    await approveAs(browser, info.project.use.baseURL, approverEmail, /#(\d+)/.exec(await step.innerText())![1]!);
    await page.goto("/admin/billing?tab=paket");
    await step.getByRole("button", { name: "Pakai rekening ini" }).click();
    await expect(page.getByTestId("billing-account")).toContainText("Bank Contoh 1234567890, atas nama PT Contoh Fiktif");
    await evidence(page, info, "t197-admin-plan");

    await page.context().clearCookies();
    await login(page, `${slug}@bukalaris.local`, "/seller");
    await page.goto("/seller/billing");
    await evidence(page, info, "t197-seller-terms");
    await page.getByTestId("term-12").click();
    await page.getByRole("button", { name: "Buat tagihan" }).click();
    const transfer = page.getByTestId("billing-transfer");
    await expect(transfer).toContainText("1234567890");
    await expect(transfer).toContainText(/Rp\s?1\.387\.500/);
    await expect(transfer).toContainText(/SUB-[0-9A-Z]{12}/);
    await expect(page.getByTestId("billing-team-note")).toHaveCount(0);
    await evidence(page, info, "t197-seller-transfer");
  } finally {
    q(`truncate billing_transfer_account`); // one setting for the whole platform: other specs expect it unset
  }
});
