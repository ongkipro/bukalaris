import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CloudflareDomainProvider, customDomainMode, customDomainTarget, domainProvider, DomainProviderError, FakeDomainProvider } from "../src/platform/domain-provider.ts";
import { productionConfigProblems } from "../src/platform/production-config.ts";

// T-15: the Cloudflare client against a local server that answers as the documentation shows. Nothing here reaches Cloudflare.

const ZONE = "0123456789abcdef0123456789abcdef";
const TOKEN = "stub-token-for-tests-only-000000";
const REF = "0d89c70d-ad9f-4843-b99f-6cc0252067e9";
const HOST = "www.toko-a.com";
type Seen = { method: string; url: string; auth: string | undefined; body: unknown };
let server: Server;
let seen: Seen[];
let answer: (req: Seen) => { status?: number; body?: unknown; raw?: string; headers?: Record<string, string>; hang?: boolean };
let provider: CloudflareDomainProvider;

const read = async (req: IncomingMessage) => {
  let text = "";
  for await (const part of req) text += part;
  return text ? JSON.parse(text) : undefined;
};
const record = (over: Record<string, unknown> = {}) => ({ id: REF, hostname: HOST, status: "pending", ssl: { id: "x", status: "pending_validation", method: "http", type: "dv" }, ...over });
const ok = (result: unknown) => ({ body: { success: true, errors: [], messages: [], result } });

