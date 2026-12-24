import { MengantarClient, MengantarError, providerTexts } from "./client.ts";
import { PARTNER_DISPATCH_LOCKED_MESSAGE } from "../copy.ts";
import { trackingInfoSchema, type CreatedOrder, type TrackingInfo } from "./schemas.ts";
import type { ShippingAccountKind } from "../schema-accounts.ts";
import { PROVIDER_FIGURE_FIELDS, type PickupType, type PickupVolume, type ProviderFigures } from "../schema-fulfillment.ts";

// Shipment booking + tracking over one Mengantar account: a store's own (T-105) or the platform's (T-39, PR-5, Q-2).
// `createOrder`, `payUnpaid` and `addPickupTime` are WRITES: the client refuses them unless its caller opened writes
// (`seller.ts`, or MENGANTAR_WRITE_ENABLED=1, never set in this repository; owner approval first). Requests, answers and
// errors follow the official public API documentation 2.4.0 (T-162). No live write has been observed yet.

export type BookingInput = {
  orderId: number;
  storeId: number;
  shippingAccountId?: number;
  shippingAccountKind?: ShippingAccountKind;
  pickupAreaId?: string;
  /** T-105: drop-off or scheduled pickup, chosen by the seller (ADR-0013 decision 28); a platform-account booking uses the scheduled pickup. */
  pickupType?: PickupType;
  /** T-162: the provider's pickup time (`BookingAdapter.pickupTime`) and the vehicle; a scheduled pickup needs both. */
  pickupTimeId?: string;
  pickupVolume?: PickupVolume;
  /** Provider `idempotencyKey` header (1-50 characters): one per booking attempt, so a resent identical request never creates a second order. */
  idempotencyKey?: string;
  pickupAddress?: string;
  courierCode: string;
  destinationAreaId: string;
  weightKg: number;
  /** Integer IDR the courier collects (goods + shipping) — 0 for prepaid shipments. */
  codAmount: number;
  /** Goods value for prepaid shipments (provider `goodsValue`). */
  goodsValue: number;
  quantity: number;
  parcelContent: string;
  buyerName: string;
  buyerPhone: string;
  shippingAddress: string;
};

export type BookingResult = {
  /** T-115 (decision 45): the documented per-parcel money fields of the answer, integer IDR as given; absent ones are not invented. */
  figures?: ProviderFigures;
  providerOrderId: string;
  providerBatchId: string | null;
  /** Resi; null when the provider created the order unpaid (insufficient balance). */
  trackingNumber: string | null;
  paid: boolean;
  providerStatus: string | null;
};

export type TrackingResult = {
  /** T-115: the provider's `lastStatusChange` (ISO) when the answer carries it. */
  statusChangedAt?: string | null;
  figures?: ProviderFigures;
  trackingNumber: string | null;
  providerStatus: string | null;
  paid: boolean | null;
  history: { at: string; desc: string }[];
};

export interface BookingAdapter {
  /**
   * WRITE, but safe to repeat: the id of the pickup time of the registered address at that instant. An upcoming one is reused, else it is added;
   * at worst an unused time stays behind in the account.
   */
  pickupTime(at: Date): Promise<string>;
  /** WRITE. Books one shipment; must only be called under the per-account lock (409 rule). */
  createOrder(input: BookingInput): Promise<BookingResult>;
  /**
   * WRITE. Pays an unpaid batch after a top-up; the resi is then fetched with `track`. `order` is the one order of the batch and the seller's
   * attempt: with it the request carries an idempotency key.
   */
  payUnpaid(batchId: string, courierCode: string, order?: { providerOrderId: string; attempt: number }): Promise<void>;
  /** WRITE. Deletes one order that the courier has not picked up. Resolves only when the provider says the order is gone; `cancelOutcome` reads every error. */
  cancelOrder(ref: { providerOrderId: string; courierCode: string }): Promise<void>;
  /** READ. Current provider status and history of a booked shipment. */
  track(ref: { providerOrderId: string | null; trackingNumber: string | null; shippingAccountId?: number; shippingAccountKind?: ShippingAccountKind }): Promise<TrackingResult>;
}

