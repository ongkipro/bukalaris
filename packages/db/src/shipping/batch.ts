import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { sanitizeError } from "../ops/jobs/jobs.ts";
import { DomainError, requireCap, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { order, orderLine, orderRedaction, ORDER_STATUS_LABEL, shipment, variant, type OrderStatus, type ShipmentStatus } from "../schema.ts";
import { HAS_NOTE, reasonInput, transitionOrder, type OrderAction } from "../seller/commerce/orders.ts";
import { REDACTED } from "../seller/commerce/privacy.ts";
import { whiteLabel } from "./copy.ts";
import { BOOKABLE, bookingUncertain, bookShipmentInput, bookShipment, orderBuyerCodFee } from "./fulfillment.ts";

// Fulfilment of several orders at once: bulk booking and packing slips. Nothing here books by itself; every order goes through `bookShipment`.

/** Orders per bulk booking or print run: one page of the order list. A longer selection is refused, never cut short. */
export const BATCH_MAX = 20;
/** A packing slip belongs to a parcel being packed or handed over. */
export const SLIP_STATUSES: readonly OrderStatus[] = ["placed", "processing", "shipped"];

export const orderIds = z
  .array(z.coerce.number({ error: "Pilihan pesanan tidak valid." }).int("Pilihan pesanan tidak valid.").positive("Pilihan pesanan tidak valid."))
  .transform((ids) => [...new Set(ids)])
  .pipe(z.array(z.number()).min(1, "Pilih minimal satu pesanan.").max(BATCH_MAX, `Maksimal ${BATCH_MAX} pesanan sekali jalan. Kurangi pilihan, lalu ulangi.`));
const bulkInput = bookShipmentInput.extend({ orderIds });

/** `queued`: accepted now; `already_queued`: an earlier request is still running; `refused`: a rule said no; `error`: unexpected, state to be checked. */
export type BulkBookResult = { orderId: number; outcome: "queued" | "already_queued" | "refused" | "error"; message: string };

/** One order after another, each in its own transaction, with a result for every order: a refusal or crash of one never stops the rest. */
async function eachOrder<T>(scope: SellerScope, ids: number[], event: string, crash: string, op: (orderId: number) => Promise<T>): Promise<(T | { orderId: number; outcome: "refused" | "error"; message: string })[]> {
  const results: (T | { orderId: number; outcome: "refused" | "error"; message: string })[] = [];
  for (const orderId of ids) {
    try {
      results.push(await op(orderId));
    } catch (err) {
      if (err instanceof DomainError) results.push({ orderId, outcome: "refused", message: err.message });
      else {
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event, storeId: scope.storeId, orderId, error: sanitizeError(err) }));
        results.push({ orderId, outcome: "error", message: crash });
      }
    }
  }
  return results;
}

/** The steps that can be taken for several orders at once without any input. Stopping several orders is `stopOrders`. */
export const BULK_STEPS = ["confirm", "process"] as const satisfies readonly OrderAction[];
export type BulkStep = (typeof BULK_STEPS)[number];
const stepInput = z.strictObject({ orderIds, step: z.enum(BULK_STEPS, { error: "Tindakan tidak dikenal." }) });
export type BulkStepResult = { orderId: number; outcome: "done" | "refused" | "error"; message: string };

/** Confirm or start processing several orders, each through `transitionOrder` with its own checks and history. An order put on hold meanwhile stays held: releasing it is a decision per order. */
export async function advanceOrders(scope: SellerScope, raw: unknown): Promise<BulkStepResult[]> {
  requireCap(scope, "orders.fulfill");
  const { orderIds: ids, step } = stepInput.parse(raw);
  return eachOrder<BulkStepResult>(scope, ids, "bulk_step_failed", "Terjadi gangguan. Buka pesanan ini dan cek statusnya sebelum mengulang.", async (orderId) => ({
    orderId, outcome: "done", message: `Sekarang berstatus "${ORDER_STATUS_LABEL[await transitionOrder(scope, orderId, step, {}, { skipHeld: true })]}".`,
  }));
}

export const BULK_STOPS = ["reject", "cancel"] as const satisfies readonly OrderAction[];
export type BulkStop = (typeof BULK_STOPS)[number];
const stopInput = z.strictObject({ orderIds, step: z.enum(BULK_STOPS, { error: "Tindakan tidak dikenal." }), reason: reasonInput.shape.reason });

/**
 * Reject several orders that wait for a confirmation, or cancel several that wait for their payment, with one reason; each through `transitionOrder` with
 * its own stock, history and notification. An order whose money may be on its way (paid meanwhile, a transfer proof to check) is refused: that is a decision per order.
 */
