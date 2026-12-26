import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNull, like, max, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, Executor } from "../client.ts";
import { enqueue, MAX_ATTEMPTS, registerHandler, sanitizeError } from "../ops/jobs/jobs.ts";
import { cancelOutcome, closedDestination, mengantarBookingFromEnv, NOT_DELETED, numberedPerAccount, ORDER_NOT_FOUND, writeOutcome, type BookingAdapter, type BookingInput, type BookingResult, type TrackingResult, type WriteOutcome } from "./mengantar/booking.ts";
import { pickupWindowsOf, type PickupWindow } from "./mengantar/adapter.ts";
import { MengantarError } from "./mengantar/client.ts";
import { verifyOrderLink } from "../ops/jobs/notify.ts";
import { applyProviderTransition, applyTransition, PROVIDER_ACTOR } from "../seller/commerce/orders.ts";
import { hasShippingDebit, requoteOrder, reserveShippingCost, reverseShippingReservation } from "../ledger/booking.ts";
import { codAllowedCouriers } from "./shipping.ts";
import { auditLog, job, membership, order, orderFinancials, ORDER_STATUS_LABEL, orderLine, orderRedaction, shipment, SHIPMENT_STATUS_LABEL, storePickupArea, user, type OrderStatus, type ShipmentStatus, type TrackingEvent } from "../schema.ts";
import { shipmentStatusEvent, shippingForeignParcel, type ProviderFigures } from "./schema-fulfillment.ts";
import { PICKUP_TYPES, PICKUP_VOLUMES } from "./schema-fulfillment.ts";
import { queueShipmentAlert } from "./alerts.ts";
import { answering, CREATE_ERRORS, PAY_ERRORS } from "./mengantar/fake.ts";
import { dropOffRefusal, dropOffSupport, parcelRefusal, parsePickupAt, pickupHasSlots, pickupNeedsPin, pickupRefusal } from "./courier-rules.ts";
import { categoryKey, categoryLabel, forwardRank, isKnownCategory, PAID_WAITING_MESSAGE, PARCEL_STATE_MAP, parcelStateOf, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE, shipmentStatusOf } from "./parcel-state.ts";
export { PAID_WAITING_MESSAGE, PAY_NOTHING_DUE_MESSAGE, RESI_PENDING_MESSAGE } from "./parcel-state.ts";
import { storeCourierRule } from "./schema-shipping.ts";
import { openSellerKeyAsWorker, sellerMengantar } from "./seller.ts";
import { sellerAccount } from "./rules.ts";
import { dbMailer } from "../platform/accounts.ts";
import { REDACTED, storableCategory } from "../seller/commerce/privacy.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { simulationAllowed } from "../payments/providers.ts";
import { resolveOrderStore } from "../platform/resolvers.ts";
import { inStore, withStore } from "../platform/tenant.ts";
import { hit } from "../platform/rate-limit.ts";
import { orderShippingAccount, type ShippingAccountView } from "./accounts.ts";
import { withShippingDispatch } from "./dispatch.ts";
import { PARTNER_DISPATCH_LOCKED_MESSAGE, scrubProviderText, UNKNOWN_PROVIDER_STATUS_LABEL } from "./copy.ts";
export { SHIPMENT_STATUS_LABEL, SHIPMENT_STATUSES, type ShipmentStatus, type TrackingEvent } from "../schema.ts";
export { PICKUP_TYPES, PICKUP_VOLUMES, type PickupType, type PickupVolume } from "./schema-fulfillment.ts";
export { dropOffSupport, PICKUP_VOLUME_LABEL, pickupHasSlots, pickupNeedsPin, pickupText, pickupTimes, type PickupTimes } from "./courier-rules.ts";
export { CREATE_ORDER_COURIER, mengantarBooking, mengantarBookingFromEnv, type BookingAdapter, type BookingInput, type BookingResult, type TrackingResult } from "./mengantar/booking.ts";

// Shipment booking and tracking through the outbox (T-39, PR-5, Q-2, Q-17). The seller
// action only writes a `shipment` row and a `shipment.book` job in the order's transaction;
// the worker calls the provider (fake unless the platform credentials AND the write lock
// are present), stores the provider reference + resi, and moves the order to `shipped`
// through the one order transition in orders.ts. A read-only `shipment.track` job then
// polls the provider on a bounded schedule and completes the order on delivery.
//
// Exactly-once: `shipment_order_uq` + the `(kind, key)` outbox key give one booking job per
// request (a job whose attempt is not the shipment's current attempt is ignored); the handler
// never starts a second `createOrder` for one shipment: a lost worker leaves the row in `booking`,
// and a write whose outcome is unknown (`writeOutcome`) fails closed instead of being retried.
// Only an answer that proves nothing was created retries, with the same key. Provider writes are
// serialised per account with a durable lease (`withShippingDispatch`).

export const SHIPMENT_BOOK = "shipment.book";
export const SHIPMENT_TRACK = "shipment.track";
export const SHIPMENT_CANCEL = "shipment.cancel";
/** Automatic polls per shipment: 15 min doubling to a 6 h ceiling ≈ two weeks of tracking. */
export const MAX_TRACK_POLLS = 60;
/** RL-TRACK-REFRESH (doc 16, D-33): a seller's "read now" on its own account, per parcel and per store. */
export const TRACK_REFRESH_LIMITS = { parcel: { limit: 1, windowSec: 300 }, store: { limit: 60, windowSec: 600 } } as const;
/** Seller-triggered refreshes per shipment (each is one provider read). */
export const MAX_MANUAL_POLLS = 50;
export const TRACK_HISTORY_MAX = 50;
/** Orders a seller may book: confirmed (`placed`) or being prepared. */
export const BOOKABLE: readonly OrderStatus[] = ["placed", "processing"];
/** Nothing left to poll in these states; `awaiting_balance` and `failed` accept a seller retry. */
export const TERMINAL: readonly ShipmentStatus[] = ["delivered", "returned", "cancelled", "failed"];
/**
 * A seller retry is accepted only here. `unknown` (T-105, ADR-0013 decision 30) is deliberately absent: after a timeout, a dropped connection,
 * a provider 5xx or a lost worker the provider may hold an order, so the shipment is blocked until a person releases it or links the shipment
 * the provider did accept (`releaseUnknownBooking`, `linkUnknownBooking`). It is never retried blindly.
 */
export const RETRYABLE: readonly ShipmentStatus[] = ["awaiting_account", "awaiting_balance", "failed"];

/** Q-17 (COD remittance) is open: COD bookings stay refused unless the owner sets ALLOW_COD_BOOKING=1. */
export const codBookingAllowed = (env: NodeJS.ProcessEnv = process.env) => env.ALLOW_COD_BOOKING === "1";
export const COD_BOOKING_MESSAGE = "Booking COD lewat Bukalaris Kirim belum dibuka: kebijakan remitansi COD masih menunggu keputusan pemilik platform. Kirim dengan resi manual, atau tunggu kebijakan terbit.";

/** Delay before automatic poll `poll` (0-based): 15 min, 30 min, 1 h, 2 h, 4 h, then 6 h. */
export const trackDelayMs = (poll: number) => Math.min(15 * 60_000 * 2 ** Math.max(0, Math.min(poll, 5)), 6 * 3_600_000);

// ── Provider status mapping: the ONE table of ADR-0013 decision 42 (`parcel-state.ts`), with its default branch ──

export const PROVIDER_STATUS: Record<string, { status: ShipmentStatus; label: string }> = Object.fromEntries(
  Object.keys(PARCEL_STATE_MAP).map((k) => [k, { status: shipmentStatusOf(k)!, label: categoryLabel(k)! }]),
);
export const mapProviderStatus = (raw: string | null | undefined) => (raw?.trim() ? (PROVIDER_STATUS[categoryKey(raw)] ?? null) : null);
/** Indonesian label for a raw provider status. A status this product does not know is NEVER echoed (it is provider text): a neutral label stands in, the raw value stays on the shipment row for the operator. */
export const providerStatusLabel = (raw: string | null | undefined) => (raw?.trim() ? (mapProviderStatus(raw)?.label ?? UNKNOWN_PROVIDER_STATUS_LABEL) : null);

// ── Adapter (fake unless MENGANTAR_API_KEY + MENGANTAR_PICKUP_ADDRESS_ID are in the process env) ──

