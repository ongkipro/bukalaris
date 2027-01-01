// Demo seed (M2 wave 4 + lane DEMO): two platform operators, six launch-ready fictional merchants that differ in trade, theme, age and subscription
// (seller-owned fake Mengantar + store bank account so COD and bank transfer both work with no
// payment gateway configured), catalog with real WebP images, a download in two stores (falling back to png.ts), logos,
// collections, CMS pages, custom header/footer menus, published landing pages, vouchers, running
// flash sales, enabled promo hubs with 3:1 banners, approved product reviews with seller replies,
// ad destinations, orders in every status, and the months behind them (`history.ts`): orders and visit
// totals that fit them (T-180), as far back as the store is old. `affiliate.ts` adds the affiliates,
// `platform.ts` the subscriptions and the work in the Owner console. Local development and presentations only;
// `seed.ts` (the e2e fixture) is untouched and both can live in one database.
//
// Everything that has a service goes through it (same validation, audit rows, outbox jobs and
// RLS context as the UI). Raw SQL is limited to what no service does: creating credential users
// (Better Auth owns sign-up), the staff membership row (as `seed.ts`), back-dating timestamps
// so the orders and the ended flash sale lie in the past, and the `--reset` deletion. Runs on the platform
// pool for platform actions, the app pool for tenant services (ADR-0005), and the owner pool for
// owner-only reset deletions.
//
//   pnpm db:seed:demo            # no-op when demo stores already exist
//   pnpm db:seed:demo --reset    # delete every demo row (marker: store slug `demo-*`, e-mail
//                                # `@demo.bukalaris.local`, log message `demo: …`) and seed again
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { and, asc, count, countDistinct, eq, inArray, like, sql } from "drizzle-orm";
import { addVariant, createProduct, getProduct, updateProduct } from "../seller/commerce/catalog.ts";
import { checkoutShippingOptions, placeOrder, searchDestinationAreas } from "../seller/commerce/checkout.ts";
import { createDb, platformDb, type Db } from "../client.ts";
import { addProductMedia, addStoreImage, createCollection, createPage, saveStoreTheme, setStoreLogo, updateStoreProfile } from "../storefront/content.ts";
import { offeredLook, THEMES } from "../storefront/theme.ts";
import { runOnce } from "../ops/jobs/jobs.ts";
import "../ops/jobs/notify.ts"; // registers the order e-mail handler
import { captureCheckoutSession } from "../seller/commerce/abandoned.ts";
import { markCodPaidOut } from "../seller/commerce/cod-payout.ts";
import { saveVariantCosts } from "../seller/commerce/cost.ts";
import { listCustomers } from "../seller/commerce/customers.ts";
import { addCustomerNote, addOrderNote } from "../seller/commerce/notes.ts";
import { addAccessLink, saveAccessNote } from "../seller/commerce/digital.ts";
import { checkReturn } from "../seller/commerce/order-endings.ts";
import { adjustStock, applyProviderTransition, transitionOrder, type OrderAction } from "../seller/commerce/orders.ts";
import { withStore } from "../platform/tenant.ts";
import { seedFakeCourierPolicy } from "../ledger/fixtures.ts";
import { issueSellerStepUp } from "../ledger/stepup.ts";
import { recordLogEvent } from "../ops/ops.ts";
import { recordSessionMfa } from "../ops/capabilities-approvals.ts";
import { createInvitation, dbMailer } from "../platform/accounts.ts";
import { createStore } from "../platform/platform.ts";
import { acceptSellerTerms, currentSellerTerms } from "../platform/terms.ts";
import { addBankAccount, BANK_ACCOUNT_STEP_UP, confirmBankTransfer, rejectPaymentProof, uploadPaymentProof } from "../payments/bank-transfer.ts";
import { unlinkProofFile, writeProofFile } from "../payments/proof-store.ts";
import { FakeProviderCheck, PROVIDER_KEY_ACTION, saveProviderKey, setProviderCheckTransport } from "../payments/provider-accounts.ts";
import { FAKE_AREAS, fakeProviders } from "../payments/providers.ts";
import { saveFlashSale, savePromoHub, saveVoucher } from "../promotions/manage.ts";
import { account, cart, membership, order, orderLine, orderStatusHistory, productReview, page as pageTable, platformOperator, landingTrafficDaily, productTrafficDaily, session, stockAdjustment, store, storeMenu, storeTrafficDaily, systemLog, user, variant, product, type OrderStatus } from "../schema.ts";
import { bindSession, operatorScope, sellerContext, storefrontScope, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { grantAsSystem } from "../ops/capabilities-grants.ts";
import { LOCAL_SEED_OPERATOR_CAPABILITIES } from "../ops/capabilities-bootstrap.ts";
import { pickupTimes } from "../shipping/courier-rules.ts";
import { formatShippingQuote, saveCourierRules } from "../shipping/rules.ts";
import { setPickupAddress, setPickupArea } from "../shipping/shipping.ts";
import { confirmDedicatedAccount } from "../shipping/sync.ts";
import { saveDestination } from "../storefront/signals.ts"; // also registers the signal.deliver handler
import { bookShipment, fakeMengantarBooking, refreshTracking, setBookingAdapter } from "../shipping/fulfillment.ts"; // also registers the shipment.* handlers
import { createFeedToken } from "../storefront/feeds.ts";
import { createLandingPage, getLandingPage, newBlock, publishLandingPage, saveDraft, type LandingBlock } from "../storefront/landing.ts";
import { saveMenu, type MenuItemInput } from "../storefront/menus.ts";
import { answerReview, setReviewStatus, submitReview } from "../storefront/reviews.ts";
import { setCartLine } from "../storefront/storefront.ts";
import { jakartaDate } from "../billing/period.ts";
import { DEMO_AFFILIATES, demoAffiliates, demoClick, joinDemoProgramme, settleDemoCommissions } from "./affiliate.ts";
import { demoAgeDays, demoTimeline, resetDemoConsole, seedDemoBilling, seedDemoConsole, type DemoAccount } from "./platform.ts";
import { reviewWriter } from "./reviews.ts";
import { pickOrigin, planHistory, planTraffic, type Origin } from "./history.ts";
import { DEMO_ADMIN, DEMO_BUYERS, DEMO_EMAIL_DOMAIN, DEMO_FINANCE, DEMO_PASSWORD, DEMO_SLUG_PREFIX, DEMO_STORES, DEMO_VIDEO_ID, INCOMPLETE_ADDRESS_BUYER, NO_COD_AREA_INDEX, type DemoStore, type DemoProduct } from "./data.ts";
import { initialsOf, placeholderPng } from "./png.ts";

export type SeedDemoOptions = {
  /** Delete existing demo rows first instead of skipping. */
  reset?: boolean;
  /** Where uploaded media variants go; defaults to the web app's `MEDIA_DIR` resolution (relative to apps/web). */
  mediaDir?: string;
  /** When set, skips committed WebP assets and generates placeholder PNGs of this pixel size (used by fast tests). */
  imageSize?: number;
  /** Subset of `DEMO_STORES` to seed (tests use one or two to stay fast). */
  stores?: DemoStore[];
  /** Past orders per store besides the 17 of the plan; defaults to `DemoStore.history` (tests use fewer to stay fast). */
  history?: number;
  /** Also the Bukalaris side (`platform.ts`): paid terms, a store past due, one in its trial, cases and approvals. On for the command line; off by default, because approvals and cases outlive the stores of a shared test database. */
  platform?: boolean;
  log?: (line: string) => void;
  /** App-role connection (`bukalaris_app`) for tenant services. Derived on the same local database when omitted. */
  appDb?: Db;
  /** Owner-role connection used for the erases the platform login may not do (payment/promotion/review evidence). Defaults to `db` (tests). */
  ownerDb?: Db;
};
export type SeedDemoCounts = {
  stores: number;
  users: number;
  products: number;
  variants: number;
  media: number;
  collections: number;
  pages: number;
  orders: number;
  statuses: OrderStatus[];
  jobsDone: number;
  jobsFailed: number;
  signalEvents: number;
  mails: number;
  logs: number;
  landingPages: number;
  shipments: number;
  feedTokens: number;
  logos: number;
  vouchers: number;
  flashSales: number;
  promoHubs: number;
  reviews: number;
  reviewReplies: number;
  menus: number;
  trafficDays: number;
};
export type SeedDemoResult = { skipped: boolean; counts: SeedDemoCounts; mediaDir: string };

type Rows<T> = T[];
const rows = <T>(r: unknown) => r as Rows<T>;

/** Deterministic PRNG (mulberry32) so a re-seed produces the same shape of data. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(rng: () => number, xs: readonly T[]) => xs[Math.floor(rng() * xs.length)]!;
const between = (rng: () => number, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

const DAY_MS = 24 * 3_600_000;
const WIB_MS = 7 * 3_600_000;
/** `daysAgo` days before today at `hour:minute` Asia/Jakarta, never later than two minutes ago. */
function wib(daysAgo: number, hour: number, minute: number, now = Date.now()): Date {
  const local = new Date(now + WIB_MS); // UTC fields now read as WIB wall-clock
  const t = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysAgo, hour, minute) - WIB_MS;
  return new Date(Math.min(t, now - 120_000));
}
const plusHours = (d: Date, h: number, now = Date.now()) => new Date(Math.min(d.getTime() + h * 3_600_000, now - 60_000));

