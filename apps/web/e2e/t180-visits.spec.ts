import { expect } from "@playwright/test";
import postgres from "postgres";
import { seedFixtureStore, test } from "./helpers";

// T-180 (D-96): POST /api/visits and the browser's half of it. The counters themselves are tested in packages/db/test/t180-traffic.test.ts.
test("one tab session counts one visit, a reload none, and refused traffic counts nothing", async ({ page, request }) => {
  const { slug } = seedFixtureStore("kunjungan");
  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const totals = async () => (await sql`select t.source, t.device, t.visits::int as visits, t.checkout_visits::int as checkouts from store_traffic_daily t join store s on s.id = t.store_id where s.slug = ${slug} order by t.source`).map((r) => ({ ...r }));
  try {
    await page.goto(`/s/${slug}?utm_source=instagram`);
    const phoneOrDesktop = "desktop"; // the projects differ in width, not in browser string
    await expect.poll(totals).toEqual([{ source: "social", device: phoneOrDesktop, visits: 1, checkouts: 0 }]);
    await page.reload();
    await page.goto(`/s/${slug}/keranjang`);
    await page.waitForLoadState("networkidle");
    expect(await totals()).toEqual([{ source: "social", device: phoneOrDesktop, visits: 1, checkouts: 0 }]);

    const agent = "Mozilla/5.0 (Linux; Android 13; CUBOT X50) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
    const send = async (body: unknown, headers: Record<string, string> = {}) =>
      (await request.post("/api/visits", { data: typeof body === "string" ? Buffer.from(body) : body, headers: { "content-type": "application/json", "user-agent": agent, ...headers } })).status();
    const visit = { store: slug, step: "visit", source: "search" };
    expect(await send(visit, { "user-agent": "Googlebot/2.1" })).toBe(204);
    expect(await send(visit, { "sec-fetch-site": "cross-site" })).toBe(204);
    expect(await send({ ...visit, store: "toko-yang-tidak-ada" })).toBe(204);
    for (const bad of ["{", "null", { ...visit, source: "radio" }, { ...visit, extra: 1 }, { ...visit, store: "../x" }, { ...visit, pad: "x".repeat(600) }]) expect(await send(bad), JSON.stringify(bad).slice(0, 80)).toBe(400);
    expect(await totals()).toHaveLength(1);
    expect(await send(visit)).toBe(204);
    expect(await totals()).toEqual([{ source: "search", device: "phone", visits: 1, checkouts: 0 }, { source: "social", device: phoneOrDesktop, visits: 1, checkouts: 0 }]);
  } finally {
    await sql.end();
  }
});
