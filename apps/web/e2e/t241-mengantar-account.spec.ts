import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { answerDialog, enrolTotpViaApi, evidence, login, seedFixtureStore, test, totp } from "./helpers";

// T-241 (ADR-0018) against the fake account port of the worker: two operators open the switch, the owner of a store asks for a Mengantar account and gets
// it connected, fetches its key again and disconnects; and the same form without JavaScript. Nothing leaves the process.

const DB_CWD = resolve(process.cwd(), "../../packages/db");
function dbNode<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { acceptSellerTerms } from "./src/platform/terms.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await Promise.all([db, admin, app].map((d) => d.$client.end()));
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string) => dbNode<T>(`return await admin.$client.unsafe(${JSON.stringify(statement)})`);
const setSwitch = (open: boolean, blocked = false) => q(`insert into provider_live_setting (provider, updated_by, account_requests_open, account_requests_blocked_at) values ('mengantar', 'e2e', ${open}, ${blocked ? "now()" : "null"})
  on conflict (provider) do update set account_requests_open = excluded.account_requests_open, account_requests_blocked_at = excluded.account_requests_blocked_at`);
const seedStaff = (email: string) => dbNode(`
  const id = randomUUID();
  await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
  await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
  await db.insert(platformOperator).values({ userId: id });
  await grantAsSystem(db, { userId: id, capabilities: ["dashboard.read", "shipping.manage", "providers.read", "providers.manage"], source: "system_bootstrap", reason: "e2e fixture t241" });
`);
/** A store whose owner accepted the terms. */
function shop(prefix: string) {
  const s = seedFixtureStore(prefix);
  dbNode(`
    const [u] = await admin.$client.unsafe(${JSON.stringify(`select id from "user" where email = '${s.email}'`)});
    const c = await sellerContext(app, u.id);
    if (!c.ok) throw new Error(c.reason);
    await acceptSellerTerms(c.scope, { version: 1, agreed: true });
  `);
  return s;
}
/** A code no earlier step-up of this test used. */
function codes(page: Page, secret: string) {
  const used = new Set<string>();
  return async () => {
    for (;;) {
      if (Date.now() % 30_000 < 25_000)
        for (const step of [1, 0]) {
          const c = totp(secret, Date.now() + step * 30_000);
          if (!used.has(c)) { used.add(c); return c; }
        }
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 1_000);
    }
  };
}
const status = (page: Page) => page.getByRole("main").getByRole("status").and(page.locator(":not(.loading-late)"));
const choices = (page: Page) => page.getByRole("navigation", { name: "Cara menghubungkan Mengantar" });
const requestForm = (page: Page) => page.getByRole("form", { name: "Minta dibuatkan akun Mengantar" });
const connected = (page: Page) => expect(page.getByTestId("mengantar-status")).toHaveText("Terhubung", { timeout: 30_000 });
/** Smaller than 44 px on a phone, among what this step adds. */
const small = (page: Page) => page.getByTestId("provider-mengantar").locator("a:visible, button:visible, summary:visible, input:not([type=hidden]):not([type=checkbox]):visible, select:visible")
  .evaluateAll((els) => innerWidth > 400 ? [] : els.map((e) => [e.textContent?.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)] as const).filter(([, h]) => h < 44));

test.afterEach(() => { setSwitch(false); });

