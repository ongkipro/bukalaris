import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { consoleJobHealth } from "../src/ops/console.ts";
import { cleanupHealth, schedulerHealth } from "../src/ops/jobs/scheduler.ts";
import { purgeExpiredSessions } from "../src/platform/accounts.ts";
import { setStoreStatus } from "../src/platform/platform.ts";
import { mailOutbox, membership, session, store, user } from "../src/schema.ts";
import { admin, makeOperator, makeStore, makeUser, platform } from "./helpers.ts";

// T-205, launch lane: the mail of a suspended store (S2), expired sign-ins (S6) and the trace of the cleanup command (S7).

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const clear = () => admin.execute(sql`truncate scheduler_heartbeat`);
beforeEach(clear);
afterAll(clear);

describe("S2: suspending or reactivating a store tells its owners", () => {
  const mails = () => platform.select({ to: mailOutbox.toEmail, subject: mailOutbox.subject, text: mailOutbox.textBody }).from(mailOutbox).orderBy(mailOutbox.toEmail);
  const emailOf = async (id: string) => (await platform.select({ email: user.email }).from(user).where(eq(user.id, id)))[0]!.email.toLowerCase();
  const reason = "laporan penipuan dari pembeli Siti";
  beforeEach(() => {
    vi.stubEnv("SUPPORT_WHATSAPP", "6281100000000");
    vi.stubEnv("SUPPORT_EMAIL", "bantuan@bukalaris.test");
  });

  it("one mail to each owner per change, with the contact and never the internal reason; staff and a refused change get none", async () => {
    const s = await makeStore("toko-a");
    const [second, staff] = [await makeUser("owner-two"), await makeUser("staff")];
    await platform.insert(membership).values([{ storeId: s.storeId, userId: second, role: "owner" }, { storeId: s.storeId, userId: staff, role: "staff" }]);
    const owners = [await emailOf(s.ownerId), await emailOf(second)].sort();
    await expect(setStoreStatus(s.op, s.storeId, { status: "suspended", reason, storeName: "salah" })).rejects.toMatchObject({ code: "name_mismatch" });
    expect(await mails()).toEqual([]);

    for (const [status, reasonCode, subject] of [["suspended", "payment_dispute", "Toko Toko toko-a ditangguhkan"], ["active", "case_resolved", "Penangguhan toko Toko toko-a dicabut"]] as const) {
      await admin.execute(sql`truncate mail_outbox cascade`);
      await setStoreStatus(s.op, s.storeId, { status, reasonCode, reason });
      await expect(setStoreStatus(s.op, s.storeId, { status, reasonCode, reason })).rejects.toMatchObject({ code: "conflict" });
      const sent = await mails();
      expect(sent.map((m) => m.to), status).toEqual(owners);
      for (const m of sent) {
        expect(m.subject).toBe(subject);
        expect(m.text).toContain("https://wa.me/6281100000000");
        expect(m.text).toContain("bantuan@bukalaris.test");
        for (const secret of [reason, "Siti", reasonCode]) expect(m.subject + m.text).not.toContain(secret);
      }
    }
  });

  it("the mail and the change are one transaction: when the mail cannot be written, the store keeps its status", async () => {
    const s = await makeStore("toko-a");
    vi.stubEnv("SUPPORT_EMAIL", "bukan alamat");
    await expect(setStoreStatus(s.op, s.storeId, { status: "suspended", reason })).rejects.toThrow("SUPPORT_EMAIL");
    expect(await platform.select({ status: store.status }).from(store).where(eq(store.id, s.storeId))).toEqual([{ status: "active" }]);
    expect(await mails()).toEqual([]);
  });
});

/** Sign-ins that ended this many days ago (negative: still live). */
async function signIns(days: Record<string, number>) {
  const userId = await makeUser("masuk");
  for (const [id, ago] of Object.entries(days)) await platform.insert(session).values({ id, token: id, userId, expiresAt: sql`now() - ${ago} * interval '1 day'` as unknown as Date });
}
const left = async () => (await platform.select({ id: session.id }).from(session).orderBy(session.id)).map((r) => r.id);

describe("S6: expired sign-ins", () => {
  it("only those that expired more than 30 days ago go, the oldest first and no more than the limit", async () => {
    await signIns({ live: -5, justEnded: 0.01, ended29: 29.9, ended31: 30.1, ended60: 60, ended90: 90 });
    expect(await purgeExpiredSessions(platform, 2)).toBe(2);
    expect(await left()).toEqual(["ended29", "ended31", "justEnded", "live"]);
    expect(await purgeExpiredSessions(platform, 2)).toBe(1);
    expect(await purgeExpiredSessions(platform, 2)).toBe(0);
    expect(await left()).toEqual(["ended29", "justEnded", "live"]);
  });
});

describe("S7: the cleanup command leaves a trace", () => {
  const run = (env: Record<string, string> = {}) => spawnSync("node", [root("src/cleanup.ts")], { env: { ...process.env, BUYER_DATA_RETENTION_DAYS: "", ...env }, encoding: "utf8" });

  it("a good run, a failed run and a good run again: the console shows each, and the exit code stays", async () => {
    const op = await makeOperator(["ops.read"]);
    const shown = async () => (await consoleJobHealth(op)).cleanup;
    expect(await shown()).toEqual({ state: "absent", lastDoneAt: null, lastFailedAt: null });

    await signIns({ live: -5, ended31: 31 });
    const good = run();
    expect(good.status, good.stderr).toBe(0);
    expect(good.stdout).toContain('"expiredSignIns":1');
    expect(await left()).toEqual(["live"]);
    const first = await shown();
    expect(first).toMatchObject({ state: "ok", lastDoneAt: expect.any(Date), lastFailedAt: null });

    const bad = run({ CART_IDLE_HOURS: "0" });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('"event":"cleanup_failed"');
    expect(await shown()).toEqual({ state: "failing", lastDoneAt: first.lastDoneAt, lastFailedAt: expect.any(Date) });

    expect(run().status).toBe(0);
    const again = await shown();
    expect(again.state).toBe("ok");
    expect(again.lastDoneAt!.getTime()).toBeGreaterThan(again.lastFailedAt!.getTime());
    // A run that stopped coming, or that could not write its failure, is late after two pauses.
    expect((await cleanupHealth(platform, { now: new Date(again.lastDoneAt!.getTime() + 21 * 60_000) })).state).toBe("stale");
    expect((await schedulerHealth(platform)).state, "the scheduler's own row is another one").toBe("absent");
  });

  it("the container goes on after a failed run, with the pause the lateness is measured in", () => {
    expect(readFileSync(root("../../docker-compose.production.yml"), "utf8")).toContain("while :; do node src/cleanup.ts || true; sleep 600; done");
  });
});
