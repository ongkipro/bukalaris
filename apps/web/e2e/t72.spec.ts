import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { DEV_PASSWORD, evidence, inMenu, login, test, testPhone } from "./helpers";

// T-72 slice A (SA-11, SA-23, D-72): affiliate accounts in the Owner console. Fixtures are seeded and facts read through the platform and
// superuser URLs of the disposable e2e database, never through the application under test. Every e-mail carries the project name, so the
// desktop and mobile-320 runs never share an account.
const DB_CWD = resolve(process.cwd(), "../../packages/db");

function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { eq } from "drizzle-orm";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { registerAffiliate } from "./src/affiliate/accounts.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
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

/** An operator with exactly these capabilities (idempotent per e-mail). */
function seedStaff(email: string, caps: string[]) {
  runDb(`
    if (!(await db.select().from(user).where(eq(user.email, ${JSON.stringify(email)}))).length) {
      const id = randomUUID();
      await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(${JSON.stringify(DEV_PASSWORD)}) });
      await db.insert(platformOperator).values({ userId: id });
      await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t72" });
    }
  `);
}
/** An affiliate account (verified e-mail, active) with this display name and mobile number. Returns the affiliate id. */
function seedAffiliate(email: string, name: string, phone: string): number {
  return runDb<number>(`
    const id = randomUUID();
    await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(name)}, emailVerified: true });
    return await registerAffiliate(db, { userId: id, displayName: ${JSON.stringify(name)}, phone: ${JSON.stringify(phone)} });
  `);
}

const CAPS = ["dashboard.read", "accounts.read", "affiliate.accounts.read", "affiliate.accounts.review", "accounts.support", "cases.read", "cases.write"];
const tag = (info: { project: { name: string } }) => info.project.name.replace(/[^a-z0-9]/g, "");
const menu = (page: Page) => page.getByRole("navigation", { name: "Owner console" });

