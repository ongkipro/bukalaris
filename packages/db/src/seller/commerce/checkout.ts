import { createHash } from "node:crypto";
import { and, asc, count, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../../client.ts";
import "../../payments/jobs.ts"; // registers the payment.* handlers, reconcilers and schedules (T-49)
import { enqueueOrderNotifications } from "../../ops/jobs/notify.ts";
import { queueSoldOutCheck } from "../../ops/jobs/sold-out.ts";
import { type PaymentAdapter, type Providers, type Area, type ShippingAdapter } from "../../payments/providers.ts";
import { createOrderPaymentAttempt } from "../../payments/attempts.ts";
import { assertChannelStillOffered, currentFeeSchedule, paymentPlan, pickStorePaymentChannel, storePaymentMethods, type StorePaymentMethods } from "../../payments/seller.ts";
import { COD_FEE_CODE, paymentFee, type FeeSchedule } from "../../payments/contract.ts";
import { storePaymentAccount } from "../../payments/schema-payments.ts";
import { storeShippingSetting } from "../../shipping/schema-shipping.ts";
import { isBoundaryRefusal, storeMoneyMode, type MoneyMode } from "../../ledger/boundary.ts";
import type { SellerOwnedMoney } from "../../ledger/ledger.ts";
import { orderPaymentOutcome, orderPaymentView } from "../../payments/view.ts";
import { buyerFingerprint } from "../../buyer/fingerprint.ts";
import { enqueueBuyerResolve } from "../../buyer/jobs.ts"; // registers the buyer.resolve handler and policy (T-57)
import { phoneLookupKey } from "../../buyer/normalize.ts";
import { checkoutPromotions, recordPromotionRedemptions, VOUCHER_REDEEM_LIMITS, type PromotionFee } from "../../promotions/checkout.ts";
import { writeOrderFinancials } from "../../ledger/ledger.ts";
import { orderFinancials } from "../../ledger/schema-ledger.ts";
import { CLICK_ID_RE } from "../../affiliate/code.ts";
import { planAffiliateCommission, recordAffiliateAttribution, usableTypedCode } from "../../affiliate/referral.ts";
import { CLICK_COOKIE_MAX_IDS } from "../../affiliate/settings.ts";
import { recordOrderSignals, type RequestSignalContext } from "../../storefront/signals.ts";
import { pauseColumns, storeClosed } from "../../storefront/pause.ts";
import { trafficSource } from "../../storefront/traffic.ts";
import { cart, cartLine, checkoutSession, order, ORDER_STATUS_LABEL, orderLine, orderStatusHistory, product, rateLimit, store, storePickupArea, variant } from "../../schema.ts";
import { clientNetwork } from "../../platform/client-ip.ts";
import { resolveCartStore } from "../../platform/resolvers.ts";
import { hit, type CounterFailure, type LimitRule } from "../../platform/rate-limit.ts";
import { DomainError, storefrontScope, type StorefrontScope } from "../../platform/scoped.ts";
import { defaultProviders, defaultShippingAdapter, providerGuard, SHIPPING_NOT_READY_MESSAGE, shippingOptions, type CartForShipping, type ShippingOption } from "../../shipping/shipping.ts";
import { chosenShippingFee, searchSellerAreas, sellerAccount, SHIPPING_QUOTE_RE } from "../../shipping/rules.ts";
import { codFits } from "../../shipping/courier-rules.ts";
import { withStore } from "../../platform/tenant.ts";
import { assertBankTransferOffered, bankTransferState, freezeBankTransfer, settleZeroBill } from "../../payments/bank-transfer.ts";
import { REPLACEABLE, replacedBy } from "./order-replace.ts";
import { applyTransition } from "./orders.ts";
import { pricedLine } from "./quantity-price.ts";

// Hosted checkout (SF-07/SF-08). The client sends only contact, destination area,
// courier choice, payment method and an idempotency key; price, stock, fee and
// totals are derived from the database and the server-side shipping quote
// (provider cost + platform margin, T-34/Q-12). The store is derived from the
// cart (the buyer's capability), never from the request: `cartStore` resolves it through
// the platform pool (ADR-0005 §4) and everything else runs in that store's RLS context.

const areaId = z.string().regex(/^[a-f0-9]{24}$/, "Pilih area tujuan dari hasil pencarian.");

const optStr = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

export const checkoutInput = z.strictObject({
  idempotencyKey: z.uuid(),
  buyerName: z.string().trim().min(2, "Nama wajib diisi.").max(120),
  buyerPhone: z.string().trim().regex(/^\+?[0-9]{10,15}$/, "Nomor HP 10–15 digit."), // what the couriers accept (T-162)
  // Optional for physical-only; required when the cart holds a digital line (T-111, ADR-0016 decision 8).
  buyerEmail: optStr(z.string().trim().toLowerCase().email("Alamat email tidak valid.").max(254)),
  // Shipping fields are required when the cart has a physical line, and omitted for digital-only orders (T-111, ADR-0016 decision 6).
  shippingAddress: optStr(z.string().trim().min(10, "Alamat terlalu pendek.").max(500)),
  destinationAreaId: optStr(areaId),
  destinationAreaLabel: optStr(z.string().trim().min(3, "Pilih area tujuan dari hasil pencarian.").max(200)),
  courier: optStr(z.string().min(1, "Pilih kurir.").max(40)),
  paymentMethod: z.enum(["cod", "manual_transfer", "bank_transfer"]),
  // Prepaid orders pay through one channel of the provider's own list; COD has none. Validated against that list in `placeOrder`.
  paymentChannel: optStr(z.string().regex(/^[A-Z0-9_-]{1,40}$/, "Pilih metode pembayaran.")),
  voucherCode: z.string().trim().max(64).optional(),
  // T-52: an affiliate code typed by the buyer. A selector only: unknown, expired, blocked or malformed codes never fail the order (ADR-0009 section 4).
  affiliateCode: z.string().trim().max(64).optional(),
  // T-105 (ADR-0013 decision 16): the courier fees the buyer was shown, only to refuse a stale price at submit; never a price source.
  shippingQuote: optStr(z.string().max(2000).refine((v) => SHIPPING_QUOTE_RE.test(v), "Muat ulang halaman checkout.")), // lazy: shipping/rules.ts is in an import cycle with this module
}).superRefine((v, ctx) => {
  // Any partial shipping submission must carry the complete shipping fields at input validation (before rate limits / quotes).
  const hasAnyShipping = Boolean(v.shippingAddress || v.destinationAreaId || v.destinationAreaLabel || v.courier);
  if (hasAnyShipping) {
    if (!v.shippingAddress) ctx.addIssue({ code: "custom", path: ["shippingAddress"], message: "Alamat lengkap wajib diisi." });
    if (!v.destinationAreaId) ctx.addIssue({ code: "custom", path: ["destinationAreaId"], message: "Pilih area tujuan dari hasil pencarian." });
    if (!v.destinationAreaLabel) ctx.addIssue({ code: "custom", path: ["destinationAreaLabel"], message: "Pilih area tujuan dari hasil pencarian." });
    if (!v.courier) ctx.addIssue({ code: "custom", path: ["courier"], message: "Pilih kurir." });
  }
});
export type CheckoutInput = z.input<typeof checkoutInput>;

const physicalShippingFields = z.object({
  shippingAddress: z.string().trim().min(10, "Alamat terlalu pendek.").max(500),
  destinationAreaId: areaId,
  destinationAreaLabel: z.string().trim().min(3, "Pilih area tujuan dari hasil pencarian.").max(200),
  courier: z.string().min(1, "Pilih kurir.").max(40),
});

class Replay extends Error {}

// ── Abuse controls (T-30, SEC-16) ──────────────────────────────────────────
// Fixed-window counters in Postgres (one upsert per key, no extra service). The
// IP comes from the trusted proxy header (apps/web `clientIp()`); when none is
// present (dev, tests, misconfigured proxy) the IP dimension is skipped and the
// per-cart and per-phone keys carry the protection — a shared "unknown" bucket
// would throttle every buyer at once.

export { hit, type LimitRule };
type Hit = { key: string; rule: LimitRule };
export const LIMITS = {
  /** Order submissions (any outcome after input validation). */
  orderIp: { limit: 60, windowSec: 600 },
  orderCart: { limit: 5, windowSec: 60 },
  orderPhone: { limit: 10, windowSec: 600 },
  /** Cart add/update actions. */
  cartIp: { limit: 300, windowSec: 600 },
  cartCart: { limit: 60, windowSec: 600 },
} as const satisfies Record<string, LimitRule>;
/** Distinct variants per cart; quantity per line is capped at 99 by `cart_line_qty_chk`. */
export const CART_MAX_LINES = 30;

/** Count every key, then refuse with one retryable Indonesian message if any exceeded its limit. A failing counter store refuses too, unless the caller's class is `open` (T-90). */
export async function enforceLimits(exec: Executor, hits: Hit[], onFailure: CounterFailure = "closed"): Promise<void> {
  const results = await Promise.all(hits.map((h) => hit(exec, h.key, h.rule, onFailure)));
  const over = results.filter((r, i) => r.count > hits[i]!.rule.limit);
  if (over.length === 0) return;
  const wait = Math.max(...over.map((r) => r.retryAfterSec));
  throw new DomainError("rate_limited", `Terlalu banyak percobaan. Coba lagi dalam ${wait} detik.`);
}

export type ClientContext = {
  clientIp?: string | undefined;
  signal?: RequestSignalContext | undefined;
  /** T-52: the click ids of the `__Host-bl_click` continuity cookie (selectors; the database decides whether any is eligible for this store). */
  referral?: { clickIds?: readonly string[] | undefined } | undefined;
};
const ipHit = (scope: string, ctx: ClientContext, rule: LimitRule): Hit[] => (ctx.clientIp ? [{ key: `${scope}:ip:${ctx.clientIp}`, rule }] : []);

/** Rate limit for storefront cart add/update (per client IP when known, per existing cart). */
export function limitCartMutation(exec: Executor, ctx: ClientContext & { cartId?: string | undefined }): Promise<void> {
  const keys = ipHit("cart", ctx, LIMITS.cartIp);
  if (ctx.cartId && z.uuid().safeParse(ctx.cartId).success) keys.push({ key: `cart:cart:${ctx.cartId}`, rule: LIMITS.cartCart });
  return enforceLimits(exec, keys);
}

/** Refuse a new line once the cart holds `CART_MAX_LINES` distinct variants (existing lines may still change). */
export async function assertCartHasRoom(exec: Executor, storeId: number, cartId: string, variantId: number): Promise<void> {
  const [row] = await exec
    .select({ n: count(), has: sql<number>`count(*) filter (where ${cartLine.variantId} = ${variantId})`.mapWith(Number) })
    .from(cartLine)
    .where(and(eq(cartLine.storeId, storeId), eq(cartLine.cartId, cartId)));
  if (row!.has === 0 && row!.n >= CART_MAX_LINES) throw new DomainError("cart_full", `Keranjang maksimal ${CART_MAX_LINES} jenis barang.`);
}

/**
 * Maintenance (`node src/cleanup.ts`): delete open carts created more than `idleHours`
 * ago (lines and handoffs cascade; a cart with an order is never touched) and counters
 * older than a day. Carts carry no activity timestamp yet, so "idle" means "old" (ceiling). A cart that a checkout session (T-45) still references stays until
 * the 30-day session purge removes the session (the resume link and the abandonment counts depend on it).
 */
export async function cleanupIdleCarts(exec: Executor, opts: { idleHours: number }): Promise<{ carts: number; counters: number }> {
  if (!Number.isFinite(opts.idleHours) || opts.idleHours < 1) throw new DomainError("idle_hours", "idleHours must be >= 1");
  const carts = await exec
    .delete(cart)
    .where(
      and(
        lt(cart.createdAt, sql`now() - ${opts.idleHours} * interval '1 hour'`),
        sql`not exists (select 1 from ${order} where ${order.cartId} = ${cart.id})`,
        sql`not exists (select 1 from ${checkoutSession} where ${checkoutSession.cartId} = ${cart.id})`,
      ),
    )
    .returning({ id: cart.id });
  const counters = await exec
    .delete(rateLimit)
    .where(lt(rateLimit.windowStart, sql`now() - interval '1 day'`))
    .returning({ key: rateLimit.key });
  return { carts: carts.length, counters: counters.length };
}

/**
 * Channels the buyer of this store may pay with (T-106, ADR-0013 section 4): the provider's own `list_payment` answer (absence = disabled,
 * never probed through `create_payment`) on the store's own key when it has its AutoLaris account, narrowed to channels the fee schedule
 * prices, minus platform locks and seller exclusions; COD is a separate payment method. `placeOrder` checks the same function again.
 * T-107: a store on its own accounts never pays into the platform account (ADR-0013 section 8; closes Ceiling T-106-1 for it), and the page
 * learns what the COD fee costs the buyer (`codFee`, decisions 17 to 19).
 */
export async function checkoutPaymentChannels(exec: Executor, storeId: number, adapter: PaymentAdapter = defaultProviders().payment): Promise<StorePaymentMethods & { codFee: CodFeeTerms | null; bankTransfer: boolean; /** T-204: a transfer amount gets a unique code on top. */ uniqueCode: boolean }> {
  const [methods, mode, bank] = await Promise.all([storePaymentMethods(exec, storeId, adapter), withStore(exec, storeId, (tx) => storeMoneyMode(tx, storeId)), withStore(exec, storeId, (tx) => bankTransferState(tx, storeId))]);
  // T-113 (decision 36, 39a): bank transfer is offered while the store has it on and lists an account; `placeOrder` re-checks the same function.
  if (mode !== "seller_owned") return { ...methods, codFee: null, bankTransfer: false, uniqueCode: false };
  const bearers = await withStore(exec, storeId, (tx) => feeBearers(tx, storeId));
  return { ...(methods.account ? methods : { ...methods, channels: [] }), codFee: codFeeTerms(methods.schedule, bearers.cod), bankTransfer: bank.ready, uniqueCode: bank.ready && bank.uniqueCode };
}

/** T-107: the COD fee as the buyer sees it before ordering: who bears it and the rate (the amount follows from the order total). */
export type CodFeeTerms = { bearer: "buyer" | "seller"; base: "goods_omset" | "payable" | "flat"; rateBps: number; fixedIdr: number };
const codFeeTerms = (schedule: FeeSchedule, bearer: "buyer" | "seller"): CodFeeTerms | null => {
  const r = Object.hasOwn(schedule.rates, COD_FEE_CODE) ? schedule.rates[COD_FEE_CODE]! : null;
  return r ? { bearer, base: r.base, rateBps: r.rateBps, fixedIdr: r.fixedIdr } : null;
};
/**
 * The exact COD fee the buyer pays on a COD order (goods after discount `goodsOmset`, order total `payable`); 0 when the seller bears it. The same
 * schedule row and formula `sellerOwnedMoney` freezes at submit.
 */
export function buyerCodFee(t: CodFeeTerms | null, goodsOmset: number, payable: number): number {
  if (!t || t.bearer !== "buyer") return 0;
  return paymentFee({ version: 0, rates: { [COD_FEE_CODE]: { base: t.base, rateBps: t.rateBps, fixedIdr: t.fixedIdr } } }, COD_FEE_CODE, goodsOmset, payable);
}
/** One line for the checkout and the confirmation: "Biaya COD 3% dari total belanja dan ongkir" or "Tanpa biaya COD tambahan". */
export function codFeeLabel(t: CodFeeTerms): string {
  if (t.bearer === "seller") return "Tanpa biaya COD tambahan";
  const pct = (t.rateBps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  const fixed = t.fixedIdr > 0 ? `Rp${t.fixedIdr.toLocaleString("id-ID")}` : "";
  const part = t.base === "flat" ? fixed : `${pct}% dari ${t.base === "goods_omset" ? "nilai belanja" : "total belanja dan ongkir"}${fixed ? ` + ${fixed}` : ""}`;
  return `Biaya COD ${part}, dibayar ke kurir (jumlah pastinya tertera di pilihan kurir)`;
}

/** The store's two fee settings (decision 18) inside the caller's store context; `buyer` when the store never saved one. */
async function feeBearers(tx: Executor, storeId: number): Promise<{ payment: "buyer" | "seller"; cod: "buyer" | "seller" }> {
  const [[p], [c]] = await Promise.all([
    tx.select({ b: storePaymentAccount.feeBearer }).from(storePaymentAccount).where(eq(storePaymentAccount.storeId, storeId)),
    tx.select({ b: storeShippingSetting.codFeeBearer }).from(storeShippingSetting).where(eq(storeShippingSetting.storeId, storeId)),
  ]);
  return { payment: p?.b ?? "buyer", cod: c?.b ?? "buyer" };
}

/**
 * Cross-store resolver (ADR-0005 §4): the store a cart belongs to, checked out or not, through the
 * `resolve_cart_store` function on the caller's own pool. The only thing it returns is the store id; the
 * caller then continues inside that store's context.
 */
export async function cartStore(exec: Executor, cartId: string | undefined): Promise<number | null> {
  if (!cartId || !z.uuid().safeParse(cartId).success) return null;
  return resolveCartStore(exec, cartId);
}

/**
 * T-97: the order this store already created for `cartId` with exactly this idempotency key, or null. Lets the checkout
 * CSRF check accept a duplicate submit of the same rendered form after the first submit closed the cart, so the buyer
 * gets the same order instead of a refusal. Read-only; never creates or changes anything.
 */
export async function orderForIdempotentReplay(scope: StorefrontScope, cartId: string | undefined, idempotencyKey: unknown): Promise<number | null> {
  if (!cartId || !z.uuid().safeParse(cartId).success || !z.uuid().safeParse(idempotencyKey).success) return null;
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const [o] = await tx
      .select({ id: order.id })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), eq(order.cartId, cartId), eq(order.idempotencyKey, idempotencyKey as string)));
    return o?.id ?? null;
  });
}

