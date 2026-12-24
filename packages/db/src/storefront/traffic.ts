import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { jakartaDate } from "../billing/period.ts";
import { isCatalogId } from "../seller/commerce/catalog.ts";
import { product } from "../schema.ts";
import type { StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { productTrafficDaily, storeTrafficDaily, TRAFFIC_DEVICES, TRAFFIC_SOURCES, type TrafficDevice, type TrafficSource } from "./schema-traffic.ts";

// The store's own visit counters (T-180, D-96): daily totals, never a visitor. The browser keeps the visit (one tab session, `components/visit-counter.tsx`)
// and reports each step once; this module only adds one to a total. A public endpoint feeds it, so no money, commission or bill may read these numbers.

export const TRAFFIC_STEPS = ["visit", "product", "cart", "checkout"] as const;
export type TrafficStep = (typeof TRAFFIC_STEPS)[number];

const trafficInput = z
  .strictObject({
    step: z.enum(TRAFFIC_STEPS),
    source: z.enum(TRAFFIC_SOURCES),
    device: z.enum(TRAFFIC_DEVICES),
    /** Public catalog id of the product, for the steps `product` and `cart`. */
    product: z.string().refine(isCatalogId).optional(),
    /** The visit already counted this step (a second product): only the product's own total rises. */
    again: z.boolean().default(false),
  })
  .refine((v) => (v.step === "product" || v.step === "cart") === (v.product !== undefined) && (!v.again || v.product !== undefined));

/** One call adds one to the step's total and, with a product, one to the product's. A product that is not on sale in this store is ignored. Returns whether it counted. */
export async function recordTraffic(scope: StorefrontScope, raw: unknown, now = new Date()): Promise<boolean> {
  const input = trafficInput.parse(raw);
  const { storeId } = scope;
  const day = jakartaDate(now);
  return inStore(scope, async ({ exec }) => {
    if (input.product) {
      const [p] = await exec
        .select({ id: product.id })
        .from(product)
        .where(and(eq(product.storeId, storeId), eq(product.catalogId, input.product), eq(product.status, "active")));
      if (!p) return false;
      const col = input.step === "product" ? "views" : "cartAdds";
      await exec
        .insert(productTrafficDaily)
        .values({ storeId, day, productId: p.id, [col]: 1 })
        .onConflictDoUpdate({ target: [productTrafficDaily.storeId, productTrafficDaily.day, productTrafficDaily.productId], set: { [col]: sql`${productTrafficDaily[col]} + 1` } });
    }
    if (!input.again) {
      const col = ({ visit: "visits", product: "productVisits", cart: "cartVisits", checkout: "checkoutVisits" } as const)[input.step];
      await exec
        .insert(storeTrafficDaily)
        .values({ storeId, day, source: input.source, device: input.device, [col]: 1 })
        .onConflictDoUpdate({
          target: [storeTrafficDaily.storeId, storeTrafficDaily.day, storeTrafficDaily.source, storeTrafficDaily.device],
          set: { [col]: sql`${storeTrafficDaily[col]} + 1` },
        });
    }
    return true;
  });
}

/** The source word a buyer's browser sends with a new cart: one of the list, anything else is "not known". */
export const trafficSource = (raw: unknown): TrafficSource | null => TRAFFIC_SOURCES.find((s) => s === raw) ?? null;

/** Coarse device class; the browser string is read here and not kept. An iPad that calls itself a Mac counts as a desktop. */
export function trafficDevice(userAgent: string): TrafficDevice {
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(userAgent)) return "tablet";
  return /Mobi|iPhone|iPod|Android/i.test(userAgent) ? "phone" : "desktop";
}

/** Programs that say so themselves, link previews included; no browser string at all counts as one. A CUBOT is a phone. */
export const isBot = (userAgent: string | null): boolean =>
  !userAgent || /(?<!\bcu)bot(?:\b|_)|crawl|spider|slurp|preview|facebookexternalhit|^whatsapp\/|headless|lighthouse|pingdom|curl\/|wget\/|python|axios|node-fetch|okhttp|java\//i.test(userAgent);
