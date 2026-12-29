import { MENGANTAR_ENTRY_GATE_MESSAGE, mengantarRotationRecorded } from "./gate.ts";
import type { z } from "zod";
import {
  areaListSchema,
  createOrderResponseSchema,
  deleteOrdersResponseSchema,
  envelopeSchema,
  invoiceListSchema,
  labelSchema,
  orderListSchema,
  orderLookupSchema,
  payUnpaidResponseSchema,
  pickupAddressListSchema,
  pickupTimeListSchema,
  pickupTimeSchema,
  rateMapSchema,
  receiverScoreSchema,
  ticketDetailSchema,
  ticketListSchema,
  type MengantarArea,
} from "./schemas.ts";

// Server-only Mengantar client (PR-5, T-34). The API key sits in the URL path,
// so every URL is redacted before it can reach a log or an error message, and
// this module must never be imported by browser code. Write operations spend
// balance / dispatch couriers: they throw unless MENGANTAR_WRITE_ENABLED=1
// (docs/TASKS.md provider rule; the flag is never set in this repository).

const DEFAULT_BASE = "https://api-public.mengantar.com";
const DEFAULT_TIMEOUT_MS = 8_000;
const READ_ATTEMPTS = 2; // one retry for idempotent reads on network error, 429 or 5xx; not after a timeout: somebody has waited long enough, and a job has its own retries