/** Cart id → store id, only for a cart that has not been checked out yet. In a store context it also answers "is this cart ours". */
export async function openCartStore(exec: Executor, cartId: string | undefined): Promise<number | null> {
  if (!cartId || !z.uuid().safeParse(cartId).success) return null;
  const [row] = await exec
    .select({ storeId: cart.storeId })
    .from(cart)
    .leftJoin(order, eq(order.cartId, cart.id))
    .where(and(eq(cart.id, cartId), sql`${order.id} is null`));
  return row?.storeId ?? null;
}

/** What the order calculation reads of one variant and its product. */
export const lineColumns = {
  variantId: variant.id,
  productId: product.id,
  productCatalogId: product.catalogId,
  variantCatalogId: variant.catalogId, // snapshot on order_line (T-14)
  productTitle: product.title,
  productKind: product.kind,
  productStatus: product.status,
  variantTitle: variant.title,
  price: variant.price,
  bulkMinQuantity: variant.bulkMinQuantity,
  bulkPrice: variant.bulkPrice,
  trackStock: variant.trackStock,
  weightGrams: variant.weightGrams,
  hidden: variant.hidden,
};

/**
 * The cart's lines with their variant and product, each at the price of its quantity (T-213). `lock` (the order transaction only, D-64) share-locks every product row of the cart before its status
 * is read. From then until the order commits, an archive, retitle or kind change of these products waits for the order, so the status checked here is
 * the status the order commits with, and `affiliate_line_rate` reads the same product at the plan and at the record. The lock comes before every variant
 * row lock of the order (the stock updates), the order in which seller product edits lock (product, then its variants and its offer).
 */
