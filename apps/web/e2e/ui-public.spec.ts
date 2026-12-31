import { expect, type Locator, type Page } from "@playwright/test";
import { DEV_PASSWORD, enrolTotpViaApi, expectCheckout, login, seedFixtureStore, test } from "./helpers";

/**
 * D-57 public Bukalaris pages: the platform home `/` (WEB-01) and the identity pages AU-01..AU-06 in one brand layout. Autocomplete
 * tokens and paste (WCAG 2.2 SC 3.3.8), the D-55 values on `.brand-ui` and never on a storefront or checkout, visible focus,
 * 24 px targets and no horizontal scroll at 320 px.
 */
const autocomplete = (field: Locator) => field.getAttribute("autocomplete");
/** A paste the page did not cancel: `dispatchEvent` returns false when any handler called `preventDefault()`. */
const pasteAllowed = (field: Locator) =>
  field.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "123456");
    return el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
/** Soft, so one run names every field that is wrong. */
const expectField = async (field: Locator, token: string) => {
  await expect(field).toBeVisible();
  const id = await field.evaluate((el) => `#${el.id} on ${location.pathname}`);
  expect.soft(await autocomplete(field), `autocomplete of ${id}`).toBe(token);
  expect.soft(await pasteAllowed(field), `paste into ${id}`).toBe(true);
};
const rootTokens = (page: Page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return { brandShell: document.querySelectorAll(".brand-ui").length, primary: root.getPropertyValue("--primary").trim(), canvas: root.getPropertyValue("--canvas").trim() };
  });
const BRAND = { brandShell: 1, primary: "#0068d6", canvas: "#ecf1fa" };
const STOREFRONT = { brandShell: 0, canvas: "" };
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** Every visible link, button, field and disclosure at least 24 × 24 CSS px (WCAG 2.2 SC 2.5.8). */
const smallTargets = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("a, button, input, summary")]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0 && (box.width < 24 || box.height < 24))
      .map(({ el, box }) => `${el.tagName.toLowerCase()} "${(el.textContent || el.id).trim()}" ${Math.round(box.width)}×${Math.round(box.height)}`),
  );
const PUBLIC = ["/", "/login", "/account/recovery", "/account/recovery/reset?token=ui2pub-not-a-token", "/invite/ui2pub-not-a-token", "/account/support-recovery/ui2pub-not-a-token", "/account/support-recovery/invalid"];

