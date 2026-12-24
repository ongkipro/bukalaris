import { COURIER_LABELS, type PickupWindow } from "./mengantar/adapter.ts";
import { toCreateOrderCourier } from "./mengantar/booking.ts";
import type { PickupVolume } from "./schema-fulfillment.ts";

// T-162: what each courier of a Mengantar account takes, from the official public API documentation 2.4.0 (Create order: `pickup.type`,
// `pickup.time_id`, `customerPhone`, `weight`; Get Time: "courier rules"; Check Shipping Fee: "Courier limits"). One table for the checkout's
// method list, the booking request, the booking job and the seller's forms: what these rules refuse, the provider would refuse as well.

type CourierRules = {
  /** `account`: only where Mengantar switched it on for the account. */
  dropOff: "yes" | "account" | "no";
  noSunday?: boolean;
  /** Its last pickup hour (WIB) when that is before 20:00. */
  lastHour?: number;
  /** Days its own pickup slots are open, today included. */
  days?: number;
  /** Its estimate names the pickup slots that are open (`pickupWindowsOf`). */
  slots?: boolean;
  /** A scheduled pickup needs the map pin of the saved pickup address. */
  needsPin?: boolean;
  codMin?: number;
  codMax: number;
  maxKg?: number;
  /** Goods value of a parcel without COD. */
  goods?: readonly [min: number, max: number];
};
const COD_MIN = 1_000;
const JUTA = 1_000_000;
const SMALL_PARCEL = { maxKg: 50, goods: [1_000, 10 * JUTA] } as const;
const RULES: Record<string, CourierRules> = {
  JNE: { dropOff: "account", noSunday: true, lastHour: 18, codMax: 5 * JUTA },
  SiCepat: { dropOff: "yes", codMax: 5 * JUTA },
  Sap: { dropOff: "yes", codMax: 2 * JUTA },
  iDexpress: { dropOff: "yes", lastHour: 19, codMax: 5 * JUTA },
  JT: { dropOff: "yes", codMax: 5 * JUTA, maxKg: 50 },
  lion: { dropOff: "yes", codMin: 10_000, codMax: 5 * JUTA },
  anteraja: { dropOff: "no", noSunday: true, codMax: 2 * JUTA, ...SMALL_PARCEL },
  pos: { dropOff: "yes", needsPin: true, codMax: 2 * JUTA, ...SMALL_PARCEL },
  spx: { dropOff: "account", days: 3, slots: true, codMax: 5 * JUTA, ...SMALL_PARCEL },
};
/** A courier the documentation does not list has only the common rules; the provider decides about the rest. */
const rulesOf = (courierCode: string): CourierRules => RULES[toCreateOrderCourier(courierCode).courier] ?? { dropOff: "yes", codMax: Infinity };
const nameOf = (courierCode: string) => COURIER_LABELS[courierCode] ?? courierCode;
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

// ── Handing the parcel over ──────────────────────────────────────────────────

export const dropOffSupport = (courierCode: string) => rulesOf(courierCode).dropOff;
export const pickupNeedsPin = (courierCode: string) => rulesOf(courierCode).needsPin === true;
/** Whether this courier collects only in slots it opens itself. */
export const pickupHasSlots = (courierCode: string) => rulesOf(courierCode).slots === true;
export const dropOffRefusal = (courierCode: string): string | null =>
  dropOffSupport(courierCode) === "no" ? `${nameOf(courierCode)} tidak menerima paket yang diantar sendiri. Pilih dijemput kurir.` : null;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
export const WIB_MS = 7 * HOUR_MS;
/** The provider refuses a pickup that is closer than this when the order is made. */
export const PICKUP_LEAD_MS = 90 * 60_000;
/** Time for the queue between the seller's click and the booking, so the time offered first is still far enough away. */
const PICKUP_MARGIN_MS = 15 * 60_000;
const FIRST_HOUR = 9;
const LAST_HOUR = 20;
/** Days a seller can choose from, today included. The documentation names no limit. */
export const PICKUP_DAYS = 7;
export const PICKUP_VOLUME_LABEL: Record<PickupVolume, string> = { motor: "Motor", mobil: "Mobil", truck: "Truk" };

/**
 * Why this courier does not collect at that time, or null. Checked when the seller asks and again when the booking runs. `open`: the slots of a courier
 * that has them, from a fresh estimate; without it only the fixed rules decide.
 */
export function pickupRefusal(courierCode: string, at: Date, now = new Date(), open?: readonly PickupWindow[]): string | null {
  const r = rulesOf(courierCode);
  const wib = new Date(at.getTime() + WIB_MS); // WIB wall clock, read with the UTC getters
  const hour = wib.getUTCHours();
  const daysAhead = Math.floor(wib.getTime() / DAY_MS) - Math.floor((now.getTime() + WIB_MS) / DAY_MS);
  const days = r.days ?? PICKUP_DAYS;
  if (at.getTime() - now.getTime() < PICKUP_LEAD_MS) return "Jam jemput itu sudah lewat atau terlalu dekat: kurir perlu dipesan paling lambat 90 menit sebelumnya. Pilih jam lain.";
  if (daysAhead >= days) return `${nameOf(courierCode)} bisa dijadwalkan untuk ${days} hari, mulai hari ini. Pilih hari yang lebih dekat.`;
  if (at.getTime() % HOUR_MS !== 0 || hour < FIRST_HOUR || hour > LAST_HOUR) return "Jam jemput tersedia setiap jam dari 09.00 sampai 20.00 WIB. Pilih jam lain.";
  if (r.noSunday && wib.getUTCDay() === 0) return `${nameOf(courierCode)} tidak menjemput pada hari Minggu. Pilih hari lain.`;
  if (hour > (r.lastHour ?? LAST_HOUR)) return `${nameOf(courierCode)} menjemput paling akhir pukul ${r.lastHour}.00 WIB. Pilih jam lain.`;
  if (r.slots && open) {
    const [day, time] = [wib.toISOString().slice(0, 10), wib.toISOString().slice(11, 16)];
    if (!open.some((w) => w.day === day && w.from <= time && time < w.to)) return `${nameOf(courierCode)} tidak membuka penjemputan pada jam itu. Pilih jam lain.`;
  }
  return null;
}