const cartLines = async (exec: Executor, storeId: number, cartId: string, lock = false) => {
  const q = exec
    .select({ ...lineColumns, quantity: cartLine.quantity })
    .from(cartLine)
    .innerJoin(variant, and(eq(variant.storeId, cartLine.storeId), eq(variant.id, cartLine.variantId)))
    .innerJoin(product, and(eq(product.storeId, variant.storeId), eq(product.id, variant.productId)))
    .where(and(eq(cartLine.storeId, storeId), eq(cartLine.cartId, cartId)))
    .orderBy(asc(variant.id)); // stable lock order for the stock updates in placeOrder
  return (await (lock ? q.for("share", { of: product }) : q)).map(pricedLine);
};

const sumOf = (lines: { price: number; quantity: number }[]) => lines.reduce((sum, l) => sum + l.price * l.quantity, 0);

/** What the hosted checkout page shows: store, current lines, subtotal, digital/physical composition and whether the store can ship. */
export async function checkoutSummary(exec: Executor, cartId: string | undefined) {
  const storeId = await cartStore(exec, cartId);
  if (!storeId) return null;
  return withStore(exec, storeId, async (tx) => {
    if (!(await openCartStore(tx, cartId))) return null;
    const [s] = await tx
      .select({ name: store.name, slug: store.slug, status: store.status, ...pauseColumns, pickupAreaId: storePickupArea.areaId })
      .from(store)
      .leftJoin(storePickupArea, eq(storePickupArea.storeId, store.id))
      .where(eq(store.id, storeId));
    const lines = await cartLines(tx, storeId, cartId!);
    if (lines.length === 0) return null;
    const [c] = await tx.select({ source: cart.source }).from(cart).where(and(eq(cart.storeId, storeId), eq(cart.id, cartId!)));
    const { pickupAreaId, ...info } = s!;
    const hasPhysical = lines.some((l) => l.productKind === "physical");
    const hasDigital = lines.some((l) => l.productKind === "digital");
    return { storeId, store: info, canShip: !hasPhysical || pickupAreaId !== null, hasPhysical, hasDigital, lines, subtotal: sumOf(lines), source: trafficSource(c?.source) };
  });
}

/**
 * Server-side destination search for the checkout address step (never a provider write). A store on its own account (T-105) searches with its
 * own key and remembers each area's province for the COD-province filter.
 */
export async function searchDestinationAreas(keyword: string, adapter: ShippingAdapter = defaultShippingAdapter(), scope?: StorefrontScope, ctx: ClientContext = {}) {
  const k = keyword.replace(/[,\s]+/g, " ").trim();
  if (k.length < 3) throw new DomainError("keyword", "Ketik minimal 3 huruf nama kelurahan, kecamatan atau kota.");
  const own = scope ? await withStore(scope.exec, scope.storeId, (tx) => sellerAccount(tx, scope.storeId)) : null;
  if (scope && own) {
    if (own.status !== "active") throw new DomainError("shipping_not_ready", "Toko ini belum siap mengirim pesanan. Hubungi penjual.");
    return providerGuard(() => searchSellerAreas(scope, k, own.environment, ctx.clientIp));
  }
  return providerGuard(() => adapter.searchArea(k));
}

