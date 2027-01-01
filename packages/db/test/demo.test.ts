import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, like, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { verifyLedger } from "../src/ledger/verify.ts";
import { gatewayEnabled } from "../src/payments/gateway.ts";
import { sellerSetupChecklist } from "../src/payments/setup-checklist.ts";
import { sellerContext, storefrontScope } from "../src/platform/scoped.ts";
import { storefrontPromotions } from "../src/promotions/storefront.ts";
import { media, membership, order, ORDER_STATUSES, product, productReview, store, user } from "../src/schema.ts";
import { getStorefrontStore, publishedProductImages, sniffImage } from "../src/storefront/content.ts";
import { publishedMenus } from "../src/storefront/menus.ts";
import { productReviews } from "../src/storefront/reviews.ts";
import { DEMO_STORES } from "../src/demo/data.ts";
import { reviewTexts } from "../src/demo/reviews.ts";
import { demoAffiliatesOf } from "../src/demo/affiliate.ts";
import { TRAFFIC_DAYS } from "../src/demo/history.ts";
import { ensureDemoLogins } from "../src/demo/demo-login.ts";
import { seedDemo } from "../src/demo/seed-demo.ts";
import { admin, db, platform } from "./helpers.ts";

// Two stores cover both storefront themes (`responsive` and `mobile`) while keeping the test fast.
const stores = DEMO_STORES.slice(0, 2);
/** Past orders per store: enough for every past status, few enough to stay fast (the command line seeds `DemoStore.history`). */
const HISTORY = 48;
const IMAGES_DIR = fileURLToPath(new URL("../src/demo/images/", import.meta.url));
const mediaDir = await mkdtemp(join(tmpdir(), "bukalaris-demo-"));
const privateDir = await mkdtemp(join(tmpdir(), "bukalaris-demo-proof-"));
process.env.PRIVATE_MEDIA_DIR = privateDir; // proofs of transfer, for every test of this file
afterAll(() => Promise.all([mediaDir, privateDir].map((d) => rm(d, { recursive: true, force: true }))));

describe("demo images on disk", () => {
  it("provides a valid WebP for every active product (two angles for the first three), plus 3:1 banner and logo, within size budgets", async () => {
    let totalBytes = 0;
    const MAX_FILE = 120 * 1024;
    const MAX_TOTAL = 6 * 1024 * 1024;
    for (const s of DEMO_STORES) {
      const dir = join(IMAGES_DIR, s.slug);
      const active = s.products.filter((p) => !p.draft);
      const drafts = s.products.filter((p) => p.draft);
      for (const [i, p] of active.entries()) {
        const names = i < 3 ? [`${p.slug}.webp`, `${p.slug}-2.webp`] : [`${p.slug}.webp`];
        for (const name of names) {
          const full = join(dir, name);
          const bytes = await readFile(full);
          expect(bytes.byteLength, `${s.slug}/${name}`).toBeLessThanOrEqual(MAX_FILE);
          const info = sniffImage(bytes);
          expect(info, `${s.slug}/${name}`).toEqual({ mime: "image/webp", width: 1000, height: 1000 });
          totalBytes += bytes.byteLength;
        }
      }
      for (const d of drafts) {
        await expect(stat(join(dir, `${d.slug}.webp`))).rejects.toThrow();
      }
      const banner = await readFile(join(dir, "banner.webp"));
      expect(banner.byteLength, `${s.slug}/banner.webp`).toBeLessThanOrEqual(MAX_FILE);
      expect(sniffImage(banner), `${s.slug}/banner.webp`).toEqual({ mime: "image/webp", width: 1500, height: 500 });
      totalBytes += banner.byteLength;

      const story = s.story.title && !s.story.image.startsWith("lp-") ? [[s.story.image, 1200, 900] as const] : [];
      for (const [name, width, height] of [["lp-hero", 1200, 900], ["lp-detail", 1200, 900], ["lp-video", 1280, 720], ...story] as const) {
        const bytes = await readFile(join(dir, `${name}.webp`));
        expect(bytes.byteLength, `${s.slug}/${name}`).toBeLessThanOrEqual(MAX_FILE);
        expect(sniffImage(bytes), `${s.slug}/${name}`).toEqual({ mime: "image/webp", width, height });
        totalBytes += bytes.byteLength;
      }

      const logo = await readFile(join(dir, "logo.webp"));
      expect(logo.byteLength, `${s.slug}/logo.webp`).toBeLessThanOrEqual(MAX_FILE);
      const logoInfo = sniffImage(logo);
      expect(logoInfo?.mime, `${s.slug}/logo.webp`).toBe("image/webp");
      expect(logoInfo!.width).toBeGreaterThanOrEqual(128);
      totalBytes += logo.byteLength;
    }
    expect(totalBytes).toBeLessThanOrEqual(MAX_TOTAL);
  });
});

