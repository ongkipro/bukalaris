import { and, eq, sql } from "drizzle-orm";
import type { Db, Executor } from "../client.ts";
import type { ProviderCheckResult, ProviderCheckTransport } from "../payments/provider-accounts.ts";
import { FAKE_AREAS, FAKE_NO_COD_AREA, type Area } from "../payments/providers.ts";
import { DomainError } from "../platform/scoped.ts";
import { unsealCredential } from "./credentials.ts";
import { COURIER_LABELS } from "./mengantar/adapter.ts";
import { mengantarBooking, toCreateOrderCourier, type BookingAdapter } from "./mengantar/booking.ts";
import { MengantarClient, MengantarError, redactUrl } from "./mengantar/client.ts";
import { orderProofSchema, type CourierRate, type ProviderTicket } from "./mengantar/schemas.ts";
import { provinceOfLabel } from "./provinces.ts";
import { storeShippingAccount, type ProviderEnvironment } from "./schema-accounts.ts";
import type { MirroredInvoice } from "./schema-fulfillment.ts";
import { providerLiveSetting } from "./schema-shipping.ts";

// T-105 (ADR-0013 sections 2, 7 and 9): the ONE client for calls made with a store's own Mengantar key: quotes, area search, pickup
// registration, booking and tracking. The key is opened by the caller (the request through `openProviderKey`, the worker through
// `openSellerKeyAsWorker`) and travels only inside this object; every error that leaves a method is rebuilt with the raw, URL-encoded and
// JSON-escaped key removed (decision 9).
//
// Transport choice (decisions 10, 33, 34), the same for every operation:
// - no origin configured for the account's environment: the deterministic fake, and only where T-104's `fakeCheckAllowed` allows it
//   (outside production, or the loopback e2e build); otherwise refused, nothing is called;
// - an origin configured: the live client on that origin. A PRODUCTION account additionally needs the Owner console switch of
//   `provider_live_setting` (off by default, only after a recorded sandbox pass). The origin is never built from stored or submitted text.

export type SellerTransport = { mode: "fake" } | { mode: "live"; origin: string };
/** Loaded on use: `payments/provider-accounts.ts` pulls in checkout and the payment jobs; a static import would load them (and their schedules) with every shipping module. */
const providerAccounts = () => import("../payments/provider-accounts.ts");

/** ADR-0013 decision 34: production calls on sellers' keys are on only when the Owner console switched them on (a missing row is off). */
export async function productionCallsEnabled(exec: Executor, provider: "mengantar" | "autolaris"): Promise<boolean> {
  const [row] = await exec.select({ on: providerLiveSetting.productionEnabled }).from(providerLiveSetting).where(eq(providerLiveSetting.provider, provider));
  return row?.on === true;
}

export async function sellerTransport(exec: Executor, environment: ProviderEnvironment, env: NodeJS.ProcessEnv = process.env): Promise<SellerTransport> {
  const { fakeCheckAllowed, providerOrigin } = await providerAccounts();
  const origin = providerOrigin("mengantar", environment, env);
  if (origin === null) {
    if (fakeCheckAllowed(null, env)) return { mode: "fake" };
    throw new DomainError("provider_unavailable", "Layanan kurir belum tersedia di server ini. Tidak ada yang dikirim ke penyedia.");
  }
  if (environment === "production" && !(await productionCallsEnabled(exec, "mengantar"))) {
    throw new DomainError("provider_off", "Pengiriman lewat akun produksi belum dibuka oleh Bukalaris. Tidak ada yang dikirim ke penyedia.");
  }
  return { mode: "live", origin };
}

let fetchOverride: typeof fetch | null = null;
/** Test seam: the live client's fetch. Tests stub it, so a live-path test never reaches a network. */
export function setSellerMengantarFetch(f: typeof fetch | null): void {
  fetchOverride = f;
}

/** Rebuild an error without any form of the key. Our own domain refusals never carry it and pass unchanged. */
export function scrubKey(err: unknown, key: string): unknown {
  if (err instanceof DomainError) return err;
  const r = (s: string) => redactUrl(s, key);
  if (err instanceof MengantarError) {
    let body: unknown;
    try { body = err.body === undefined ? undefined : JSON.parse(r(JSON.stringify(err.body))); } catch { body = undefined; }
    const { refusedOrderId, ...meta } = err.meta;
    return new MengantarError(err.code, r(err.message), err.status, body, err.providerCode === undefined ? undefined : r(err.providerCode), { ...meta, ...(refusedOrderId && { refusedOrderId: r(refusedOrderId) }) });
  }
  const e = new Error(r(err instanceof Error ? err.message : String(err)));
  e.name = err instanceof Error ? err.name : "Error";
  return e;
}