/** The parts of an area label, which the adapters write as "Kelurahan, Kecamatan, Kota, Provinsi 12345". A label with a missing part stays whole. */
export type AreaPlace = { kelurahan: string; kecamatan: string; city: string; province: string; zip: string };
export function areaPlace(label: string): AreaPlace {
  const m = /^([^,]+), ([^,]+), ([^,]+), ([^,]+?)(?: (\d{5}))?$/.exec(label);
  return m ? { kelurahan: m[1]!, kecamatan: m[2]!, city: m[3]!, province: m[4]!, zip: m[5] ?? "" } : { kelurahan: label, kecamatan: label, city: "", province: "", zip: "" };
}

/** The provider answers a search with at most this many rows and has no next page. */
export const AREA_SEARCH_CAP = 50;
const DISTRICT_TTL_MS = 10 * 60_000;
// lazy: per process; move it to a table when several web processes make the repeated searches count.
const districts = new Map<string, { until: number; areas: Area[] }>();
export type District = { areas: Area[]; /** False when the list may miss a kelurahan: a single row is then no choice made for the buyer. */ complete: boolean };

/**
 * Every kelurahan of the kecamatan `anchor` lies in, for the second step of the address. `found` is the search that returned the anchor: its rows
 * always stay in the list, also when the wider search is refused or cut off.
 */
export async function districtAreas(anchor: Area, found: readonly Area[], scope: StorefrontScope, ctx: ClientContext = {}, adapter: ShippingAdapter = defaultShippingAdapter()): Promise<District> {
  const at = areaPlace(anchor.label);
  const key = JSON.stringify([scope.storeId, at.kecamatan, at.city, at.province]);
  const hit = districts.get(key);
  if (hit && hit.until > Date.now() && hit.areas.some((a) => a.id === anchor.id)) return { areas: hit.areas, complete: true };
  const rows = new Map<string, Area>();
  const add = (areas: readonly Area[]) => {
    for (const a of areas) {
      const p = areaPlace(a.label);
      if (p.kecamatan === at.kecamatan && p.city === at.city && p.province === at.province) rows.set(a.id, { id: a.id, label: a.label });
    }
  };
  const sorted = () => [...rows.values()].sort((a, b) => a.label.localeCompare(b.label, "id"));
  add([anchor, ...found]);
  if (!at.city) return { areas: sorted(), complete: true };
  let complete = false;
  try {
    const all = await searchDestinationAreas(`${at.kecamatan} ${at.city}`, adapter, scope, ctx);
    add(all);
    // A kecamatan named after its kabupaten matches the whole kabupaten; the postal prefix narrows it.
    complete = all.length < AREA_SEARCH_CAP;
    if (!complete && at.zip) {
      const near = await searchDestinationAreas(`${at.zip.slice(0, 4)} ${at.kecamatan}`, adapter, scope, ctx);
      add(near);
      complete = near.length < AREA_SEARCH_CAP;
    }
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    return { areas: sorted(), complete: false };
  }
  if (!complete) return { areas: sorted(), complete };
  if (districts.size >= 500) districts.clear();
  districts.set(key, { until: Date.now() + DISTRICT_TTL_MS, areas: sorted() });
  return { areas: sorted(), complete };
}

/** Courier options for the checkout page; same service `placeOrder` re-quotes with. */
export function checkoutShippingOptions(scope: StorefrontScope, destinationAreaId: string, cart: CartForShipping, adapter: ShippingAdapter = defaultShippingAdapter(), ctx: ClientContext = {}) {
  return providerGuard(() => shippingOptions(scope, destinationAreaId, cart, adapter, ctx.clientIp));
}

/**
 * An order a store member enters for a buyer (`placeChatOrder`, C49): source `chat`, and its history names the member. `fromCart` (T-204): the abandoned
 * cart it is made from. The order takes that cart's place (`order.cart_id` is unique), so whoever comes second, buyer or member, is refused.
 * `shownTotal`: the total the member read; an order that would cost something else is not made. `replaces` (T-222): the order this one takes the place of.
 */
export type EnteredBy = { userId: string; fromCart?: string | undefined; shownTotal?: number | undefined; replaces?: Replaces | undefined };
/** The order to replace, and its `updatedAt` (ms) when the member opened it: a correction a colleague saved since then is not undone unseen. */
export type Replaces = { id: number; seenAt: number };