beforeEach(async () => {
  seen = [];
  server = createServer(async (req, res) => {
    const call = { method: req.method!, url: req.url!, auth: req.headers.authorization, body: await read(req) };
    seen.push(call);
    const a = answer(call);
    if (a.hang) return;
    res.writeHead(a.status ?? 200, { "content-type": "application/json", ...a.headers }).end(a.raw ?? JSON.stringify(a.body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  provider = new CloudflareDomainProvider(ZONE, TOKEN, { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, timeoutMs: 300 });
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});
const failure = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(DomainProviderError);
  return err as DomainProviderError;
};

describe("Cloudflare for SaaS client", () => {
  it("creates, finds, reads, restarts and removes a host with the documented calls", async () => {
    answer = () => ok(record());
    expect(await provider.create(HOST)).toEqual({ ref: REF, host: HOST, hostnameState: "pending", certificateState: "pending_validation", reason: null });
    await provider.get(REF);
    await provider.refresh(REF);
    answer = () => ({ body: { id: REF } });
    await provider.remove(REF);
    answer = () => ok([record({ hostname: "lain.toko-a.com" }), record({ status: "active", ssl: { status: "active" } })]);
    expect(await provider.find(HOST)).toMatchObject({ hostnameState: "active", certificateState: "active" });
    answer = () => ok([]);
    expect(await provider.find(HOST)).toBeNull();
    const base = `/zones/${ZONE}/custom_hostnames`;
    expect(seen.map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", base, { hostname: HOST, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } }],
      ["GET", `${base}/${REF}`, undefined],
      ["PATCH", `${base}/${REF}`, { ssl: { method: "http", type: "dv" } }],
      ["DELETE", `${base}/${REF}`, undefined],
      ["GET", `${base}?hostname=${HOST}`, undefined],
      ["GET", `${base}?hostname=${HOST}`, undefined],
    ]);
    expect(new Set(seen.map((c) => c.auth))).toEqual(new Set([`Bearer ${TOKEN}`]));
  });

  it("an unknown reference is an answer, also when removing", async () => {
    answer = () => ({ status: 404, body: { success: false, errors: [{ code: 1436 }] } });
    expect(await provider.get(REF)).toBeNull();
    await provider.remove(REF);
    seen = [];
    expect(await provider.get("../../accounts")).toBeNull(); // never sent
    await provider.remove("../../accounts");
    expect(seen).toEqual([]);
  });

  it("says in one code why a host waits", async () => {
    const reason = async (over: Record<string, unknown>) => ((answer = () => ok(record(over))), (await provider.get(REF))!.reason);
    expect(await reason({ verification_errors: ["custom hostname does not CNAME to this zone."] })).toBe("dns");
    expect(await reason({ ssl: { status: "pending_issuance", validation_errors: [{ message: "CAA records block issuance" }] } })).toBe("caa");
    expect(await reason({ status: "blocked" })).toBe("blocked");
  });

  it("tells a refused host from a provider that cannot answer, and keeps token and body out of the error", async () => {
    const secret = "RAW-BODY-CANARY";
    for (const [status, kind] of [[409, "rejected"], [400, "rejected"], [401, "unavailable"], [403, "unavailable"], [429, "unavailable"], [500, "unavailable"]] as const) {
      answer = () => ({ status, body: { success: false, errors: [{ code: 1406, message: `${secret} ${TOKEN}` }] } });
      const err = await failure(provider.create(HOST));
      expect([status, err.kind, err.message]).toEqual([status, kind, `domain provider ${kind}: http_${status}:1406`]);
      expect(JSON.stringify(err) + String(err.stack) + String(err.cause)).not.toMatch(new RegExp(`${secret}|${TOKEN}`));
    }
  });

  it("refuses an answer it cannot trust instead of guessing", async () => {
    for (const a of [{ raw: "<html>" }, { raw: "" }, { body: { success: false, result: record() } }, ok(null), ok(record({ hostname: "lain.com" })), ok(record({ id: "../x" })), ok(record({ status: "ACTIVE; drop" })), ok(record({ ssl: { status: 3 } }))]) {
      answer = () => a;
      expect((await failure(provider.create(HOST))).kind).toBe("unavailable");
    }
    answer = () => ok({ hostname: HOST });
    expect((await failure(provider.find(HOST))).kind).toBe("unavailable");
  });

  it("does not follow a redirect with the token, and gives up on a silent server", async () => {
    answer = () => ({ status: 302, headers: { location: "/elsewhere" }, body: {} });
    expect((await failure(provider.get(REF))).kind).toBe("unavailable");
    expect(seen).toHaveLength(1);
    answer = () => ({ hang: true });
    expect((await failure(provider.get(REF))).message).toBe("domain provider unavailable: network");
  });
});

describe("configuration", () => {
  const env = (over: Record<string, string>) => ({ NODE_ENV: "production", STORE_ROOT_DOMAIN: "stores.example.org", PLATFORM_ROOT_DOMAIN: "platform.example.org", PLATFORM_ORIGIN: "https://platform.example.org", ...over }) as NodeJS.ProcessEnv;
  const SET = { CUSTOM_DOMAIN_PROVIDER: "cloudflare", CLOUDFLARE_SAAS_ZONE_ID: ZONE, CLOUDFLARE_SAAS_API_TOKEN: TOKEN };

  it("is off in production until it is named, and never pretends there", () => {
    expect(domainProvider(env({}))).toBeNull();
    expect(domainProvider({ NODE_ENV: "test" })).toBeInstanceOf(FakeDomainProvider);
    expect(domainProvider(env(SET))).toBeInstanceOf(CloudflareDomainProvider);
    expect(customDomainMode(env({ CUSTOM_DOMAIN_PROVIDER: "cloudflare" }))).toBe("cloudflare"); // the web app needs the name only
  });

  it("a half set, unknown or shared configuration stops the worker", () => {
    const { CLOUDFLARE_SAAS_API_TOKEN: _, ...noToken } = SET;
    for (const bad of [noToken, { ...SET, CLOUDFLARE_SAAS_ZONE_ID: "" }, { ...SET, CLOUDFLARE_SAAS_ZONE_ID: "zone" }, { CLOUDFLARE_SAAS_API_TOKEN: TOKEN }, { ...SET, CUSTOM_DOMAIN_PROVIDER: "fake" }, { ...SET, CLOUDFLARE_EMAIL_API_TOKEN: TOKEN }]) {
      expect(() => domainProvider(env(bad))).toThrow();
      expect(productionConfigProblems("worker", env(bad)).join(" ")).toMatch(/CUSTOM_DOMAIN_PROVIDER|CLOUDFLARE_SAAS/);
      expect(productionConfigProblems("worker", env(bad)).join(" ")).not.toContain(TOKEN);
    }
    expect(productionConfigProblems("worker", env(SET)).join(" ")).not.toMatch(/CUSTOM_DOMAIN|SAAS/);
    expect(productionConfigProblems("web", env({ CUSTOM_DOMAIN_CNAME_TARGET: "not a host" })).join(" ")).toContain("CUSTOM_DOMAIN_CNAME_TARGET");
  });

  it("the record points at the store root unless another target is named", () => {
    expect(customDomainTarget(env({}))).toBe("cname.stores.example.org");
    expect(customDomainTarget(env({ CUSTOM_DOMAIN_CNAME_TARGET: "toko.stores.example.org" }))).toBe("toko.stores.example.org");
  });
});
