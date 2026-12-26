import { eq, like, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { claimBatch, getHandler, runOnce } from "../src/ops/jobs/jobs.ts";
import { reconcileUnknownJobs } from "../src/ops/jobs/manage.ts";
import { NOTICE_MAIL_BATCH } from "../src/ops/jobs/notice-mail.ts";
import { consoleNotices, createNotice, endNotice, NOTICE_MAIL } from "../src/ops/notices.ts";
import { fakeProviders } from "../src/payments/providers.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { job, mailOutbox, membership, platformNotice, store, user } from "../src/schema.ts";
import { admin, makeOperator, makeStore, makeUser, platform } from "./helpers.ts";

// T-207: a notice by e-mail: whom it reaches, when, and that nobody gets it twice.
const HOUR = 3_600_000;
const wib = (offset: number) => new Date(Date.now() + offset + 7 * HOUR).toISOString().slice(0, 16);
const publish = (over: Record<string, unknown> = {}) => createNotice(op, { title: "Kurir sedang gangguan", body: "Booking JNE tertunda.", tone: "info", startsAt: "", endsAt: wib(9 * HOUR), byMail: true, ...over });
const mails = async () => (await platform.select({ to: mailOutbox.toEmail }).from(mailOutbox).where(like(mailOutbox.subject, "[Bukalaris] %")).orderBy(mailOutbox.toEmail)).map((m) => m.to);
const jobs = () => platform.select().from(job).where(eq(job.kind, NOTICE_MAIL)).orderBy(job.id);
/** Runs what is due, and what a waiting job would do once its time has come. */
const work = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) {
    await admin.execute(sql`update job set next_attempt_at = now() where kind = ${NOTICE_MAIL} and status = 'pending' and payload ->> 'after' <> ''`);
    await runOnce(platform, { workerId: "t207", batch: 50 });
  }
};
const mailOf = async (userId: string) => (await admin.select({ email: user.email }).from(user).where(eq(user.id, userId)))[0]!.email;
const start = (id: number) => admin.transaction(async (tx) => {
  await tx.execute(sql`update platform_notice set starts_at = now() - interval '1 minute' where id = ${id}`);
  await tx.execute(sql`update job set next_attempt_at = now() where kind = ${NOTICE_MAIL}`);
});

let op: OperatorScope;
beforeEach(async () => {
  await admin.execute(sql`truncate platform_notice restart identity`);
  op = await makeOperator(["settings.manage"]);
});

describe("whom it reaches", () => {
  it("one mail to each owner of an active store: not to staff, a suspended store or person, a demo store, and once for two stores", async () => {
    const [a, b, shut, demo, blocked] = [await makeStore("t207-a"), await makeStore("t207-b"), await makeStore("t207-shut"), await makeStore("demo-t207"), await makeStore("t207-blocked")];
    await platform.insert(membership).values([
      { storeId: b.storeId, userId: a.owner.userId, role: "owner" },
      { storeId: shut.storeId, userId: a.owner.userId, role: "owner" },
      { storeId: a.storeId, userId: await makeUser("t207-staff"), role: "staff" },
    ]);
    await admin.update(store).set({ status: "suspended" }).where(eq(store.id, shut.storeId));
    await admin.execute(sql`update "user" set suspended_at = now() where id = ${blocked.owner.userId}`);
    void demo;
    const id = await publish();
    expect(await mails()).toEqual([]); // the request queues one job and mails nobody
    expect(await jobs()).toHaveLength(1);
    await work();
    expect(await mails()).toEqual([await mailOf(a.owner.userId), await mailOf(b.owner.userId)].sort());
    const [m] = await platform.select().from(mailOutbox).where(like(mailOutbox.subject, "[Bukalaris] %"));
    expect(m).toMatchObject({ subject: "[Bukalaris] Kurir sedang gangguan", htmlBody: null });
    expect(m!.textBody).toMatch(/^Booking JNE tertunda\.\n\nBuka Seller Admin: http.*\/seller$/);
    expect(await consoleNotices(op)).toMatchObject([{ id, state: "running", mail: { queued: 2, done: true } }]);
  });

  it("nobody when the box is not ticked, as for every notice published before", async () => {
    await makeStore("t207-c");
    await publish({ byMail: undefined });
    await work();
    expect([await jobs(), await mails()]).toEqual([[], []]);
    expect((await consoleNotices(op))[0]!.mail).toBeNull();
  });
});