// ── Order plan: the last month, every status but `returned` (the history has those) ─────
type Target = OrderStatus | "rejected";
/** A seller action, or the courier's DELIVERED or RETURNED (no seller can complete an order: ADR-0006 decision 4). */
type DemoStep = OrderAction | "complete" | "return";
const ORDER_PLAN: { target: Target; pay: "cod" | "transfer" | "mix"; days: [number, number]; proof?: boolean }[] = [
  { target: "completed", pay: "mix", days: [8, 29] },
  { target: "completed", pay: "cod", days: [8, 29] },
  { target: "completed", pay: "transfer", days: [8, 29] },
  { target: "completed", pay: "mix", days: [6, 20] },
  { target: "completed", pay: "cod", days: [6, 14] },
  { target: "shipped", pay: "cod", days: [2, 6] },
  { target: "shipped", pay: "transfer", days: [2, 5] },
  { target: "processing", pay: "mix", days: [1, 3] },
  { target: "placed", pay: "cod", days: [0, 2] },
  { target: "placed", pay: "transfer", days: [0, 2] },
  { target: "awaiting_confirmation", pay: "cod", days: [0, 1] },
  { target: "awaiting_confirmation", pay: "cod", days: [0, 0] },
  { target: "on_hold", pay: "cod", days: [0, 2] },
  { target: "rejected", pay: "cod", days: [3, 20] },
  { target: "cancelled", pay: "transfer", days: [3, 20] },
  { target: "awaiting_payment", pay: "transfer", days: [0, 1] },
  { target: "awaiting_payment", pay: "transfer", days: [0, 0], proof: true }, // the buyer sent a picture of the transfer; the seller decides
];
/** Days ago of the orders for a store's download, paid by transfer and finished by that; the last one still waits with its proof. */
const DIGITAL_DAYS = [26, 19, 13, 8, 5, 2, 0];
const COD_STEPS: Record<Target, DemoStep[]> = {
  awaiting_confirmation: [],
  on_hold: ["hold"],
  placed: ["confirm"],
  processing: ["confirm", "process"],
  shipped: ["confirm", "process", "ship"],
  completed: ["confirm", "process", "ship", "complete"],
  returned: ["confirm", "process", "ship", "return"],
  rejected: ["hold", "reject"],
  cancelled: ["confirm", "cancel"],
  awaiting_payment: [],
};
const TRANSFER_STEPS: Record<Target, DemoStep[]> = {
  awaiting_payment: [],
  placed: ["pay"],
  processing: ["pay", "process"],
  shipped: ["pay", "process", "ship"],
  completed: ["pay", "process", "ship", "complete"],
  returned: ["pay", "process", "ship", "return"],
  cancelled: ["cancel"],
  rejected: ["cancel"],
  awaiting_confirmation: [],
  on_hold: [],
};
const COD_ONLY = new Set<Target>(["awaiting_confirmation", "on_hold", "rejected"]);
const REASONS: Record<string, string[]> = {
  hold: ["Nomor HP belum bisa dihubungi, dicoba lagi besok pagi.", "Pembeli minta dikirim minggu depan, ditahan dulu."],
  reject: ["Pembeli membatalkan lewat WhatsApp sebelum dikirim.", "Nomor tidak aktif setelah tiga kali dihubungi."],
  cancel: ["Pembayaran tidak masuk setelah 2 hari.", "Pembeli ganti pesanan, dibuat ulang dengan varian lain."],
};

// ── Demo image loader (reads committed WebP when present, falls back to png.ts) ────────
const DEMO_IMAGES_DIR = fileURLToPath(new URL("./images/", import.meta.url));

/** Another shape of a square demo photo (`DemoProduct.crop`), so Galeri's wall has something to show; PNG, because the upload renders it again. */
async function cropped(bytes: Uint8Array, [left, top, width, height]: NonNullable<DemoProduct["crop"]>): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  return sharp(bytes).extract({ left, top, width, height }).png().toBuffer();
}

async function loadDemoImage(storeSlug: string, fileName: string, fallback: () => Uint8Array, forcePlaceholder: boolean, crop?: DemoProduct["crop"]): Promise<Uint8Array> {
  if (forcePlaceholder) return fallback();
  try {
    const bytes = await readFile(join(DEMO_IMAGES_DIR, storeSlug, fileName));
    return crop ? await cropped(bytes, crop) : bytes;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback();
    throw err;
  }
}

// ── Local app-role pool helper (keeps callers that only pass `platform` working) ───────
async function resolveAppDb(db: Db, databaseName: string, provided?: Db): Promise<{ appDb: Db; close: () => Promise<void> }> {
  if (provided) return { appDb: provided, close: async () => {} };
  const [{ role }] = rows<{ role: string }>(await db.execute(sql`select current_user as role`));
  if (role !== "bukalaris_platform") return { appDb: db, close: async () => {} };
  const rawHost = [db.$client.options.host].flat()[0] ?? "localhost";
  const rawPort = [db.$client.options.port].flat()[0] ?? 5432;
  const url = rawHost.startsWith("/")
    ? `postgres://bukalaris_app:bukalaris_app@/${encodeURIComponent(databaseName)}?host=${encodeURIComponent(rawHost)}&port=${rawPort}`
    : `postgres://bukalaris_app:bukalaris_app@${rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost}:${rawPort}/${encodeURIComponent(databaseName)}`;
  const owned = createDb(url, "DATABASE_URL", { expectedRole: "bukalaris_app" });
  return { appDb: owned, close: () => owned.$client.end() };
}

const isAd = (source: string) => source.endsWith("_ads");

// ── Reset ──────────────────────────────────────────────────────────────────────────────
const isFkViolation = (err: unknown) => (err as { cause?: { code?: string } })?.cause?.code === "23503";

/** Delete demo rows: every table with `store_id` for the demo stores (FK-ordered by retrying), then stores, users, mails, logs and image files. */
async function resetDemo(db: Db, ownerDb: Db, storeIds: number[], mediaRoot: string, log: (s: string) => void) {
  const ids = sql.join(storeIds.map((id) => sql`${id}`), sql`, `);
  const demoStoreGuard = sql`select id from public.store where id in (${ids}) and slug like ${`${DEMO_SLUG_PREFIX}%`}`;
  const demoUsers = sql`select id from "user" where email like ${`%@${DEMO_EMAIL_DOMAIN}`} and email not in (${sql.join(Object.values(DEMO_AFFILIATES).map((a) => sql`${a.email}`), sql`, `)})`; // the affiliate accounts stay (affiliate.ts)
  // Payment evidence (T-49) is append-only and the platform role cannot delete it: an owner-side function removes the demo stores' rows.
  // Subscription billing evidence (T-50) is append-only too: its own owner-side reset removes the demo stores' rows (invoices, attempts, events, notices, subscription).
  const PAYMENT_TABLES = ["digital_grant", "product_access_item", "product_access_note", "store_terms_acceptance", "bank_transfer_confirmation", "payment_proof", "order_bank_transfer", "store_bank_account", "store_bank_transfer", "order_seller_refund", "payment_attempt", "payment_attempt_event", "payment_callback", "payment_observation", "late_payment_obligation", "payment_manual_confirmation", "payment_anomaly", "store_subscription", "store_vip", "subscription_faktur", "subscription_transfer_claim", "subscription_transfer_correction", "subscription_invoice", "subscription_payment_attempt", "subscription_payment_callback", "subscription_event", "subscription_notice"];
  // The ledger tables (T-37) refuse DELETE for every login role; the same owner-side pattern removes the demo stores' rows (before the payment rows: refunds reference attempts).
  const LEDGER_TABLES = ["order_financials", "order_line_financials", "shipment_cost", "ledger_entry", "reconciliation_batch_item", "payout_destination", "payout", "refund", "store_step_up_proof"];
  // Affiliate attributions reference the frozen order financials and are never deleted by a login role (T-52): an owner-side reset removes the demo stores' rows first.
  const AFFILIATE_TABLES = ["affiliate_payment_response", "affiliate_payment_item", "affiliate_correction", "affiliate_payment", "affiliate_programme_freeze", "affiliate_terms_acceptance", "affiliate_commission", "affiliate_membership", "affiliate_attribution", "affiliate_click", "affiliate_link", "affiliate_catalog", "affiliate_block", "affiliate_offer", "affiliate_seller_policy"];
  // T-15, T-170, T-191, T-193, T-194, T-199: product_review, the costs, the order endings and the team's store notes and the seller domains grant no DELETE to any login role and store_menu and the T-180 visit totals grant none to bukalaris_platform; clear them through the owner connection, guarded to demo-* stores only.
  const OWNER_CLEARED_TABLES = ["store_domain", "order_own_waybill_end", "order_cod_payout", "order_bank_transfer_extension", "order_return_line", "order_note", "order_line_cost", "variant_cost", "store_note", "product_review", "store_menu_item", "store_menu", "store_traffic_daily", "product_traffic_daily", "landing_traffic_daily"];
  for (const t of ["store_domain", "order_own_waybill_end", "order_cod_payout", "order_bank_transfer_extension", "order_return_line", "order_note", "order_line_cost", "variant_cost", "store_note"]) await ownerDb.execute(sql`delete from public.${sql.identifier(t)} where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.store_traffic_daily where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.product_traffic_daily where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.landing_traffic_daily where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.product_review where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.store_menu_item where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`delete from public.store_menu where store_id in (${demoStoreGuard})`);
  await ownerDb.execute(sql`select reset_demo_affiliate(array[${ids}]::bigint[])`);
  await ownerDb.execute(sql`select reset_demo_ledger(array[${ids}]::bigint[])`);
  for (const p of rows<{ files: { key: string }[] }>(await ownerDb.execute(sql`select files from public.payment_proof where store_id in (${demoStoreGuard})`))) for (const f of p.files) await unlinkProofFile(f.key);
  await ownerDb.execute(sql`select reset_demo_payments(array[${ids}]::bigint[])`); // owner connection only: no login role may call it (wave 2 review)
  await ownerDb.execute(sql`select reset_demo_billing(array[${ids}]::bigint[])`); // owner connection only, same pattern (T-50)
  await ownerDb.execute(sql`select reset_demo_promotions(array[${ids}]::bigint[])`); // promotion counters and redemption evidence refuse DELETE for every login role (T-46); same rule
  const PROMOTION_TABLES = ["discount", "discount_buyer_usage", "discount_redemption", "flash_sale", "flash_sale_item", "flash_sale_redemption", "promo_hub", "promo_hub_collection"];
  await ownerDb.execute(sql`select reset_demo_buyers(array[${ids}]::bigint[])`); // buyer links and events reference the demo orders; same rule (T-57)
  let pending = rows<{ table_name: string }>(
    await db.execute(sql`select distinct c.table_name from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE' where c.table_schema = 'public' and c.column_name = 'store_id' and c.table_name not like 'tax\\_%' and c.table_name not in ('buyer_order_link', 'buyer_identity_event', 'store_shipping_account', 'store_payment_account', 'store_mengantar_request', 'store_mengantar_consent')`), // base tables only (T-37 added views with a store_id); tax records are platform data kept under PRIV-10 retention, never deleted with a store; shipping accounts (and, T-104, the store's own payment account) are deleted last by reset_demo_shipping (orders reference them)
  ).map((r) => r.table_name).filter((t) => !PAYMENT_TABLES.includes(t) && !LEDGER_TABLES.includes(t) && !PROMOTION_TABLES.includes(t) && !AFFILIATE_TABLES.includes(t) && !OWNER_CLEARED_TABLES.includes(t));
  // Per-cart, per-order, per-parcel and per-store rate-limit counters created during seeding: clear before deleting parents.
  await db.execute(sql`delete from rate_limit where key in (select 'order:cart:' || id from cart where store_id in (${ids}))`);
  await db.execute(sql`delete from rate_limit where key in (select 'review:order:' || id from "order" where store_id in (${ids}))`);
  await db.execute(sql`delete from rate_limit where key in (select 'track-refresh:parcel:' || id from shipment where store_id in (${ids}))`);
  await db.execute(sql`delete from rate_limit where key in (select p || s.id from store s, unnest(array['provider-check:store:', 'seller-area:store:', 'seller-quote:store:', 'seller-pickup:store:', 'track-refresh:store:']) as p where s.id in (${ids}))`);
  // No ownership-free order is known up front (tracks add tables): delete what the FKs allow, retry the rest.
  for (let pass = 0; pending.length > 0 && pass < 12; pass++) {
    const blocked: string[] = [];
    for (const t of pending) {
      try {
        await db.execute(sql`delete from ${sql.identifier(t)} where store_id in (${ids})`);
      } catch (err) {
        if (!isFkViolation(err)) throw err;
        blocked.push(t);
      }
    }
    pending = blocked;
  }
  if (pending.length > 0) throw new Error(`seed-demo: reset could not clear ${pending.join(", ")}`);
  await ownerDb.execute(sql`select reset_demo_shipping(array[${ids}]::bigint[])`); // owner connection only; the orders that referenced the accounts are gone (T-48)
  await resetDemoConsole(ownerDb, demoUsers);
  await db.execute(sql`delete from audit_log where actor_user_id in (${demoUsers})`);
  await db.execute(sql`delete from store where id in (${ids})`);
  await db.execute(sql`delete from "user" where id in (${demoUsers})`); // account/session/operator rows cascade
  await db.execute(sql`delete from mail_outbox where to_email like ${`%@${DEMO_EMAIL_DOMAIN}`}`);
  await db.execute(sql`delete from system_log where message like ${"demo: %"}`);
  for (const id of storeIds) await rm(join(mediaRoot, String(id)), { recursive: true, force: true });
  log(`reset: removed demo stores ${storeIds.join(", ")} and their rows`);
}