/**
 * Estimate key (order `courier_code`) → create-order `courier` value and cargo flag (documented: `cargo` for JNE, SiCepat, Sap and iDexpress).
 * UNVERIFIED: the lite keys, for which the documentation names no way to book; unknown keys are passed through unchanged.
 */
export const CREATE_ORDER_COURIER: Record<string, { courier: string; cargo?: boolean }> = {
  JNE: { courier: "JNE" },
  JNECargo: { courier: "JNE", cargo: true },
  SiCepat: { courier: "SiCepat" },
  SiCepatCargo: { courier: "SiCepat", cargo: true },
  SAP: { courier: "Sap" },
  SAPLite: { courier: "Sap" },
  SapCargo: { courier: "Sap", cargo: true },
  iDexpress: { courier: "iDexpress" },
  iDlite: { courier: "iDexpress" },
  iDexpressCargo: { courier: "iDexpress", cargo: true },
  JT: { courier: "JT" },
  lion: { courier: "lion" },
  anteraja: { courier: "anteraja" },
  pos: { courier: "pos" },
  spx: { courier: "spx" },
};
export const toCreateOrderCourier = (code: string) => CREATE_ORDER_COURIER[code] ?? { courier: code };
/**
 * JT Premium and SiCepat waybills are numbered one after another per account, so only one batch may run at a time (documented); the provider
 * refuses a parallel JT batch and does not notice a parallel SiCepat one.
 */
export const numberedPerAccount = (code: string) => ["JT", "SiCepat"].includes(toCreateOrderCourier(code).courier);

/** The documented money fields of a provider order object (decision 45): finite numbers only, rounded to whole rupiah; anything else is left out. */
export function figuresOf(obj: unknown): ProviderFigures {
  const out: ProviderFigures = {};
  if (!obj || typeof obj !== "object") return out;
  for (const f of PROVIDER_FIGURE_FIELDS) {
    const raw = (obj as Record<string, unknown>)[f];
    const n = typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
    if (typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e12) out[f] = Math.round(n);
  }
  return out;
}

const withFigures = (obj: unknown): { figures?: ProviderFigures } => {
  const figures = figuresOf(obj);
  return Object.keys(figures).length > 0 ? { figures } : {};
};

/** `history[].date` + `desc` → stored event; lines without text are dropped. */
export function toTrackingResult(info: TrackingInfo): TrackingResult {
  return {
    ...(info.lastStatusChange ? { statusChangedAt: info.lastStatusChange } : {}),
    ...withFigures(info),
    trackingNumber: info.cnote_no || null, // empty while the order is unpaid or refused
    providerStatus: info.statusCategory ?? info.status ?? null,
    paid: info.isPaid ?? null,
    history: (info.history ?? []).flatMap((h) => (h.desc ? [{ at: h.date ?? "", desc: h.desc }] : [])),
  };
}

/** `GET /order` data may be a list, a `{ docs | data | orders: [] }` page or one order: pick the first order-like object. */
export function firstOrder(data: unknown): TrackingInfo | null {
  const candidates: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === "object"
      ? (["docs", "data", "orders"].map((k) => (data as Record<string, unknown>)[k]).find(Array.isArray) as unknown[] | undefined) ?? [data]
      : [];
  for (const c of candidates) {
    const parsed = trackingInfoSchema.safeParse(c);
    if (parsed.success && (parsed.data.ORDER_ID || parsed.data.cnote_no)) return parsed.data;
  }
  return null;
}

/** The provider's own words from an error entry: a string, or the text field of an object. */
const errorText = (err: unknown): string => providerTexts(err).join("; ") || JSON.stringify(err);

