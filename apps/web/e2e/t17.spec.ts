import { expect } from "@playwright/test";
import postgres from "postgres";
import { authHeaders, DEV_PASSWORD, evidence, login, postTwoFactor, saveTotpSecret, seedFixtureStore, submitTotp, totp, test, withoutCounter, openStep } from "./helpers";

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
  await expect(page.getByRole("button", { name: "Mulai aktivasi" })).toBeVisible();
  await expect(page.getByText("Verifikasi dua langkah aktif", { exact: true })).toHaveCount(0);

  // Enrolment shows the otpauth URI as a QR code next to the manual key.
  await page.getByLabel("Kata sandi", { exact: true }).fill(DEV_PASSWORD);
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
  // T-90: an attempt that cannot be counted is not looked at, even with the right password and code; over HTTP it is refused as well.
  await withoutCounter(sql, async () => {
    await regen.getByLabel("Kata sandi").fill(DEV_PASSWORD);
    await regen.getByLabel(/Kode dari aplikasi/).fill(totp(secret));
    await regen.getByRole("button", { name: "Buat kode cadangan baru" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Layanan sedang sibuk" })).toBeVisible();
    const http = await page.request.post("/api/auth/two-factor/verify-totp", { headers: await authHeaders(page), data: { code: totp(secret) } });
    expect([429, 503], "an uncounted code gets no answer").toContain(http.status());
  });
  await expect(page.getByRole("list", { name: "Kode cadangan" })).toHaveCount(0);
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
  await expect(page.getByRole("button", { name: "Mulai aktivasi" })).toBeVisible();
  await expect(page.getByText("Verifikasi dua langkah aktif", { exact: true })).toHaveCount(0);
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

test("T-128: a seller step-up never completes a pending enrolment", async ({ page }) => {
  const { email } = seedFixtureStore("t128s");
  await login(page, email, "/seller");
  const origin = new URL(page.url()).origin;
  const enable = await postTwoFactor(page, `${origin}/api/auth/two-factor/enable`, () => ({ password: DEV_PASSWORD, method: "totp" }));
  expect(enable.ok(), "enrolment started").toBeTruthy();
  const secret = new URL(((await enable.json()) as { totpURI: string }).totpURI).searchParams.get("secret")!;
  // A valid code for the pending secret, sent through a server action (the provider key step-up) instead of the security page.
  // Without an active second factor the form offers no code field (T-205), so this is a form that was opened before the factor was switched off.
  await sql`update "user" set two_factor_enabled = true where email = ${email}`;
  await page.goto("/seller/payments");
  await openStep(page, "mengantar");
  const form = page.getByRole("form", { name: "Simpan kunci Mengantar" });
  await expect(form.getByLabel(/Kode verifikasi/)).toBeVisible();
  await sql`update "user" set two_factor_enabled = false where email = ${email}`;
  await form.getByLabel("Kunci API").fill("T128-never-stored-0123456789abcdef");
  await form.getByLabel(/Kode verifikasi/).fill(totp(secret));
  await form.getByRole("button", { name: "Simpan dan cek" }).click();
  // The answer renders the page anew: without a second factor the form is gone and the page asks for one.
  await expect(page.getByTestId("mfa-needed"), "the step-up is refused and names the inactive second factor").toContainText("setelah verifikasi dua langkah aktif");
  await expect(page.getByText("Kunci API belum dihubungkan."), "no key is stored").toBeVisible();
  const [row] = await sql<{ on: boolean }[]>`select two_factor_enabled as on from "user" where email = ${email}`;
  expect(row!.on, "the enrolment is still pending").toBe(false);
});

test("T-128: codes checked on a signed-in session share one budget per user, whatever the client address", async ({ page }) => {
  test.setTimeout(180_000);
  const { email } = seedFixtureStore("t128");
  await login(page, email);
  const origin = new URL(page.url()).origin;
  // Enabled but not yet verified: a code sent on this session is the enrolment step.
  const enable = await postTwoFactor(page, `${origin}/api/auth/two-factor/enable`, () => ({ password: DEV_PASSWORD, method: "totp" }));
  expect(enable.ok(), `two-factor/enable ${enable.status()}`).toBeTruthy();
  const secret = new URL(((await enable.json()) as { totpURI: string }).totpURI).searchParams.get("secret")!;
  // A code outside the three windows the server accepts.
  const wrong = () => {
    const accepted = [-30_000, 0, 30_000].map((shift) => totp(secret, Date.now() + shift));
    let n = 0;
    while (accepted.includes(String(n).padStart(6, "0"))) n++;
    return String(n).padStart(6, "0");
  };
  const verify = async (ip: string, code: string) =>
    page.request.post(`${origin}/api/auth/two-factor/verify-totp`, { headers: { ...(await authHeaders(page)), "x-forwarded-for": ip }, data: { code } });
  // T-90: a code that cannot be counted is not looked at, even a correct one. Only the per-user counter fails here, so the per-address
  // limiter in front of it answers as usual.
  await withoutCounter(sql, async () => {
    const uncounted = await verify("198.51.100.9", totp(secret));
    expect(uncounted.status(), "a correct code while the per-user counter fails").toBe(503);
    expect(((await uncounted.json()) as { code?: string }).code).toBe("TEMPORARILY_UNAVAILABLE");
    expect(uncounted.headers()["retry-after"]).toBe("30");
  }, "mfa-verify");
  // The budget is a fixed 5-minute window (clock-aligned, like every `hit` counter): start well inside one, so the codes below
  // cannot straddle a window edge.
  const left = 300 - (Math.floor(Date.now() / 1000) % 300);
  if (left < 60) await page.waitForTimeout((left + 1) * 1000);
  // Budget: 5 codes per user in 5 minutes, from any address. No address here reaches the per-address rule (3 per 10 s).
  for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.1", "198.51.100.2"])
    expect((await verify(ip, wrong())).status(), `a wrong code from ${ip}`).toBe(401);
  // A correct code is the fifth, and gives its slot back (it also completes enrolment; the page keeps the new session).
  expect((await verify("198.51.100.1", totp(secret))).status(), "a correct code within the budget").toBe(200);
  expect((await verify("198.51.100.3", wrong())).status(), "a wrong code after a correct one still fits").toBe(401);
  const refused = await verify("198.51.100.3", wrong());
  expect(refused.status(), "the sixth counted code is refused").toBe(429);
  expect(((await refused.json()) as { code?: string }).code, "refused by the per-user budget").toBe("MFA_ATTEMPTS_EXCEEDED");
  // The budget belongs to the user, not to an address: a correct code from a fourth address is refused as well.
  expect((await verify("198.51.100.4", totp(secret))).status(), "a correct code once the budget is used up").toBe(429);
});