// ── Seed ───────────────────────────────────────────────────────────────────────────────
const APPS_WEB = fileURLToPath(new URL("../../../../apps/web/", import.meta.url));

export async function seedDemo(db: Db, opts: SeedDemoOptions = {}): Promise<SeedDemoResult> {
  const log = opts.log ?? (() => {});
  if (process.env.NODE_ENV === "production") throw new Error("seed-demo: refused, NODE_ENV=production");
  if (process.env.MENGANTAR_PRODUCTION_ORIGIN) throw new Error("seed-demo: refused while MENGANTAR_PRODUCTION_ORIGIN is set (demo must stay local/fake)");
  // Local only: every configured host must be loopback or a Unix socket (a production database is
  // never reached that way), the database a bukalaris* one, and never the disposable e2e database.
  const hosts: (string | undefined)[] = [db.$client.options.host].flat();
  const remote = hosts.filter((h) => h && !h.startsWith("/") && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(h));
  if (remote.length > 0) throw new Error(`seed-demo: refused, database host ${remote.join(", ")} is not local`);
  const [{ name }] = rows<{ name: string }>(await db.execute(sql`select current_database() as name`));
  if (!name.startsWith("bukalaris")) throw new Error(`seed-demo: refused, database "${name}" is not a local bukalaris* database`);
  if (name.endsWith("_e2e")) throw new Error(`seed-demo: refused, "${name}" is the e2e database (its fixtures must stay exactly seed.ts)`);
  // Same resolution as apps/web/src/lib/media.ts, anchored at apps/web (the dev server's cwd).
  const mediaRoot = opts.mediaDir ?? resolve(APPS_WEB, process.env.MEDIA_DIR ?? "var/media");
  const forcePlaceholder = opts.imageSize !== undefined;
  const placeholderSize = opts.imageSize ?? 640;
  const stores = opts.stores ?? DEMO_STORES;
  await seedFakeCourierPolicy(db); // the fake courier JNE is a COD-capable fixture; SiCepat is not (ADR-0006 decision 4, ledger/fixtures.ts)

  const { appDb, close: closeAppDb } = await resolveAppDb(db, name, opts.appDb);
  try {
    const existing = await db.select({ id: store.id }).from(store).where(like(store.slug, `${DEMO_SLUG_PREFIX}%`));
    // The demo log events are written last: without them (or with fewer stores) an earlier run
    // stopped half-way, so the partial rows are rebuilt instead of being reported as "done".
    const complete =
      existing.length === stores.length && (await db.select({ id: systemLog.id }).from(systemLog).where(like(systemLog.message, "demo: %")).limit(1)).length > 0;
    if (existing.length > 0) {
      if (complete && !opts.reset) {
        log(`seed-demo: ${existing.length} demo stores already exist, nothing to do (use --reset to rebuild)`);
        return { skipped: true, counts: await counts(db, appDb), mediaDir: mediaRoot };
      }
      await resetDemo(db, opts.ownerDb ?? db, existing.map((s) => s.id), mediaRoot, log);
    }
    // Checkout counts orders per buyer phone (T-30); the demo phones are a fixed test range, so a
    // re-seed inside the 10-minute window would otherwise be refused. Dev-only counters, no service.
    const clearOrderCounters = () => db.execute(sql`delete from rate_limit where key like ${"order:phone:%"} or key like ${"voucher:%:phone:%"}`);
    await clearOrderCounters(); // the key is a keyed fingerprint since T-57: no prefix of the demo range remains, so every phone counter of this local database goes
    const tokens = !!process.env.KEYRING_INTEGRATION_TOKENS; // T-133: new server tokens are sealed under the integration ring
    setBookingAdapter(fakeMengantarBooking); // T-47: demo shipments are always the in-process fake courier, even when real Mengantar variables are set in the environment
    setProviderCheckTransport(new FakeProviderCheck()); // demo Mengantar key checks never hit a network
    if (!tokens) log("seed-demo: KEYRING_INTEGRATION_TOKENS is not set; ad destinations get no server token (browser pixel only, no simulated delivery)");

    // Users: Better Auth owns sign-up; a credential user is a `user` + `account` row (as in seed.ts).
    const hash = await hashPassword(DEMO_PASSWORD);
    async function makeUser(email: string, name: string) {
      const id = randomUUID();
      await db.insert(user).values({ id, email, name, emailVerified: true });
      await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
      return id;
    }
    const scopeOf = async (userId: string, storeId: number): Promise<SellerScope> => {
      const ctx = await sellerContext(appDb, userId, storeId);
      if (!ctx.ok) throw new Error(`seed-demo: no seller scope (${ctx.reason})`);
      return ctx.scope;
    };
    const persist = async (files: { key: string; bytes: Uint8Array }[]) => {
      for (const f of files) {
        const p = join(mediaRoot, f.key);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, f.bytes); // overwrite: a dropped database may leave files of the same ids behind
      }
    };

    const makeOperator = async (who: { email: string; name: string }, capabilities: readonly (typeof LOCAL_SEED_OPERATOR_CAPABILITIES)[number][]) => {
      const id = await makeUser(who.email, who.name);
      await db.insert(platformOperator).values({ userId: id });
      await grantAsSystem(db, { userId: id, capabilities, source: "system_bootstrap", reason: "local demo seed (docs/tracks/t60-capabilities.md)" });
      return (await operatorScope(db, id))!;
    };
    const op = await makeOperator(DEMO_ADMIN, LOCAL_SEED_OPERATOR_CAPABILITIES);
    const accounts: DemoAccount[] = [];
    const { version: termsVersion } = await currentSellerTerms(appDb);

    const affiliateIds = await demoAffiliates(db, appDb, stores.map((s) => s.slug), hash);
    const phoneUse = new Map<string, number>(); // checkout rate limit: 10 orders per phone per 10 minutes
    let storeIndex = 0;
    const proofPicture = await readFile(join(DEMO_IMAGES_DIR, "proof.webp")); // says on its face that it is an example
    // The ids are made up: once the past orders have sent their simulated signals the destinations are switched off, or every storefront page would load real ad scripts that refuse them.
    const pixelsOff: (() => Promise<void>)[] = [];
    const trackTargets: { owner: SellerScope; orderId: number }[] = [];
    for (const s of stores) {
      const rng = prng(1000 + storeIndex++);
      const { openedAt } = demoTimeline(s.billing);
      const age = demoAgeDays(s.billing);
      const opened = (daysAgo: number) => Math.min(daysAgo, age - 1); // nothing happens before the store was there
      const ownerId = await makeUser(s.owner.email, s.owner.name);
      const staffId = await makeUser(s.staff.email, s.staff.name);
      const storeId = await createStore(op, { slug: s.slug, name: s.name, ownerUserId: ownerId });
      await db.insert(membership).values({ storeId, userId: staffId, role: "staff" }); // invitations are an e-mail flow; seed.ts does the same
      // Short-lived owner session with MFA record so the real step-up services authorise Mengantar key and bank account setup.
      const seedSessionId = randomUUID();
      await appDb.insert(session).values({ id: seedSessionId, userId: ownerId, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) });
      await recordSessionMfa(db, { sessionId: seedSessionId, userId: ownerId, method: "totp" });
      const owner = bindSession(await scopeOf(ownerId, storeId), seedSessionId);
      const staff = await scopeOf(staffId, storeId);

      // Store profile with the contact of the footer, and logo; the look follows when the pictures and collections it points at are there.
      await updateStoreProfile(owner, { name: s.name, description: s.description, whatsapp: s.whatsapp, ...s.contact, instagram: "", tiktok: "" });
      const logoBytes = await loadDemoImage(s.slug, "logo.webp", () => placeholderPng({ hue: s.hue, initials: initialsOf(s.name), size: placeholderSize }), forcePlaceholder);
      await setStoreLogo(owner, logoBytes, persist);

      // Launch-ready seller-owned shipping + bank transfer (D-79, D-80, D-85): works without any payment gateway configured,
      // and uses `production` on the local fake Mengantar transport so demo orders are real (`testOrder = false`) for dashboard and reviews.
      await acceptSellerTerms(owner, { version: termsVersion, agreed: true });
      await setPickupArea(owner, { areaId: s.pickup.areaId, areaLabel: s.pickup.areaLabel });
      await saveProviderKey(owner, {
        provider: "mengantar",
        environment: "production",
        apiKey: `DEMO-MENGANTAR-${s.slug}-0123456789`,
        proofId: await issueSellerStepUp(owner, { action: PROVIDER_KEY_ACTION, subjectId: "mengantar" }),
      });
      await confirmDedicatedAccount(owner, { confirmed: true });
      await setPickupAddress(owner, { addressText: s.pickup.addressText, contactName: s.owner.name, contactPhone: s.whatsapp.replace(/[^0-9]/g, "") });
      await saveCourierRules(owner, {
        couriers: [
          { courierCode: "JNE", enabled: true, codEnabled: true },
          { courierCode: "SiCepat", enabled: true, codEnabled: false },
        ],
      });
      await addBankAccount(owner, { ...s.bank, proofId: await issueSellerStepUp(owner, BANK_ACCOUNT_STEP_UP) });
      // Drop the temporary seed session once step-up writes are done.
      await db.delete(session).where(eq(session.id, seedSessionId));

      // Catalog with real product images (none for drafts; two angles for the first three active products). Lists show the newest first, so the flagship is made last.
      const catalog: { productId: number; slug: string; variantIds: number[]; prices: number[]; stocks: number[]; weightGrams: number[]; coverMediaId: number | null; active: boolean; tags: string[] }[] = [];
      const activeSlugs = s.products.filter((p) => !p.draft).map((p) => p.slug);
      let download: (typeof catalog)[number] | undefined;
      if (s.digital) {
        const d = s.digital;
        const productId = await createProduct(owner, { kind: "digital", title: d.title, slug: d.slug, description: d.description, status: "draft", variant: { title: "PDF", price: d.price } });
        await addAccessLink(owner, productId, d.link);
        await saveAccessNote(owner, productId, { note: d.note });
        await updateProduct(owner, productId, { title: d.title, slug: d.slug, description: d.description, status: "active" }); // only once there is something to hand over
        const cover = await loadDemoImage(s.slug, `${d.slug}.webp`, () => placeholderPng({ hue: s.hue + 70, initials: initialsOf(d.title), size: placeholderSize }), forcePlaceholder);
        const coverMediaId = (await addProductMedia(owner, productId, cover, d.title, persist)).id;
        const [v] = (await getProduct(owner, productId))!.variants;
        download = { productId, slug: d.slug, variantIds: [v!.id], prices: [v!.price], stocks: [0], weightGrams: [0], coverMediaId, active: true, tags: [] };
      }
      for (const [i, p] of [...s.products.entries()].reverse()) {
        const [first, ...rest] = p.variants;
        const withWeight = (v: (typeof p.variants)[number]) => ({ ...v, weightGrams: v.weightGrams ?? p.weight ?? 300 });
        const productId = await createProduct(owner, { title: p.title, slug: p.slug, description: p.description, status: p.draft ? "draft" : "active", variant: withWeight(first!) });
        for (const v of rest) await addVariant(owner, productId, withWeight(v));
        const variants = (await getProduct(owner, productId))!.variants;
        let coverMediaId: number | null = null;
        if (!p.draft) {
          const angles = activeSlugs.indexOf(p.slug) < 3 ? 2 : 1;
          for (let k = 0; k < angles; k++) {
            const fileName = k === 0 ? `${p.slug}.webp` : `${p.slug}-2.webp`;
            const bytes = await loadDemoImage(s.slug, fileName, () => placeholderPng({ hue: s.hue + i * 9, initials: initialsOf(p.title), size: placeholderSize, flip: k === 1 }), forcePlaceholder, k === 0 ? p.crop : undefined);
            const uploaded = await addProductMedia(owner, productId, bytes, k === 0 ? p.title : `${p.title} (tampak lain)`, persist);
            if (k === 0) coverMediaId = uploaded.id;
          }
        }
        // What it cost, before the first sale: a sale keeps the cost of its day. The last active product has none yet, so the seller sees that the profit is not complete.
        if (p.slug !== activeSlugs.at(-1)) await saveVariantCosts(owner, productId, variants.map((v) => ({ variantId: v.id, cost: String(Math.round((v.price * s.costShare) / 500) * 500) })));
        catalog.unshift({
          productId,
          slug: p.slug,
          variantIds: variants.map((v) => v.id),
          prices: variants.map((v) => v.price),
          stocks: variants.map((v) => v.stock),
          weightGrams: variants.map((v) => v.weightGrams ?? 300),
          coverMediaId,
          active: !p.draft,
          tags: p.tags,
        });
      }

      // Collections and CMS pages.
      const createdCollections: { id: number; key: string; title: string; slug: string }[] = [];
      for (const c of s.collections) {
        const productIds = catalog.filter((p) => p.active && p.tags.includes(c.key)).map((p) => p.productId);
        const id = await createCollection(owner, { title: c.title, slug: c.slug, description: c.description, status: c.status ?? "published", productIds });
        createdCollections.push({ id, key: c.key, title: c.title, slug: c.slug });
      }
      const createdPages: { id: number; slug: string; title: string }[] = [];
      for (const pg of s.pages) {
        const id = await createPage(owner, { ...pg, status: "published" });
        createdPages.push({ id, slug: pg.slug, title: pg.title });
      }

      // Published landing page tailored to the store's flagship product, using the store's accent and hero photo.
      const lpProduct = catalog.find((p) => p.active)!;
      const lpId = await createLandingPage(owner, { title: s.landing.title, slug: s.landing.slug });
      const lpImage = async (name: string, alt: string) => (await addStoreImage(owner, await loadDemoImage(s.slug, `${name}.webp`, () => placeholderPng({ hue: s.hue + 30, initials: initialsOf(s.name), size: placeholderSize }), forcePlaceholder), alt, persist)).id;
      const pictures = new Map<string, number>();
      for (const [name, alt] of [["lp-hero", s.landing.headline], ["lp-detail", s.landing.detailCaption], ["lp-video", "Sampul contoh video produk"], [s.story.image, s.story.title || s.landing.detailCaption]] as const) if (!pictures.has(name)) pictures.set(name, await lpImage(name, alt));
      // Articles, oldest first and dated back, each with its own picture.
      for (const p of [...s.posts].reverse()) {
        const crop = s.products.find((x) => x.slug === p.picture)?.crop;
        const bytes = await loadDemoImage(s.slug, `${p.picture}.webp`, () => placeholderPng({ hue: s.hue + 50, initials: initialsOf(p.title), size: placeholderSize }), forcePlaceholder, crop);
        const coverMediaId = (await addStoreImage(owner, bytes, p.alt, persist)).id;
        const id = await createPage(owner, { kind: "post", title: p.title, slug: p.slug, body: p.body, category: p.category, coverMediaId, status: "published" });
        const day = wib(-p.daysAgo, 9, 0);
        await db.update(pageTable).set({ firstPublishedAt: day, publishedAt: day }).where(eq(pageTable.id, id));
      }
      const lpBlocks: LandingBlock[] = [
        { ...(newBlock("hero", "demohero") as Extract<LandingBlock, { type: "hero" }>), headline: s.landing.headline, subheadline: s.landing.subheadline, mediaId: pictures.get("lp-hero")! },
        { ...(newBlock("signs", "demosgn1") as Extract<LandingBlock, { type: "signs" }>), title: s.landing.signsTitle, items: s.landing.signs },
        { ...(newBlock("benefits", "demoben1") as Extract<LandingBlock, { type: "benefits" }>), title: s.landing.benefitsTitle, items: s.landing.benefits },
        { ...(newBlock("image", "demoimg1") as Extract<LandingBlock, { type: "image" }>), mediaId: pictures.get("lp-detail")!, caption: s.landing.detailCaption },
        { ...(newBlock("video", "demovid1") as Extract<LandingBlock, { type: "video" }>), videoId: DEMO_VIDEO_ID, title: "Contoh video produk", mediaId: pictures.get("lp-video")! },
        { ...(newBlock("steps", "demostp1") as Extract<LandingBlock, { type: "steps" }>), title: s.landing.stepsTitle, items: s.landing.steps },
        { ...(newBlock("testimonials", "demotes1") as Extract<LandingBlock, { type: "testimonials" }>), title: s.landing.testimonialsTitle, items: s.landing.testimonials.map((t) => ({ ...t, mediaId: null })) },
        { ...(newBlock("guarantee", "demogua1") as Extract<LandingBlock, { type: "guarantee" }>), title: "", items: s.landing.guarantee },
        { ...(newBlock("order", "demoord1") as Extract<LandingBlock, { type: "order" }>), productId: lpProduct.productId, title: s.landing.orderTitle, note: s.landing.orderNote },
      ];
      const lp = (await getLandingPage(owner, lpId))!;
      const lpRevision = await saveDraft(owner, lpId, lp.draft.id, { version: 1, design: { accent: s.accent, fontScale: s.landing.fontScale }, blocks: lpBlocks });
      await publishLandingPage(owner, lpId, lpRevision);
      await createFeedToken(owner);
      await saveStoreTheme(owner, {
        template: s.template,
        theme: s.theme,
        accent: s.accent,
        look: offeredLook(s.template, { ...THEMES[s.template].look, ...s.look }),
        content: {
          announcement: s.announcement,
          featured: createdCollections.find((c) => c.key === s.featured)!.id,
          story: { mediaId: s.story.title ? pictures.get(s.story.image)! : null, title: s.story.title, text: s.story.text },
        },
      }, null);
      const saveSignals = async (enabled: boolean) => {
        const token = (provider: string) => (tokens && enabled ? `demo-${provider}-token-not-real` : undefined); // left out, the stored one stays
        if (s.signals?.meta) await saveDestination(owner, "meta", { pixelId: s.signals.meta, token: token("meta"), testEventCode: "TEST_DEMO", enabled });
        if (s.signals?.tiktok) await saveDestination(owner, "tiktok", { pixelId: s.signals.tiktok, token: token("tiktok"), testEventCode: "TEST_DEMO", enabled });
        if (s.signals?.google) await saveDestination(owner, "google", { pixelId: s.signals.google.tagId, conversionLabel: s.signals.google.label, enabled });
      };
      await saveSignals(true);
      pixelsOff.push(() => saveSignals(false));

      // Orders through the storefront cart + hosted checkout (COD and store bank transfer), then seller transitions, then back-dating.
      // Placed before creating today's live flash sale and free-shipping threshold so historical orders do not consume live flash stock caps.
      const sf = (await storefrontScope(appDb, s.slug))!;
      for (const kw of ["bandung", "jakarta", "surabaya", "wamena"]) await searchDestinationAreas(kw, fakeProviders.shipping, sf);
      const sellable = catalog.filter((p) => p.active);
      const affiliateLinks = await joinDemoProgramme(appDb, owner, affiliateIds, s.slug, sellable[0]!.productId);
      let referred = 0; // the affiliate's links take turns
      const byAffiliate = prng(9000 + storeIndex); // apart from both others
      const proofs = prng(7000 + storeIndex);
      const origins = prng(5000 + storeIndex); // apart from `rng`, whose sequence decides the plan below
      // Promotions: the public voucher is old enough for the past orders that used it; the running flash sale is made after the orders.
      const voucherFrom = Date.now() - opened(80) * DAY_MS;
      const voucher = await saveVoucher(owner, {
        ...s.promo.voucher,
        scope: "all",
        productId: null,
        collectionId: null,
        public: true,
        status: "active",
        startsAt: new Date(voucherFrom),
        endsAt: new Date(Date.now() + 14 * DAY_MS),
      });
      const voucherUses = new Map<string, number>();
      let voucherLeft = 40;

      // One product draws views and never sells, two run low (both outside the flash sale, whose stock caps need the stock).
      const flashSlugs = new Set((s.promo.flash?.items ?? []).map((i) => i.productSlug));
      const plain = sellable.slice(3).filter((p) => !flashSlugs.has(p.slug));
      const unsold = plain[0]!;
      const runningLow = plain.slice(-2);
      const selling = sellable.filter((p) => p !== unsold);

      // The past: the seller restocked what it sold, so the stock of `data.ts` is what remains for the plan.
      const history = planHistory(origins, s, storeIndex, selling, opts.history ?? s.history, age);
      const sold = new Map<number, number>();
      for (const l of history.flatMap((h) => h.lines)) {
        const id = selling[l.product]!.variantIds[l.variant]!;
        sold.set(id, (sold.get(id) ?? 0) + l.quantity);
      }
      for (const [variantId, units] of sold) await adjustStock(owner, variantId, { delta: units, reason: "Stok masuk dari pemasok (data demo)" });
      await db.update(stockAdjustment).set({ createdAt: wib(opened(119), 9, 0) }).where(eq(stockAdjustment.storeId, storeId));

      const placed: { orderId: number; createdAt: Date; origin: Origin; productIds: number[] }[] = [];
      let planCompleted = 0;
      const place = async (o: { target: Target; createdAt: Date; buyer: (typeof DEMO_BUYERS)[number]; isCod: boolean; lines: { p: (typeof catalog)[number]; vi: number; quantity: number }[]; origin: Origin; mayUseVoucher?: boolean; proof?: boolean }) => {
        const { buyer, isCod, createdAt } = o;
        if ((phoneUse.get(buyer.phone) ?? 0) >= 9) {
          await clearOrderCounters();
          phoneUse.clear();
        }
        phoneUse.set(buyer.phone, (phoneUse.get(buyer.phone) ?? 0) + 1);
        let cartId: string | undefined;
        for (const l of o.lines) cartId = await setCartLine(sf, cartId, { variantId: l.p.variantIds[l.vi], quantity: l.quantity }, "add", o.origin.source, l.p === lpProduct && isAd(o.origin.source) ? s.landing.slug : undefined);
        const subtotal = o.lines.reduce((n, l) => n + l.p.prices[l.vi]! * l.quantity, 0);
        const uses = voucherUses.get(buyer.phone) ?? 0;
        const useVoucher = Boolean(o.mayUseVoucher) && voucherLeft > 0 && uses < s.promo.voucher.buyerUsageLimit && subtotal >= s.promo.voucher.minPurchaseIdr;
        if (useVoucher) {
          voucherLeft--;
          voucherUses.set(buyer.phone, uses + 1);
        }
        const area = FAKE_AREAS[buyer.areaIndex]!;
        const courier = isCod || rng() < 0.5 ? "JNE" : "SiCepat";
        const isDownload = o.lines.every((l) => l.p === download);
        const quote = isDownload ? null : await checkoutShippingOptions(sf, area.id, { lines: o.lines.map((l) => ({ quantity: l.quantity, weightGrams: l.p.weightGrams[l.vi]! })), subtotal }, fakeProviders.shipping);
        const affiliateOrder = affiliateLinks.length > 0 && createdAt.getTime() > Date.now() - 75 * DAY_MS && byAffiliate() < 0.15 + 0.05 * affiliateLinks.length;
        const viaLink = affiliateOrder ? affiliateLinks[referred++ % affiliateLinks.length] : undefined;
        const { orderId } = await placeOrder(
          appDb,
          cartId,
          {
            idempotencyKey: randomUUID(),
            buyerName: buyer.name,
            buyerPhone: buyer.phone,
            buyerEmail: buyer.email,
            ...(quote ? { shippingAddress: buyer.address, destinationAreaId: area.id, destinationAreaLabel: area.label, courier, shippingQuote: formatShippingQuote(quote.options) } : {}),
            paymentMethod: isCod ? "cod" : "bank_transfer",
            ...(useVoucher ? { voucherCode: voucher.code } : {}),
          },
          fakeProviders,
          viaLink ? { referral: { clickIds: [await demoClick(appDb, viaLink)] } } : {},
        );

        const steps = isDownload && o.target === "completed" ? (["pay"] as const) : (isCod ? COD_STEPS : TRANSFER_STEPS)[o.target];
        // Six of ten who transfer send a picture of it, and the seller looks at it before confirming.
        const sendProof = () => uploadPaymentProof(appDb, { storeId, orderId }, [proofPicture], writeProofFile);
        let proofId = o.proof || (!isCod && steps[0] === "pay" && proofs() < 0.6) ? (await sendProof()).id : undefined;
        if (o.proof && storeIndex % 2 === 1 && !isDownload) {
          await rejectPaymentProof(owner, { orderId, proofId, reason: "Fotonya terpotong, nominalnya tidak kelihatan. Kirim ulang ya." });
          proofId = (await sendProof()).id;
        }
        let at = createdAt;
        const stepTimes: { action: DemoStep; at: Date }[] = [];
        for (const action of steps) {
          const actor = action === "confirm" || action === "pay" || action === "reject" || action === "cancel" ? owner : rng() < 0.5 ? owner : staff;
          const input =
            action === "ship"
              ? { trackingNumber: `DEMO-${courier.toUpperCase()}-${String(between(rng, 10_000_000, 99_999_999))}` }
              : REASONS[action]
                ? { reason: pick(rng, REASONS[action]!) }
                : {};
          if (action === "complete" || action === "return") {
            const [to, note] = action === "complete" ? (["completed", "Terkirim (data demo)"] as const) : (["returned", "Paket kembali ke penjual (data demo)"] as const);
            await withStore(db, storeId, (tx) => applyProviderTransition(tx, storeId, orderId, to, { source: "provider", note }));
          } else if (action === "pay" && !isCod) await confirmBankTransfer(owner, { orderId, reason: "Mutasi transfer masuk sesuai total pesanan (data demo)", ...(proofId ? { proofId } : {}) });
          else await transitionOrder(actor, orderId, action, input);
          // The parcel travels for a day to three; what the seller does takes hours.
          at = plusHours(at, (action === "complete" || action === "return" ? between(rng, 24, 72) : between(rng, 1, 18)) + rng());
          stepTimes.push({ action, at });
        }
        // T-194: the goods of older returns were looked at, all still fit to sell; the youngest ones wait on the overview.
        if (o.target === "returned" && createdAt.getTime() < Date.now() - 45 * DAY_MS) {
          const goods = await db.select({ variantId: orderLine.variantId, sellable: orderLine.quantity }).from(orderLine).where(and(eq(orderLine.orderId, orderId), eq(orderLine.trackStock, true)));
          if (goods.length > 0) await checkReturn(owner, orderId, { lines: goods });
        }
        await backdate(db, orderId, cartId!, createdAt, stepTimes, isCod);
        placed.push({ orderId, createdAt, origin: o.origin, productIds: [...new Set(o.lines.map((l) => l.p.productId))] });
        return orderId;
      };

      // An ended flash sale with results: made live for the orders of its three days, then moved to when it was.
      const flashFrom = wib(47, 0, 0).getTime();
      const flashTo = flashFrom + 3 * DAY_MS;
      const hadFlash = s.promo.flash !== undefined && age > 50;
      const pastFlash = {
        title: "Flash Sale Gajian",
        status: "active" as const,
        items: selling.slice(0, 3).map((p) => ({ variantId: p.variantIds[0]!, salePriceIdr: Math.round((p.prices[0]! * 0.85) / 1000) * 1000, stockCap: null })),
      };
      let pastFlashId: number | undefined;
      let pastFlashOpen = false;
      const pastFlashWindow = async (open: boolean) => {
        const window = open ? { startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + DAY_MS) } : { startsAt: new Date(flashFrom), endsAt: new Date(flashTo) };
        pastFlashId = (await saveFlashSale(owner, { ...pastFlash, ...window }, pastFlashId)).id;
        pastFlashOpen = open;
      };

      // Placed oldest first, so order numbers (the list's newest-first sort) follow the back-dated times.
      const planned = [
        ...ORDER_PLAN.map((plan, n) => ({ plan, n, past: undefined, createdAt: wib(opened(between(rng, plan.days[0], plan.days[1])), between(rng, 8, 20), between(rng, 0, 59)) })),
        ...history.map((past) => ({ plan: undefined, n: -1, past, createdAt: past.createdAt })),
        ...(download ? DIGITAL_DAYS.filter((d) => d < age - 1) : []).map((d, i) => ({ plan: undefined, n: i, past: undefined, createdAt: wib(d, 19, 5 + 7 * i) })),
      ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      for (const { plan, n, past, createdAt } of planned) {
        const inFlash = hadFlash && createdAt.getTime() >= flashFrom && createdAt.getTime() < flashTo;
        if (inFlash !== pastFlashOpen) await pastFlashWindow(inFlash);
        if (past) {
          await place({
            target: past.target,
            createdAt,
            buyer: past.buyer,
            isCod: past.cod,
            lines: past.lines.map((l) => ({ p: selling[l.product]!, vi: l.variant, quantity: l.quantity })),
            origin: past.origin,
            mayUseVoucher: !inFlash && createdAt.getTime() > voucherFrom && origins() < 0.3,
          });
          continue;
        }
        if (!plan) {
          const withMail = DEMO_BUYERS.filter((b) => b.email); // the link goes there
          const waits = createdAt.getTime() > Date.now() - DAY_MS;
          await place({ target: waits ? "awaiting_payment" : "completed", createdAt, buyer: withMail[(n + storeIndex) % withMail.length]!, isCod: false, lines: [{ p: download!, vi: 0, quantity: 1 }], origin: pickOrigin(origins, s), proof: waits });
          continue;
        }
        // Buyer: the repeat buyer (index 0) on the first pending COD order and the rejected one (risk
        // signal "repeat cancelled"), the incomplete address on the second pending one; others random.
        let buyer = plan.target === "rejected" || (plan.target === "awaiting_confirmation" && n === 10) ? DEMO_BUYERS[0]! : plan.target === "awaiting_confirmation" ? DEMO_BUYERS[INCOMPLETE_ADDRESS_BUYER]! : pick(rng, DEMO_BUYERS.slice(1, INCOMPLETE_ADDRESS_BUYER));
        let isCod = plan.pay === "cod" || (plan.pay === "mix" && rng() < 0.6);
        if (buyer.areaIndex === NO_COD_AREA_INDEX) {
          // No courier offers COD there: pay by bank transfer, or swap the buyer when the target state is COD-only.
          if (COD_ONLY.has(plan.target)) buyer = DEMO_BUYERS[1]!;
          else isCod = false;
        }

        // 1–3 lines from variants that still have stock (checkout decrements; cancellations restock later).
        // Anchor the first three completed orders on the store's top three products so their PDPs always receive real reviews.
        const anchor = plan.target === "completed" && planCompleted < 3 ? selling[planCompleted] : undefined;
        let left = between(rng, 1, 3);
        const lines: { p: (typeof catalog)[number]; vi: number; quantity: number }[] = [];
        for (const p of [...(anchor ? [anchor] : []), ...selling.filter((x) => x !== anchor).sort(() => rng() - 0.5)]) {
          const vi = p === anchor ? 0 : between(rng, 0, p.variantIds.length - 1);
          const quantity = Math.min(p.stocks[vi]!, p.prices[vi]! < 60_000 ? between(rng, 1, 3) : between(rng, 1, 2));
          if (quantity < 1) continue;
          p.stocks[vi]! -= quantity;
          lines.push({ p, vi, quantity });
          if (--left === 0) break;
        }
        await place({ target: plan.target, createdAt, buyer, isCod, lines, origin: pickOrigin(origins, s), proof: plan.proof });
        if (plan.target === "completed") planCompleted++;
      }
      if (pastFlashOpen) await pastFlashWindow(false);
      await settleDemoCommissions(opts.ownerDb ?? db, appDb, owner, affiliateIds, s.slug, s.bank);
      await seedDesk(s, storeId, owner, staff, sf);
      await createInvitation(owner, dbMailer(appDb), { email: `staf-baru-${storeIndex}@${DEMO_EMAIL_DOMAIN}`, role: "staff" }, (token) => `${process.env.BETTER_AUTH_URL ?? "http://localhost:3000"}/invite/${token}`);

      // Two products nearly gone, so "stok menipis" has something to show.
      for (const p of runningLow)
        for (const v of (await getProduct(owner, p.productId))!.variants) {
          const target = Math.min(v.stock, 3);
          if (v.stock > target) await adjustStock(owner, v.id, { delta: target - v.stock, reason: "Penyesuaian stok opname (data demo)" });
        }

      // T-180: the visits behind those orders, as the daily totals the storefront would have counted.
      const traffic = planTraffic(
        origins,
        s,
        placed,
        [...[...selling, ...(download ? [download] : [])].map((p, i) => ({ id: p.productId, interest: 1 / (i + 1.5), sells: true })), { id: unsold.productId, interest: 0.3, sells: false }],
        age,
      );
      await withStore(appDb, storeId, async (tx) => {
        await tx.insert(storeTrafficDaily).values(traffic.days.map((d) => ({ storeId, ...d })));
        await tx.insert(productTrafficDaily).values(traffic.products.map((d) => ({ storeId, ...d })));
        // T-204 S-09: the ads of the demo store open its landing page.
        const onLanding = new Map<string, number>();
        for (const d of traffic.days) if (isAd(d.source)) onLanding.set(d.day, (onLanding.get(d.day) ?? 0) + d.visits);
        if (onLanding.size) await tx.insert(landingTrafficDaily).values([...onLanding].map(([day, visits]) => ({ storeId, landingPageId: lpId, day, visits })));
      });

      // T-170: product reviews from completed orders that hold the product they are about, one review per order; approved and answered through the service, then dated a few days after the parcel came.
      const bought = await withStore(appDb, storeId, (tx) =>
        tx
          .select({ orderId: orderLine.orderId, variantId: orderLine.variantId, productId: variant.productId, doneAt: order.updatedAt })
          .from(orderLine)
          .innerJoin(order, and(eq(order.storeId, orderLine.storeId), eq(order.id, orderLine.orderId)))
          .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
          .where(and(eq(orderLine.storeId, storeId), eq(order.status, "completed")))
          .orderBy(asc(order.createdAt), asc(orderLine.variantId)),
      );
      const reviewed = new Set<number>();
      const written = new Map<number, { waiting?: boolean | undefined; reply?: string | undefined; doneAt: Date }>();
      const write = async (line: (typeof bought)[number], spec: { rating: number; body: string; waiting?: boolean | undefined; reply?: string | undefined }) => {
        reviewed.add(line.orderId);
        await submitReview(appDb, { storeId, orderId: line.orderId }, { variantId: line.variantId, rating: spec.rating, body: spec.body });
        written.set(line.orderId, { waiting: spec.waiting, reply: spec.reply, doneAt: line.doneAt });
      };
      for (const spec of s.reviews) {
        const productId = catalog.find((c) => c.slug === spec.product)!.productId;
        const free = bought.filter((l) => l.productId === productId && !reviewed.has(l.orderId));
        const line = spec.waiting ? free.at(-1) : free[Math.floor(free.length / 2)];
        if (line) await write(line, spec);
      }
      for (const spec of s.digital?.reviews ?? []) {
        const line = bought.find((l) => l.productId === download!.productId && !reviewed.has(l.orderId));
        if (line) await write(line, spec);
      }
      // And half of everybody else, on one of the things they bought; the two youngest still wait for the seller.
      const opinions = prng(11_000 + storeIndex);
      const nextReview = reviewWriter(opinions, s);
      const byOrder = new Map<number, typeof bought>();
      for (const l of bought) if (l.productId !== download?.productId && !reviewed.has(l.orderId)) byOrder.set(l.orderId, [...(byOrder.get(l.orderId) ?? []), l]);
      const others = [...byOrder.values()].filter(() => opinions() < 0.55);
      for (const [i, lines] of others.entries()) await write(pick(opinions, lines), { ...nextReview(), ...(i >= others.length - 2 && others.length > 4 ? { waiting: true, reply: undefined } : {}) });
      const made = await withStore(appDb, storeId, (tx) => tx.select({ id: productReview.id, orderId: productReview.orderId }).from(productReview).where(eq(productReview.storeId, storeId)).orderBy(asc(productReview.id)));
      for (const r of made) {
        const w = written.get(r.orderId)!;
        if (!w.waiting) await setReviewStatus(owner, r.id, "shown");
        if (w.reply) await answerReview(owner, r.id, w.reply);
        const at = plusHours(w.doneAt, 20 + (r.id % 40)).toISOString();
        const answered = plusHours(w.doneAt, 26 + (r.id % 40)).toISOString();
        await (opts.ownerDb ?? db).execute(sql`update public.product_review set created_at = ${at}::timestamptz, updated_at = ${w.reply ? answered : at}::timestamptz, replied_at = case when replied_at is null then null else ${answered}::timestamptz end where id = ${r.id} and store_id = ${storeId}`);
      }
      await datePayments(opts.ownerDb ?? db, storeId);

      // Promotions beside the voucher above: one running 7-day flash sale with stock cap, and an enabled promo hub with the 3:1 banner.
      const nowMs = Date.now();
      const flashItems = (s.promo.flash?.items ?? [])
        .map((item) => {
          const prod = catalog.find((c) => c.slug === item.productSlug);
          const variantId = prod?.variantIds[item.variantIndex];
          const remainingStock = prod?.stocks[item.variantIndex] ?? 0;
          return prod && variantId && remainingStock > 0 ? { variantId, salePriceIdr: item.salePriceIdr, stockCap: item.stockCap } : null;
        })
        .filter((x): x is { variantId: number; salePriceIdr: number; stockCap: number } => x !== null);
      if (s.promo.flash && flashItems.length > 0) {
        await saveFlashSale(owner, {
          title: s.promo.flash.title,
          startsAt: new Date(nowMs - 60_000),
          endsAt: new Date(nowMs + 7 * 24 * 3_600_000),
          status: "active",
          items: flashItems,
        });
      }
      // Promo hub banner goes through addProductMedia (attached to the flagship active product after its product photos so position 0 stays the product cover).
      const bannerBytes = await loadDemoImage(s.slug, "banner.webp", () => placeholderPng({ hue: s.hue + 15, initials: initialsOf(s.name), size: placeholderSize }), forcePlaceholder);
      const bannerMedia = await addProductMedia(owner, lpProduct.productId, bannerBytes, `Banner ${s.promo.hubTitle}`, persist);
      await savePromoHub(owner, {
        enabled: true,
        title: s.promo.hubTitle,
        subtitle: s.promo.hubSubtitle,
        bannerMediaId: bannerMedia.id,
        bannerCtaLabel: s.promo.bannerCtaLabel,
        bannerCtaHref: `/kategori/${createdCollections[0]!.slug}`,
        freeShipEnabled: true,
        freeShipThresholdIdr: s.promo.freeShipThresholdIdr,
        percentRounding: "floor",
        featuredCollectionIds: createdCollections.slice(0, 2).map((c) => c.id),
      });

      // T-170: header and footer in the store's own words: collections under one heading, or beside each other where the store has no `menu.group`.
      const page = (slugVal: string): MenuItemInput => {
        const p = createdPages.find((x) => x.slug === slugVal)!;
        return { label: p.title, target: "page", targetId: p.id, children: [] };
      };
      const collectionItems = createdCollections.map((c) => ({ label: c.title, target: "collection" as const, targetId: c.id }));
      const landingItem: MenuItemInput = { label: s.menu.landing, target: "landing", targetId: lpId, children: [] };
      const guideItem: MenuItemInput = { ...page(s.pages.at(-1)!.slug), label: s.menu.guide };
      const headerItems: MenuItemInput[] = [
        ...(s.menu.group ? [{ label: s.menu.group, target: "products" as const, children: collectionItems }] : collectionItems.map((c) => ({ ...c, children: [] }))),
        landingItem,
        ...(s.menu.group ? [{ label: "Promo", target: "promo" as const, children: [] }] : []),
        guideItem,
        { label: "Blog", target: "blog", children: [] },
      ];
      const footerItems: MenuItemInput[] = [...s.pages.map((p) => page(p.slug)), { label: "Promo", target: "promo", children: [] }];
      await saveMenu(owner, "header", headerItems);
      await saveMenu(owner, "footer", footerItems);

      // T-47: one booked fake shipment per store: the paid `placed` transfer order goes through the real booking path (fake courier); tracking is read after the settle below.
      const [shippable] = await db.select({ id: order.id, courierCode: order.courierCode }).from(order).where(and(eq(order.storeId, storeId), eq(order.status, "placed"), eq(order.paymentMethod, "bank_transfer"))).orderBy(asc(order.id)).limit(1);
      if (shippable) {
        const slot = pickupTimes([shippable.courierCode ?? "JNE"]).first;
        await bookShipment(owner, shippable.id, { pickupType: "scheduled_pickup", pickupAt: slot, pickupVolume: "motor" });
        trackTargets.push({ owner, orderId: shippable.id });
      }
      await db.update(store).set({ createdAt: openedAt }).where(eq(store.id, storeId));
      await db.update(user).set({ createdAt: openedAt }).where(inArray(user.id, [ownerId, staffId]));
      accounts.push({ name: s.name, slug: s.slug, billing: s.billing, storeId, owner, ownerEmail: s.owner.email, ownerName: s.owner.name });
      log(`seed-demo: ${s.name} (${s.slug}) ready — ${catalog.length} products, ${planned.length} orders`);
    }

    // Settle the outbox like the worker would: e-mails (dev outbox), simulated ad signals, shipment bookings.
    let jobsDone = 0;
    let jobsFailed = 0;
    const settle = async () => {
      for (;;) {
        const out = await runOnce(db, { workerId: "seed-demo", batch: 100, providers: fakeProviders });
        if (out.length === 0) break;
        for (const o of out) {
          if (o.status === "done") jobsDone++;
          else {
            jobsFailed++;
            log(`seed-demo: job ${o.id} (${o.kind}) ${o.status}: ${o.error ?? ""}`);
          }
        }
      }
    };
    await settle();
    for (const t of trackTargets) await refreshTracking(t.owner, t.orderId); // the fake courier answers ON DELIVERY with the first tracking lines
    await settle();
    // The Purchase events of past orders happened when the order did.
    await db.execute(sql`update signal_event e set created_at = o.created_at from "order" o join store s on s.id = o.store_id where e.store_id = o.store_id and e.event_id = 'purchase:' || o.id and s.slug like ${`${DEMO_SLUG_PREFIX}%`}`);
    for (const off of pixelsOff) await off();
    if (opts.platform) {
      // Last: a store that is past due soon refuses writes.
      const finance = await makeOperator(DEMO_FINANCE, ["dashboard.read", "tenants.read", "audit.read", "cases.read", "cases.write", "finance.read", "billing.read", "billing.manage", "ops.issues.report"]);
      await seedDemoBilling(db, opts.ownerDb ?? db, finance, op, accounts);
      const disputing = affiliateIds.raka;
      await seedDemoConsole(finance, op, accounts, disputing ? [{ id: disputing, slug: "demo-glow-skin" }] : []);
    }
    await demoLogs(db);
    const c = await counts(db, appDb);
    log(`seed-demo: done — ${c.stores} stores, ${c.users} users, ${c.products} products, ${c.media} images, ${c.logos} logos, ${c.orders} orders (${c.statuses.length} statuses), ${c.vouchers} vouchers, ${c.flashSales} flash sales, ${c.reviews} reviews, ${jobsDone} jobs settled${jobsFailed ? `, ${jobsFailed} failed` : ""}`);
    return { skipped: false, counts: { ...c, jobsDone, jobsFailed }, mediaDir: mediaRoot };
  } finally {
    setBookingAdapter(null);
    setProviderCheckTransport(null);
    await closeAppDb();
  }
}

