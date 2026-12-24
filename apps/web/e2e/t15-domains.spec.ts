import { expect } from "@playwright/test";
import postgres from "postgres";
import { evidence, login, seedFixtureStore, test } from "./helpers";

// T-15 (SC-18, SA-19): the seller's domain page with the local provider, which connects a domain when it is asked to look again.

const reflow = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("an owner connects a domain, makes it the main address and removes it", async ({ page }, info) => {
  test.slow();
  const { email, slug } = seedFixtureStore("t15u");
  const host = `shop.${slug}.co.id`;
  await login(page, email);
  await page.goto("/seller/settings/domains");
  await expect(page.getByRole("heading", { name: "Domain", level: 1 })).toBeVisible();
  await expect(page.getByTestId("domain-default")).toContainText("Utama");

  // The name itself cannot carry a CNAME: the refusal names the address that can.
  const add = async (value: string) => {
    if (!new URL(page.url()).searchParams.has("panel")) await page.getByRole("link", { name: "Tambah domain" }).click();
    const form = page.getByRole("form", { name: "Tambah domain" });
    await form.getByLabel("Domain", { exact: true }).fill(value);
    await form.getByRole("button", { name: "Tambah domain" }).click();
  };
  await add(`${slug}.co.id`);
  await expect(page.getByRole("alert").filter({ hasText: `Pakai www.${slug}.co.id.` })).toBeVisible();
  await add(`https://${host}/`);

  const row = page.getByTestId(`domain-${host}`);
  await expect(row).toContainText("Menunggu");
  const dns = page.getByTestId(`dns-${host}`);
  await expect(dns).toContainText("CNAME");
  await expect(dns).toContainText("shop");
  await expect(dns).toContainText("cname.localhost");
  await expect(dns.getByRole("button", { name: "Salin tujuan record CNAME" })).toBeVisible();
  expect(await reflow(page)).toBeLessThanOrEqual(0);
  await evidence(page, info, "t15-01-waiting");

  await expect.poll(async () => { await page.reload(); return row.textContent(); }, { timeout: 30_000 }).toContain("Dicek");
  await row.getByRole("button", { name: `Cek sekarang ${host}` }).click();
  await expect.poll(async () => { await page.reload(); return row.textContent(); }, { timeout: 30_000 }).toContain("Aktif");
  await expect(dns).toHaveCount(0);

  const menu = async (item: string) => {
    await row.getByRole("button", { name: `Aksi lain untuk ${host}` }).click();
    await page.getByRole("menuitem", { name: new RegExp(`^${item}`) }).click();
  };
  await menu("Jadikan utama");
  await expect(row).toContainText("Utama");
  await expect(page.getByTestId("domain-default")).toContainText("Aktif");
  await evidence(page, info, "t15-02-primary");
  await page.goto("/seller/settings");
  await expect(page.getByRole("link", { name: `https://${host}` })).toBeVisible();

  await page.goto("/seller/settings/domains");
  await menu("Hapus domain"); // the confirmation answers itself (helpers.ts)
  await expect(page.getByTestId("domain-default")).toContainText("Utama");
  await expect.poll(async () => { await page.reload(); return row.count(); }, { timeout: 30_000 }).toBe(0);
});

test("staff neither see the page in the menu nor open it", async ({ page }) => {
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/settings/domains");
  await expect(page.getByRole("alert").filter({ hasText: "Hanya pemilik toko yang bisa mengatur domain." })).toBeVisible();
  await expect(page.locator('a[href="/seller/settings/domains"]')).toHaveCount(0);
});

test("SA-19 lists a store's domain with its state", async ({ page }, info) => {
  if (!/_e2e\b/.test(process.env.E2E_DATABASE_URL ?? "")) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
  const { slug, name } = seedFixtureStore("t15a");
  const host = `www.${slug}-dengan-nama-yang-panjang.com`; // long enough to push a 320 px page if it did not wrap
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await sql`insert into store_domain (store_id, host, created_by) select id, ${host}, 't15-e2e' from store where slug = ${slug}`;
  } finally {
    await sql.end();
  }
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto(`/admin/domains?q=${encodeURIComponent(slug)}`);
  await expect(page.getByRole("heading", { name: "Domain toko", level: 1 })).toBeVisible();
  await expect(page.getByTestId(`domain-${host}`)).toContainText(name);
  await expect(page.getByTestId(`domain-${host}`)).toContainText("Menunggu");
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await reflow(page)).toBeLessThanOrEqual(0);
  await evidence(page, info, "t15-03-console");
});