/** Replace the key segment of a keyed URL and every other occurrence of the key, raw or URL-encoded (ADR-0013 decision 9), with a placeholder. */
export function redactUrl(url: string, apiKey?: string): string {
  let out = url.replace(/\/api\/public\/[^/?#\s"']+/g, "/api/public/**redacted**");
  if (apiKey) for (const form of new Set([apiKey, encodeURIComponent(apiKey), JSON.stringify(apiKey).slice(1, -1)])) out = out.replaceAll(form, "**redacted**");
  return out;
}

export type MengantarErrorCode =
  | "network"
  | "timeout"
  | "http"
  | "provider" // success:false envelope
  | "invalid_shape"
  | "write_disabled"
  | "entry_gate"; // Partner Secret rotation is not recorded (T-48 entry gate): no request of any kind leaves this process

/** What an answer adds to its error besides the code and the status. */
export type MengantarErrorMeta = {
  /** The answer's `Retry-After`, in milliseconds. */
  retryAfterMs?: number | undefined;
  /** The provider returned its stored answer of an earlier request with the same `idempotencyKey`. */
  replayed?: boolean | undefined;
  /** The order the courier refused (`status` "error"): it stands in the account without a waybill and was never charged. */
  refusedOrderId?: string | undefined;
};

export class MengantarError extends Error {
  readonly code: MengantarErrorCode;
  readonly status: number;
  /** Provider body with the key redacted; never contains the URL. */
  readonly body: unknown;
  /** Machine code from the provider body when present (e.g. COURIER_DISABLED, IDEMPOTENCY_REQUEST_IN_PROGRESS). */
  readonly providerCode?: string;
  readonly meta: MengantarErrorMeta;
  constructor(code: MengantarErrorCode, message: string, status = 0, body?: unknown, providerCode?: string, meta: MengantarErrorMeta = {}) {
    super(message);
    this.name = "MengantarError";
    this.code = code;
    this.status = status;
    this.body = body;
    this.providerCode = providerCode;
    this.meta = meta;
  }
}

export class MengantarWriteDisabledError extends MengantarError {
  constructor(operation: string) {
    super("write_disabled", `Mengantar write operation "${operation}" is disabled (MENGANTAR_WRITE_ENABLED is not 1).`);
    this.name = "MengantarWriteDisabledError";
  }
}

export type ClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Defaults to `process.env.MENGANTAR_WRITE_ENABLED === "1"`. Tests never set it. */
  writeEnabled?: boolean;
  /** Called per attempt with the redacted URL only. */
  onRequest?: (info: { method: string; url: string; attempt: number }) => void;
  /**
   * The T-48 entry gate (Partner Secret rotation) guards every call made with PLATFORM credentials. A call made with a seller's own key is not
   * gated by it (ADR-0013 section 8); only the seller client (`shipping/seller.ts`) passes `false`.
   */
  partnerGate?: boolean;
};

export type EstimateInput = {
  originAreaId: string;
  destinationAreaId: string;
  /** Whole kilograms, >= 1. */
  weightKg: number;
  /** COD value (goods + shipping); when set the account estimate includes `codFee`. */
  codAmount?: number;
};

type Query = Record<string, string | number | boolean | undefined>;

export class MengantarClient {
  readonly #apiKey: string;
  readonly #base: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #writeEnabled: boolean;
  readonly #onRequest?: ClientOptions["onRequest"];
  readonly #partnerGate: boolean;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("MengantarClient: apiKey is required");
    this.#apiKey = opts.apiKey;
    this.#base = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");
    this.#fetch = opts.fetchImpl ?? fetch;
    this.#timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#writeEnabled = opts.writeEnabled ?? process.env.MENGANTAR_WRITE_ENABLED === "1";
    this.#onRequest = opts.onRequest;
    this.#partnerGate = opts.partnerGate ?? true;
  }

  get writeEnabled(): boolean {
    return this.#writeEnabled;
  }

  // ── Reads (allowed against the real account) ─────────────────────────────

  /** Area search; `_id` of a row is the area id for estimates and pickup origins. */
  async searchArea(keyword: string): Promise<MengantarArea[]> {
    const k = keyword.trim();
    if (k.length < 3) return [];
    return this.#get(this.#keyed("/address/search", { keyword: k }), areaListSchema);
  }

  /** Registered pickup addresses of the platform account (`PICKUP_AUTOFILL` = area id). */
  listOrigins() {
    return this.#get(this.#keyed("/address"), pickupAddressListSchema);
  }

  /** Account estimate for all couriers: `GET /order/estimate?courier=all`. Keys are courier estimate keys. */
  estimateAll(p: EstimateInput) {
    return this.#get(
      this.#keyed("/order/estimate", {
        origin_id: p.originAreaId,
        destination_id: p.destinationAreaId,
        courier: "all",
        weight: Math.max(1, Math.round(p.weightKg)),
        COD_AMOUNT: p.codAmount,
      }),
      rateMapSchema,
    );
  }

  /** Raw 3PL tariff without account promos: `GET /api/order/allEstimate3PL` (no key in the path). */
  estimate3pl(p: Omit<EstimateInput, "codAmount">) {
    return this.#get(
      `${this.#base}/api/order/allEstimate3PL${qs({
        origin_id: p.originAreaId,
        destination_id: p.destinationAreaId,
        weight: Math.max(1, Math.round(p.weightKg)),
      })}`,
      rateMapSchema,
    );
  }

  /** Receiver delivery/RTS history for a phone number (T-35 input). */
  getReceiverScore(phone: string) {
    return this.#get(this.#keyed("/getReceiverScoreByNumberUser", { search: phone }), receiverScoreSchema);
  }

  /** Order lookup / tracking (T-39): `GET /order?order_id=…` or `?tracking_id=…`, a list with the one order and its `history`; an empty list when the account has no such order. */
  getOrder(ref: { providerOrderId?: string | null; trackingNumber?: string | null }) {
    const query = ref.providerOrderId ? { order_id: ref.providerOrderId } : { tracking_id: ref.trackingNumber ?? undefined };
    return this.#get(this.#keyed("/order", query), orderLookupSchema);
  }

  /**
   * T-115: one page of the account's orders, newest first (`GET /order`, `size` at most 100, `cursor` from the previous page). A `dateRange`
   * reaching back past six months also reads the archive (documented). The whole body is returned: `nextCursor` sits beside `data`.
   */
  listOrders(p: { size: number; cursor?: string; dateRange?: { startDate: string; endDate: string } }) {
    return this.#getRaw(this.#keyed("/order", { size: Math.min(100, Math.max(1, Math.trunc(p.size))), cursor: p.cursor, dateRange: p.dateRange && JSON.stringify(p.dateRange) }), orderListSchema);
  }

  /** T-115 (ADR-0013 decision 45): the account balance and its newest invoices (`GET /invoices`); read-only. */
  listInvoices(size: number) {
    return this.#getRaw(this.#keyed("/invoices", { size: Math.min(100, Math.max(1, Math.trunc(size))) }), invoiceListSchema);
  }

  /** The upcoming pickup times of one saved address, in the order they were added. */
  listPickupTimes(addressId: string) {
    return this.#get(this.#keyed("/time", { address: addressId }), pickupTimeListSchema);
  }

  /** The state of a label asked for with `requestLabel`. A read: it uses no Print action. */
  getLabel(labelGenerationId: string) {
    return this.#get(this.#keyed(`/label-generation/${encodeURIComponent(labelGenerationId)}`), labelSchema);
  }

  /** The newest tickets of one waybill (`GET /ticket`), last updated first. The provider lists those of the last six months and never an archived one. */
  listTickets(p: { trackingNumber: string; courier: string; size: number }) {
    return this.#get(this.#keyed("/ticket", { trackingId: p.trackingNumber, courier: p.courier, size: p.size, sort: "updatedAt", asc: -1 }), ticketListSchema);
  }
  getTicket(ticketId: string) {
    return this.#get(this.#keyed("/ticket/detail", { ticketId }), ticketDetailSchema);
  }

  // ── Writes (disabled unless MENGANTAR_WRITE_ENABLED=1) ───────────────────

  /**
   * Returns the whole response body (`batch_id`, `errors` and `ordersClosedDestination` live beside `data`), parsed loosely. `idempotencyKey`
   * (1-50 characters, header only, remembered 24 h per account) makes a resent identical request return the first answer.
   */
  async createOrder(payload: { courier: string; pickup: Record<string, unknown>; orders: Record<string, unknown>[] }, idempotencyKey?: string) {
    const body = await this.#write("createOrder", "POST", this.#keyed("/order"), payload, true, idempotencyKey ? { idempotencyKey } : undefined);
    const parsed = createOrderResponseSchema.safeParse(body);
    // An unreadable success is an unknown outcome (ADR-0013 decision 30), never a definite refusal: a typed error the booking job can classify.
    if (!parsed.success) throw new MengantarError("invalid_shape", "Mengantar create-order response shape mismatch", 200, this.#sanitize(body));
    return parsed.data;
  }
  /** Adds a pickup address, or changes the saved one with this id: fields that are not sent keep their value there, such as the map pin. */
  upsertOrigin(input: Record<string, unknown>, id?: string) {
    return id ? this.#write("upsertOrigin", "PUT", this.#keyed(`/address/${encodeURIComponent(id)}`), input) : this.#write("upsertOrigin", "POST", this.#keyed("/address"), input);
  }
  deleteAddress(id: string) {
    return this.#write("deleteAddress", "DELETE", this.#keyed("/address"), { id });
  }
  /** Adds a pickup time and returns its id. Every call adds one, also for an address, day and hour that exist: look with `listPickupTimes` first. `date` is `MM-DD-YYYY`. */
  async addPickupTime(input: { address_id: string; date: string; time: string }): Promise<string> {
    const data = await this.#write("addPickupTime", "POST", this.#keyed("/time"), input);
    const parsed = pickupTimeSchema.safeParse(data);
    if (!parsed.success) throw new MengantarError("invalid_shape", "Mengantar add-time response shape mismatch", 200, this.#sanitize(data));
    return parsed.data._id;
  }
  /** Pays the unpaid orders of one batch (a paid one is never charged twice) and returns how many were paid. Its `idempotencyKey` is separate from the create-order one. */
  async payUnpaid(batchId: string, courier?: string, idempotencyKey?: string): Promise<number> {
    const body = await this.#write("payUnpaid", "POST", this.#keyed("/order/pay-unpaid"), { batch_id: batchId, ...(courier && { courier }) }, true, idempotencyKey ? { idempotencyKey } : undefined);
    const parsed = payUnpaidResponseSchema.safeParse(body);
    if (!parsed.success) throw new MengantarError("invalid_shape", "Mengantar pay-unpaid response shape mismatch", 200, this.#sanitize(body));
    return parsed.data.data;
  }
  /**
   * Asks for the PDF label of one paid order with a waybill and returns the id to read it with. Uses one of the account's 8 Print actions per
   * minute, also when the label of the same order and format is already being made (then its id comes back, so asking twice makes one label).
   */
  async requestLabel(input: { orderId: string; courier: string; format: string }): Promise<string> {
    const parsed = labelSchema.safeParse(await this.#write("requestLabel", "POST", this.#keyed("/label-generation"), input));
    if (!parsed.success) throw new MengantarError("invalid_shape", "Mengantar label response shape mismatch", 200);
    return parsed.data.labelGenerationId;
  }
  addDropshipper(input: { name: string; phone: string }) {
    return this.#write("addDropshipper", "POST", this.#keyed("/dropshippers"), input);
  }
  /** Deletes orders of one courier by their order numbers and says how many went. Deleting an order twice does no harm: the second call finds nothing. */
  async deleteOrders(orderIds: string[], courier?: string): Promise<{ deleted: number; reasons: string[] }> {
    const body = await this.#write("deleteOrders", "DELETE", this.#keyed("/order"), { orderIds, ...(courier && { courier }) }, true);
    const parsed = deleteOrdersResponseSchema.safeParse(body);
    if (!parsed.success) throw new MengantarError("invalid_shape", "Mengantar delete-order response shape mismatch", 200, this.#sanitize(body));
    return { deleted: parsed.data.deletedCount, reasons: providerTexts(parsed.data.errorMessages).map((t) => this.#redact(t)) };
  }
  deleteBatch(id: string, courier?: string) {
    return this.#write("deleteBatch", "DELETE", this.#keyed("/batch"), { id, ...(courier && { courier }) });
  }

  // ── Internals ────────────────────────────────────────────────────────────

  #keyed(path: string, query: Query = {}): string {
    return `${this.#base}/api/public/${encodeURIComponent(this.#apiKey)}${path}${qs(query)}`;
  }

  #redact(s: string) {
    return redactUrl(s, this.#apiKey);
  }

  async #write(operation: string, method: string, url: string, body: unknown, raw = false, headers?: Record<string, string>): Promise<unknown> {
    if (!this.#writeEnabled) throw new MengantarWriteDisabledError(operation);
    return this.#request(method, url, { body, attempts: 1, raw, headers });
  }

  async #get<T>(url: string, schema: z.ZodType<T>): Promise<T> {
    const data = await this.#request("GET", url, { attempts: READ_ATTEMPTS });
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw new MengantarError("invalid_shape", `Mengantar response shape mismatch: ${this.#redact(parsed.error.issues[0]?.path.join(".") || "(root)")}`, 200, this.#sanitize(data));
    }
    return parsed.data;
  }

  /** A read whose answer carries fields beside `data` (cursor, balance): the whole body is validated. */
  async #getRaw<T>(url: string, schema: z.ZodType<T>): Promise<T> {
    const body = await this.#request("GET", url, { attempts: READ_ATTEMPTS, raw: true });
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new MengantarError("invalid_shape", `Mengantar response shape mismatch: ${this.#redact(parsed.error.issues[0]?.path.join(".") || "(root)")}`, 200, this.#sanitize(body));
    return parsed.data;
  }

  /** Returns the envelope's `data` (or the whole body when there is no envelope, or when `raw`). */
  async #request(method: string, url: string, opts: { body?: unknown; attempts: number; raw?: boolean; headers?: Record<string, string> }): Promise<unknown> {
    if (this.#partnerGate && !mengantarRotationRecorded()) throw new MengantarError("entry_gate", MENGANTAR_ENTRY_GATE_MESSAGE);
    let last: MengantarError | undefined;
    for (let attempt = 1; attempt <= opts.attempts; attempt++) {
      this.#onRequest?.({ method, url: this.#redact(url), attempt });
      try {
        return await this.#once(method, url, opts.body, opts.raw === true, opts.headers);
      } catch (err) {
        if (!(err instanceof MengantarError)) throw err;
        last = err;
        const retryable = err.code === "network" || err.status === 429 || err.status >= 500;
        if (!retryable || attempt === opts.attempts) throw err;
        await new Promise((r) => setTimeout(r, 200 * attempt));
      }
    }
    throw last!;
  }

  async #once(method: string, url: string, body: unknown, raw: boolean, headers?: Record<string, string>): Promise<unknown> {
    let res: Response;
    let text: string;
    try {
      res = await this.#fetch(url, {
        method,
        headers: { Accept: "application/json", ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      text = await res.text(); // inside the same guard: an answer that breaks off mid-body is a network failure or a timeout too, never a refusal
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      throw new MengantarError(timeout ? "timeout" : "network", timeout ? `Mengantar timed out after ${this.#timeoutMs} ms` : `Mengantar request failed: ${this.#redact(e instanceof Error ? e.message : String(e))}`);
    }
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      /* non-JSON body stays a string */
    }
    const env = envelopeSchema.safeParse(parsed);
    const envelope = env.success ? env.data : undefined;
    if (!res.ok || envelope?.success === false) {
      // `errorsFront` is the provider's wording for people, in Indonesian, one entry per problem.
      const message = providerTexts(envelope?.errorsFront).join("; ") || providerTexts(envelope?.message).join("; ") || `HTTP ${res.status}`;
      const seconds = Number(res.headers?.get("retry-after") ?? NaN);
      throw new MengantarError(res.ok ? "provider" : "http", `Mengantar: ${this.#redact(message)}`, res.status, this.#sanitize(parsed), ((c) => c && this.#redact(c))(detectCode(envelope)), {
        retryAfterMs: Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined,
        replayed: envelope?.idempotentReplayed === true || res.headers?.get("idempotent-replayed") === "true",
      });
    }
    return !raw && envelope && "data" in envelope ? envelope.data : parsed;
  }

  /** Body for errors/evidence: JSON round-trip with the key removed; never includes the URL. */
  #sanitize(body: unknown): unknown {
    if (body === undefined) return undefined;
    try {
      return JSON.parse(this.#redact(JSON.stringify(body)));
    } catch {
      return typeof body === "string" ? this.#redact(body) : undefined;
    }
  }
}

function qs(params: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** The provider's words in a string, a list, or an object that carries them in `message` or `error`. */
export function providerTexts(v: unknown): string[] {
  if (typeof v === "string") return v.trim() ? [v.trim()] : [];
  if (Array.isArray(v)) return v.flatMap(providerTexts);
  if (!v || typeof v !== "object") return [];
  const o = v as { message?: unknown; error?: unknown };
  const message = providerTexts(o.message);
  return message.length > 0 ? message : providerTexts(o.error);
}

function detectCode(env: z.infer<typeof envelopeSchema> | undefined): string | undefined {
  if (!env) return undefined;
  if (typeof env.code === "string") return env.code;
  const m = `${JSON.stringify(env.errors ?? "")} ${providerTexts(env.message).join(" ")}`.match(/\bX00[0-3]\b/);
  return m?.[0];
}
