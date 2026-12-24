import { desc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { consoleNotices, createNotice, endNotice, NOTICE_MAX_DAYS, runningNotices } from "../src/ops/notices.ts";
import { auditLog, membership, platformNotice } from "../src/schema.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { admin, db, makeOperator, makeStore, makeUser, platform, seller } from "./helpers.ts";

// T-191, notice lane: who may publish, when a notice is shown, and what the database itself refuses.
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string; cause?: { code?: string } }) => e.cause?.code ?? e.code ?? e.name);
const HOUR = 3_600_000;
/** What the date field sends: the WIB wall clock, to the minute. */
const wib = (offset: number) => new Date(Date.now() + offset + 7 * HOUR).toISOString().slice(0, 16);
const draft = (over: Record<string, unknown> = {}) => ({ title: "Kurir sedang gangguan", body: "Booking JNE tertunda.", tone: "info", startsAt: "", endsAt: wib(2 * HOUR), ...over });
const put = async (title: string, startsAt: number, endsAt: number, over: Partial<typeof platformNotice.$inferInsert> = {}) =>
  (await admin.insert(platformNotice).values({ title, body: "Isi pengumuman", startsAt: new Date(Date.now() + startsAt), endsAt: new Date(Date.now() + endsAt), createdBy: "x", ...over }).returning())[0]!.id;
const DENIED = "42501";

let op: OperatorScope;
beforeEach(async () => {
  await admin.execute(sql`truncate platform_notice restart identity`);
  op = await makeOperator(["settings.manage"]);
});

describe("what a seller sees", () => {
  it("leaves out a notice before its start, after its end and ended early", async () => {
    const { owner } = await makeStore("t191-a");
    await put("Belum mulai", HOUR, 2 * HOUR);
    await put("Sudah lewat", -2 * HOUR, -HOUR);
    await put("Diakhiri", -HOUR, HOUR, { endedAt: new Date(), endedBy: "x" });
    const id = await put("Berjalan", -HOUR, HOUR);
    expect(await runningNotices(owner)).toEqual([{ id, title: "Berjalan", body: "Isi pengumuman", tone: "info" }]);
  });

  it("is the same for the owner and the staff of every store, newest warning first", async () => {
    const [a, b] = [await makeStore("t191-b"), await makeStore("t191-c")];
    const staffId = await makeUser("staff");
    await platform.insert(membership).values({ storeId: b.storeId, userId: staffId, role: "staff" });
    await put("Info baru", -HOUR, HOUR);
    await put("Peringatan lama", -3 * HOUR, HOUR, { tone: "warning" });
    await put("Peringatan baru", -2 * HOUR, HOUR, { tone: "warning" });
    for (const scope of [a.owner, b.owner, await seller(staffId)]) expect((await runningNotices(scope)).map((n) => n.title)).toEqual(["Peringatan baru", "Peringatan lama", "Info baru"]);
  });
});

