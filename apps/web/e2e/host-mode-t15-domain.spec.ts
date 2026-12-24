import { expect, request, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import postgres from "postgres";
import { chooseDestination, expectCheckout, login, seedFixtureStore, test, testPhone } from "./helpers";

// T-15 (DOM-2, DOM-3): a store's own domain on a production build with two roots. The domains are outside both roots, but still under `localhost`, so
// Chrome finds them and accepts the `__Host-` cookies over http. They are connected directly in the database: the way there is t15-domains.test.ts.
test.use({ trace: "off" });
const PORT = Number(process.env.E2E_PORT ?? 3100) + 8;
const PLATFORM = "platform.localhost";
const STORE = "store.localhost";
const origin = (name: string) => `http://${name}:${PORT}`;
let server: ChildProcess | undefined;
let sql: ReturnType<typeof postgres>;
let shop: { email: string; slug: string; name: string };
let www: string;
let second: string;

test.beforeAll(async () => {
  if (!/_e2e\b/.test(process.env.E2E_DATABASE_URL ?? "")) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
  sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  shop = seedFixtureStore("t15");
  [www, second] = [`www.${shop.slug}-sendiri.localhost`, `shop.${shop.slug}-sendiri.localhost`];
  execFileSync("node", ["--input-type=module", "-e", `
    const { createDb } = await import("./src/client.ts");
    const { createProduct } = await import("./src/seller/commerce/catalog.ts");
    const { sellerContext } = await import("./src/platform/scoped.ts");
    const { setPickupArea } = await import("./src/shipping/shipping.ts");
    const admin = createDb(process.env.E2E_DATABASE_URL), app = createDb(process.env.E2E_APP_DATABASE_URL);
    const [u] = await admin.$client.unsafe('select id from "user" where email = $1', [process.env.OWNER]);
    const { scope } = await sellerContext(app, u.id);
    await setPickupArea(scope, { areaId: "a1a1a1a1a1a1a1a1a1a1a1a1", areaLabel: "Braga, Sumur Bandung, Bandung, Jawa Barat 40111" });
    await createProduct(scope, { title: "Kaos Domain", slug: "kaos-domain", status: "active", variant: { title: "M", price: 89000, stock: 50, weightGrams: 300 } });
    for (const d of [admin, app]) await d.$client.end();
  `], { cwd: resolve(process.cwd(), "../../packages/db"), env: { ...process.env, OWNER: shop.email }, stdio: ["ignore", "ignore", "inherit"] });
  for (const host of [www, second]) {
    const [d] = await sql`insert into store_domain (store_id, host, created_by) select id, ${host}, 't15-e2e' from store where slug = ${shop.slug} returning id`;
    await sql`update store_domain set status = 'active', activated_at = now(), checked_at = now(), provider_ref = 'e2e', hostname_state = 'active', certificate_state = 'active' where id = ${d!.id}`;
  }
  await primary(www, false);
  server = spawn("node", [".next/standalone/apps/web/server.js"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOSTNAME: "localhost",
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --dns-result-order=ipv4first`.trim(),
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: process.env.E2E_APP_DATABASE_URL,
      PLATFORM_DATABASE_URL: process.env.E2E_PLATFORM_DATABASE_URL,
      MEDIA_DIR: resolve("var/e2e-media"),
      PLATFORM_ROOT_DOMAIN: PLATFORM,
      STORE_ROOT_DOMAIN: STORE,
      BETTER_AUTH_URL: origin(PLATFORM),
      PLATFORM_ORIGIN: origin(PLATFORM),
      ...Object.fromEntries(["owner", "app", "checkout", "affiliate", "buyer", "logs"].map((s) => [`${s.toUpperCase()}_ORIGIN`, origin(`${s}.${PLATFORM}`)])),
    },
    stdio: "ignore",
  });
  const probe = await request.newContext();
  await expect.poll(async () => (await probe.get(`http://127.0.0.1:${PORT}/api/health`).catch(() => null))?.status(), { timeout: 60_000 }).toBe(200);
  await probe.dispose();
});
test.afterAll(async () => {
  server?.kill();
  await sql?.end();
});

/** Changed behind the server's back, as the worker or another process does: it shows after the cache's few seconds. */
async function primary(host: string | null, wait = true) {
  await sql`update store_domain set is_primary = false where store_id = (select id from store where slug = ${shop.slug})`;
  if (host) await sql`update store_domain set is_primary = true where host = ${host}`;
  if (wait) await new Promise((r) => setTimeout(r, 6_000)); // HOST_CACHE_MS and a second
}
async function at(name: string, path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  const ctx = await request.newContext({ baseURL: `http://127.0.0.1:${PORT}`, extraHTTPHeaders: { host: `${name}:${PORT}`, ...init.headers } });
  try {
    const res = await ctx.fetch(path, { method: init.method ?? "GET", maxRedirects: 0 });
    return { status: res.status(), headers: res.headers(), text: await res.text() };
  } finally {
    await ctx.dispose();
  }
}

test("a domain nobody connected is refused; a connected one serves its store and no other surface", async () => {
  expect((await at("www.bukan-toko.localhost", "/")).status).toBe(404);
  expect((await at("www.bukan-toko.localhost", "/api/health")).status, "probes answer on every host").toBe(200);
  expect((await at(www, "/")).text).toContain(shop.name);
  for (const path of ["/admin", "/seller", "/login", "/account/security", "/s/toko-a", "/api/storefront/v1/products", "/feeds/blfd_x/meta.csv", `/checkout/h/${"a".repeat(43)}`]) expect((await at(www, path)).status, path).toBe(404);
  expect((await at(www, "/api/auth/sign-in/email", { method: "POST" })).status).toBe(404);
  // T-82: an internal render that reached the server under its own name is refused for this host as for every other.
  expect((await at("localhost", "/", { headers: { "x-forwarded-host": `${www}:${PORT}` } })).status).toBe(421);
});

test("reads of the storefront end on the primary domain, in one step and never for the cart, checkout or a write", async () => {
  for (const from of [`${shop.slug}.${STORE}`, second]) {
    const res = await at(from, "/products/kaos-domain?utm_source=x");
    expect([res.status, res.headers.location, res.headers["cache-control"]]).toEqual([308, `${origin(www)}/products/kaos-domain?utm_source=x`, "no-store"]);
    for (const path of ["/cart", "/checkout"]) expect((await at(from, path)).status, path).not.toBe(308);
  }
  expect((await at(www, "/products/kaos-domain")).status).toBe(200);
  const page = (await at(www, "/products/kaos-domain")).text;
  expect(page).toContain(`<link rel="canonical" href="https://${www}/products/kaos-domain"/>`);
  expect((await at(www, "/sitemap.xml")).text).toContain(`<loc>https://${www}/products/kaos-domain</loc>`);
  expect((await at(www, "/robots.txt")).text).toContain(`Sitemap: https://${www}/sitemap.xml`);

  // The owner goes back to the store's address: the same links turn around, and nothing goes in circles.
  await primary(null);
  expect((await at(www, "/products/kaos-domain")).headers.location).toBe(`${origin(`${shop.slug}.${STORE}`)}/products/kaos-domain`);
  expect((await at(`${shop.slug}.${STORE}`, "/products/kaos-domain")).status).toBe(200);
  await primary(www);
});

test("a removed domain and the domain of a suspended store stop being served", async () => {
  await sql`update store_domain set removal_requested_at = now() where host = ${second}`;
  await sql`update store set status = 'suspended' where slug = ${shop.slug}`;
  try {
    await new Promise((r) => setTimeout(r, 6_000));
    expect((await at(second, "/")).status).toBe(404);
    expect((await at(www, "/")).status).toBe(404);
  } finally {
    await sql`update store set status = 'active' where slug = ${shop.slug}`;
    await new Promise((r) => setTimeout(r, 6_000));
  }
  expect((await at(second, "/")).status, "a removal is final").toBe(404);
  expect((await at(www, "/")).status).toBe(200);
});

const reflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
for (const width of [320, 1280]) {
  test(`a buyer orders on the store's own domain without leaving it (${width}px)`, async ({ browser }) => {
    const buyer = await browser.newContext({ baseURL: origin(www), viewport: { width, height: 900 } });
    try {
      const page = await buyer.newPage();
      await page.goto("/products/kaos-domain");
      await page.getByRole("button", { name: "Tambah ke keranjang" }).click(); // the cart's CSRF audience is this host
      await expect(page.getByRole("heading", { name: "Keranjang", exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Checkout", exact: true }).click();
      await expectCheckout(page, shop.name);
      await chooseDestination(page);
      await page.getByLabel("Nama", { exact: true }).fill("Budi Domain");
      await page.getByLabel("Nomor HP").fill(testPhone());
      await page.getByLabel("Alamat lengkap").fill("Jl. Merdeka No. 15, Menteng, Jakarta");
      expect(await reflows(page)).toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Buat pesanan" }).click();
      await expect(page.getByRole("heading", { name: "Pesanan diterima" })).toBeVisible({ timeout: 30_000 });
      expect(new URL(page.url()).origin).toBe(origin(www));
      const ours = (await buyer.cookies()).filter((c) => /^(?:__Host-)?bl_/.test(c.name));
      expect(ours.length).toBeGreaterThan(0);
      expect(ours.filter((c) => c.domain !== www).map((c) => `${c.name}@${c.domain}`), "cookies of this host only").toEqual([]);
    } finally {
      await buyer.close();
    }
  });
}

test("Seller Admin links to the store at its primary domain", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: origin(`app.${PLATFORM}`), viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await login(page, shop.email);
    await expect(page.getByRole("link", { name: "Lihat toko" })).toHaveAttribute("href", `https://${www}`);
  } finally {
    await context.close();
  }
});
