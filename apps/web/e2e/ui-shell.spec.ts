import { expect, type Page } from "@playwright/test";
import { evidence, expectCheckout, inMenu, login, test } from "./helpers";

/**
 * D-55 / UI-7 admin shell: skip link, sidebar (wide) or labelled drawer (narrow) with the current location, capability-filtered
 * navigation, no horizontal scroll at 320 px, and the platform tokens kept out of the storefront, product page and checkout.
 */
const menuButton = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });
const nav = (page: Page, name: string) => page.getByRole("navigation", { name, exact: true });
const narrow = (page: Page) => page.viewportSize()!.width < 1024;
// The layout viewport (clientWidth), not innerWidth: with isMobile the browser may zoom out to fit wide content.
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** Every visible link and button of the top bar inside the viewport and clear of the others (a squeezed bar overlaps without scrolling). */
const barFits = (page: Page) =>
  page.locator("header[data-shell-bar]").evaluate((bar) => {
    const width = document.documentElement.clientWidth;
    const boxes = [...bar.querySelectorAll("a, button")].map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0);
    const apart = (a: DOMRect, b: DOMRect) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
    return boxes.every((a, i) => a.left >= -0.5 && a.right <= width + 0.5 && boxes.every((b, j) => j <= i || apart(a, b)));
  });
/**
 * The storefront's root tokens against a `.storefront-tokens` probe, which carries the storefront values from the same rule
 * (`:root, .storefront-tokens`): any admin token on the root makes them differ. Compared as built (the CSS minifier rewrites
 * oklch() to lab()), so no literal colour is pinned here. Admin-only tokens must be absent.
 */
const storefrontTokens = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "storefront-tokens";
    document.body.append(probe);
    const root = getComputedStyle(document.documentElement);
    const own = getComputedStyle(probe);
    const names = ["--background", "--foreground", "--primary", "--primary-foreground", "--muted", "--muted-foreground", "--border", "--input", "--ring", "--radius"];
    const differs = names.filter((n) => root.getPropertyValue(n).trim() !== own.getPropertyValue(n).trim());
    probe.remove();
    return { adminShell: document.querySelectorAll(".admin-ui").length, differs, adminOnly: ["--canvas", "--nav-marker", "--shell"].map((n) => root.getPropertyValue(n).trim()).join("") };
  });
const STOREFRONT = { adminShell: 0, differs: [], adminOnly: "" };
/** Top bar colour and location marker: how the two consoles tell themselves apart. */
const look = (page: Page) =>
  page.evaluate(() => ({ bar: getComputedStyle(document.querySelector("header[data-shell-bar]")!).backgroundColor, marker: getComputedStyle(document.documentElement).getPropertyValue("--nav-marker").trim() }));

test("skip link: the first Tab lands on it and Enter moves focus into main", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Lewati ke konten utama" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("main");
});

test("navigation: a sidebar on wide screens, a labelled drawer on narrow ones that closes on Escape and returns focus; the current location is marked", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/orders");
  await expect(page.getByRole("heading", { name: "Pesanan", level: 1 })).toBeVisible();
  await expect(page.getByText("Toko Ayu · Pemilik")).toBeVisible(); // store context stays outside the drawer
  const current = nav(page, "Seller").getByRole("link", { name: "Pesanan", exact: true });
  if (!narrow(page)) {
    await expect(menuButton(page)).toBeHidden();
    await expect(current).toBeVisible();
    await expect(current).toHaveAttribute("aria-current", "page");
    const side = (await nav(page, "Seller").boundingBox())!;
    const main = (await page.getByRole("main").boundingBox())!;
    expect(side.x + side.width).toBeLessThanOrEqual(main.x + 1); // beside the content, not above it
    await evidence(page, info, "ui-shell-sidebar");
    return;
  }
  await expect(nav(page, "Seller")).toBeHidden();
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(nav(page, "Seller")).toBeVisible();
  await expect(current).toBeVisible();
  await expect(current).toHaveAttribute("aria-current", "page");
  expect(await noOverflow(page)).toBe(true);
  await evidence(page, info, "ui-shell-drawer");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("#shell-nav"))).toBe(true); // Tab moves into the drawer
  await page.keyboard.press("Escape");
  await expect(nav(page, "Seller")).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  // Following a link inside the drawer closes it on the next page.
  await menuButton(page).click();
  await nav(page, "Seller").getByRole("link", { name: "Produk", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();
  await expect(nav(page, "Seller")).toBeHidden();
});