const fakeHistory = new Map<string, TrackingEvent[]>();
const fakeResi = new Map<string, string>();
/** Unpaid orders of the fake: the batch and the documented error its payment answers with, if any. */
const fakeUnpaid = new Map<string, keyof typeof PAY_ERRORS | "UNPAID">();
const wib = (d = new Date()) => {
  const p = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}-${g("month")}-${g("year")} ${g("hour")}:${g("minute")}`;
};
/**
 * Fake provider for tests, e2e and local dev: books instantly with a deterministic resi, and
 * each tracking call advances one step (ON DELIVERY → DELIVERED). No network, no balance.
 * T-162: like the provider it refuses a store's own scheduled pickup without a time and vehicle and a drop-off the courier does not take
 * (the platform's pickup time comes from an environment the fake does not have). `[simulasi NAME]` in the delivery address asks for a
 * documented error: a name of `CREATE_ERRORS`, `UNPAID`, or a name of `PAY_ERRORS` (the order is unpaid and paying it answers that).
 */
export const fakeMengantarBooking: BookingAdapter = {
  async pickupTime(at) {
    return `FAKE-TIME-${at.toISOString().slice(0, 13)}`;
  },
  async createOrder(input) {
    const providerOrderId = `MGT-FAKE-${input.orderId}`;
    const asked = /\[simulasi ([A-Z_]+)\]/.exec(input.shippingAddress)?.[1] ?? "";
    const own = input.shippingAccountKind === "seller_owned";
    const error = own && input.pickupType === "drop_off" && dropOffSupport(input.courierCode) === "no" ? "PICKUP_TYPE" : own && input.pickupType === "scheduled_pickup" && !(input.pickupTimeId && input.pickupVolume) ? "PICKUP_TIME" : asked;
    if (Object.hasOwn(CREATE_ERRORS, error)) return answering(CREATE_ERRORS[error as keyof typeof CREATE_ERRORS]).createOrder(input);
    if (error === "UNPAID" || Object.hasOwn(PAY_ERRORS, error)) {
      fakeUnpaid.set(`BATCH-FAKE-${input.orderId}`, error as keyof typeof PAY_ERRORS | "UNPAID");
      return { providerOrderId, providerBatchId: `BATCH-FAKE-${input.orderId}`, trackingNumber: null, paid: false, providerStatus: "active" };
    }
    const trackingNumber = `FAKE-${input.courierCode}-${input.orderId}`;
    fakeHistory.set(providerOrderId, [{ at: wib(), desc: "Order dibuat (simulasi)" }]);
    fakeResi.set(providerOrderId, trackingNumber);
    return { providerOrderId, providerBatchId: `BATCH-FAKE-${input.orderId}`, trackingNumber, paid: true, providerStatus: "PENDING PICKUP" };
  },
  async payUnpaid(batchId, courierCode) {
    const error = fakeUnpaid.get(batchId) ?? "UNPAID";
    if (error !== "UNPAID") return answering(PAY_ERRORS[error]).payUnpaid(batchId, courierCode);
    fakeResi.set(batchId.replace("BATCH-FAKE-", "MGT-FAKE-"), `FAKE-${courierCode}-${batchId.replace("BATCH-FAKE-", "")}`);
  },
  async cancelOrder({ providerOrderId }) {
    // As at the courier: once the parcel moved (a tracking read took a step) the order stays.
    if ((fakeHistory.get(providerOrderId)?.length ?? 1) > 1) throw new MengantarError("provider", "Paket sudah diambil kurir (simulasi)", 200, undefined, NOT_DELETED);
    fakeHistory.delete(providerOrderId);
  },
  async track({ providerOrderId }) {
    const history = fakeHistory.get(providerOrderId ?? "") ?? [{ at: wib(), desc: "Order dibuat (simulasi)" }];
    const step = history.length; // 1 after booking
    const status = step <= 1 ? "ON DELIVERY" : "DELIVERED";
    history.push({ at: wib(), desc: status === "ON DELIVERY" ? "Paket dalam pengantaran (simulasi)" : "Paket diterima pembeli (simulasi)" });
    if (providerOrderId) fakeHistory.set(providerOrderId, history);
    return { trackingNumber: fakeResi.get(providerOrderId ?? "") ?? null, providerStatus: status, paid: true, history: [...history] };
  },
};

let adapterOverride: BookingAdapter | null = null;
/** Tests inject a scripted adapter here; `null` restores the default. */
export function setBookingAdapter(a: BookingAdapter | null): void {
  adapterOverride = a;
}
let envAdapter: BookingAdapter | null | undefined;
export function bookingAdapter(): BookingAdapter {
  if (envAdapter === undefined) envAdapter = mengantarBookingFromEnv();
  const adapter = adapterOverride ?? envAdapter;
  if (adapter) return adapter;
  if (!simulationAllowed()) throw new DomainError("provider_unavailable", "Akun kurir belum terhubung di server ini."); // T-160: never a simulated resi in production
  return fakeMengantarBooking;
}

// ── Seller actions (store-scoped) ────────────────────────────────────────────

export type BookOutcome = { shipmentId: number; attempt: number; created: boolean };

/**
 * "Kirim lewat Mengantar": create the shipment row and enqueue the booking in one transaction.
 * Idempotent per order: a second click while the booking is queued returns the same shipment
 * (`created: false`); `awaiting_balance`/`failed` shipments get a new attempt (new job key);
 * anything already booked is refused. COD orders are refused while Q-17 is open.
 * `firstOnly` (bulk booking): an order whose earlier booking ended is refused, so a repeated bulk submit never starts a second attempt.
 */
export const bookShipmentInput = z.strictObject({
  pickupType: z.enum(PICKUP_TYPES, { error: "Pilih cara serah paket: dijemput kurir atau antar sendiri." }).default("scheduled_pickup"),
  /** T-162: WIB day and hour (`2026-11-30T13:00`) and vehicle. Only a scheduled pickup on the store's own account uses them. */
  pickupAt: z.string().max(20).optional(),
  pickupVolume: z.enum(PICKUP_VOLUMES, { error: "Pilih kendaraan jemput." }).optional(),
});
/** The hand-over the seller chose for a booking on their own account, refused here when the courier does not take it (T-162). */
function chosenPickup(input: z.infer<typeof bookShipmentInput>, courierCode: string): Pick<ShipmentView, "pickupType" | "pickupAt" | "pickupVolume"> {
  if (input.pickupType === "drop_off") {
    const refusal = dropOffRefusal(courierCode);
    if (refusal) throw new DomainError("drop_off_unsupported", refusal);
    return { pickupType: "drop_off", pickupAt: null, pickupVolume: null };
  }
  const at = parsePickupAt(input.pickupAt ?? "");
  if (!at || !input.pickupVolume) throw new DomainError("pickup_time", PICKUP_TIME_MISSING_MESSAGE);
  const refusal = pickupRefusal(courierCode, at);
  if (refusal) throw new DomainError("pickup_time", refusal);
  return { pickupType: "scheduled_pickup", pickupAt: at, pickupVolume: input.pickupVolume };
}
export async function bookShipment(scope: SellerScope, orderId: number, raw: unknown = {}, opts: { firstOnly?: boolean } = {}): Promise<BookOutcome> {
  requireCap(scope, "orders.fulfill");
  const input = bookShipmentInput.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx
      .select({ status: order.status, paymentMethod: order.paymentMethod, hasPhysical: order.hasPhysical, courierCode: order.courierCode, originAreaId: order.originAreaId, destinationAreaId: order.destinationAreaId, weightKg: order.weightKg, subtotal: order.subtotal, total: order.total, buyerPhone: order.buyerPhone, accountKind: order.shippingAccountKind })
      .from(order)
      .where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)))
      .for("update");
    if (!o) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    if (!o.hasPhysical || !o.courierCode || !o.originAreaId || !o.destinationAreaId || !o.weightKg) {
      throw new DomainError("no_shipment", "Pesanan digital tidak memerlukan pengiriman fisik.");
    }
    const [existing] = await tx.select().from(shipment).where(and(eq(shipment.storeId, scope.storeId), eq(shipment.orderId, orderId)));
    if (existing && (existing.status === "queued" || existing.status === "booking")) {
      return { shipmentId: existing.id, attempt: existing.bookingAttempts, created: false }; // duplicate click: the job already exists
    }
    if (existing?.status === "unknown") throw new DomainError("booking_unknown", cancelPending(existing) ? CANCEL_PENDING_MESSAGE : UNKNOWN_BLOCK_MESSAGE);
    const own = o.accountKind === "seller_owned";
    // T-115 (ADR-0013 decision 44): a parcel cancelled in the store's own courier account released its booking; it may be booked again.
    const released = own && existing?.status === "cancelled";
    if (existing && !RETRYABLE.includes(existing.status) && !released) throw new DomainError("already_booked", `Pesanan ini sudah dibooking (${SHIPMENT_STATUS_LABEL[existing.status].toLowerCase()}).`);
    if (!BOOKABLE.includes(o.status)) throw new DomainError("not_bookable", `Pesanan berstatus "${ORDER_STATUS_LABEL[o.status]}" tidak bisa dibooking; booking hanya untuk pesanan Baru atau Diproses.`);
    if (existing && opts.firstOnly) {
      if (bookingUncertain(existing)) throw new DomainError("booking_unknown", ASK_FIRST_MESSAGE);
      if (rebookClosed(existing)) throw new DomainError("needs_review", REBOOK_CLOSED_MESSAGE);
      const ended = SHIPMENT_STATUS_LABEL[existing.status];
      throw new DomainError("needs_review", `Booking sebelumnya berakhir "${own ? ended.replaceAll("Bukalaris Kirim", "akun kurir toko") : ended}". Buka pesanan ini dan baca keterangannya sebelum mengulang booking dari sana.`);
    }
    // An unpaid order that exists at the courier is only paid: it needs no buyer data and keeps its hand-over.
    const paying = !!existing?.providerOrderId && !released;
    // The buyer's name, phone and address are gone, so there is nothing left to send.
    if (!paying) {
      const [redacted] = await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, scope.storeId), eq(orderRedaction.orderId, orderId)));
      if (redacted) throw new DomainError("redacted", "Data pembeli pesanan ini sudah dihapus, jadi tidak bisa dibooking lewat Bukalaris.");
    }
    // T-107: an order paid to the store's own accounts never goes on a platform shipping account; refused here instead of failing in the worker.
    if (!own) {
      const [f] = await tx.select({ mode: orderFinancials.moneyMode }).from(orderFinancials).where(and(eq(orderFinancials.storeId, scope.storeId), eq(orderFinancials.orderId, orderId)));
      if (f?.mode === "seller_owned") throw new DomainError("platform_booking_closed", PLATFORM_BOOKING_CLOSED_MESSAGE);
    }
    // The Q-17 COD gate and the free-return COD list protect the platform-held money of ADR-0006; a store on its own account collects its own COD
    // (ADR-0013 section 8, decision 32): the COD order was already checked against the seller's filters at submit.
    if (!own && o.paymentMethod === "cod" && !codBookingAllowed()) throw new DomainError("cod_booking_disabled", COD_BOOKING_MESSAGE);
    if (!own && o.paymentMethod === "cod" && !(await codAllowedCouriers(tx)).has(o.courierCode.toLowerCase())) throw new DomainError("cod_courier_not_allowed", COD_COURIER_MESSAGE);

    // T-107 (ADR-0013 decisions 17 and 18): on the store's own account the courier collects the buyer's bill: the order total plus the COD fee when
    // the buyer bears it (frozen in the order snapshot); on a platform account the ADR-0006 amount (`payable`) is unchanged.
    const codAmount = o.paymentMethod === "cod" ? o.total + (own ? await orderBuyerCodFee(tx, scope.storeId, orderId) : 0) : 0;
    // T-162: a parcel or a hand-over the courier is documented to refuse stops here, before any call, with what the seller can change.
    const refusal = paying ? null : parcelRefusal({ courierCode: o.courierCode, buyerPhone: o.buyerPhone, weightKg: o.weightKg, codAmount, goodsValue: o.subtotal });
    if (refusal) throw new DomainError("courier_limit", refusal);
    const pickup = own ? (paying ? {} : chosenPickup(input, o.courierCode)) : { pickupType: input.pickupType };

    let shipmentId: number;
    let attempt = 0;
    if (!existing) {
      const [row] = await tx
        .insert(shipment)
        .values({
          storeId: scope.storeId,
          orderId,
          requestedBy: scope.userId,
          courierCode: o.courierCode,
          originAreaId: o.originAreaId,
          destinationAreaId: o.destinationAreaId,
          weightKg: o.weightKg,
          codAmount,
          ...pickup,
        })
        .returning({ id: shipment.id });
      shipmentId = row!.id;
    } else {
      attempt = existing.bookingAttempts + 1;
      // Back to `queued` so a second click returns this attempt; the worker pays an unpaid
      // provider order (providerOrderId set) instead of creating a new one.
      // A released booking starts clean: its cancelled provider order stays in the status history (never mistaken for a foreign parcel), a new one is created.
      const fresh = released ? { providerOrderId: null, providerBatchId: null, trackingNumber: null, providerStatus: null, providerStatusAt: null, paid: false, trackingHistory: [], bookedAt: null, deliveredAt: null, providerFigures: {}, providerFiguresAt: null } : {};
      await tx
        .update(shipment)
        .set({ bookingAttempts: attempt, status: "queued", ...pickup, lastError: null, ...fresh, updatedAt: new Date() })
        .where(eq(shipment.id, existing.id));
      shipmentId = existing.id;
    }
    await enqueue(tx, { kind: SHIPMENT_BOOK, storeId: scope.storeId, key: `shipment:${orderId}:${attempt}`, payload: { orderId, attempt } });
    return { shipmentId, attempt, created: true };
  });
}

/** "Perbarui status": one extra provider read, bounded per shipment; the worker applies the result. */
export async function refreshTracking(scope: SellerScope, orderId: number): Promise<void> {
  requireCap(scope, "orders.fulfill");
  return inStore(scope, async ({ exec: tx }) => {
    const [s] = await tx.select().from(shipment).where(and(eq(shipment.storeId, scope.storeId), eq(shipment.orderId, orderId))).for("update");
    if (!s) throw new DomainError("not_found", "Pesanan ini belum dibooking lewat Bukalaris Kirim.");
    if (!s.providerOrderId) throw new DomainError("not_booked", "Belum ada order Bukalaris Kirim yang bisa dilacak.");
    if (TERMINAL.includes(s.status)) throw new DomainError("tracking_done", "Pelacakan pengiriman ini sudah selesai.");
    if (s.manualPolls >= MAX_MANUAL_POLLS) throw new DomainError("poll_limit", "Batas pembaruan manual tercapai; status tetap diperbarui otomatis.");
    // T-115 RL-TRACK-REFRESH (doc 16, D-33) for a parcel on the store's own account: one read now per parcel per 5 minutes, 60 per store per 10 minutes.
    const [{ kind }] = await tx.select({ kind: order.shippingAccountKind }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId)));
    if (kind === "seller_owned") {
      for (const [key, rule] of [[`track-refresh:parcel:${s.id}`, TRACK_REFRESH_LIMITS.parcel], [`track-refresh:store:${scope.storeId}`, TRACK_REFRESH_LIMITS.store]] as const) {
        const r = await hit(tx, key, rule);
        if (r.count > rule.limit) throw new DomainError("rate_limited", `Status paket baru saja diminta. Status terakhir tetap tampil dan diperbarui otomatis; coba lagi dalam ${r.retryAfterSec} detik.`);
      }
    }
    const n = s.manualPolls + 1;
    await tx.update(shipment).set({ manualPolls: n, updatedAt: new Date() }).where(eq(shipment.id, s.id));
    await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: scope.storeId, key: `track:${orderId}:m:${n}`, payload: { orderId } });
  });
}

const releaseInput = z.strictObject({ reason: z.string().trim().min(5, "Tulis alasan minimal 5 karakter (apa yang kamu periksa di akun kurir).").max(300) });
const linkInput = z.strictObject({ providerOrderId: z.string().trim().regex(/^[A-Za-z0-9_-]{3,64}$/, "Isi ID order dari akun kurir (huruf, angka, - atau _).") });
/**
 * A cancellation whose outcome is not known yet: the row keeps the courier order it is about. A booking of an unknown outcome names none. Only the
 * provider's own answer or a tracking read ends it, never a person's word.
 */
export const cancelPending = (s: Pick<ShipmentView, "status" | "providerOrderId">): boolean => s.status === "unknown" && s.providerOrderId !== null;
/** The provider deletes an order only up to a failed pickup; this is that rule on the last status read. The provider still has the last word. */
const BEFORE_PICKUP: readonly (string | null)[] = ["created", "waiting_pickup", "pickup_failed", "error"];
export const cancellable = (s: Pick<ShipmentView, "status" | "providerOrderId" | "trackingNumber" | "providerStatus">): boolean =>
  (s.status === "booked" || s.status === "problem") && s.providerOrderId !== null && s.trackingNumber !== null && BEFORE_PICKUP.includes(parcelStateOf(s.providerStatus));

/**
 * "Batalkan booking": ask the store's own courier account to delete a booked parcel that is not picked up. The shipment is blocked in this transaction,
 * before anything is sent, so a lost worker, a second click or an unanswered request can never leave it open for a new booking. False: already asked.
 */
export async function cancelBooking(scope: SellerScope, orderId: number): Promise<{ created: boolean }> {
  requireCap(scope, "orders.fulfill");
  return inStore(scope, async ({ exec: tx }) => {
    const [o] = await tx.select({ kind: order.shippingAccountKind }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update");
    const [s] = await tx.select().from(shipment).where(and(eq(shipment.storeId, scope.storeId), eq(shipment.orderId, orderId))).for("update");
    if (!o || !s) throw new DomainError("not_found", "Pesanan ini belum dibooking.");
    if (o.kind !== "seller_owned") throw new DomainError("not_own_account", "Booking ini memakai akun pengiriman Bukalaris; pembatalannya dilakukan oleh Bukalaris.");
    if (cancelPending(s)) return { created: false };
    if (!cancellable(s)) throw new DomainError("not_cancellable", "Booking ini tidak bisa dibatalkan lagi. Pembatalan hanya untuk paket yang sudah punya resi dan belum diambil kurir.");
    await setShipment(tx, s.id, { status: "unknown", lastError: CANCEL_SENT_MESSAGE });
    await enqueue(tx, { kind: SHIPMENT_CANCEL, storeId: scope.storeId, key: `cancel:${orderId}:${randomUUID()}`, payload: { orderId, providerOrderId: s.providerOrderId } });
    await auditShipment(tx, scope, orderId, "shipment.cancel", `attempt=${s.bookingAttempts}; provider_order=${s.providerOrderId}`);
    return { created: true };
  });
}

/**
 * The shipment of an unknown outcome, locked. Only an order on the store's OWN account (review M1): the seller can inspect only that account,
 * and a tracking read of a linked id runs on that account's key, so no parcel of another store can be adopted.
 */
async function unknownShipment(tx: Executor, scope: SellerScope, orderId: number) {
  await tx.select({ id: order.id }).from(order).where(and(eq(order.storeId, scope.storeId), eq(order.id, orderId))).for("update"); // the order first, as every writer of both rows
  const [row] = await tx
    .select({ s: shipment, kind: order.shippingAccountKind })
    .from(shipment)
    .innerJoin(order, and(eq(order.storeId, shipment.storeId), eq(order.id, shipment.orderId)))
    .where(and(eq(shipment.storeId, scope.storeId), eq(shipment.orderId, orderId)))
    .for("update", { of: shipment });
  if (!row) throw new DomainError("not_found", "Pesanan ini belum dibooking.");
  if (row.kind !== "seller_owned") throw new DomainError("not_own_account", "Booking ini memakai akun pengiriman Bukalaris; pemulihannya dilakukan oleh Bukalaris.");
  if (row.s.status !== "unknown") throw new DomainError("not_unknown", "Hanya booking dengan hasil tidak pasti yang bisa dilepas atau ditautkan.");
  if (cancelPending(row.s)) throw new DomainError("cancel_pending", CANCEL_PENDING_MESSAGE);
  return row.s;
}
const auditShipment = (tx: Executor, scope: SellerScope, orderId: number, action: string, reason: string) =>
  tx.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "orders.fulfill", action, subjectKind: "order", subjectId: String(orderId), accessLevel: "write", outcome: "allowed", reason: reason.slice(0, 500) });

/**
 * Recovery path 1 of an unknown outcome (ADR-0013 decision 30): the seller checked their courier account and found NO order for this parcel.
 * The shipment becomes `failed` with the reason on record, which lets the seller book again (a new attempt, a new idempotency key).
 */
export async function releaseUnknownBooking(scope: SellerScope, orderId: number, raw: unknown): Promise<void> {
  requireCap(scope, "orders.fulfill");
  const { reason } = releaseInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    const s = await unknownShipment(tx, scope, orderId);
    // T-115 review minor 6: a parcel found in the courier account that Bukalaris did not create may be exactly the order this booking created.
    // While one is open, releasing (and booking again) could leave two live provider orders: link it instead, or resolve it first.
    // Only a parcel that appeared after this booking started (or of unknown age) can be its order.
    const [foreign] = await tx
      .select({ id: shippingForeignParcel.providerOrderId })
      .from(shippingForeignParcel)
      .where(and(eq(shippingForeignParcel.storeId, scope.storeId), isNull(shippingForeignParcel.resolvedAt), or(isNull(shippingForeignParcel.providerCreatedAt), gte(shippingForeignParcel.providerCreatedAt, s.createdAt))))
      .limit(1);
    if (foreign) throw new DomainError("foreign_parcel_open", `Akun kurir toko memuat paket yang tidak dibuat lewat Bukalaris (ID order ${foreign.id}). Bila itu order dari booking ini, tautkan ID order tersebut; bila bukan, tandai paket itu sudah ditangani di Akun kurir toko, lalu lepaskan booking ini.`);
    await setShipment(tx, s.id, { status: "failed", lastError: `${RELEASED_MESSAGE} Catatan: ${reason}` });
    // C45: a cancellation in doubt whose order already counts as shipped. Only the worker's role may take an order back from there (`order_status_guard`).
    if (s.trackingNumber) await enqueue(tx, { kind: SHIPMENT_CANCEL, storeId: scope.storeId, key: `cancel:${orderId}:released:${randomUUID()}`, payload: { orderId, providerOrderId: null } });
    await auditShipment(tx, scope, orderId, "shipment.unknown.release", `attempt=${s.bookingAttempts}; ${reason}`);
  });
}

/**
 * Recovery path 2: the seller found the order the provider DID create and links its order id. Nothing is booked again and nothing ships yet:
 * an immediate tracking read on the store's own key must find that order, and only the resi it returns ships the order (review nit). One
 * provider order belongs to one shipment of the store (`shipment_provider_order_uq`).
 */
export async function linkUnknownBooking(scope: SellerScope, orderId: number, raw: unknown): Promise<void> {
  requireCap(scope, "orders.fulfill");
  const { providerOrderId } = linkInput.parse(raw);
  // Confirmation review 1: one tracking read on the store's own key BEFORE anything is written. An id the provider does not know (a typo) is
  // refused and the shipment stays `unknown`, so release or another link remain possible; nothing ships here either way.
  await inStore(scope, ({ exec: tx }) => unknownShipment(tx, scope, orderId));
  try {
    await (await sellerTrackingAdapter(scope)).track({ providerOrderId, trackingNumber: null });
  } catch (err) {
    if (err instanceof DomainError) throw err;
    const e = new DomainError("provider_order_unknown", "Akun kurir toko tidak mengenal ID order ini. Periksa lagi ID order di akun kurir; booking tetap terkunci sampai dilepas atau ditautkan.");
    e.cause = err;
    throw e;
  }
  try {
    await inStore(scope, async ({ exec: tx }) => {
      const s = await unknownShipment(tx, scope, orderId);
      await setShipment(tx, s.id, { status: "booked", providerOrderId, trackingNumber: null, paid: false, lastError: LINKED_MESSAGE });
      await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: scope.storeId, key: `track:${orderId}:link:${s.bookingAttempts}`, payload: { orderId, poll: 0 } });
      await auditShipment(tx, scope, orderId, "shipment.unknown.link", `attempt=${s.bookingAttempts}; provider_order=${providerOrderId}`);
    });
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") throw new DomainError("provider_order_taken", "ID order ini sudah tertaut ke pesanan lain di toko ini. Periksa lagi ID order di akun kurir.");
    throw err;
  }
}

/** The read side of the one seller client for a request (the seller's own key opened through the application role), or the test seam. */
async function sellerTrackingAdapter(scope: SellerScope): Promise<BookingAdapter> {
  if (adapterOverride) return adapterOverride;
  const own = await inStore(scope, ({ exec }) => sellerAccount(exec, scope.storeId));
  if (own?.status !== "active") throw new DomainError("awaiting_account", "Kunci akun kurir toko belum terhubung.");
  const { openProviderKey } = await import("../payments/provider-accounts.ts"); // loaded on use, as in rules.ts
  return (await sellerMengantar(scope.exec, await openProviderKey(scope, "mengantar"), own.environment)).booking(own.pickupAddressId ?? "", fakeMengantarBooking);
}

export type ShipmentView = typeof shipment.$inferSelect;

export async function getShipment(scope: SellerScope, orderId: number): Promise<ShipmentView | null> {
  requireCap(scope, "orders.read");
  const [s] = await inStore(scope, ({ exec }) => exec.select().from(shipment).where(and(eq(shipment.storeId, scope.storeId), eq(shipment.orderId, orderId))));
  return s ?? null;
}

/** Buyer-facing subset behind the signed order link (T-36): status, resi and the courier timeline only. */
export async function getShipmentForLink(exec: Executor, token: string, now = Date.now()) {
  const orderId = verifyOrderLink(token, now);
  if (!orderId) return null;
  // Cross-store resolver (ADR-0005 §4): the signed order id → its store through `resolve_order_store` on the
  // caller's own pool; then the store context.
  const storeId = await resolveOrderStore(exec, orderId);
  if (!storeId) return null;
  const [s] = await withStore(exec, storeId, (tx) =>
    tx
      .select({
        status: shipment.status,
        trackingNumber: shipment.trackingNumber,
        providerStatus: shipment.providerStatus,
        trackingHistory: shipment.trackingHistory,
        createdAt: shipment.createdAt,
        bookedAt: shipment.bookedAt,
        deliveredAt: shipment.deliveredAt,
        lastTrackedAt: shipment.lastTrackedAt,
      })
      .from(shipment)
      .where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId))),
  );
  return s ?? null;
}

/** T-107: the COD fee the buyer pays on top of the order total (bearer `buyer` of a seller-owned snapshot), else 0. */
export async function orderBuyerCodFee(tx: Executor, storeId: number, orderId: number): Promise<number> {
  const [f] = await tx.select({ fee: orderFinancials.expectedCodFeeIdr, bearer: orderFinancials.codFeeBearer }).from(orderFinancials).where(and(eq(orderFinancials.storeId, storeId), eq(orderFinancials.orderId, orderId)));
  return f?.bearer === "buyer" ? f.fee : 0;
}

export type TimelineItem = { at: Date | string; text: string };
/**
 * Local milestones (requested, booked, delivered) followed by the provider's own history lines (WIB strings as given). `carrier` names who issued
 * the waybill: the seller's own account is named Mengantar on seller screens (ADR-0013 section 8, T-107); the platform-managed one stays white-label.
 */
export function shipmentTimeline(s: { createdAt: Date; bookedAt: Date | null; deliveredAt: Date | null; trackingHistory: TrackingEvent[]; status: ShipmentStatus }, carrier = "Bukalaris Kirim"): TimelineItem[] {
  const items: TimelineItem[] = [{ at: s.createdAt, text: "Booking diminta" }];
  if (s.bookedAt) items.push({ at: s.bookedAt, text: `Resi terbit dari ${carrier}` });
  for (const h of s.trackingHistory) items.push({ at: h.at, text: mapProviderStatus(h.desc)?.label ?? scrubProviderText(h.desc) });
  if (s.deliveredAt) items.push({ at: s.deliveredAt, text: SHIPMENT_STATUS_LABEL.delivered });
  return items;
}

// ── Worker handlers (platform pool; store context only around the order transition) ──

const bookPayload = z.object({ orderId: z.number().int().positive(), attempt: z.number().int().min(0).default(0) });
const trackPayload = z.object({ orderId: z.number().int().positive(), poll: z.number().int().min(0).optional() });

/**
 * Select a test/fake adapter, or the explicitly gated master transport. A partner snapshot is NEVER sent on a master credential. A `seller_owned`
 * order (T-105) books and tracks on that store's own key through the one seller client (its fake, a live origin, or a refusal: `seller.ts`).
 */
async function accountBookingAdapter(db: Db, account: ShippingAccountView): Promise<{ adapter: BookingAdapter; pickupAddressId: string | null }> {
  if (account.kind === "seller_owned") {
    const { key, account: own } = await openSellerKeyAsWorker(db, account.storeId, account.id);
    if (adapterOverride) return { adapter: adapterOverride, pickupAddressId: own.pickupAddressId };
    const client = await sellerMengantar(db, key, own.environment);
    return { adapter: client.booking(own.pickupAddressId ?? "", fakeMengantarBooking), pickupAddressId: own.pickupAddressId };
  }
  if (!adapterOverride && process.env.MENGANTAR_API_KEY && account.kind === "partner_managed") throw new DomainError("awaiting_account", PARTNER_DISPATCH_LOCKED_MESSAGE);
  return { adapter: bookingAdapter(), pickupAddressId: null };
}

/**
 * The pickup slots the courier has open for this parcel now; undefined when it has none or cannot say, and then the fixed rules decide alone. Asked from
 * the store's pickup area of today, where the booking sends the courier; the parcel's own origin is the area it was priced from.
 */
async function openWindows(db: Db, account: ShippingAccountView, s: ShipmentView): Promise<PickupWindow[] | undefined> {
  if (!pickupHasSlots(s.courierCode)) return undefined;
  try {
    const { key, account: own } = await openSellerKeyAsWorker(db, account.storeId, account.id);
    const [pickup] = await db.select({ areaId: storePickupArea.areaId }).from(storePickupArea).where(eq(storePickupArea.storeId, account.storeId));
    const client = await sellerMengantar(db, key, own.environment);
    const rates = await client.estimate({ originAreaId: pickup?.areaId ?? s.originAreaId, destinationAreaId: s.destinationAreaId, weightKg: s.weightKg });
    return pickupWindowsOf(rates[s.courierCode]);
  } catch (err) {
    if (err instanceof MengantarError || err instanceof DomainError) return undefined;
    throw err;
  }
}

const loadShipment = async (db: Db, storeId: number, orderId: number) => (await db.select().from(shipment).where(and(eq(shipment.storeId, storeId), eq(shipment.orderId, orderId))))[0] ?? null;
const setShipment = (db: Executor, id: number, patch: Partial<typeof shipment.$inferInsert>) => db.update(shipment).set({ ...patch, updatedAt: new Date() }).where(eq(shipment.id, id));
/**
 * T-144 review findings 1 and 4: a write of the booking job other than a provider answer applies only while the shipment is still as this run
 * loaded it (its status and attempt). After a lost lease two workers can run one job: whichever moves the shipment first decides, and the
 * other's write changes nothing. False when it was skipped.
 */
const setShipmentIf = async (db: Db, s: ShipmentView, attempt: number, patch: Partial<typeof shipment.$inferInsert>) =>
  db.transaction(async (tx) => {
    const moved = (await tx.update(shipment).set({ ...patch, updatedAt: new Date() }).where(and(eq(shipment.id, s.id), eq(shipment.status, s.status), eq(shipment.bookingAttempts, attempt))).returning({ id: shipment.id })).length > 0;
    if (moved) await queueShipmentAlert(tx, s, patch);
    return moved;
  });

/** Whether the outbox may send this write again (`writeOutcome`): the provider proved that it created nothing and will take the same request later. */
export const isRetryableBookingError = (err: unknown): boolean => writeOutcome(err) === "retry";
/** What a booking error proves. Our own refusals are made before any request; any other error that is not the client's (a lease write that failed after the call, a bug) proves nothing. */
const bookingOutcome = (err: unknown): WriteOutcome => (err instanceof DomainError ? "refused" : writeOutcome(err));
/**
 * A finished booking whose outcome nobody knows: blocked on the store's own account (`unknown`); on a platform account (T-39) it is `failed`
 * with a text that says to ask Bukalaris before trying again. It never reads as safe to repeat.
 */
export const ASK_FIRST = "hubungi Bukalaris sebelum mencoba lagi";
export const bookingUncertain = (s: Pick<ShipmentView, "status" | "lastError">): boolean => s.status === "unknown" || (s.status === "failed" && (s.lastError ?? "").toLowerCase().includes(ASK_FIRST.toLowerCase()));
/** A platform booking that cannot be repeated here: its reserved shipping debit was returned (ADR-0006 decision 7). */
export const rebookClosed = (s: Pick<ShipmentView, "status" | "lastError">): boolean => s.status === "failed" && (s.lastError ?? "").includes(REBOOK_CLOSED_MESSAGE);
/**
 * The provider refused COD for this seller on this courier (documented for Pos Indonesia: 403 with status `new_seller`, `insufficient` or
 * `blocked`). Matched on the documented body status, or on a 403 whose message names COD as not available.
 */
export function isCodRefusal(err: unknown): boolean {
  if (!(err instanceof MengantarError) || err.code !== "http" || err.status !== 403) return false;
  const status = (err.body as { status?: unknown } | null | undefined)?.status;
  return ["new_seller", "insufficient", "blocked"].includes(String(status)) || /\bCOD\b[^.]*\bnot available\b/i.test(err.message);
}
/** ADR-0013 section 4, last row: the courier's COD is switched off for the store (only the seller turns it on again) and every owner is told. */
async function refuseCourierCod(db: Db, s: ShipmentView): Promise<void> {
  await withStore(db, s.storeId, async (tx) => {
    await tx.update(storeCourierRule).set({ codEnabled: false, codRefusedAt: new Date(), updatedBy: PROVIDER_ACTOR, updatedAt: new Date() }).where(and(eq(storeCourierRule.storeId, s.storeId), eq(storeCourierRule.courierCode, s.courierCode)));
    await tx.insert(auditLog).values({ storeId: s.storeId, actorUserId: PROVIDER_ACTOR, action: "shipping.courier_cod.refused", subjectKind: "store_courier_rule", subjectId: s.courierCode, accessLevel: "write", outcome: "allowed", reason: `order=${s.orderId}` });
    const owners = await tx.select({ email: user.email }).from(membership).innerJoin(user, eq(user.id, membership.userId)).where(and(eq(membership.storeId, s.storeId), eq(membership.role, "owner")));
    for (const to of new Set(owners.map((o) => o.email))) {
      await dbMailer(tx).send({ to, subject: `COD kurir ${s.courierCode} dimatikan untuk tokomu`, text: `Penyedia menolak COD untuk akun kurir tokomu pada layanan ${s.courierCode} (pesanan #${s.orderId}). COD layanan ini sudah dimatikan di pengaturan pengiriman toko agar pembeli tidak lagi memilihnya; kamu dapat menyalakannya lagi kapan saja di Seller Admin, Pengiriman.` });
    }
  });
}