/** The value of a form option, `2026-11-30T13:00` in WIB, as an instant; null when it is none. */
export function parsePickupAt(value: string): Date | null {
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(value) ? new Date(`${value}:00+07:00`) : null;
  return at && !Number.isNaN(at.getTime()) && new Date(at.getTime() + WIB_MS).toISOString().startsWith(value) ? at : null; // 30 February is no date
}
const wibText = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...o });
  return (d: Date) => f.format(d);
};
const longDay = wibText({ weekday: "long", day: "numeric", month: "long" });
const shortDay = wibText({ weekday: "short", day: "numeric", month: "short" });
const clock = (at: Date) => `${String(new Date(at.getTime() + WIB_MS).getUTCHours()).padStart(2, "0")}.00`;
export const pickupText = (at: Date) => `${shortDay(at)} pukul ${clock(at)} WIB`;

export type PickupTimes = { days: { label: string; times: { value: string; label: string }[] }[]; first: string | undefined };
/**
 * The pickup times a form offers, grouped by day: those at least one of these couriers can use. `first` is the nearest one all of them can use
 * (else the nearest at all). `open`: as in `pickupRefusal`.
 */
export function pickupTimes(courierCodes: readonly string[], now = new Date(), open?: readonly PickupWindow[]): PickupTimes {
  const soonest = new Date(now.getTime() + PICKUP_MARGIN_MS);
  const today = Math.floor((now.getTime() + WIB_MS) / DAY_MS) * DAY_MS - WIB_MS;
  const days: PickupTimes["days"] = [];
  let forAll: string | undefined;
  for (let d = 0; d < PICKUP_DAYS; d++) {
    const times: { value: string; label: string }[] = [];
    for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
      const at = new Date(today + d * DAY_MS + h * HOUR_MS);
      const usable = courierCodes.map((c) => pickupRefusal(c, at, soonest, open) === null && pickupRefusal(c, at, now, open) === null); // both: just before midnight the margin falls on the next day
      if (!usable.includes(true)) continue;
      const value = new Date(at.getTime() + WIB_MS).toISOString().slice(0, 16);
      times.push({ value, label: `${shortDay(at)}, ${clock(at)}` });
      if (!usable.includes(false)) forAll ??= value;
    }
    if (times.length > 0) days.push({ label: longDay(new Date(today + d * DAY_MS)), times });
  }
  return { days, first: forAll ?? days[0]?.times[0]?.value };
}

// ── What fits the courier ────────────────────────────────────────────────────

/** Whether the courier collects this COD amount (goods, shipping and COD fee together). */
export function codFits(courierCode: string, amount: number): boolean {
  const r = rulesOf(courierCode);
  return amount >= (r.codMin ?? COD_MIN) && amount <= r.codMax;
}
export const weightFits = (courierCode: string, weightKg: number) => weightKg <= (rulesOf(courierCode).maxKg ?? Infinity);
export function goodsValueFits(courierCode: string, value: number): boolean {
  const { goods } = rulesOf(courierCode);
  return !goods || (value >= goods[0] && value <= goods[1]);
}

const OTHER_COURIER = "Kirim dengan kurir lain, lalu isi resinya di pesanan ini.";
/** Why the courier would refuse this parcel, with what the seller can do about it; null when it fits. */
export function parcelRefusal(p: { courierCode: string; buyerPhone: string; weightKg: number; codAmount: number; goodsValue: number }): string | null {
  const r = rulesOf(p.courierCode);
  const who = nameOf(p.courierCode);
  const digits = p.buyerPhone.replace(/\D/g, "").length;
  if (digits < 10 || digits > 15) return `Nomor HP pembeli terdiri dari ${digits} digit, sedangkan kurir meminta 10 sampai 15 digit. Minta nomor yang benar ke pembeli, kirim paketnya dengan nomor itu, lalu isi resinya di pesanan ini.`;
  if (!weightFits(p.courierCode, p.weightKg)) return `Berat paket ${p.weightKg} kg melebihi batas ${who} (${r.maxKg} kg). ${OTHER_COURIER}`;
  if (p.codAmount > 0) {
    if (codFits(p.courierCode, p.codAmount)) return null;
    return p.codAmount > r.codMax
      ? `Nilai COD ${rp(p.codAmount)} melebihi batas ${who} (${rp(r.codMax)} per paket). Kirim dengan kurir lain yang batasnya cukup, atau batalkan pesanan ini dan minta pembeli memesan ulang dengan transfer.`
      : `Nilai COD ${rp(p.codAmount)} di bawah batas ${who} (paling sedikit ${rp(r.codMin ?? COD_MIN)}). ${OTHER_COURIER}`;
  }
  if (!goodsValueFits(p.courierCode, p.goodsValue)) return `Nilai barang ${rp(p.goodsValue)} di luar batas ${who} untuk paket tanpa COD (${rp(r.goods![0])} sampai ${rp(r.goods![1])}). ${OTHER_COURIER}`;
  return null;
}
