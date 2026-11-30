import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { evidence, login, seedFixtureStore, testPhone } from "./helpers";

// T-110 Owner console lane (SA-55, ADR-0015 decision 7, C-A8, D-39 items 8 and 9): the affiliate arrears queue with the programme freeze and the
// arrears days. A disposable store per project is opened to affiliates, an affiliate joins, a buyer orders with the affiliate's code, the courier
// delivers and the release job makes the commission payable; only `payable_at` is back-dated past the arrears age (the T-109 tests' method, with the
// obligation guard off for that one statement). The exact boundary is proven against PostgreSQL in packages/db/test/t109-affiliate-payments.test.ts;
// here one store is past it. Synthetic contacts only.

const url = process.env.E2E_DATABASE_URL;
if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
const DB_CWD = resolve(process.cwd(), "../../packages/db");
// The services run in a child process against the e2e database only: the app role for store and affiliate work, the platform role for the
// operator side and the job, the superuser for the back-dating. DATABASE_URL / PLATFORM_DATABASE_URL are pinned so nothing can reach the dev database.
const childEnv = { ...process.env, DATABASE_URL: process.env.E2E_APP_DATABASE_URL, PLATFORM_DATABASE_URL: process.env.E2E_PLATFORM_DATABASE_URL };
function runDb<T = unknown>(body: string): T {
  const script = `
    import { randomUUID } from "node:crypto";
    import { hashPassword } from "better-auth/crypto";
    import { createDb } from "./src/client.ts";
    import { account, platformOperator, user } from "./src/schema.ts";
    import { grantAsSystem } from "./src/ops/capabilities-grants.ts";
    import { createCode, registerAffiliate } from "./src/affiliate/accounts.ts";
    import { releasePayableCommissions } from "./src/affiliate/jobs.ts";
    import { applyToStore, reviewMembership } from "./src/affiliate/membership.ts";
    import { optInProduct, saveAffiliatePolicy } from "./src/affiliate/seller.ts";
    import { acceptAffiliateProgrammeTerms } from "./src/affiliate/terms.ts";
    import { createProduct } from "./src/seller/commerce/catalog.ts";
    import { placeOrder } from "./src/seller/commerce/checkout.ts";
    import { applyProviderTransition, transitionOrder } from "./src/seller/commerce/orders.ts";
    import { sellerContext, storefrontScope } from "./src/platform/scoped.ts";
    import { withStore } from "./src/platform/tenant.ts";
    import { setPickupArea } from "./src/shipping/shipping.ts";
    import { setCartLine } from "./src/storefront/storefront.ts";
    const app = createDb(process.env.E2E_APP_DATABASE_URL);
    const db = createDb(process.env.E2E_PLATFORM_DATABASE_URL);
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const out = await (async () => { ${body} })();
    await Promise.all([app.$client.end(), db.$client.end(), admin.$client.end()]);
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const stdout = execFileSync("node", ["--input-type=module", "-e", script], { cwd: DB_CWD, env: childEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  return JSON.parse(stdout.slice(stdout.lastIndexOf("@@") + 2)) as T;
}
const q = <T,>(statement: string, params: unknown[] = []) => runDb<T>(`return await admin.$client.unsafe(${JSON.stringify(statement)}, ${JSON.stringify(params)});`);
const tag = (info: TestInfo) => `${info.project.name === "desktop" ? "d" : "m"}${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;

/** A staff account holding exactly these capabilities. */
function seedStaff(email: string, caps: string[]) {
  runDb(`
    const id = randomUUID();
    await db.insert(user).values({ id, email: ${JSON.stringify(email)}, name: ${JSON.stringify(email.split("@")[0])}, emailVerified: true });
    await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword("bukalaris-dev-123") });
    await db.insert(platformOperator).values({ userId: id });
    await grantAsSystem(db, { userId: id, capabilities: ${JSON.stringify(caps)}, source: "system_bootstrap", reason: "e2e fixture t110" });
  `);
}

type Planted = { storeId: number; slug: string; name: string; commissionId: number; commissionIdr: number; ageDays: number; buyer: { name: string; phone: string; address: string }; affiliate: { name: string; phone: string } };

/**
 * A store in arrears, through the real services: an open programme (terms accepted, 10 %, product opted in), an active member with a code, one COD order
 * with that code, confirmed, shipped and delivered by the courier, released by the job, then `payable_at` moved to one day past the arrears age.
 */
function plantArrears(info: TestInfo): Planted {
  const store = seedFixtureStore("t110");
  const t = tag(info);
  const buyer = { name: `Pembeli Rahasia ${t}`, phone: testPhone(), address: `Jl. Rahasia Pembeli No. 110, Bandung 40111 (${t})` };
  const affiliate = { name: `Afiliasi Rahasia ${t}`, phone: testPhone() };
  const out = runDb<Omit<Planted, "slug" | "name" | "buyer" | "affiliate">>(`
    const [owner] = await admin.$client.unsafe('select id from "user" where email = $1', [${JSON.stringify(store.email)}]);
    const ctx = await sellerContext(app, owner.id);
    if (!ctx.ok) throw new Error(ctx.reason);
    const s = ctx.scope;
    const productId = await createProduct(s, { title: "Kaos Uji Tunggakan", status: "active", variant: { title: "M", price: 100000, stock: 20, weightGrams: 1000 } });
    await setPickupArea(s, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    await acceptAffiliateProgrammeTerms(s, { version: 1, agreed: true });
    await saveAffiliatePolicy(s, { participation: "open", defaultRateBps: 1000 });
    await optInProduct(s, { productId, rateBps: null });

    const affUser = randomUUID();
    await db.insert(user).values({ id: affUser, email: "aff-" + affUser.slice(0, 8) + "@example.com", name: ${JSON.stringify(affiliate.name)}, emailVerified: true });
    const affiliateId = await registerAffiliate(db, { userId: affUser, displayName: ${JSON.stringify(affiliate.name)}, phone: ${JSON.stringify(affiliate.phone)} });
    const code = "T110" + ${JSON.stringify(t.toUpperCase())};
    await createCode(app, affiliateId, { code });
    const { membershipId, status } = await applyToStore(app, affiliateId, { storeId: s.storeId, noticeVersion: 1 });
    if (status !== "active") await reviewMembership(s, { membershipId, to: "active" });

    const [v] = await admin.$client.unsafe("select id from variant where product_id = $1", [productId]);
    const sf = await storefrontScope(app, ${JSON.stringify(store.slug)});
    const cart = await setCartLine(sf, undefined, { variantId: Number(v.id), quantity: 1 }, "add");
    const { orderId } = await placeOrder(app, cart, {
      idempotencyKey: randomUUID(), buyerName: ${JSON.stringify(buyer.name)}, buyerPhone: ${JSON.stringify(buyer.phone)}, shippingAddress: ${JSON.stringify(buyer.address)},
      destinationAreaId: "b1b1b1b1b1b1b1b1b1b1b1b1", destinationAreaLabel: "Menteng, Menteng, Jakarta Pusat, DKI Jakarta 10310", courier: "JNE", paymentMethod: "cod", affiliateCode: code,
    });
    await transitionOrder(s, orderId, "confirm");
    await transitionOrder(s, orderId, "process");
    await transitionOrder(s, orderId, "ship", { trackingNumber: "T110-" + orderId });
    await withStore(db, s.storeId, (tx) => applyProviderTransition(tx, s.storeId, orderId, "completed", { source: "provider", note: "e2e" }));

    const [{ arrears_days }] = await admin.$client.unsafe("select arrears_days from affiliate_policy where id = 1");
    const ageDays = Number(arrears_days) + 1;
    await admin.$client.begin(async (tx) => {
      await tx.unsafe("alter table affiliate_commission disable trigger affiliate_commission_guard");
      await tx.unsafe("update affiliate_commission set payable_at = now() - make_interval(days => $1::int), delivered_at = now() - make_interval(days => $1::int + hold_days) where order_id = $2", [ageDays, orderId]);
      await tx.unsafe("alter table affiliate_commission enable trigger affiliate_commission_guard");
    });
    await releasePayableCommissions(db);
    const [c] = await admin.$client.unsafe("select id, status, commission_idr from affiliate_commission where order_id = $1", [orderId]);
    if (c.status !== "payable") throw new Error("commission is " + c.status);
    return { storeId: s.storeId, commissionId: Number(c.id), commissionIdr: Number(c.commission_idr), ageDays };
  `);
  return { ...out, slug: store.slug, name: store.name, buyer, affiliate };
}

const PAGE = "/admin/affiliates/arrears";
const rp = (n: number) => new RegExp(`^Rp\\s?${n.toLocaleString("id-ID").replace(/\./g, "\\.")}$`);
const statusBanner = (page: Page) => page.getByRole("status").filter({ hasText: /dibekukan|dicabut|disimpan/i });
const menu = (page: Page) => page.getByRole("navigation", { name: "Owner console" });
const shot = (page: Page, info: TestInfo, step: string) => evidence(page, info, step, "t110");
/** The raw HTML and RSC payload of the page (not only the visible text) carries no buyer or affiliate contact data. */
async function noPersonalData(page: Page, p: Planted) {
  const res = await page.request.get(PAGE);
  expect(res.status()).toBe(200);
  const body = await res.text();
  const digits = (phone: string) => phone.replace(/\D/g, "").replace(/^0/, "");
  for (const secret of [p.buyer.name, p.buyer.address, "Rahasia Pembeli", digits(p.buyer.phone), p.affiliate.name, digits(p.affiliate.phone)]) expect(body, secret).not.toContain(secret);
}

let defaultDays: number;
test.beforeAll(() => {
  defaultDays = Number(q<{ d: number }[]>("select arrears_days as d from affiliate_policy where id = 1")[0]!.d);
});
test.afterAll(() => {
  // leave the shared e2e database as the other specs expect it: the configured arrears days unchanged
  q("update affiliate_policy set arrears_days = $1, updated_by = 't110-e2e' where id = 1 and arrears_days <> $1", [defaultDays]);
});

test("the Owner sees a store past the arrears age, freezes its programme with a reason, sees it frozen with the obligation still payable, and unfreezes it; the arrears days move the queue", async ({ page }, info) => {
  test.setTimeout(240_000);
  const p = plantArrears(info);
  page.on("dialog", (d) => d.accept());
  await login(page, "admin@bukalaris.local", "/admin");
  await menu(page).getByRole("link", { name: "Afiliasi", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${PAGE}$`));
  await expect(page.getByRole("heading", { name: "Tunggakan afiliasi", level: 1 })).toBeVisible();
  await expect(menu(page).getByRole("list", { name: "Menu Afiliasi" }).getByRole("link", { name: "Tunggakan afiliasi" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("console-pays-nothing")).toContainText("tidak membayar, tidak menyetujui keanggotaan");
  await expect(page.getByTestId("console-pays-nothing")).toContainText("kewajiban yang sudah ada tetap harus dibayar");

  const row = page.getByTestId(`arrears-${p.slug}`);
  await expect(row).toContainText(p.name);
  await expect(row.getByTestId("affiliates")).toHaveText("1");
  await expect(row.getByTestId("overdue-count")).toHaveText("1");
  await expect(row.getByTestId("overdue-idr")).toHaveText(rp(p.commissionIdr));
  await expect(row.getByTestId("net-idr")).toHaveText(rp(p.commissionIdr));
  await expect(row.getByTestId("oldest-age")).toHaveText(`${p.ageDays} hari`);
  await expect(row.getByTestId("freeze-state")).toHaveText("Program berjalan");
  await noPersonalData(page, p);
  await shot(page, info, "t110-arrears-queue");

  // Freeze: a reason behind the native confirm; the database holds one open freeze and its audit row; the obligation stays payable.
  const reason = `Tunggakan lebih dari ${p.ageDays - 1} hari (${tag(info)})`;
  const freeze = page.getByRole("form", { name: `Bekukan program ${p.name}` });
  await freeze.getByLabel("Alasan pembekuan").fill(reason);
  await freeze.getByRole("button", { name: "Bekukan program" }).click();
  await expect(statusBanner(page)).toHaveText("Program afiliasi toko dibekukan.");
  await expect(row.getByTestId("freeze-state")).toHaveText("Dibekukan");
  await expect(row.getByTestId("freeze-reason")).toContainText(reason);
  expect(q<{ reason: string; lifted_at: string | null }[]>("select reason, lifted_at from affiliate_programme_freeze where store_id = $1", [p.storeId])).toEqual([{ reason, lifted_at: null }]);
  expect(q<{ n: number }[]>("select count(*)::int as n from audit_log where action = 'affiliate.programme.freeze' and subject_id = $1", [String(p.storeId)])[0]!.n).toBe(1);
  expect(q<{ status: string }[]>("select status from affiliate_commission where id = $1", [p.commissionId])[0]!.status).toBe("payable");
  await noPersonalData(page, p);
  await shot(page, info, "t110-arrears-frozen");

  // Unfreeze with its own reason.
  const lift = page.getByRole("form", { name: `Cabut pembekuan ${p.name}` });
  await lift.getByLabel("Alasan pencabutan").fill("Seller sudah menghubungi afiliasi dan menjadwalkan pembayaran");
  await lift.getByRole("button", { name: "Cabut pembekuan" }).click();
  await expect(statusBanner(page)).toHaveText("Pembekuan program afiliasi dicabut.");
  await expect(row.getByTestId("freeze-state")).toHaveText("Program berjalan");
  expect(q<{ lifted: boolean }[]>("select lifted_at is not null as lifted from affiliate_programme_freeze where store_id = $1", [p.storeId])).toEqual([{ lifted: true }]);
  expect(q<{ n: number }[]>("select count(*)::int as n from audit_log where action = 'affiliate.programme.unfreeze' and subject_id = $1", [String(p.storeId)])[0]!.n).toBe(1);

  // The arrears days (affiliate.policy.manage): past the commission's age the store leaves the queue; back to the configured value it returns.
  const days = page.getByRole("form", { name: "Ubah batas tunggakan" });
  await days.getByLabel("Hari (1–365)").fill("365");
  await days.getByLabel("Alasan perubahan").fill("Uji e2e batas tunggakan");
  await days.getByRole("button", { name: "Simpan batas" }).click();
  await expect(statusBanner(page)).toHaveText("Batas tunggakan disimpan.");
  await expect(page.getByTestId("arrears-days")).toHaveText("365 hari");
  await expect(row).toHaveCount(0);
  await shot(page, info, "t110-arrears-days-365");
  await days.getByLabel("Hari (1–365)").fill(String(defaultDays));
  await days.getByLabel("Alasan perubahan").fill("Kembali ke nilai semula");
  await days.getByRole("button", { name: "Simpan batas" }).click();
  await expect(page.getByTestId("arrears-days")).toHaveText(`${defaultDays} hari`);
  await expect(row.getByTestId("freeze-state")).toHaveText("Program berjalan");
});

test("an operator with only affiliate.arrears.read gets the read-only queue; an operator without it gets the access-denied view and no Afiliasi menu", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const p = plantArrears(info);
  const reader = `arrears-reader-${tag(info)}@bukalaris.local`;
  seedStaff(reader, ["affiliate.arrears.read"]);
  await login(page, reader, "/admin");
  await page.goto(PAGE);
  const row = page.getByTestId(`arrears-${p.slug}`);
  await expect(row.getByTestId("overdue-idr")).toHaveText(rp(p.commissionIdr));
  await expect(page.getByTestId("read-only")).toContainText("affiliate.programme.freeze");
  await expect(page.getByRole("main").getByRole("form")).toHaveCount(0); // no freeze and no arrears-days form
  await expect(row.getByRole("link")).toHaveCount(0); // no tenants.read: the store name is not a link to a page it cannot open
  await noPersonalData(page, p);
  await shot(page, info, "t110-arrears-read-only");

  const other = `arrears-denied-${tag(info)}@bukalaris.local`;
  seedStaff(other, ["tenants.read"]);
  const ctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined });
  const denied = await ctx.newPage();
  await login(denied, other, "/admin");
  await expect(menu(denied).getByRole("link", { name: "Afiliasi", exact: true })).toHaveCount(0);
  await denied.goto(PAGE);
  await expect(denied.getByText("Akses ditolak.")).toBeVisible();
  await expect(denied.getByRole("main").getByText("affiliate.arrears.read")).toBeVisible();
  await expect(denied.getByRole("main")).not.toContainText(p.name);
  await shot(denied, info, "t110-arrears-denied");
  await ctx.close();
});