test("WEB-01: / is the brand page with the name, the tagline and a working Masuk link; login links to recovery", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Bukalaris" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Buka toko langsung laris");
  await expect(page.getByRole("main")).toContainText("Bukalaris tidak memegang uangmu dan tidak memotong hasil jualanmu.");
  await expect(page.getByRole("contentinfo").getByRole("img", { name: "Bukalaris" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toContainText("Buka Toko Langsung Laris");
  await expect(page.getByRole("contentinfo")).toContainText("CV Teknologi Memakmurkan Negeri");
  await page.getByRole("link", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL((u) => u.pathname === "/login");
  await expect(page.getByRole("heading", { name: "Masuk ke Bukalaris", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Lupa kata sandi?" }).click();
  await expect(page.getByRole("heading", { name: "Lupa kata sandi", level: 1 })).toBeVisible();
});

test("auth fields carry the right autocomplete tokens and accept paste, the TOTP and backup-code steps included (SC 3.3.8)", async ({ page, browser }) => {
  await page.goto("/login");
  await expectField(page.locator("#email"), "username");
  await expectField(page.locator("#password"), "current-password");
  // The show control changes only how the field is drawn; a form sent before the scripts run must not put the password in the URL.
  const show = page.getByRole("button", { name: "Tampilkan sandi" });
  await page.locator("#password").fill("contoh-123");
  await show.click();
  await expect(page.locator("#password")).toHaveAttribute("type", "text");
  await expect(show).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#password")).toHaveValue("contoh-123");
  await show.click();
  await expect(page.locator("#password")).toHaveAttribute("type", "password");
  await expect(page.locator("form", { has: page.locator("#password") })).toHaveAttribute("method", "post");
  await page.goto("/account/recovery");
  await expectField(page.locator("#email"), "email");
  await page.goto("/account/recovery/reset?token=ui2pub-not-a-token");
  await expectField(page.locator("#password"), "new-password");
  await expectField(page.locator("#confirm"), "new-password");

  const { email } = seedFixtureStore("ui2pub");
  await login(page, email);
  await page.goto("/account/security");
  await expectField(page.locator("#password"), "current-password");
  await enrolTotpViaApi(page, email);

  // A fresh browser signs in with password, then meets the second step.
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const p = await context.newPage();
    for (let attempt = 0; ; attempt++) {
      await p.goto("/login");
      await p.locator("#email").fill(email);
      await p.locator("#password").fill(DEV_PASSWORD);
      await p.getByRole("button", { name: "Masuk" }).click();
      const step = await Promise.race([
        p.getByLabel("Kode autentikator").waitFor().then(() => "totp" as const),
        p.getByText("Terlalu banyak percobaan").waitFor().then(() => "429" as const),
      ]);
      if (step === "totp") break;
      expect(attempt, "sign-in kept being rate limited").toBeLessThan(3);
      await p.waitForTimeout(11_000);
    }
    await expectField(p.locator("#code"), "one-time-code");
    await expect(p.locator("#code")).toHaveAttribute("inputmode", "numeric");
    await p.getByRole("button", { name: "Gunakan kode cadangan" }).click();
    await expect(p.getByLabel("Kode cadangan")).toBeVisible();
    await expectField(p.locator("#code"), "one-time-code");
  } finally {
    await context.close();
  }
});

test("public pages wear the D-55 values on .brand-ui; storefront, product page and checkout keep theirs (UI-1, UI-8, D-57)", async ({ page }) => {
  for (const path of PUBLIC) {
    await page.goto(path);
    expect(await rootTokens(page), path).toEqual(BRAND);
  }
  await page.goto("/s/toko-a");
  expect(await rootTokens(page), "storefront home").toMatchObject(STOREFRONT);
  expect((await rootTokens(page)).primary).not.toBe(BRAND.primary);
  await page.goto("/s/toko-a/produk/kaos-katun-basic");
  expect(await rootTokens(page), "product page").toMatchObject(STOREFRONT);
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Ayu");
  expect(await rootTokens(page), "checkout").toMatchObject(STOREFRONT);
  expect((await rootTokens(page)).primary).not.toBe(BRAND.primary);
});

test("public pages show one 2 px focus outline in the focus colour", async ({ page }) => {
  for (const [path, first] of [["/login", "#email"], ["/", "a[href='#konten']"]] as const) {
    await page.goto(path);
    await page.keyboard.press("Tab");
    await expect(page.locator(first)).toBeFocused();
    // Polled: `transition-colors` animates outline-color from the 50 % ring for 150 ms.
    const outline = () =>
      page.locator(first).evaluate((el) => {
        const s = getComputedStyle(el);
        return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
      });
    await expect.poll(outline, { message: path, timeout: 2_000 }).toBe("solid 2px rgb(0, 104, 214)");
  }
});

test("buyer pages: the store leads checkout and its tab; fields have a 3:1 boundary and a 2 px focus outline (UI-10, D-65, D-89)", async ({ page }) => {
  const outline = (selector: string) => () =>
    page.locator(selector).evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
    });
  // The storefront shell: the store name is the first stop after the skip link.
  await page.goto("/s/toko-a");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const menuButton = page.locator("header").getByRole("button", { name: "Buka menu" }); // on a phone page with the bottom bar it stands there (D-114)
  if (await menuButton.isVisible()) {
    await expect(menuButton).toBeFocused(); // on a phone the menu button stands before the name (D-95)
    await page.keyboard.press("Tab");
  }
  await expect(page.locator("header a").first()).toBeFocused();
  await expect.poll(outline("header a >> nth=0"), { timeout: 2_000 }).toBe("solid 2px rgb(23, 23, 23)");

  await page.goto("/s/toko-a/produk/kaos-katun-basic");
  await page.getByRole("button", { name: "Tambah ke keranjang" }).click();
  await page.getByRole("link", { name: "Checkout" }).click();
  await expectCheckout(page, "Toko Ayu");
  await expect(page).toHaveTitle("Checkout — Toko Ayu");
  await expect(page.getByText("Bukalaris Checkout")).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toContainText("Ditenagai Bukalaris");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Kebijakan Privasi" })).toHaveAttribute("href", /\/kebijakan-privasi$/);
  expect(await page.locator("#q").evaluate((el) => getComputedStyle(el).borderTopColor), "control boundary (--input)").toBe("rgb(133, 133, 133)");
  await page.getByTestId("buyer-store").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /^Kembali ke keranjang, / })).toBeFocused();
  await expect.poll(outline("header a >> nth=1"), { timeout: 2_000 }).toBe("solid 2px rgb(29, 78, 216)"); // the checkout's own blue (D-89)
});

test("public pages keep 24 px targets and reflow at 320 px without horizontal scroll", async ({ page }) => {
  const { email } = seedFixtureStore("ui2pub-fit");
  await login(page, email);
  for (const path of [...PUBLIC, "/account/security"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect.soft(await noOverflow(page), `${path}: horizontal scroll`).toBe(true);
    expect.soft(await smallTargets(page), `${path}: targets under 24 px`).toEqual([]);
  }
});
