import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { DEV_PASSWORD, test } from "./helpers";

// T-110 host-mode surface isolation (ADR-0008, T-70): the affiliate portal runs on `affiliate.localhost:<HOST_PORT>`
// with its own `__Host-bl_aff` (plain `bl_aff` over HTTP) session cookie; seller sessions on `app.localhost` never open
// the affiliate portal, and non-affiliate paths answer 404 on the affiliate host.
test.use({ trace: "off" });

const HOST_PORT = Number(process.env.E2E_PORT ?? 3100) + 3;
const AFF_ORIGIN = `http://affiliate.localhost:${HOST_PORT}`;
const APP_ORIGIN = `http://app.localhost:${HOST_PORT}`;

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });

test.afterAll(async () => {
  await sql.end();
});

test("affiliate host serves /login, /affiliate and /affiliate/apply with its own cookie and refuses seller/admin paths", async ({ browser }) => {
  const email = `host-aff-${Date.now().toString(36)}@example.com`;
  const userId = randomUUID();
  const pwHash = await hashPassword(DEV_PASSWORD);
  await sql`insert into "user" (id, name, email, email_verified) values (${userId}, 'Host Afiliator', ${email}, true)`;
  await sql`insert into account (id, account_id, provider_id, user_id, password) values (${randomUUID()}, ${userId}, 'credential', ${userId}, ${pwHash})`;
  await sql`insert into affiliate (user_id, display_name, contact_phone, status) values (${userId}, 'Host Afiliator', '6281234500999', 'active')`;

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    // Non-affiliate routes answer 404 on the affiliate host.
    for (const denied of ["/seller", "/admin", "/account/security"]) {
      const res = await page.request.get(`${AFF_ORIGIN}${denied}`);
      expect(res.status(), denied).toBe(404);
    }

    // /login rewrites to /affiliate/login on the affiliate host.
    await page.goto(`${AFF_ORIGIN}/login`);
    await expect(page.getByText("Masuk Portal Afiliasi")).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Kata sandi").fill(DEV_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();
    await page.waitForURL((u) => u.origin === AFF_ORIGIN && u.pathname === "/affiliate");
    await expect(page.getByTestId("affiliate-seller-pays-notice")).toBeVisible();

    // Session cookie is bl_aff (affiliate surface only) and does not open Seller Admin on app.localhost.
    const cookies = await ctx.cookies(AFF_ORIGIN);
    expect(cookies.some((c) => c.name === "bl_aff" || c.name === "__Host-bl_aff")).toBe(true);
    await page.goto(`${APP_ORIGIN}/seller`);
    await expect(page).toHaveURL(new RegExp(`^${APP_ORIGIN}/login`));

    // A seller signing in on app.localhost gets bl_seller and cannot open the affiliate portal without an affiliate session.
    const sellerCtx = await browser.newContext();
    const sellerPage = await sellerCtx.newPage();
    try {
      await sellerPage.goto(`${APP_ORIGIN}/login`);
      await sellerPage.getByLabel("Email").fill("owner-a@bukalaris.local");
      await sellerPage.getByLabel("Kata sandi").fill(DEV_PASSWORD);
      await sellerPage.getByRole("button", { name: "Masuk" }).click();
      await sellerPage.waitForURL((u) => u.origin === APP_ORIGIN && u.pathname === "/seller");
      await sellerPage.goto(`${AFF_ORIGIN}/affiliate`);
      await expect(sellerPage).toHaveURL(new RegExp(`^${AFF_ORIGIN}/affiliate/login`));
    } finally {
      await sellerCtx.close();
    }
  } finally {
    await ctx.close();
  }
});