export type SellerArea = Area & { province: string | null };
export type PickupRegistration = { areaId: string; addressText: string; storeName: string; contactName: string; contactPhone: string; existingId: string | null };

/** One order of an account as the order list shows it (T-115). */
export type AccountOrder = { providerOrderId: string; trackingNumber: string | null; status: string | null; createdAt: string | null };
/** One mirrored invoice and the balance beside it (T-115, ADR-0013 decision 45). */
export type AccountMoney = { balanceIdr: number | null; invoices: MirroredInvoice[] };
/** A courier label the account makes in the background (T-162). */
export type AccountLabel = { state: "waiting" } | { state: "ready"; url: string } | { state: "failed"; reason: string };

/**
 * The fake account behind every seller key locally and in CI: deterministic, no network. `failRegistration` lets a test refuse once.
 * T-115: `accounts` holds the orders a test puts into the account of a key; a key containing "USED" stands for an account that already
 * holds an order from elsewhere (the connection check refuses it, also in the e2e build).
 */
/** As documented: SPX collects today, tomorrow and the day after, from 14:00 to 22:00. */
const fakeSchedule: (originAreaId: string) => unknown = () => Object.fromEntries([0, 1, 2].map((d) => [new Date(Date.now() + (7 + 24 * d) * 3_600_000).toISOString().slice(0, 10), [{ timeRangeId: 1, start: "14:00", end: "22:00" }]]));
export const fakeSellerMengantar = { failRegistration: false, registrations: 0, accounts: new Map<string, AccountOrder[]>(), balanceIdr: 250_000, /** By waybill. */ tickets: new Map<string, ProviderTicket[]>(), /** By order number. */ proofs: new Map<string, { url: string; video: boolean; at: string | null }[]>(), /** `pickupSchedule` of the SPX estimate. */ spxSchedule: fakeSchedule };
const FAKE_USED_ORDER: AccountOrder = { providerOrderId: "FAKEUSED0001", trackingNumber: "FAKEUSEDRESI1", status: "DELIVERED", createdAt: "2026-01-02T03:04:05.000Z" };
const FAKE_INVOICES: MirroredInvoice[] = [
  { invNumber: "FAKEINV0002", type: "typePayment", status: "statusCleared", amount: 50_000, total: 50_000, createdAt: "2026-11-02T03:00:00.000Z" },
  { invNumber: "FAKEINV0001", type: "typeAddBalance", status: "statusCleared", amount: 300_000, total: 300_000, createdAt: "2026-11-01T03:00:00.000Z" },
];
/** The fake makes a label in four seconds. The id carries the time it was asked for, so every process of the app can read it. */
const FAKE_LABEL_MS = 4_000;
const fakeLabel = (id: string) =>
  Date.now() - parseInt(id, 16) < FAKE_LABEL_MS ? { status: "PROCESSING" } : { status: "COMPLETED", downloadUrl: `https://label.invalid/label-${id}.pdf` };
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);
const PROVIDER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Deterministic account estimate (`courier=all`, no COD amount) with one entry per gating case: a COD-capable service, one the route refuses
 * COD on, a cargo service, a zero price, an unsupported route, a second COD-capable service and a courier with pickup slots. `price` is the public tariff, the discounted
 * `estimatedSpecialPrice` is the seller's saving (decision 15).
 */
function fakeRates(originAreaId: string, destinationAreaId: string, weightKg: number): Record<string, CourierRate> {
  if (!FAKE_AREAS.some((a) => a.id === destinationAreaId)) return {};
  const noCod = destinationAreaId === FAKE_NO_COD_AREA;
  const w = Math.max(0, weightKg - 1) * 5_000;
  const rate = (price: number, extra: Partial<CourierRate> = {}): CourierRate => ({ price, discount: Math.round(price * 0.1), codFee: 0, estimatedPrice: price, estimatedSpecialPrice: price - Math.round(price * 0.1), unsupported: false, unsupported_cod: noCod, ...extra });
  return {
    JNE: rate(12_000 + w, { estimate_delivery: "1 - 2 days" }),
    SiCepat: rate(9_000 + w, { estimate_delivery: "2 - 3 days", unsupported_cod: true }),
    anteraja: rate(11_000 + w, { estimate_delivery: "2 - 4 days" }),
    JNECargo: rate(40_000 + w, { estimate_delivery: "3 - 5 days" }),
    lion: rate(0),
    pos: rate(16_000 + w, { unsupported: true }),
    spx: rate(10_000 + w, { pickupSchedule: fakeSellerMengantar.spxSchedule(originAreaId) }),
  };
}