export function toBookingResult(created: CreatedOrder, batchId: string | undefined): BookingResult {
  const trackingNumber = created.cnote_no || null; // null or empty while the order is unpaid
  // The courier refused the order: it stands in the account as failed, was never charged and has no waybill (documented). One that has a waybill
  // or is paid as well contradicts that, so it proves nothing.
  if (created.error || created.status === "error") {
    if (trackingNumber || created.isPaid === true) throw new MengantarError("invalid_shape", "Mengantar create-order answered an error and a waybill or payment for one order", 200, created);
    throw new MengantarError("provider", `Mengantar: ${created.error ? errorText(created.error) : "error"}`, 200, created, undefined, { refusedOrderId: created.ORDER_ID });
  }
  if (!created.ORDER_ID) throw new MengantarError("invalid_shape", "Mengantar create-order response has no ORDER_ID", 200, created);
  return {
    ...withFigures(created),
    providerOrderId: created.ORDER_ID,
    providerBatchId: created.batch_id ?? batchId ?? null,
    trackingNumber,
    // Unpaid orders come back with isPaid=false and no resi (docs 01 §8.3); a resi implies paid.
    paid: created.isPaid ?? trackingNumber !== null,
    providerStatus: created.statusCategory ?? created.status ?? null,
  };
}

/**
 * What an error of a provider WRITE proves (documentation 2.4.0: "Idempotency key", "Batch Concurrency", "Read the result").
 * - `retry`: nothing was created or paid, and the same request with the same key may be sent later: the concurrent-batch 409 (the one 409
 *   without a `code`), 429, and 503 `IDEMPOTENCY_UNAVAILABLE`.
 * - `refused`: nothing was created or paid, and the same request would be refused again.
 * - `unknown`: everything else. The provider may hold an order or a payment, so it never reads as safe to repeat.
 */
export type WriteOutcome = "retry" | "refused" | "unknown";
/** Codes that say nothing about what an earlier or partial request did, whatever HTTP status they come with. */
const UNPROVEN_CODES: ReadonlySet<string> = new Set(["IDEMPOTENCY_KEY_REUSED", "IDEMPOTENCY_REQUEST_IN_PROGRESS", "IDEMPOTENCY_REQUEST_UNRESOLVED", "IDEMPOTENCY_UNAVAILABLE", "PAY_UNPAID_FAILED"]);
export function writeOutcome(err: unknown): WriteOutcome {
  if (!(err instanceof MengantarError)) return "unknown";
  if (err.code === "write_disabled" || err.code === "entry_gate") return "refused"; // nothing left this process
  if (err.code !== "http" && err.code !== "provider") return "unknown"; // timeout, dropped connection, unreadable success
  // A stored answer exists only for a first request that got past validation: its error may have left a part of the batch behind.
  if (err.meta.replayed) return "unknown";
  if (err.meta.refusedOrderId || closedDestination(err) !== null) return "refused";
  if (/"ORDER_ID":"[^"]/.test(JSON.stringify(err.body) ?? "")) return "unknown"; // an error answer that names an order
  if (err.code === "provider") return UNPROVEN_CODES.has(err.providerCode ?? "") ? "unknown" : "refused";
  if (err.status === 429 || (err.status === 409 && !err.providerCode) || (err.status === 503 && err.providerCode === "IDEMPOTENCY_UNAVAILABLE")) return "retry";
  // KEY_REUSED: this request made nothing, but the earlier one under the same key may have. PAY_UNPAID_FAILED may have paid a part.
  if (err.status === 408 || err.status === 409 || err.status >= 500 || UNPROVEN_CODES.has(err.providerCode ?? "")) return "unknown";
  return "refused";
}

/** The provider looked at the order and left it: the courier has it already, or refused to give it up. */
export const NOT_DELETED = "ORDER_NOT_DELETED";
/** A lookup by order number that answered with an empty list: the account of this key holds no such order. */
export const ORDER_NOT_FOUND = "ORDER_NOT_FOUND";
/**
 * What an error of a cancellation proves. `refused`: the order stands. `retry`: nothing was tried, ask again later. Everything else is `unknown`, also the
 * answer that no order matched: it may be gone already, or belong to another account.
 */
export function cancelOutcome(err: unknown): WriteOutcome {
  if (!(err instanceof MengantarError)) return "unknown";
  if (err.code === "write_disabled" || err.code === "entry_gate" || err.providerCode === NOT_DELETED || err.status === 401 || err.status === 403) return "refused";
  return err.code === "http" && (err.status === 429 || err.status === 409) ? "retry" : "unknown";
}