export const WRITE_DISABLED_MESSAGE = "Booking Bukalaris Kirim dinonaktifkan di server ini (perlu persetujuan pemilik).";
export const UNPAID_MESSAGE = "Saldo akun Bukalaris Kirim tidak cukup: order dibuat sebagai unpaid tanpa resi. Tambah saldo, lalu klik Coba lagi.";
export const UNCERTAIN_MESSAGE = "Hasil booking tidak pasti (Bukalaris Kirim tidak menjawab). Hubungi Bukalaris sebelum mencoba lagi agar tidak terbit dua order.";
/** T-105: the same outcome on the store's own account, where the seller can check the account and release or link. */
export const OWN_UNCERTAIN_MESSAGE = "Hasil booking tidak pasti: penyedia tidak menjawab dengan jelas, jadi order mungkin sudah terbit. Periksa daftar order di akun kurir, lalu lepaskan booking ini bila tidak ada order, atau tautkan order yang terbit. Booking ulang dikunci sampai itu dilakukan agar tidak terbit dua order.";
export const PAY_UNCERTAIN_MESSAGE = "Pembayaran order kurir belum pasti terkirim. Periksa saldo dan status order di akun kurir; resi diambil otomatis bila sudah dibayar, atau klik Coba lagi bila order masih belum dibayar (tidak menerbitkan order kedua).";
export const LINKED_MESSAGE = "Order dari akun kurir ditautkan; resi dan status diambil dari akun kurir toko sebelum pesanan dikirim.";
/** A platform booking whose outcome is not known: the seller cannot look into that account, Bukalaris can. */
export const ASK_FIRST_MESSAGE = "Hasil booking sebelumnya belum diketahui; kurir mungkin sudah menerima order untuk paket ini. Tanyakan dulu ke Bukalaris, jangan membooking ulang sebelum ada kepastian.";
export const UNKNOWN_BLOCK_MESSAGE = "Booking sebelumnya berhasil-tidaknya belum pasti. Periksa akun kurir, lalu lepaskan atau tautkan booking itu sebelum membooking lagi.";
export const CANCEL_SENT_MESSAGE = "Pembatalan sedang dikirim ke akun kurir toko. Booking baru dikunci sampai hasilnya pasti.";
export const CANCEL_UNKNOWN_MESSAGE = "Akun kurir belum memberi jawaban pasti tentang pembatalan ini. Statusnya dibaca ulang otomatis; booking baru dikunci sampai hasilnya pasti.";
export const CANCEL_PENDING_MESSAGE = "Pembatalan booking ini belum pasti. Booking baru dikunci sampai akun kurir memberi hasilnya; klik Perbarui status untuk membacanya sekarang.";
export const CANCEL_NOT_DONE_MESSAGE = "Pembatalan tadi tidak berjalan: paketnya masih ada di akun kurir. Batalkan lagi bila masih perlu.";
export const CANCEL_REFUSED_MESSAGE = "Akun kurir menolak pembatalan, jadi booking ini tetap berjalan.";
export const CANCEL_KEY_CHANGED_MESSAGE = "Order ini tidak ada di akun kurir yang sekarang terhubung, tetapi kunci toko pernah disimpan ulang sejak paket ini dibooking. Periksa akun kurir tempat order ini dibuat: lepaskan booking bila ordernya sudah tidak ada di sana, atau tautkan bila masih ada.";
export const RELEASED_BY_PROVIDER_MESSAGE = "Paket ini dibatalkan di akun kurir toko, jadi booking-nya dilepas: pesanan kembali ke Diproses dan bisa dibooking lagi.";
/** The seller had already shipped the order with a waybill of their own: only the booking ended. */
export const CANCELLED_OWN_WAYBILL_MESSAGE = "Booking sudah dibatalkan di akun kurir. Pesanan tetap dikirim dengan resi yang kamu isi sendiri.";
export const RELEASED_MESSAGE = "Booking dilepas penjual setelah memeriksa akun kurir: tidak ada order yang terbit. Booking boleh diulang.";
export const COD_REFUSED_MESSAGE = "Penyedia menolak COD untuk akunmu pada kurir ini. COD kurir ini sudah dimatikan di pengaturan pengiriman toko; hanya kamu yang bisa menyalakannya lagi. Kirim pesanan ini dengan resi manual atau hubungi pembeli.";
export const NO_PICKUP_MESSAGE = "Alamat pickup toko belum terdaftar di akun kurir toko. Simpan alamat pickup di halaman Pengiriman, lalu coba lagi.";
export const PLATFORM_BOOKING_CLOSED_MESSAGE = "Pesanan ini dibayar ke akun milik toko, jadi tidak dibooking lewat akun Bukalaris. Hubungkan akun kurir toko di Akun & rekening, atau kirim dengan resimu sendiri.";
export const REFUSED_MESSAGE = "Penyedia kurir menolak booking ini, jadi tidak ada order yang terbit.";
/** Documented for 403 `Not allowed`: an unknown or inactive key, a key without the `Create order` permission, or a server address that is not allowed. */
const KEY_REFUSED_CAUSE = "Biasanya karena kunci sudah tidak aktif, kunci belum punya izin Create order, atau alamat IP server Bukalaris belum diizinkan di akun kurir. Pemilik toko perlu memeriksanya di akun kurir dan di halaman Akun & rekening";
export const KEY_REFUSED_MESSAGE = `Akun kurir menolak kunci toko ini, jadi tidak ada order yang terbit. ${KEY_REFUSED_CAUSE}, lalu booking boleh diulang.`;
export const PAY_KEY_REFUSED_MESSAGE = `Akun kurir menolak kunci toko ini, jadi order yang sudah ada di sana belum dibayar. ${KEY_REFUSED_CAUSE}, lalu klik Coba lagi (tidak menerbitkan order kedua).`;
export const ACCOUNT_BUSY_MESSAGE = "Akun kurir masih memproses order lain, jadi tidak ada order yang terbit untuk pesanan ini.";
export const PAY_BUSY_MESSAGE = "Akun kurir masih memproses order lain, jadi pembayaran order ini belum dikirim.";
export const PAY_REFUSED_MESSAGE = "Penyedia kurir menolak pembayaran order ini. Order yang belum dibayar tetap ada di akun kurir; tambah saldo bila perlu, lalu klik Coba lagi (tidak menerbitkan order kedua).";
export const PICKUP_TIME_MISSING_MESSAGE = "Pilih hari, jam, dan kendaraan jemput.";
export const PICKUP_TIME_REFUSED_MESSAGE = "Akun kurir toko menolak jadwal jemput ini, jadi tidak ada order yang terbit. Pilih hari atau jam lain, lalu klik Coba lagi.";
export const PICKUP_TIME_WAIT_MESSAGE = "Jadwal jemput belum bisa dibuat di akun kurir toko, jadi belum ada order yang terbit.";
/** The hand-over is the part of a refused booking the seller can change here. */
export const PICKUP_SLOT_NOTE = "Bila alasannya jadwal jemput, pilih hari atau jam lain, lalu klik Coba lagi.";
export const PICKUP_PIN_NOTE = "Kurir ini hanya menjemput bila titik peta alamat pickup sudah diisi di akun kurir toko.";
export const DROP_OFF_NOTE = "Antar sendiri untuk kurir ini hanya diterima bila sudah diaktifkan untuk akun kurir toko. Bila itu alasannya, minta aktivasi ke penyedia atau pilih dijemput kurir, lalu klik Coba lagi.";
const handOverNote = (s: ShipmentView): string =>
  s.pickupType === "drop_off" ? (dropOffSupport(s.courierCode) === "account" ? `${DROP_OFF_NOTE} ` : "") : `${pickupNeedsPin(s.courierCode) ? `${PICKUP_PIN_NOTE} ` : ""}${PICKUP_SLOT_NOTE} `;
