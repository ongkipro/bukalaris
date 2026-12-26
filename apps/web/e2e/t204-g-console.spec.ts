import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { DEV_PASSWORD, evidence, login, seedFixtureStore, test } from "./helpers";

// T-204: "Hubungi pemilik" and the order of the store page (G-11, U-09), and results per landing page (S-09).
// Fixtures go through the services in a child process, never through the application under test.
function runDb<T = unknown>(body: string): T {
  const script = `
    import { createDb } from "./src/client.ts";
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    import { createProduct } from "./src/seller/commerce/catalog.ts";
    import { appendBlock, createLandingPage, getLandingPage, newBlock, publishLandingPage, saveDraft } from "./src/storefront/landing.ts";
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await db.$client.end();
    await admin.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: resolve(process.cwd(), "../../packages/db"), env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string) => runDb<T[]>(`return await admin.$client.unsafe(${JSON.stringify(statement)});`);

function seedStaff(prefix: string, caps: string[]) {
  const email = `${prefix}-${Date.now().toString(36)}@bukalaris.local`;
  runDb(`
    const id = randomUUID();
    await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(prefix)}, emailVerified: true });
    await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(${JSON.stringify(DEV_PASSWORD)}) });
    await db.insert(platformOperator).values({ userId: id });
    await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t204" });
  `);
  return email;
}

test("store page: contact and subscription first, history last; the owner's e-mail shows only after case and reason", async ({ page }, info) => {
  const s = seedFixtureStore("hubungi");
  const [{ id }] = q<{ id: string }>(`select id from store where slug = '${s.slug}'`) as [{ id: string }];
  const path = `/admin/stores/${id}`;
  await login(page, seedStaff("bantu", ["dashboard.read", "tenants.read", "accounts.reveal", "accounts.read", "cases.read", "cases.write", "billing.read", "audit.read"]), "/admin");
  await page.goto(path);
  await expect(page.getByTestId("store-owner")).toBeVisible();
  expect(await page.content()).not.toContain(s.email); // not even in the page source
  // On every width the owner stands above the status history and the audit; on a phone the subscription stands between them.
  const top = async (selector: string) => (await page.locator(selector).first().boundingBox())!.y;
  const order = [await top("#anggota"), await top("#riwayat"), await top("#audit")];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await evidence(page, info, "t204-01-store-page");

  await page.getByRole("link", { name: "Hubungi pemilik" }).click();
  const panel = page.getByRole("dialog", { name: "Hubungi pemilik" });
  await expect(panel.getByLabel("Kasus terbuka").locator("option")).toHaveText(["Belum ada"]);
  await expect(panel).toContainText("Butuh kasus terbuka tentang toko ini.");
  await panel.getByRole("link", { name: "Buka kasus" }).click();
  await page.getByLabel("Judul kasus").fill("Bantu mulai jualan");
  await page.locator("#case-reason").fill("toko belum punya pesanan");
  await page.getByRole("button", { name: "Buka kasus" }).click();
  await expect(page.getByRole("status").first()).toContainText("Kasus dibuka.");

  await page.goto(path);
  await page.getByRole("link", { name: "Hubungi pemilik" }).click();
  await panel.getByLabel("Alasan", { exact: true }).fill("bantu pemilik mulai jualan");
  await evidence(page, info, "t204-02-contact-panel");
  await panel.getByRole("button", { name: "Tampilkan email" }).click();
  await expect(page.getByTestId("owner-email").getByRole("link", { name: s.email })).toHaveAttribute("href", `mailto:${s.email}`);
  expect(page.url()).not.toContain("@");
  await evidence(page, info, "t204-03-owner-email");
  expect(q<{ reason: string }>(`select reason from personal_data_access_event e join membership m on m.user_id = e.target_id where m.store_id = ${id} and e.access_level = 'full' order by e.id limit 1`)).toEqual([{ reason: "bantu pemilik mulai jualan" }]);

  // Another staff member without the right sees no button and no e-mail.
  await page.context().clearCookies();
  await login(page, seedStaff("baca", ["dashboard.read", "tenants.read", "cases.read"]), "/admin");
  await page.goto(path);
  await expect(page.getByTestId("store-owner")).toBeVisible();
  await expect(page.getByRole("link", { name: "Hubungi pemilik" })).toHaveCount(0);
  expect(await page.content()).not.toContain(s.email);
});

test("landing page results: a visit and an order from the page show for the period; before that there is no data, not zero", async ({ page, browser }, info) => {
  const s = seedFixtureStore("hasil-lp");
  const lp = runDb<{ storeId: number; pageId: number }>(`
    const [u] = await admin.$client.unsafe("select u.id from \\"user\\" u where email = '${s.email}'");
    const { scope } = await sellerContext(admin, u.id);
    const productId = await createProduct(scope, { title: "Sambal Bawang", status: "active", variant: { title: "150 g", price: 45000, stock: 20, weightGrams: 200 } });
    const id = await createLandingPage(scope, { title: "Promo Sambal", slug: "promo-sambal" });
    const p = await getLandingPage(scope, id);
    await publishLandingPage(scope, id, await saveDraft(scope, id, p.draft.id, appendBlock(p.draft.document, { ...newBlock("order"), productId })));
    await createLandingPage(scope, { title: "Promo Lebaran", slug: "promo-lebaran" });
    return { storeId: scope.storeId, pageId: id };
  `);
  await login(page, s.email);
  await page.goto("/seller/landing-pages");
  await expect(page.getByTestId("landing-basis")).toContainText("Belum ada data");
  await evidence(page, info, "t204-04-landing-no-data");

  const buyer = await browser.newContext({ viewport: page.viewportSize(), baseURL: info.project.use.baseURL });
  const shop = await buyer.newPage();
  const visits = () => q<{ visits: number }>(`select visits from landing_traffic_daily where store_id = ${lp.storeId} and landing_page_id = ${lp.pageId}`);
  await shop.goto(`/s/${s.slug}/lp/promo-sambal?utm_source=facebook&utm_medium=cpc`);
  await expect.poll(visits).toEqual([{ visits: 1 }]);
  await shop.reload();
  await shop.waitForLoadState("networkidle");
  expect(visits()).toEqual([{ visits: 1 }]);
  await shop.getByRole("button", { name: "Lanjut ke checkout" }).click();
  await expect(shop).toHaveURL(/\/checkout\?store=/);
  await buyer.close();
  const [made] = q<{ id: string; landing_page_id: string }>(`select id, landing_page_id from cart where store_id = ${lp.storeId}`);
  expect(Number(made!.landing_page_id)).toBe(lp.pageId);
  // The order itself: the submit is covered by the DB test, so the row is copied from an order of the seed with this store's cart.
  runDb(`
    await admin.transaction(async (tx) => {
      const run = (s) => tx.execute(s);
      await run("set local session_replication_role = replica");
      await run(\`insert into "order" (store_id, cart_id, idempotency_key, request_hash, status, payment_method, buyer_name, buyer_phone, buyer_email, has_physical, has_digital, source, landing_page_id, subtotal, total)
        select store_id, id, gen_random_uuid(), 'x', 'awaiting_payment', 'bank_transfer', 'Budi Santoso', '081234567890', 'budi@contoh.test', false, true, source, landing_page_id, 45000, 45000 from cart where id = '${made!.id}'\`);
    });
  `);
  await page.goto("/seller/landing-pages?period=7d");
  const row = page.getByTestId("landing-page-row").filter({ hasText: "Promo Sambal" });
  await expect(row).toContainText("Rp 45.000");
  await expect(row.getByText(/100%/).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("landing-basis")).toContainText("Tercatat sejak");
  await expect(page.getByTestId("period-range")).toContainText("7 hari");
  await evidence(page, info, "t204-05-landing-results");
  // The period stays when the list is filtered.
  await page.getByRole("link", { name: /^Draf/ }).click();
  await expect(page).toHaveURL(/tab=draft&period=7d/);
  await expect(page.getByTestId("landing-page-row")).toHaveCount(1);
});
