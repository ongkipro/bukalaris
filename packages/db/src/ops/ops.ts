// M2 track module (see AGENTS.md "Parallel tracks"): Log System sink, query
// service (PR-11, OBS-5). Platform capability checks live in capabilities.ts (T-60).
import { and, desc, eq, gte, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { auditLog } from "../schema.ts";
import { LOG_LEVELS, systemLog, type LogLevel } from "./schema-ops.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { DomainError, type OperatorScope } from "../platform/scoped.ts";
export { LOG_LEVELS, type LogLevel } from "./schema-ops.ts";

// ---------------------------------------------------------------------------
// Redaction (SEC-5, OBS signal contract). Allowlist: only these structured keys
// ever reach stdout or the sink; anything else (passwords, tokens, cookies,
// addresses, phones, raw payloads) is dropped by construction, not by pattern.
// ---------------------------------------------------------------------------
export const LOG_FIELD_ALLOWLIST = [
  "module",
  "operation",
  "page_id",
  "store_id",
  "order_id", // an internal reference for correlation (OBS-2, T-152); never the buyer's order link or token
  "request_id",
  "code",
  "route",
  "method",
  "status",
  "outcome",
  "provider",
  "duration_ms",
  "error_name",
  "digest",
  "suppressed", // T-153: events of the same key the sink skipped before this one (SinkThrottle)
] as const;
const ALLOWED = new Set<string>(LOG_FIELD_ALLOWLIST);
const TEXT_MAX = 500;

/** Free text may still carry secrets (connection strings, phone numbers, query params); scrub known shapes and cap length. */
export function scrubText(input: unknown, max = TEXT_MAX): string {
  const s = typeof input === "string" ? input : input == null ? "" : String(input);
  return s
    .replace(/\bparams:[\s\S]*$/i, "") // drizzle "Failed query: … params: …" carries bound values
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"']+/gi, "[url]") // URLs may embed credentials/query strings
    .replace(/\b(bearer|basic)\s+[a-z0-9._~+/=-]+/gi, "$1 [redacted]")
    .replace(/\b(password|passwd|secret|token|api[_-]?key|otp|cookie|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{40,}\b/g, "[credential]") // long mixed letter-digit runs look like keys or tokens
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[digits]") // phone numbers, NIK, NPWP, bank account numbers (8+ digit runs, PRIV-9), card-like runs
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
/** Structured identifiers (ids, codes, route templates) are kept verbatim, only normalized and capped. */
const clip = (v: unknown, max: number) => String(v).replace(/\s+/g, " ").trim().slice(0, max);

export type LogFields = Record<string, unknown>;
/** Keep allowlisted keys with scalar values; scrub string values. */
export function sanitizeFields(fields: LogFields): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!ALLOWED.has(k) || v == null) continue;
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = clip(v, 200);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Page/module map (ARCH-5 subset). Route templates come from Next's routePath;
// a miss is reported as "mapping unavailable", never inferred from stack text.
// ---------------------------------------------------------------------------
export const MODULE_MAP: Record<string, { pageId: string; label: string }> = {
  "admin.stores": { pageId: "SA-02", label: "Owner console · daftar toko" },
  "admin.store": { pageId: "SA-03", label: "Owner console · detail toko" },
  "admin.logs": { pageId: "SA-05", label: "Owner console · Log System" },
  "admin.logs.detail": { pageId: "SA-06", label: "Owner console · detail log" },
  "admin.shipping": { pageId: "SA-07", label: "Owner console · margin ongkir" },
  "admin.overview": { pageId: "SA-14", label: "Owner console · ringkasan" },
  "admin.approvals": { pageId: "SA-28", label: "Owner console · persetujuan" },
  "admin.settings": { pageId: "SA-34", label: "Owner console · pengaturan platform" },
  "admin.providers": { pageId: "SA-35", label: "Owner console · kesehatan provider" },
  "admin.ops": { pageId: "SA-36", label: "Owner console · kesehatan sistem" },
  "admin.audit": { pageId: "SA-37", label: "Owner console · audit" },
  "admin.issues": { pageId: "SA-50", label: "Owner console · laporan masalah" },
  "admin.affiliates": { pageId: "SA-55", label: "Owner console · tunggakan afiliasi" },
  auth: { pageId: "AU-01", label: "Masuk" },
  "auth.recovery": { pageId: "AU-02", label: "Pemulihan kata sandi" },
  "auth.invite": { pageId: "AU-04", label: "Undangan anggota" },
  "auth.security": { pageId: "AU-05", label: "Keamanan akun (MFA)" },
  "affiliate.overview": { pageId: "AF-01", label: "Portal afiliasi · ringkasan" },
  "affiliate.links": { pageId: "AF-03", label: "Portal afiliasi · tautan & kode" },
  "affiliate.profile": { pageId: "AF-06", label: "Portal afiliasi · profil & rekening" },
  "affiliate.login": { pageId: "AF-09", label: "Portal afiliasi · masuk" },
  "affiliate.apply": { pageId: "AF-11", label: "Portal afiliasi · pendaftaran" },
  "seller.overview": { pageId: "SC-01", label: "Seller Admin · ringkasan" },
  "seller.products": { pageId: "SC-02", label: "Seller Admin · produk" },
  "seller.inventory": { pageId: "SC-04", label: "Seller Admin · inventaris" },
  "seller.collections": { pageId: "SC-05", label: "Seller Admin · koleksi" },
  "seller.pages": { pageId: "SC-07", label: "Seller Admin · halaman" },
  "seller.settings": { pageId: "SC-10", label: "Seller Admin · pengaturan" },
  "seller.orders": { pageId: "SC-12", label: "Seller Admin · pesanan" },
  "seller.landing": { pageId: "SC-14", label: "Seller Admin · landing page" },
  "seller.members": { pageId: "SC-19", label: "Seller Admin · anggota" },
  "seller.channels": { pageId: "SC-21", label: "Seller Admin · channel headless" },
  "seller.shipping": { pageId: "SC-22", label: "Seller Admin · pengiriman" },
  "seller.marketing": { pageId: "SC-23", label: "Seller Admin · pemasaran" },
  "seller.privacy": { pageId: "SC-24", label: "Seller Admin · data pembeli" },
  "seller.affiliates": { pageId: "SC-30", label: "Seller Admin · afiliasi" },
  "storefront.catalog": { pageId: "SF-01", label: "Etalase · produk" },
  "storefront.collection": { pageId: "SF-02", label: "Etalase · koleksi" },
  "storefront.search": { pageId: "SF-03", label: "Etalase · pencarian" },
  "storefront.product": { pageId: "SF-04", label: "Etalase · detail produk" },
  "storefront.page": { pageId: "SF-05", label: "Etalase · halaman" },
  "storefront.cart": { pageId: "SF-06", label: "Etalase · keranjang" },
  "storefront.landing": { pageId: "SF-09", label: "Landing page" },
  "storefront.media": { pageId: "HTTP-13", label: "Media etalase" },
  checkout: { pageId: "SF-07", label: "Checkout" },
  "checkout.confirmation": { pageId: "SF-08", label: "Konfirmasi pesanan" },
  "checkout.handoff": { pageId: "HTTP-12", label: "Checkout handoff" },
  "checkout.handoff.invalid": { pageId: "SF-10", label: "Handoff tidak valid" },
  "order.status": { pageId: "SF-11", label: "Status pesanan pembeli" },
  "api.storefront": { pageId: "HTTP-05", label: "Storefront API v1" },
  "api.signals": { pageId: "HTTP-04", label: "Sinyal iklan (browser)" },
  "api.payments": { pageId: "HTTP-17", label: "Callback pembayaran" },
  "api.shipping": { pageId: "HTTP-26", label: "Webhook status paket" }, // T-115
  "api.referral": { pageId: "HTTP-27", label: "Tautan afiliasi (penangkap klik)" },
  feeds: { pageId: "HTTP-15", label: "Feed katalog" },
  "api.health": { pageId: "HTTP-02", label: "Health/readiness" },
  "api.www": { pageId: "HTTP-33", label: "Pengalihan WWW" },
};
// Longest prefix first: the first match wins.
const ROUTE_PREFIXES: [string, string][] = [
  ["/admin/logs/[id]", "admin.logs.detail"],
  ["/admin/approvals", "admin.approvals"],
  ["/admin/settings/providers", "admin.providers"],
  ["/admin/settings", "admin.settings"],
  ["/admin/ops", "admin.ops"],
  ["/admin/audit", "admin.audit"],
  ["/admin/issues", "admin.issues"],
  ["/admin/logs", "admin.logs"],
  ["/admin/stores/[id]", "admin.store"],
  ["/admin/stores/new", "admin.store"],
  ["/admin/stores", "admin.stores"],
  ["/admin/shipping", "admin.shipping"],
  ["/admin/affiliates", "admin.affiliates"],
  ["/admin", "admin.overview"],
  ["/affiliate/login", "affiliate.login"],
  ["/affiliate/apply", "affiliate.apply"],
  ["/affiliate/links", "affiliate.links"],
  ["/affiliate/profile", "affiliate.profile"],
  ["/affiliate", "affiliate.overview"],
  ["/login", "auth"],
  ["/api/auth", "auth"],
  ["/account/recovery", "auth.recovery"],
  ["/account/support-recovery", "auth.recovery"],
  ["/account/security", "auth.security"],
  ["/invite", "auth.invite"],
  ["/seller/products", "seller.products"],
  ["/seller/inventory", "seller.inventory"],
  ["/seller/collections", "seller.collections"],
  ["/seller/pages", "seller.pages"],
  ["/seller/settings", "seller.settings"],
  ["/seller/orders", "seller.orders"],
  ["/seller/landing-pages", "seller.landing"],
  ["/seller/members", "seller.members"],
  ["/seller/channels", "seller.channels"],
  ["/seller/shipping", "seller.shipping"],
  ["/seller/marketing", "seller.marketing"],
  ["/seller/privacy", "seller.privacy"],
  ["/seller/affiliates", "seller.affiliates"],
  ["/seller", "seller.overview"],
  ["/s/[store]/cart", "storefront.cart"],
  ["/s/[store]/collections", "storefront.collection"],
  ["/s/[store]/search", "storefront.search"],
  ["/s/[store]/products", "storefront.product"],
  ["/s/[store]/pages", "storefront.page"],
  ["/s/[store]/lp", "storefront.landing"],
  ["/s/[store]/media", "storefront.media"],
  ["/s/[store]", "storefront.catalog"],
  ["/checkout/confirmation", "checkout.confirmation"],
  ["/checkout/h/invalid", "checkout.handoff.invalid"],
  ["/checkout/h", "checkout.handoff"],
  ["/checkout", "checkout"],
  ["/o", "order.status"],
  ["/api/storefront", "api.storefront"],
  ["/api/signals", "api.signals"],
  ["/api/payments", "api.payments"],
  ["/api/shipping", "api.shipping"],
  ["/r", "api.referral"],
  ["/feeds", "feeds"],
  ["/api/health", "api.health"],
  ["/api/ready", "api.health"],
  ["/api/internal/www-redirect", "api.www"],
];
/** Module for a Next route template such as `/app/s/[store]/page` or `/s/[store]`. Unknown → "unknown". */
export function moduleForRoute(routePath: string | undefined): string {
  const p = (routePath ?? "").replace(/^\/app/, "").replace(/\/\([^/)]+\)/g, "").replace(/\/(page|route|layout)$/, "") || "/";
  return ROUTE_PREFIXES.find(([prefix]) => p === prefix || p.startsWith(`${prefix}/`))?.[1] ?? "unknown";
}

// ---------------------------------------------------------------------------
// Sink write (no actor: errors are recorded by the server boundary itself).
// ---------------------------------------------------------------------------
export type LogEventInput = {
  level: LogLevel;
  message: unknown;
  module?: string;
  environment?: string;
  release?: string | null;
  time?: Date;
  fields?: LogFields;
};

export function sanitizeEvent(input: LogEventInput) {
  const f = sanitizeFields(input.fields ?? {});
  const str = (k: string) => (typeof f[k] === "string" ? (f[k] as string) : undefined);
  const storeId = Number(f.store_id);
  return {
    time: input.time ?? new Date(),
    level: LOG_LEVELS.includes(input.level) ? input.level : "error",
    module: clip(input.module ?? str("module") ?? "unknown", 100) || "unknown",
    operation: str("operation")?.slice(0, 100) ?? null,
    pageId: str("page_id")?.slice(0, 32) ?? MODULE_MAP[input.module ?? ""]?.pageId ?? null,
    storeId: Number.isSafeInteger(storeId) && storeId > 0 ? storeId : null,
    requestId: str("request_id")?.slice(0, 128) ?? null,
    code: str("code")?.slice(0, 100) ?? str("digest")?.slice(0, 100) ?? str("error_name")?.slice(0, 100) ?? null,
    message: scrubText(input.message) || "(tanpa pesan)",
    route: str("route")?.slice(0, 200) ?? null,
    environment: clip(input.environment ?? "development", 32) || "development",
    release: input.release ? clip(input.release, 64) : null,
    fields: f,
  };
}

/**
 * T-153 (OBS-5, "diagnostic backpressure must not block commerce"): a per-process bound on sink writes for one event key. Without it a
 * flood of identical events, for example unauthenticated POSTs that the public webhook routes refuse, became one database write each
 * on the app pool. Every event still reaches stdout; the sink keeps at most `perWindow` events of a key per window, and the next
 * event it does keep carries the number it skipped in between. Skipped events are carried into the next window only: a key that does
 * not come back by then is dropped with its count, so a count never lands more than one window late and a key that never recurs
 * cannot hold a slot (review of T-153). Under a flood the sink is therefore a lower bound; stdout keeps every event.
 */
export class SinkThrottle {
  private window = -1;
  private keys = new Map<string, { written: number; skipped: number; skippedIn: number }>();
  private readonly perWindow: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  constructor(perWindow = 20, windowMs = 60_000, maxKeys = 500) {
    this.perWindow = perWindow;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  /** `write: false` skips the sink. `suppressed` is the count to record on this write (0 when nothing was skipped). */
  take(key: string, now: number): { write: boolean; suppressed: number } {
    const w = Math.floor(now / this.windowMs);
    if (w !== this.window) {
      this.window = w;
      // Only keys that skipped events in the window just ended survive the change, so their next write still reports them.
      for (const [k, c] of this.keys) if (c.skipped && c.skippedIn === w - 1) c.written = 0; else this.keys.delete(k);
    }
    let c = this.keys.get(key);
    if (!c) {
      // lazy: past maxKeys keys held at once (this window's and those carried from the last) the event goes to stdout only and is
      // not counted; raise maxKeys if that is seen.
      if (this.keys.size >= this.maxKeys) return { write: false, suppressed: 0 };
      c = { written: 0, skipped: 0, skippedIn: w };
      this.keys.set(key, c);
    }
    if (c.written >= this.perWindow) {
      c.skipped++;
      c.skippedIn = w;
      return { write: false, suppressed: 0 };
    }
    c.written++;
    const suppressed = c.skipped;
    c.skipped = 0;
    return { write: true, suppressed };
  }

  /** The input to store for this event, with `suppressed` when events of its key were skipped before it; null when the sink skips it. */
  admit(input: LogEventInput, e: { level: string; module: string; operation: string | null; code: string | null; time: Date } = sanitizeEvent(input)): LogEventInput | null {
    const gate = this.take(`${e.level}|${e.module}|${e.operation ?? ""}|${e.code ?? ""}`, e.time.getTime());
    if (!gate.write) return null;
    return gate.suppressed ? { ...input, fields: { ...input.fields, suppressed: gate.suppressed } } : input;
  }
}

/** The events a set of `system_log` rows stands for: each row plus the events the sink throttle skipped before it (T-153). */
export const LOGGED_EVENTS = sql`sum(1 + case when jsonb_typeof(fields->'suppressed') = 'number' then (fields->>'suppressed')::numeric else 0 end)`;

/** Persist one sanitized event. Callers must treat failures as non-fatal (a diagnostic outage never breaks commerce). */
export async function recordLogEvent(exec: Executor, input: LogEventInput): Promise<number> {
  const [row] = await exec.insert(systemLog).values(sanitizeEvent(input)).returning({ id: systemLog.id });
  return row!.id;
}

// ---------------------------------------------------------------------------
// Query service (listSystemLogs / getSystemLog). Filters are allowlisted and
// bounded; every read writes an access audit row (IAM-5) to audit_log, kept
// apart from the diagnostic stream so a read never lists itself.
// ---------------------------------------------------------------------------
export const MAX_RANGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RANGE_MS = 60 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v == null ? undefined : v), s.optional());