export const PAY_DOUBT_MESSAGE = "Pembayaran order kurir mungkin sudah masuk, tetapi belum pasti. Status dan resinya dibaca ulang otomatis; hubungi Bukalaris bila resi tidak juga terbit.";
export const ORDER_GONE_MESSAGE = "Order yang belum dibayar tidak ditemukan di akun kurir toko: sudah dihapus di sana, atau kunci toko sekarang milik akun lain. Periksa dulu akun kurir tempat order ini dibuat, supaya paketnya tidak terbit dua kali.";
export const COURIER_REFUSED_MESSAGE = "Kurir menolak order ini, jadi belum ada resi dan tidak ada biaya.";
export const CLOSED_DESTINATION_MESSAGE = "Kurir ini tidak melayani alamat tujuan pesanan ini, jadi tidak ada order yang terbit. Kirim paketnya dengan kurir lain, lalu isi resinya di pesanan ini.";
/** The advice after a refusal is one the seller can follow: of an order only the recipient can be changed in Bukalaris (`correctRecipient`). */
export const REFUSED_NEXT_STEP = "Bila nama, nomor HP, atau alamatnya yang salah, ubah data penerima di pesanan ini, lalu klik Coba lagi. Selain itu, kirim paketnya dengan kurir pilihanmu, lalu isi resinya di pesanan ini.";
export const OWN_REFUSED_NEXT_STEP = "Bila nama, nomor HP, atau alamatnya yang salah, ubah data penerima di pesanan ini, lalu klik Coba lagi. Bila data lain yang salah, buat order di akun kurir dengan data yang benar, lalu isi resinya di pesanan ini.";
export const REBOOK_CLOSED_MESSAGE = "Potongan ongkir pesanan ini sudah dikembalikan ke saldo toko, dan pesanan ini tidak bisa dibooking lagi di sini. Kirim dengan resi manual, atau hubungi Bukalaris.";
export const COD_COURIER_MESSAGE = "Layanan kurir ini tidak masuk daftar COD Bukalaris Kirim (COD hanya untuk layanan dengan retur gratis). Pilih kurir lain atau bayar transfer.";
export const RESERVE_MESSAGES = {
  insufficient_balance: "Saldo tersedia toko tidak cukup menutup selisih ongkir kurir. Booking dibatalkan sebelum dikirim ke kurir; tunggu dana pesanan lain cair, lalu coba lagi.",
  reservation_reversed: "Pemesanan kurir untuk pesanan ini sudah pernah ditolak dan potongannya dikembalikan; booking ulang belum didukung. Hubungi Bukalaris.",
  not_bookable: "Pesanan tidak bisa dibooking dalam status ini.",
  cod_amount_mismatch: "Nilai COD yang dikirim berbeda dari total pesanan (cod_amount_mismatch). Booking dibatalkan sebelum ke kurir.",
  quote_unavailable: "Kurir tidak lagi melayani rute ini; booking dibatalkan sebelum ke penyedia.",
} as const;
/** What the provider answered, for whoever helps the seller: its code where it sends one (the sentence beside a code is English, written for programmers). */
const answerNote = (err: unknown, text: string): string => {
  const code = err instanceof MengantarError ? err.providerCode : undefined;
  return code && /^[A-Z][A-Z0-9_]{2,60}$/.test(code) ? `kode ${code}` : text;
};
/**
 * What a booking error means for the seller. Only a proven refusal says that no order exists; an unknown outcome never reads as safe to retry.
 * `closed`: the refusal returns the reserved debit of a platform booking, which ends booking for this order.
 */
