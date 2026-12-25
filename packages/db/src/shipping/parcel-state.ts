import type { ShipmentStatus } from "./schema-fulfillment.ts";

// T-115 (ADR-0013 decision 42): the parcel states Bukalaris keeps equal to Mengantar's, and the ONE table that maps a Mengantar
// `status_category` onto them. The webhook body and a tracking read carry the same category ("the same status category your orders
// already carry"); the list is open-ended, so every lookup has a default branch: a category this table does not know maps to NOTHING
// (`null`), the shipment keeps its state and shows the raw category as received (its status history keeps a documented category only, T-147, D-71).
// It never falls into a known state by guess.
//
// Sources (official documentation snapshot of 2026-11-14, docs/tracks/t115-mengantar-lock.md "Provider facts"): the webhook section names
// PENDING PICKUP, PICKED UP, ON DELIVERY, DELIVERED, UNDELIVERED, PICKUP FAILED, RTS, the two Mengantar values ACTIVE/WAITING NEXT PROCESS
// and ERROR, and both spellings CANCELED / CANCELLED; the create-order example answers `statusCategory: "active"`; the simulation table
// stores `DELIVERY COURIER` as the ON DELIVERY category of SiCepat, AnterAja and Pos; the delete rule names `PICKUP_FAILED_API`.
// Order Status Reference Sheet (the per-courier list the webhook section links, read 2026-11-25; snapshot in docs/tracks/t115-mengantar-lock.md):
// the middle-mile categories of each courier map to `in_transit` and the return-on-its-way categories to `returning`. Problem categories
// (ON HOLD, SHIPPING/DELIVERY/SHIPMENT PROBLEM, SHIPMENT ISSUE/DAMAGE/BREACH, IRREGULARITY, MISSING, CLAIM PROCESS, RETURN FAILED, REDELIVERY,
// TAKE SELF, HANDOVER COURIER, CLOSE BY SYSTEM) stay unmapped on purpose: they arrive raw so the seller reads the courier's own word.

/** A shipment that waits for its waybill, which is read by itself: the store has nothing to do (`waiting.ts`). */
export const PAID_WAITING_MESSAGE = "Pembayaran order Bukalaris Kirim terkirim; resi diambil otomatis saat terbit.";
export const RESI_PENDING_MESSAGE = "Order sudah terbit di akun kurir, tetapi resinya belum ada. Resi diambil otomatis saat terbit.";
export const PAY_NOTHING_DUE_MESSAGE = "Akun kurir menyatakan tidak ada lagi yang harus dibayar untuk order ini, jadi pembayarannya kemungkinan sudah masuk. Status dan resinya dibaca ulang otomatis.";

export const PARCEL_STATES = ["created", "waiting_pickup", "pickup_failed", "picked_up", "in_transit", "out_for_delivery", "delivered", "returning", "returned", "cancelled", "error"] as const;
export type ParcelState = (typeof PARCEL_STATES)[number];

export const PARCEL_STATE_LABEL: Record<ParcelState, string> = {
  created: "Order dibuat",
  waiting_pickup: "Menunggu pickup kurir",
  pickup_failed: "Pickup gagal",
  picked_up: "Sudah diambil kurir",
  in_transit: "Dalam perjalanan",
  out_for_delivery: "Dalam pengantaran",
  delivered: "Terkirim ke pembeli",
  returning: "Sedang dikembalikan ke pengirim",
  returned: "Dikembalikan ke pengirim (RTS)",
  cancelled: "Dibatalkan",
  error: "Bermasalah",
};

/** The shipment status each parcel state drives (`problem` asks the seller to look; the order effects of decision 44 follow the status). */
export const PARCEL_SHIPMENT_STATUS: Record<ParcelState, ShipmentStatus> = {
  created: "booked",
  waiting_pickup: "booked",
  pickup_failed: "problem",
  picked_up: "in_transit",
  in_transit: "in_transit",
  out_for_delivery: "in_transit",
  delivered: "delivered",
  returning: "in_transit",
  returned: "returned",
  cancelled: "cancelled",
  error: "problem",
};