export async function stopOrders(scope: SellerScope, raw: unknown): Promise<BulkStepResult[]> {
  requireCap(scope, "orders.fulfill");
  const { orderIds: ids, step, reason } = stopInput.parse(raw);
  return eachOrder<BulkStepResult>(scope, ids, "bulk_stop_failed", "Terjadi gangguan. Buka pesanan ini dan cek statusnya sebelum mengulang.", async (orderId) => {
    await transitionOrder(scope, orderId, step, { reason }, step === "cancel" ? { unpaidOnly: true } : { skipHeld: true });
    return { orderId, outcome: "done", message: step === "cancel" ? "Dibatalkan." : "Ditolak." };
  });
}

/**
 * Book several orders one after another through the single-order service (`eachOrder`). A repeated submit cannot book twice: a queued booking is returned as it is, and `firstOnly` refuses an
 * order whose earlier booking ended (retrying that one is a decision per order).
 */
export async function bookShipments(scope: SellerScope, raw: unknown): Promise<BulkBookResult[]> {
  requireCap(scope, "orders.fulfill");
  const { orderIds: ids, ...handOver } = bulkInput.parse(raw); // one choice for all; an order whose courier cannot follow it is reported as refused
  return eachOrder<BulkBookResult>(scope, ids, "bulk_booking_failed", "Terjadi gangguan saat meminta booking. Buka pesanan ini dan periksa status pengirimannya sebelum mengulang.", async (orderId) => {
    const { created } = await bookShipment(scope, orderId, handOver, { firstOnly: true });
    return created ? { orderId, outcome: "queued", message: "Booking masuk antrean." } : { orderId, outcome: "already_queued", message: "Booking sudah berjalan; tidak dibooking dua kali." };
  });
}

export type OrderFulfilment = {
  selectable: boolean;
  ownAccount: boolean;
  /** Where the booking stands; `unknown` for every outcome nobody knows. Null without a booking, and for an ended one once the seller shipped the parcel with a waybill of their own. */
  shipmentStatus: ShipmentStatus | null;
  /** The order's waybill, from a booking or typed by the seller. */
  trackingNumber: string | null;
  /** Why the booking waits or ended, cleaned as on the order page. */
  reason: string | null;
  /** The courier of an order that can still get its first booking on the store's own account: the hand-over offered for a batch has to suit it. */
  handOverCourier: string | null;
  /** A colleague's note stands on the order; its text is never part of a list. */
  hasNote: boolean;
};
/** For the order list: which rows can be picked for a batch, and where each booking stands. */
export async function orderFulfilment(scope: SellerScope, ids: number[]): Promise<Map<number, OrderFulfilment>> {
  requireCap(scope, "orders.read");
  if (ids.length === 0) return new Map();
  const rows = await inStore(scope, ({ exec }) =>
    exec
      .select({ id: order.id, status: order.status, hasPhysical: order.hasPhysical, kind: order.shippingAccountKind, courierCode: order.courierCode, waybill: order.trackingNumber, shipmentStatus: shipment.status, booked: shipment.trackingNumber, lastError: shipment.lastError, hasNote: HAS_NOTE })
      .from(order)
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .where(and(eq(order.storeId, scope.storeId), inArray(order.id, ids))),
  );
  return new Map(rows.map((r) => {
    const booking = r.shipmentStatus && bookingUncertain({ status: r.shipmentStatus, lastError: r.lastError }) ? "unknown" : r.shipmentStatus;
    // Shipped with a waybill of the seller's own: an ended booking is history, one that is open or in doubt may still be a second parcel.
    const byHand = r.status === "shipped" && r.booked === null && !["queued", "booking", "unknown"].includes(booking ?? "");
    const status = byHand ? null : booking;
    return [r.id, {
      selectable: r.hasPhysical && SLIP_STATUSES.includes(r.status), ownAccount: r.kind === "seller_owned", shipmentStatus: status, trackingNumber: r.waybill,
      reason: status && r.lastError && r.lastError !== REDACTED ? whiteLabel(r.lastError) : null,
      handOverCourier: r.hasPhysical && r.kind === "seller_owned" && BOOKABLE.includes(r.status) && !r.shipmentStatus ? r.courierCode : null,
      hasNote: r.hasNote,
    }];
  }));
}

export type PackingSlip = {
  orderId: number;
  createdAt: Date;
  testOrder: boolean;
  buyerName: string;
  buyerPhone: string;
  shippingAddress: string | null;
  destinationAreaLabel: string | null;
  courier: string | null;
  weightKg: number | null;
  /** Null until a waybill exists; never a made-up number. */
  trackingNumber: string | null;
  /** What the courier collects from the buyer; 0 when nothing is due at the door. */
  codAmountIdr: number;
  /** A colleague's note stands on the order: said beside the slips, never on the paper. */
  hasNote: boolean;
  /** `sku` is the variant's present one: an order keeps no copy of it. */
  items: { variantId: number; title: string; variantTitle: string; sku: string | null; quantity: number }[];
};
/** One variant to take from the shelf: the sum over all slips of a run. */
export type PickItem = PackingSlip["items"][number];

/** The parcels one courier takes along, with what the paper needs to count and sign them: no street and no phone number. */
export type HandOver = { courier: string; codIdr: number; parcels: (Pick<PackingSlip, "orderId" | "testOrder" | "buyerName" | "destinationAreaLabel" | "codAmountIdr"> & { trackingNumber: string })[] };

