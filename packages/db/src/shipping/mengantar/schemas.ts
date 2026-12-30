import { z } from "zod";

// Response shapes observed against the real API (docs/tracks/shipping.md,
// "Observed contract evidence"). Every object is `loose`: unknown fields are
// kept, only the fields this package reads are typed.

/** Standard envelope. `data` is validated per operation. `errorsFront` (Indonesian) and `errors` (English) hold one entry per problem. */
export const envelopeSchema = z.looseObject({
  success: z.boolean().optional(),
  data: z.unknown().optional(),
  message: z.unknown().optional(),
  errorsFront: z.unknown().optional(),
  code: z.unknown().optional(),
  idempotentReplayed: z.unknown().optional(),
});

/** One row of `GET /address/search`. `_id` is the AREA id used as origin/destination. */
export const areaSchema = z.looseObject({
  _id: z.string().min(1),
  PROVINCE_NAME: z.string().optional(),
  CITY_NAME: z.string().optional(),
  DISTRICT_NAME: z.string().optional(),
  SUBDISTRICT_NAME: z.string().optional(),
  ZIP_CODE: z.string().optional(),
});
export const areaListSchema = z.array(areaSchema);
export type MengantarArea = z.infer<typeof areaSchema>;

/** One pickup address of `GET /address`. `PICKUP_AUTOFILL` is the area id; PIC name/phone are not read. */
export const pickupAddressSchema = z.looseObject({
  _id: z.string().min(1),
  PICKUP_NAME: z.string().optional(),
  PICKUP_AUTOFILL: z.string().optional(),
});
export const pickupAddressListSchema = z.array(pickupAddressSchema);

/** One courier entry of an estimate map. ETD and price breakdown are optional per courier. */
export const courierRateSchema = z.looseObject({
  price: z.number().optional(),
  estimatedPrice: z.number().optional(),
  estimatedSpecialPrice: z.number().optional(),
  codFee: z.number().optional(),
  discount: z.number().optional(),
  unsupported: z.boolean().nullish(),
  unsupported_cod: z.boolean().nullish(),
  unsupportedOriginSpx: z.boolean().nullish(),
  unsupportedOriginSicepat: z.boolean().nullish(),
  /** Read by `deliveryTime`. Unchecked here, like the schedule below: an odd delivery time never costs the buyer a courier. */
  estimate_delivery: z.unknown().optional(),
  estimatedDate: z.unknown().optional(),
  /** SPX only: read by `pickupWindowsOf`. Unchecked here, so an unexpected form never costs the checkout its rates. */
  pickupSchedule: z.unknown().optional(),
});
export type CourierRate = z.infer<typeof courierRateSchema>;
/**
 * `courier=all` and the 3PL estimate return a map keyed by courier estimate key, not an array. Each entry is read by itself: one that cannot be read
 * is left out, so it never hides the other couriers. Entries of which none can be read are an unreadable answer, not a route without couriers.
 */
export const rateMapSchema = z.record(z.string(), z.unknown()).transform((map, ctx) => {
  const entries = Object.entries(map);
  const rates = entries.flatMap(([key, entry]): [string, CourierRate][] => {
    const rate = courierRateSchema.safeParse(entry);
    return rate.success ? [[key, rate.data]] : [];
  });
  if (entries.length > 0 && rates.length === 0) ctx.addIssue({ code: "custom", message: "no readable courier entry" });
  return Object.fromEntries(rates);
});

/**
 * The delivery time of an estimate entry in Indonesian ("1–2 hari"), from the first of its two fields that names one. The provider writes it in several
 * forms and languages, and "-" or "undefined" when it has none; anything that is not a number of days is left out, never shown as it came.
 */
export function deliveryTime(rate: Pick<CourierRate, "estimate_delivery" | "estimatedDate">): string | undefined {
  for (const text of [rate.estimate_delivery, rate.estimatedDate]) {
    const m = typeof text === "string" ? /^\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:days?|hari)\s*$/i.exec(text) : null;
    if (!m) continue;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (to >= Math.max(from, 1)) return from === to ? `${to} hari` : `${from}–${to} hari`;
  }
  return undefined;
}

/** `GET /getReceiverScoreByNumberUser`: shape is account-specific; keep it loose. */
export const receiverScoreSchema = z.looseObject({}).nullable();

/**
 * One created order of `POST /order` (`data[]`, official documentation 2.4.0). `cnote_no` is null or empty while the order is unpaid
 * (`isPaid` false: the balance was short) or when the courier refused it (`status` "error" with its message in `error`).
 */
export const createdOrderSchema = z.looseObject({
  ORDER_ID: z.string().optional(),
  cnote_no: z.string().nullish(),
  status: z.string().optional(),
  statusCategory: z.string().optional(),
  isPaid: z.boolean().optional(),
  batch_id: z.string().optional(),
  batch: z.string().optional(),
  error: z.unknown().optional(),
});
export const createOrderResponseSchema = z.looseObject({
  success: z.boolean().optional(),
  batch: z.string().optional(),
  batch_id: z.string().optional(),
  courier: z.string().optional(),
  errors: z.array(z.unknown()).optional(),
  data: z.array(createdOrderSchema).optional(),
  /** Orders that were NOT created because the courier cannot ship them to their destination; they are never in `data`. */
  ordersClosedDestination: z.array(z.unknown()).optional(),
});
export type CreatedOrder = z.infer<typeof createdOrderSchema>;