const ORDER_NOTES = ["Pembeli minta dikirim sebelum jam 12, rumahnya kosong sorenya.", "Sudah di-WA, alamatnya yang pagar hijau sebelah warung.", "Bungkus kado, kartu ucapan sudah ditulis."];
const CUSTOMER_NOTES = ["Langganan. Biasanya minta nota dimasukkan ke paket.", "Pernah salah kirim ukuran, ongkir baliknya kita yang bayar."];

/** The rest of a seller's desk: notes, COD money that came in, and checkouts that were left half-way. */
async function seedDesk(s: DemoStore, storeId: number, owner: SellerScope, staff: SellerScope, sf: StorefrontScope) {
  const recent = await withStore(owner.exec, storeId, (tx) => tx.select({ id: order.id, status: order.status, method: order.paymentMethod, paidAt: order.paidAt }).from(order).where(eq(order.storeId, storeId)).orderBy(asc(order.createdAt)));
  const open = recent.filter((o) => o.status === "processing" || o.status === "placed" || o.status === "shipped");
  for (const [i, o] of open.slice(-3).entries()) await addOrderNote(i % 2 ? owner : staff, o.id, { body: ORDER_NOTES[i]! });
  const { customers } = await listCustomers(owner, { sort: "orders" });
  for (const [i, c] of customers.slice(0, 2).entries()) await addCustomerNote(i ? owner : staff, c.id, { body: CUSTOMER_NOTES[i]! });

  // Couriers pay COD out weekly: everything older than nine days has come in, the last days still wait.
  const weeks = new Map<number, number[]>();
  for (const o of recent) {
    if (o.method !== "cod" || o.status !== "completed" || !o.paidAt) continue;
    const week = Math.floor((Date.now() - o.paidAt.getTime()) / DAY_MS / 7);
    if (week >= 1) weeks.set(week, [...(weeks.get(week) ?? []), o.id]);
  }
  for (const [week, orderIds] of weeks) {
    const receivedOn = jakartaDate(new Date(Date.now() - (week * 7 - 3) * DAY_MS));
    await markCodPaidOut(owner, { orderIds, receivedOn, courierRef: `JNE-COD-${receivedOn.replaceAll("-", "")}` });
  }

  const [first, second] = await withStore(owner.exec, storeId, (tx) => tx.select({ id: variant.id }).from(variant).innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId))).where(and(eq(variant.storeId, storeId), eq(product.status, "active"), sql`${variant.stock} > 5`)).orderBy(asc(variant.id)).limit(2));
  for (const [i, v] of [first, second].entries()) {
    if (!v) continue;
    const buyer = DEMO_BUYERS[i + 2]!;
    const cartId = await setCartLine(sf, undefined, { variantId: v.id, quantity: 1 }, "add", "whatsapp");
    await captureCheckoutSession(owner.exec, cartId, { buyerName: buyer.name, buyerPhone: buyer.phone, buyerEmail: i ? "" : (buyer.email ?? ""), shippingAddress: i ? "" : buyer.address });
  }
}

