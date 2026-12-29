import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { evidence, login, test, testPhone } from "./helpers";

// AF-13: the link a seller sends to recruit affiliates. It leads through sign-up, the verification mail and sign-in back to that store's programme and
// into an application with the store chosen; a programme that is not running is a plain 404. Synthetic contacts only.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
const PASSWORD = "affiliate-pass-123";
const JOIN = "/affiliate/join/toko-a";

test.beforeAll(async () => {
  await sql`delete from rate_limit where key like 'aff-signup:%'`;
});
test.afterAll(async () => {
  await sql`update affiliate_seller_policy set participation = 'closed', auto_approve = false`;
  await sql.end();
});

async function setProgramme(page: Page, state: "open" | "closed", rate = "10") {
  await page.goto("/seller/affiliates?tab=program");
  const accept = page.getByRole("button", { name: "Setujui syarat program" });
  if (await accept.isVisible()) {
    await page.getByRole("checkbox", { name: /menyetujui syarat program afiliasi/ }).check();
    await accept.click();
    await expect(page.getByTestId("aff-terms-status")).toContainText("Disetujui");
  }
  await page.getByLabel("Status program").selectOption(state);
  await page.getByLabel("Tarif komisi standar (%)").fill(rate);
  await page.getByRole("button", { name: "Simpan pengaturan program" }).click();
  await expect(page.getByTestId("programme-status-badge")).toContainText(state === "open" ? "Program aktif" : "Program nonaktif");
}

/** Signs in on the open page; the sign-in limit (3 per 10 s for one address) is shared with the specs before this one, so a refusal is waited out. */
async function signIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill(PASSWORD);
  for (let attempt = 0; attempt < 3; attempt++) {
    const answer = page.waitForResponse((r) => r.url().endsWith("/sign-in/email"));
    await page.getByRole("button", { name: "Masuk" }).click();
    if ((await answer).status() !== 429) return;
    await page.waitForTimeout(11_000);
  }
}