describe("publishing and ending", () => {
  it("runs at once without a start, waits with one, and is gone once ended; the audit rows hold the id and no words", async () => {
    const { owner } = await makeStore("t191-d");
    const now = await createNotice(op, draft({ title: "  <b>Gangguan</b> kurir ", body: "Baris satu\r\nhttps://contoh.id" }));
    const later = await createNotice(op, draft({ title: "Pemeliharaan malam", startsAt: wib(HOUR), endsAt: wib(3 * HOUR) }));
    expect(await runningNotices(owner)).toEqual([{ id: now, title: "<b>Gangguan</b> kurir", body: "Baris satu\nhttps://contoh.id", tone: "info" }]);
    expect((await consoleNotices(op)).map((n) => [n.id, n.state])).toEqual([[now, "running"], [later, "scheduled"]]);
    await endNotice(op, String(now));
    await endNotice(op, later);
    expect(await runningNotices(owner)).toEqual([]);
    expect((await consoleNotices(op)).map((n) => n.state)).toEqual(["over", "over"]);
    expect(await code(endNotice(op, now))).toBe("notice_over");
    const rows = await admin.select().from(auditLog).where(eq(auditLog.actorUserId, op.userId)).orderBy(desc(auditLog.id));
    expect(rows.map((r) => [r.action, r.subjectKind, r.subjectId])).toEqual([["notice.end", "platform_notice", String(later)], ["notice.end", "platform_notice", String(now)], ["notice.create", "platform_notice", String(later)], ["notice.create", "platform_notice", String(now)]]);
    expect(JSON.stringify(rows)).not.toMatch(/Gangguan|contoh|Pemeliharaan/);
  });

  it("refuses an operator without settings.manage on every operation, and writes nothing", async () => {
    const id = await put("Berjalan", -HOUR, HOUR);
    const other = await makeOperator(["tenants.manage", "providers.manage", "audit.read"]);
    expect(await code(consoleNotices(other))).toBe("forbidden");
    expect(await code(createNotice(other, draft()))).toBe("forbidden");
    expect(await code(endNotice(other, id))).toBe("forbidden");
    expect((await admin.select().from(platformNotice)).map((n) => [n.id, n.endedAt])).toEqual([[id, null]]);
  });

  it("refuses wrong words and a wrong period before the database does", async () => {
    const DAY = 24 * HOUR;
    for (const over of [{ title: "ab" }, { title: "😀😀" }, { title: "x".repeat(81) }, { title: "dua\nbaris" }, { body: " a " }, { body: "x".repeat(501) }, { body: "abc\0def" }, { tone: "error" }, { endsAt: "" }, { id: 9 }])
      expect(await code(createNotice(op, draft(over))), JSON.stringify(over)).toBe("ZodError");
    for (const over of [{ startsAt: wib(-HOUR) }, { endsAt: wib(-HOUR) }, { startsAt: wib(3 * HOUR) }, { endsAt: wib(NOTICE_MAX_DAYS * DAY + HOUR) }]) expect(await code(createNotice(op, draft(over))), JSON.stringify(over)).toBe("notice_period");
    expect(await code(createNotice(op, draft({ endsAt: "besok" })))).toBe("promotion_window");
    for (const id of ["", "abc", "-1", "1.5", 0]) expect(await code(endNotice(op, id))).toBe("ZodError");
    expect(await admin.select().from(platformNotice)).toEqual([]);
    expect(await createNotice(op, draft({ title: "😀".repeat(80), startsAt: wib(0), endsAt: wib(NOTICE_MAX_DAYS * DAY - HOUR) }))).toBeGreaterThan(0); // the running minute is now
  });
});

describe("what the database refuses", () => {
  it("the app role only reads", async () => {
    const id = await put("Berjalan", -HOUR, HOUR);
    expect(await code(db.select().from(platformNotice))).toBe("ok");
    expect(await code(db.insert(platformNotice).values({ title: "Palsu", body: "Palsu", startsAt: new Date(), endsAt: new Date(Date.now() + HOUR), createdBy: "x" }))).toBe(DENIED);
    expect(await code(db.update(platformNotice).set({ endedAt: new Date(), endedBy: "x" }).where(eq(platformNotice.id, id)))).toBe(DENIED);
    expect(await code(db.delete(platformNotice).where(eq(platformNotice.id, id)))).toBe(DENIED);
  });

  it("the platform role ends a notice but never changes its words or period, nor deletes it", async () => {
    const id = await put("Berjalan", -HOUR, HOUR);
    for (const set of [{ title: "Lain" }, { body: "Lain" }, { tone: "warning" as const }, { startsAt: new Date() }, { endsAt: new Date(Date.now() + 9 * HOUR) }, { createdBy: "y" }])
      expect(await code(platform.update(platformNotice).set(set).where(eq(platformNotice.id, id))), Object.keys(set)[0]).toBe(DENIED);
    expect(await code(platform.delete(platformNotice).where(eq(platformNotice.id, id)))).toBe(DENIED);
    expect(await code(platform.update(platformNotice).set({ endedAt: new Date(), endedBy: "x" }).where(eq(platformNotice.id, id)))).toBe("ok");
  });
});

it("the browser's list of notices put away holds ids only, keeps the earlier ones and stays short", async () => {
  // By URL, so this package's type check does not compile the web app.
  const web = (await import(/* @vite-ignore */ new URL("../../../apps/web/src/lib/notice-away.ts", import.meta.url).href)) as { noticesAway: (v?: string) => number[]; noticeAwayCookie: (cookies: string, id: number, secure: boolean) => string };
  expect(web.noticesAway("3.x.<b>.12..1e3.9999999999999999")).toEqual([3, 12]);
  expect(web.noticesAway(undefined)).toEqual([]);
  expect(web.noticeAwayCookie("a=1; bl_notice_away=3.5; z=2", 7, true)).toBe("bl_notice_away=3.5.7; Path=/seller; Max-Age=2592000; SameSite=Lax; Secure");
  const full = Array.from({ length: 40 }, (_, i) => i + 1).join(".");
  expect(web.noticeAwayCookie(`bl_notice_away=${full}`, 41, false)).toMatch(/^bl_notice_away=2\.3\..*\.41; Path=\/seller; Max-Age=2592000; SameSite=Lax$/);
});
