import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activePaymentAdapter } from "../src/payments/jobs.ts";
import { fakeProviders, platformProviders } from "../src/payments/providers.ts";
import { acceptInvitation, previewInvitation } from "../src/platform/accounts.ts";
import { CloudflareMailTransport } from "../src/platform/mail-cloudflare.ts";
import { configuredMailTransport, setMailTransport } from "../src/platform/mail-transport.ts";
import { productionConfigNotes, productionConfigProblems } from "../src/platform/production-config.ts";
import { supportContact } from "../src/platform/support.ts";
import { bootstrapConsole } from "../src/ops/capabilities-bootstrap.ts";
import { account, mailOutbox, membership, platformOperator, storeInvitation, user } from "../src/schema.ts";
import { bookingAdapter } from "../src/shipping/fulfillment.ts";
import { defaultProviders } from "../src/shipping/shipping.ts";
import { createStoreForOwnerEmail, reinviteStoreOwner } from "../src/storefront/content.ts";
import { admin, db, makeStore, platform } from "./helpers.ts";

// T-160 (D-78): what a first real deployment needs and used to get wrong without an error.
afterEach(() => {
  vi.unstubAllEnvs();
  setMailTransport(null);
});

const PUBLIC: NodeJS.ProcessEnv = {
  NODE_ENV: "production", DATABASE_URL: "x", PLATFORM_DATABASE_URL: "x",
  PLATFORM_ROOT_DOMAIN: "platform.test", STORE_ROOT_DOMAIN: "stores.test",
  PLATFORM_ORIGIN: "https://platform.test", OWNER_ORIGIN: "https://owner.platform.test", APP_ORIGIN: "https://app.platform.test",
  CHECKOUT_ORIGIN: "https://checkout.platform.test", AFFILIATE_ORIGIN: "https://affiliate.platform.test",
  MAIL_PROVIDER: "cloudflare", MAIL_FROM: "no-reply@platform.test", CLIENT_IP_HEADER: "cf-connecting-ip",
  KEYRING_CHECKOUT_RESUME: "x", // its format is boot-secrets.ts's check
  MEDIA_DIR: mkdtempSync(join(tmpdir(), "t160-media-")), PRIVATE_MEDIA_DIR: mkdtempSync(join(tmpdir(), "t160-private-")),
};
const MAIL_KEYS = { CLOUDFLARE_EMAIL_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", CLOUDFLARE_EMAIL_API_TOKEN: "cf-test-token-0123456789" };
const stubProduction = (env: NodeJS.ProcessEnv) => {
  for (const name of ["NODE_ENV", "BETTER_AUTH_URL", "PLATFORM_ORIGIN", "OWNER_ORIGIN", "APP_ORIGIN", "CHECKOUT_ORIGIN", "AFFILIATE_ORIGIN", "BUYER_ORIGIN", "LOGS_ORIGIN", "PLATFORM_ROOT_DOMAIN", "STORE_ROOT_DOMAIN"]) vi.stubEnv(name, env[name]);
};

describe("simulated providers", () => {
  it("serve tests and the loopback harness", () => {
    expect(platformProviders()).toBe(fakeProviders);
    stubProduction({ NODE_ENV: "production", BETTER_AUTH_URL: "http://localhost:3100" });
    expect(platformProviders()).toBe(fakeProviders);
  });

  it("never serve a real deployment: nothing is offered and every write is refused", async () => {
    stubProduction(PUBLIC);
    const { payment, shipping } = defaultProviders();
    expect(await payment.listChannels()).toEqual([]);
    expect(await shipping.searchArea("braga")).toEqual([]);
    expect(activePaymentAdapter()).toBe(payment);
    await expect(payment.submit({} as never)).rejects.toMatchObject({ code: "provider_unavailable" });
    await expect(payment.advice({} as never)).rejects.toMatchObject({ code: "provider_unavailable" });
    expect(() => bookingAdapter()).toThrow(expect.objectContaining({ code: "provider_unavailable" }));
  });
});

describe("Cloudflare mail transport (T-185)", () => {
  const ACCOUNT = "0123456789abcdef0123456789abcdef";
  const TOKEN = "cf-test-token-0123456789";
  const mail = { idempotencyKey: "mail:7", from: "no-reply@platform.test", to: "budi@buyer.test", subject: "S", text: "T" };
  const answer = (status: number, body: unknown, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });
  const refusal = (status: number, code: number, message = "") => answer(status, { success: false, errors: [{ code, message }], result: null });
  const sent = (over: object = {}) =>
    answer(200, { success: true, errors: [], result: { message_id: "<abc-1@platform.test>", delivered: [mail.to], queued: [], permanent_bounces: [], suppressed_recipients: [], ...over } });
  const make = (answers: (Response | Error)[]) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }) as unknown as typeof globalThis.fetch;
    return { calls, transport: new CloudflareMailTransport(ACCOUNT, TOKEN, { fetch, backoffMs: 1 }) };
  };
  const signal = () => AbortSignal.timeout(5_000);

  it("sends one message; its id fits the outcome record", async () => {
    const { calls, transport } = make([sent()]);
    expect(await transport.send(mail, { signal: signal() })).toEqual({ status: "accepted", messageId: "abc-1@platform.test" });
    expect(calls[0]!.url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/email/sending/send`);
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: `Bearer ${TOKEN}` });
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ from: mail.from, to: mail.to, subject: "S", text: "T" });
  });

  it("reads the outcome from the recipient lists: queued is accepted, a bounce or a suppressed address is not", async () => {
    const outcome = (over: object) => make([sent({ delivered: [], ...over })]).transport.send(mail, { signal: signal() });
    expect((await outcome({ queued: [mail.to] })).status).toBe("accepted");
    expect((await outcome({ permanent_bounces: [mail.to] })).status).toBe("bounced");
    expect((await outcome({ suppressed_recipients: [mail.to] })).status).toBe("bounced");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(outcome({}), "nobody named").rejects.toThrow("http_200:unrecognised");
    log.mockRestore();
  });

  it("tries again only when nothing was sent", async () => {
    const { calls, transport } = make([refusal(429, 10004), refusal(409, 10206), refusal(503, 10100), sent()]);
    expect((await transport.send(mail, { signal: signal() })).status).toBe("accepted");
    expect(calls).toHaveLength(4);
  });

  it("never repeats a send that may have gone out, and gives up at once on a refusal; the log carries no address and no token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [first, reason] of [
      [new Error("ECONNRESET"), "network"], [refusal(500, 10002), "http_500:10002"], [answer(502, {}), "http_502:unrecognised"], [answer(503, {}), "http_503:unrecognised"],
      [refusal(403, 10208, "budi@buyer.test is not verified"), "http_403:10208"], [refusal(400, 10205), "http_400:10205"],
    ] as const) {
      const { calls, transport } = make([first, sent()]);
      await expect(transport.send(mail, { signal: signal() }), reason).rejects.toThrow(reason);
      expect(calls, reason).toHaveLength(1);
    }
    const busy = make(Array.from({ length: 5 }, () => refusal(429, 10004)));
    await expect(busy.transport.send(mail, { signal: signal() })).rejects.toThrow("http_429:10004");
    expect(busy.calls).toHaveLength(4);
    const lines = log.mock.calls.flat().join("\n");
    expect(lines).toContain("10208");
    expect(lines).not.toMatch(/budi@|cf-test-token/);
    log.mockRestore();
  });

  it("does not wait for a long or absurd Retry-After, nor after the job gave up", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const after of ["3600", "9999999", "Infinity"]) {
      const { calls, transport } = make([new Response("{}", { status: 429, headers: { "retry-after": after } }), sent()]);
      await expect(transport.send(mail, { signal: signal() }), after).rejects.toThrow("mail provider refused: http_429");
      expect(calls, after).toHaveLength(1);
    }
    log.mockRestore();
    const stop = new AbortController();
    const slow = new CloudflareMailTransport(ACCOUNT, TOKEN, { backoffMs: 5_000, fetch: (async () => (stop.abort(new Error("lease")), refusal(429, 10004))) as unknown as typeof fetch });
    const started = Date.now();
    await expect(slow.send(mail, { signal: stop.signal })).rejects.toThrow("lease");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("is chosen by MAIL_PROVIDER only, and needs its account and token", () => {
    const config = { mode: "provider", provider: "cloudflare", from: mail.from, timeoutMs: 1000 } as const;
    vi.stubEnv("CLOUDFLARE_EMAIL_ACCOUNT_ID", "");
    vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", TOKEN);
    expect(() => configuredMailTransport(config)).toThrow("CLOUDFLARE_EMAIL_ACCOUNT_ID is missing or malformed");
    vi.stubEnv("CLOUDFLARE_EMAIL_ACCOUNT_ID", ACCOUNT);
    vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", "");
    expect(() => configuredMailTransport(config)).toThrow("CLOUDFLARE_EMAIL_API_TOKEN is missing or malformed");
    vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", TOKEN);
    expect(() => configuredMailTransport({ ...config, provider: "other" })).toThrow("no installed transport");
    expect(configuredMailTransport(config)?.provider).toBe("cloudflare");
  });
});

describe("start-up configuration check", () => {
  const web = (over: NodeJS.ProcessEnv) => productionConfigProblems("web", { ...PUBLIC, ...over });

  it("passes a complete deployment and does nothing outside production or in the loopback harness", () => {
    expect(web({})).toEqual([]);
    expect(productionConfigProblems("web", { NODE_ENV: "development" })).toEqual([]);
    expect(productionConfigProblems("web", { NODE_ENV: "production", BETTER_AUTH_URL: "http://localhost:3100" })).toEqual([]);
  });

  it("checks the environment it is given, not a transport made earlier", () => {
    vi.stubEnv("CLOUDFLARE_EMAIL_ACCOUNT_ID", MAIL_KEYS.CLOUDFLARE_EMAIL_ACCOUNT_ID);
    vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", MAIL_KEYS.CLOUDFLARE_EMAIL_API_TOKEN);
    configuredMailTransport({ mode: "provider", provider: "cloudflare", from: "a@platform.test", timeoutMs: 1000 });
    expect(productionConfigProblems("worker", { ...PUBLIC, ...MAIL_KEYS, CLOUDFLARE_EMAIL_API_TOKEN: "" })).toContain("CLOUDFLARE_EMAIL_API_TOKEN is missing or malformed");
  });

  it("the worker needs the mail key and no upload folder or web database", () => {
    const env = { ...PUBLIC, DATABASE_URL: "", MEDIA_DIR: "", PRIVATE_MEDIA_DIR: "", CLIENT_IP_HEADER: "" };
    vi.stubEnv("CLOUDFLARE_EMAIL_ACCOUNT_ID", "");
    expect(productionConfigProblems("worker", env)).toEqual(["CLOUDFLARE_EMAIL_ACCOUNT_ID is missing or malformed"]);
    expect(productionConfigProblems("worker", { ...env, ...MAIL_KEYS })).toEqual([]);
  });

  it.each([
    [{ DATABASE_URL: "" }, "DATABASE_URL is not set"],
    [{ STORE_ROOT_DOMAIN: "" }, "STORE_ROOT_DOMAIN is not set"],
    [{ STORE_ROOT_DOMAIN: "localhost" }, "STORE_ROOT_DOMAIN is not a public domain name"],
    [{ STORE_ROOT_DOMAIN: "app.platform.test" }, "must not be under one another"],
    [{ APP_ORIGIN: "" }, "APP_ORIGIN is not set"],
    [{ APP_ORIGIN: "http://app.platform.test" }, "APP_ORIGIN must be https://app.<platform root>"],
    [{ APP_ORIGIN: "https://app.platform.test/" }, "APP_ORIGIN must be https://app.<platform root>"],
    [{ OWNER_ORIGIN: "https://app.platform.test" }, "OWNER_ORIGIN must be https://owner.<platform root>"],
    [{ BUYER_ORIGIN: "https://elsewhere.test" }, "BUYER_ORIGIN must be"],
    [{ CLIENT_IP_HEADER: "" }, "CLIENT_IP_HEADER is not set"],
    [{ CLIENT_IP_HEADER: "x-real-ip" }, "CLIENT_IP_HEADER must be"],
    [{ KEYRING_CHECKOUT_RESUME: "" }, "KEYRING_CHECKOUT_RESUME is not set"],
    [{ MENGANTAR_PRODUCTION_ORIGIN: "http://provider.test" }, "MENGANTAR_PRODUCTION_ORIGIN must be an https origin"],
    [{ AUTOLARIS_PRODUCTION_ORIGIN: "https://provider.test/api" }, "AUTOLARIS_PRODUCTION_ORIGIN must be an https origin"],
    [{ HSTS_MAX_AGE: "-1" }, "HSTS_MAX_AGE must be whole seconds"],
    [{ HSTS_MAX_AGE: "5m" }, "HSTS_MAX_AGE must be whole seconds"],
    [{ HSTS_MAX_AGE: "63072001" }, "HSTS_MAX_AGE must be whole seconds"],
    [{ HSTS_MAX_AGE: "300; preload" }, "HSTS_MAX_AGE must be whole seconds"],
    [{ HSTS_MAX_AGE: "300", HSTS_INCLUDE_SUBDOMAINS: "true" }, "HSTS_INCLUDE_SUBDOMAINS must be 1 or unset"],
    [{ HSTS_INCLUDE_SUBDOMAINS: "1" }, "HSTS_INCLUDE_SUBDOMAINS needs HSTS_MAX_AGE"],
    [{ ENABLE_HSTS: "1" }, "ENABLE_HSTS is replaced"],
    [{ MAIL_PROVIDER: "" }, "MAIL_PROVIDER and MAIL_FROM are required"],
    [{ MAIL_MODE: "local" }, "local mail is forbidden"],
    [{ SUPPORT_WHATSAPP: "0812-3456-7890" }, "SUPPORT_WHATSAPP must be digits"],
    [{ SUPPORT_EMAIL: "tim@platform.test?cc=x" }, "SUPPORT_EMAIL must be one e-mail address"],
    [{ PRIVATE_MEDIA_DIR: "" }, "PRIVATE_MEDIA_DIR must be an absolute path"],
    [{ PRIVATE_MEDIA_DIR: "/nonexistent/t160" }, "PRIVATE_MEDIA_DIR is not a folder this process can write to"],
  ] as [NodeJS.ProcessEnv, string][])("refuses %o", (over, problem) => {
    expect(web(over)).toEqual([expect.stringContaining(problem)]);
  });
});

describe("support contact (C03)", () => {
  it("is absent while unset, which the start-up check reports without refusing", () => {
    expect(supportContact({})).toEqual({});
    expect(supportContact({ SUPPORT_WHATSAPP: "", SUPPORT_EMAIL: "" })).toEqual({});
    expect(supportContact({ SUPPORT_WHATSAPP: "6281234567890" })).toEqual({ whatsapp: "6281234567890" });
    expect(supportContact({ SUPPORT_EMAIL: "tim@platform.test" })).toEqual({ email: "tim@platform.test" });
    expect(productionConfigProblems("web", PUBLIC)).toEqual([]);
    expect(productionConfigNotes("web", PUBLIC)).toEqual([expect.stringContaining("SUPPORT_WHATSAPP and SUPPORT_EMAIL are not set")]);
    expect(productionConfigNotes("web", { ...PUBLIC, SUPPORT_EMAIL: "tim@platform.test" })).toEqual([]);
    expect(productionConfigNotes("worker", PUBLIC)).toEqual([]);
  });
});

describe("first accounts", () => {
  it("bootstrap makes a missing holder's account only with --create, without a password", async () => {
    await expect(bootstrapConsole(admin, { emails: ["first@platform.test"], runbook: "entry 1" })).rejects.toMatchObject({ code: "not_found" });
    const [done] = await bootstrapConsole(admin, { emails: ["First@platform.test"], runbook: "entry 1", create: true });
    expect(done!.granted.sort()).toEqual(["break_glass.approve", "staff.manage"]);
    expect(await platform.select().from(platformOperator).where(eq(platformOperator.userId, done!.userId))).toHaveLength(1);
    expect(await platform.select().from(account).where(eq(account.userId, done!.userId))).toEqual([]);
    await expect(bootstrapConsole(admin, { emails: ["not-an-address"], runbook: "entry 1", create: true })).rejects.toMatchObject({ code: "invalid" });
  });

  const acceptUrl = (token: string) => `https://app.platform.test/invite/${token}`;
  const mails = () => platform.select().from(mailOutbox).orderBy(mailOutbox.id);
  const tokenOf = (text: string) => /\/invite\/([A-Za-z0-9_-]+)/.exec(text)![1]!;

  it("a new seller gets the store through an owner invitation, and the last one sent is the only one that works", async () => {
    const { op } = await makeStore("toko-a");
    const before = (await mails()).length;
    const storeId = await createStoreForOwnerEmail(op, { slug: "toko-baru", name: "Toko Baru", ownerEmail: "Salah@seller.test" }, acceptUrl);
    expect(await platform.select().from(membership).where(eq(membership.storeId, storeId))).toEqual([]);
    await reinviteStoreOwner(op, storeId, "budi@seller.test", acceptUrl);
    const sent = (await mails()).slice(before);
    expect(sent.map((m) => m.toEmail)).toEqual(["salah@seller.test", "budi@seller.test"]);
    expect((await previewInvitation(db, tokenOf(sent[0]!.textBody))).status, "the address typed wrong").toBe("revoked");
    const done = await acceptInvitation(db, tokenOf(sent[1]!.textBody), { kind: "new", name: "Budi", passwordHash: "x" });
    expect(done).toMatchObject({ storeId, role: "owner", email: "budi@seller.test" });
    await expect(reinviteStoreOwner(op, storeId, "lain@seller.test", acceptUrl), "a store with an owner").rejects.toMatchObject({ code: "already_member" });
    expect(await platform.select().from(storeInvitation).where(eq(storeInvitation.storeId, storeId))).toHaveLength(2);
  });

  it("sending the invitation again waits for an acceptance in progress, then refuses", async () => {
    const { op } = await makeStore("toko-a");
    const storeId = await createStoreForOwnerEmail(op, { slug: "toko-balap", name: "Toko Balap", ownerEmail: "a@seller.test" }, acceptUrl);
    await admin.insert(user).values({ id: "u-a", email: "a@seller.test", name: "A", emailVerified: true });
    let again!: Promise<unknown>;
    await admin.transaction(async (tx) => {
      // The lock order of acceptInvitation: the invitation, then the member (which touches the store), then the acceptance.
      await tx.select().from(storeInvitation).where(eq(storeInvitation.storeId, storeId)).for("update");
      again = reinviteStoreOwner(op, storeId, "b@seller.test", acceptUrl).then(() => "sent", (e: { code?: string }) => e.code);
      await new Promise((r) => setTimeout(r, 400)); // the operator's request now waits on the invitation row
      await tx.insert(membership).values({ storeId, userId: "u-a", role: "owner" });
      await tx.update(storeInvitation).set({ acceptedAt: new Date(), acceptedUserId: "u-a" }).where(eq(storeInvitation.storeId, storeId));
    });
    expect(await again).toBe("already_member");
    expect(await platform.select().from(storeInvitation).where(eq(storeInvitation.storeId, storeId))).toHaveLength(1);
  });

  it("an existing account owns the store at once, without an invitation", async () => {
    const { op } = await makeStore("toko-a");
    await admin.insert(user).values({ id: "u-ada", email: "ada@seller.test", name: "Ada", emailVerified: true });
    const storeId = await createStoreForOwnerEmail(op, { slug: "toko-ada", name: "Toko Ada", ownerEmail: "ada@seller.test" }, acceptUrl);
    expect(await platform.select({ u: membership.userId, r: membership.role }).from(membership).where(eq(membership.storeId, storeId))).toEqual([{ u: "u-ada", r: "owner" }]);
    expect(await platform.select().from(storeInvitation).where(eq(storeInvitation.storeId, storeId))).toEqual([]);
    // The trial runs from now, so the owner is told.
    const mails = (await platform.execute(sql`select to_email, text_body from mail_outbox where subject = 'Toko Toko Ada sudah dibuat untukmu'`)) as unknown as { to_email: string; text_body: string }[];
    expect(mails.map((m) => m.to_email)).toEqual(["ada@seller.test"]);
    expect(mails[0]!.text_body).toContain("/seller/billing");
  });
});