/** Spread one order over time: created_at, each history row, confirmed/paid markers, restock rows and the cart. No service owns timestamps. */
async function backdate(db: Db, orderId: number, cartId: string, createdAt: Date, steps: { action: DemoStep; at: Date }[], isCod: boolean) {
  const last = steps.at(-1)?.at ?? createdAt;
  const confirmedAt = steps.find((s) => s.action === "confirm")?.at ?? null;
  const paidAt = steps.find((s) => s.action === (isCod ? "complete" : "pay"))?.at ?? null; // COD is paid at the door
  await db.update(order).set({ createdAt, updatedAt: last, ...(confirmedAt ? { confirmedAt } : {}), ...(paidAt ? { paidAt } : {}) }).where(eq(order.id, orderId));
  await db.update(cart).set({ createdAt: new Date(createdAt.getTime() - 7 * 60_000) }).where(eq(cart.id, cartId));
  const history = await db.select({ id: orderStatusHistory.id }).from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId)).orderBy(asc(orderStatusHistory.id));
  for (const [i, h] of history.entries()) {
    const at = steps[i]?.at ?? last;
    await db.update(orderStatusHistory).set({ createdAt: at }).where(eq(orderStatusHistory.id, h.id));
  }
  const restock = steps.find((s) => s.action === "reject" || s.action === "cancel" || s.action === "return");
  if (restock) await db.update(stockAdjustment).set({ createdAt: restock.at }).where(eq(stockAdjustment.orderId, orderId));
}

