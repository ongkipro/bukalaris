import { Resolver } from "node:dns/promises";
import { hostRootsFromEnv } from "./host.ts";
import { loopbackHarness } from "./mail-transport.ts";

// T-15 (ADR-0014, DOM-2): who issues the certificate of a seller's domain and says whether it is connected. Cloudflare for SaaS, custom hostnames of the
// store zone (https://developers.cloudflare.com/api/resources/custom_hostnames/, read 2026-12-25). Only the worker talks to it, so only the worker holds the token.

export type DomainObservation = { ref: string; host: string; hostnameState: string; certificateState: string; /** A code, never the provider's text. */ reason: string | null };

export interface DomainProvider {
  /** The provider's record of this host, if it has one: asked before every create, so a create whose answer was lost is found instead of repeated. */
  find(host: string): Promise<DomainObservation | null>;
  create(host: string): Promise<DomainObservation>;
  /** Null: the provider does not know the reference (any more). */
  get(ref: string): Promise<DomainObservation | null>;
  /** As `get`, and asks the provider to look again now. */
  refresh(ref: string): Promise<DomainObservation | null>;
  /** Also succeeds when there is nothing left to remove. */
  remove(ref: string): Promise<void>;
  /** The TXT records at `_bukalaris.<host>`: fresh proof for a host another store was served on. */
  proofs(host: string): Promise<string[]>;
}

/** `rejected`: the provider refused this one host. Everything else (network, limit, token, an answer that cannot be read) says nothing about the host. */
export class DomainProviderError extends Error {
  readonly kind: "unavailable" | "rejected";
  constructor(kind: "unavailable" | "rejected", code: string) {
    super(`domain provider ${kind}: ${code}`);
    this.name = "DomainProviderError";
    this.kind = kind;
  }
}

export const proofRecordName = (host: string) => `_bukalaris.${host}`;

const STATE = /^[a-z_]{1,40}$/;
const REF = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
type Json = Record<string, unknown>;
const record = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const texts = (v: unknown) => (Array.isArray(v) ? v.map((e) => (typeof e === "string" ? e : String(record(e).message ?? ""))).join(" ") : "");

export class CloudflareDomainProvider implements DomainProvider {
  readonly #url: string;
  readonly #token: string;
  readonly #timeoutMs: number;
  constructor(zoneId: string, token: string, options: { baseUrl?: string; timeoutMs?: number } = {}) {
    if (!/^[0-9a-f]{32}$/.test(zoneId)) throw new Error("CLOUDFLARE_SAAS_ZONE_ID is missing or malformed");
    if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error("CLOUDFLARE_SAAS_API_TOKEN is missing or malformed");
    this.#url = `${options.baseUrl ?? "https://api.cloudflare.com/client/v4"}/zones/${zoneId}/custom_hostnames`;
    this.#token = token;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
  }

