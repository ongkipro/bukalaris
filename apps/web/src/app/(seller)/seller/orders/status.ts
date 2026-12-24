import type { Tone } from "@/lib/status";
import type { ShipmentStatus } from "@bukalaris/db";

// Labels and tones live in `@/lib/status` (shared by every seller/admin page); this module keeps the
// orders-track import path and the route-param parser.
export { orderActionLabel as actionLabel, orderStatusLabel as statusLabel, orderStatusTone as statusVariant, paymentLabel } from "@/lib/status";
export { tanggal } from "@/lib/format";

/** "Menteng, Menteng, Jakarta Pusat, DKI Jakarta 10310" as district and city, the part a seller scans for; the full label stays in the `title`. */
export function shortArea(label: string): string {
  const parts = label.split(",").map((p) => p.trim());
  return parts.length < 3 ? label : [...new Set(parts.slice(-3, -1))].join(", ");
}

/** Only the city of an area label, where the row has room for one word. */
export const cityOf = (label: string): string => shortArea(label).split(", ").at(-1)!;

/** Route param → safe integer id, or NaN. */
export const parseId = (s: string) => (/^[0-9]{1,15}$/.test(s) ? Number(s) : NaN);

export const shipmentTone: Record<ShipmentStatus, Tone> = {
  queued: "warning",
  booking: "warning",
  unknown: "destructive",
  awaiting_account: "warning",
  awaiting_balance: "warning",
  booked: "outline",
  in_transit: "default",
  delivered: "success",
  returned: "destructive",
  problem: "warning",
  cancelled: "destructive",
  failed: "destructive",
};
