import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceName } from "../../../apps/web/src/lib/device.mts";
import { db as appPool } from "../src/client.ts";
import { localRoleUrl } from "../src/local-roles.ts";
import { endOwnSignIns, listOwnSignIns, RL_PASSWORD_CHANGE } from "../src/platform/accounts.ts";
import { account, auditLog, mailOutbox, session, sessionMfa, user } from "../src/schema.ts";
import { admin, db, makeUser, platform } from "./helpers.ts";

// C12, C14, C51: the real Better Auth instances of apps/web/src/lib/auth.ts on the test database, called the way the pages call them:
// `handler` with a Request for the HTTP endpoints, `api` with headers for the server actions.
vi.mock("../../../apps/web/node_modules/server-only/index.js", () => ({}));

type Surface = "seller" | "affiliate";
type Auth = {
  handler: (r: Request) => Promise<Response>;
  api: { changePassword: (i: { body: { currentPassword: string; newPassword: string }; headers: Headers }) => Promise<unknown> };
  $context: Promise<{ internalAdapter: { createVerificationValue: (v: { identifier: string; value: string; expiresAt: Date }) => Promise<unknown> } }>;
};
const ORIGIN = { seller: "http://app.localhost:3000", affiliate: "http://affiliate.localhost:3000" };
const OLD = "sandi-lama-123";
const NEW = "sandi-baru-456";
let auth: (s: Surface) => Auth;

beforeAll(async () => {
  Object.assign(process.env, {
    DATABASE_URL: localRoleUrl(process.env.TEST_DATABASE_URL!, "bukalaris_app"),
    BETTER_AUTH_SECRET: "test-only-auth-secret-0123456789abcdef0123456789",
    APP_ORIGIN: ORIGIN.seller,
    AFFILIATE_ORIGIN: ORIGIN.affiliate,
  });
  const path = fileURLToPath(new URL("../../../apps/web/src/lib/auth.ts", import.meta.url)); // a variable keeps the web app out of this package's type check
  ({ auth } = (await import(path)) as { auth: typeof auth });
});
beforeEach(() => admin.execute(sql`truncate mail_outbox restart identity cascade`));
afterAll(() => appPool().$client.end());