test("search: an affiliate's mobile number in 08, 62 and +62 forms reaches the same masked record by keyboard; the record opens SA-11", async ({ page }, info) => {
  const staff = `aff-support-${tag(info)}-t72@bukalaris.local`;
  const target = `dewi-${tag(info)}-t72@bukalaris.local`;
  const local = testPhone(); // 0812xxxxxxxx
  const digits = local.slice(1);
  seedStaff(staff, CAPS);
  const id = seedAffiliate(target, "Dewi Lestari", local);
  await login(page, staff, "/admin");
  await inMenu(page, () => expect(menu(page).getByRole("link", { name: "Afiliasi", exact: true })).toHaveAttribute("href", "/admin/affiliates"));
  await page.goto("/admin/accounts");
  const field = page.getByLabel("Email, nomor ponsel atau ID akun");
  const submit = page.getByRole("button", { name: "Cari", exact: true });
  const searches = () => Number(q<{ n: string }[]>(`select count(*) as n from audit_log where action = 'account.search' and outcome = 'allowed'`)[0]!.n);
  let done = searches();
  for (const variant of [`${local.slice(0, 4)} ${local.slice(4, 8)} ${local.slice(8)}`, `62${digits}`, `+62 ${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`]) {
    await expect(submit).toBeEnabled({ timeout: 20_000 });
    await field.focus();
    await field.fill(variant);
    await expect(field).toHaveValue(variant);
    await field.press("Enter");
    await expect.poll(searches, { timeout: 20_000 }).toBe(done + 1); // this variant really ran
    done += 1;
    await expect(submit).toBeEnabled({ timeout: 20_000 });
    const hit = page.getByTestId("hit");
    await expect(hit).toHaveCount(1, { timeout: 20_000 });
    await expect(hit).toContainText("D*** L***");
    await expect(page.getByRole("link", { name: "Buka rekam" })).toHaveAttribute("href", `/admin/affiliates/${id}`);
    expect(page.url()).not.toContain(digits.slice(-6)); // a POST: the number is in no URL
    const html = await page.content();
    for (const raw of [target, "Lestari", `62${digits}`]) expect(html).not.toContain(raw);
    await field.fill("");
  }
  await expect(page.getByRole("list", { name: "Hasil pencarian" }).getByText("Afiliasi", { exact: true })).toBeVisible();
  await evidence(page, info, "t72-01-search");
  // The hit opens the SA-11 view, by keyboard.
  await page.getByRole("link", { name: "Buka rekam" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "D*** L***", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/affiliates/${id}$`));
  await expect(page.getByTestId("ponsel")).toHaveText(`***${local.slice(-4)}`);
  const view = await page.content();
  for (const raw of [target, "Lestari", `62${digits}`]) expect(view).not.toContain(raw);
  await evidence(page, info, "t72-02-view");
});

test("suspend and restore an affiliate with a case and a reason, by keyboard; the reason shows on the account and the list filters by status", async ({ page }, info) => {
  const staff = `aff-review-${tag(info)}-t72@bukalaris.local`;
  const target = `bayu-${tag(info)}-t72@bukalaris.local`;
  seedStaff(staff, CAPS);
  const id = seedAffiliate(target, "Bayu Saputra", testPhone());
  await login(page, staff, "/admin");
  await page.goto(`/admin/affiliates/${id}`);
  await expect(page.getByRole("heading", { name: "B*** S***", level: 1 })).toBeVisible();
  // The action needs an open case: the form refuses to send without one (native validation), so a case is opened first.
  const step = page.getByRole("region", { name: "Tangguhkan akun afiliator" }).getByRole("link", { name: "Tangguhkan akun" });
  const box = page.getByRole("dialog", { name: "Tangguhkan akun afiliator" });
  await step.click();
  await expect(box.getByLabel("Kasus terbuka")).toHaveAttribute("required", "");
  await expect(box.getByRole("link", { name: "Buka kasus" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  const openCase = page.getByRole("form", { name: "Buka kasus untuk akun ini" });
  await page.getByRole("link", { name: "Buka kasus" }).click();
  await openCase.getByLabel("Judul kasus").fill("Spam tautan afiliasi");
  await openCase.getByLabel("Alasan", { exact: true }).fill("laporan seller toko");
  await openCase.getByLabel("Alasan", { exact: true }).press("Enter");
  await expect(page.getByRole("status")).toContainText("Kasus dibuka.");

  await step.click();
  const reason = box.getByLabel("Alasan (ditampilkan ke afiliator)");
  await reason.fill("spam tautan di grup publik");
  await reason.press("Enter"); // implicit submission through the confirm button
  await expect(page.getByRole("status")).toContainText("Akun afiliator ditangguhkan di semua toko");
  await expect(page.getByTestId("alasan-status")).toHaveText("spam tautan di grup publik");
  // History rows read as words, not codes.
  await expect(page.getByTestId("riwayat")).toContainText("Akun afiliator: Aktif → Ditangguhkan · Keputusan operator");
  await expect(page.getByTestId("riwayat")).toContainText("Penangguhan · Dijalankan");
  expect(q(`select status, status_reason from affiliate where id = ${id}`)).toEqual([{ status: "suspended", status_reason: "spam tautan di grup publik" }]);
  expect(q<{ to_status: string }[]>(`select to_status from account_status_event where subject_kind = 'affiliate' and subject_id = '${id}'`).map((r) => r.to_status)).toEqual(["suspended"]);
  await evidence(page, info, "t72-03-suspended");

  await page.goto("/admin/affiliates?status=suspended");
  await expect(page.getByRole("link", { name: "Ditangguhkan" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId(`afiliasi-${id}`)).toContainText("Ditangguhkan");
  await evidence(page, info, "t72-04-list");

  await page.goto(`/admin/affiliates/${id}`);
  await page.getByRole("region", { name: "Pulihkan akun afiliator" }).getByRole("link", { name: "Pulihkan akun" }).click();
  const restore = page.getByRole("dialog", { name: "Pulihkan akun afiliator" }).getByLabel("Alasan", { exact: true });
  await restore.fill("terbukti bukan spam");
  await restore.press("Enter");
  await expect(page.getByRole("status")).toContainText("Penangguhan akun afiliator dicabut");
  expect(q(`select status, status_reason from affiliate where id = ${id}`)).toEqual([{ status: "active", status_reason: null }]);
});

test("denied direct URLs: SA-11 needs affiliate.accounts.read; without affiliate.accounts.review and accounts.support the view has no action form; a seller is denied", async ({ page }, info) => {
  const id = seedAffiliate(`sari-${tag(info)}-t72@bukalaris.local`, "Sari Wulan", testPhone());
  const accountsOnly = `acc-only-${tag(info)}-t72@bukalaris.local`;
  const readOnly = `aff-read-${tag(info)}-t72@bukalaris.local`;
  seedStaff(accountsOnly, ["dashboard.read", "accounts.read"]);
  seedStaff(readOnly, ["dashboard.read", "affiliate.accounts.read"]);
  await login(page, accountsOnly, "/admin");
  await inMenu(page, () => expect(menu(page).getByRole("link", { name: "Afiliasi", exact: true })).toHaveCount(0));
  for (const path of ["/admin/affiliates", `/admin/affiliates/${id}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Akses ditolak." }), path).toBeVisible();
  }
  await page.context().clearCookies();
  await login(page, readOnly, "/admin");
  await page.goto(`/admin/affiliates/${id}`);
  await expect(page.getByRole("heading", { name: "S*** W***", level: 1 })).toBeVisible();
  await expect(page.getByTestId("nama")).toHaveText("S*** W***");
  await expect(page.getByRole("region", { name: "Tangguhkan akun afiliator" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Akhiri sesi" })).toHaveCount(0); // what t63 opens the sessions form with
  await expect(page.getByRole("link", { name: "Buka kasus" })).toHaveCount(0); // the same link test 2 opens a case with
  await evidence(page, info, "t72-05-read-only");
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  for (const path of ["/admin/affiliates", `/admin/affiliates/${id}`]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("alert"), path).toContainText("Akses ditolak.");
  }
});
