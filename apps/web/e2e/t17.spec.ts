import { expect } from "@playwright/test";
import postgres from "postgres";
import { authHeaders, DEV_PASSWORD, evidence, login, postTwoFactor, saveTotpSecret, submitTotp, totp, test } from "./helpers";

// T-17 AU-05 self-service: QR enrolment, backup-code regeneration and switching MFA off, each behind password + a current second factor.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

const SELLER = "owner-b@bukalaris.local";
const codesOn = async (page: import("@playwright/test").Page) => (await page.getByRole("list", { name: "Kode cadangan" }).getByRole("listitem").allTextContents()).map((c) => c.trim());

test("a seller enrols with a QR code, regenerates backup codes and switches MFA off with password plus a second factor", async ({ page, browser, baseURL }, info) => {
  await login(page, SELLER);
  await page.goto("/account/security");
  await expect(page.getByText("Belum aktif")).toBeVisible();

  // Enrolment shows the otpauth URI as a QR code next to the manual key.
  await page.getByLabel("Kata sandi").fill(DEV_PASSWORD);
  await page.getByRole("button", { name: "Mulai aktivasi" }).click();
  await expect(page.getByRole("img", { name: /Kode QR verifikasi dua langkah/ })).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  expect(await page.getByTestId("totp-qr").locator("path").getAttribute("d")).toMatch(/^M\d/);
  await evidence(page, info, "t17-01-qr");
  await submitTotp(page, secret);
  saveTotpSecret(SELLER, secret);
  const first = await codesOn(page);
  expect(first).toHaveLength(10);

  // The native routes that ask for the password alone are closed over HTTP.
  await page.goto("/account/security");
  const headers = await authHeaders(page);
  for (const path of ["two-factor/get-totp-uri", "two-factor/generate-backup-codes", "two-factor/disable", "two-factor/disable/", "two-factor//disable"]) {
    const res = await page.request.post(`/api/auth/${path}`, { headers, data: { password: DEV_PASSWORD } });
    expect(res.status(), path).toBe(404);
  }
  // T-129 (D-59): no trusted devices. A second browser reaches the sign-in code step, the only place Better Auth creates a
  // trust cookie (a sign-in only renews one whose row exists; migration 0037 deleted those). A request there with a valid code
  // that asks to trust the browser is refused before the code is read and sets no trust cookie; the step then signs in as usual.
  const other = await browser.newContext({ baseURL });
  try {
    const step = await other.newPage();
    for (let attempt = 0; ; attempt++) {
      await step.goto("/login?next=/seller/products");
      await step.getByLabel("Email").fill(SELLER);
      await step.getByLabel("Kata sandi").fill(DEV_PASSWORD);
      await step.getByRole("button", { name: "Masuk" }).click();
      const outcome = await Promise.race([
        step.getByLabel("Kode autentikator").waitFor().then(() => "code" as const),
        step.getByText("Terlalu banyak percobaan").waitFor().then(() => "429" as const),
      ]);
      if (outcome === "code") break;
      expect(attempt, "sign-in kept being rate limited").toBeLessThan(3);
      await step.waitForTimeout(11_000);
    }
    const trustCookies = async () => (await other.cookies()).map((c) => c.name).filter((name) => /_td$|trust_device/.test(name));
    const trust = await postTwoFactor(step, `${new URL(step.url()).origin}/api/auth/two-factor/verify-totp`, () => ({ code: totp(secret), trustDevice: true }));
    expect(await trustCookies(), "no trust cookie after a request that asks for one").toEqual([]);
    expect(trust.status(), "trustDevice refused").toBe(400);
    expect(((await trust.json()) as { code?: string }).code, "trustDevice refused").toBe("TRUST_DEVICE_DISABLED");
    await submitTotp(step, secret);
    await step.waitForURL((u) => u.pathname === "/seller/products");
    expect(await trustCookies(), "no trust cookie after the sign-in").toEqual([]);
  } finally {
    await other.close();
  }

  // Regenerate: a wrong password is refused and uses up nothing; then password + authenticator code.
  const regen = page.getByRole("region", { name: "Buat ulang kode cadangan" });
  await regen.getByLabel("Kata sandi").fill("salah-sekali-123");
  await regen.getByLabel(/Kode dari aplikasi/).fill(first[0]!);
  await regen.getByRole("button", { name: "Buat kode cadangan baru" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Kata sandi salah" })).toBeVisible();
  await regen.getByLabel("Kata sandi").fill(DEV_PASSWORD);
  await regen.getByLabel(/Kode dari aplikasi/).fill(totp(secret));
  await regen.getByRole("button", { name: "Buat kode cadangan baru" }).click();
  await expect(page.getByRole("status").filter({ hasText: "kode lama tidak berlaku" })).toBeVisible();
  const second = await codesOn(page);
  expect(second).toHaveLength(10);
  expect(second).not.toContain(first[0]);
  await evidence(page, info, "t17-02-regenerated");

  // Switch off: an old backup code no longer works; one of the new ones does.
  await page.goto("/account/security");
  const off = page.getByRole("region", { name: "Nonaktifkan verifikasi dua langkah" });
  await off.getByLabel("Kata sandi").fill(DEV_PASSWORD);
  await off.getByLabel(/Kode dari aplikasi/).fill(first[1]!);
  await off.getByRole("button", { name: "Nonaktifkan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Kode verifikasi atau kode cadangan salah" })).toBeVisible();
  await evidence(page, info, "t17-03-disable-refused");
  await off.getByLabel("Kata sandi").fill(DEV_PASSWORD);
  await off.getByLabel(/Kode dari aplikasi/).fill(second[0]!);
  await off.getByRole("button", { name: "Nonaktifkan" }).click();
  await page.waitForURL((u) => u.searchParams.get("mfa") === "off");
  await expect(page.getByRole("status").filter({ hasText: "dinonaktifkan" })).toBeVisible();
  await expect(page.getByText("Belum aktif")).toBeVisible();
  await evidence(page, info, "t17-04-disabled");

  // Still signed in (Better Auth swaps the session), audited, and the account e-mail is told.
  await page.goto("/seller/products");
  await expect(page).toHaveURL(/\/seller\/products/);
  const audit = await sql<{ action: string }[]>`select a.action from audit_log a join "user" u on u.id = a.actor_user_id where u.email = ${SELLER} and a.action like 'mfa.%' order by a.id desc limit 2`;
  expect(audit.map((r) => r.action)).toEqual(["mfa.disable", "mfa.backup_codes.regenerate"]);
  const [mail] = await sql<{ subject: string }[]>`select subject from mail_outbox where to_email = ${SELLER} order by id desc limit 1`;
  expect(mail?.subject).toBe("Verifikasi dua langkah Bukalaris dinonaktifkan");
});

test("an Owner console staff identity can regenerate backup codes but never switch MFA off", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/account/security");
  await expect(page.getByRole("region", { name: "Buat ulang kode cadangan" })).toBeVisible();
  const off = page.getByRole("region", { name: "Nonaktifkan verifikasi dua langkah" });
  await expect(off.getByText("wajib memakai verifikasi dua langkah")).toBeVisible();
  await expect(off.getByRole("button")).toHaveCount(0);
  await evidence(page, info, "t17-05-staff");
});
