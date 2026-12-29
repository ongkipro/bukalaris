import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { answerDialog, DEV_PASSWORD, evidence, login, test, testPhone } from "./helpers";

// T-182 (C58 to C61): a named link to any earning product with its results, the rules and the store's reason of a membership, and the mail about a decision.
// Synthetic contacts only.
const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const sql = postgres(url, { max: 1, onnotice: () => {} });
test.afterAll(async () => {
  await sql`update affiliate_seller_policy set participation = 'closed', auto_approve = false`;
  await sql.end();
});

const PRODUCT = "Kaos Katun Basic";

/** toko-a open at 10 % without a rule for any product, and an active member of it who can sign in with the seed's password. */
async function member(project: string) {
  const id = `t182-${project}-${Date.now().toString(36)}`.toLowerCase();
  const email = `${id}@example.com`, name = `Afiliator ${id}`;
  const [s] = await sql`select id from store where slug = 'toko-a'`;
  const [other] = await sql`select p.id from product p join store s on s.id = p.store_id where s.slug = 'toko-b' and p.status = 'active' limit 1`;
  await sql`insert into affiliate_seller_policy (store_id, participation, default_rate_bps, updated_by) values (${s!.id}, 'open', 1000, 't182-e2e') on conflict (store_id) do update set participation = 'open', default_rate_bps = 1000`;
  await sql`insert into "user" (id, name, email, email_verified) values (${id}, ${name}, ${email}, true)`;
  await sql`insert into account (id, account_id, provider_id, user_id, password) select ${id}, ${id}, 'credential', ${id}, a.password from account a join "user" u on u.id = a.user_id where u.email = 'owner-a@bukalaris.local' and a.provider_id = 'credential'`;
  const [a] = await sql`insert into affiliate (user_id, display_name, contact_phone, status) values (${id}, ${name}, ${`62${testPhone().replace(/^\+?(62|0)/, "")}`}, 'active') returning id`;
  const [m] = await sql`insert into affiliate_membership (store_id, affiliate_id, status, display_name, notice_version, reviewed_by, reviewed_at) values (${s!.id}, ${a!.id}, 'active', ${name}, 1, 'system:auto_approve', now()) returning id`;
  return { email, storeId: Number(s!.id), membershipId: Number(m!.id), foreignProduct: Number(other!.id) };
}

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  // Three sign-ins per 10 seconds and address, shared with the other specs of the run: wait a refusal out, as `login` does.
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.goto("/affiliate/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Kata sandi").fill(DEV_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();
    const outcome = await Promise.race([page.waitForURL((u) => u.pathname === "/affiliate").then(() => "ok"), page.getByText("Terlalu banyak percobaan").waitFor().then(() => "limited")]);
    if (outcome === "ok") return;
    await page.waitForTimeout(11_000);
  }
  throw new Error("sign-in kept being rate limited");
}
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll").toBe(true);

