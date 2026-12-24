import { describe, expect, it, vi } from "vitest";
import { hstsPolicyFromEnv } from "../src/platform/host.ts";

// T-94: the staged HSTS policy, through the real proxy. Imported by URL so this package's type check does not compile the web app.
const { proxy } = (await import(/* @vite-ignore */ new URL("../../../apps/web/src/proxy.ts", import.meta.url).href)) as { proxy: (req: unknown) => Response };
const { NextRequest } = (await import(/* @vite-ignore */ new URL("../../../apps/web/node_modules/next/server.js", import.meta.url).href)) as { NextRequest: new (url: string, init: { headers: Record<string, string> }) => unknown };

const header = (host: string, env: Record<string, string>, proto: string | null = "https") => {
  for (const [k, v] of Object.entries({ PLATFORM_ROOT_DOMAIN: "platform.test", STORE_ROOT_DOMAIN: "stores.test", ENABLE_HSTS: "", HSTS_MAX_AGE: "", HSTS_INCLUDE_SUBDOMAINS: "", ...env })) vi.stubEnv(k, v);
  return proxy(new NextRequest(`http://${host}/`, { headers: { host, ...(proto && { "x-forwarded-proto": proto }) } })).headers.get("strict-transport-security");
};
const SHORT = { HSTS_MAX_AGE: "300" };
const FULL = { HSTS_MAX_AGE: "31536000", HSTS_INCLUDE_SUBDOMAINS: "1" };

describe("T-94 staged HSTS", () => {
  it("sends nothing unless a max-age is set", () => {
    expect(header("app.platform.test", {})).toBeNull();
    expect(hstsPolicyFromEnv({})).toBeNull();
  });

  it("ramps from a short max-age to a long one, and 0 withdraws the policy", () => {
    expect(header("app.platform.test", SHORT)).toBe("max-age=300");
    expect(header("toko.stores.test", { HSTS_MAX_AGE: "31536000" })).toBe("max-age=31536000");
    expect(header("app.platform.test", { HSTS_MAX_AGE: "0" })).toBe("max-age=0");
  });

  it("adds includeSubDomains only by its own flag and only on the platform and store roots; never preload", () => {
    for (const host of ["platform.test", "app.platform.test", "stores.test", "toko.stores.test"]) expect(header(host, FULL)).toBe("max-age=31536000; includeSubDomains");
    for (const host of ["toko-sendiri.test", "evilplatform.test"]) expect(header(host, FULL), host).toBe("max-age=31536000");
  });

  it("is never sent over plain HTTP or for a loopback host", () => {
    for (const proto of [null, "http"]) expect(header("app.platform.test", FULL, proto)).toBeNull();
    for (const host of ["localhost", "localhost:3000", "toko-a.localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) expect(header(host, FULL), host).toBeNull();
  });
});
