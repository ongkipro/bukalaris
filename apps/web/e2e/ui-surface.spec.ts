import { expect, type Page } from "@playwright/test";
import { evidence, inMenu, login, test } from "./helpers";

/**
 * D-88: every row of a console menu opens a page, and no page draws a box inside a box. A box is an element at least 160 by 40 px with a visible
 * border on three sides or more; fields, buttons, links and table cells are not boxes.
 */
const surface = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 160 || r.height < 40 || e.matches("input,select,textarea,button,a,label,th,td,tr,table")) return false;
      const s = getComputedStyle(e);
      const drawn = (w: string, style: string, color: string) => parseFloat(w) > 0 && style !== "none" && !/^rgba\(.*, 0\)$/.test(color);
      return [drawn(s.borderTopWidth, s.borderTopStyle, s.borderTopColor), drawn(s.borderRightWidth, s.borderRightStyle, s.borderRightColor), drawn(s.borderBottomWidth, s.borderBottomStyle, s.borderBottomColor), drawn(s.borderLeftWidth, s.borderLeftStyle, s.borderLeftColor)].filter(Boolean).length >= 3;
    };
    const main = document.querySelector("main")!;
    const nested: string[] = [];
    for (const e of main.querySelectorAll("*")) {
      if (!box(e)) continue;
      for (let up = e.parentElement; up && up !== main; up = up.parentElement) if (box(up)) { nested.push((e.textContent ?? "").trim().slice(0, 60)); break; }
    }
    return { nested, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });

const CONSOLES = [
  { who: "owner-a@bukalaris.local", home: "/seller", menu: "Seller", least: 25 },
  { who: "admin@bukalaris.local", home: "/admin", menu: "Owner console", least: 10 },
] as const;

for (const { who, home, menu, least } of CONSOLES) {
  test(`${menu}: every menu row opens a page without a box inside a box`, async ({ page }, info) => {
    test.setTimeout(360_000); // about forty pages, each loaded once
    await login(page, who, home);
    await page.goto(home);
    const hrefs = await inMenu(page, async () => {
      const nav = page.getByRole("navigation", { name: menu, exact: true });
      // Open every section first: a closed one keeps its rows out of the page.
      const closed = nav.locator('button[aria-expanded="false"]');
      for (let n = await closed.count(); n > 0; n--) {
        await closed.first().click();
        await expect(closed).toHaveCount(n - 1);
      }
      return [...new Set(await nav.locator("a[href]").evaluateAll((all) => all.map((a) => a.getAttribute("href")!)))];
    });
    expect(hrefs.length).toBeGreaterThanOrEqual(least);
    for (const href of hrefs) {
      const res = await page.goto(href);
      expect.soft(res?.status(), href).toBe(200);
      await expect.soft(page.locator("h1:not([inert] *)"), href).toHaveCount(1); // the theme page draws the store as a picture (`inert`)
      expect.soft(await surface(page), href).toEqual({ nested: [], overflow: expect.any(Number) });
    }
    await page.goto(home);
    await evidence(page, info, `ui-surface-${home.slice(1)}`);
  });
}