export const logFilters = z.object({
  level: optional(z.enum(LOG_LEVELS)),
  module: optional(z.string().regex(/^[a-z0-9._-]{1,100}$/i, "Modul tidak valid.")),
  requestId: optional(z.string().regex(ID_RE, "Request ID tidak valid.")),
  storeId: optional(z.coerce.number().int().positive("Store ID tidak valid.")),
  from: optional(z.coerce.date()),
  to: optional(z.coerce.date()),
  cursor: optional(z.string().regex(/^\d{1,16}$/, "Kursor tidak valid.")),
  limit: optional(z.coerce.number().int().min(1).max(200)),
});
export type LogFilters = z.infer<typeof logFilters>;

function normalizeRange(f: LogFilters) {
  const to = f.to ?? new Date();
  const from = f.from ?? new Date(to.getTime() - DEFAULT_RANGE_MS);
  if (!(from < to)) throw new DomainError("invalid_range", "Rentang waktu tidak valid: 'dari' harus sebelum 'sampai'.");
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) throw new DomainError("range_too_wide", "Rentang waktu maksimal 24 jam.");
  return { from, to };
}

export type LogEvent = typeof systemLog.$inferSelect;

export async function listSystemLogs(op: OperatorScope, raw: unknown) {
  await requirePlatformCap(op, "logs.read");
  const f = logFilters.parse(raw);
  const { from, to } = normalizeRange(f);
  const limit = f.limit ?? 50;
  const conds = [gte(systemLog.time, from), lte(systemLog.time, to)];
  if (f.level) conds.push(eq(systemLog.level, f.level));
  if (f.module) conds.push(eq(systemLog.module, f.module));
  if (f.requestId) conds.push(eq(systemLog.requestId, f.requestId));
  if (f.storeId) conds.push(eq(systemLog.storeId, f.storeId));
  // Cursor = id of the last row seen; ordering is (time desc, id desc), so continue strictly after it.
  if (f.cursor) {
    const c = Number(f.cursor);
    const t = sql`(select time from system_log where id = ${c})`;
    conds.push(or(lt(systemLog.time, t), and(eq(systemLog.time, t), lt(systemLog.id, c)))!);
  }
  const rows = await op.exec
    .select()
    .from(systemLog)
    .where(and(...conds))
    .orderBy(desc(systemLog.time), desc(systemLog.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  const filters = { level: f.level, module: f.module, requestId: f.requestId, storeId: f.storeId, from: from.toISOString(), to: to.toISOString() };
  await op.exec.insert(auditLog).values({
    actorUserId: op.userId,
    storeId: f.storeId ?? null,
    action: "logs.list",
    reason: JSON.stringify(filters),
  });
  return { items, nextCursor: rows.length > limit ? String(items.at(-1)!.id) : null, from, to };
}

export async function getSystemLog(op: OperatorScope, id: number) {
  await requirePlatformCap(op, "logs.read");
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [event] = await op.exec.select().from(systemLog).where(eq(systemLog.id, id));
  await op.exec.insert(auditLog).values({ actorUserId: op.userId, storeId: event?.storeId ?? null, action: "logs.read", reason: `event:${id}` });
  if (!event) return null;
  const related = event.requestId
    ? await op.exec
        .select()
        .from(systemLog)
        .where(and(eq(systemLog.requestId, event.requestId), sql`${systemLog.id} <> ${event.id}`))
        .orderBy(desc(systemLog.time), desc(systemLog.id))
        .limit(50)
    : [];
  return { event, related, mapping: MODULE_MAP[event.module] ?? null };
}