/** T-222: the order to replace, locked and still open. Whoever comes second (another tab, a confirmation, the expiry) finds it closed. */
async function lockReplaced(tx: Executor, storeId: number, { id: orderId, seenAt }: Replaces) {
  const [o] = await tx.select({ id: order.id, status: order.status, updatedAt: order.updatedAt, email: order.buyerEmail, cod: sql<boolean>`${order.paymentMethod} = 'cod'` }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
  if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
  if (REPLACEABLE.includes(o.status)) {
    if (o.updatedAt.getTime() !== seenAt) throw new DomainError("order_changed", `Pesanan #${orderId} baru saja diubah orang lain. Buka lagi pesanannya, lalu ulangi.`);
    return o;
  }
  const [r] = await tx.select({ by: replacedBy('"order"') }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  throw new DomainError("order_closed", r?.by ? `Pesanan #${orderId} sudah diganti pesanan #${r.by}.` : `Pesanan #${orderId} tidak bisa diubah lagi karena statusnya "${ORDER_STATUS_LABEL[o.status]}".`);
}
/**
 * T-222: ends the replaced order through the usual transition: its stock returns, its commission is void, its voucher or flash use stays used (D-117, D-133). The variants of
 * both orders are locked first in the one order every writer of stock uses, because the new order takes its stock right after.
 */
async function endReplaced(tx: Executor, storeId: number, old: Awaited<ReturnType<typeof lockReplaced>>, variantIds: number[], userId: string, email: string | undefined) {
  const held = await tx.select({ id: orderLine.variantId }).from(orderLine).where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, old.id)));
  await tx.select({ id: variant.id }).from(variant).where(and(eq(variant.storeId, storeId), inArray(variant.id, [...variantIds, ...held.map((h) => h.id)]))).orderBy(asc(variant.id)).for("update");
  await applyTransition(tx, storeId, old.id, old.cod ? "reject" : "cancel", "Diubah menjadi pesanan baru", userId, { unpaidOnly: !old.cod, replaced: true });
  // The mail of the new order tells the buyer; an address it does not go to hears that the old one ended.
  if (old.email && old.email.toLowerCase() !== email?.toLowerCase()) await enqueueOrderNotifications(tx, storeId, old.id, "cancel", ["buyer"]);
}
export async function placeOrder(
  exec: Executor,
  cartId: string | undefined,
  raw: unknown,
  providers: Providers = defaultProviders(),
  ctx: ClientContext = {},
  enteredBy?: EnteredBy,
): Promise<{ orderId: number; replayed: boolean }> {
  const input = checkoutInput.parse(raw);
  const storeId = await cartStore(exec, cartId);
  if (!cartId || !storeId) throw new DomainError("no_cart", "Keranjang tidak ditemukan.");
  const { idempotencyKey, ...fields } = input;
  const requestHash = createHash("sha256").update(JSON.stringify({ cartId, ...fields, ...(enteredBy?.replaces !== undefined && { replaces: enteredBy.replaces.id }) })).digest("hex");

  // Runs inside the store context (`tx`): the idempotency key is unique per store.
  const existing = async (tx: Executor) => {
    const [o] = await tx
      .select({ id: order.id, requestHash: order.requestHash })
      .from(order)
      .where(and(eq(order.storeId, storeId), eq(order.idempotencyKey, idempotencyKey)));
    if (!o) return null;
    if (o.requestHash !== requestHash) throw new DomainError("idempotency_conflict", "Permintaan checkout bentrok. Muat ulang halaman.");
    return { orderId: o.id, replayed: true };
  };
  const replay = await withStore(exec, storeId, existing);
  if (replay) return replay;
  // Abuse controls before any quote or lock (T-30): per client IP, per cart, per buyer phone.
  // An idempotent replay above costs nothing, so it is not counted.
  await enforceLimits(exec, [
    ...ipHit("order", ctx, LIMITS.orderIp),
    { key: `order:cart:${cartId}`, rule: LIMITS.orderCart },
    // Keyed fingerprint of the comparison key: the counter row never holds the phone number, and every spelling of one number shares a bucket (T-57).
    { key: `order:phone:${buyerFingerprint("rate.order_phone", "phone", phoneLookupKey(input.buyerPhone) ?? input.buyerPhone.replace(/^\+/, ""))}`, rule: LIMITS.orderPhone },
  ]);
  if (input.voucherCode) await limitVoucherRedemption(exec, storeId, cartId, input.buyerPhone, ctx);
  // T-52 RL-CODE: a typed affiliate code is validated and its invalid guesses are counted outside the order transaction; the transaction rechecks everything itself.
  const typedCode = await usableTypedCode(exec, storeId, cartId, input.affiliateCode);
  const clickIds = (ctx.referral?.clickIds ?? []).filter((id) => CLICK_ID_RE.test(id)).slice(0, CLICK_COOKIE_MAX_IDS);

  // External quote before the write transaction (no remote I/O while holding locks).
  const { preview, late, slug, closed } = await withStore(exec, storeId, async (tx) => {
    const preview = await cartLines(tx, storeId, cartId);
    // A concurrent duplicate may have committed (and emptied the cart) after our first check.
    const late = preview.length === 0 ? await existing(tx) : null;
    const [s] = await tx.select({ slug: store.slug, status: store.status, closed: pauseColumns.closedUntil }).from(store).where(eq(store.id, storeId));
    return { preview, late, slug: s?.status === "active" ? s.slug : null, closed: s?.closed };
  });
  if (late) return late;
  if (preview.length === 0) throw new DomainError("empty", "Keranjang kosong.");
  const scope = slug ? await storefrontScope(exec, slug) : null;
  if (!scope) throw new DomainError("store_unavailable", "Toko sedang tidak menerima pesanan.");
  // R-05: a holiday pause stops buyers only. The seller answers chats on holiday too, and says when the parcel leaves.
  if (closed && !enteredBy) throw storeClosed(closed);
  const hasPhysical = preview.some((l) => l.productKind === "physical");
  const hasDigital = preview.some((l) => l.productKind === "digital");
  // T-111 (ADR-0016 decisions 7 and 8): any digital line forbids COD and requires the buyer's e-mail.
  if (hasDigital && input.paymentMethod === "cod") throw new DomainError("cod_unavailable_digital", "Pembayaran COD tidak tersedia untuk pesanan yang berisi produk digital.");
  if (hasDigital && !input.buyerEmail) throw new DomainError("email_required", "Alamat email wajib diisi untuk pesanan produk digital.");
  // Shipping quote runs for physical lines only (ADR-0016 decision 6); digital-only orders skip area, address, courier and shipping fee.
  let quote: Awaited<ReturnType<typeof checkoutShippingOptions>> | null = null;
  let option: { courier: string; label: string } | null = null;
  let fee = { providerCost: 0, margin: 0, buyerFee: 0, platformDiscount: 0 };
  if (hasPhysical) {
    const phys = physicalShippingFields.parse(input);
    const physicalLines = preview.filter((l) => l.productKind === "physical");
    // The same eligibility function as the method list (ADR-0013 section 4): a hidden courier, COD where it is not allowed, or a changed price is refused.
    quote = await checkoutShippingOptions(scope, phys.destinationAreaId, { lines: physicalLines, subtotal: sumOf(preview) }, providers.shipping, ctx);
    option = quote.options.find((o) => o.courier === phys.courier) ?? null;
    fee = chosenShippingFee(quote.options, phys.courier, input.paymentMethod, input.shippingQuote, quote.shippingAccountKind === "seller_owned");
  }
  // T-106: the payment channel goes through the store's one payment-method function (store's own AutoLaris key, switch, exclusions, locks).
  const picked = input.paymentMethod === "manual_transfer" ? await pickStorePaymentChannel(exec, storeId, providers.payment, input.paymentChannel) : null;
  const channel = picked?.channel ?? null;
  // T-113: bank transfer only while the store has it on and lists an account (re-checked inside the transaction, where the accounts are frozen).
  if (input.paymentMethod === "bank_transfer") await assertBankTransferOffered(exec, storeId);

  let orderId: number;
  try {
    orderId = await withStore(exec, storeId, async (tx) => {
      // Shared lock: a concurrent suspension or pause waits for, or blocks, this checkout.
      const [st] = await tx.select({ status: store.status, closed: pauseColumns.closedUntil }).from(store).where(eq(store.id, storeId)).for("share");
      if (st?.status !== "active") throw new DomainError("store_unavailable", "Toko sedang tidak menerima pesanan.");
      if (st.closed && !enteredBy) throw storeClosed(st.closed);
      if (picked) await assertChannelStillOffered(tx, storeId, picked.channel.code, picked.methods.account?.id ?? null);
      // T-107 (ADR-0013 section 8; review minor 7): the money mode is read inside the order transaction, where the snapshot freezes it. A store on its
      // own accounts never takes a payment into the platform account nor ships on a platform account (the database refuses both rows too).
      const mode: MoneyMode = await storeMoneyMode(tx, storeId);
      if (mode === "seller_owned" && picked && !picked.methods.account) throw new DomainError("payment_channel", "Metode pembayaran tidak tersedia. Pilih metode lain.");
      if (hasPhysical && mode === "seller_owned" && quote?.shippingAccountKind !== "seller_owned") throw new DomainError("shipping_not_ready", SHIPPING_NOT_READY_MESSAGE);

      const orderCart = enteredBy?.fromCart ?? cartId;
      // Before the order row, for the buyer as for the member: two orders of one cart taking these two locks the other way round would deadlock.
      const [session] = await tx.select({ status: checkoutSession.status }).from(checkoutSession).where(and(eq(checkoutSession.storeId, storeId), eq(checkoutSession.cartId, orderCart))).for("update");
      if (enteredBy?.fromCart) {
        if (session?.status !== "abandoned") throw new DomainError("cart_checked_out", "Keranjang ini sudah di-checkout.");
      }

      const old = enteredBy?.replaces === undefined ? undefined : await lockReplaced(tx, storeId, enteredBy.replaces);

      const lines = await cartLines(tx, storeId, cartId, true);
      const cartChanged =
        lines.length !== preview.length ||
        lines.some((l, i) => l.variantId !== preview[i]!.variantId || l.quantity !== preview[i]!.quantity || l.productKind !== preview[i]!.productKind || l.weightGrams !== preview[i]!.weightGrams);
      if (cartChanged) {
        throw new DomainError("cart_changed", "Keranjang berubah. Silakan ulangi.");
      }
      // D-53: no product or variant title in these two messages. The refusal is sealed into `?error=`, and a seal is not bound to its page,
      // so a seller-written title ("… pesan via WhatsApp 0812…") would become text another store's page or /login shows as Bukalaris's own.
      // N-16: read again now that the products are held, because the lines above may have been read before a hide committed. `setVariantHidden` needs the
      // same product row, so what this finds holds until the order commits, for stock that is counted and stock that is not.
      const [gone] = await tx.select({ id: variant.id }).from(variant).where(and(eq(variant.storeId, storeId), inArray(variant.id, lines.map((l) => l.variantId)), eq(variant.hidden, true))).limit(1);
      if (gone || lines.some((l) => l.productStatus !== "active")) throw new DomainError("unavailable", "Salah satu produk di keranjang tidak lagi dijual. Periksa keranjang kamu.");

      const subtotal = sumOf(lines);
      const promotion = await checkoutPromotions(tx, storeId, lines, fee, input.voucherCode, input.buyerPhone, true);
      const finance = promotion.finance;
      if (old && enteredBy) await endReplaced(tx, storeId, old, lines.map((l) => l.variantId), enteredBy.userId, input.buyerEmail);
      const [o] = await tx
        .insert(order)
        .values({
          storeId,
          cartId: orderCart,
          idempotencyKey,
          requestHash,
          // COD waits for the seller's confirmation (T-35, PR-19); transfer waits for payment (D-5).
          status: input.paymentMethod === "cod" ? "awaiting_confirmation" : "awaiting_payment",
          paymentMethod: input.paymentMethod,
          buyerName: input.buyerName,
          buyerPhone: input.buyerPhone,
          buyerEmail: input.buyerEmail ?? null,
          hasPhysical,
          hasDigital,
          shippingAddress: hasPhysical ? input.shippingAddress! : null,
          replacesOrderId: old?.id ?? null,
          courierCode: hasPhysical ? option!.courier : null,
          shippingAccountId: hasPhysical ? quote!.shippingAccountId : null,
          shippingAccountKind: hasPhysical ? quote!.shippingAccountKind : null,
          // T-180 (D-96): for reading only; an affiliate attribution neither changes it nor reads it.
          source: enteredBy ? "chat" : sql`(select ${cart.source} from ${cart} where ${cart.storeId} = ${storeId} and ${cart.id} = ${cartId})`,
          // T-204 S-09: for reading only, and always a page of this store (composite foreign key).
          landingPageId: sql`(select ${cart.landingPageId} from ${cart} where ${cart.storeId} = ${storeId} and ${cart.id} = ${cartId})`,
          // Decision 11: a sandbox shipping account (T-105) or a sandbox AutoLaris account (T-106) makes a test order.
          testOrder: quote?.environment === "sandbox" || picked?.methods.account?.environment === "sandbox",
          courier: hasPhysical ? option!.label : null,
          originAreaId: hasPhysical ? quote!.originAreaId : null,
          destinationAreaId: hasPhysical ? quote!.destinationAreaId : null,
          destinationAreaLabel: hasPhysical ? input.destinationAreaLabel! : null,
          weightKg: hasPhysical ? quote!.weightKg : null,
          shippingProviderCost: fee.providerCost,
          shippingMargin: fee.margin,
          subtotal,
          shippingFee: finance.shippingCharged,
          goodsDiscount: finance.goodsDiscount,
          shippingDiscount: finance.shippingDiscount,
          total: finance.payable,
        })
        .onConflictDoNothing()
        .returning({ id: order.id });
      if (!o) throw new Replay();
      if (enteredBy) {
        const status = input.paymentMethod === "cod" ? "awaiting_confirmation" : "awaiting_payment";
        await tx.insert(orderStatusHistory).values({ storeId, orderId: o.id, fromStatus: status, toStatus: status, actorUserId: enteredBy.userId, note: old ? `Pengganti pesanan #${old.id}` : "Pesanan dari chat" });
      }

      for (const l of lines) {
        // T-111 (ADR-0016 decision 2): digital variants with unlimited stock (`trackStock = false`) reserve nothing.
        if (!l.trackStock) continue;
        const ok = await tx
          .update(variant)
          .set({ stock: sql`${variant.stock} - ${l.quantity}` })
          .where(and(eq(variant.storeId, storeId), eq(variant.id, l.variantId), gte(variant.stock, l.quantity)))
          .returning({ id: variant.id });
        if (ok.length === 0) throw new DomainError("out_of_stock", "Stok salah satu produk di keranjang tidak cukup. Periksa jumlahnya di keranjang.");
      }
      await tx.insert(orderLine).values(
        lines.map((l) => ({
          orderId: o.id,
          storeId,
          variantId: l.variantId,
          variantCatalogId: l.variantCatalogId,
          productTitle: l.productTitle,
          variantTitle: l.variantTitle,
          productKind: l.productKind,
          trackStock: l.trackStock,
          unitPrice: l.price,
          quantity: l.quantity,
          lineTotal: l.price * l.quantity,
        })),
      );
      // T-46 / BILL-4: the one allocation engine freezes goods and shipping discounts separately, including each line's exact share.
      // T-52 / T-108 (ADR-0015 decisions 3 and 4): attribute the order (typed code, else the latest eligible click of this store; an active membership of the store
      // is required) and record the single-floor commission as the seller's obligation, in either money mode. Nothing is deducted: the seller's sale, the buyer's
      // payable and every allocation line are the same with and without an affiliate; a bad or ineligible selector earns nothing and never fails the order.
      const referral = { code: typedCode, clickIds };
      const plan = await planAffiliateCommission(tx, { storeId, orderId: o.id, productIds: lines.map((l) => l.productId), finance, referral });
      // T-107 (decision 18): the store's two bearers read inside the order transaction; the prepaid plan and the frozen snapshot use the same ones.
      const bearers = mode === "seller_owned" ? await feeBearers(tx, storeId) : null;
      const methods = picked && bearers && picked.methods.account ? { ...picked.methods, account: { ...picked.methods.account, feeBearer: bearers.payment } } : picked?.methods;
      // T-106: the fee decision (bearer, rate version, amounts) is frozen with the order.
      const pay = picked && methods ? paymentPlan(methods, picked.channel.code, subtotal - finance.goodsDiscount, finance.payable) : null;
      const money = bearers ? await sellerOwnedMoney(tx, bearers, pay, input.paymentMethod, subtotal - finance.goodsDiscount, finance.payable) : undefined;
      // T-162: the method list checked the courier's COD limits before vouchers; this is the amount the courier would really collect (nothing, when a voucher covers all).
      const codDue = money && input.paymentMethod === "cod" ? finance.payable + money.buyerFeeIdr : 0;
      if (enteredBy?.shownTotal !== undefined && enteredBy.shownTotal !== finance.payable + (input.paymentMethod === "cod" ? (money?.buyerFeeIdr ?? 0) : 0)) throw new DomainError("total_changed", "Totalnya berubah. Cek lagi, lalu catat.");
      if (codDue > 0 && !codFits(option!.courier, codDue)) throw new DomainError("courier_cod", `Nilai COD pesanan ini di luar batas ${option!.label}. Pilih kurir lain atau bayar transfer.`);
      await writeOrderFinancials(tx, {
        storeId,
        orderId: o.id,
        finance,
        platformShippingDiscountIdr: fee.platformDiscount,
        variantIds: lines.map((l) => l.variantId),
        expectedGatewayFeeIdr: pay?.expectedFeeIdr ?? 0,
        affiliate: plan ? { ratesBps: plan.ratesBps } : undefined,
        money,
      });
      if (plan) await recordAffiliateAttribution(tx, { storeId, orderId: o.id, referral });
      // T-113 (decision 37): the destination accounts the buyer is shown and the end of the payment window, frozen with the order.
      if (input.paymentMethod === "bank_transfer") await freezeBankTransfer(tx, storeId, o.id);
      await recordPromotionRedemptions(tx, storeId, o.id, promotion);
      await tx.delete(cartLine).where(and(eq(cartLine.storeId, storeId), inArray(cartLine.cartId, [cartId, orderCart])));
      // T-45: an order from this cart completes its checkout session. `recovered_at` is stamped by the guard and `abandoned_at` is never cleared, so a
      // session that had been swept is a rescue and a straight-through one is not. The buyer's contact now lives on the order (T-43), so the session drops its copy.
      await tx
        .update(checkoutSession)
        .set({ status: "recovered", buyerName: null, buyerPhone: null, buyerEmail: null, shippingAddress: null })
        .where(and(eq(checkoutSession.storeId, storeId), eq(checkoutSession.cartId, orderCart), ne(checkoutSession.status, "recovered")));
      // Prepaid: the payment attempt (stable reff_id, immutable amounts) and the instruction job commit with the order, as
      // durable intent before any provider call (SEC-18, BILL-2); until the worker stores the instruction the order shows
      // an explicit pending state (D-5). The provider's own list decided the channel; the fee schedule prices it.
      if (channel && pay) {
        await createOrderPaymentAttempt(
          { exec: tx, storeId },
          { orderId: o.id, requestKey: idempotencyKey, channelCode: channel.code, customer: { id: String(o.id), name: input.buyerName, phone: input.buyerPhone, email: input.buyerEmail ?? null }, ...pay },
        );
      }
      await enqueueOrderNotifications(tx, storeId, o.id, "created"); // T-36: buyer (if e-mail) + owners, after commit
      await queueSoldOutCheck(tx, storeId, o.id, lines); // T-205 (R-08)
      await enqueueBuyerResolve(tx, storeId, o.id); // T-57 (JOB-10): ID-only association intent, committed with the order; the worker resolves the global buyer after commit
      // Ad signals (T-38): click context with the order; COD Purchase enqueued now, prepaid at settlement.
      await recordOrderSignals(tx, { storeId, orderId: o.id, paymentMethod: input.paymentMethod, request: ctx.signal });
      if (input.paymentMethod === "bank_transfer" && finance.payable === 0) await settleZeroBill(tx, storeId, o.id); // last: it reads the click context and the redemption above
      return o.id;
    });
  } catch (err) {
    // The first of two equal requests may also have committed just before a pause, a suspension or its own end of the cart refused the second.
    const raced = err instanceof Replay || (err instanceof DomainError && ["cart_changed", "cart_checked_out", "order_closed", "store_closed", "store_unavailable"].includes(err.code));
    // Wave 4 review: a concurrent duplicate of the SAME request (one idempotency key, a double click) waits on the first one's voucher or flash counter
    // and then finds it spent. That loser must get the existing order back, not a refusal; a real second buyer has no order of this cart/key and still gets the refusal.
    // T-107 review minor 7: a store that switched to its own accounts while this order was being placed: the boundary guard refused the row.
    if (isBoundaryRefusal(err)) throw new DomainError("store_changed", "Pengaturan pembayaran toko baru saja berubah. Muat ulang halaman checkout dan pilih lagi.");
    const counterLoser = err instanceof DomainError && (err.code === "voucher_unavailable" || err.code === "flash_stock");
    if (!raced && !counterLoser) throw err;
    // Lost a race on (store_id, idempotency_key) or cart_id, or the cart was emptied
    // by a committed duplicate: return that order if it is ours.
    const r = await withStore(exec, storeId, existing);
    if (r) return r;
    if (err instanceof Replay) throw new DomainError("cart_checked_out", "Keranjang ini sudah di-checkout.");
    throw err;
  }

  return { orderId, replayed: false };
}

