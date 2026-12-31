import type { ProviderQuote, ShippingAdapter } from "../../payments/providers.ts";
import { z } from "zod";
import { MengantarClient } from "./client.ts";
import { DomainError } from "../../platform/scoped.ts";
import { PARTNER_DISPATCH_LOCKED_MESSAGE } from "../copy.ts";
import { deliveryTime, type CourierRate } from "./schemas.ts";

// Real ShippingAdapter over the platform-owned Mengantar account (Q-12/Q-2).
// Estimate source: the ACCOUNT estimate (`/order/estimate?courier=all` with
// COD_AMOUNT) — it is the only endpoint that shows what this account actually
// pays (account discount + COD fee). The keyless 3PL tariff has neither; see
// docs/tracks/shipping.md "Observed contract evidence".

/** Estimate-map key → buyer-facing label (docs/02 §1.1 of the Mengantar toolkit; unknown keys fall back to the key). */
export const COURIER_LABELS: Record<string, string> = {
  // No inherited keys: a courier typed into an address ("constructor") has no label.
  __proto__: null!,
  JNE: "JNE Express",
  JNECargo: "JNE Trucking (JTR)",
  SiCepat: "SiCepat Ekspres",
  SiCepatCargo: "SiCepat Cargo",
  SAP: "SAP Express",
  SAPLite: "SAP Lite",
  SapCargo: "SAP Cargo",
  iDexpress: "IDExpress",
  iDlite: "IDExpress Lite",
  iDexpressCargo: "IDExpress IDTruck",
  JT: "J&T Express",
  lion: "Lion Parcel",
  anteraja: "Anteraja",
  pos: "POS Indonesia",
  spx: "SPX Express",
};

/**
 * The courier does not take this route. The documentation explains `unsupported` (the destination) and only shows the two origin flags; by their
 * names they say the same about the pickup area, so a courier that sets one is not offered (T-162). `null` means "not flagged".
 */
export const routeUnsupported = (rate: CourierRate) => rate.unsupported === true || rate.unsupportedOriginSpx === true || rate.unsupportedOriginSicepat === true;

/** Hours (WIB) a courier collects on one day: from `from` until before `to`. */
export type PickupWindow = { day: string; from: string; to: string };
const hour = z.string().regex(/^\d{2}:\d{2}$/);
const pickupSchedule = z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.array(z.looseObject({ start: hour, end: hour })));
/**
 * The pickup slots an estimate says are open. Undefined when it says nothing readable, which is never the same as nothing being open (an empty list).
 * The documentation names no time zone for `start` and `end`; every other pickup time of the provider is a Jakarta wall clock, so these are read as one.
 */
export function pickupWindowsOf(rate: CourierRate | undefined): PickupWindow[] | undefined {
  const parsed = pickupSchedule.safeParse(rate?.pickupSchedule);
  if (!parsed.success) return undefined;
  return Object.entries(parsed.data).flatMap(([day, slots]) => slots.map((s) => ({ day, from: s.start, to: s.end > s.start ? s.end : "24:00" }))); // a slot may end at midnight
}

/**
 * One estimate entry → provider quote. Cost basis (observed 2026-10-06):
 * `estimatedSpecialPrice` = discounted tariff + `codFee`; prepaid cost = that minus `codFee`.
 * Returns null for entries without a price or cargo services below their minimum weight.
 */
export function toProviderQuote(key: string, rate: CourierRate, weightKg: number): ProviderQuote | null {
  const codCost = rate.estimatedSpecialPrice ?? rate.estimatedPrice ?? rate.price;
  if (codCost === undefined) return null;
  const min = (rate as { minimumWeightCargo?: unknown }).minimumWeightCargo;
  if (typeof min === "number" && weightKg < min) return null;
  const toIdr = (n: number) => Math.max(0, Math.round(n));
  return {
    courier: key,
    label: COURIER_LABELS[key] ?? key,
    etd: deliveryTime(rate),
    unsupported: routeUnsupported(rate),
    unsupportedCod: rate.unsupported_cod === true,
    providerCost: toIdr(codCost - (rate.codFee ?? 0)),
    providerCostCod: toIdr(codCost),
  };
}

export function mengantarAdapter(client: MengantarClient): ShippingAdapter {
  return {
    async searchArea(keyword) {
      const rows = await client.searchArea(keyword);
      return rows.map((a) => ({
        id: a._id,
        label: [a.SUBDISTRICT_NAME, a.DISTRICT_NAME, a.CITY_NAME, a.PROVINCE_NAME].filter(Boolean).join(", ") + (a.ZIP_CODE ? ` ${a.ZIP_CODE}` : ""),
      }));
    },
    async estimate(input) {
      if (input.shippingAccountKind === "partner_managed") throw new DomainError("awaiting_account", PARTNER_DISPATCH_LOCKED_MESSAGE);
      const map = await client.estimateAll(input);
      return Object.entries(map)
        .map(([key, rate]) => toProviderQuote(key, rate, input.weightKg))
        .filter((q): q is ProviderQuote => q !== null);
    },
  };
}

/** Real adapter when the platform credentials are present in the process env (never in `.env` files); otherwise null. */
export function mengantarFromEnv(env: NodeJS.ProcessEnv = process.env): ShippingAdapter | null {
  if (!env.MENGANTAR_API_KEY) return null;
  return mengantarAdapter(new MengantarClient({ apiKey: env.MENGANTAR_API_KEY, baseUrl: env.MENGANTAR_BASE_URL }));
}