test("two operators open the switch; closing and resuming take one", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  setSwitch(false);
  q("delete from approval_request where action_key = 'providers.account_requests_on'");
  const tag = randomBytes(3).toString("hex");
  const [asker, approver] = [`t241-minta-${tag}@bukalaris.local`, `t241-setuju-${tag}@bukalaris.local`];
  seedStaff(asker);
  seedStaff(approver);
  await login(page, asker, "/admin");
  await page.goto("/admin/shipping?tab=akses");
  const section = page.getByTestId("account-requests");
  await expect(page.getByTestId("account-requests-state")).toHaveText("Tertutup");
  await section.getByRole("link", { name: "Ajukan pembukaan" }).or(section.getByRole("button", { name: "Ajukan pembukaan" })).click();
  const form = page.getByRole("form", { name: "Ajukan pembukaan pembuatan akun Mengantar" });
  await form.getByLabel("Alasan").fill("Uji coba browser dengan akun tiruan");
  await form.getByRole("button", { name: "Ajukan pembukaan" }).click();
  await expect(section.getByTestId("approval-step")).toContainText("Menunggu orang kedua");
  await expect(section.getByRole("button", { name: "Buka pembuatan akun" })).toHaveCount(0);

  const second = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()! });
  try {
    const sp = await second.newPage();
    await login(sp, approver, "/admin");
    await sp.goto("/admin/approvals");
    const item = sp.locator("[data-testid^='approval-']").filter({ hasText: "Uji coba browser dengan akun tiruan" }).first();
    await expect(item).toContainText("Toko bisa minta dibuatkan akun");
    await item.getByLabel("Alasan keputusan").fill("Syarat sudah dicek");
    await item.getByRole("button", { name: "Setujui" }).click();
    await expect(sp.getByRole("status")).toContainText("Keputusan tersimpan");
  } finally {
    await second.close();
  }
  await page.goto("/admin/shipping?tab=akses");
  await section.getByRole("button", { name: "Buka pembuatan akun" }).click();
  await expect(page.getByTestId("account-requests-state")).toHaveText("Terbuka");
  await evidence(page, info, "t241-switch-open");
  await section.getByRole("button", { name: "Tutup" }).click();
  await answerDialog(page, "Alasan", "Selesai diuji di browser");
  await expect(page.getByTestId("account-requests-state")).toHaveText("Tertutup");

  setSwitch(true, true);
  await page.goto("/admin/shipping?tab=akses");
  await expect(page.getByTestId("account-requests-state")).toHaveText("Dihentikan Mengantar");
  await evidence(page, info, "t241-switch-blocked");
  await section.getByRole("button", { name: "Lanjutkan" }).click();
  await answerDialog(page, "Alasan", "Sudah beres dengan Mengantar");
  await expect(page.getByTestId("account-requests-state")).toHaveText("Terbuka");
});