type Row = { parcel: ParcelState; label?: string; /** A shipment status other than the parcel default. */ status?: ShipmentStatus };
/** Category (upper case, trimmed) → parcel state. The ONE mapping table of decision 42. */
export const PARCEL_STATE_MAP: Readonly<Record<string, Row>> = {
  ACTIVE: { parcel: "created" },
  "ACTIVE/WAITING NEXT PROCESS": { parcel: "created", label: "Diproses Bukalaris Kirim" },
  "PENDING PICKUP": { parcel: "waiting_pickup" },
  "PICKUP FAILED": { parcel: "pickup_failed" },
  PICKUP_FAILED_API: { parcel: "pickup_failed" },
  "PICKED UP": { parcel: "picked_up" },
  PICKED: { parcel: "picked_up" }, // SiCepat
  // Between pickup and the last mile (sheet, per courier): JNE ORIGIN GATEWAY / GATEWAY PROCESS / INBOUND PROCESS, SiCepat ON PROCESS,
  // SAP / iDexpress / J&T / Lion / AnterAja / Pos / SPX OUTGOING and INCOMING, AnterAja / SPX ON TRANSIT, J&T IN WAREHOUSE.
  "ORIGIN GATEWAY": { parcel: "in_transit" },
  "GATEWAY PROCESS": { parcel: "in_transit" },
  "INBOUND PROCESS": { parcel: "in_transit" },
  "ON PROCESS": { parcel: "in_transit" },
  OUTGOING: { parcel: "in_transit" },
  INCOMING: { parcel: "in_transit" },
  "ON TRANSIT": { parcel: "in_transit" },
  "IN WAREHOUSE": { parcel: "in_transit" },
  "ON DELIVERY": { parcel: "out_for_delivery" },
  "DELIVERY COURIER": { parcel: "out_for_delivery" },
  // A delivery attempt failed and the courier tries again: still on its way (its own label, no state of its own in decision 42).
  UNDELIVERED: { parcel: "in_transit", label: "Gagal diantar, kurir akan mencoba lagi", status: "problem" },
  DELIVERED: { parcel: "delivered" },
  // A return on its way back (sheet): iDexpress / AnterAja / SPX RETURN IN PROGRESS, Lion PREPARING FOR RTS, SAP / J&T DELIVERY RETURN
  // (listed beside RTS; read as the return leg, the one inference in this table). RTS itself is the final "returned".
  "RETURN IN PROGRESS": { parcel: "returning" },
  "PREPARING FOR RTS": { parcel: "returning" },
  "DELIVERY RETURN": { parcel: "returning" },
  RTS: { parcel: "returned" },
  CANCELED: { parcel: "cancelled", label: "Dibatalkan di Bukalaris Kirim" },
  CANCELLED: { parcel: "cancelled", label: "Dibatalkan di Bukalaris Kirim" },
  ERROR: { parcel: "error", label: "Bermasalah di Bukalaris Kirim" },
};

/** Normalise a raw category for the lookup only: the live shipment keeps it as received, the stores of T-147 the trimmed documented category. */
export const categoryKey = (raw: string) => raw.trim().toUpperCase();

/** The parcel state of a raw category, or null for a category this table does not know (default branch: stays raw). */
export function parcelStateOf(raw: string | null | undefined): ParcelState | null {
  if (!raw?.trim()) return null;
  return PARCEL_STATE_MAP[categoryKey(raw)]?.parcel ?? null;
}

/** The categories of a parcel on its way back to the store, as `categoryKey` spells them. */
export const RETURNING_CATEGORIES: readonly string[] = Object.keys(PARCEL_STATE_MAP).filter((k) => PARCEL_STATE_MAP[k]!.parcel === "returning");