/** The one client for a store's own Mengantar key. */
export class SellerMengantar {
  readonly #key: string;
  readonly transport: SellerTransport;
  constructor(key: string, transport: SellerTransport) {
    this.#key = key;
    this.transport = transport;
  }
  get mode() {
    return this.transport.mode;
  }

  #client(): MengantarClient {
    if (this.transport.mode !== "live") throw new Error("seller client: no live transport");
    return new MengantarClient({ apiKey: this.#key, baseUrl: this.transport.origin, fetchImpl: fetchOverride ?? undefined, writeEnabled: true, partnerGate: false });
  }
  async #guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw scrubKey(err, this.#key);
    }
  }

  /** Account estimate for every courier. Never sends a COD amount: the provider's COD fee is never part of a checkout quote (decision 17). */
  estimate(p: { originAreaId: string; destinationAreaId: string; weightKg: number }): Promise<Record<string, CourierRate>> {
    return this.#guard(async () => (this.transport.mode === "fake" ? fakeRates(p.originAreaId, p.destinationAreaId, p.weightKg) : this.#client().estimateAll({ ...p })));
  }

  /**
   * A keyed read that needs no pickup area (review M2): the account's own pickup-address list (`GET /address`). It lets a new seller check and
   * save the key first and then search the pickup area on that key. An unknown or inactive key, a key without the "Create order" permission and
   * an IP address that is not allowed all answer 403 "Not allowed".
   */
  verifyKey(): Promise<void> {
    return this.#guard(async () => {
      if (this.transport.mode === "live") await this.#client().listOrigins();
    });
  }

  /** Area search with the provider's province name (the COD-province filter resolves it later from `shipping_area`). */
  searchArea(keyword: string): Promise<SellerArea[]> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") {
        const k = keyword.trim().toLowerCase();
        return k.length < 3 ? [] : FAKE_AREAS.filter((a) => a.label.toLowerCase().includes(k)).map((a) => ({ ...a, province: provinceOfLabel(a.label) }));
      }
      return (await this.#client().searchArea(keyword)).map((a) => ({
        id: a._id,
        label: [a.SUBDISTRICT_NAME, a.DISTRICT_NAME, a.CITY_NAME, a.PROVINCE_NAME].filter(Boolean).join(", ") + (a.ZIP_CODE ? ` ${a.ZIP_CODE}` : ""),
        province: a.PROVINCE_NAME ?? null,
      }));
    });
  }

  /**
   * Decision 12: adds the store's pickup address to this account, or changes the one registered before; returns its id. A change in place keeps the
   * map pin the seller set in the account, which a Pos Indonesia pickup needs. An address the seller deleted there is added again.
   */
  registerPickup(p: PickupRegistration): Promise<string> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") {
        fakeSellerMengantar.registrations++;
        if (fakeSellerMengantar.failRegistration) {
          fakeSellerMengantar.failRegistration = false;
          throw new MengantarError("http", "HTTP 400", 400);
        }
        return p.existingId ?? `fakepickup${p.areaId.slice(0, 12)}`;
      }
      const client = this.#client();
      const address = { PICKUP_AUTOFILL: p.areaId, PICKUP_ADDRESS: p.addressText, PICKUP_NAME: p.storeName, PICKUP_PIC: p.contactName, PICKUP_PIC_PHONE: p.contactPhone };
      const gone = (err: unknown) => err instanceof MengantarError && [400, 422].includes(err.status) && /address not found|invalid address object id/i.test(err.message);
      const saved = p.existingId
        ? await client.upsertOrigin(address, p.existingId).catch((err: unknown) => {
            if (gone(err)) return client.upsertOrigin(address);
            throw err;
          })
        : await client.upsertOrigin(address);
      const id = (saved as { _id?: unknown } | null)?._id;
      if (typeof id !== "string" || !PROVIDER_ID_RE.test(id)) throw new MengantarError("invalid_shape", "pickup address answer has no usable id", 200);
      return id;
    });
  }

  /**
   * T-115 (decision 41): one page of the account's orders, newest first. `archive` sends a date range back to 2015, so orders older than the
   * provider's six-month default window are listed too (documented: "To read older orders, send a dateRange that covers them").
   */
  accountOrders(p: { size: number; cursor?: string; archive?: boolean }): Promise<{ orders: AccountOrder[]; nextCursor: string | null; unreadable: number }> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") {
        const orders = fakeSellerMengantar.accounts.get(this.#key) ?? (/USED/.test(this.#key) ? [FAKE_USED_ORDER] : []);
        return { orders: orders.slice(0, p.size), nextCursor: null, unreadable: 0 };
      }
      const page = await this.#client().listOrders({ size: p.size, cursor: p.cursor, dateRange: p.archive ? { startDate: "2015-01-01T00:00:00.000Z", endDate: new Date().toISOString() } : undefined });
      // Review minor 7: an order whose id cannot be read is never dropped silently: the caller counts it as not Bukalaris's (refuse / not exact).
      let unreadable = 0;
      const orders = (page.data ?? []).flatMap((o): AccountOrder[] => {
        const id = text(o.ORDER_ID, 64);
        if (!id || !PROVIDER_ID_RE.test(id)) {
          unreadable++;
          return [];
        }
        return [{ providerOrderId: id, trackingNumber: text(o.cnote_no, 64), status: text(o.statusCategory ?? o.status, 60), createdAt: text(o.createdAt, 40) }];
      });
      return { orders, nextCursor: page.nextCursor || null, unreadable };
    });
  }

  /** T-115 (decision 45): the account balance and its newest invoices, documented fields only, read-only. */
  accountMoney(size = 20): Promise<AccountMoney> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") return { balanceIdr: fakeSellerMengantar.balanceIdr, invoices: FAKE_INVOICES.slice(0, size) };
      const page = await this.#client().listInvoices(size);
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12 ? Math.round(v) : null);
      const invoices = (page.data ?? []).slice(0, size).flatMap((i): MirroredInvoice[] => {
        const invNumber = text(i.inv_number, 40);
        return invNumber ? [{ invNumber, type: text(i.type, 40) ?? "", status: text(i.status, 40) ?? "", amount: num(i.amount), total: num(i.total), createdAt: text(i.createdAt, 40) }] : [];
      });
      return { balanceIdr: num(page.balance), invoices };
    });
  }

  /** T-162: asks for the courier's own label of one paid order and returns the id `label` reads it with. */
  requestLabel(p: { providerOrderId: string; courierCode: string; format: string }): Promise<string> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") return Date.now().toString(16).padStart(24, "0");
      return this.#client().requestLabel({ orderId: p.providerOrderId, courier: toCreateOrderCourier(p.courierCode).courier, format: p.format });
    });
  }
  /** `url` opens the finished file, with the buyer's name and address on it, to anyone for 15 minutes: never store or log it. */
  label(generationId: string): Promise<AccountLabel> {
    return this.#guard(async (): Promise<AccountLabel> => {
      const l: { status: string; downloadUrl?: string | null | undefined; errorMessage?: string | null | undefined } = this.transport.mode === "fake" ? fakeLabel(generationId) : await this.#client().getLabel(generationId);
      if (l.status === "FAILED") return { state: "failed", reason: redactUrl(l.errorMessage ?? "", this.#key) };
      if (l.status !== "COMPLETED") return { state: "waiting" };
      if (!l.downloadUrl?.startsWith("https://")) throw new MengantarError("invalid_shape", "label answer has no usable address", 200);
      return { state: "ready", url: l.downloadUrl };
    });
  }

  /** The tickets of one waybill, the last updated first, each with its conversation. Read live, kept nowhere. */
  tickets(p: { trackingNumber: string; courierCode: string; size: number }): Promise<ProviderTicket[]> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") return fakeSellerMengantar.tickets.get(p.trackingNumber) ?? [];
      const client = this.#client();
      const list = await client.listTickets({ trackingNumber: p.trackingNumber, courier: toCreateOrderCourier(p.courierCode).courier, size: p.size });
      return Promise.all(list.slice(0, p.size).map((t) => client.getTicket(t.ticketId)));
    });
  }
  /** The proof photos and videos of one order, by its order number (no other lookup carries them). */
  proof(providerOrderId: string): Promise<{ url: string; video: boolean; at: string | null }[]> {
    return this.#guard(async () => {
      if (this.transport.mode === "fake") return fakeSellerMengantar.proofs.get(providerOrderId) ?? [];
      const found = await this.#client().getOrder({ providerOrderId });
      const o = Array.isArray(found) && found.length > 0 ? orderProofSchema.safeParse(found[0]) : null;
      if (!o?.success) throw new MengantarError("invalid_shape", "order lookup has no readable proof", 200);
      return [
        ...(o.data.proofHistory ?? []).flatMap((p) => [{ url: p.photo, video: false, at: p.date ?? null }, { url: p.video, video: true, at: p.date ?? null }]),
        ...(o.data.history ?? []).map((h) => ({ url: h.proofUrl, video: false, at: h.date ?? null })),
      ].flatMap((p) => (p.url ? [{ ...p, url: p.url }] : []));
    });
  }

  /** Booking and tracking on this key (decision 28). `fake` is the local adapter used when no origin is configured. */
  booking(pickupAddressId: string, fake: BookingAdapter): BookingAdapter {
    const inner = this.transport.mode === "fake" ? fake : mengantarBooking(this.#client(), { pickupAddressId });
    return {
      pickupTime: (at) => this.#guard(() => inner.pickupTime(at)),
      createOrder: (input) => this.#guard(() => inner.createOrder(input)),
      payUnpaid: (batchId, courier, order) => this.#guard(() => inner.payUnpaid(batchId, courier, order)),
      cancelOrder: (ref) => this.#guard(() => inner.cancelOrder(ref)),
      track: (ref) => this.#guard(() => inner.track(ref)),
    };
  }
}