test("an affiliate recovers the password on the affiliate host, then ends other sign-ins of this portal only from the profile", async ({ browser }) => {
  test.setTimeout(240_000);
  const email = `host-aff-rec-${Date.now().toString(36)}@example.com`;
  const newPassword = `Sandi-afiliasi-${Date.now()}`;
  const userId = randomUUID();
  await sql`insert into "user" (id, name, email, email_verified) values (${userId}, 'Host Pemulihan', ${email}, true)`;
  await sql`insert into account (id, account_id, provider_id, user_id, password) values (${randomUUID()}, ${userId}, 'credential', ${userId}, ${await hashPassword(DEV_PASSWORD)})`;
  await sql`insert into affiliate (user_id, display_name, contact_phone, status) values (${userId}, 'Host Pemulihan', '6281234500998', 'active')`;
  const signIn = async (page: Page, origin: string, password: string) => {
    await page.goto(`${origin}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Kata sandi").fill(password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
  };
  const ctx = await browser.newContext();
  const other = await browser.newContext();
  try {
    const page = await ctx.newPage();
    // C14: from the sign-in page to a mail whose link stays on this host.
    await page.goto(`${AFF_ORIGIN}/login`);
    await page.getByRole("link", { name: "Lupa kata sandi?" }).click();
    await page.waitForURL(`${AFF_ORIGIN}/affiliate/recovery`);
    await expect(async () => {
      await page.goto(`${AFF_ORIGIN}/affiliate/recovery`);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Kirim tautan" }).click();
      await expect(page.getByRole("status")).toContainText("Jika email tersebut terdaftar", { timeout: 5_000 });
    }).toPass({ timeout: 130_000, intervals: [61_000] }); // 3 requests per minute per address
    const [mail] = await sql<{ text_body: string }[]>`select text_body from mail_outbox where to_email = ${email} order by id desc limit 1`;
    const link = /https?:\/\/\S+/.exec(mail!.text_body)![0];
    expect(new URL(link).origin).toBe(AFF_ORIGIN);
    await page.goto(link);
    await page.waitForURL((u) => u.origin === AFF_ORIGIN && u.pathname === "/affiliate/recovery/reset" && u.searchParams.has("token"));
    await page.getByLabel("Kata sandi baru", { exact: true }).fill(newPassword);
    await page.getByLabel("Ulangi kata sandi baru").fill(newPassword);
    await page.getByRole("button", { name: "Simpan kata sandi" }).click();
    await expect(page.getByRole("status")).toContainText("berhasil diubah");
    await page.goto(link);
    await expect(page.getByText(/tidak valid atau sudah kedaluwarsa/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Minta tautan baru" })).toHaveAttribute("href", "/affiliate/recovery");

    await signIn(page, AFF_ORIGIN, DEV_PASSWORD);
    await expect(page.locator("#aff-login-error")).toContainText("Email atau kata sandi salah.");
    await signIn(page, AFF_ORIGIN, newPassword);
    await page.waitForURL(`${AFF_ORIGIN}/affiliate`);

    // C51: a second sign-in on this portal and one on Seller Admin; the profile lists and ends only the first.
    const phone = await other.newPage();
    await phone.waitForTimeout(11_000); // 3 sign-ins per 10 s per address
    await signIn(phone, AFF_ORIGIN, newPassword);
    await phone.waitForURL(`${AFF_ORIGIN}/affiliate`);
    await signIn(phone, APP_ORIGIN, newPassword);
    await phone.waitForURL(`${APP_ORIGIN}/seller`);
    await page.goto(`${AFF_ORIGIN}/affiliate/profile`);
    const devices = page.getByRole("list", { name: "Perangkat yang masuk" }).getByRole("listitem");
    await expect(devices).toHaveCount(2);
    await devices.nth(1).getByRole("button", { name: /^Keluarkan/ }).click();
    await expect(devices).toHaveCount(1);
    await phone.goto(`${AFF_ORIGIN}/affiliate`);
    await expect(phone).toHaveURL(new RegExp(`^${AFF_ORIGIN}/affiliate/login`));
    await phone.goto(`${APP_ORIGIN}/seller`);
    await expect(phone).toHaveURL(`${APP_ORIGIN}/seller`);
  } finally {
    await ctx.close();
    await other.close();
  }
});