function bookingErrorMessage(err: unknown, own: boolean, s: ShipmentView, closed: boolean): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof MengantarError && err.code === "write_disabled") return WRITE_DISABLED_MESSAGE;
  const pay = s.providerOrderId !== null; // paying an unpaid order that exists at the provider: "no order was made" would be false here
  const outcome = bookingOutcome(err);
  if (outcome === "unknown") return `${pay ? (own ? PAY_UNCERTAIN_MESSAGE : PAY_DOUBT_MESSAGE) : own ? OWN_UNCERTAIN_MESSAGE : UNCERTAIN_MESSAGE} (${answerNote(err, sanitizeError(err))})`;
  if (!(err instanceof MengantarError) || (err.code !== "http" && err.code !== "provider")) return sanitizeError(err);
  if (outcome === "retry") return `${pay ? PAY_BUSY_MESSAGE : ACCOUNT_BUSY_MESSAGE} ${closed ? REBOOK_CLOSED_MESSAGE : `Tunggu beberapa menit, lalu coba lagi. (${answerNote(err, scrubProviderText(err.message))})`}`;
  if (own && (err.status === 401 || err.status === 403)) return pay ? PAY_KEY_REFUSED_MESSAGE : KEY_REFUSED_MESSAGE;
  if (pay && err.providerCode === "INSUFFICIENT_BALANCE") return UNPAID_MESSAGE;
  if (pay && err.providerCode === "NO_UNPAID_ORDERS") return PAY_NOTHING_DUE_MESSAGE;
  const destination = closedDestination(err);
  const reason = scrubProviderText(destination ?? sanitizeError(err).replace(/^MengantarError: (Mengantar: )?/, ""), REASON_MAX);
  const said = !reason || /^HTTP \d+$/.test(reason) ? `Penyedia tidak menyebut alasannya${reason && ` (${reason})`}.` : `Alasan dari penyedia: "${reason}".`;
  if (pay) return `${PAY_REFUSED_MESSAGE} ${said}`;
  if (destination !== null) return `${CLOSED_DESTINATION_MESSAGE} ${said}${closed ? ` ${REBOOK_CLOSED_MESSAGE}` : ""}`;
  const refused = `${err.meta.refusedOrderId ? COURIER_REFUSED_MESSAGE : REFUSED_MESSAGE} ${said}`;
  if (closed) return `${refused} ${REBOOK_CLOSED_MESSAGE}`;
  if (!own) return `${refused} ${REFUSED_NEXT_STEP}`;
  // The refused order stands in the seller's account: sent again there it ships from there, so it must be gone before a new booking from here.
  if (err.meta.refusedOrderId) return `${refused} Order ${err.meta.refusedOrderId} tercatat gagal di akun kurir toko: perbaiki dan kirim ulang di sana, lalu isi resinya di pesanan ini; atau hapus order itu di sana, baru klik Coba lagi.`;
  return `${refused} ${handOverNote(s)}${OWN_REFUSED_NEXT_STEP}`;
}
/** A refusal may name several problems of one order. */
const REASON_MAX = 300;

async function bookingInput(db: Db, storeId: number, orderId: number, s: ShipmentView): Promise<(BookingInput & { status: OrderStatus; paymentMethod: string }) | null> {
  const [o] = await db
    .select({ status: order.status, paymentMethod: order.paymentMethod, hasPhysical: order.hasPhysical, buyerName: order.buyerName, buyerPhone: order.buyerPhone, shippingAddress: order.shippingAddress, subtotal: order.subtotal, total: order.total, shippingAccountId: order.shippingAccountId, shippingAccountKind: order.shippingAccountKind })
    .from(order)
    .where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o || !o.hasPhysical || !o.shippingAddress || !o.shippingAccountId || !o.shippingAccountKind) return null;
  const lines = await db.select({ title: orderLine.productTitle, quantity: orderLine.quantity }).from(orderLine).where(and(eq(orderLine.storeId, storeId), eq(orderLine.orderId, orderId), eq(orderLine.productKind, "physical")));
  return {
    orderId,
    storeId,
    shippingAccountId: o.shippingAccountId,
    shippingAccountKind: o.shippingAccountKind,
    status: o.status,
    paymentMethod: o.paymentMethod,
    courierCode: s.courierCode,
    destinationAreaId: s.destinationAreaId,
    weightKg: s.weightKg,
    codAmount: s.codAmount,
    goodsValue: o.subtotal,
    quantity: lines.reduce((n, l) => n + l.quantity, 0) || 1,
    parcelContent: lines.map((l) => l.title).join(", ").slice(0, 200) || `Pesanan #${orderId}`,
    buyerName: o.buyerName,
    buyerPhone: o.buyerPhone,
    shippingAddress: o.shippingAddress,
  };
}

/** `placed` → `processing` → `shipped` with the provider resi; an order already shipped by hand keeps its own resi. */
async function shipOrder(tx: Executor, storeId: number, orderId: number, resi: string, actorUserId: string): Promise<void> {
  const [o] = await tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId)));
  if (!o) return;
  let status = o.status;
  if (status === "placed") status = await applyTransition(tx, storeId, orderId, "process", null, actorUserId);
  if (status === "processing") await applyTransition(tx, storeId, orderId, "ship", resi, actorUserId);
}

/** T-115 (ADR-0013 decision 42): one observed Mengantar status category of a parcel (append-only), with its mapped state or none; T-147 (D-71): a documented category only. */
async function recordStatusEvent(tx: Executor, s: { id: number; storeId: number }, providerOrderId: string, category: string, source: "booking" | "read", providerChangedAt: Date | null): Promise<void> {
  const raw = storableCategory(category); // review major 2, T-147: a documented category (trimmed), anything else never (the redaction marker instead)
  if (!raw) return;
  await tx.insert(shipmentStatusEvent).values({ storeId: s.storeId, shipmentId: s.id, providerOrderId, category: raw, parcelState: parcelStateOf(raw), source, providerChangedAt });
}
/**
 * The provider status a redacted order keeps (T-147): a documented category, trimmed so that the redaction's SQL (which trims spaces only) keeps it
 * as well, or the redaction marker for anything else.
 */
const scrubProviderStatus = (status: string | null): string | null => (status === null ? null : isKnownCategory(status) ? status.trim() : REDACTED);
/**
 * T-142 (T-141 review finding 3): a booking write that may carry provider text (its status, an error) takes the order first, the row every redaction
 * locks, and learns whether the order is already redacted, as `applyTracking` does. A redaction then either committed first (the caller keeps no provider
 * text) or waits for this commit (its shipment scrub then finds the text). A share lock is enough: every other transaction that locks the order and
 * then the shipment takes the order FOR UPDATE (`applyTracking`, the redaction), so it waits here before it holds the shipment. `recordBooking`
 * upgrades it in `shipOrder`; that is safe because two booking writes of one shipment never run at once: the move to `booking` lets one
 * worker per attempt call the provider (T-144 review finding 3), and the writes of a pay never ship the order.
 */
