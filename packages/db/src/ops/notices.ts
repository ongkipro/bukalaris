// T-191 (D-107): notices from the platform to every seller. Plain text, the same for every store. The console publishes and ends them; Seller Admin reads the running ones.
import { and, desc, eq, gt, isNull, lte, not, sql } from "drizzle-orm";
import { z } from "zod";
import { jakartaInstant } from "../promotions/manage.ts";
import { DomainError, requireRead, type OperatorScope, type SellerScope } from "../platform/scoped.ts";
import { requirePlatformCap } from "./capabilities.ts";
import { consoleMutation } from "./console.ts";
import { enqueuePlatform } from "./jobs/jobs.ts";
import { NOTICE_TONES, platformNotice, type NoticeTone } from "./schema-notice.ts";

export const NOTICE_MAX_DAYS = 30;
/** T-207: the job that mails a notice to the owners; its handler is worker-only (`ops/jobs/notice-mail.ts`). */
export const NOTICE_MAIL = "notice.mail";
/** Ended notices the console lists. */
export const NOTICES_OVER_SHOWN = 50;
export type SellerNotice = { id: number; title: string; body: string; tone: NoticeTone };
export type ConsoleNotice = SellerNotice & { state: "running" | "scheduled" | "over"; startsAt: Date; /** When it stops, or stopped if it was ended early. */ until: Date; /** Null: not by e-mail. */ mail: { queued: number; done: boolean } | null };

const open = and(isNull(platformNotice.endedAt), gt(platformNotice.endsAt, sql`now()`))!;
const shown = { id: platformNotice.id, title: platformNotice.title, body: platformNotice.body, tone: platformNotice.tone };

/** What runs now, warnings first, then the newest. Every member may read it (`billing.read` is held by all roles). One read over `platform_notice_running_idx`. */
export async function runningNotices(scope: SellerScope): Promise<SellerNotice[]> {
  requireRead(scope, "billing.read");
  return scope.exec
    .select(shown)
    .from(platformNotice)
    .where(and(open, lte(platformNotice.startsAt, sql`now()`)))
    .orderBy(sql`${platformNotice.tone} = 'warning' desc`, desc(platformNotice.startsAt), desc(platformNotice.id))
    .limit(20);
}

/** SA-57: running, then scheduled, then the latest that are over. */
export async function consoleNotices(op: OperatorScope): Promise<ConsoleNotice[]> {
  await requirePlatformCap(op, "settings.manage");
  const read = { ...shown, startsAt: platformNotice.startsAt, endsAt: platformNotice.endsAt, endedAt: platformNotice.endedAt, byMail: platformNotice.byMail, queued: platformNotice.mailsQueued, mailedAt: platformNotice.mailedAt, scheduled: sql<boolean>`${platformNotice.startsAt} > now()` };
  const [live, over] = await Promise.all([
    op.exec.select(read).from(platformNotice).where(open).orderBy(sql`${platformNotice.startsAt} > now()`, platformNotice.startsAt, platformNotice.id),
    op.exec.select(read).from(platformNotice).where(not(open)).orderBy(sql`coalesce(${platformNotice.endedAt}, ${platformNotice.endsAt}) desc`, desc(platformNotice.id)).limit(NOTICES_OVER_SHOWN),
  ]);
  const view = (state?: "over") => ({ endsAt, endedAt, scheduled, byMail, queued, mailedAt, ...n }: (typeof live)[number]): ConsoleNotice => ({ ...n, state: state ?? (scheduled ? "scheduled" : "running"), until: endedAt ?? endsAt, mail: byMail ? { queued, done: mailedAt !== null } : null });
  return [...live.map(view()), ...over.map(view("over"))];
}

/** Counted in characters like the database does, not in UTF-16 units; a form posts line breaks as CRLF. */
const plain = (what: string, max: number, control: RegExp) => {
  const message = `${what} harus 3 sampai ${max} karakter.`;
  return z.string(message).overwrite((v) => v.replace(/\r\n?/g, "\n")).trim()
    .refine((v) => [...v].length >= 3 && [...v].length <= max, message)
    .refine((v) => !control.test(v), `${what} berisi karakter yang tidak bisa dipakai.`);
};
const input = z.strictObject({
  title: plain("Judul", 80, /\p{Cc}/u),
  body: plain("Isi", 500, /[^\P{Cc}\n]/u),
  tone: z.enum(NOTICE_TONES, "Pilih jenis pengumuman."),
  /** WIB wall clock, `YYYY-MM-DDTHH:mm`; empty means now. */
  startsAt: z.string().trim(),
  endsAt: z.string().trim().min(1, "Isi waktu selesai."),
  /** Also by e-mail, once to each owner of an active store, when the notice starts. */
  byMail: z.boolean().default(false),
});

export async function createNotice(op: OperatorScope, raw: unknown): Promise<number> {
  await requirePlatformCap(op, "settings.manage");
  const i = input.parse(raw);
  const from = i.startsAt ? jakartaInstant(i.startsAt) : null;
  const endsAt = jakartaInstant(i.endsAt);
  return consoleMutation(op, { capability: "settings.manage", action: "notice.create", targetKind: "platform_notice", targetId: String, reason: "create", reasonCode: "notice_create" }, async (tx) => {
    const [clock] = await tx.execute<{ now: Date | string }>(sql`select now() as now`);
    const now = new Date(clock!.now);
    // The field knows minutes only: the running minute is "now", an earlier one is a slip.
    if (from && from.getTime() < Math.floor(now.getTime() / 60_000) * 60_000) throw new DomainError("notice_period", "Waktu mulai sudah lewat. Kosongkan untuk mulai sekarang.");
    const startsAt = from && from > now ? from : now;
    if (endsAt <= startsAt) throw new DomainError("notice_period", "Waktu selesai harus setelah waktu mulai.");
    if (endsAt.getTime() - startsAt.getTime() > NOTICE_MAX_DAYS * 86_400_000) throw new DomainError("notice_period", `Pengumuman paling lama ${NOTICE_MAX_DAYS} hari.`);
    const [row] = await tx.insert(platformNotice).values({ title: i.title, body: i.body, tone: i.tone, startsAt, endsAt, byMail: i.byMail, createdBy: op.userId }).returning({ id: platformNotice.id });
    // Due at the start: the worker mails, never this request.
    if (i.byMail) await enqueuePlatform(tx, { kind: NOTICE_MAIL, key: `notice:${row!.id}`, payload: { noticeId: row!.id, after: "" }, runAt: startsAt });
    return row!.id;
  });
}

/** Ends a running notice now, or takes back a scheduled one. */
export async function endNotice(op: OperatorScope, rawId: unknown): Promise<void> {
  await requirePlatformCap(op, "settings.manage");
  const id = z.coerce.number("Pengumuman tidak ditemukan.").int("Pengumuman tidak ditemukan.").positive("Pengumuman tidak ditemukan.").parse(rawId);
  await consoleMutation(op, { capability: "settings.manage", action: "notice.end", targetKind: "platform_notice", targetId: String(id), reason: "end", reasonCode: "notice_end" }, async (tx) => {
    const [row] = await tx.update(platformNotice).set({ endedAt: sql`now()`, endedBy: op.userId }).where(and(eq(platformNotice.id, id), open)).returning({ id: platformNotice.id });
    if (!row) throw new DomainError("notice_over", "Pengumuman ini sudah selesai atau tidak ada.");
  });
}