/** A proof, its decision, the confirmation and the access to a download carry the time of their order, not of the seed. Their guards refuse that to every login role, so the owner of the tables lifts them in one transaction, for this demo store only. */
async function datePayments(ownerDb: Db, storeId: number) {
  const mine = sql`o.store_id = ${storeId} and exists (select 1 from public.store s where s.id = o.store_id and s.slug like ${`${DEMO_SLUG_PREFIX}%`})`;
  const TABLES = ["payment_proof", "bank_transfer_confirmation", "digital_grant"];
  await ownerDb.transaction(async (tx) => {
    for (const t of TABLES) await tx.execute(sql`alter table public.${sql.identifier(t)} disable trigger user`);
    await tx.execute(sql`update public.payment_proof p set created_at = least(o.created_at + interval '35 minutes' - case when p.status = 'rejected' then interval '20 minutes' else interval '0' end, coalesce(o.paid_at, now())),
      decided_at = case when p.decided_at is null then null when p.status = 'rejected' then o.created_at + interval '25 minutes' else o.paid_at end from public."order" o where o.id = p.order_id and o.store_id = p.store_id and ${mine}`);
    await tx.execute(sql`update public.bank_transfer_confirmation c set created_at = o.paid_at from public."order" o where o.id = c.order_id and o.store_id = c.store_id and o.paid_at is not null and ${mine}`);
    await tx.execute(sql`update public.digital_grant g set granted_at = o.paid_at, updated_at = o.paid_at from public."order" o where o.id = g.order_id and o.store_id = g.store_id and ${mine}`);
    for (const t of TABLES) await tx.execute(sql`alter table public.${sql.identifier(t)} enable trigger user`);
  });
}

