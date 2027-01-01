import { expect, type Page } from "@playwright/test";
import { test } from "./helpers";

const PUBLIC_PAGES = [
  { path: "/", titlePart: "Bukalaris" },
  { path: "/fitur", titlePart: "Fitur" },
  { path: "/fitur/pengiriman-cod", titlePart: "Pengiriman & COD" },
  { path: "/harga", titlePart: "Harga" },
  { path: "/cara-mulai", titlePart: "Cara Mulai" },
  { path: "/tentang", titlePart: "Tentang" },
  { path: "/kontak", titlePart: "Kontak" },
] as const;

const LEGAL_FOOTER_PATHS = ["/syarat-ketentuan", "/kebijakan-privasi", "/syarat-afiliasi"] as const;

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("every public page answers 200 with metadata, one h1, no horizontal scroll, and footer links", async ({ page }) => {
  for (const entry of PUBLIC_PAGES) {
    const res = await page.goto(entry.path);
    expect(res?.status(), entry.path).toBe(200);
    await expect(page, entry.path).toHaveTitle(new RegExp(entry.titlePart));

    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1, `${entry.path}: exactly one h1`).toHaveCount(1);
    await expect(h1, `${entry.path}: h1 visible`).toBeVisible();

    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical, `${entry.path}: canonical`).toBeTruthy();

    const ogTitle = await page.locator('meta[property="og:title"]').getAttribute("content");
    expect(ogTitle, `${entry.path}: og:title`).toBeTruthy();

    expect(await noOverflow(page), `${entry.path}: no sideways scroll`).toBe(true);

    const footer = page.getByRole("contentinfo");
    await expect(footer, `${entry.path}: slogan in footer`).toContainText("Buka Toko Langsung Laris");
    for (const legalPath of LEGAL_FOOTER_PATHS) {
      await expect(footer.locator(`a[href="${legalPath}"]`), `${entry.path}: footer link ${legalPath}`).toBeVisible();
    }
  }
});

test("pricing page displays base prices, PPN 11% notes, and totals with PPN", async ({ page }) => {
  await page.goto("/harga");
  const main = page.getByRole("main");
  for (const text of [
    "Rp125.000",
    "Rp360.000",
    "Rp690.000",
    "Rp1.250.000",
    "belum termasuk PPN 11%",
    "Rp138.750",
    "Rp399.600",
    "Rp765.900",
    "Rp1.387.500",
  ]) {
    await expect(main).toContainText(text);
  }
});

test("navigation menu works by keyboard on narrow (320 px) and wide viewports", async ({ page }) => {
  // A slow phone: the menu may not take the focus back from the link the visitor has moved to.
  await page.addInitScript(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) => frame(() => setTimeout(() => run(performance.now()), 150));
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  expect(await noOverflow(page), "320 px home overflow").toBe(true);

  const toggle = page.getByRole("button", { name: "Buka menu navigasi" });
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await page.keyboard.press("Enter");

  const mobileNav = page.locator("#site-mobile-nav");
  await expect(mobileNav).toBeVisible();
  await expect(mobileNav.getByRole("link", { name: "Fitur" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(mobileNav).toBeHidden();
  await expect(toggle).toBeFocused();

  // Open again via keyboard and navigate to /harga
  await page.keyboard.press("Enter");
  await mobileNav.getByRole("link", { name: "Harga" }).focus();
  await page.waitForTimeout(300);
  await expect(mobileNav.getByRole("link", { name: "Harga" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/harga$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noOverflow(page), "320 px harga overflow").toBe(true);

  // Wide viewport shows inline primary nav and active state
  await page.setViewportSize({ width: 1440, height: 900 });
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link", { name: "Harga" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Kontak" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/kontak$/);
  await expect(nav.getByRole("link", { name: "Kontak" })).toHaveAttribute("aria-current", "page");
});

test("the home page puts the visitor's shop name everywhere, runs one COD order to the end, and is complete without JavaScript (T-230)", async ({ page, browser }, info) => {
  await page.goto("/");
  await page.getByLabel("Nama toko").fill('Kopi <b>Senja</b> & Kue');
  const hero = page.locator("#beranda");
  await expect(hero).toContainText("Kopi <b>Senja</b> & Kue"); // text, never markup
  await expect(hero).toContainText("kopi-b-senja-b-kue.bukalaris.id");
  // P1-1: no WhatsApp link in hero; single WhatsApp CTA lives in #undangan closing band and receives the typed shop name.
  await expect(hero.locator('a[href*="wa.me"]')).toHaveCount(0);
  const invite = await page.locator("#undangan").getByRole("link", { name: "Chat WhatsApp" }).getAttribute("href");
  expect(new URL(invite!).searchParams.get("text")).toContain('"Kopi <b>Senja</b> & Kue"');
  await page.getByRole("button", { name: "Buka toko" }).click();
  await expect(page.getByRole("button", { name: "Toko buka" })).toHaveAttribute("aria-pressed", "true");

  const cod = page.locator("#simulasi-cod");
  for (const text of ["Siapkan uang tunai pas", "CONTOH-8421", "Kurir sampai di rumah Sinta.", "Bukalaris tidak memotong apa pun."]) {
    await cod.getByRole("button", { name: "Tahap berikutnya" }).click();
    await expect(cod).toContainText(text);
  }
  await cod.getByRole("button", { name: "Ulangi simulasi" }).click();
  await expect(cod).toContainText("Menunggu konfirmasi");
  for (const theme of ["Minimalis", "Galeri"]) {
    await page.locator("#tiga-tema").getByRole("button", { name: theme }).click();
    await expect(page.locator("#tiga-tema")).toContainText("Kopi <b>Senja</b> & Kue");
    expect(await noOverflow(page), theme).toBe(true);
  }

  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: info.project.use.baseURL });
  const plain = await context.newPage();
  await plain.goto("/");
  await expect(plain.locator("#simulasi-cod")).toContainText("Menunggu konfirmasi");
  await expect(plain.locator("#harga")).toContainText("Rp138.750");
  await expect(plain.getByRole("button", { name: "Tahap berikutnya" })).toBeHidden();
  await expect(plain.getByRole("link", { name: "Chat WhatsApp" })).toBeVisible();
  await context.close();
});
