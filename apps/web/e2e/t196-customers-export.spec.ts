import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { enrolTotpViaApi, evidence, headerMenu, login, seedFixtureStore, test, totp } from "./helpers";

// T-196 (SC-39, HTTP-53): the store owner downloads the customer list with phone numbers, with the 6-digit code; staff do not. A store and owner of its own
// per project: the second factor of an account is lasting state.

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

async function customer(storeId: string, name: string, phone: string) {
  const [cart] = await sql`insert into cart (store_id) values (${storeId}) returning id`;
  await sql`insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, paid_at, buyer_name, buyer_phone, buyer_email, has_physical, has_digital, subtotal, shipping_fee, goods_discount, shipping_discount, total, test_order)
    values (${storeId}, ${cart!.id}, gen_random_uuid(), ${`t196-${phone}`}, 'completed', 'manual_transfer', now(), ${name}, ${phone}, 't196@example.invalid', false, true, 50000, 0, 0, 0, 50000, false)`;
}
const wrong = (secret: string) => { const near = [-60, -30, 0, 30, 60].map((s) => totp(secret, Date.now() + s * 1000)); return ["000000", "111111", "222222", "333333", "444444", "555555"].find((c) => !near.includes(c))!; };
const panel = (page: Page) => page.getByRole("dialog", { name: "Unduh CSV pelanggan" });

test("the owner downloads the filtered customers with a code; a refusal keeps the filter, no code or no owner gets nothing", async ({ page }, info) => {
  test.setTimeout(180_000);
  const store = seedFixtureStore("t196");
  const [row] = await sql`select id from store where slug = ${store.slug}`;
  await customer(row!.id, "=Siti Unduh", "081200001961");
  await customer(row!.id, "Rudi Unduh", "081200001962");
  await login(page, store.email, "/seller");

  // Without a second factor: the way to turn it on, and no form.
  await page.goto("/seller/customers");
  await headerMenu(page, "Unduh CSV");
  await expect(panel(page).getByTestId("mfa-needed").getByRole("link", { name: "Aktifkan di Keamanan akun" })).toHaveAttribute("href", "/account/security?next=/seller/customers");
  await expect(panel(page).getByLabel(/Kode verifikasi/)).toHaveCount(0);
  await evidence(page, info, "t196-no-mfa");
  const secret = await enrolTotpViaApi(page, store.email);

  await page.goto("/seller/customers?q=Siti");
  await headerMenu(page, "Unduh CSV");
  await expect(panel(page)).toContainText("1 pelanggan di daftar ini.");
  await panel(page).getByLabel(/Kode verifikasi/).fill(wrong(secret));
  await panel(page).getByRole("button", { name: "Unduh CSV" }).click();
  await expect(panel(page).getByRole("alert")).toContainText("Kode verifikasi salah");
  await expect(page).toHaveURL(/q=Siti/);
  await evidence(page, info, "t196-refused");

  await panel(page).getByLabel(/Kode verifikasi/).fill(totp(secret));
  const [file] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Unduh CSV" }).click()]);
  expect(file.suggestedFilename()).toMatch(new RegExp(`^pelanggan-${store.slug}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
  const lines = readFileSync(await file.path(), "utf8").trimEnd().split("\r\n");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(`"'=Siti Unduh","081200001961"`);
  await expect(panel(page).getByRole("status")).toHaveText("1 pelanggan terunduh.");
  await expect(page).toHaveURL(/q=Siti/);
  expect(page.url()).not.toMatch(/code/);
  await evidence(page, info, "t196-done");
  const audits = () => sql`select reason from audit_log where store_id = ${row!.id} and action = 'customer.export'`;
  expect((await audits()).map((a) => a.reason)).toEqual([expect.stringMatching(/^rows:1 sort:recent q:sha256-[0-9a-f]{16}$/)]);

  // The route itself: no GET, no other site, no missing token, and the attempts are counted.
  const origin = new URL(page.url()).origin;
  const csrf = await panel(page).locator('input[name="_csrf"]').inputValue();
  const post = (form: Record<string, string>, headers: Record<string, string> = {}) =>
    page.request.post("/seller/customers/export", { form: { back: "/seller/customers?q=Siti", ...form }, headers: { origin, accept: "application/json", ...headers }, maxRedirects: 0 });
  expect((await page.request.get("/seller/customers/export")).status()).toBe(405);
  expect((await post({ code: totp(secret) })).status()).toBe(403);
  for (const site of ["cross-site", "same-site"]) expect((await post({ code: totp(secret), _csrf: csrf }, { "sec-fetch-site": site })).status()).toBe(403);
  const plain = await post({ code: "", _csrf: csrf }, { accept: "text/html" });
  expect(plain.status()).toBe(303);
  expect(plain.headers()["location"]).toMatch(/^\/seller\/customers\?q=Siti&error=/);
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await post({ code: wrong(secret), _csrf: csrf })).status());
  expect(statuses).toEqual([400, 400, 400, 400, 429]); // the wrong code in the panel was the first of five
  expect((await post({ code: totp(secret), _csrf: csrf })).status()).toBe(429); // a right code too, while locked
  expect(await audits()).toHaveLength(1);

  await page.context().clearCookies();
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/customers?panel=unduh");
  await expect(page.getByRole("heading", { name: "Pelanggan", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Lainnya", exact: true })).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  const issued = await page.request.get("/api/auth/csrf-token");
  const { token } = (await issued.json()) as { token: string };
  expect((await post({ code: "123456", _csrf: token })).status()).toBe(403);
});