/**
 * T-107 (ADR-0013 decisions 17 to 19): what a seller-owned snapshot freezes. Prepaid: the gateway fee of the plan (bearer `buyer` = added to the
 * bill on the attempt). COD: the provider COD fee from the schedule in force, on the order total before the fee; with bearer `buyer` the courier
 * collects the order total plus that fee, with `seller` the order total. Bukalaris adds no margin and books no VAT of its own (C-P7).
 */
async function sellerOwnedMoney(tx: Executor, bearers: { payment: "buyer" | "seller"; cod: "buyer" | "seller" }, pay: { expectedFeeIdr: number; feeRateVersion: number } | null, method: "cod" | "manual_transfer" | "bank_transfer", goodsOmset: number, payable: number): Promise<SellerOwnedMoney> {
  // T-113: a bank transfer has no provider and no fee (pay = null), so the bill is the order total whoever bears payment fees.
  if (method !== "cod") {
    const fee = pay?.expectedFeeIdr ?? 0;
    return { mode: "seller_owned", paymentFeeBearer: bearers.payment, codFeeBearer: bearers.cod, expectedCodFeeIdr: 0, buyerFeeIdr: bearers.payment === "buyer" ? fee : 0, feeRateVersion: pay?.feeRateVersion ?? (await currentFeeSchedule(tx)).version };
  }
  const schedule = await currentFeeSchedule(tx);
  const codFee = paymentFee(schedule, COD_FEE_CODE, goodsOmset, payable);
  return { mode: "seller_owned", paymentFeeBearer: bearers.payment, codFeeBearer: bearers.cod, expectedCodFeeIdr: codFee, buyerFeeIdr: bearers.cod === "buyer" ? codFee : 0, feeRateVersion: schedule.version };
}

