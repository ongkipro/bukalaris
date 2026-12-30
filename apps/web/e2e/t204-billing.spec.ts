import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { DEV_PASSWORD, evidence, login, test } from "./helpers";

// T-204, subscription billing: the seller says a transfer was sent, the team answers and records it, and one recorded by mistake is taken back by two people.
// The rules themselves are proven in packages/db/test/t204-g-billing.test.ts. Fixtures go through the platform and superuser URLs of the disposable e2e database.
const DB_CWD = resolve(process.cwd(), "../../packages/db");
function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { ensureSubscriptionInvoice } from "./src/billing/invoices.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { createStore } from "./src/platform/platform.ts";
    import { operatorScope } from "./src/platform/scoped.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const person = async (email) => {
      const id = randomUUID();
      await db.insert(user).values({ id, email, name: email.split("@")[0], emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(${JSON.stringify(DEV_PASSWORD)}) });
      return id;
    };
    const out = await (async () => { ${body} })();
    await db.$client.end();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string) => runDb<T>(`return await admin.$client.unsafe(${JSON.stringify(statement)});`);
const unique = (info: TestInfo) => `${info.project.name === "mobile-320" ? "m" : "d"}${Date.now().toString(36)}`;
const wib = (daysAgo = 0) => new Date(Date.now() + 7 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** A store with an owner, its unpaid invoice, and two operators who may bill. */
function fixture(tag: string) {
  const [slug, asker, approver] = [`t204-${tag}`, `t204-ask-${tag}@bukalaris.local`, `t204-ok-${tag}@bukalaris.local`];
  const f = runDb<{ storeId: number; id: string; number: string }>(`
    const op = await operatorScope(db, (await admin.$client.unsafe("select id from \\"user\\" where email = 'admin@bukalaris.local'"))[0].id);
    const storeId = await createStore(op, { slug: "${slug}", name: "Toko ${tag}", ownerUserId: await person("${slug}@bukalaris.local") });
    for (const email of ["${asker}", "${approver}"]) {
      const userId = await person(email);
      await db.insert(platformOperator).values({ userId });
      await grantAsSystem(db, { userId, capabilities: ["dashboard.read", "billing.read", "billing.manage", "tenants.read"], source: "system_bootstrap", reason: "e2e fixture t204" });
    }
    const { invoice } = await ensureSubscriptionInvoice(db, { storeId, source: "operator", actor: "e2e", periodIndex: 0 });
    return { storeId, id: invoice.id, number: invoice.number };`);
  return { ...f, slug, owner: `${slug}@bukalaris.local`, asker, approver };
}
async function as(browser: Browser, info: TestInfo, email: string, next: "/admin" | "/seller"): Promise<Page> {
  const page = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await login(page, email, next);
  return page;
}
async function approve(page: Page, approval: string) {
  await page.goto("/admin/approvals");
  const request = page.getByTestId(`approval-${approval}`);
  await request.getByLabel("Alasan keputusan").fill("Cocok dengan mutasi bank");
  await request.getByRole("button", { name: "Setujui" }).click();
  await expect(page.getByRole("status")).toContainText("Keputusan tersimpan");
}
const requestIn = async (page: Page) => {
  const step = page.getByTestId("approval-step");
  await expect(step).toContainText("Menunggu orang kedua");
  return /#(\d+)/.exec(await step.innerText())![1]!;
};

// The hourly cron would bill the fresh store itself; the seller sees the form only once an account to transfer to is set.
test.beforeAll(() => {
  q(`update billing_control set jobs_frozen = true`);
  q(`insert into billing_transfer_account (bank, account_number, holder, reason, created_by) values ('Bank Contoh', '1234567890', 'PT Contoh Fiktif', 'e2e t204', 'e2e')`);
});
test.afterAll(() => {
  q(`update billing_control set jobs_frozen = false`);
  q(`truncate billing_transfer_account`);
});

test("T-204: a transfer the seller reports is answered, reported again, recorded, and taken back when it was a mistake", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const f = fixture(unique(info));
  const bill = `/admin/billing/invoices/${f.id}`;

  // The seller says it was sent; nothing is paid by that.
  await login(page, f.owner, "/seller");
  await page.goto("/seller/billing");
  await page.getByRole("link", { name: "Saya sudah transfer" }).click();
  const form = page.getByRole("form", { name: "Saya sudah transfer" });
  await form.getByLabel("Tanggal transfer").fill(wib(1));
  await form.getByLabel("Nama pengirim").fill("Pengirim Contoh");
  await evidence(page, info, "t204-seller-form");
  await form.getByRole("button", { name: "Kirim" }).click();
  const box = page.getByTestId("transfer-claim");
  await expect(box).toContainText("Sedang dicek tim");
  await expect(box).toContainText("Pengirim Contoh");
  await expect(page.getByTestId("terms-held")).toBeVisible();
  await expect(page.getByTestId("billing-transfer")).toHaveCount(0); // not "transfer now" while it is being looked for
  await evidence(page, info, "t204-seller-open");
  expect(q<{ status: string }[]>(`select status from subscription_invoice where id = '${f.id}'`)[0]!.status).toBe("pending");

  // The console: from the home tile to the list to the invoice.
  const op = await as(browser, info, f.asker, "/admin");
  await op.goto("/admin");
  await evidence(op, info, "t204-home");
  await op.getByTestId("card-claims").click();
  await expect(op).toHaveURL(/status=claimed/);
  const row = op.getByTestId("invoice-row").filter({ hasText: f.number });
  await expect(row.getByTestId("row-claimed")).toBeVisible();
  await evidence(op, info, "t204-claimed-list");
  await op.goto(bill);
  const claim = op.getByTestId("admin-claim");
  await expect(claim).toContainText("Pengirim Contoh");
  await expect(op.getByRole("button", { name: "Kirim pengingat" })).toHaveCount(0); // not while the seller says it was paid
  await evidence(op, info, "t204-invoice-claim");
  await claim.getByLabel("Kenapa belum bisa dicatat (dibaca penjual)").fill("Tidak ada di mutasi tanggal itu");
  await claim.getByRole("button", { name: "Belum bisa dicatat" }).click();
  await expect(op.getByRole("status").first()).toContainText("Jawaban disimpan");

  // A reminder by hand, once a day.
  await op.getByRole("button", { name: "Kirim pengingat" }).click();
  await expect(op.getByRole("status").first()).toContainText("Pengingat masuk antrean email");
  await op.getByRole("button", { name: "Kirim pengingat" }).click();
  await expect(op.locator("main").getByRole("alert").first()).toContainText("sudah dikirim hari ini");

  // The seller reads why, and sends it again without JavaScript.
  await page.goto("/seller/billing");
  await expect(page.getByTestId("billing-pay")).toContainText("Transfermu belum bisa dicatat. Catatan tim: Tidak ada di mutasi tanggal itu");
  await evidence(page, info, "t204-seller-not-found");
  const plain = await browser.newContext({ baseURL: info.project.use.baseURL, javaScriptEnabled: false, storageState: await page.context().storageState() });
  const bare = await plain.newPage();
  await bare.goto(`/seller/billing/invoices/${f.id}`);
  await bare.getByRole("link", { name: "Kirim ulang" }).press("Enter");
  await bare.getByLabel("Tanggal transfer").fill(wib());
  await bare.getByRole("button", { name: "Kirim", exact: true }).press("Enter");
  await expect(bare.getByTestId("transfer-claim")).toContainText("Sedang dicek tim");
  await plain.close();

  // Recorded by two people: the claim ends with it.
  await op.goto(bill);
  const ask = op.getByRole("form", { name: "Ajukan pelunasan transfer" });
  await expect(ask.getByLabel("Tanggal transfer")).toHaveValue(wib());
  await ask.getByLabel("Nomor referensi transfer dari bank").fill(`mutasi ${f.slug}`);
  await ask.getByLabel("Alasan").fill("Ada di mutasi bank");
  await ask.getByRole("button", { name: "Ajukan pelunasan" }).click();
  await expect(op.getByTestId("approval-step")).toContainText("Menunggu orang kedua"); // stored; leaving earlier can cut the request off
  await op.goto(bill);
  await expect(op.getByTestId("claim-asked")).toContainText("Menunggu orang kedua");
  await expect(claim.getByRole("button", { name: "Belum bisa dicatat" })).toHaveCount(0);
  await expect(op.getByTestId("admin-claims-earlier")).toContainText("Tidak ada di mutasi tanggal itu");
  const second = await as(browser, info, f.approver, "/admin");
  await approve(second, await requestIn(op));
  await op.goto(bill);
  await op.getByRole("button", { name: "Tandai lunas" }).click();
  await expect(op.getByTestId("admin-invoice-coverage")).toContainText("Diberikan");
  await expect(op.getByTestId("admin-claim")).toHaveCount(0);
  await page.goto("/seller/billing");
  await expect(page.getByTestId("billing-state")).toHaveText("Aktif");

  // It was another store's money: two people take it back.
  const fix = op.getByTestId("transfer-correction");
  await fix.getByLabel("Alasan koreksi").fill("Uangnya milik toko lain");
  await evidence(op, info, "t204-correction-ask");
  await fix.getByRole("button", { name: "Ajukan koreksi" }).click();
  await approve(second, await requestIn(op));
  await op.goto(bill);
  await fix.getByRole("button", { name: "Koreksi transfer" }).click();
  await expect(op.getByTestId("transfer-corrected")).toContainText("Uangnya milik toko lain");
  await evidence(op, info, "t204-corrected");
  await page.goto("/seller/billing");
  await expect(page.getByTestId("billing-state")).toHaveText("Masa coba");
  await page.goto(`/seller/billing/invoices/${f.id}`);
  await expect(page.locator("main")).not.toContainText(`mutasi ${f.slug}`);
  await evidence(page, info, "t204-seller-corrected");

  // The store's page tells the whole story, mails included.
  await op.goto(`/admin/stores/${f.storeId}`);
  const history = op.locator("section").filter({ has: op.getByRole("list", { name: "Riwayat langganan", exact: true }) }).last();
  for (const text of ["Penjual mengabari sudah transfer", "Transfer belum bisa dicatat", "Email: pengingat tagihan", "Transfer yang salah dicatat dikoreksi"]) await expect(history).toContainText(text);
  await evidence(op, info, "t204-history");
});