describe("demo seed", () => {
  it("runs without a payment gateway, seeds real images, logos, menus, promotions, reviews and orders, skips a second run, and cleans everything on --reset", async () => {
    vi.stubEnv("PAYMENT_GATEWAY", "");
    const downloads = stores.filter((s) => s.digital).length;
    const proofFiles = async () => (await readdir(privateDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).length;
    expect(gatewayEnabled()).toBe(false);

    const first = await seedDemo(platform, { mediaDir, stores, history: HISTORY, appDb: db, ownerDb: admin });
    expect(first.skipped).toBe(false);
    // The easy logins of a staging: made once, refused in production, and in the way of no reset below.
    const logins = await ensureDemoLogins(platform);
    expect(await ensureDemoLogins(platform)).toEqual(logins);
    expect(logins["demo@bukalaris.com"]).toHaveLength(stores.length);
    expect(logins["owner@bukalaris.com"]).toEqual(["console"]);
    const owned = await admin.select({ email: user.email, role: membership.role }).from(membership).innerJoin(user, eq(user.id, membership.userId)).where(like(user.email, "%@bukalaris.com"));
    expect(owned.filter((o) => o.email === "demo1@bukalaris.com")).toEqual([{ email: "demo1@bukalaris.com", role: "owner" }]);
    expect(owned).toHaveLength(2 * stores.length);
    vi.stubEnv("NODE_ENV", "production");
    await expect(ensureDemoLogins(platform)).rejects.toThrow("NODE_ENV=production");
    vi.stubEnv("NODE_ENV", "test");
    const c = first.counts;
    const activeCount = stores.reduce((n, s) => n + s.products.filter((p) => !p.draft).length, 0);
    // Each store: active products + 3 second angles + 1 promo hub banner + 3 pictures of its landing page + one per article.
    const expectedMedia = downloads + activeCount + 7 * stores.length + stores.reduce((n, s) => n + s.posts.length, 0);
    expect(c.stores).toBe(stores.length);
    expect(c.users).toBe(1 + 2 * stores.length + demoAffiliatesOf(stores.map((s) => s.slug)).length); // the operator, owners and staff, the affiliates of these stores
    expect(c.products).toBe(stores.reduce((n, s) => n + s.products.length, downloads));
    expect(c.media).toBe(expectedMedia);
    expect(c.orders).toBe((17 + HISTORY) * stores.length + 7 * downloads);
    expect([...c.statuses].sort()).toEqual([...ORDER_STATUSES].sort());
    expect(c.jobsFailed).toBe(0);
    expect(c.logos).toBe(stores.length);
    expect(c.vouchers).toBe(stores.length);
    expect(c.flashSales).toBe(stores.length);
    expect(c.promoHubs).toBe(stores.length);
    expect(c.landingPages).toBe(stores.length);
    expect(c.shipments).toBe(stores.length);
    expect(c.feedTokens).toBe(stores.length);
    expect(c.menus).toBe(2 * stores.length);
    expect(c.reviews).toBeGreaterThanOrEqual(15 * stores.length);
    expect(c.reviewReplies).toBeGreaterThanOrEqual(stores.length);

    // Every seeded order is a real (non-test) COD or bank-transfer order.
    const allOrders = await platform
      .select({ method: order.paymentMethod, testOrder: order.testOrder })
      .from(order)
      .innerJoin(store, eq(store.id, order.storeId))
      .where(like(store.slug, "demo-%"));
    expect(allOrders).toHaveLength(c.orders);
    expect(allOrders.every((o) => !o.testOrder)).toBe(true);
    expect(new Set(allOrders.map((o) => o.method))).toEqual(new Set(["cod", "bank_transfer"]));

    // T-180: visit totals that fit the orders, day by day and source by source; every order names its source.
    expect(c.trafficDays).toBe(TRAFFIC_DAYS * stores.length);
    const run = async (query: ReturnType<typeof sql>) => (await admin.execute(query)) as unknown as Record<string, unknown>[];
    expect(await run(sql`select * from store_traffic_daily where visits < product_visits or product_visits < cart_visits or cart_visits < checkout_visits`)).toEqual([]);
    expect(
      await run(sql`select o.store_id, o.day, o.source, o.n, t.checkouts
        from (select store_id, (created_at at time zone 'Asia/Jakarta')::date as day, source, count(*) as n from "order" group by 1, 2, 3) o
        left join (select store_id, day, source, sum(checkout_visits) as checkouts from store_traffic_daily group by 1, 2, 3) t using (store_id, day, source)
        where t.checkouts is null or t.checkouts < o.n`),
    ).toEqual([]);
    expect(
      await run(sql`select o.*, t.views, t.cart_adds
        from (select o.store_id, (o.created_at at time zone 'Asia/Jakarta')::date as day, v.product_id, count(distinct o.id) as n from "order" o join order_line l on l.order_id = o.id join variant v on v.id = l.variant_id group by 1, 2, 3) o
        left join product_traffic_daily t using (store_id, day, product_id)
        where t.views is null or t.cart_adds < o.n or t.views < t.cart_adds`),
    ).toEqual([]);
    // T-204 S-09: orders from a landing page, never more on a day than visits that opened it.
    expect(Number((await run(sql`select count(*) as n from "order" where landing_page_id is not null`))[0]!.n)).toBeGreaterThan(0);
    expect(
      await run(sql`select o.*, t.visits from (select store_id, landing_page_id, (created_at at time zone 'Asia/Jakarta')::date as day, count(*) as n from "order" where landing_page_id is not null group by 1, 2, 3) o
        left join landing_traffic_daily t using (store_id, landing_page_id, day) where t.visits is null or t.visits < o.n`),
    ).toEqual([]);
    // What the seller's pages need to have something to show: repeat buyers, both couriers, several cities, voucher and flash results, money dated when it came.
    const [shape] = await run(sql`select
      (select min(n) from (select count(*) as n from (select store_id from "order" group by store_id, buyer_phone having count(*) > 1) r group by store_id) x)::int as repeat_buyers,
      (select count(distinct courier_code) from "order")::int as couriers, (select count(distinct destination_area_id) from "order")::int as areas,
      (select count(distinct store_id) from discount_redemption)::int as voucher_stores,
      (select count(*) from "order" where paid_at < created_at or (status = 'completed' and paid_at is null) or paid_at > now())::int as odd_payments,
      (select count(*) from (select v.product_id from variant v join product p on p.id = v.product_id where p.status = 'active' and p.kind = 'physical' group by v.product_id having max(v.stock) <= 3) l)::int as low_products,
      (select max(extract(day from now() - created_at)) from "order")::int as oldest`);
    expect(shape).toMatchObject({ couriers: 2, voucher_stores: stores.length, odd_payments: 0, low_products: 2 * stores.length });
    expect(Number(shape!.repeat_buyers)).toBeGreaterThanOrEqual(5);
    expect(Number(shape!.areas)).toBeGreaterThanOrEqual(4);
    expect(Number(shape!.oldest)).toBeGreaterThan(85);

    // Per-store assertions through the real storefront and seller read services.
    // Every review sits on an order that holds the product it is about, and came after the parcel; the pixels are kept but off, so a storefront loads no ad script.
    expect(await run(sql`select r.id from product_review r join "order" o on o.id = r.order_id where r.created_at < o.updated_at or r.replied_at < r.created_at`)).toEqual([]);
    expect(await run(sql`select id from signal_destination where enabled`)).toEqual([]);
    // Words are used once per store; a bad review has words and an answer; each store has some that wait, and not only five stars.
    expect(await run(sql`select store_id, body from product_review where body <> '' group by 1, 2 having count(*) > 1`)).toEqual([]);
    expect(await run(sql`select id from product_review where rating <= 2 and body <> '' and reply is null and status = 'shown'`)).toEqual([]);
    expect(await run(sql`select store_id from product_review group by 1 having count(*) filter (where status = 'waiting') < 3 or count(distinct rating) < 3`)).toEqual([]);
    // Bank transfers: proofs waiting, refused and accepted, dated with their order; every file is there.
    const [paid] = await run(sql`select count(distinct store_id) filter (where status = 'sent')::int as waiting_stores, count(*) filter (where status = 'rejected')::int as refused, count(*) filter (where status = 'accepted')::int as accepted,
      count(*)::int as all from payment_proof`);
    expect(paid).toMatchObject({ waiting_stores: stores.length });
    expect(Number(paid!.refused)).toBeGreaterThan(0);
    expect(Number(paid!.accepted)).toBeGreaterThan(3);
    expect(await proofFiles()).toBe(Number(paid!.all));
    expect(await run(sql`select p.id from payment_proof p join "order" o on o.id = p.order_id where p.created_at < o.created_at or p.created_at > coalesce(o.paid_at, now()) or p.decided_at < p.created_at`)).toEqual([]);
    expect(await run(sql`select c.id from bank_transfer_confirmation c join "order" o on o.id = c.order_id where c.created_at is distinct from o.paid_at`)).toEqual([]);
    // The guards the dates had to pass are back.
    await expect(admin.execute(sql`update payment_proof set created_at = now()`)).rejects.toThrow();
    // A download: every paid order opens it, the unpaid one does not.
    const access = await run(sql`select o.status, count(*)::int as orders, count(g.id)::int as open from "order" o left join digital_grant g on g.order_id = o.id and g.state = 'active' where o.has_digital group by 1 order by 1`);
    expect(access).toEqual(downloads ? [{ status: "awaiting_payment", orders: downloads, open: 0 }, { status: "completed", orders: 6 * downloads, open: 6 * downloads }] : []);
    expect(await run(sql`select email from store_invitation where accepted_at is null and revoked_at is null`)).toHaveLength(stores.length);
    // Money and desk: costs on most sales, COD that came in and COD that still waits, notes, checkouts left half-way.
    const [desk] = await run(sql`select (select count(*) from order_line_cost)::int as costs, (select count(*) from order_cod_payout)::int as cod_in,
      (select count(*) from "order" o where o.payment_method = 'cod' and o.status = 'completed' and not exists (select 1 from order_cod_payout p where p.order_id = o.id))::int as cod_waiting,
      (select count(distinct subject) from order_note)::int as note_kinds, (select count(*) from checkout_session)::int as checkouts`);
    expect(desk).toMatchObject({ note_kinds: 2, checkouts: 2 * stores.length });
    for (const k of ["costs", "cod_in", "cod_waiting"]) expect(Number(desk![k]), k).toBeGreaterThan(0);

    const firstStoreIds: number[] = [];
    for (const s of stores) {
      const sf = (await storefrontScope(db, s.slug))!;
      expect(sf).not.toBeNull();
      firstStoreIds.push(sf.storeId);

      // Store profile, accent, theme and logo.
      const profile = await getStorefrontStore(sf);
      expect(profile).toMatchObject({ theme: s.theme, template: s.template });
      expect(profile.accent).toBe(s.accent);
      expect(profile.look).toMatchObject(s.look);
      expect(profile.content.announcement).toBe(s.announcement);
      expect(profile.logo).toEqual({ version: 1, width: 512, height: 512 });

      // Every active product has its own real cover image, 1000x1000 or its crop; drafts have none.
      const storeProducts = await platform.select({ id: product.id, slug: product.slug, status: product.status }).from(product).where(eq(product.storeId, sf.storeId));
      const activeProducts = storeProducts.filter((p) => p.status === "active");
      const draftProducts = storeProducts.filter((p) => p.status === "draft");
      for (const p of activeProducts) {
        const imgs = await publishedProductImages(sf, p.id);
        expect(imgs.length, `${s.slug}/${p.slug}`).toBeGreaterThanOrEqual(1);
        const [, , width, height] = s.products.find((x) => x.slug === p.slug)?.crop ?? [0, 0, 1000, 1000];
        expect(imgs[0], `${s.slug}/${p.slug}`).toMatchObject({ width, height });
        expect(imgs.slice(1).every((x) => x.width === x.height), "the promo banner stays out of the product's gallery").toBe(true);
      }
      for (const d of draftProducts) {
        const rows = await platform.select({ id: media.id }).from(media).where(and(eq(media.storeId, sf.storeId), eq(media.productId, d.id)));
        expect(rows).toHaveLength(0);
      }

      // Promotions: enabled hub with 1500x500 banner, live public voucher, live 7-day flash sale with stock cap.
      const promo = await storefrontPromotions(sf);
      expect(promo).not.toBeNull();
      expect(promo!.hub.enabled).toBe(true);
      expect(promo!.banner).toMatchObject({ width: 1500, height: 500 });
      expect(promo!.vouchers).toHaveLength(1);
      expect(promo!.flashes.length).toBeGreaterThanOrEqual(1);
      for (const f of promo!.flashes) {
        expect(f.salePrice).toBeLessThan(f.basePrice);
        expect(f.stockCap).toBeGreaterThan(0);
        expect(f.endsAt.getTime() - Date.now()).toBeGreaterThan(6 * 24 * 3_600_000);
      }

      // Reviews: flagship product has approved reviews with at least one seller answer, all backed by completed orders.
      const flagship = activeProducts.find((p) => p.slug === s.products[0]!.slug)!;
      const rev = await productReviews(sf, flagship.id);
      expect(rev).not.toBeNull();
      expect(rev!.count).toBeGreaterThanOrEqual(1);
      expect(rev!.reviews.some((r) => Boolean(r.reply))).toBe(true);
      const revRows = await platform
        .select({ orderStatus: order.status })
        .from(productReview)
        .innerJoin(order, and(eq(order.storeId, productReview.storeId), eq(order.id, productReview.orderId)))
        .where(eq(productReview.storeId, sf.storeId));
      expect(revRows.length).toBeGreaterThanOrEqual(3);
      expect(revRows.every((r) => r.orderStatus === "completed")).toBe(true);

      for (const spec of s.reviews.filter((x) => !x.waiting)) {
        const about = await productReviews(sf, activeProducts.find((p) => p.slug === spec.product)!.id);
        if (about!.reviews.length) expect([...s.reviews.filter((x) => x.product === spec.product).map((x) => x.body), ...reviewTexts(s.slug), ""]).toEqual(expect.arrayContaining(about!.reviews.map((x) => x.body)));
      }

      // Menus: custom header (with submenu) and footer menus are live.
      const menus = await publishedMenus(sf);
      expect(menus.header?.length).toBeGreaterThanOrEqual(4);
      expect(menus.header?.some((m) => m.children.length === s.collections.length)).toBe(true);
      expect(menus.footer?.length).toBeGreaterThanOrEqual(3);

      // Seller setup checklist is complete in the launch seller-owned model (COD + bank transfer).
      const ownerRow = await platform.query.user.findFirst({ where: (u, { eq: eqCol }) => eqCol(u.email, s.owner.email) });
      const ctx = await sellerContext(db, ownerRow!.id, sf.storeId);
      expect(ctx.ok).toBe(true);
      if (ctx.ok) {
        const checklist = await sellerSetupChecklist(ctx.scope);
        expect(checklist.complete).toBe(true);
        expect(checklist.legacyPlatformModel).toBe(false);
        expect(checklist.can).toMatchObject({ physical: true, cod: true, bankTransfer: true });
      }
    }

    // Stored variants on disk include WebP/JPEG product variants and store logos.
    const files = (await readdir(mediaDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    expect(files.some((f) => f.name === "logo-1-512.webp")).toBe(true);
    expect(files.some((f) => f.name.endsWith("-1500.webp"))).toBe(true);
    expect(files.some((f) => f.name.endsWith("-1000.webp"))).toBe(true);
    const webp = files.find((f) => f.name.endsWith(".webp"))!;
    expect((await readFile(join(webp.parentPath, webp.name))).subarray(8, 12).toString()).toBe("WEBP");

    // The demo affiliate: commissions at several steps, dated with their orders, one payment confirmed or waiting for an answer.
    if (stores.some((x) => x.slug === "demo-mode-harian")) {
      const steps = await run(sql`select c.status, count(*)::int as n, bool_and(c.created_at = o.created_at) as dated from affiliate_commission c join "order" o on o.id = c.order_id group by c.status`);
      expect(steps.length).toBeGreaterThanOrEqual(2);
      expect(steps.every((x) => x.dated)).toBe(true);
      // T-182: named links, one to a product, with visits and orders of their own; every visit that bought came before its order.
      const named = await run(sql`select l.label, l.product_id is not null as product, count(c.id)::int as clicks, count(a.id)::int as orders, coalesce(bool_and(c.captured_at < o.created_at) filter (where o.id is not null), true) as before
        from affiliate_link l left join affiliate_click c on c.link_id = l.id left join affiliate_attribution a on a.click_id = c.id left join "order" o on o.id = a.order_id group by l.id order by l.id`);
      expect(named.map((x) => [x.label, x.product])).toEqual([["Bio Instagram", false], ["Video haul TikTok", true], ["Grup WhatsApp", false]]);
      expect(named.every((x) => Number(x.clicks) > Number(x.orders) && x.before)).toBe(true);
      expect(named.some((x) => Number(x.orders) > 0)).toBe(true);
    }

    // Ledger invariants hold on the seeded database.
    const ledger = await verifyLedger(platform);
    expect(ledger.violations).toEqual([]);

    // Second run is a no-op.
    const second = await seedDemo(platform, { mediaDir, stores, history: HISTORY, appDb: db, ownerDb: admin });
    expect(second.skipped).toBe(true);
    expect(second.counts.orders).toBe(c.orders);
    expect(second.counts.reviews).toBe(c.reviews);
    expect(second.counts.jobsFailed).toBe(0);

    // --reset deletes every row and media folder it made, then rebuilds cleanly.
    const third = await seedDemo(platform, { mediaDir, stores, history: HISTORY, reset: true, appDb: db, ownerDb: admin });
    expect(third.skipped).toBe(false);
    expect(third.counts.stores).toBe(c.stores);
    expect(third.counts.orders).toBe(c.orders);
    expect(third.counts.vouchers).toBe(c.vouchers);
    expect(third.counts.flashSales).toBe(c.flashSales);
    expect(third.counts.promoHubs).toBe(c.promoHubs);
    expect(third.counts.reviews).toBe(c.reviews);
    expect(third.counts.reviewReplies).toBe(c.reviewReplies);
    expect(third.counts.menus).toBe(c.menus);
    expect(third.counts.trafficDays).toBe(c.trafficDays);
    expect(third.counts.logos).toBe(c.logos);
    expect(third.counts.jobsFailed).toBe(0);
    expect(await proofFiles()).toBe(Number(paid!.all)); // the files of the first run are gone
    for (const oldId of firstStoreIds) {
      await expect(stat(join(mediaDir, String(oldId)))).rejects.toThrow();
    }
  }, 180_000);

  it("puts stores at different points of their subscription, with work waiting in the Owner console, and takes it all back on --reset", async () => {
    vi.stubEnv("PAYMENT_GATEWAY", "");
    const some = DEMO_STORES.filter((s) => ["demo-gadget-hub", "demo-omah-serambi", "demo-kebun-sudut"].includes(s.slug));
    const fastDir = await mkdtemp(join(tmpdir(), "bukalaris-demo-billing-"));
    const seed = () => seedDemo(platform, { mediaDir: fastDir, imageSize: 32, stores: some, history: 30, platform: true, reset: true, appDb: db, ownerDb: admin });
    const run = async (query: ReturnType<typeof sql>) => (await admin.execute(query)) as unknown as Record<string, unknown>[];
    try {
      for (let round = 0; round < 2; round++) {
        const r = await seed();
        expect(r.counts.jobsFailed).toBe(0);
        const states = await run(sql`select s.slug, b.status, (select count(*) from subscription_invoice i where i.store_id = s.id and i.status = 'paid')::int as paid, (select count(*) from subscription_invoice i where i.store_id = s.id and i.status = 'pending')::int as open,
            (select count(*) from subscription_transfer_claim c where c.store_id = s.id and c.status = 'open')::int as claims, (select count(*) from approval_request a join subscription_invoice i on i.id::text = a.target_id where i.store_id = s.id and a.status = 'pending')::int as asked
          from store s join store_subscription b on b.store_id = s.id order by s.id`);
        expect(states).toEqual([
          { slug: "demo-gadget-hub", status: "past_due", paid: 4, open: 1, claims: 1, asked: 0 },
          { slug: "demo-omah-serambi", status: "active", paid: 2, open: 1, claims: 0, asked: 1 },
          { slug: "demo-kebun-sudut", status: "trial", paid: 0, open: 1, claims: 0, asked: 0 },
        ]);
        // The moved dates still follow the anchor, one period after the other, and nothing of a store is older than the store.
        expect(await run(sql`select i.number from subscription_invoice i join store_subscription b using (store_id) where i.period_start <> (b.billing_anchor_date + i.period_index * interval '1 month')::date
          or i.period_end <> (b.billing_anchor_date + (i.period_index + i.term_months) * interval '1 month')::date or i.paid_at < i.created_at or i.created_at < b.created_at`)).toEqual([]);
        expect(await run(sql`select o.id from "order" o join store s on s.id = o.store_id where o.created_at < s.created_at`)).toEqual([]);
        // Every row guard that was lifted is back.
        expect(await run(sql`select tgname from pg_trigger where tgenabled = 'D' and not tgisinternal`)).toEqual([]);
        expect((await run(sql`select status from support_case group by status order by status`)).map((x) => x.status)).toEqual(["open", "waiting"]);
        expect(await run(sql`select status from issue_report order by id`)).toEqual([{ status: "new" }, { status: "in_progress" }, { status: "resolved" }]);
        // A store that never pays its affiliate is in arrears.
        expect(Number((await run(sql`select count(*) as n from affiliate_commission where status = 'payable' and payable_at < now() - interval '14 days'`))[0]!.n)).toBeGreaterThan(0);
        expect((await verifyLedger(platform)).violations).toEqual([]);
      }
    } finally {
      await rm(fastDir, { recursive: true, force: true });
      // Not reached by the truncation between tests, or shared with other files.
      await admin.execute(sql`truncate table support_case, support_case_note, issue_report, issue_report_event, issue_notification, approval_request, platform_notice, billing_transfer_account cascade`);
    }
  }, 180_000);

  it("falls back to png.ts placeholders when imageSize is set for fast tests", async () => {
    vi.stubEnv("PAYMENT_GATEWAY", "");
    const fastDir = await mkdtemp(join(tmpdir(), "bukalaris-demo-fast-"));
    try {
      const r = await seedDemo(platform, { mediaDir: fastDir, imageSize: 32, stores: DEMO_STORES.slice(0, 1), history: 0, appDb: db, ownerDb: admin });
      expect(r.skipped).toBe(false);
      expect(r.counts.jobsFailed).toBe(0);
      const files = (await readdir(fastDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
      // Product + banner media (2 files per row at 32px) + 2 logo files (logo-1-32.webp and logo-1-32.jpg).
      expect(files.length).toBe(2 * r.counts.media + 2);
      expect(files.filter((f) => /^[0-9]+-32\.webp$/.test(f.name))).toHaveLength(r.counts.media);
      expect(files.filter((f) => f.name === "logo-1-32.webp")).toHaveLength(1);
    } finally {
      await rm(fastDir, { recursive: true, force: true });
    }
  }, 120_000);

  it("refuses production, remote hosts, non-bukalaris databases, e2e databases and live Mengantar origins", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemo(platform, { mediaDir, stores: stores.slice(0, 1) })).rejects.toThrow(/NODE_ENV=production/);
    vi.stubEnv("NODE_ENV", "test");

    vi.stubEnv("MENGANTAR_PRODUCTION_ORIGIN", "https://api.mengantar.example");
    await expect(seedDemo(platform, { mediaDir, stores: stores.slice(0, 1) })).rejects.toThrow(/MENGANTAR_PRODUCTION_ORIGIN/);
    vi.stubEnv("MENGANTAR_PRODUCTION_ORIGIN", "");

    const fakeRemote = { $client: { options: { host: ["db.prod.example.com"] } } } as unknown as typeof platform;
    await expect(seedDemo(fakeRemote, { mediaDir, stores: stores.slice(0, 1) })).rejects.toThrow(/not local/);

    const fakeOtherDb = { $client: { options: { host: ["127.0.0.1"] } }, execute: async () => [{ name: "production_app" }] } as unknown as typeof platform;
    await expect(seedDemo(fakeOtherDb, { mediaDir, stores: stores.slice(0, 1) })).rejects.toThrow(/not a local bukalaris/);

    const fakeE2eDb = { $client: { options: { host: ["127.0.0.1"] } }, execute: async () => [{ name: "bukalaris_e2e" }] } as unknown as typeof platform;
    await expect(seedDemo(fakeE2eDb, { mediaDir, stores: stores.slice(0, 1) })).rejects.toThrow(/e2e database/);
  });
});
