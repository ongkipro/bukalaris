import { expect } from "@playwright/test";
import postgres from "postgres";
import { DEV_PASSWORD, evidence, login, seedFixtureStore, test } from "./helpers";

// C51: a signed-in seller changes the password with the current one, sees where the account is signed in, and ends the other sign-ins.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

test("a seller ends a sign-in on another device and changes the password; a wrong current password changes nothing", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(240_000);
  const { email } = seedFixtureStore("c51");
  const newPassword = `Sandi-${info.project.name}-${Date.now()}`;
  const notices = async () => Number((await sql`select count(*)::int as n from mail_outbox where to_email = ${email} and subject = 'Kata sandi Bukalaris kamu diganti'`)[0]!.n);
  const other = await browser.newContext({ baseURL });
  try {
    const phone = await other.newPage();
    await login(phone, email);
    await login(page, email);
    await page.goto("/account/security");
    const devices = page.getByRole("list", { name: "Perangkat yang masuk" }).getByRole("listitem");
    await expect(devices).toHaveCount(2);
    await expect(devices.first()).toContainText("Perangkat ini");
    await evidence(page, info, "c51-01-security");
    // No session token in the page: only the ids of the listed sign-ins.
    const html = await (await page.request.get("/account/security")).text();
    const tokens = await sql<{ token: string }[]>`select s.token from session s join "user" u on u.id = s.user_id where u.email = ${email}`;
    expect(tokens).toHaveLength(2);
    for (const { token } of tokens) expect(html.includes(token), "session token in the page").toBe(false);

    await devices.nth(1).getByRole("button", { name: /^Keluarkan/ }).click();
    await expect(page.getByText("Perangkat sudah dikeluarkan.")).toBeVisible();
    await expect(devices).toHaveCount(1);
    await phone.goto("/seller/products");
    await expect(phone).toHaveURL(/\/login/);

    await login(phone, email);
    const form = page.getByRole("form", { name: "Ganti kata sandi" });
    const change = async (current: string) => {
      await form.getByLabel("Kata sandi sekarang").fill(current);
      await form.getByLabel("Kata sandi baru", { exact: true }).fill(newPassword);
      await form.getByLabel("Ulangi kata sandi baru").fill(newPassword);
      await form.getByRole("button", { name: "Ganti kata sandi" }).click();
    };
    await change("salah-sekali-123");
    await expect(form.getByRole("alert")).toHaveText("Kata sandi sekarang salah.");
    await phone.reload();
    await expect(phone).toHaveURL(/\/seller\/products/);
    expect(await notices()).toBe(0);

    await change(DEV_PASSWORD);
    await expect(page.getByText("Kata sandi diganti. Perangkat lain sudah keluar.")).toBeVisible();
    await expect(devices).toHaveCount(1);
    await phone.reload();
    await expect(phone).toHaveURL(/\/login/);
    expect(await notices()).toBe(1);
    await login(phone, email, "/seller", newPassword);
    // The phone keeps its width: nothing on the page scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await other.close();
  }
});