/** The slips that have a waybill, per courier. A parcel without one cannot be handed over. */
function handOverList(slips: readonly PackingSlip[]): HandOver[] {
  const by = new Map<string, HandOver>();
  for (const { orderId, testOrder, buyerName, destinationAreaLabel, codAmountIdr, trackingNumber, courier: name } of slips) {
    if (!trackingNumber) continue;
    const courier = name ?? "Kurir";
    const h = by.get(courier) ?? { courier, codIdr: 0, parcels: [] };
    h.codIdr += codAmountIdr;
    h.parcels.push({ orderId, testOrder, buyerName, destinationAreaLabel, codAmountIdr, trackingNumber });
    by.set(courier, h);
  }
  return [...by.values()].sort((a, b) => a.courier.localeCompare(b.courier, "id"));
}

/** What the slips together need from the shelf, by name. */
function pickList(slips: readonly PackingSlip[]): PickItem[] {
  const by = new Map<number, PickItem>();
  for (const i of slips.flatMap((s) => s.items)) {
    const seen = by.get(i.variantId);
    if (seen) seen.quantity += i.quantity;
    else by.set(i.variantId, { ...i });
  }
  return [...by.values()].sort((a, b) => a.title.localeCompare(b.title, "id") || a.variantTitle.localeCompare(b.variantTitle, "id") || a.variantId - b.variantId);
}

/**
 * Packing slips of the store's own orders, in the order asked. Same access as the order detail page (`orders.read`, store scope) and less data:
 * no e-mail, no prices. An order that gets no slip is named with the reason; another store's order reads exactly like one that does not exist.
 */
export async function packingSlips(scope: SellerScope, raw: unknown): Promise<{ slips: PackingSlip[]; picks: PickItem[]; handOvers: HandOver[]; skipped: { orderId: number; reason: string }[] }> {
  requireCap(scope, "orders.read");
  const ids = orderIds.parse(raw);
  return inStore(scope, async ({ exec: tx }) => {
    const rows = await tx
      .select({ o: order, codAmount: shipment.codAmount, redacted: orderRedaction.orderId, hasNote: HAS_NOTE })
      .from(order)
      .leftJoin(shipment, and(eq(shipment.storeId, order.storeId), eq(shipment.orderId, order.id)))
      .leftJoin(orderRedaction, and(eq(orderRedaction.storeId, order.storeId), eq(orderRedaction.orderId, order.id)))
      .where(and(eq(order.storeId, scope.storeId), inArray(order.id, ids)));
    const lines = await tx
      .select({ orderId: orderLine.orderId, title: orderLine.productTitle, variantId: orderLine.variantId, variantTitle: orderLine.variantTitle, sku: variant.sku, quantity: orderLine.quantity })
      .from(orderLine)
      .innerJoin(variant, and(eq(variant.storeId, orderLine.storeId), eq(variant.id, orderLine.variantId)))
      .where(and(eq(orderLine.storeId, scope.storeId), inArray(orderLine.orderId, ids), eq(orderLine.productKind, "physical")))
      .orderBy(asc(orderLine.orderId), asc(orderLine.variantId));
    const slips: PackingSlip[] = [];
    const skipped: { orderId: number; reason: string }[] = [];
    for (const orderId of ids) {
      const row = rows.find((r) => r.o.id === orderId);
      const reason = !row
        ? "Pesanan tidak ditemukan."
        : row.redacted !== null
          ? "Data pembeli pesanan ini sudah dihapus."
          : !row.o.hasPhysical
            ? "Pesanan digital tidak memerlukan pengiriman fisik."
            : !SLIP_STATUSES.includes(row.o.status)
              ? `Pesanan berstatus "${ORDER_STATUS_LABEL[row.o.status]}"; slip hanya untuk pesanan Baru, Diproses, atau Dikirim.`
              : null;
      if (!row || reason) {
        skipped.push({ orderId, reason: reason! });
        continue;
      }
      const { o } = row;
      // The amount sent with the booking; without a booking, the same sum `bookShipment` would send.
      const due = o.paymentMethod !== "cod" ? 0 : (row.codAmount ?? o.total + (o.shippingAccountKind === "seller_owned" ? await orderBuyerCodFee(tx, scope.storeId, orderId) : 0));
      slips.push({
        orderId, createdAt: o.createdAt, testOrder: o.testOrder, buyerName: o.buyerName, buyerPhone: o.buyerPhone, shippingAddress: o.shippingAddress,
        destinationAreaLabel: o.destinationAreaLabel, courier: o.courier, weightKg: o.weightKg, trackingNumber: o.trackingNumber, codAmountIdr: due, hasNote: row.hasNote,
        items: lines.filter((l) => l.orderId === orderId).map(({ orderId: _, ...item }) => item),
      });
    }
    return { slips, picks: pickList(slips), handOvers: handOverList(slips), skipped };
  });
}