/** A handful of warn/error events in the last hour so the Log System has something to show. Messages start with `demo: ` (reset marker). */
async function demoLogs(db: Db) {
  const demoStores = await db.select({ id: store.id }).from(store).where(like(store.slug, `${DEMO_SLUG_PREFIX}%`)).orderBy(asc(store.id));
  const sid = (i: number) => demoStores[i % demoStores.length]?.id;
  const now = Date.now();
  const events: Parameters<typeof recordLogEvent>[1][] = [
    { level: "warn", message: "demo: ongkir provider lambat, memakai percobaan ulang", module: "checkout", time: new Date(now - 52 * 60_000), fields: { operation: "shippingOptions", provider: "mengantar", duration_ms: 4120, store_id: sid(0), route: "/checkout" } },
    { level: "error", message: "demo: stok tidak cukup saat checkout", module: "checkout", time: new Date(now - 47 * 60_000), fields: { operation: "placeOrder", code: "out_of_stock", store_id: sid(1), route: "/checkout" } },
    { level: "warn", message: "demo: percobaan masuk melebihi batas", module: "auth", time: new Date(now - 41 * 60_000), fields: { operation: "signIn", code: "rate_limited", route: "/login", status: 429 } },
    { level: "error", message: "demo: halaman produk gagal dirender", module: "storefront.catalog", time: new Date(now - 33 * 60_000), fields: { operation: "render", error_name: "TypeError", digest: "demo-1a2b3c", store_id: sid(2), route: "/s/[store]/produk/[slug]", status: 500 } },
    { level: "warn", message: "demo: job outbox dicoba ulang", module: "worker", time: new Date(now - 26 * 60_000), fields: { operation: "signal.deliver", outcome: "retry", store_id: sid(0) } },
    { level: "warn", message: "demo: handoff checkout kedaluwarsa", module: "checkout", time: new Date(now - 18 * 60_000), fields: { operation: "consumeHandoff", code: "expired", store_id: sid(3), route: "/checkout/h/[token]" } },
    { level: "error", message: "demo: gambar produk tidak ditemukan di MEDIA_DIR", module: "storefront.catalog", time: new Date(now - 11 * 60_000), fields: { operation: "readMedia", code: "ENOENT", store_id: sid(1), route: "/s/[store]/media/[id]", status: 404 } },
    { level: "warn", message: "demo: permintaan API etalase tanpa token channel", module: "api.storefront", time: new Date(now - 4 * 60_000), fields: { operation: "authenticate", code: "unauthorized", status: 401, route: "/api/storefront/v1/products" } },
  ];
  for (const e of events) await recordLogEvent(db, e);
}