async function bookingGuard(tx: Executor, s: ShipmentView, lock: "share" | "update" = "share"): Promise<{ own: boolean; redacted: boolean }> {
  const [o] = await tx.select({ kind: order.shippingAccountKind }).from(order).where(and(eq(order.storeId, s.storeId), eq(order.id, s.orderId))).for(lock);
  const [r] = await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, s.storeId), eq(orderRedaction.orderId, s.orderId)));
  return { own: o?.kind === "seller_owned", redacted: r !== undefined };
}
/**
 * T-144 (T-142 review): a booking write after the provider call applies only while the shipment is where this attempt left it (`booking`
 * for a new order, `queued` for the pay of an unpaid one) and the attempt is still the current one. Otherwise something else moved it on
 * while the call was open (a tracking read that found the resi, ADR-0013 decision 43; the seller), and that state stands: the write is
 * skipped and the caller ends the job without its follow-ups. Locks: the order (`bookingGuard`), then the shipment, as every writer of both
 * rows takes them.
 *
 * T-144 review finding 2: a `definite` answer to a new order (a courier order, or a refusal that proves none was made) also replaces the
 * block a second worker wrote after a lost lease (`unknown` or `failed`, which hold no courier order), or the seller's release of it. The
 * courier's answer is what happened: ADR-0006 decision 7 keeps a returned order, so it is never booked a second time, and a refusal returns
 * the reserved debit. An answer that proves nothing (a retry, an uncertain write) leaves the block.
 */
async function bookingWrite(
  db: Db,
  s: ShipmentView,
  attempt: number,
  definite: boolean,
  write: (tx: Executor, g: { own: boolean; redacted: boolean }) => Promise<void>,
): Promise<boolean> {
  return withStore(db, s.storeId, async (tx) => {
    const g = await bookingGuard(tx, s);
    const [cur] = await tx.select({ status: shipment.status, attempt: shipment.bookingAttempts }).from(shipment).where(eq(shipment.id, s.id)).for("update");
    if (!cur || cur.attempt !== attempt) return false;
    const blocked = definite && !s.providerOrderId && (cur.status === "unknown" || cur.status === "failed");
    if (cur.status !== (s.providerOrderId ? "queued" : "booking") && !blocked) return false;
    await write(tx, g);
    return true;
  });
}
/**
 * T-142: a booking error after the provider call, kept as the redaction keeps any error of a redacted order: `[dihapus]`. False when skipped (T-144).
 * `refusedOrderId`: the order the courier refused stands in the account, so it is recorded as one Bukalaris made (never a foreign parcel).
 * `readAt`: the payment may have gone through, so a tracking read finds out.
 */
const setBookingError = (db: Db, s: ShipmentView, attempt: number, definite: boolean, patch: Partial<typeof shipment.$inferInsert> & { lastError: string }, then: { refusedOrderId?: string | undefined; readAt?: Date | undefined } = {}) =>
  bookingWrite(db, s, attempt, definite, async (tx, { redacted }) => {
    await setShipment(tx, s.id, redacted ? { ...patch, lastError: REDACTED } : patch);
    await queueShipmentAlert(tx, s, patch);
    if (then.refusedOrderId) await recordStatusEvent(tx, s, then.refusedOrderId, "error", "booking", null);
    if (then.readAt) await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: `track:${s.orderId}:pay:${attempt}`, payload: { orderId: s.orderId, poll: 0 }, runAt: then.readAt });
  });
/** T-115 (decision 45): Mengantar's documented per-parcel figures of a store on its own account, merged over what was read before. */
const figuresPatch = (own: boolean, current: ProviderFigures, read: ProviderFigures | undefined, now: Date) =>
  own && read && Object.keys(read).length > 0 ? { providerFigures: { ...current, ...read }, providerFiguresAt: now } : {};
/** A read that follows a booking or a payment whose resi is still missing: time for the provider to finish it. */
const SOON_MS = 60_000;
/** The job of automatic poll `poll`. A parcel booked again after a cancelled one polls under keys of its own: the first round's keys are used up. */
const trackKey = (orderId: number, attempt: number, poll: number) => `track:${orderId}:${attempt > 0 ? `b${attempt}:` : ""}${poll}`;
/** An ISO instant from the provider, or null. */
const instant = (v: string | null | undefined) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : new Date(t);
};

/**
 * Store a booking result: resi → `booked` + order shipped + first poll scheduled; no resi → `awaiting_balance`: the balance was short, or the
 * order is paid and its resi is still to be read. Skipped when the shipment moved on (T-144).
 */
async function recordBooking(db: Db, s: ShipmentView, attempt: number, r: BookingResult): Promise<void> {
  await bookingWrite(db, s, attempt, true, async (tx, { own, redacted }) => {
    // A status event keeps a documented category only (`storableCategory`); the shipment keeps the provider's text unless the order is redacted.
    const providerStatus = redacted ? scrubProviderStatus(r.providerStatus) : r.providerStatus;
    if (r.providerStatus) await recordStatusEvent(tx, s, r.providerOrderId, r.providerStatus, "booking", null);
    const figures = figuresPatch(own, {}, r.figures, new Date());
    if (!r.trackingNumber) {
      await setShipment(tx, s.id, { status: "awaiting_balance", providerOrderId: r.providerOrderId, providerBatchId: r.providerBatchId, providerStatus, paid: r.paid, lastError: r.paid ? RESI_PENDING_MESSAGE : UNPAID_MESSAGE, lastTrackedAt: new Date(), ...figures });
      await queueShipmentAlert(tx, s, { status: "awaiting_balance", lastError: r.paid ? RESI_PENDING_MESSAGE : UNPAID_MESSAGE });
      if (r.paid) await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: trackKey(s.orderId, attempt, 0), payload: { orderId: s.orderId, poll: 0 }, runAt: new Date(Date.now() + SOON_MS) });
      return;
    }
    const mapped = mapProviderStatus(r.providerStatus)?.status;
    await setShipment(tx, s.id, {
      status: mapped === "in_transit" ? "in_transit" : "booked",
      providerOrderId: r.providerOrderId,
      providerBatchId: r.providerBatchId,
      trackingNumber: r.trackingNumber,
      providerStatus,
      paid: true,
      bookedAt: s.bookedAt ?? new Date(),
      lastTrackedAt: new Date(),
      lastError: null,
      ...figures,
    });
    await shipOrder(tx, s.storeId, s.orderId, r.trackingNumber, s.requestedBy);
    await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: trackKey(s.orderId, attempt, 0), payload: { orderId: s.orderId, poll: 0 }, runAt: new Date(Date.now() + trackDelayMs(0)) });
  });
}

/**
 * Steps 1 and 2 of the booking reconciliation (ADR-0006 decision 7): a live re-quote outside any lock, then one transaction that records the
 * append-once cost and reserves the seller's debit. Returns the seller-facing failure when the provider must NOT be called, or null.
 * A provider outage while re-quoting throws (nothing was reserved), so the outbox retries the read.
 */
async function reserveBooking(db: Db, s: ShipmentView, input: BookingInput & { paymentMethod: string }): Promise<string | null> {
  const cod = input.paymentMethod === "cod";
  const kind = input.shippingAccountKind;
  if (kind === undefined || kind === "seller_owned") return null; // the platform reserves nothing for a store on its own account (ADR-0013 C-P7)
  let requote;
  try {
    requote = await requoteOrder({ originAreaId: s.originAreaId, destinationAreaId: s.destinationAreaId, weightKg: s.weightKg, courierCode: s.courierCode, cod, payableIdr: input.codAmount, shippingAccountId: input.shippingAccountId!, shippingAccountKind: kind });
  } catch (err) {
    if (err instanceof DomainError) return RESERVE_MESSAGES.quote_unavailable;
    throw err;
  }
  const r = await reserveShippingCost(db, { storeId: s.storeId, orderId: s.orderId, requote, codAmountSentIdr: cod ? s.codAmount : null });
  return r.outcome === "refused" ? RESERVE_MESSAGES[r.reason] : null;
}