describe("when it goes", () => {
  it("a scheduled notice is mailed at its start, not when it is saved", async () => {
    const { owner } = await makeStore("t207-d");
    const id = await publish({ startsAt: wib(2 * HOUR) });
    await work();
    expect(await mails()).toEqual([]);
    const [queued] = await jobs();
    const [n] = await admin.select().from(platformNotice);
    expect(queued!.nextAttemptAt).toEqual(n!.startsAt);
    expect((await consoleNotices(op))[0]).toMatchObject({ state: "scheduled", mail: { queued: 0, done: false } });
    // Even a job that runs too early sends nothing and stays.
    await admin.execute(sql`update job set next_attempt_at = now() where kind = ${NOTICE_MAIL}`);
    await runOnce(platform, { workerId: "t207" });
    expect(await mails()).toEqual([]);
    expect((await jobs())[0]!.status).toBe("pending");
    await start(id);
    await work();
    expect(await mails()).toEqual([await mailOf(owner.userId)]);
  });

  it("one ended before its start is never mailed, nor one whose time passed while no worker ran", async () => {
    await makeStore("t207-e");
    const taken = await publish({ startsAt: wib(2 * HOUR) });
    await endNotice(op, taken);
    await start(taken);
    const missed = await publish();
    await admin.execute(sql`update platform_notice set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = ${missed}`);
    await work();
    expect(await mails()).toEqual([]);
    expect((await jobs()).map((j) => j.status)).toEqual(["done", "done"]);
  });
});

describe("nobody gets it twice", () => {
  it("a crash after the mails were committed is not run again", async () => {
    await makeStore("t207-f");
    await publish();
    const [j] = (await claimBatch(platform, "w1", 50)).filter((r) => r.kind === NOTICE_MAIL);
    await getHandler(NOTICE_MAIL)!({ db: platform, providers: fakeProviders }, j!); // the worker dies before it completes the job
    expect(await mails()).toHaveLength(1);
    // Only the mark on the job stands here: the notice itself is made to look unfinished.
    await admin.execute(sql`update platform_notice set mailed_at = null`);
    await admin.execute(sql`update job set locked_until = now() - interval '1 second' where kind = ${NOTICE_MAIL}`);
    await work();
    expect(await mails()).toHaveLength(1);
    expect((await jobs()).map((r) => r.status)).toEqual(["unknown"]);
    await reconcileUnknownJobs(platform);
    expect((await jobs()).map((r) => r.status)).toEqual(["done"]);
  });

  it("goes on in batches from where it stopped, a failed batch leaves nothing behind, and ending the notice stops the rest", async () => {
    const { storeId } = await makeStore("t207-g");
    const extra = Array.from({ length: NOTICE_MAIL_BATCH + 20 }, (_, i) => `t207-many-${String(i).padStart(3, "0")}`);
    await admin.insert(user).values(extra.map((id) => ({ id, name: id, email: `${id}@example.test` })));
    await admin.insert(membership).values(extra.map((userId) => ({ storeId, userId, role: "owner" as const })));
    await admin.execute(sql`update "user" set email = 'bukan alamat' where id = 't207-many-000'`); // stops nobody behind it
    const id = await publish();
    // The database refuses the count at the end of the batch: the mails written before it must go too.
    await admin.execute(sql`revoke update on platform_notice from bukalaris_platform`);
    await admin.execute(sql`revoke update (mails_queued) on platform_notice from bukalaris_platform`);
    try {
      await runOnce(platform, { workerId: "t207" });
      expect(await mails()).toEqual([]);
    } finally {
      await admin.execute(sql`grant update (ended_at, ended_by, mails_queued, mailed_at) on platform_notice to bukalaris_platform`);
    }
    await admin.execute(sql`update job set next_attempt_at = now() where kind = ${NOTICE_MAIL}`);
    await runOnce(platform, { workerId: "t207" });
    expect(await mails()).toHaveLength(NOTICE_MAIL_BATCH - 1);
    expect((await consoleNotices(op))[0]!.mail).toEqual({ queued: NOTICE_MAIL_BATCH - 1, done: false });
    const next = (await jobs())[1]!;
    expect(next.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 30_000);
    await work();
    const all = await mails();
    expect(all).toHaveLength(NOTICE_MAIL_BATCH + 20); // 120 of them less the bad address, and the owner of the store
    expect(new Set(all).size).toBe(all.length);
    expect((await consoleNotices(op)).find((n) => n.id === id)!.mail).toEqual({ queued: all.length, done: true });

    const second = await publish({ title: "Kedua" });
    await runOnce(platform, { workerId: "t207", batch: 200 });
    await endNotice(op, second);
    await work();
    expect(await mails()).toHaveLength(all.length + NOTICE_MAIL_BATCH - 1);
    expect((await consoleNotices(op)).find((n) => n.id === second)).toMatchObject({ state: "over", mail: { queued: NOTICE_MAIL_BATCH - 1, done: false } });
  });
});