test("the drawer opened before the scripts are ready stays open once they are", async ({ page }) => {
  test.skip(!narrow(page), "the sidebar is always visible on wide screens");
  await login(page, "owner-a@bukalaris.local");
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  // Scripts only: a held stylesheet would keep the page from being drawn at all.
  await page.route(/\/_next\/static\/.*\.js(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/seller/orders", { waitUntil: "commit" });
  await menuButton(page).click();
  await expect(nav(page, "Seller")).toBeVisible();
  release();
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => Object.keys(document.querySelector("#shell-nav") ?? {}).some((k) => k.startsWith("__reactProps"))); // hydrated
  await expect(nav(page, "Seller")).toBeVisible();
});

test("navigation without JavaScript: the sidebar, or the drawer opened by the browser itself (popovertarget), still leads everywhere", async ({ page, browser, baseURL }) => {
  await login(page, "owner-a@bukalaris.local");
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: page.viewportSize() ?? undefined, storageState: await page.context().storageState() });
  try {
    const p = await context.newPage();
    await p.goto("/seller/orders");
    const current = nav(p, "Seller").getByRole("link", { name: "Pesanan", exact: true });
    if (narrow(p)) {
      await expect(nav(p, "Seller")).toBeHidden();
      await menuButton(p).click();
    }
    await expect(current).toBeVisible();
    await expect(current).toHaveAttribute("aria-current", "page");
    await nav(p, "Seller").getByRole("link", { name: "Produk", exact: true }).click();
    await expect(p.getByRole("heading", { name: "Produk", level: 1 })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("capability filtering: staff never see the owner-only items; a seller gets no Owner console navigation", async ({ page }) => {
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/shipping");
  await inMenu(page, () => expect(nav(page, "Seller").locator("a[data-nav-section]")).toHaveText(["Ringkasan", "Pesanan", "Produk", "Pelanggan", "Promosi", "Analitik", "Tema", "Halaman", "Gambar", "Navigasi", "Plugin", "Pengaturan", "Bantuan"]));
  await page.goto("/seller/settings");
  await inMenu(page, () => expect(nav(page, "Seller").getByRole("list", { name: "Menu Pengaturan" }).getByRole("link")).toHaveText(["Pengiriman", "Anggota", "Langganan", "Data pembeli"]));
  await page.goto("/admin");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Akses ditolak.");
  await expect(page.locator("#shell-nav")).toHaveCount(0); // not rendered at all, not merely hidden
  await expect(page.locator("button[popovertarget]")).toHaveCount(0);
});

test("capability filtering: the store owner sees the owner-only items in the same menu", async ({ page }) => {
  await login(page, "owner-a@bukalaris.local");
  await page.goto("/seller/shipping");
  await inMenu(page, () => expect(nav(page, "Seller").locator("a[data-nav-section]")).toHaveText(["Ringkasan", "Pesanan", "Produk", "Pelanggan", "Promosi", "Keuangan", "Analitik", "Pemasaran", "Tema", "Halaman", "Gambar", "Navigasi", "Plugin", "Pengaturan", "Bantuan"]));
  await page.goto("/seller/settings");
  await inMenu(page, () => expect(nav(page, "Seller").getByRole("list", { name: "Menu Pengaturan" }).getByRole("link")).toHaveText(["Pengiriman", "Akun & rekening", "Domain", "Anggota", "Langganan", "Data pembeli"]));
  // Seller Admin look (compare the Owner console test): blue top bar, blue location marker (D-92).
  expect(await look(page)).toEqual({ bar: "rgb(0, 91, 191)", marker: "#0068d6" });
});

test("Owner console reads differently from Seller Admin at a glance: dark top bar, brand, ink location marker", async ({ page }, info) => {
  await login(page, "admin@bukalaris.local", "/admin");
  const bar = page.locator("header[data-shell-bar]");
  await expect(bar.getByText("Owner", { exact: true })).toBeVisible();
  expect(await look(page)).toEqual({ bar: "rgb(41, 47, 76)", marker: "#292f4c" });
  expect(await noOverflow(page)).toBe(true);
  await evidence(page, info, "ui-shell-owner");
  await page.goto("/admin/stores");
  await inMenu(page, () => expect(nav(page, "Owner console").getByRole("link", { name: "Daftar toko" })).toHaveAttribute("aria-current", "page"));
});

test("no horizontal scroll at any width on the seller overview and orders, with the drawer open or closed", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  for (const path of ["/seller", "/seller/orders"]) {
    await page.goto(path);
    expect(await noOverflow(page), path).toBe(true);
    expect(await barFits(page), `${path}: top bar`).toBe(true);
    await inMenu(page, async () => expect(await noOverflow(page), `${path} with the drawer`).toBe(true));
  }
  await page.goto("/seller");
  await evidence(page, info, "ui-shell-seller-overview");
});

test("storefront home, product page and checkout keep the platform tokens out (UI-1, UI-8)", async ({ page }) => {
  await page.goto("/s/toko-a");
  expect(await storefrontTokens(page)).toEqual(STOREFRONT);
  await page.goto("/s/toko-a/products/kaos-katun-basic");
  expect(await storefrontTokens(page)).toEqual(STOREFRONT);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Ayu");
  expect(await storefrontTokens(page)).toEqual(STOREFRONT);

  // The admin shell does get them: the same check on a Seller Admin page finds every token replaced, except the surface white that both
  // sets share (D-55, D-65).
  await login(page, "owner-a@bukalaris.local");
  const admin = await storefrontTokens(page);
  expect(admin.adminShell).toBe(1);
  expect(admin.differs).toEqual(["--foreground", "--primary", "--primary-foreground", "--muted", "--muted-foreground", "--border", "--input", "--ring", "--radius"]);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim())).toBe("#0068d6");
});