test("an affiliate names a product link, sees its clicks, and reads why the store suspended it", async ({ page }, info) => {
  test.setTimeout(90_000);
  const a = await member(info.project.name);
  await signIn(page, a.email);

  // C58: any product with a rate is a destination, and a product of another store is refused even when the form is changed.
  await page.goto("/affiliate/links");
  await page.getByRole("main").getByRole("link", { name: "Buat tautan" }).click();
  const form = page.getByTestId("create-link-form");
  const product = form.getByLabel("Tujuan");
  const option = product.locator("option", { hasText: PRODUCT });
  await expect(option).toContainText("(10%)");
  await option.evaluate((o, id) => { (o as HTMLOptionElement).value = id; }, `${a.storeId}-${a.foreignProduct}`);
  await product.selectOption(`${a.storeId}-${a.foreignProduct}`);
  await form.getByLabel("Nama tautan (opsional)").fill("Tetap di sini");
  await form.getByRole("button", { name: "Buat tautan" }).click();
  // U6: a refusal stands in the panel, which stays open with what was typed.
  await expect(form.getByRole("alert")).toHaveText("Produk ini tidak ikut program afiliasi.");
  await expect(form.getByLabel("Nama tautan (opsional)")).toHaveValue("Tetap di sini");
  await page.goto("/affiliate/links?panel=baru");
  await product.selectOption((await option.getAttribute("value"))!);
  await form.getByLabel("Nama tautan (opsional)").fill("Bio Instagram");
  await form.getByRole("button", { name: "Buat tautan" }).click();
  await expect(page.getByText("Tautan afiliasi dibuat.")).toBeVisible();
  const list = page.getByTestId("affiliate-links-section");
  await expect(list.getByText("Bio Instagram")).toBeVisible();
  await expect(list.getByText(new RegExp(`· ${PRODUCT}$`))).toBeVisible();
  // U13: copy and share are thumb-sized on a phone; a browser without a share sheet gets WhatsApp with the same address.
  const copy = list.getByRole("button", { name: "Salin tautan Bio Instagram" });
  await expect(copy).toBeVisible();
  if (page.viewportSize()!.width < 640) expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if (!(await page.evaluate(() => typeof navigator.share === "function"))) {
    await expect(list.getByRole("link", { name: "Bagikan tautan Bio Instagram lewat WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=http.*%2Fr%2F/);
  }

  // The name changes in the side panel, where the link is also withdrawn.
  await list.getByRole("link", { name: "Bio Instagram", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Nama tautan" }).fill("Bio TikTok");
  await page.getByRole("dialog").getByRole("button", { name: "Simpan nama" }).click();
  await expect(page.getByText("Nama tautan disimpan.")).toBeVisible();
  await expect(list.getByText("Bio TikTok")).toBeVisible();

  // C59: a visit of the link counts, in the default period and today.
  const path = new URL((await list.locator('[data-testid^="own-link-url-"]').first().textContent())!.trim(), "http://localhost").pathname;
  const result = list.locator('[data-testid^="link-clicks-"]').first();
  await expect(result).toHaveText("0");
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(PRODUCT);
  await page.goto("/affiliate/links");
  await expect(result).toHaveText("1");
  await list.getByRole("link", { name: "Hari ini" }).click();
  await expect(page).toHaveURL(/hari=1$/);
  await expect(result).toHaveText("1");
  await noSidewaysScroll(page);
  await evidence(page, info, "t182-affiliate-01-links");

  // U13: from two links on, a search narrows the list and its total.
  await page.goto("/affiliate/links?panel=baru");
  await form.getByLabel("Nama tautan (opsional)").fill("Grup keluarga");
  await form.getByRole("button", { name: "Buat tautan" }).click();
  await expect(list.locator('[data-testid^="own-link-url-"]')).toHaveCount(2);
  await list.getByRole("textbox", { name: "Cari tautan" }).fill("tiktok");
  await expect(page).toHaveURL(/q=tiktok/);
  await expect(list.locator('[data-testid^="own-link-url-"]')).toHaveCount(1);
  await expect(list.getByRole("link", { name: "Bio TikTok", exact: true })).toBeVisible();

  // C60 and C61: the seller is told that the reason is read, the affiliate gets one mail without it and reads it in the portal.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto("/seller/affiliates?tab=afiliator");
  await page.getByTestId(`membership-${a.membershipId}`).getByRole("button", { name: /^Ubah status .+: Aktif$/ }).click();
  await page.getByRole("menuitem", { name: "Tangguhkan" }).click();
  await answerDialog(page, "Alasan penangguhan (dibaca afiliator)", "Kanal promosi belum cocok");
  await expect(page.getByTestId(`membership-status-${a.membershipId}`)).toHaveText("Ditangguhkan");
  expect(await page.content()).not.toContain(a.email);
  const mails = await sql`select subject, text_body from mail_outbox where to_email = ${a.email}`;
  expect(mails.map((m) => m.subject)).toEqual(["Keanggotaan afiliasi di Toko Ayu ditangguhkan"]);
  expect(mails[0]!.text_body).not.toContain("Kanal promosi belum cocok");

  await signIn(page, a.email);
  await page.getByTestId(`own-membership-${a.storeId}`).getByRole("link", { name: "Toko Ayu", exact: true }).click();
  const panel = page.getByTestId("membership-panel");
  await expect(panel.getByTestId("membership-reason")).toHaveText("Kanal promosi belum cocok");
  await expect(panel).toContainText("10%");
  await expect(panel).toContainText("setelah pesanan diterima");
  await noSidewaysScroll(page);
  await evidence(page, info, "t182-affiliate-02-membership");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  // The mailed link opens the same panel.
  await page.goto(new URL(/https?:\S+/.exec(mails[0]!.text_body as string)![0]).href.replace(/^https?:\/\/[^/]+/, ""));
  await expect(panel).toBeVisible();

  // T-214: a block keeps the affiliate out of this store, also from applying again, until the owner lifts it.
  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local", "/seller");
  await page.goto("/seller/affiliates?tab=afiliator");
  const row = page.getByTestId(`membership-${a.membershipId}`);
  await row.getByRole("button", { name: /^Ubah status .+: Ditangguhkan$/ }).click();
  await page.getByRole("menuitem", { name: "Blokir dari toko" }).click();
  await answerDialog(page, "Alasan (hanya untuk catatan tokomu)", "Promosi menyesatkan");
  await expect(page.getByTestId(`membership-status-${a.membershipId}`)).toHaveText("Diblokir");
  await expect(row).toContainText("Promosi menyesatkan");
  await noSidewaysScroll(page);
  await evidence(page, info, "t214-affiliate-blocked");
  const blocks = () => sql`select 1 from affiliate_block where store_id = ${a.storeId}`;
  expect(await blocks()).toHaveLength(1);
  await row.getByRole("button", { name: /^Ubah status .+: Diblokir$/ }).click();
  await page.getByRole("menuitem", { name: "Buka blokir" }).click();
  await expect(page.getByTestId(`membership-status-${a.membershipId}`)).not.toHaveText("Diblokir");
});