/** The shipment status of a raw category, or null (default branch). */
export function shipmentStatusOf(raw: string | null | undefined): ShipmentStatus | null {
  const row = raw?.trim() ? PARCEL_STATE_MAP[categoryKey(raw)] : undefined;
  return row ? (row.status ?? PARCEL_SHIPMENT_STATUS[row.parcel]) : null;
}
/** The Indonesian label of a raw category, or null (default branch). */
export function categoryLabel(raw: string | null | undefined): string | null {
  const row = raw?.trim() ? PARCEL_STATE_MAP[categoryKey(raw)] : undefined;
  return row ? (row.label ?? PARCEL_STATE_LABEL[row.parcel]) : null;
}

/**
 * T-147 (D-71): the categories the documentation names: the keys of the one table, plus the problem categories the Order Status Reference
 * Sheet lists and this table leaves unmapped on purpose (docs/tracks/t115-mengantar-lock.md, column "Left raw").
 */
export const UNMAPPED_CATEGORIES = ["ON HOLD", "SHIPPING PROBLEM", "DELIVERY PROBLEM", "SHIPMENT PROBLEM", "SHIPMENT ISSUE", "SHIPMENT DAMAGE", "SHIPMENT BREACH", "IRREGULARITY", "MISSING", "CLAIM PROCESS", "RETURN FAILED", "REDELIVERY", "TAKE SELF", "HANDOVER COURIER", "CLOSE BY SYSTEM"] as const;
export const KNOWN_CATEGORIES: readonly string[] = [...Object.keys(PARCEL_STATE_MAP), ...UNMAPPED_CATEGORIES];
const KNOWN = new Set(KNOWN_CATEGORIES);
/**
 * Review major 2 (T-47) and T-147 (D-71): a provider status may be free text naming the receiver, in any case ("Diterima oleh <nama>" or
 * "DITERIMA OLEH <NAMA>"), so no shape rule tells a code from a name. Only a documented category is stored where nothing revisits it (the
 * status history, the webhook inbox, a foreign parcel: `storableCategory`) or kept once the order is redacted (`redactShipments`).
 * T-147 review: printable ASCII only once trimmed. The redaction's SQL upper-cases by the database's rules (`ß` stays a letter there, JavaScript
 * makes it `SS`), so a value outside ASCII could be kept here and replaced there, and a restore's verification (D-52) would report the order.
 */
export const isKnownCategory = (raw: string): boolean => /^[ -~]+$/.test(raw.trim()) && KNOWN.has(categoryKey(raw));

/**
 * A category shown to the seller as received (decision 42): a documented one, or an upper-case code of at most 40 characters. An undocumented
 * code reaches this only on the shipment of an order that is not redacted, whose seller already holds the buyer's details. Anything else is
 * not echoed.
 */
const CODE_RE = /^[A-Z]+([ /_-][A-Z]+)*$/;
export const displayableCategory = (raw: string | null | undefined): string | null => {
  const v = raw?.trim();
  return v && (isKnownCategory(v) || (v.length <= 40 && CODE_RE.test(v))) ? v : null;
};

/**
 * Review minor 5: the forward order of the non-final states, the fallback for an answer without `lastStatusChange` (documented on the order list
 * and on the read of one order). A read never moves a parcel back to a lower rank; final states are guarded separately (a final parcel never moves) and `error` or an
 * unknown category has no rank. UNDELIVERED is a failed attempt after the last mile started, so it ranks with out for delivery.
 */
const RANK: Partial<Record<ParcelState, number>> = { created: 0, waiting_pickup: 1, pickup_failed: 1, picked_up: 2, in_transit: 3, out_for_delivery: 4, returning: 5 };
export function forwardRank(raw: string | null | undefined): number | null {
  if (!raw?.trim()) return null;
  if (categoryKey(raw) === "UNDELIVERED") return RANK.out_for_delivery!;
  const state = parcelStateOf(raw);
  return state ? (RANK[state] ?? null) : null;
}