/** T-107: the buyer's bill of an order (order total plus the fee whose bearer is the buyer) and the COD fee part of it, for the buyer's pages. */
export async function orderBill(tx: Executor, storeId: number, orderId: number): Promise<{ mode: MoneyMode; codFeeIdr: number; billIdr: number } | null> {
  const [f] = await tx.select({ mode: orderFinancials.moneyMode, payable: orderFinancials.payableIdr, buyerFee: orderFinancials.buyerFeeIdr, expectedCod: orderFinancials.expectedCodFeeIdr, codBearer: orderFinancials.codFeeBearer })
    .from(orderFinancials).where(and(eq(orderFinancials.storeId, storeId), eq(orderFinancials.orderId, orderId)));
  if (!f) return null;
  return { mode: f.mode, codFeeIdr: f.codBearer === "buyer" ? f.expectedCod : 0, billIdr: f.payable + f.buyerFee };
}

/** Order outcome for the buyer who owns the checked-out cart (an order id alone grants nothing). */
export async function getBuyerOrder(exec: Executor, orderId: number, cartId: string | undefined) {
  const storeId = await cartStore(exec, cartId);
  if (!storeId) return null;
  return withStore(exec, storeId, async (tx) => {
    const [o] = await tx
      .select({
        id: order.id,
        storeId: order.storeId,
        storeName: store.name,
        storeSlug: store.slug,
        status: order.status,
        paymentMethod: order.paymentMethod,
        hasPhysical: order.hasPhysical,
        hasDigital: order.hasDigital,
        courier: order.courier,
        destinationAreaLabel: order.destinationAreaLabel,
        // Buyer fields feed the hashed advanced-matching block of the confirmation page (T-38); never rendered.
        buyerName: order.buyerName,
        buyerPhone: order.buyerPhone,
        subtotal: order.subtotal,
        shippingFee: order.shippingFee,
        goodsDiscount: order.goodsDiscount,
        shippingDiscount: order.shippingDiscount,
        total: order.total,
        replacedBy: replacedBy('"order"'),
      })
      .from(order)
      .innerJoin(store, eq(store.id, order.storeId))
      .where(and(eq(order.id, orderId), eq(order.cartId, cartId!)));
    if (!o) return null;
    const lines = await tx
      .select()
      .from(orderLine)
      .where(and(eq(orderLine.storeId, o.storeId), eq(orderLine.orderId, o.id)))
      .orderBy(asc(orderLine.variantId));
    return { ...o, lines, payment: await orderPaymentView(tx, o.storeId, o.id), bill: await orderBill(tx, o.storeId, o.id), ...(await orderPaymentOutcome(tx, o.storeId, o.id)) };
  });
}

/**
 * Voucher attempts are counted outside the order transaction, so a failed or rolled-back redemption still consumes the abuse budget. A code the seller
 * chose is short (T-181), so this limit is what stops guessing: per IPv4 address or IPv6 /64, and per cart, because the guesser picks the phone number.
 * lazy: new carts from many networks still get new budgets. A ceiling per store would let one guesser block the vouchers of every buyer.
 */
