import { expect } from "@playwright/test";
import { test } from "./helpers";

// T-125: the E2E browser never reaches the real pixel providers (playwright.config.ts `--host-resolver-rules`).
// A spec that needs a pixel script fulfils it with `page.route` (signals.spec.ts), which runs before name resolution.
test("the E2E browser cannot reach the real pixel provider hosts", async ({ page }) => {
  await page.goto("/api/health");
  const reached = await page.evaluate(async (urls) => {
    const out: Record<string, boolean> = {};
    for (const url of urls) out[url] = await fetch(url, { mode: "no-cors" }).then(() => true, () => false);
    return out;
  }, ["https://analytics.tiktok.com/i18n/pixel/events.js", "https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6", "https://connect.facebook.net/en_US/fbevents.js", "https://www.googletagmanager.com/gtag/js"]);
  for (const [url, ok] of Object.entries(reached)) expect(ok, url).toBe(false);
});

test("a route-fulfilled pixel script still loads", async ({ page }) => {
  await page.route("https://analytics.tiktok.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "window.__t125 = 1;" }));
  await page.goto("/api/health");
  await page.addScriptTag({ url: "https://analytics.tiktok.com/i18n/pixel/events.js" }).catch(() => undefined);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __t125?: number }).__t125)).toBe(1);
});

// T-151: the TikTok pixel's IPv6 enrichment beacon is in connect-src. In this browser the request then fails on name resolution, never on the
// policy; a host outside the list is the control that proves the page reports violations at all.
test("the CSP lets the TikTok pixel's IPv6 beacon through and still blocks an unlisted host", async ({ page }) => {
  await page.goto("/");
  const violations = (url: string) =>
    page.evaluate(async (u) => {
      const seen: string[] = [];
      const record = (e: SecurityPolicyViolationEvent) => seen.push(`${e.violatedDirective} ${e.blockedURI}`);
      document.addEventListener("securitypolicyviolation", record);
      await fetch(u, { mode: "no-cors" }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 250)); // the violation event is queued as a task
      document.removeEventListener("securitypolicyviolation", record);
      return seen;
    }, url);
  expect(await violations("https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6")).toEqual([]);
  expect((await violations("https://beacon.example/collect")).join(" ")).toMatch(/^connect-src https:\/\/beacon\.example/);
});