  /** The `result` of a successful answer, or null for 404. No header, token or body of an exchange ever reaches an error: only the status and the numeric code do. */
  async #call(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: Json): Promise<{ result: unknown } | null> {
    let status: number;
    let answer: Json;
    try {
      const res = await fetch(this.#url + path, {
        method,
        headers: { Authorization: `Bearer ${this.#token}`, ...(body && { "Content-Type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      status = res.status;
      answer = record(await res.json().catch((err: unknown) => {
        if (err instanceof SyntaxError) return null;
        throw err;
      }));
    } catch {
      throw new DomainProviderError("unavailable", "network");
    }
    if (status === 404) return null;
    // DELETE answers `{ "id": … }` without the envelope of the other calls.
    if (status >= 200 && status < 300 && (answer.success === true || (method === "DELETE" && typeof answer.id === "string"))) return { result: answer.result };
    const first = Array.isArray(answer.errors) ? record(answer.errors[0]).code : undefined;
    const code = `http_${status}:${typeof first === "number" ? first : "unrecognised"}`;
    // 401 and 403 are our token, 408 and 429 our pace, an unreadable success or a 5xx the provider: none of them is about the host.
    throw new DomainProviderError(status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status) ? "rejected" : "unavailable", code);
  }

  #read(value: unknown, host?: string): DomainObservation {
    const r = record(value);
    const ssl = record(r.ssl);
    const { id, hostname, status: hostnameState } = r;
    // A record that was just created may not carry a certificate state yet.
    const certificateState = ssl.status ?? "initializing";
    if (typeof id !== "string" || !REF.test(id) || typeof hostname !== "string" || (host !== undefined && hostname !== host) || typeof hostnameState !== "string" || !STATE.test(hostnameState) || typeof certificateState !== "string" || !STATE.test(certificateState))
      throw new DomainProviderError("unavailable", "unreadable");
    const reason = hostnameState === "blocked" || hostnameState === "pending_blocked" ? "blocked" : /\bcaa\b/i.test(texts(ssl.validation_errors)) ? "caa" : texts(r.verification_errors) ? "dns" : null;
    return { ref: id, host: hostname, hostnameState, certificateState, reason };
  }

  async find(host: string) {
    const found = await this.#call("GET", `?hostname=${encodeURIComponent(host)}`);
    if (!found || !Array.isArray(found.result)) throw new DomainProviderError("unavailable", "unreadable");
    const match = found.result.find((r) => record(r).hostname === host);
    return match ? this.#read(match, host) : null;
  }
  async create(host: string) {
    const made = await this.#call("POST", "", { hostname: host, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } });
    if (!made) throw new DomainProviderError("unavailable", "http_404");
    return this.#read(made.result, host);
  }
  async get(ref: string) {
    const got = REF.test(ref) ? await this.#call("GET", `/${ref}`) : null;
    return got && this.#read(got.result);
  }
  /** The same method and type again restart the validation (Cloudflare, "Common API calls"). */
  async refresh(ref: string) {
    const got = REF.test(ref) ? await this.#call("PATCH", `/${ref}`, { ssl: { method: "http", type: "dv" } }) : null;
    return got && this.#read(got.result);
  }
  async remove(ref: string) {
    if (REF.test(ref)) await this.#call("DELETE", `/${ref}`);
  }
  async proofs(host: string) {
    try {
      return (await new Resolver({ timeout: 3_000, tries: 2 }).resolveTxt(proofRecordName(host))).map((parts) => parts.join(""));
    } catch {
      return []; // the claimant's own name server answers here: its failure is a missing proof, never "provider away", which would end the sweep for every store
    }
  }
}

/** Local and test provider: a new host waits for its DNS, and "Cek sekarang" connects it, unless a test says otherwise with `say`. */
export class FakeDomainProvider implements DomainProvider {
  readonly hosts = new Map<string, DomainObservation>();
  readonly txt = new Map<string, string[]>();
  /** Every call, in order: `create www.toko.com`. */
  readonly calls: string[] = [];
  /** Thrown by the next calls until cleared. */
  failure: Error | null = null;
  #seen = 0;
  #at(call: string, ref: string) {
    this.calls.push(`${call} ${ref}`);
    if (this.failure) throw this.failure;
    return [...this.hosts.values()].find((h) => h.ref === ref);
  }
  say(host: string, state: Partial<Omit<DomainObservation, "ref" | "host">>) {
    this.hosts.set(host, { ref: `fake-${++this.#seen}-${host}`.slice(0, 100), host, hostnameState: "pending", certificateState: "pending_validation", reason: "dns", ...this.hosts.get(host), ...state });
    return this.hosts.get(host)!;
  }
  async find(host: string) {
    this.#at("find", host);
    return this.hosts.get(host) ?? null;
  }
  async create(host: string) {
    this.#at("create", host);
    return this.say(host, {});
  }
  async get(ref: string) {
    // The records live in this process: after a restart a stored reference stands for a connected host, so a local shop does not fall apart overnight.
    return this.#at("get", ref) ?? this.#forgotten(ref);
  }
  async refresh(ref: string) {
    const known = this.#at("refresh", ref);
    if (!known) return this.#forgotten(ref);
    return known.hostnameState === "pending" ? this.say(known.host, { hostnameState: "active", certificateState: "active", reason: null }) : known;
  }
  async remove(ref: string) {
    const known = this.#at("remove", ref);
    if (known) this.hosts.delete(known.host);
  }
  async proofs(host: string) {
    this.#at("proofs", host);
    return this.txt.get(host) ?? [];
  }
  #forgotten(ref: string): DomainObservation | null {
    const host = /^fake-\d+-(.+)$/.exec(ref)?.[1];
    return host && this.#seen === 0 ? { ref, host, hostnameState: "active", certificateState: "active", reason: null } : null;
  }
}

/**
 * `CUSTOM_DOMAIN_PROVIDER=cloudflare` switches seller domains on for a deployment. Unset: the fake in development, tests and the loopback harness, and off
 * everywhere else, because a pretended connection would send a store's buyers to an address that does not answer.
 */
export function customDomainMode(env: NodeJS.ProcessEnv = process.env): "cloudflare" | "fake" | "off" {
  const name = env.CUSTOM_DOMAIN_PROVIDER;
  if (name && name !== "cloudflare") throw new Error("CUSTOM_DOMAIN_PROVIDER must be cloudflare or unset");
  return name ? "cloudflare" : env.NODE_ENV !== "production" || loopbackHarness(env) ? "fake" : "off";
}

let fake: FakeDomainProvider | undefined;
/** Null while seller domains are off. Throws when Cloudflare is named without a usable zone and token, or with the token of the mail sender. */
export function domainProvider(env: NodeJS.ProcessEnv = process.env): DomainProvider | null {
  const mode = customDomainMode(env);
  if (mode === "fake") return (fake ??= new FakeDomainProvider());
  if (mode === "off") {
    if (env.CLOUDFLARE_SAAS_ZONE_ID || env.CLOUDFLARE_SAAS_API_TOKEN) throw new Error("CLOUDFLARE_SAAS_ZONE_ID and CLOUDFLARE_SAAS_API_TOKEN are set without CUSTOM_DOMAIN_PROVIDER=cloudflare");
    return null;
  }
  if (env.CLOUDFLARE_SAAS_API_TOKEN && env.CLOUDFLARE_SAAS_API_TOKEN === env.CLOUDFLARE_EMAIL_API_TOKEN) throw new Error("CLOUDFLARE_SAAS_API_TOKEN must not be the mail token");
  return new CloudflareDomainProvider(env.CLOUDFLARE_SAAS_ZONE_ID ?? "", env.CLOUDFLARE_SAAS_API_TOKEN ?? "");
}

/** The one record a seller creates points here (DOM-3 guardrail 1). */
export const customDomainTarget = (env: NodeJS.ProcessEnv = process.env): string => env.CUSTOM_DOMAIN_CNAME_TARGET || `cname.${hostRootsFromEnv(env).store}`;
