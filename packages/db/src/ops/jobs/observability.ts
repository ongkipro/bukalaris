import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Executor } from "../../client.ts";
import { pageAt } from "../../platform/page.ts";
import { auditLog, job, store } from "../../schema.ts";
import { containing, searchText } from "../../seller/commerce/search.ts";
import { kindPolicy } from "./jobs.ts";

// Queryable job-system metrics (OBS-6, OBS-7, T-74): lag per kind, dead letters, replay audit. Plain functions over
// the database for the Owner console health view and alert checks; no external metrics stack. Platform role only
// (the app role cannot read platform jobs or the audit log). The caller supplies the clock.

export type KindLag = {
  kind: string;
  priority: number;
  pending: number;
  running: number;
  dead: number;
  unknown: number;
  /** Age of the oldest `pending` job that is already due (OBS-6 "outbox lag"); null when nothing is waiting. */
  oldestDueAgeMs: number | null;
};

/** One row per kind and priority class, for kinds that have at least one live, dead or unknown job. */
export async function jobLagByKind(db: Executor, now: Date): Promise<KindLag[]> {
  const at = sql`${now.toISOString()}::timestamptz`;
  const rows = await db.execute<{ kind: string; priority: number; pending: string; running: string; dead: string; unknown: string; lag_ms: string | null }>(sql`
    select kind, priority,
      count(*) filter (where status = 'pending') as pending,
      count(*) filter (where status = 'running') as running,
      count(*) filter (where status = 'dead') as dead,
      count(*) filter (where status = 'unknown') as unknown,
      floor(extract(epoch from (${at} - min(next_attempt_at) filter (where status = 'pending' and next_attempt_at <= ${at}))) * 1000) as lag_ms
    from job
    where status in ('pending', 'running', 'dead', 'unknown')
    group by kind, priority
    order by priority, kind`);
  return rows.map((r) => ({
    kind: r.kind,
    priority: r.priority,
    pending: Number(r.pending),
    running: Number(r.running),
    dead: Number(r.dead),
    unknown: Number(r.unknown),
    oldestDueAgeMs: r.lag_ms === null ? null : Number(r.lag_ms),
  }));
}

/** What a mail is for, from the columns that say so; the subject and the store are never read. */
export const MAIL_KIND = sql`case when one_time_purpose is not null then one_time_purpose when order_id is not null then 'order_' || recipient when event_key is not null then 'affiliate' else 'other' end`;
export const MAIL_KINDS = ["invitation", "recovery", "support_recovery", "buyer_proof", "order_buyer", "order_seller", "affiliate", "other"] as const;
export type MailKind = (typeof MAIL_KINDS)[number];
/** The mails whose delivery job stands in `unknown`: neither sent nor waiting. */
export const UNKNOWN_MAILS = sql`(select (payload ->> 'mailId')::bigint from job where kind = 'mail.deliver' and status = 'unknown')`;
/** The provider answered 401, 403 or 429 and took nothing, so sending again cannot send twice. Never a network error, a 5xx or the generic text. */
export const refusedUnsent = (j: { kind: string; status: string; lastError: string | null }) => j.kind === "mail.deliver" && j.status === "unknown" && /^(Error: )?mail provider refused: http_(401|403|429):(\d+|unrecognised)$/.test(j.lastError ?? "");

export type DeadLetter = { id: number; storeId: number | null; storeName: string | null; attempts: number; updatedAt: Date; /** Of a `mail.deliver` job: which mail, with a masked address (`scrubbedLetters`). */ mail?: { id: number; kind: MailKind; to: string } };
/** Jobs of one kind that stopped in the same state with the same error text. */
export type DeadLetterGroup = {
  key: string;
  kind: string;
  status: "dead" | "unknown";
  lastError: string | null;
  count: number;
  newestAt: Date;
  oldestAt: Date;
  /** `dead` and replay-safe: an audited requeue is allowed. */
  requeueable: boolean;
  /** Unknown mails that were surely not sent (`refusedUnsent`): the group may be sent again in one press. */
  resendable: boolean;
  /** The newest of them, at most `DEAD_LETTER_JOBS`. */
  jobs: DeadLetter[];
};