/** The client for a key the caller already opened (the request: `openProviderKey`; the worker: `openSellerKeyAsWorker`). */
export async function sellerMengantar(exec: Executor, key: string, environment: ProviderEnvironment): Promise<SellerMengantar> {
  return new SellerMengantar(key, await sellerTransport(exec, environment));
}

export type SellerAccountRow = { id: number; storeId: number; environment: ProviderEnvironment; pickupAddressId: string | null };
/**
 * The worker side (platform pool, like the T-48 re-seal job): reads this store's `seller_owned` envelope and opens it; the additional data binds
 * store, row and kind, so another store's envelope never opens here.
 */
export async function openSellerKeyAsWorker(db: Db, storeId: number, accountId: number): Promise<{ key: string; account: SellerAccountRow }> {
  const [a] = await db
    .select({ id: storeShippingAccount.id, storeId: storeShippingAccount.storeId, environment: storeShippingAccount.environment, sealedKey: storeShippingAccount.sealedKey, keyId: storeShippingAccount.keyId, pickupAddressId: storeShippingAccount.pickupAddressId })
    .from(storeShippingAccount)
    .where(and(eq(storeShippingAccount.storeId, storeId), eq(storeShippingAccount.id, accountId), eq(storeShippingAccount.kind, "seller_owned"), sql`${storeShippingAccount.status} = 'active'`));
  if (!a?.sealedKey || !a.keyId || !a.environment) throw new DomainError("awaiting_account", "Kunci akun kurir toko ini belum terhubung. Pesanan tidak dialihkan ke akun lain.");
  return { key: unsealCredential("shipping_credentials", a.sealedKey, a.keyId, storeId, a.id, "seller_owned"), account: { id: a.id, storeId: a.storeId, environment: a.environment, pickupAddressId: a.pickupAddressId } };
}

