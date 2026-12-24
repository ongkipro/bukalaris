import { sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { localRoleUrl } from "../src/local-roles.ts";
import { forgetCustomHosts } from "../src/platform/custom-host.ts";
import { admin, makeStore } from "./helpers.ts";

// T-15 (DOM-2, DOM-3): a store's own domain through the real proxy and the real lookup. Imported by URL as in t94-hsts.test.ts.
process.env.DATABASE_URL = localRoleUrl(process.env.TEST_DATABASE_URL!, "bukalaris_app");
const { proxy } = (await import(/* @vite-ignore */ new URL("../../../apps/web/src/proxy.ts", import.meta.url).href)) as { proxy: (req: unknown) => Promise<Response> };
const { NextRequest } = (await import(/* @vite-ignore */ new URL("../../../apps/web/node_modules/next/server.js", import.meta.url).href)) as { NextRequest: new (url: string, init: { method: string; headers: Record<string, string> }) => unknown };

const ask = (host: string, path = "/", init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(`http://${host}${path}`, { method: init.method ?? "GET", headers: { host, "x-forwarded-proto": "https", ...init.headers } }));
/** What the application is told: the path it renders and the store the host serves. */
const told = (res: Response) => [res.status, res.headers.get("x-middleware-rewrite") && new URL(res.headers.get("x-middleware-rewrite")!).pathname, res.headers.get("x-middleware-request-x-bl-host-store")];

async function connect(storeId: number, host: string, primary = false) {
  await admin.execute(sql`insert into store_domain (store_id, host, created_by) values (${storeId}, ${host}, 'test')`);
  await admin.execute(sql`update store_domain set status = 'active', activated_at = now(), provider_ref = 'x', hostname_state = 'active', certificate_state = 'active', is_primary = ${primary} where host = ${host}`);
}

beforeEach(async () => {
  for (const [k, v] of Object.entries({ PLATFORM_ROOT_DOMAIN: "platform.test", STORE_ROOT_DOMAIN: "stores.test" })) vi.stubEnv(k, v);
  forgetCustomHosts();
  const a = await makeStore("dom-a");
  await connect(a.storeId, "www.toko-a.com", true);
  await connect(a.storeId, "shop.toko-a.com");
});

it("serves the store of a connected host and refuses every other host and surface on it", async () => {
  expect(told(await ask("www.toko-a.com", "/products/kaos"))).toEqual([200, "/s/dom-a/products/kaos", "dom-a"]);
  expect(told(await ask("www.toko-a.com", "/checkout"))).toEqual([200, null, "dom-a"]);
  expect((await ask("www.toko-lain.com")).status).toBe(404);
  for (const path of ["/admin", "/seller", "/login", "/s/dom-b", "/api/storefront/v1/products"]) expect([path, (await ask("www.toko-a.com", path)).status]).toEqual([path, 404]);
});

it("a client cannot name the store itself", async () => {
  const forged = { headers: { "x-bl-host-store": "dom-b" } };
  expect(told(await ask("www.toko-a.com", "/checkout", forged))[2]).toBe("dom-a");
  expect(told(await ask("www.toko-lain.com", "/checkout", forged))[2]).toBeNull();
});

it("sends reads of the storefront to the primary host once, and leaves cart, checkout and writes where they are", async () => {
  for (const from of ["dom-a.stores.test", "shop.toko-a.com"]) {
    const res = await ask(from, "/products/kaos?utm_source=x");
    expect([res.status, res.headers.get("location"), res.headers.get("cache-control")]).toEqual([308, "https://www.toko-a.com/products/kaos?utm_source=x", "no-store"]);
    for (const path of ["/cart", "/checkout", "/o/token"]) expect([path, (await ask(from, path)).status]).toEqual([path, 200]);
    expect((await ask(from, "/products/kaos", { method: "POST" })).status).not.toBe(308);
  }
});

it("a lookup that fails is a 503 without a store, and the probes still answer", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await admin.execute(sql`revoke execute on function resolve_store_by_host(text) from bukalaris_app`);
  try {
    const res = await ask("www.toko-a.com");
    expect([res.status, res.headers.get("retry-after"), res.headers.get("cache-control"), await res.text()]).toEqual([503, "5", "no-store", ""]);
    expect(String(log.mock.calls)).not.toContain("toko-a");
    for (const path of ["/api/health", "/api/ready"]) expect((await ask("www.toko-a.com", path)).status).toBe(200);
  } finally {
    await admin.execute(sql`grant execute on function resolve_store_by_host(text) to bukalaris_app`);
    log.mockRestore();
  }
  expect((await ask("www.toko-a.com")).status).toBe(200);
});

it("an internal render that reached the server under another name is still refused (T-82)", async () => {
  expect((await ask("localhost", "/", { headers: { "x-forwarded-host": "www.toko-a.com" } })).status).toBe(421);
  expect((await ask("www.toko-a.com", "/", { headers: { "x-forwarded-host": "www.toko-a.com" } })).status).toBe(200);
});

it("every spelling of a Host header names the same store or none", async () => {
  await makeStore("dom-b");
  // A proxy hands the header over as sent; the URL of the request is built apart from it.
  const raw = (host: string, headers: Record<string, string> = {}) => proxy(new NextRequest("http://127.0.0.1:3000/checkout", { method: "GET", headers: { host, "x-forwarded-proto": "https", ...headers } }));
  for (const host of ["WWW.Toko-A.com", "www.toko-a.com:443", "www.toko-a.com.", "www.toko-a.com.:8443"]) expect([host, ...told(await raw(host))]).toEqual([host, 200, null, "dom-a"]);
  for (const host of ["www.toko-a.com..", "www.toko-a.com:80:80", "www.toko-a.com:x", "www.toko-a.com@dom-b.stores.test", "www.toko-a.com, dom-b.stores.test", "www.toko-a.com/", "xn--www-x.toko-a.com", "www.tok\u00f6-a.com", "x.www.toko-a.com", "toko-a.com", "www.toko-a.com.stores.test", "dom-b.platform.test", "owner.stores.test"]) {
    const res = await raw(host);
    expect([host, res.status, res.headers.get("x-middleware-request-x-bl-host-store")]).toEqual([host, 404, null]);
  }
  // The forwarded name only refuses: it never picks the store.
  expect((await raw("www.toko-a.com", { "x-forwarded-host": "dom-b.stores.test" })).status).toBe(421);
  expect((await raw("www.toko-lain.com", { "x-forwarded-host": "www.toko-a.com" })).status).toBe(421);
});

it("no path turns the redirect to the primary host into one to another site", async () => {
  for (const path of ["//evil.com/x", "/\\evil.com", "/%2f%2fevil.com", "/@evil.com", "/r//evil.com"]) {
    const res = await ask("shop.toko-a.com", path);
    expect([path, res.status, new URL(res.headers.get("location")!).host]).toEqual([path, 308, "www.toko-a.com"]);
  }
});
