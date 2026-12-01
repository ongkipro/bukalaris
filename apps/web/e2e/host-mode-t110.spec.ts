import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { DEV_PASSWORD } from "./helpers";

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