export const DEAD_LETTERS_PAGE_SIZE = 10;
export const DEAD_LETTER_JOBS = 50;
/** What one page of dead letters shows. `kinds`: the job kinds whose shown name matched `q` (names live in the web app). */
export type DeadLetterFilter = { status?: "dead" | "unknown" | undefined; q?: string; kinds?: string[]; page?: number };
export type DeadLetterPage = { counts: { kind: string; status: "dead" | "unknown"; count: number }[]; groups: DeadLetterGroup[]; total: number; page: number; pages: number };
/** Names one group: what `requeueDeadGroup` finds the same jobs by. */
export const deadLetterKey = sql<string>`md5(${job.kind} || '|' || ${job.status} || '|' || coalesce(${job.lastError}, ''))`;
/** Dead and unknown jobs grouped by kind, state and equal error, the newest failure first, one page of groups (D-91), with the counts per kind and state of ALL jobs (alert: any `dead` money kind). */
export async function deadLetters(db: Executor, { status, q = "", kinds = [], page = 1 }: DeadLetterFilter = {}): Promise<DeadLetterPage> {
  const counts = await db
    .select({ kind: job.kind, status: job.status, count: sql<number>`count(*)::int` })
    .from(job)
    .where(inArray(job.status, ["dead", "unknown"]))
    .groupBy(job.kind, job.status)
    .orderBy(job.kind, job.status);
  const text = searchText(q);
  const where = and(
    inArray(job.status, status ? [status] : ["dead", "unknown"]),
    text ? or(sql`${job.id}::text = ${text}`, ilike(job.kind, containing(text)), ilike(job.lastError, containing(text)), kinds.length ? inArray(job.kind, kinds) : undefined) : undefined,
  );
  const grouped = db
    .select({
      key: deadLetterKey.as("key"), kind: sql<string>`min(${job.kind})`.as("kind"), status: sql<"dead" | "unknown">`min(${job.status})`.as("status"), lastError: sql<string | null>`min(${job.lastError})`.as("last_error"),
      count: sql<number>`count(*)::int`.as("count"), newestAt: sql`max(${job.updatedAt})`.mapWith(job.updatedAt).as("newest_at"), oldestAt: sql`min(${job.updatedAt})`.mapWith(job.updatedAt).as("oldest_at"),
    })
    .from(job)
    .where(where)
    .groupBy(sql`1`)
    .as("grouped");
  const [n] = await db.select({ total: sql<number>`count(*)::int` }).from(grouped);
  const at = pageAt(n!.total, page, DEAD_LETTERS_PAGE_SIZE);
  const groups = await db.select().from(grouped).orderBy(desc(grouped.newestAt), grouped.key).limit(DEAD_LETTERS_PAGE_SIZE).offset(at.offset);
  const ranked = db
    .select({ key: deadLetterKey.as("key"), id: job.id, storeId: job.storeId, attempts: job.attempts, updatedAt: job.updatedAt, place: sql<number>`row_number() over (partition by ${deadLetterKey} order by ${job.updatedAt} desc, ${job.id} desc)`.as("place") })
    .from(job)
    .where(and(where, groups.length ? inArray(deadLetterKey, groups.map((g) => g.key)) : sql`false`))
    .as("ranked");
  const jobs = groups.length ? await db.select({ key: ranked.key, id: ranked.id, storeId: ranked.storeId, storeName: store.name, attempts: ranked.attempts, updatedAt: ranked.updatedAt }).from(ranked).leftJoin(store, eq(store.id, ranked.storeId)).where(sql`${ranked.place} <= ${DEAD_LETTER_JOBS}`).orderBy(ranked.place) : [];
  return {
    counts: counts.map((c) => ({ ...c, status: c.status as "dead" | "unknown" })),
    groups: groups.map((g) => ({ ...g, requeueable: g.status === "dead" && kindPolicy(g.kind).replaySafe, resendable: refusedUnsent(g), jobs: jobs.filter((j) => j.key === g.key).map(({ key: _, ...j }) => j) })),
    total: n!.total,
    page: at.page,
    pages: at.pages,
  };
}

/** Replay and reconciliation audit (OBS-7): who requeued, reconciled, rebuilt or changed a retention period, newest first. */
export const REPLAY_AUDIT_ACTIONS = ["jobs.requeue", "jobs.reconcile", "projection.rebuild", "retention.set"] as const;
export function replayAudit(db: Executor, opts: { limit?: number } = {}) {
  return db
    .select({ id: auditLog.id, actorUserId: auditLog.actorUserId, action: auditLog.action, storeId: auditLog.storeId, reason: auditLog.reason, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(inArray(auditLog.action, [...REPLAY_AUDIT_ACTIONS]))
    .orderBy(desc(auditLog.id))
    .limit(opts.limit ?? 50);
}
