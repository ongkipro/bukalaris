import { expect } from "@playwright/test";
import postgres from "postgres";
import { enrolTotpViaApi, evidence, login, seedFixtureStore, signOut, test } from "./helpers";

// T-205, launch lane: the way back from the security page (N-04), help for a lost phone (N-05), the first tab of the shipping page (N-07) and the
// cleanup beside the scheduler (S7). The services are proven in packages/db/test/t205-launch.test.ts, the robots files in host-mode-two-root.spec.ts.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());

test("N-04, N-05: two-step setup leads back to the courier account and nowhere else; a lost phone finds the contact at sign-in", async ({ page }, info) => {
  const { email } = seedFixtureStore("t205");
  await login(page, email);
  await enrolTotpViaApi(page, email);
  const onward = page.getByRole("link", { name: /^Lanjut ke/ });
  await page.goto("/account/security?next=/seller/shipping/account");
  await expect(onward).toHaveAttribute("href", "/seller/shipping/account");
  for (const next of ["//evil.example", "https://evil.example/seller/shipping/account", "/seller/shipping/account/..//evil.example", "/seller/orders", "/seller/shipping/account&next=//evil.example"]) {
    await page.goto(`/account/security?next=${next}`);
    await expect(onward, next).toHaveAttribute("href", "/seller");
  }

  await page.goto("/seller"); // the security page has no account menu
  await signOut(page);
  await page.goto("/login");
  const help = page.getByText("HP dan kode cadangan hilang?");
  await expect(page.getByRole("button", { name: "Masuk" })).toBeVisible();
  await expect(help).toHaveCount(0); // before the password nothing speaks of a second step
  await page.waitForTimeout(11_000); // the sign-ins before this one, of the last test too, count against the same limit
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Kata sandi").fill("salah-sekali-123");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByText("Email atau kata sandi salah.")).toBeVisible();
  await expect(help).toHaveCount(0);
  await page.waitForTimeout(11_000); // three sign-ins in ten seconds are the limit
  await page.getByLabel("Kata sandi").fill("bukalaris-dev-123");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByLabel("Kode autentikator")).toBeVisible();
  await expect(help).toBeVisible();
  await expect(page.getByTestId("support-contact").getByRole("link", { name: "WhatsApp Bukalaris" })).toHaveAttribute("href", "https://wa.me/6281100000000");
  await evidence(page, info, "t205-01-login-lost-phone");
  await page.getByRole("button", { name: "Gunakan kode cadangan" }).click();
  await expect(page.getByLabel("Kode cadangan")).toBeVisible();
  await expect(help).toBeVisible();
});

test("N-07, S7: shipping opens on the courier accounts and old links keep their tab; the cleanup shows beside the scheduler", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  await page.goto("/admin/shipping");
  await expect(page.getByRole("heading", { name: "Akun pengiriman toko" })).toBeVisible();
  await expect(page.getByTestId("margin-rule")).toHaveCount(0);
  await evidence(page, info, "t205-02-admin-shipping");
  for (const [query, mark] of [["?tab=tarif#margin", "margin-rule"], ["?tab=kurir#akun", "shipping-accounts"], ["?tab=akses#produksi", "gate-state"], ["?panel=ubah-margin", "margin-rule"]] as const) {
    await page.goto(`/admin/shipping${query}`);
    await expect(page.getByTestId(mark), query).toBeAttached();
  }

  const cleanup = page.getByTestId("cleanup-state");
  try {
    await sql`delete from scheduler_heartbeat where name like 'cleanup%'`;
    await page.goto("/admin/ops");
    await expect(cleanup).toHaveText("Belum pernah berhasil");
    await sql`insert into scheduler_heartbeat (name, last_tick_at, tick_interval_ms) values ('cleanup', now() - interval '5 minutes', 600000)`;
    await page.reload();
    await expect(cleanup).toHaveText("Berjalan");
    await sql`insert into scheduler_heartbeat (name, last_tick_at, tick_interval_ms) values ('cleanup-failed', now(), 600000)`;
    await page.reload();
    await expect(cleanup).toHaveText("Gagal");
    await expect(page.getByText(/^Berhasil /)).toBeVisible();
    await evidence(page, info, "t205-03-admin-ops-cleanup");
  } finally {
    await sql`delete from scheduler_heartbeat where name like 'cleanup%'`;
  }
});