test("the owner asks for an account with the keyboard, sees it connect, fetches the key again and disconnects", async ({ page }, info) => {
  test.setTimeout(240_000);
  setSwitch(false);
  const s = shop("t241");
  await login(page, s.email, "/seller");
  const code = codes(page, await enrolTotpViaApi(page, s.email));
  await page.goto("/seller/payments?buka=mengantar");
  await expect(choices(page), "the offer is closed: pasting only, as before").toHaveCount(0);
  await expect(page.getByRole("form", { name: "Simpan kunci Mengantar" })).toBeVisible();

  setSwitch(true);
  await page.goto("/seller/payments?buka=mengantar");
  await expect(choices(page).getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("form", { name: "Simpan kunci Mengantar" })).toHaveCount(0);
  await evidence(page, info, "t241-choices");
  await choices(page).getByRole("link", { name: /Saya sudah punya akun/ }).click();
  await expect(page.getByRole("form", { name: "Simpan kunci Mengantar" })).toBeVisible();
  await choices(page).getByRole("link", { name: /Buatkan akun Mengantar/ }).focus();
  await page.keyboard.press("Enter");
  const form = requestForm(page);
  await expect(form).toBeVisible();
  await expect(page.getByTestId("mengantar-email")).toHaveText(s.email);
  await expect(form.locator("input[name=email]")).toHaveCount(0);
  for (const box of await form.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  expect(await small(page)).toEqual([]);

  // A refused code keeps what was typed and saves nothing.
  await form.getByLabel("Nama", { exact: true }).fill("Budi Pemilik");
  await form.getByLabel("Nomor HP", { exact: true }).fill("0812-3456-7890");
  for (const box of await form.getByRole("checkbox").all()) { await box.focus(); await page.keyboard.press("Space"); await expect(box).toBeChecked(); }
  await form.getByLabel(/Kode verifikasi/).fill("000000");
  await page.keyboard.press("Enter");
  await expect(form.getByRole("alert")).toContainText("Kode verifikasi salah");
  await expect(form.getByLabel("Nama", { exact: true })).toHaveValue("Budi Pemilik");
  await evidence(page, info, "t241-request-form");
  await form.getByLabel(/Kode verifikasi/).fill(await code());
  await page.keyboard.press("Enter");
  await expect(status(page).first()).toContainText("Permintaan terkirim");
  await connected(page); // by itself: the page reads its state again
  const key = () => q<{ f: string; via: string }[]>(`select a.key_fingerprint as f, a.connected_via as via from store_shipping_account a join store s on s.id = a.store_id where s.slug = '${s.slug}' and a.kind = 'seller_owned'`)[0];
  expect(key()?.via).toBe("request");
  await page.goto("/seller/payments?buka=mengantar");
  await page.getByText("Cara masuk ke akun Mengantar-mu").click();
  await expect(page.getByTestId("mengantar-login")).toHaveText(s.email);

  await page.getByText("Sambungkan lagi dengan kunci terbaru").click();
  const again = page.getByRole("form", { name: "Sambungkan lagi akun Mengantar" });
  await evidence(page, info, "t241-connected");
  expect(await small(page)).toEqual([]);
  await again.getByLabel(/Kode verifikasi/).fill(await code());
  await again.getByRole("button", { name: "Sambungkan lagi" }).click();
  await expect(status(page).first()).toContainText("Kunci terbaru sedang diambil");
  await connected(page);
  expect(q<unknown[]>(`select 1 from store_mengantar_request r join store s on s.id = r.store_id where s.slug = '${s.slug}'`), "the same account, not a second request").toHaveLength(1);

  await page.goto("/seller/payments?buka=mengantar");
  await page.getByTestId("provider-mengantar").getByText("Ganti atau hapus kunci").click();
  const remove = page.getByRole("form", { name: "Hapus kunci Mengantar" });
  await remove.getByLabel("Kode verifikasi").fill(await code());
  await remove.getByRole("button", { name: "Hapus kunci" }).click();
  await expect(page.getByTestId("mengantar-status")).toHaveText("Belum terhubung");
  await page.goto("/seller/payments?buka=mengantar");
  await choices(page).getByRole("link", { name: /Sambungkan lagi/ }).click();
  await again.getByLabel(/Kode verifikasi/).fill(await code());
  await again.getByRole("button", { name: "Sambungkan lagi" }).click();
  await connected(page);
  // The refused first form left nothing either: each code made only proofs that were used.
  expect(q<unknown[]>(`select 1 from store_step_up_proof p join store s on s.id = p.store_id where s.slug = '${s.slug}' and p.consumed_at is null`), "no step-up is left over").toEqual([]);
});

test("without JavaScript: a refused form stays open, and a request that waits can be cancelled", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  setSwitch(true);
  const s = shop("t241n");
  await login(page, s.email, "/seller");
  const code = codes(page, await enrolTotpViaApi(page, s.email));
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL!, viewport: page.viewportSize()!, javaScriptEnabled: false, storageState: await page.context().storageState() });
  try {
    const p = await ctx.newPage();
    await p.goto("/seller/payments?buka=mengantar");
    await choices(p).getByRole("link", { name: /Buatkan akun Mengantar/ }).click();
    const fill = async (c: string) => {
      await requestForm(p).getByLabel("Nama", { exact: true }).fill("Budi Pemilik");
      await requestForm(p).getByLabel("Nomor HP", { exact: true }).fill("081234567890");
      for (const name of ["consent", "terms"]) await requestForm(p).locator(`input[name=${name}]`).check({ force: true });
      await requestForm(p).getByLabel(/Kode verifikasi/).fill(c);
      await requestForm(p).getByRole("button", { name: "Buatkan akun" }).click();
    };
    await fill("000000");
    await expect(requestForm(p).getByRole("alert")).toContainText("Kode verifikasi salah");
    await fill(await code());
    await p.goto("/seller/payments?buka=mengantar");
    await expect(async () => {
      await p.reload();
      await expect(p.getByTestId("mengantar-status")).toHaveText("Terhubung", { timeout: 1_000 });
    }).toPass({ timeout: 30_000 });

    // Put back to waiting by hand, with the switch closed: the worker would be faster than the click otherwise.
    setSwitch(false);
    q(`do $$ begin perform set_config('session_replication_role', 'replica', true);
      update store_shipping_account set sealed_key = null, key_id = null, sealed_at = null, key_fingerprint = null, key_hint = null, status = 'needs_key', last_checked_at = null, last_result = null where store_id = (select id from store where slug = '${s.slug}') and kind = 'seller_owned';
      update store_mengantar_request set state = 'queued', attempts = 0, provider_account_id = null, connected_at = null, result_code = 'paused' where store_id = (select id from store where slug = '${s.slug}'); end $$`);
    await p.goto("/seller/payments?buka=mengantar");
    await expect(p.getByTestId("mengantar-request")).toContainText("dihentikan sementara");
    await p.getByText("Pakai kunci dari akun sendiri").click();
    await expect(p.getByRole("form", { name: "Simpan kunci Mengantar" })).toBeVisible(); // pasting never waits
    await p.getByRole("button", { name: "Batalkan" }).click();
    await expect(p.getByText("Permintaan dibatalkan. Tidak ada data yang dikirim ke Mengantar.")).toBeVisible();
  } finally {
    await ctx.close();
  }
});