registerHandler(SHIPMENT_BOOK, async ({ db }, j) => {
  const { orderId, attempt } = bookPayload.parse(j.payload);
  const s = await loadShipment(db, j.storeId, orderId);
  if (!s || attempt !== s.bookingAttempts) return; // superseded attempt (stale job): never acts
  if (s.status === "booking") {
    // A worker died between the provider call and the write: the provider may hold an order. Never book again blindly. On the store's own
    // account (ADR-0013 decision 30) the shipment is blocked as an unknown outcome until the seller releases it or links the order; a platform
    // account keeps the T-39 rule (failed, the seller asks Bukalaris before retrying), since the seller cannot inspect that account (review M1).
    // T-144 review finding 4: only while the shipment is still in this attempt's `booking`; an answer recorded since this run read it stands.
    const [o] = await db.select({ kind: order.shippingAccountKind }).from(order).where(and(eq(order.storeId, s.storeId), eq(order.id, s.orderId)));
    await setShipmentIf(
      db,
      s,
      attempt,
      o?.kind === "seller_owned"
        ? { status: "unknown", lastError: `Booking terputus sebelum hasilnya tersimpan. ${OWN_UNCERTAIN_MESSAGE}` }
        : { status: "failed", lastError: "Booking terputus sebelum hasil tersimpan; hubungi Bukalaris sebelum mencoba lagi." },
    );
    return;
  }
  if (s.status !== "queued") return; // already handled (re-run after a lost lease)
  // T-144 review: every write before the provider call applies only while the shipment is still queued for this attempt (`setShipmentIf`).
  const input = await bookingInput(db, j.storeId, orderId, s);
  if (!input) return;
  if (!BOOKABLE.includes(input.status)) {
    await setShipmentIf(db, s, attempt, { status: s.providerOrderId ? "awaiting_balance" : "failed", lastError: `Pesanan berstatus "${ORDER_STATUS_LABEL[input.status]}" saat booking dijalankan; tidak dibooking.` });
    return;
  }
  // T-105: the Q-17 gate and the free-return COD list guard platform-held money only; a store on its own account collects its own COD.
  const own = input.shippingAccountKind === "seller_owned";
  if (!own && input.paymentMethod === "cod" && !codBookingAllowed()) {
    await setShipmentIf(db, s, attempt, { status: s.providerOrderId ? "awaiting_balance" : "failed", lastError: COD_BOOKING_MESSAGE });
    return;
  }
  if (!own && input.paymentMethod === "cod" && !(await codAllowedCouriers(db)).has(s.courierCode.toLowerCase())) {
    await setShipmentIf(db, s, attempt, { status: s.providerOrderId ? "awaiting_balance" : "failed", lastError: COD_COURIER_MESSAGE });
    return;
  }
  let account: ShippingAccountView;
  let adapter: BookingAdapter;
  try {
    account = await orderShippingAccount(db, s.storeId, orderId);
    const chosen = await accountBookingAdapter(db, account);
    adapter = chosen.adapter;
    if (own && !chosen.pickupAddressId) {
      await setShipmentIf(db, s, attempt, { status: s.providerOrderId ? "awaiting_balance" : "failed", lastError: NO_PICKUP_MESSAGE });
      return;
    }
  } catch (err) {
    if (!(err instanceof DomainError) || !["awaiting_account", "provider_unavailable", "provider_off"].includes(err.code)) throw err;
    await setShipmentIf(db, s, attempt, { status: "awaiting_account", lastError: err.message });
    return;
  }
  if (!s.providerOrderId && !own) {
    // ADR-0006 decision 7: live re-quote outside any lock, then ONE transaction reserves the cost and the seller's debit, and refuses before the provider
    // call when it cannot be covered. The provider is called only after this commits. A store on its own account pays its courier itself (ADR-0013 C-P7).
    const failure = await reserveBooking(db, s, input);
    if (failure) {
      await setShipmentIf(db, s, attempt, { status: "failed", lastError: failure });
      return;
    }
  }

  // T-162: a scheduled pickup needs the id of a pickup time at the provider. It is found or added before this attempt claims the booking, so
  // nothing in this step can leave an unknown outcome: a time that has come too close is refused, an unanswered call is repeated.
  let pickupTimeId: string | undefined;
  if (own && !s.providerOrderId && s.pickupType === "scheduled_pickup") {
    const at = s.pickupAt;
    const refusal = at && s.pickupVolume ? pickupRefusal(s.courierCode, at) ?? pickupRefusal(s.courierCode, at, new Date(), await openWindows(db, account, s)) : PICKUP_TIME_MISSING_MESSAGE;
    if (!at || refusal) {
      await setShipmentIf(db, s, attempt, { status: "failed", lastError: `Belum dibooking, jadi tidak ada order yang terbit. ${refusal?.replace(/\.$/, "")}, lalu klik Coba lagi.` });
      return;
    }
    try {
      pickupTimeId = await withShippingDispatch(db, account, () => adapter.pickupTime(at));
    } catch (err) {
      if (!(err instanceof MengantarError)) throw err;
      // The provider's words are not stored here: this write does not pass the redaction check of a booking answer (`setBookingError`).
      if (writeOutcome(err) !== "refused" && j.attempts < MAX_ATTEMPTS) {
        if (!(await setShipmentIf(db, s, attempt, { lastError: `${PICKUP_TIME_WAIT_MESSAGE} Dicoba lagi otomatis.` }))) return;
        throw Object.assign(new Error(`Pickup time deferred: ${err.code}${err.status ? `, HTTP ${err.status}` : ""}, nothing booked; retried with backoff.`), { retryAfterMs: err.meta.retryAfterMs });
      }
      const lastError =
        err.code === "write_disabled" ? WRITE_DISABLED_MESSAGE
        : writeOutcome(err) !== "refused" ? `${PICKUP_TIME_WAIT_MESSAGE} Tunggu beberapa menit, lalu klik Coba lagi.`
        : err.status === 401 || err.status === 403 ? KEY_REFUSED_MESSAGE
        : err.status === 404 ? NO_PICKUP_MESSAGE
        : PICKUP_TIME_REFUSED_MESSAGE;
      await setShipmentIf(db, s, attempt, { status: "failed", lastError });
      return;
    }
  }

  // account and adapter above are derived from the order snapshot, not current store routing.
  const fallback: ShipmentStatus = s.providerOrderId ? "awaiting_balance" : "failed";
  const request: BookingInput = { ...input, pickupType: own ? s.pickupType : undefined, ...(pickupTimeId && s.pickupVolume && { pickupTimeId, pickupVolume: s.pickupVolume }), idempotencyKey: `bk-${s.storeId}-${orderId}-${attempt}` };
  // T-144 review finding 1: the move to `booking` claims this attempt's provider call. A second worker that took the job after a lost lease may
  // have claimed it while this run re-quoted; this run then stops here, before the provider call and before any write.
  if (!s.providerOrderId && !(await setShipmentIf(db, s, attempt, { status: "booking" }))) return;
  let result: BookingResult | null = null;
  try {
    if (!s.providerOrderId) {
      // A courier that numbers its waybills per account gets a pause after an unknown outcome: the provider may still be working on that order.
      result = await withShippingDispatch(db, account, () => adapter.createOrder(request), (err) => numberedPerAccount(s.courierCode) && bookingOutcome(err) === "unknown");
    } else {
      // Unpaid order from an earlier attempt (seller topped up and retried): pay the batch.
      const paid = { providerOrderId: s.providerOrderId, attempt };
      await withShippingDispatch(db, account, () => adapter.payUnpaid(s.providerBatchId ?? paid.providerOrderId, s.courierCode, paid));
    }
  } catch (err) {
    const pay = s.providerOrderId !== null;
    const outcome = bookingOutcome(err);
    const { providerCode, meta } = err instanceof MengantarError ? err : { providerCode: undefined, meta: {} };
    // Nothing was created (the provider, or the account's dispatch lease, was busy): the outbox sends the same request again with backoff.
    const retry = outcome === "retry" && j.attempts < MAX_ATTEMPTS;
    // T-144 review finding 2: an answer that proves nothing was created (not a retry, not an unknown outcome) is definite.
    const definite = !retry && outcome !== "unknown";
    const codRefused = outcome === "refused" && own && input.paymentMethod === "cod" && isCodRefusal(err);
    // A definite rejection of a platform booking returns the reserved debit below, and that ends booking for this order.
    const closed = definite && !pay && !own && (await hasShippingDebit(db, s.storeId, orderId));
    // The batch of the unpaid order is not in the account of this key: deleted there, or the store's key now belongs to another account, where the
    // order may still stand and be paid. Only the seller can tell, so the shipment is blocked like any unknown outcome until they release it.
    const gone = pay && own && s.providerBatchId !== null && providerCode === "BATCH_NOT_FOUND";
    // ADR-0013 decision 30: on the store's own account the provider may have created the order; blocked until the seller releases or links it.
    // Confirmation review 3: an uncertain pay-unpaid stays `awaiting_balance` (retrying it cannot create a second order) and is read back.
    const patch = retry
      ? { status: "queued" as const, lastError: `${pay ? PAY_BUSY_MESSAGE : ACCOUNT_BUSY_MESSAGE} Dicoba lagi otomatis. (${answerNote(err, scrubProviderText((err as Error).message))})` }
      : gone
        ? { status: "unknown" as const, providerOrderId: null, providerBatchId: null, lastError: `${ORDER_GONE_MESSAGE} ID order: ${s.providerOrderId}.` }
        : { status: outcome === "unknown" && own && !pay ? ("unknown" as const) : fallback, lastError: codRefused ? COD_REFUSED_MESSAGE : bookingErrorMessage(err, own, s, closed) };
    const readAt = !pay || retry ? undefined : providerCode === "NO_UNPAID_ORDERS" ? new Date() : outcome === "unknown" ? new Date(Date.now() + SOON_MS) : undefined;
    // T-142 review finding 1: the one write of a booking error, so every outcome passes the redaction check.
    const written = await setBookingError(db, s, attempt, definite, patch, { refusedOrderId: meta.refusedOrderId, readAt });
    // T-144: a shipment that moved on keeps its state, and this error's follow-ups (the retry, the COD refusal, the debit's return) go with the write.
    if (!written) return;
    // T-142 review finding 3: the job keeps the status only. The courier's text stays on the shipment row, where a redaction finds it; the job's
    // `last_error`, the worker's log line and the Owner console's job list would keep it past a redaction.
    if (retry) throw Object.assign(new Error(`Booking deferred: HTTP ${(err as MengantarError).status}, nothing created; retried with backoff.`), { retryAfterMs: meta.retryAfterMs });
    if (codRefused) await refuseCourierCod(db, s);
    // A definite rejection created nothing, so the reserved debit is returned; an unknown outcome keeps it until the outcome is proven (T-48 kinds).
    if (closed) await reverseShippingReservation(db, s.storeId, orderId);
    return;
  }
  if (!result) {
    // Paid: read the resi back through a tracking poll (a read; retried by the outbox on its own,
    // so a failed read never repeats the payment). `applyTracking` ships the order once the resi appears.
    // T-144: unless a tracking read already found it while the pay call was open; that read keeps its own poll chain.
    await bookingWrite(db, s, attempt, true, async (tx) => {
      await setShipment(tx, s.id, { status: "awaiting_balance", lastError: PAID_WAITING_MESSAGE });
      await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: `track:${orderId}:pay:${attempt}`, payload: { orderId, poll: 0 } });
    });
    return;
  }
  await recordBooking(db, s, attempt, result);
});


/**
 * Apply one tracking read: the SINGLE writer of parcel state (ADR-0013 decision 43; a webhook only enqueues this read). History, provider
 * status, state mapping through the one table of decision 42 (an unknown category keeps the state), late resi, and the order effects of
 * decision 44. T-115: the shipment row is re-read under lock, so two racing reads (a webhook-triggered one and the sweep) cannot move a parcel
 * back: a terminal parcel never moves again, a parcel booked again in the meantime ignores the old answer, and an answer whose
 * `lastStatusChange` is older than the state already applied changes nothing but the read time.
 */
async function applyTracking(db: Db, s0: ShipmentView, t: TrackingResult, nextPoll: number | undefined): Promise<void> {
  await withStore(db, s0.storeId, async (tx) => {
    const now = new Date();
    // T-47: an order redacted with an override may still be polled; its provider text stays stripped (timestamps and status codes are kept).
    // Wave 5 review: take the order row first (the same row `redactOrders` locks FOR UPDATE), so a poll that started before a redaction cannot write its provider text back after it.
    // T-142 review finding 2: FOR UPDATE, the mode `shipOrder`/`applyProviderTransition` take later in this transaction. A share lock upgraded after the
    // shipment lock deadlocked against a second reader (a webhook read and the sweep) or a booking error write that took the order shared in between.
    const [o] = await tx.select({ kind: order.shippingAccountKind }).from(order).where(and(eq(order.storeId, s0.storeId), eq(order.id, s0.orderId))).for("update");
    const [s] = await tx.select().from(shipment).where(eq(shipment.id, s0.id)).for("update");
    if (!o || !s) return;
    const own = o.kind === "seller_owned";
    const changedAt = instant(t.statusChangedAt);
    const chain = async (status: ShipmentStatus) => {
      if (nextPoll !== undefined && !TERMINAL.includes(status) && nextPoll < MAX_TRACK_POLLS) {
        await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: trackKey(s.orderId, s.bookingAttempts, nextPoll), payload: { orderId: s.orderId, poll: nextPoll }, runAt: new Date(Date.now() + trackDelayMs(nextPoll)) });
      }
    };
    if (TERMINAL.includes(s.status) || s.providerOrderId !== s0.providerOrderId) return;
    // A cancellation in doubt: the order is still listed, so a parcel that did not move on goes back to where it stood. Not while the request is on its way,
    // and not on an answer asked for before the shipment last changed: it may be from before the deletion. The read queued with the doubt decides then.
    const cancelling = cancelPending(s) && (s.updatedAt.getTime() !== s0.updatedAt.getTime() || (await cancelRunning(tx, s)));
    const stands: ShipmentStatus = cancelling ? "unknown" : cancelPending(s) ? (shipmentStatusOf(s.providerStatus) ?? "booked") : s.status;
    const cancelNote = cancelling ? s.lastError : cancelPending(s) ? CANCEL_NOT_DONE_MESSAGE : null;
    // The latest time the courier gave for this parcel: the applied status's own, or an earlier status's when the applied one came without a time.
    const lastAt = s.providerStatusAt ?? (await tx.select({ at: max(shipmentStatusEvent.providerChangedAt) }).from(shipmentStatusEvent)
      .where(and(eq(shipmentStatusEvent.storeId, s.storeId), eq(shipmentStatusEvent.shipmentId, s.id), eq(shipmentStatusEvent.providerOrderId, s.providerOrderId!))))[0]!.at;
    // Stale answer: older than the last known `lastStatusChange`, which the documentation shows on every read; should one of the two times be missing, a
    // lower forward rank between two non-final states is stale too (review minor 5).
    const newRank = forwardRank(t.providerStatus), oldRank = forwardRank(s.providerStatus);
    const stale = changedAt && lastAt ? changedAt < lastAt : newRank !== null && oldRank !== null && newRank < oldRank;
    if (stale) {
      await setShipment(tx, s.id, { lastTrackedAt: now, ...(cancelPending(s) && { status: stands, lastError: cancelNote }) });
      await chain(stands);
      return;
    }
    const gotResi = !s.trackingNumber && t.trackingNumber;
    const resi = s.trackingNumber ?? t.trackingNumber;
    const mapped = mapProviderStatus(t.providerStatus)?.status;
    // Tracking states need a resi; an unpaid order stays `awaiting_balance` until one appears. Review major 3 (ADR-0013 decision 44): on the store's
    // own account a cancellation releases the booking even without a resi (an unpaid parcel the seller deleted in the courier account), so the
    // released path of `bookShipment` applies instead of paying a deleted order forever.
    const status: ShipmentStatus = !resi ? (own && mapped === "cancelled" ? "cancelled" : s.status) : cancelling && (!mapped || mapped === "booked" || mapped === "problem") ? "unknown" : (mapped ?? (gotResi ? "booked" : stands));
    const delivered = status === "delivered";
    const [redacted] = await tx.select({ id: orderRedaction.orderId }).from(orderRedaction).where(and(eq(orderRedaction.storeId, s.storeId), eq(orderRedaction.orderId, s.orderId)));
    const history = (t.history.length ? t.history : s.trackingHistory).slice(-TRACK_HISTORY_MAX);
    // A redacted order keeps only a documented category (provider free text such as "Diterima oleh <nama>", in any case, is replaced): the rule redaction itself uses (T-147).
    const providerStatus = redacted ? scrubProviderStatus(t.providerStatus ?? s.providerStatus) : (t.providerStatus ?? s.providerStatus);
    if (t.providerStatus && providerStatus && providerStatus !== s.providerStatus) await recordStatusEvent(tx, s, s.providerOrderId!, providerStatus, "read", changedAt);
    // An unpaid order keeps saying what it waits for; the read tells whether that is the balance or only the resi.
    const lastError = status === "unknown" || status === "booked" || status === "problem" ? cancelNote : status !== "awaiting_balance" ? null : t.paid === null ? s.lastError : t.paid ? RESI_PENDING_MESSAGE : UNPAID_MESSAGE;
    await setShipment(tx, s.id, {
      status,
      trackingNumber: resi,
      paid: s.paid || resi !== null,
      bookedAt: s.bookedAt ?? (resi ? now : null),
      providerStatus,
      providerStatusAt: changedAt ?? (providerStatus === s.providerStatus ? s.providerStatusAt : null), // never the time of an earlier status
      trackingHistory: redacted ? history.map((h) => ({ ...h, desc: REDACTED })) : history,
      deliveredAt: s.deliveredAt ?? (delivered ? now : null),
      lastTrackedAt: now,
      lastError,
      ...figuresPatch(own, s.providerFigures, t.figures, now),
    });
    await queueShipmentAlert(tx, s, { status, lastError, providerStatus });
    if (resi && gotResi) await shipOrder(tx, s.storeId, s.orderId, resi, s.requestedBy);
    // Courier-driven moves go through the one writer: DELIVERED -> completed (a COD order becomes paid there, C-P1), RTS -> returned (in transit only),
    // a courier cancellation -> cancelled, except on the store's OWN account where it releases the booking (ADR-0013 decision 44: the order goes back to
    // `processing` and may be booked again). A move the writer refuses is recorded on the shipment (and the audit log), never dropped.
    const target = status === "delivered" ? "completed" : status === "returned" ? "returned" : status === "cancelled" ? (own ? "released" : "cancelled") : null;
    if (target) {
      const note = providerStatusLabel(t.providerStatus) ?? undefined;
      const r = target === "released" ? await releaseOrder(tx, { ...s, trackingNumber: resi }, note) : await applyProviderTransition(tx, s.storeId, s.orderId, target, { source: "provider", note });
      if (!r) await setShipment(tx, s.id, { lastError: CANCELLED_OWN_WAYBILL_MESSAGE });
      else if (r.outcome === "rejected") await setShipment(tx, s.id, { lastError: `Pembaruan status dari kurir ditolak penulis status pesanan; pesanan tetap "${ORDER_STATUS_LABEL[r.status]}". Hubungi Bukalaris bila status ini tidak sesuai.` });
      else if (target === "released" && r.outcome === "applied") await setShipment(tx, s.id, { lastError: RELEASED_BY_PROVIDER_MESSAGE });
    }
    await chain(status);
  });
}