test("a recruiting link leads a new visitor to an application with the store chosen", async ({ page }, info) => {
  test.setTimeout(120_000);
  const email = `rekrut-${info.project.name}-${Date.now().toString(36)}@example.com`.toLowerCase();

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await setProgramme(page, "closed");
  await expect(page.getByTestId("affiliate-recruit-section")).toHaveCount(0);
  expect((await page.request.get(JOIN)).status()).toBe(404); // closed
  expect((await page.request.get("/affiliate/join/toko-yang-tidak-ada")).status()).toBe(404); // unknown: the same answer
  await setProgramme(page, "open", ""); // open, but no product earns anything: no link to send, and the page promises no rate
  await expect(page.getByTestId("affiliate-recruit-no-rate")).toBeVisible();
  await expect(page.getByTestId("affiliate-recruit-url")).toHaveCount(0);
  await page.goto(JOIN);
  await expect(page.getByText("Belum ditentukan")).toBeVisible();
  await setProgramme(page, "open");
  const link = (await page.getByTestId("affiliate-recruit-url").textContent())!.trim();
  expect(new URL(link).pathname).toBe(JOIN);
  await expect(page.getByTestId("affiliate-recruit-section").getByRole("link", { name: "Kirim lewat WhatsApp" })).toHaveAttribute("href", new RegExp(`^https://wa\\.me/\\?text=.*${encodeURIComponent(link)}$`));
  await evidence(page, info, "affiliate-recruit-01-seller");

  await page.context().clearCookies();
  await page.goto(JOIN);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Program afiliasi Toko Ayu");
  await expect(page.getByText("10% dari harga barang bersih, setelah diskon")).toBeVisible();
  await expect(page.getByTestId("join-seller-pays-notice")).toContainText("dibayarkan langsung oleh penjual toko");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll").toBe(true);
  await evidence(page, info, "affiliate-recruit-02-join");

  await page.getByRole("link", { name: "Daftar akun afiliasi" }).click();
  await page.getByLabel("Nama tampilan").fill("Afiliator Ajakan");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nomor HP / WhatsApp").fill(testPhone());
  await page.getByLabel("Kata sandi", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Konfirmasi kata sandi").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /komisi afiliasi dibayarkan langsung oleh penjual/ }).check();
  await page.getByRole("button", { name: "Daftar akun afiliasi" }).click();
  await expect(page.getByTestId("signup-queued")).toBeVisible();

  const [mail] = await sql`select text_body from mail_outbox where to_email = ${email} order by id desc limit 1`;
  const verify = /\/affiliate\/apply\/verify\/\S+/.exec(mail!.text_body as string)![0];
  expect(verify).toContain(`next=${encodeURIComponent(JOIN)}`);
  await page.goto(verify);
  await page.getByRole("button", { name: "Verifikasi dan aktifkan akun" }).click();
  await expect(page).toHaveURL(/\/affiliate\/login\?verified=1&next=/);
  await signIn(page, email);
  await page.waitForURL((u) => u.pathname === JOIN);

  await page.getByRole("link", { name: "Ajukan ke toko ini" }).click();
  await expect(page.getByLabel("Pilih toko yang membuka program").locator("option:checked")).toContainText("(toko-a)");
  await page.getByRole("checkbox", { name: /menyetujui pemberitahuan afiliator/ }).check();
  await page.getByRole("button", { name: "Ajukan bergabung ke toko" }).click();
  await expect(page.getByText("Pengajuan terkirim.")).toBeVisible();
  await page.goto(JOIN);
  await expect(page.getByTestId("join-status")).toHaveText("Menunggu persetujuan");
  // The same link again (back button, bookmark): that store is taken, and no other store is chosen in its place.
  await page.goto("/affiliate?panel=ajukan&toko=toko-a");
  // Without any store left the form gives way to a note (T-214); another spec may have opened one.
  const choice = page.getByLabel("Pilih toko yang membuka program");
  await expect(choice.or(page.getByText("Belum ada toko baru di daftar"))).toBeVisible();
  if (await choice.count()) await expect(choice).toHaveValue("");

  // A page of the portal opened while signed out comes back after sign-in, with its filter.
  await page.context().clearCookies();
  await page.goto("/affiliate/commissions?status=payable");
  await expect(page).toHaveURL((u) => u.pathname === "/affiliate/login" && u.searchParams.get("next") === "/affiliate/commissions?status=payable");
  await signIn(page, email);
  await page.waitForURL((u) => u.pathname === "/affiliate/commissions" && u.search === "?status=payable");

  // The seller sees the waiting application in the menu.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await expect(page.locator("body")).toContainText("pendaftaran afiliasi menunggu");
});

test("sign-in and sign-up keep only internal affiliate paths, and the mail only an open programme", async ({ page }, info) => {
  await page.context().clearCookies();
  for (const next of ["https://example.com/", "//example.com", "/seller", "/affiliate/../seller", "/affiliatex", "/affiliate?x=//example.com"]) {
    await page.goto(`/affiliate/login?next=${encodeURIComponent(next)}`);
    await expect(page.getByRole("link", { name: "Daftar sekali di sini" }), next).toHaveAttribute("href", "/affiliate/apply");
  }
  // D-53: the visitor picks the address the mail goes to, so a typed path is never mailed.
  const email = `rekrut-lain-${info.project.name}-${Date.now().toString(36)}@example.com`.toLowerCase();
  await page.goto(`/affiliate/apply?next=${encodeURIComponent("/affiliate/join/menang-hadiah-besar")}`);
  await page.getByLabel("Nama tampilan").fill("Afiliator Lain");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nomor HP / WhatsApp").fill(testPhone());
  await page.getByLabel("Kata sandi", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Konfirmasi kata sandi").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /komisi afiliasi dibayarkan langsung oleh penjual/ }).check();
  await page.getByRole("button", { name: "Daftar akun afiliasi" }).click();
  await expect(page.getByTestId("signup-queued")).toBeVisible();
  const [mail] = await sql`select text_body from mail_outbox where to_email = ${email} order by id desc limit 1`;
  expect(mail!.text_body).toContain("/affiliate/apply/verify/");
  expect(mail!.text_body).not.toContain("menang-hadiah-besar");
});