async function makeAccount(name: string) {
  const id = await makeUser(name);
  await platform.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(OLD) });
  const [u] = await platform.select({ email: user.email }).from(user).where(eq(user.id, id));
  return { id, email: u!.email };
}
const post = (s: Surface, path: string, body: unknown, headers: Record<string, string> = {}) =>
  auth(s).handler(new Request(`${ORIGIN[s]}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN[s], ...headers }, body: JSON.stringify(body) }));
const signIn = async (s: Surface, email: string, password: string, ua = "") => {
  await admin.execute(sql`delete from rate_limit where key like 'auth:%'`); // the sign-in budget is not what these tests are about
  const res = await post(s, "/sign-in/email", { email, password }, { "user-agent": ua });
  return { status: res.status, cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };
};
const sessionId = async (s: Surface, cookie: string) => {
  const res = await auth(s).handler(new Request(`${ORIGIN[s]}/api/auth/get-session`, { headers: { cookie } }));
  return ((await res.json()) as { session?: { id: string } } | null)?.session?.id ?? null;
};
const change = (s: Surface, cookie: string, currentPassword: string, newPassword = NEW) =>
  auth(s).api.changePassword({ body: { currentPassword, newPassword }, headers: new Headers({ cookie }) }).then(() => "ok", (e: { body?: { code?: string } }) => e.body?.code ?? String(e));
const mails = (email: string) => platform.select().from(mailOutbox).where(eq(mailOutbox.toEmail, email)).orderBy(mailOutbox.id);
const notices = async (email: string) => (await mails(email)).filter((m) => m.subject === "Kata sandi Bukalaris kamu diganti");
const actions = async (userId: string) => (await platform.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.actorUserId, userId)).orderBy(auditLog.id)).map((r) => r.action);
const resetToken = async (userId: string) => {
  const token = randomUUID();
  await (await auth("seller").$context).internalAdapter.createVerificationValue({ identifier: `reset-password:${token}`, value: userId, expiresAt: new Date(Date.now() + 60_000) });
  return token;
};

describe("password changed notice (C12) and recovery on the affiliate host (C14)", () => {
  it("the mailed link stays on the affiliate host, works once, ends the sessions and sends exactly one notice without a link", async () => {
    const a = await makeAccount("aff");
    const before = await signIn("affiliate", a.email, OLD);
    const ask = async (email: string) => {
      const res = await post("affiliate", "/request-password-reset", { email, redirectTo: "/affiliate/recovery/reset" });
      return { status: res.status, body: await res.text() };
    };
    expect(await ask("tidak-ada@test.local")).toEqual(await ask(a.email));
    expect(await mails("tidak-ada@test.local")).toEqual([]);
    const url = new URL(/http\S+/.exec((await mails(a.email))[0]!.textBody)![0]);
    expect(url.origin).toBe(ORIGIN.affiliate);
    expect(await notices(a.email), "asking changes nothing").toEqual([]);

    const opened = await auth("affiliate").handler(new Request(url));
    const target = new URL(opened.headers.get("location")!);
    expect(target.origin + target.pathname).toBe(`${ORIGIN.affiliate}/affiliate/recovery/reset`);
    const token = target.searchParams.get("token")!;
    expect((await post("affiliate", "/reset-password", { newPassword: NEW, token })).status).toBe(200);
    const again = await post("affiliate", "/reset-password", { newPassword: "sandi-ketiga-789", token });
    expect([again.status, ((await again.json()) as { code: string }).code]).toEqual([400, "INVALID_TOKEN"]);

    expect(await sessionId("affiliate", before.cookie)).toBeNull();
    expect((await signIn("affiliate", a.email, OLD)).status).toBe(401);
    expect((await signIn("affiliate", a.email, NEW)).status).toBe(200);
    const sent = await notices(a.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.textBody).toContain("WIB");
    expect(sent[0]!.textBody).not.toMatch(/https?:|token/i);
    expect(await actions(a.id)).toEqual(["password.reset"]);
  });

  it("a support link ends in the same reset: one notice", async () => {
    const a = await makeAccount("support");
    expect((await post("seller", "/reset-password", { newPassword: NEW, token: await resetToken(a.id) })).status).toBe(200);
    expect(await notices(a.email)).toHaveLength(1);
  });

  it("a mail that cannot be queued is logged and does not undo the reset", async () => {
    const a = await makeAccount("nomail");
    await platform.update(user).set({ email: "bukan alamat" }).where(eq(user.id, a.id)); // the mailer refuses this address
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post("seller", "/reset-password", { newPassword: NEW, token: await resetToken(a.id) });
    const lines = log.mock.calls.map((c) => String(c[0]));
    log.mockRestore();
    expect(res.status).toBe(200);
    expect(lines.filter((l) => l.includes("password_change_notice_failed"))).toHaveLength(1);
    expect(await actions(a.id)).toEqual(["password.reset"]);
    await platform.update(user).set({ email: a.email }).where(eq(user.id, a.id));
    expect((await signIn("seller", a.email, NEW)).status).toBe(200);
  });
});

describe("change the password while signed in (C51)", () => {
  it("a wrong current password changes nothing; the right one ends every other session, keeps this one and its second-factor record", async () => {
    const a = await makeAccount("ganti");
    const here = await signIn("seller", a.email, OLD);
    const lost = await signIn("seller", a.email, OLD);
    const portal = await signIn("affiliate", a.email, OLD);
    const id = (await sessionId("seller", here.cookie))!;
    await platform.insert(sessionMfa).values({ sessionId: id, userId: a.id, method: "totp" });

    expect(await change("seller", here.cookie, "salah-sekali-1")).toBe("INVALID_PASSWORD");
    expect(await change("seller", here.cookie, OLD, "pendek")).toBe("PASSWORD_TOO_SHORT");
    expect(await sessionId("seller", lost.cookie)).not.toBeNull();
    expect([await notices(a.email), await actions(a.id)]).toEqual([[], []]);
    expect((await signIn("seller", a.email, OLD)).status).toBe(200);

    expect(await change("seller", here.cookie, OLD)).toBe("ok");
    expect(await sessionId("seller", here.cookie)).toBe(id);
    expect(await sessionId("seller", lost.cookie)).toBeNull();
    expect(await sessionId("affiliate", portal.cookie)).toBeNull();
    expect((await platform.select({ id: session.id }).from(session).where(eq(session.userId, a.id))).map((s) => s.id)).toEqual([id]);
    expect(await platform.select().from(sessionMfa).where(eq(sessionMfa.sessionId, id))).toHaveLength(1);
    expect(await notices(a.email)).toHaveLength(1);
    expect(await actions(a.id)).toEqual(["password.change"]);
    expect((await signIn("seller", a.email, OLD)).status).toBe(401);
    expect((await signIn("seller", a.email, NEW)).status).toBe(200);
  });

  it("a failing audit row is logged; the change still succeeds, for a reset too", async () => {
    const a = await makeAccount("noaudit");
    const here = await signIn("seller", a.email, OLD);
    const lost = await signIn("seller", a.email, OLD);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await admin.execute(sql`alter table audit_log add constraint test_refuse_password check (action not like 'password.%') not valid`);
    try {
      expect(await change("seller", here.cookie, OLD)).toBe("ok");
      expect(await sessionId("seller", here.cookie)).not.toBeNull();
      expect(await sessionId("seller", lost.cookie)).toBeNull();
      expect((await post("seller", "/reset-password", { newPassword: "sandi-ketiga-789", token: await resetToken(a.id) })).status).toBe(200);
      expect(log.mock.calls.filter((c) => String(c[0]).includes("password_change_audit_failed"))).toHaveLength(2);
    } finally {
      await admin.execute(sql`alter table audit_log drop constraint test_refuse_password`);
      log.mockRestore();
    }
    expect(await notices(a.email)).toHaveLength(2);
    expect(await actions(a.id)).toEqual([]);
  });

  it("other sessions that cannot be ended are reported, and the notice and the audit row are still written", async () => {
    const a = await makeAccount("nosessions");
    const here = await signIn("seller", a.email, OLD);
    const lost = await signIn("seller", a.email, OLD);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await admin.execute(sql`create table test_session_hold (id text references session (id))`); // no cascade: the session cannot be deleted
    try {
      await admin.execute(sql`insert into test_session_hold values (${await sessionId("seller", lost.cookie)})`);
      expect(await change("seller", here.cookie, OLD)).toBe("PASSWORD_CHANGED_SESSIONS_KEPT");
      expect(log.mock.calls.filter((c) => String(c[0]).includes("password_change_sessions_not_ended"))).toHaveLength(1);
    } finally {
      await admin.execute(sql`drop table test_session_hold`);
      log.mockRestore();
    }
    expect(await sessionId("seller", lost.cookie)).not.toBeNull();
    const sent = await notices(a.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.textBody).toContain("Perangkat lain mungkin masih masuk.");
    expect(await actions(a.id)).toEqual(["password.change"]);
    expect((await signIn("seller", a.email, OLD)).status).toBe(401);
    expect((await signIn("seller", a.email, NEW)).status).toBe(200);
  });

  it("guesses share one budget per user over all sessions; after it even the right password is refused", async () => {
    const a = await makeAccount("tebak");
    const one = await signIn("seller", a.email, OLD);
    const two = await signIn("affiliate", a.email, OLD);
    for (let i = 0; i < RL_PASSWORD_CHANGE.limit; i++) expect(await change(i % 2 ? "seller" : "affiliate", i % 2 ? one.cookie : two.cookie, `salah-${i}-salah`)).toBe("INVALID_PASSWORD");
    expect(await change("seller", one.cookie, OLD)).toBe("PASSWORD_ATTEMPTS_EXCEEDED");
    expect((await signIn("seller", a.email, OLD)).status).toBe(200);
  });

  it("needs a session of this surface, and the native HTTP routes are closed", async () => {
    const a = await makeAccount("rute");
    const { cookie } = await signIn("seller", a.email, OLD);
    expect(await change("affiliate", cookie, OLD)).toBe("UNAUTHORIZED");
    expect((await post("seller", "/change-password", { currentPassword: OLD, newPassword: NEW }, { cookie })).status).toBe(404);
    expect((await post("seller", "/revoke-session", { token: "x" }, { cookie })).status).toBe(404);
    expect((await post("seller", "/revoke-sessions", {}, { cookie })).status).toBe(404);
    expect((await auth("seller").handler(new Request(`${ORIGIN.seller}/api/auth/list-sessions`, { headers: { cookie } }))).status).toBe(404);
    expect(await sessionId("seller", cookie)).not.toBeNull();
  });
});

describe("own sign-ins (C51)", () => {
  it("lists only this user's live sign-ins on this surface, without a token, and ends nothing else", async () => {
    const a = await makeAccount("daftar");
    const other = await makeAccount("lain");
    const ua = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
    const here = (await sessionId("seller", (await signIn("seller", a.email, OLD, ua)).cookie))!;
    const phone = (await sessionId("seller", (await signIn("seller", a.email, OLD, ua)).cookie))!;
    const third = (await sessionId("seller", (await signIn("seller", a.email, OLD)).cookie))!;
    const portal = (await sessionId("affiliate", (await signIn("affiliate", a.email, OLD)).cookie))!;
    const foreign = (await sessionId("seller", (await signIn("seller", other.email, OLD)).cookie))!;
    const expired = "seller.expired";
    await platform.insert(session).values({ id: expired, userId: a.id, token: randomUUID(), expiresAt: new Date(Date.now() - 1000) });
    const own = { userId: a.id, surface: "seller", currentSessionId: here };
    const left = async () => (await platform.select({ id: session.id }).from(session)).map((s) => s.id).sort();

    const list = await listOwnSignIns(db, own);
    expect(list.map((s) => [s.id, s.current])).toEqual([[here, true], [third, false], [phone, false]]);
    expect(Object.keys(list[0]!).sort()).toEqual(["createdAt", "current", "id", "userAgent"]);
    expect(deviceName(list[0]!.userAgent)).toBe("Chrome di Android");
    expect((await listOwnSignIns(db, { ...own, surface: "affiliate", currentSessionId: portal })).map((s) => s.id)).toEqual([portal]);

    for (const id of [foreign, portal, here, "seller.", "", "%"]) expect(await endOwnSignIns(platform, own, id), id).toBe(0);
    expect(await left()).toEqual([here, phone, third, portal, foreign, expired].sort());
    expect(await actions(a.id), "nothing ended, nothing recorded").toEqual([]);

    expect(await endOwnSignIns(platform, own, phone)).toBe(1);
    expect(await left()).toEqual([here, third, portal, foreign, expired].sort());
    expect(await endOwnSignIns(platform, own)).toBe(2);
    expect(await left()).toEqual([here, portal, foreign].sort());
    expect(await actions(a.id)).toEqual(["session.end", "session.end_others"]);
  });

  it("names a device in plain words", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)";
    expect(deviceName(`${mac} Chrome/140.0.0.0 Safari/537.36`)).toBe("Chrome di Mac");
    expect(deviceName(`${mac} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`)).toBe("Edge di Mac");
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari di iPhone");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox di Windows");
    expect(deviceName("Mozilla/5.0 (Linux; Android 14; SM-A556E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36")).toBe("Samsung Internet di Android");
    for (const unknown of [null, "", "<b>curl</b>"]) expect(deviceName(unknown)).toBe("Perangkat tidak dikenal");
  });
});