/** Whether the request that cancels this parcel is still queued or running. */
const cancelRunning = async (tx: Executor, s: ShipmentView): Promise<boolean> =>
  (await tx.select({ id: job.id }).from(job).where(and(eq(job.kind, SHIPMENT_CANCEL), eq(job.storeId, s.storeId), inArray(job.status, ["pending", "running"]), sql`${job.payload} ->> 'providerOrderId' = ${s.providerOrderId}`)).limit(1)).length > 0;
/** The order side of a released booking: back to `processing` without the waybill of the cancelled parcel. An order the seller shipped with a waybill of their own keeps it. */
async function releaseOrder(tx: Executor, s: ShipmentView, note?: string) {
  const [o] = await tx.select({ waybill: order.trackingNumber }).from(order).where(and(eq(order.storeId, s.storeId), eq(order.id, s.orderId))).for("update");
  return o?.waybill && o.waybill !== s.trackingNumber ? null : applyProviderTransition(tx, s.storeId, s.orderId, "released", { source: "provider", note });
}
/** Write the end of a cancellation while the shipment is still the parcel it was asked for; the order is locked first, as in `applyTracking`. */
const settleCancel = (db: Db, s0: ShipmentView, write: (tx: Executor, s: ShipmentView, redacted: boolean) => Promise<void>) =>
  withStore(db, s0.storeId, async (tx) => {
    const { redacted } = await bookingGuard(tx, s0, "update");
    const [s] = await tx.select().from(shipment).where(eq(shipment.id, s0.id)).for("update");
    if (s && cancelPending(s) && s.providerOrderId === s0.providerOrderId) await write(tx, s, redacted);
  });
/** The courier order is gone: the released path of ADR-0013 decision 44, as when the parcel was cancelled in the courier account. */
const releaseCancelled = (db: Db, s0: ShipmentView) =>
  settleCancel(db, s0, async (tx, s) => {
    // The last category read ("waiting for pickup") is over; the one of a cancelled order stands, as after a read of decision 44.
    await setShipment(tx, s.id, { status: "cancelled", providerStatus: "CANCELLED", providerStatusAt: null, lastTrackedAt: new Date(), lastError: RELEASED_BY_PROVIDER_MESSAGE });
    const r = await releaseOrder(tx, s, "Booking dibatalkan toko");
    if (!r) await setShipment(tx, s.id, { lastError: CANCELLED_OWN_WAYBILL_MESSAGE });
    else if (r.outcome === "rejected") await setShipment(tx, s.id, { lastError: `Booking sudah dibatalkan di akun kurir; pesanan tetap "${ORDER_STATUS_LABEL[r.status]}".` });
  });
/** An empty lookup proves a deletion only in the account that holds the order: a key saved since the booking may belong to another one. */
async function keySavedSinceBooking(db: Db, s: ShipmentView): Promise<boolean> {
  const rows = await db.select({ id: auditLog.id }).from(auditLog).where(and(eq(auditLog.storeId, s.storeId), eq(auditLog.subjectKind, "provider_account"), eq(auditLog.subjectId, "mengantar"), like(auditLog.action, "provider.key.%"), gte(auditLog.createdAt, s.bookedAt ?? s.createdAt))).limit(1);
  return rows.length > 0;
}

const cancelPayload = z.object({ orderId: z.number().int().positive(), providerOrderId: z.string().min(1).nullable() });
registerHandler(SHIPMENT_CANCEL, async ({ db }, j) => {
  const { orderId, providerOrderId } = cancelPayload.parse(j.payload);
  // The seller released a cancellation in doubt: nothing to ask, the order only gives up the waybill (`releaseUnknownBooking`).
  if (providerOrderId === null) {
    return withStore(db, j.storeId, async (tx) => {
      await tx.select({ id: order.id }).from(order).where(and(eq(order.storeId, j.storeId), eq(order.id, orderId))).for("update");
      const [s] = await tx.select().from(shipment).where(and(eq(shipment.storeId, j.storeId), eq(shipment.orderId, orderId))).for("update");
      if (s?.status !== "failed" || s.providerOrderId || !s.trackingNumber) return;
      await releaseOrder(tx, s, "Booking dilepas toko");
      await setShipment(tx, s.id, { trackingNumber: null });
    });
  }
  const s = await loadShipment(db, j.storeId, orderId);
  if (!s || !cancelPending(s) || s.providerOrderId !== providerOrderId) return;
  try {
    const account = await orderShippingAccount(db, s.storeId, orderId);
    const { adapter } = await accountBookingAdapter(db, account);
    await withShippingDispatch(db, account, () => adapter.cancelOrder({ providerOrderId, courierCode: s.courierCode }));
  } catch (err) {
    // Our own refusals (no key, a closed transport) are made before anything is sent.
    const outcome = err instanceof DomainError ? "refused" : cancelOutcome(err);
    if (outcome === "retry" && j.attempts < MAX_ATTEMPTS) throw Object.assign(new Error(`Cancellation deferred: HTTP ${(err as MengantarError).status}, nothing sent or done; retried with backoff.`), { retryAfterMs: (err as MengantarError).meta.retryAfterMs });
    if (outcome === "unknown") {
      // The request may still be at work there, so the read that decides comes a little later.
      await settleCancel(db, s, async (tx, cur) => {
        await setShipment(tx, cur.id, { lastError: CANCEL_UNKNOWN_MESSAGE });
        await enqueue(tx, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: `track:${orderId}:cancel:${j.id}`, payload: { orderId }, runAt: new Date(Date.now() + SOON_MS) });
      });
      return;
    }
    const said = err instanceof DomainError ? err.message : err instanceof MengantarError && err.providerCode === NOT_DELETED ? scrubProviderText(err.message.replace(/^Mengantar: /, "")) : outcome === "retry" ? "Akun kurir sedang sibuk" : "Akun kurir menolak kunci toko ini";
    await settleCancel(db, s, (tx, cur, redacted) => setShipment(tx, cur.id, { status: shipmentStatusOf(cur.providerStatus) ?? "booked", lastError: redacted ? REDACTED : `${CANCEL_REFUSED_MESSAGE} ${said ? `Alasannya: "${said}".` : "Kurir tidak menyebut alasannya."}` }).then(() => undefined));
    return;
  }
  await releaseCancelled(db, s);
});

/** Delay before tracking is retried for a shipment whose Partner account is not usable (needs_key or disabled). */
const ACCOUNT_RETRY_MS = 15 * 60_000;

registerHandler(SHIPMENT_TRACK, async ({ db }, j) => {
  const { orderId, poll } = trackPayload.parse(j.payload);
  const s = await loadShipment(db, j.storeId, orderId);
  if (!s || !s.providerOrderId || TERMINAL.includes(s.status)) return;
  // Read-only provider call outside any transaction; a failure retries through the outbox backoff.
  let account: ShippingAccountView;
  let adapter: BookingAdapter | undefined;
  try {
    account = await orderShippingAccount(db, s.storeId, orderId);
    // Confirmation review 4: only a `seller_owned` account's adapter refusals (key removed, live transport closed by the production switch) wait
    // with the fixed re-queue; a platform kind's adapter error keeps the T-48 behaviour (it fails the job, outside this catch).
    if (account.kind === "seller_owned") adapter = (await accountBookingAdapter(db, account)).adapter;
  } catch (err) {
    if (!(err instanceof DomainError) || !["awaiting_account", "provider_unavailable", "provider_off"].includes(err.code)) throw err;
    // Wave 4 review: a parcel that is already booked keeps its real status (the buyer page must not say "awaiting account" for a parcel in transit) and tracking is
    // re-queued with a fixed delay, so it resumes by itself once the account is usable again; before this the chain ended here and DELIVERED -> completed waited for a manual refresh.
    await setShipment(db, s.id, { lastError: err.message });
    const bucket = Math.floor(Date.now() / ACCOUNT_RETRY_MS);
    await enqueue(db, { kind: SHIPMENT_TRACK, storeId: s.storeId, key: `track:${s.orderId}:${poll ?? 0}:acct:${bucket}`, payload: { orderId: s.orderId, poll: poll ?? 0 }, runAt: new Date((bucket + 1) * ACCOUNT_RETRY_MS) });
    return;
  }
  adapter ??= (await accountBookingAdapter(db, account)).adapter;
  let t: TrackingResult;
  try {
    t = await adapter.track({ providerOrderId: s.providerOrderId, trackingNumber: s.trackingNumber, shippingAccountId: account.id, shippingAccountKind: account.kind });
  } catch (err) {
    if (err instanceof MengantarError && err.providerCode === ORDER_NOT_FOUND && account.kind === "seller_owned" && cancelPending(s)) {
      if (await cancelRunning(db, s)) return; // its own answer decides, or the read it asks for
      if (!(await keySavedSinceBooking(db, s))) return void (await releaseCancelled(db, s));
      // Nobody but the seller can tell: the order leaves the row, which opens the release and link forms of an unknown booking.
      return void (await settleCancel(db, s, async (tx, cur) => { await setShipment(tx, cur.id, { providerOrderId: null, providerBatchId: null, lastError: `${CANCEL_KEY_CHANGED_MESSAGE} ID order: ${cur.providerOrderId}.` }); }));
    }
    // T-148 (T-147 review): as for a booking (T-142 review finding 3), a failed read's job keeps the error kind and HTTP status only (no status for a
    // network failure, a timeout or the entry gate). The courier's text could name the receiver, and the job's `last_error`, the worker's log line and
    // the Owner console's job list are never redacted.
    if (err instanceof MengantarError) throw new Error(`Tracking read failed: ${err.code}${err.status ? `, HTTP ${err.status}` : ""}.`);
    throw err;
  }
  await applyTracking(db, s, t, poll === undefined ? undefined : poll + 1);
});