async function counts(db: Db, appDb: Db): Promise<SeedDemoCounts> {
  const [c] = rows<Record<string, string | null>>(
    await db.execute(sql`
      with s as (select id from store where slug like ${`${DEMO_SLUG_PREFIX}%`})
      select
        (select count(*) from s) as stores,
        (select count(*) from "user" where email like ${`%@${DEMO_EMAIL_DOMAIN}`}) as users,
        (select count(*) from product where store_id in (select id from s)) as products,
        (select count(*) from variant where store_id in (select id from s)) as variants,
        (select count(*) from media where store_id in (select id from s)) as media,
        (select count(*) from collection where store_id in (select id from s)) as collections,
        (select count(*) from page where store_id in (select id from s)) as pages,
        (select count(*) from "order" where store_id in (select id from s)) as orders,
        (select string_agg(distinct status, ',') from "order" where store_id in (select id from s)) as statuses,
        (select count(*) from job where store_id in (select id from s) and status = 'done') as jobs_done,
        (select count(*) from job where store_id in (select id from s) and status in ('dead', 'unknown')) as jobs_failed,
        (select count(*) from signal_event where store_id in (select id from s)) as signal_events,
        (select count(*) from mail_outbox where to_email like ${`%@${DEMO_EMAIL_DOMAIN}`}) as mails,
        (select count(*) from system_log where message like ${"demo: %"}) as logs,
        (select count(*) from landing_page where store_id in (select id from s) and status = 'published') as landing_pages,
        (select count(*) from shipment where store_id in (select id from s) and tracking_number is not null and booked_at is not null and jsonb_array_length(tracking_history) >= 1) as shipments,
        (select count(*) from feed_token where store_id in (select id from s) and status = 'active') as feed_tokens,
        (select count(*) from store where id in (select id from s) and logo_width is not null and logo_height is not null) as logos,
        (select count(*) from discount where store_id in (select id from s) and status = 'active') as vouchers,
        (select count(*) from flash_sale where store_id in (select id from s) and status = 'active' and ends_at > now()) as flash_sales,
        (select count(*) from promo_hub where store_id in (select id from s) and enabled = true and banner_media_id is not null) as promo_hubs,
        (select count(*) from product_review where store_id in (select id from s) and status = 'shown') as reviews,
        (select count(*) from product_review where store_id in (select id from s) and reply is not null) as review_replies
    `),
  );
  // store_menu and the visit totals hold no bukalaris_platform SELECT in the isolation registry, so count per demo store through appDb.
  const demoStores = await db.select({ id: store.id }).from(store).where(like(store.slug, `${DEMO_SLUG_PREFIX}%`));
  let menus = 0;
  let trafficDays = 0;
  for (const s of demoStores) {
    const [m] = await withStore(appDb, s.id, (tx) => tx.select({ n: count() }).from(storeMenu).where(eq(storeMenu.storeId, s.id)));
    menus += m?.n ?? 0;
    const [t] = await withStore(appDb, s.id, (tx) => tx.select({ n: countDistinct(storeTrafficDaily.day) }).from(storeTrafficDaily).where(eq(storeTrafficDaily.storeId, s.id)));
    trafficDays += t?.n ?? 0;
  }
  const n = (k: string) => Number(c![k] ?? 0);
  return {
    stores: n("stores"),
    users: n("users"),
    products: n("products"),
    variants: n("variants"),
    media: n("media"),
    collections: n("collections"),
    pages: n("pages"),
    orders: n("orders"),
    statuses: (c!.statuses ? c!.statuses.split(",") : []) as OrderStatus[],
    jobsDone: n("jobs_done"),
    jobsFailed: n("jobs_failed"),
    signalEvents: n("signal_events"),
    mails: n("mails"),
    logs: n("logs"),
    landingPages: n("landing_pages"),
    shipments: n("shipments"),
    feedTokens: n("feed_tokens"),
    logos: n("logos"),
    vouchers: n("vouchers"),
    flashSales: n("flash_sales"),
    promoHubs: n("promo_hubs"),
    reviews: n("reviews"),
    reviewReplies: n("review_replies"),
    menus,
    trafficDays,
  };
}

// ── CLI: `node src/demo/seed-demo.ts [--reset]` (package script `seed:demo`) ──────────
if (process.argv[1] && /seed-demo\.ts$/.test(process.argv[1])) {
  const db = platformDb();
  const appDb = process.env.DATABASE_URL ? createDb(process.env.DATABASE_URL, "DATABASE_URL", { expectedRole: "bukalaris_app" }) : undefined;
  const ownerDb = createDb(process.env.MIGRATION_DATABASE_URL, "MIGRATION_DATABASE_URL"); // append-only evidence is erased only by the owner role
  try {
    const r = await seedDemo(db, { reset: process.argv.includes("--reset"), platform: true, log: console.log, appDb, ownerDb });
    const { statuses, ...c } = r.counts;
    console.log(`seed-demo: rows ${JSON.stringify(c)} statuses=${statuses.length}`);
    if (!r.skipped) {
      console.log(`seed-demo: images in ${r.mediaDir}`);
      console.log(`seed-demo: logins (password "${DEMO_PASSWORD}"): ${[DEMO_ADMIN, DEMO_FINANCE, ...DEMO_STORES.flatMap((s) => [s.owner, s.staff])].map((u) => u.email).join(", ")}; at /affiliate: ${Object.values(DEMO_AFFILIATES).map((a) => a.email).join(", ")}`);
    }
  } finally {
    await Promise.all([db.$client.end(), appDb?.$client.end(), ownerDb.$client.end()]);
  }
}
