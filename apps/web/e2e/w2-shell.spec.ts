import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { evidence, inMenu, login, seedFixtureStore, switchStore, test, openMore } from "./helpers";

// Wave 2, seller shell: menu rows by capability (C02), the platform's contact (C03), starter pages (C08), live counts (C24), landing page from a product (C25).

const nav = (page: Page) => page.getByRole("navigation", { name: "Seller", exact: true });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Pages found by the search for `text`. */
async function searchPages(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill(text);
  return page.getByRole("option", { name: new RegExp(`^${text}`) });
}

test("C02: staff see neither Pemasaran nor Channel in the menu or the search; the owner sees both", async ({ page }) => {
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/products");
  await inMenu(page, async () => {
    await expect(nav(page).getByRole("link", { name: "Produk", exact: true })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Pemasaran", exact: true })).toHaveCount(0);
    await expect(nav(page).getByRole("link", { name: "Channel", exact: true })).toHaveCount(0);
  });
  await expect(await searchPages(page, "Voucher")).not.toHaveCount(0); // the search itself works
  await page.getByRole("combobox").fill("Pemasaran");
  await expect(page.getByRole("option", { name: /^Pemasaran/ })).toHaveCount(0);

  await page.context().clearCookies();
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/channels");
  await inMenu(page, async () => {
    await expect(nav(page).getByRole("link", { name: "Pemasaran", exact: true })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Channel", exact: true })).toBeVisible();
  });
  await expect(await searchPages(page, "Channel")).not.toHaveCount(0);
});

test("C03: Bantuan, the subscription and a suspended store lead to the platform's contact, with only the store name filled in", async ({ page }, info) => {
  const shop = seedFixtureStore("w2-support");
  await login(page, shop.email);
  const contact = page.getByTestId("support-contact");
  const whatsapp = `https://wa.me/6281100000000?text=${encodeURIComponent(`Toko ${shop.name}`)}`;
  for (const path of ["/seller/help", "/seller/billing"]) {
    await page.goto(path);
    await expect(contact.getByRole("link", { name: "WhatsApp Bukalaris" })).toHaveAttribute("href", whatsapp);
    await expect(contact.getByRole("link", { name: "bantuan@bukalaris.test" })).toHaveAttribute("href", /^mailto:bantuan@bukalaris\.test\?subject=/);
    expect(await noOverflow(page)).toBe(true);
  }
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await sql`update store set status = 'suspended' where slug = ${shop.slug}`;
  } finally {
    await sql.end();
  }
  await page.goto("/seller");
  await expect(page.getByRole("heading", { name: /sedang ditangguhkan/ })).toBeVisible();
  await expect(contact.getByRole("link", { name: "WhatsApp Bukalaris" })).toBeInViewport();
  await expect(contact.getByRole("link", { name: "WhatsApp Bukalaris" })).toHaveAttribute("href", whatsapp);
  await evidence(page, info, "w2-suspended-contact");
});

test("C08: a starter page is a draft with blanks; it is refused until they are filled, and what was typed stays", async ({ page }, info) => {
  const shop = seedFixtureStore("w2-pages");
  await login(page, shop.email);
  await page.goto("/seller/pages/new");
  await expect(page.getByLabel("Judul halaman")).toHaveValue("");
  await page.getByRole("navigation", { name: "Mulai dari" }).getByRole("link", { name: "Pengembalian barang" }).click();
  await expect(page.getByLabel("Judul halaman")).toHaveValue("Pengembalian barang");
  await expect(page.getByLabel("Alamat link")).toHaveValue("kebijakan-pengembalian");
  await expect(page.getByLabel("Status")).toHaveCount(0);
  const body = page.getByRole("textbox", { name: "Isi", exact: true });
  await expect(body).toHaveValue(/\[ISI: /);
  await evidence(page, info, "w2-page-starter");
  await page.getByRole("button", { name: "Simpan draf" }).click();
  await expect(page.getByTestId("page-id")).toHaveText(/^[0-9]+$/);
  expect((await page.request.get(`/s/${shop.slug}/pages/kebijakan-pengembalian`)).status()).toBe(404);

  await body.fill("Hubungi toko paling lambat [ISI: berapa hari]. Kirim foto paket.");
  await page.getByRole("button", { name: "Simpan & terbitkan" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("[ISI: berapa hari]");
  await expect(body).toHaveValue("Hubungi toko paling lambat [ISI: berapa hari]. Kirim foto paket.");
  expect((await page.request.get(`/s/${shop.slug}/pages/kebijakan-pengembalian`)).status()).toBe(404);

  await body.fill("Hubungi toko paling lambat 3 hari. Kirim foto paket.");
  await page.getByRole("button", { name: "Simpan & terbitkan" }).click();
  await expect(page.getByRole("status")).toContainText("Halaman terbit");
  expect((await page.request.get(`/s/${shop.slug}/pages/kebijakan-pengembalian`)).status()).toBe(200);

  // A refused publish of the live page keeps the text as the draft and leaves the live address alone.
  const alert = page.locator("p[role=alert]");
  await openMore(page);
  await page.getByLabel("Alamat link").fill("retur");
  await body.fill("Paling lambat [ISI: berapa hari].");
  await page.getByRole("button", { name: "Simpan & terbitkan" }).click();
  await expect(alert).toContainText("Draf tersimpan, alamatnya tetap /pages/kebijakan-pengembalian.");
  await expect(body).toHaveValue("Paling lambat [ISI: berapa hari].");
  await expect(page.getByLabel("Alamat link")).toHaveValue("kebijakan-pengembalian");
  expect((await page.request.get(`/s/${shop.slug}/pages/retur`)).status()).toBe(404);
  const live = await page.request.get(`/s/${shop.slug}/pages/kebijakan-pengembalian`);
  expect(live.status()).toBe(200);
  expect(await live.text()).toContain("paling lambat 3 hari");

  // The same starter again proposes an address that is still free; a taken or reserved one does not cost the answers.
  for (const [typed, reason, kept] of [["kebijakan-pengembalian", "Alamat link sudah dipakai", "kebijakan-pengembalian-2"], ["cart", "dicadangkan", "kebijakan-pengembalian-3"]] as const) {
    await page.goto("/seller/pages/new?mulai=pengembalian");
    await expect(page.getByLabel("Alamat link")).toHaveValue(kept);
    await page.getByLabel("Alamat link").fill(typed);
    await body.fill(`Jawaban untuk ${typed}`);
    await page.getByRole("button", { name: "Simpan draf" }).click();
    await expect(alert).toContainText(reason);
    await expect(alert).toContainText(`Draf tersimpan di alamat /pages/${kept}.`);
    await expect(page.getByTestId("page-id")).toHaveText(/^[0-9]+$/);
    await expect(body).toHaveValue(`Jawaban untuk ${typed}`);
  }
});

test("C24: the Pesanan row and the page title follow new orders while the tab is open", async ({ page, request }) => {
  expect((await request.get("/seller/waiting")).status()).toBe(401);
  const shop = seedFixtureStore("w2-live");
  await login(page, shop.email);
  const answer = await page.request.get("/seller/waiting");
  expect(answer.headers()["cache-control"]).toContain("no-store");
  const { store, ...rest } = (await answer.json()) as { store: number };
  expect(store).toBeGreaterThan(0);
  expect(rest).toEqual({ counts: { "/seller/orders": 0, "/seller/affiliates": 0 }, late: { late: 0, veryLate: 0 } });

  let asked = 0;
  let orders = 2;
  let from = store;
  await page.route("**/seller/waiting", (route) => {
    asked++;
    return route.fulfill({ json: { store: from, counts: { "/seller/orders": orders, "/seller/affiliates": 1 } } });
  });
  await page.clock.install();
  await page.goto("/seller/settings", { waitUntil: "networkidle" });
  await expect(page).toHaveTitle(/^Pengaturan/);
  await page.clock.runFor(50_000);
  expect(asked).toBe(0);
  await page.clock.runFor(15_000);
  await expect(page).toHaveTitle(/^\(2\) Pengaturan/);
  expect(asked).toBe(1);
  await inMenu(page, async () => {
    await expect(nav(page).getByText("2 pesanan perlu tindakan")).toBeAttached();
    await expect(nav(page).getByText("1 pendaftaran afiliasi menunggu")).toBeAttached();
    // Another page of the console keeps the count in front of its own title.
    await nav(page).getByRole("link", { name: "Bantuan", exact: true }).click();
    await expect(page).toHaveTitle(/^\(2\) Bantuan/);
  });

  // A hidden tab does not ask; back in view it asks at once when its counts are older than a minute.
  const visibility = (state: string) =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await visibility("hidden");
  const before = asked;
  await page.clock.runFor(180_000);
  expect(asked).toBe(before);
  orders = 0;
  await visibility("visible");
  await page.clock.runFor(1_000);
  await expect.poll(() => asked).toBe(before + 1);
  await expect(page).toHaveTitle(/^Bantuan/);

  // Another tab switched the store: its counts do not appear under this store's name.
  orders = 7;
  from = store + 1;
  await page.clock.runFor(61_000);
  await expect.poll(() => asked).toBe(before + 2);
  await page.clock.runFor(1_000);
  await expect(page).toHaveTitle(/^Bantuan/);
  from = store;
  await page.clock.runFor(61_000);
  await expect(page).toHaveTitle(/^\(7\) Bantuan/);
});

test("a store that can no longer be opened is named once, and the page says which store is open instead", async ({ page }) => {
  const one = seedFixtureStore("w2-moved");
  await login(page, one.email);
  await page.goto("/seller");
  await expect(page.getByTestId("store-moved")).toHaveCount(0);
  // The browser still remembers a store this account has no part in.
  await page.context().addCookies([{ name: "__Host-bl_store", value: "999999", url: new URL(page.url()).origin.replace("http:", "https:"), secure: true }]);
  await page.goto("/seller/orders");
  await expect(page.getByTestId("store-moved")).toContainText(`Kamu sekarang di ${one.name}.`);
  await page.getByRole("button", { name: "Mengerti" }).click();
  await expect(page).toHaveURL(/\/seller/);
  await expect(page.getByTestId("store-moved")).toHaveCount(0);
  await page.goto("/seller/orders");
  await expect(page.getByTestId("store-moved")).toHaveCount(0);
});

test("F-11: switching the store keeps the page and drops what was typed for the store before", async ({ page }) => {
  const one = seedFixtureStore("w2-switch-a");
  const two = seedFixtureStore("w2-switch-b");
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await sql`insert into membership (store_id, user_id, role) select s.id, u.id, 'owner' from store s, "user" u where s.slug = ${two.slug} and u.email = ${one.email}`;
  } finally {
    await sql.end();
  }
  await login(page, one.email);
  await page.goto("/seller/settings");
  const name = page.locator("#name");
  await expect(name).toHaveValue(one.name);
  await name.fill("Belum disimpan");
  await switchStore(page, two.name);
  await expect(page).toHaveURL(/\/seller\/settings$/);
  await expect(name).toHaveValue(two.name);

  // A form left open in another tab for store B is refused after the switch back to A, and A keeps its name.
  const other = await page.context().newPage();
  await other.goto("/seller/settings");
  await expect(other.locator("#name")).toHaveValue(two.name);
  await switchStore(page, one.name);
  await expect(name).toHaveValue(one.name);
  await other.locator("#name").fill("Salah toko");
  await other.locator("#name").press("Enter");
  await expect(other.getByRole("alert").filter({ hasText: "Sesi formulir berubah" })).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(one.name);
});

test("C25: a landing page starts from a product and its public link is copied from the list", async ({ page, context, baseURL }, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/landing-pages/new");
  await page.getByLabel("Mulai dari").selectOption({ label: "Kaos Katun Basic" });
  await evidence(page, info, "w2-landing-from-product");
  await page.getByRole("button", { name: "Buat dan lanjut mengedit" }).click();
  await expect(page.getByTestId("draft-revision")).toHaveText("1");
  await expect(page.getByTestId("block-hero")).toBeVisible();
  await expect(page.getByTestId("block-order")).toBeVisible();
  const id = /landing-pages\/(\d+)/.exec(page.url())![1]!;
  await page.getByRole("button", { name: "Terbitkan", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Landing page terbit.");

  await page.goto("/seller/landing-pages?tab=published");
  const row = page.getByTestId("landing-page-row").filter({ has: page.locator(`a[href="/seller/landing-pages/${id}"]`) });
  await row.getByRole("button", { name: /^Aksi untuk/ }).click();
  await page.getByRole("menuitem", { name: "Salin tautan" }).click();
  await expect(row.getByText("Tersalin.")).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/lp\/kaos-katun-basic/);
  expect((await page.request.get(link)).status()).toBe(200);
});

test("T-201: one bar for orders that wait too long, red from 72 hours, on every page until they are handled", async ({ page }) => {
  const shop = seedFixtureStore("t201-bar");
  await login(page, shop.email);
  const { store } = (await (await page.request.get("/seller/waiting")).json()) as { store: number };
  let late: { late: number; veryLate: number } = { late: 2, veryLate: 0 };
  await page.route("**/seller/waiting", (route) => route.fulfill({ json: { store, counts: { "/seller/orders": late.late, "/seller/affiliates": 0 }, late } }));
  await page.clock.install();
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/seller/settings", { waitUntil: "networkidle" });
  const bar = page.getByTestId("late-orders");
  await expect(bar).toHaveCount(0);
  await page.clock.runFor(61_000);
  await expect(bar).toHaveAttribute("data-level", "48");
  await expect(bar).toContainText("2 pesanan menunggu lebih dari 2 hari");
  await expect(bar.getByRole("link", { name: "Lihat pesanan" })).toHaveAttribute("href", "/seller/orders?telat=48&sort=oldest");
  late = { late: 5, veryLate: 3 };
  await page.clock.runFor(61_000);
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveAttribute("data-level", "72");
  await expect(bar).toContainText("3 pesanan menunggu lebih dari 3 hari");
  await expect(bar.getByRole("link", { name: "5 pesanan lebih dari 2 hari" })).toHaveAttribute("href", "/seller/orders?telat=48&sort=oldest");
  await expect(bar.getByRole("link", { name: "Proses sekarang" })).toHaveAttribute("href", "/seller/orders?telat=72&sort=oldest");
  await bar.getByRole("link", { name: "5 pesanan lebih dari 2 hari" }).focus();
  await page.keyboard.press("Tab"); // the outline of the keyboard focus is white: the usual blue cannot be seen on red
  await expect(bar.getByRole("link", { name: "Proses sekarang" })).toHaveCSS("outline-color", "rgb(255, 255, 255)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  late = { late: 0, veryLate: 0 };
  await page.clock.runFor(61_000);
  await expect(bar).toHaveCount(0);

  // A lapsed subscription: nothing can be handled in a read-only Seller Admin, so the red bar leads to the subscription.
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`alter table store_subscription disable trigger store_subscription_guard`;
      await tx`update store_subscription set trial_ends_at = now() - interval '9 days', billing_anchor_date = ((now() - interval '9 days') at time zone 'Asia/Jakarta')::date where store_id = ${store}`;
      await tx`alter table store_subscription enable trigger store_subscription_guard`;
    });
  } finally {
    await sql.end();
  }
  late = { late: 3, veryLate: 3 };
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByTestId("billing-banner")).toContainText("hanya bisa dibaca");
  await page.clock.runFor(61_000);
  await expect(bar.getByRole("link", { name: "Proses sekarang" })).toHaveCount(0);
  await expect(bar.getByRole("link", { name: "Perpanjang langganan" })).toHaveAttribute("href", "/seller/billing");
  expect(await noOverflow(page)).toBe(true);
});
