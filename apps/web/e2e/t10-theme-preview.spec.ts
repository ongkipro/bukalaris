import { expect } from "@playwright/test";
import { evidence, login, seedFixtureStore, test } from "./helpers";

// T-10 / SC-10 theme preview before publish (D-56). Store A comes from the seed (owner-a, staff-a, products); the fixture store
// owns its theme, so the saving and the public-storefront tests never change a shared store.
// Seed dependency: toko-a has at least one published product (global-setup seed); nothing here depends on content.spec.

const shellWidth = (page: import("@playwright/test").Page) => page.locator("[data-testid=theme-preview] .sf-shell").evaluate((el) => el.getBoundingClientRect().width);

test("owner previews both themes with the store's own catalog; nothing in the frame can be used", async ({ page }, info) => {
  await login(page, "owner-a@bukalaris.local");
  const publicTitles = await (async () => {
    const r = await page.request.get("/s/toko-a");
    return [...(await r.text()).matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
  })();
  expect(publicTitles.length).toBeGreaterThan(0);

  await page.goto("/seller/settings");
  await page.getByTestId("settings-preview-mobile").click();
  await expect(page).toHaveURL(/\/seller\/settings\/preview\?theme=mobile$/);
  const frame = page.getByTestId("theme-preview");
  await expect(frame).toHaveAttribute("data-preview-theme", "mobile");
  await expect(frame.locator("[data-theme=mobile]")).toHaveCount(1);
  expect(await shellWidth(page)).toBeLessThanOrEqual(480);
  await expect(frame.getByRole("heading", { level: 3 }).first()).toHaveText(publicTitles[0]!);
  // D-55: the frame carries the storefront tokens, as buyers see the shop, not the admin palette of the page around it.
  const tokens = await frame.evaluate((el) => {
    const probe = document.body.appendChild(document.createElement("div"));
    probe.className = "storefront-tokens";
    const read = (n: Element) => ["--background", "--foreground", "--primary"].map((k) => getComputedStyle(n).getPropertyValue(k).trim()).join("|");
    const out = { frame: read(el), store: read(probe), admin: read(document.documentElement) };
    probe.remove();
    return out;
  });
  expect(tokens.admin, "the admin palette differs from the storefront tokens").not.toBe(tokens.store);
  expect(tokens.frame, "the preview frame uses the storefront tokens").toBe(tokens.store);
  await evidence(page, info, "t10-preview-mobile");

  await page.getByTestId("preview-theme-responsive").click();
  await expect(frame).toHaveAttribute("data-preview-theme", "responsive");
  await expect(frame.locator("[data-theme=responsive]")).toHaveCount(1);
  await expect(frame.getByRole("heading", { level: 3 }).first()).toHaveText(publicTitles[0]!);
  if (info.project.name === "desktop") expect(await shellWidth(page)).toBeGreaterThan(480);
  // The frame is inert: links, search, cart and checkout inside it cannot be reached or activated.
  await expect(frame).toHaveJSProperty("inert", true);
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
  await evidence(page, info, "t10-preview-responsive");

  // An unknown value never reaches the page: the saved theme is drawn.
  await page.goto("/seller/settings/preview?theme=%3Cscript%3E");
  await expect(page.getByTestId("theme-preview")).toHaveAttribute("data-preview-theme", /^(responsive|mobile)$/);
});

test("preview is for the owner of the store only", async ({ page, browser }) => {
  // Signed out: the seller surface sends the visitor to login.
  await page.goto("/seller/settings/preview?theme=mobile");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("theme-preview")).toHaveCount(0);

  // Staff of store A: the denied note, no storefront markup.
  await login(page, "staff-a@bukalaris.local");
  await page.goto("/seller/settings/preview?theme=mobile");
  await expect(page.getByTestId("preview-denied")).toBeVisible();
  await expect(page.getByTestId("theme-preview")).toHaveCount(0);

  // A member of store B sees store B only; a store named in the URL is ignored (the scope comes from the session).
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await login(p2, "owner-b@bukalaris.local");
  await p2.goto("/seller/settings/preview?theme=mobile&store=1&storeId=1&slug=toko-a");
  const frame = p2.getByTestId("theme-preview");
  await expect(frame).toBeVisible();
  await expect(frame.getByRole("link", { name: /Toko B/i }).first()).toBeVisible();
  expect(await frame.innerText()).not.toMatch(/Toko A/i);
  await other.close();
});

test("the public storefront ignores every preview input; saving still changes the theme", async ({ page }) => {
  const fx = seedFixtureStore("t10");
  const themeOf = async (url: string, init?: Parameters<typeof page.request.get>[1]) => {
    const html = await (await page.request.get(url, init)).text();
    return /data-theme="(\w+)"/.exec(html)?.[1];
  };
  expect(await themeOf(`/s/${fx.slug}`)).toBe("responsive");
  for (const q of ["?theme=mobile", "?preview=mobile", "?preview=1&theme=mobile", "?sf_theme=mobile", "?data-theme=mobile"])
    expect(await themeOf(`/s/${fx.slug}${q}`), q).toBe("responsive");
  expect(await themeOf(`/s/${fx.slug}`, { headers: { Cookie: "theme=mobile; bl_theme=mobile; preview_theme=mobile; __Host-bl_theme=mobile", "x-theme": "mobile", "x-preview-theme": "mobile" } })).toBe("responsive");
  // Even a signed-in owner's own browser sees the saved theme on the public page when asking for a preview there.
  await login(page, fx.email);
  await page.goto(`/s/${fx.slug}?theme=mobile`);
  await expect(page.locator(".sf")).toHaveAttribute("data-theme", "responsive");
  // Previewing does not save anything.
  await page.goto("/seller/settings/preview?theme=mobile");
  await expect(page.getByTestId("theme-preview")).toHaveAttribute("data-preview-theme", "mobile");
  expect(await themeOf(`/s/${fx.slug}`)).toBe("responsive");
  // Saving as before.
  await page.goto("/seller/settings");
  await page.getByRole("radio", { name: /Mobile/ }).check();
  await page.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByRole("status")).toHaveText("Tersimpan.");
  expect(await themeOf(`/s/${fx.slug}`)).toBe("mobile");
});
