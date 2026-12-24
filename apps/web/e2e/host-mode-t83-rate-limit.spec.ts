import { expect, request, type APIRequestContext } from "@playwright/test";
import { test } from "./helpers";
import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";

// T-83 RL-LOGIN over HTTP. The suite already runs two independent production servers on one database: the main server
// (E2E_PORT) and the host-mode server (E2E_PORT + 3). On plain `localhost` both serve the same `local` auth surface, so a
// shared counter must give them ONE sign-in budget; per-process memory would give each its own. Named "host-mode-*" so it
// runs once (host-mode project), not per viewport. No cookies or tokens are involved: only wrong-password sign-ins.
test.use({ trace: "off" });
const MAIN = Number(process.env.E2E_PORT ?? 3100);
const HOST = MAIN + 3;
const GATEWAY = MAIN + 7; // the one server with PAYMENT_GATEWAY=autolaris (T-161, D-79)
const SIGN_IN = { window: 10, max: 3 }; // Better Auth's own sign-in rule (unchanged by T-83)

async function server(port: number): Promise<APIRequestContext> {
  // Same loopback client address for both servers; Host and Origin name each server's own `local` surface.
  return request.newContext({ baseURL: `http://127.0.0.1:${port}`, extraHTTPHeaders: { host: `localhost:${port}` } });
}
const attempt = (ctx: APIRequestContext, port: number, email = "owner-a@bukalaris.local") =>
  ctx.post("/api/auth/sign-in/email", { headers: { origin: `http://localhost:${port}` }, data: { email, password: "wrong-password-t83" } });

/** Start right after a fixed-window boundary so the checked requests cannot straddle two windows. */
async function freshWindow() {
  const ms = SIGN_IN.window * 1000;
  await sleep(ms - (Date.now() % ms) + 300);
}

test("T83 two independent servers share one sign-in budget; the refusal is uniform and bounded", async () => {
  const main = await server(MAIN);
  const host = await server(HOST);
  try {
    await freshWindow();
    for (let i = 0; i < SIGN_IN.max; i++) expect((await attempt(main, MAIN)).status(), `main attempt ${i + 1} is allowed (wrong password)`).toBe(401);
    // The fourth request goes to the OTHER process: only a shared counter refuses it.
    const refused = await attempt(host, HOST);
    expect(refused.status(), "the other server sees the spent budget").toBe(429);
    const retry = Number(refused.headers()["x-retry-after"]);
    expect(retry >= 1 && retry <= SIGN_IN.window, "bounded, recoverable retry hint").toBe(true);
    // Non-enumeration: an unknown account gets the identical refusal.
    const unknown = await attempt(main, MAIN, `nobody-${Date.now()}@example.com`);
    expect(unknown.status()).toBe(429);
    expect(await unknown.text(), "identical refusal for unknown and known accounts").toBe(await refused.text());
    // Recovery: the next window allows sign-in attempts again on either server.
    await freshWindow();
    expect((await attempt(host, HOST)).status(), "next window is allowed again").toBe(401);
  } finally { await main.dispose(); await host.dispose(); }
});

test("T83 a failing counter store refuses sign-in with a bounded 429, never a bypass, and recovers", async () => {
  const url = process.env.E2E_DATABASE_URL;
  if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const main = await server(MAIN);
  try {
    await freshWindow();
    // Disposable E2E database only: the app role temporarily loses write access to the counter table.
    await sql`revoke insert, update on rate_limit from bukalaris_app`;
    try {
      const res = await attempt(main, MAIN);
      expect(res.status(), "counter failure refuses instead of allowing").toBe(429);
      expect(Number(res.headers()["x-retry-after"]), "retry hint is one window").toBe(SIGN_IN.window);
      expect(res.headers()["retry-after"], "the standard header too (T-90)").toBe(String(SIGN_IN.window));
    } finally {
      await sql`grant insert, update on rate_limit to bukalaris_app`;
    }
    expect((await attempt(main, MAIN)).status(), "the restored store allows again").toBe(401);
  } finally { await main.dispose(); await sql.end(); }
});

test("T90 while counters fail: a failed API token and a signed callback get a temporary 503, a forged callback stays refused, an ad signal passes", async () => {
  const url = process.env.E2E_DATABASE_URL;
  if (!url || !/_e2e\b/.test(url)) throw new Error("E2E_DATABASE_URL must point at a *_e2e database");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const main = await server(MAIN);
  const gateway = await server(GATEWAY);
  const callback = "/api/payments/autolaris/callback";
  const reff = "909090909090";
  const signed = `${reff}.${createHmac("sha256", process.env.AUTOLARIS_CALLBACK_SECRET!).update(`pay-callback:v1:${reff}`).digest("hex").slice(0, 32)}`;
  // Privilege errors, as in T83: a real driver failure on the counter statement only.
  await sql`revoke select, insert, update on rate_limit from bukalaris_app`;
  try {
    const api = await main.get("/api/storefront/v1/products", { headers: { authorization: "Bearer blsk_wrongwro_x", "x-forwarded-for": "10.90.90.1" } });
    expect(api.status()).toBe(503);
    expect(api.headers()["retry-after"]).toBe("30");
    expect(await api.json()).toMatchObject({ code: "temporarily_unavailable" });
    expect((await main.post(`${callback}?cb=${signed}`, { data: {} })).status(), "without a gateway the callback does not exist").toBe(404);
    const ok = await gateway.post(`${callback}?cb=${signed}`, { data: {} });
    expect(ok.status()).toBe(503);
    expect(ok.headers()["retry-after"]).toBe("30");
    expect((await gateway.post(`${callback}?cb=${reff}.${"0".repeat(32)}`, { data: {} })).status(), "the signature is checked first").toBe(403);
    const signal = await main.post("/api/signals", { data: { store: "toko-a" }, headers: { "x-forwarded-for": "10.90.90.1" } });
    expect(signal.status(), "past the limiter: the empty event itself is invalid").toBe(400);
  } finally {
    await sql`grant select, insert, update on rate_limit to bukalaris_app`;
    await main.dispose();
    await gateway.dispose();
    await sql.end();
  }
});