async function limitVoucherRedemption(exec: Executor, storeId: number, cartId: string, phone: string, ctx: ClientContext) {
  const canonical = phoneLookupKey(phone);
  if (!canonical) throw new DomainError("voucher_phone", "Isi nomor HP yang valid sebelum memakai voucher.");
  await enforceLimits(exec, [
    ...ipHit(`voucher:${storeId}`, { clientIp: ctx.clientIp && clientNetwork(ctx.clientIp) }, VOUCHER_REDEEM_LIMITS.ip),
    { key: `voucher:${storeId}:cart:${cartId.toLowerCase()}`, rule: VOUCHER_REDEEM_LIMITS.cart }, // a UUID in capitals is the same cart
    { key: `voucher:${storeId}:phone:${buyerFingerprint("rate.voucher_phone", "phone", canonical)}`, rule: VOUCHER_REDEEM_LIMITS.phone },
  ]);
}

const promotionPreviewInput = z.object({
  buyerPhone: checkoutInput.shape.buyerPhone, voucherCode: z.string().trim().max(64).default(""),
  destinationAreaId: optStr(areaId), courier: optStr(z.string().min(1).max(40)),
  paymentMethod: z.enum(["cod", "manual_transfer", "bank_transfer"]),
});
/** Same rules and quote as submit, but no stock/quota reservation and no cart mutation. Submit always validates again atomically. */
export async function checkoutPromotionPreview(exec: Executor, cartId: string | undefined, raw: unknown, ctx: ClientContext = {}) {
  const input = promotionPreviewInput.parse(raw);
  const summary = await checkoutSummary(exec, cartId);
  if (!summary || summary.store.status !== "active") throw new DomainError("no_cart", "Keranjang tidak ditemukan.");
  if (summary.store.closedUntil) throw storeClosed(summary.store.closedUntil);
  if (summary.hasDigital && input.paymentMethod === "cod") throw new DomainError("cod_unavailable_digital", "Pembayaran COD tidak tersedia untuk pesanan yang berisi produk digital.");
  await limitVoucherRedemption(exec, summary.storeId, cartId!, input.buyerPhone, ctx);
  const scope = (await storefrontScope(exec, summary.store.slug))!;
  return priceBasket(scope, summary.lines, input, undefined, ctx);
}

type BasketLine = Parameters<typeof checkoutPromotions>[2][number] & { weightGrams: number | null };
/** What these goods cost the buyer with this courier, payment method and voucher, by the calculation of the submit. Read-only. */
async function priceBasket(scope: StorefrontScope, lines: BasketLine[], input: z.output<typeof promotionPreviewInput>, shipping?: ShippingAdapter, ctx: ClientContext = {}) {
  let fee = { providerCost: 0, margin: 0, buyerFee: 0, platformDiscount: 0 };
  const physical = lines.filter((l) => l.productKind === "physical");
  if (physical.length > 0) {
    if (!input.destinationAreaId || !input.courier) throw new DomainError("destination_required", "Pilih area tujuan dan kurir terlebih dahulu.");
    const quote = await checkoutShippingOptions(scope, input.destinationAreaId, { lines: physical, subtotal: sumOf(lines) }, shipping, ctx);
    fee = chosenShippingFee(quote.options, input.courier, input.paymentMethod);
  }
  return withStore(scope.exec, scope.storeId, async (tx) => {
    const finance = (await checkoutPromotions(tx, scope.storeId, lines, fee, input.voucherCode, input.buyerPhone, false)).finance;
    return { ...finance, codFeeIdr: await buyerCodFeeOf(tx, scope.storeId, input.paymentMethod === "cod", finance) };
  });
}

const chatPreviewInput = promotionPreviewInput.extend({ buyerPhone: z.string().trim().max(40).default("") });
/** The same for goods a member enters by chat (T-204). `cartId`: the cart the save would use, so a tried voucher counts against the same limit. The phone number matters to a voucher only. */
export async function previewBasket(scope: StorefrontScope, cartId: string, lines: BasketLine[], raw: unknown, shipping?: ShippingAdapter, ctx: ClientContext = {}): Promise<CheckoutTotal> {
  const input = chatPreviewInput.parse(raw);
  if (lines.some((l) => l.productKind === "digital") && input.paymentMethod === "cod") throw new DomainError("cod_unavailable_digital", "Pembayaran COD tidak tersedia untuk pesanan yang berisi produk digital.");
  if (input.voucherCode) await limitVoucherRedemption(scope.exec, scope.storeId, cartId, input.buyerPhone, ctx);
  const p = await priceBasket(scope, lines, input, shipping, ctx);
  return { subtotal: p.subtotal, goodsDiscount: p.goodsDiscount, shippingDiscount: p.shippingDiscount, shipping: p.shippingCharged, codFee: p.codFeeIdr, total: p.payable + p.codFeeIdr };
}

/** T-107 review minor 1: the COD fee the buyer bears is part of every total shown before the order; the same formula freezes it at submit. */
async function buyerCodFeeOf(tx: Executor, storeId: number, cod: boolean, finance: { subtotal: number; goodsDiscount: number; payable: number }) {
  if (!cod || (await storeMoneyMode(tx, storeId)) !== "seller_owned") return 0;
  const terms = codFeeTerms(await currentFeeSchedule(tx), (await feeBearers(tx, storeId)).cod);
  return buyerCodFee(terms, finance.subtotal - finance.goodsDiscount, finance.payable);
}

/** What the buyer pays, in the parts the checkout shows. Without a voucher this already holds flash prices and automatic free shipping. */
export type CheckoutTotal = { subtotal: number; goodsDiscount: number; shippingDiscount: number; shipping: number; codFee: number; total: number };
export type CheckoutTotals = { couriers: Record<string, { prepaid: CheckoutTotal; cod: CheckoutTotal | null }>; digital: CheckoutTotal | null };

/**
 * The total of every choice on the checkout page before a voucher, from the same calculation as submit. Read-only: nothing is reserved.
 * Throws `flash_stock` when the cart asks for more than a flash sale has left, as submit would.
 */
export async function checkoutTotals(scope: StorefrontScope, lines: Parameters<typeof checkoutPromotions>[2], options: readonly ShippingOption[]): Promise<CheckoutTotals> {
  return withStore(scope.exec, scope.storeId, async (tx) => {
    // lazy: one calculation per distinct fee (a store offers about ten couriers); batch it if the page ever lists many more.
    const seen = new Map<string, CheckoutTotal>();
    const totalOf = async (fee: PromotionFee, cod: boolean) => {
      const key = [cod, fee.buyerFee, fee.providerCost, fee.margin].join(":");
      const known = seen.get(key);
      if (known) return known;
      const { finance } = await checkoutPromotions(tx, scope.storeId, lines, fee, undefined, "", false);
      const codFee = await buyerCodFeeOf(tx, scope.storeId, cod, finance);
      const t: CheckoutTotal = { subtotal: finance.subtotal, goodsDiscount: finance.goodsDiscount, shippingDiscount: finance.shippingDiscount, shipping: finance.shippingCharged, codFee, total: finance.payable + codFee };
      seen.set(key, t);
      return t;
    };
    if (!lines.some((l) => l.productKind === "physical")) return { couriers: {}, digital: await totalOf({ buyerFee: 0, providerCost: 0, margin: 0 }, false) };
    const couriers: CheckoutTotals["couriers"] = {};
    for (const o of options) couriers[o.courier] = { prepaid: await totalOf(o.prepaid, false), cod: o.cod ? await totalOf(o.cod, true) : null };
    return { couriers, digital: null };
  });
}