/** The connection check of T-104 (decision 8) on a configured origin: a real rate estimate from the pickup area through this same client. */
export const mengantarLiveCheck: ProviderCheckTransport = {
  mode: "live",
  async check(input): Promise<ProviderCheckResult> {
    if (!input.exec || input.origin === null) return { ok: false, code: "PROVIDER_UNAVAILABLE" };
    let client: SellerMengantar;
    try {
      client = await sellerMengantar(input.exec, input.apiKey, input.environment);
    } catch {
      return { ok: false, code: "PROVIDER_UNAVAILABLE" };
    }
    try {
      // Decision 8: a real rate estimate from the pickup area once one is set; before that (a new seller) the keyed pickup-address list.
      if (!input.pickupAreaId) {
        await client.verifyKey();
        return { ok: true };
      }
      const rates = await client.estimate({ originAreaId: input.pickupAreaId, destinationAreaId: input.pickupAreaId, weightKg: 1 });
      return Object.keys(rates).length > 0 ? { ok: true } : { ok: false, code: "INVALID_RESPONSE" };
    } catch (err) {
      return { ok: false, code: err instanceof MengantarError && (err.status === 401 || err.status === 403) ? "AUTH_FAILED" : "PROVIDER_UNAVAILABLE" };
    }
  },
};

/** Courier label for a buyer: the documented service name, or the key itself for a service this product does not name. */
export const courierLabel = (key: string) => COURIER_LABELS[key] ?? key;
