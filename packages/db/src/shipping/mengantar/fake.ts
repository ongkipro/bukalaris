import { mengantarBooking, type BookingAdapter } from "./booking.ts";
import { MengantarClient } from "./client.ts";

// T-162: error answers of the official documentation 2.4.0 (pages "Create order" and "Pay unpaid"), kept as the provider sends them: field lists
// shortened, values the documentation's own. The local fake can give each of them, and it gives them through the real client and adapter, so a
// simulated error takes the same way through the code as a live one.

export type DocumentedAnswer = { status?: number; headers?: Record<string, string>; body: Record<string, unknown> };
const refused = (status: number, body: Record<string, unknown>, headers?: Record<string, string>): DocumentedAnswer => ({ status, ...(headers && { headers }), body: { success: false, ...body } });
/** The documented created order of courier JT. */
export const DOCUMENTED_ORDER = { _id: "6af68834ce96b86fe95821e9", ORDER_ID: "261113IBBQ4K", cnote_no: "JJ6000001911", isPaid: true, status: "active", statusCategory: "active", batch: "26111310KDX9LE", batch_id: "6af68834ce96b86fe95821d1" };
export const documentedBatch = (...data: Record<string, unknown>[]): DocumentedAnswer => ({ body: { success: true, data, batch: "26111310KDX9LE", batch_id: "6af68834ce96b86fe95821d1", courier: "JT", errors: [], ordersClosedDestination: [] } });

export const CREATE_ERRORS = {
  NOT_ALLOWED: refused(403, { message: "Not allowed" }),
  CONCURRENT_BATCH: refused(409, { message: "Sedang ada proses pembuatan order JT Premium yang berjalan. Mohon gabungkan semua order dalam 1 batch yang sama daripada mengirim beberapa batch secara bersamaan." }),
  IDEMPOTENCY_REQUEST_IN_PROGRESS: refused(409, { code: "IDEMPOTENCY_REQUEST_IN_PROGRESS", message: "The earlier request with this idempotencyKey is still being processed, retry later" }, { "Retry-After": "10" }),
  IDEMPOTENCY_REQUEST_UNRESOLVED: refused(409, { code: "IDEMPOTENCY_REQUEST_UNRESOLVED", message: "The earlier request with this idempotencyKey did not finish. Check GET /order for orders it created before sending them again with a new idempotencyKey" }),
  IDEMPOTENCY_KEY_REUSED: refused(422, { code: "IDEMPOTENCY_KEY_REUSED", message: "idempotencyKey has already been used for a different request" }),
  IDEMPOTENCY_KEY_INVALID: refused(400, { code: "IDEMPOTENCY_KEY_INVALID", message: "idempotencyKey header must not exceed 50 characters" }),
  IDEMPOTENCY_UNAVAILABLE: refused(503, { code: "IDEMPOTENCY_UNAVAILABLE", message: "Order could not be processed right now, please retry with the same idempotencyKey" }),
  REPLAYED_ERROR: refused(500, { message: "Error on createOrderFunction", idempotentReplayed: true }, { "Idempotent-Replayed": "true" }),
  /** The documentation names the field `message` of an entry and no example of its text. */
  CLOSED_DESTINATION: refused(400, { message: "No order was created: the courier cannot ship any of the orders to their destination", ordersClosedDestination: [{ message: "Tujuan tidak dilayani kurir" }] }),
  /** "One entry per problem"; the Indonesian wording of `errorsFront` has no documented example. */
  ORDER_ERRORS: refused(400, { message: "Error in orders", errors: ["orders[Siti] weight max is 50", "orders[Siti] customerPhone is invalid"], errorsFront: ["Berat maksimal 50 kg", "Nomor HP Siti tidak valid"], courier: "JT" }),
  COURIER_REFUSED: documentedBatch({ ...DOCUMENTED_ORDER, cnote_no: null, isPaid: false, status: "error", statusCategory: "error", error: "buyer address not support delivery" }),
  POS_COD: refused(403, { message: "Pos Indonesia COD is not available for this account", status: "new_seller", deliveredRate: 0, minimumDeliveredRate: 82 }),
  PICKUP_TIME: refused(400, { message: "pickup.time_id is invalid" }),
  /** Documented as "`pickup.type` is missing or not valid", without its text. */
  PICKUP_TYPE: refused(400, { message: "pickup.type is invalid" }),
} satisfies Record<string, DocumentedAnswer>;

export const PAY_ERRORS = {
  INSUFFICIENT_BALANCE: refused(400, { code: "INSUFFICIENT_BALANCE", message: "balance is not enough" }),
  NO_UNPAID_ORDERS: refused(400, { code: "NO_UNPAID_ORDERS", message: "no unpaid orders in this batch" }),
  PAY_UNPAID_FAILED: refused(400, { code: "PAY_UNPAID_FAILED", message: "Error on payUnpaid" }),
  BATCH_NOT_FOUND: refused(400, { code: "BATCH_NOT_FOUND", message: "batch not found" }),
} satisfies Record<string, DocumentedAnswer>;

/** The real client and adapter over one documented answer. */
export const answering = (a: DocumentedAnswer): BookingAdapter =>
  mengantarBooking(
    new MengantarClient({ apiKey: "simulasi", writeEnabled: true, partnerGate: false, fetchImpl: async () => new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: a.headers }) }),
    { pickupAddressId: "simulasi" },
  );