/**
 * `POST /order/pay-unpaid`, two documented shapes: JNE, SiCepat, Sap, iDexpress and JT answer the number of paid orders in `data`; lion,
 * anteraja, pos and spx answer `{ cnote_no, count }` there. 0 means that nothing was left to pay.
 */
export const payUnpaidResponseSchema = z.looseObject({ data: z.union([z.number(), z.looseObject({ count: z.number() }).transform((d) => d.count)]) });

/** One upcoming pickup time of `GET /time`: `date` is the Jakarta date and hour written as if it were UTC, in milliseconds. */
export const pickupTimeListSchema = z.array(z.looseObject({ _id: z.string().min(1), date: z.number(), time: z.string() }));
/** `POST /time` answers the new pickup time with its id. */
export const pickupTimeSchema = z.looseObject({ _id: z.string().min(1) });

/** `POST /label-generation` and `GET /label-generation/{id}`: `downloadUrl` only when `COMPLETED`, `errorMessage` only when `FAILED`. */
export const labelSchema = z.looseObject({ labelGenerationId: z.string().min(1), status: z.string(), downloadUrl: z.string().nullish(), errorMessage: z.string().nullish() });

/** One tracked order of `GET /order` (openapi `TrackingInfo`); only the fields read are typed. */
export const trackingInfoSchema = z.looseObject({
  ORDER_ID: z.string().optional(),
  cnote_no: z.string().nullish(),
  status: z.string().optional(),
  statusCategory: z.string().optional(),
  isPaid: z.boolean().optional(),
  /** T-115: when the provider last changed the status (documented in the `GET /order` example); orders two reads. */
  lastStatusChange: z.string().optional(),
  history: z.array(z.looseObject({ date: z.string().optional(), desc: z.string().optional() })).optional(),
});
export type TrackingInfo = z.infer<typeof trackingInfoSchema>;
/** `GET /order` by order or tracking number: a list, empty when the account has no such order (a deleted order is never listed). `firstOrder` reads it. */
export const orderLookupSchema = z.unknown();

/** The answer of `DELETE /order`. A success may have deleted nothing: only the count says what happened. */
export const deleteOrdersResponseSchema = z.looseObject({ deletedCount: z.number(), errorMessages: z.unknown().optional() });

/** One ticket of `GET /ticket`; only the fields shown are typed. */
export const ticketSchema = z.looseObject({
  ticketId: z.string().min(1),
  type: z.string().nullish(),
  category: z.string().nullish(),
  status: z.string().nullish(),
  claimResult: z.string().nullish(),
  claimAmount: z.number().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
});
export const ticketListSchema = z.array(ticketSchema);
/** `GET /ticket/detail`: the ticket with its conversation, oldest first. */
export const ticketDetailSchema = ticketSchema.extend({
  messages: z.array(z.looseObject({ from: z.string().nullish(), message: z.string().nullish(), attachments: z.array(z.unknown()).nullish(), createdAt: z.string().nullish() })),
});
export type ProviderTicket = z.infer<typeof ticketDetailSchema>;

/** The proof of delivery of one order looked up by its number: most couriers fill `proofHistory`, JNE names the photo on the delivered entry of `history`. */
export const orderProofSchema = z.looseObject({
  history: z.array(z.looseObject({ date: z.string().nullish(), proofUrl: z.string().nullish() })).nullish(),
  proofHistory: z.array(z.looseObject({ status: z.string().nullish(), date: z.string().nullish(), photo: z.string().nullish(), video: z.string().nullish() })).nullish(),
});

/** T-115: one page of `GET /order` (list form: no `history`), newest first, with the opaque `nextCursor` ("" on the last page). */
export const orderListSchema = z.looseObject({
  data: z.array(z.looseObject({ ORDER_ID: z.string().optional(), cnote_no: z.string().nullish(), status: z.string().optional(), statusCategory: z.string().optional(), createdAt: z.string().optional() })).optional(),
  nextCursor: z.string().nullish(),
});
export type OrderListPage = z.infer<typeof orderListSchema>;

/** T-115 (ADR-0013 decision 45): one page of `GET /invoices` with the account balance beside it (documented example). */
export const invoiceListSchema = z.looseObject({
  data: z.array(z.looseObject({ inv_number: z.string().optional(), type: z.string().optional(), status: z.string().optional(), amount: z.number().optional(), total: z.number().optional(), createdAt: z.string().optional() })).optional(),
  balance: z.number().nullish(),
  nextCursor: z.string().nullish(),
});
export type InvoiceListPage = z.infer<typeof invoiceListSchema>;
