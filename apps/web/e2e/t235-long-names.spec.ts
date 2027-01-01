import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import { login, test } from "./helpers";

/** T-235: a name of 188 characters without a space must not widen a page. The names are put back afterwards: other specs share the store. */
const NAME = "Kaos".repeat(47);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), page.url()).toBeLessThanOrEqual(0);

const db = <T>(body: string): T => {
  const script = `
    import { createDb } from "./src/client.ts";
    import { sellerContext } from "./src/platform/scoped.ts";
    import { createCollection } from "./src/storefront/content.ts";
    import { createLandingPageFromProduct } from "./src/storefront/landing.ts";
    const admin = createDb(process.env.E2E_DATABASE_URL);
    const app = createDb(process.env.E2E_APP_DATABASE_URL ?? process.env.E2E_DATABASE_URL);
    const q = (text, values) => admin.$client.unsafe(text, values);
    const out = await (async () => { ${body} })();
    await admin.$client.end();
    await app.$client.end();
    console.log("@@" + JSON.stringify(out ?? null));
  `;
  const out = execFileSync("node", ["--input-type=module", "-e", script], { cwd: resolve(process.cwd(), "../../packages/db"), env: process.env, encoding: "utf8" });
  return JSON.parse(out.slice(out.lastIndexOf("@@") + 2)) as T;
};

test("a very long name without a space stays inside the screen", async ({ page }) => {
  const made = db<{ productId: number; title: string; collectionId: number; pageId: number }>(`
    const [u] = await q("select id from \\"user\\" where email = 'owner-a@bukalaris.local'");
    const { scope } = await sellerContext(app, u.id);
    const [p] = await q("select id, title from product where store_id = $1 and slug = 'kaos-katun-basic'", [scope.storeId]);
    await q("update product set title = $1 where id = $2", [${JSON.stringify(NAME)}, p.id]);
    const collectionId = await createCollection(scope, { title: ${JSON.stringify(NAME)}, slug: "nama-panjang", description: "", status: "published", productIds: [Number(p.id)] });
    const pageId = await createLandingPageFromProduct(scope, Number(p.id));
    return { productId: Number(p.id), title: p.title, collectionId, pageId };
  `);
  try {
    await page.goto("/s/toko-a/produk/kaos-katun-basic");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(NAME);
    await fits(page);
    await login(page, "owner-a@bukalaris.local");
    await page.goto("/seller/navigation");
    await expect(page.getByRole("main")).toContainText(NAME);
    await fits(page);
    await page.goto(`/seller/landing-pages/${made.pageId}/preview`);
    await expect(page.locator("body")).toContainText(NAME);
    await fits(page);
  } finally {
    db(`
      await q("update product set title = $1 where id = $2", [${JSON.stringify(made.title)}, ${made.productId}]);
      await q("update collection set title = 'Koleksi uji', status = 'draft' where id = $1", [${made.collectionId}]);
      await q("update landing_page set title = 'Halaman uji' where id = $1", [${made.pageId}]);
    `);
  }
});