/**
 * The courier does not serve the destination, so no order was created (400, or a success without a created order): the provider's reason, empty
 * when it gives none. Null when the answer says something else.
 */
export function closedDestination(err: unknown): string | null {
  if (!(err instanceof MengantarError) || err.status >= 500) return null;
  const body = err.body as { data?: unknown; ordersClosedDestination?: unknown } | null | undefined;
  if (!Array.isArray(body?.ordersClosedDestination) || body.ordersClosedDestination.length === 0) return null;
  if (Array.isArray(body.data) && body.data.length > 0) return null;
  return providerTexts(body.ordersClosedDestination).join("; ");
}

/** Nothing is sent again later than this after the first request, so one write (each request times out after 8 s) ends inside the 60 s dispatch lease. */
export const RESEND_WINDOW_MS = 30_000;
const RETRY_AFTER_DEFAULT_MS = 10_000; // the value of every documented example
/**
 * One write with the documented retry flow. An unanswered request is sent once more, exactly the same under the same key; while the first one
 * is still being processed the provider says how long to wait. Once a request went unanswered only a readable success ends the doubt: the
 * documentation does not say whether validation runs before the key is looked up, so a later refusal does not prove that the first request
 * made nothing. Without a key nothing is ever sent twice.
 */
async function resend<T>(keyed: boolean, until: number, send: () => Promise<T>): Promise<T> {
  let doubt: unknown;
  for (let unanswered = 0; ; ) {
    try {
      return await send();
    } catch (err) {
      const outcome = writeOutcome(err);
      if (outcome === "unknown") doubt = err;
      if (!doubt) throw err;
      let wait: number | null = null;
      if (err instanceof MengantarError) {
        if (err.code === "timeout" || err.code === "network") wait = ++unanswered < 2 ? 1_000 : null;
        else if (outcome === "retry" || err.providerCode === "IDEMPOTENCY_REQUEST_IN_PROGRESS") wait = Math.max(1_000, err.meta.retryAfterMs ?? RETRY_AFTER_DEFAULT_MS);
      }
      if (!keyed || wait === null || Date.now() + wait > until) throw doubt;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export type BookingEnv = { pickupAddressId: string; pickupTimeId?: string | undefined };
const PICKUP_VOLUME: Record<PickupVolume, string> = { motor: "volumeMotor", mobil: "volumeMobil", truck: "volumeTruck" };
const WIB_MS = 7 * 3_600_000;

export function mengantarBooking(client: Pick<MengantarClient, "createOrder" | "payUnpaid" | "deleteOrders" | "getOrder" | "listPickupTimes" | "addPickupTime">, env: BookingEnv): BookingAdapter {
  return {
    async pickupTime(at) {
      const wall = at.getTime() + WIB_MS; // the provider writes the Jakarta date and hour as if they were UTC
      const known = (await client.listPickupTimes(env.pickupAddressId)).find((t) => t.date === wall);
      if (known) return known._id;
      const [, year, month, day, hour] = /^(\d+)-(\d+)-(\d+)T(\d+)/.exec(new Date(wall).toISOString())!;
      return client.addPickupTime({ address_id: env.pickupAddressId, date: `${month}-${day}-${year}`, time: `${hour}:00` });
    },
    async createOrder(input) {
      if (input.shippingAccountKind === "partner_managed") throw new MengantarError("write_disabled", PARTNER_DISPATCH_LOCKED_MESSAGE);
      const { courier, cargo } = toCreateOrderCourier(input.courierCode);
      // A store's own booking names the time the seller chose; the platform's comes from its environment.
      const timeId = input.pickupTimeId ?? env.pickupTimeId;
      const payload = {
        courier,
        pickup:
          input.pickupType === "drop_off"
            ? { type: "dropOff", address_id: env.pickupAddressId }
            : { type: "scheduledPickup", address_id: env.pickupAddressId, ...(timeId && { time_id: timeId }), ...(input.pickupVolume && { volume: PICKUP_VOLUME[input.pickupVolume] }) },
        orders: [
          {
            customerAddressDataId: input.destinationAreaId,
            customerAddress: input.shippingAddress,
            customerName: input.buyerName,
            customerPhone: input.buyerPhone,
            parcelContent: input.parcelContent,
            weight: input.weightKg,
            quantity: input.quantity,
            isDangerousGoods: false,
            cargo: cargo === true,
            ...(input.codAmount > 0 ? { COD: input.codAmount } : { goodsValue: input.goodsValue }),
          },
        ],
      };
      const res = await resend(input.idempotencyKey !== undefined, Date.now() + RESEND_WINDOW_MS, () => client.createOrder(payload, input.idempotencyKey));
      const [created] = res.data ?? [];
      if (created) return toBookingResult(created, res.batch_id);
      const reason = [res.errors, res.ordersClosedDestination].find((v) => v && v.length > 0);
      // No order and no reason given proves nothing: an unreadable answer (unknown outcome), never a refusal.
      if (!reason) throw new MengantarError("invalid_shape", "Mengantar create-order returned neither an order nor an error", 200, res);
      throw new MengantarError("provider", `Mengantar: ${errorText(reason)}`, 200, res);
    },
    async payUnpaid(batchId, courierCode, order) {
      const { courier } = toCreateOrderCourier(courierCode);
      const until = Date.now() + RESEND_WINDOW_MS;
      const pay = async (key?: string) => {
        const paid = await resend(key !== undefined, until, () => client.payUnpaid(batchId, courier, key));
        // Five couriers answer 0 and four the error code when nothing was left to pay: one form for both.
        if (paid === 0) throw new MengantarError("provider", "Mengantar: no unpaid orders in this batch", 200, undefined, "NO_UNPAID_ORDERS");
      };
      try {
        // One key per batch, whoever asks and however often: while a payment runs, a second one is refused instead of charged. A key holds at most 50
        // characters; with the documented 24-character batch id this one has 28, and the one below a few more.
        await pay(order && `pay-${batchId}`);
      } catch (err) {
        // The earlier payment ended without a usable answer and keeps its key for 24 hours. Documented way on: read the order, then pay what is
        // still unpaid with a new key (an order that was paid is skipped, never charged twice).
        if (!order || Date.now() > until || !(err instanceof MengantarError) || !(err.meta.replayed || err.providerCode === "IDEMPOTENCY_REQUEST_UNRESOLVED")) throw err;
        const now = await client.getOrder({ providerOrderId: order.providerOrderId }).then(firstOrder, () => null);
        if (!now) throw err; // not readable: the payment stays in doubt
        if (!now.cnote_no && now.isPaid !== true) await pay(`pay-${batchId}-${order.attempt}`);
      }
    },
    async cancelOrder({ providerOrderId, courierCode }) {
      const { deleted, reasons } = await client.deleteOrders([providerOrderId], toCreateOrderCourier(courierCode).courier);
      // Without a reason nobody refused: the order may be gone already (a repeated request), so a later read decides.
      if (deleted < 1) throw new MengantarError("provider", `Mengantar: ${reasons.join("; ") || "nothing deleted, no reason given"}`, 200, undefined, reasons.length ? NOT_DELETED : undefined);
    },
    async track(ref) {
      const found = await client.getOrder(ref);
      const info = firstOrder(found);
      if (!info) throw new MengantarError("invalid_shape", "Mengantar: order not found in tracking response", 200, undefined, Array.isArray(found) && found.length === 0 ? ORDER_NOT_FOUND : undefined);
      return toTrackingResult(info);
    },
  };
}

/** Real booking adapter when the platform credentials are in the process env; otherwise null (fake). */
export function mengantarBookingFromEnv(env: NodeJS.ProcessEnv = process.env): BookingAdapter | null {
  if (!env.MENGANTAR_API_KEY || !env.MENGANTAR_PICKUP_ADDRESS_ID) return null;
  return mengantarBooking(new MengantarClient({ apiKey: env.MENGANTAR_API_KEY, baseUrl: env.MENGANTAR_BASE_URL }), {
    pickupAddressId: env.MENGANTAR_PICKUP_ADDRESS_ID,
    pickupTimeId: env.MENGANTAR_PICKUP_TIME_ID,
  });
}
