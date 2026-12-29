import { sql } from "drizzle-orm";
import type { Executor } from "../../client.ts";
import { DomainError, type OperatorScope } from "../../platform/scoped.ts";
import { CUSTOM_RANGE_MAX_DAYS } from "../../seller/commerce/dashboard.ts";
import { requirePlatformCap } from "../capabilities.ts";
import { auditLog } from "../../schema.ts";
import { registerPlatformHandler } from "./jobs.ts";
import { registerSchedule } from "./scheduler.ts";

// Retention framework (JOB-28 to JOB-32, T-74). Every purge below is OFF until the owner records a period: no
// `retention_policy` row means the purge function deletes nothing. Two other classes got 90 days by migration (`payment_proof` in 0023,
// `transfer_claim_sender` in 0061) and are deleted by `cleanup.ts`.
// The deleting code is a SQL function per data class (migration `0011_chain_a_foundation.sql`, T-74 section): SECURITY DEFINER as the table
// owner with a fixed search_path, refusing a spoofed catalog, skipping rows still referenced by a foreign key,
// callable by the platform role only. Sweeps are periodic platform jobs (`UNIQUE(kind, key)` per day), so they
// are coordinated through the database. Partitioning of the log tables is NOT done here (see docs/tracks/t74-jobs.md).

/** Purge function per retention class (each registered in `retention_class`). */
export const RETENTION_PURGE_FN = {
  signal_event: "retention_purge_signal_event",
  system_log: "retention_purge_system_log",
  audit_log: "retention_purge_audit_log",
  job: "retention_purge_job",
  job_dead: "retention_purge_job_dead",
  access_event: "retention_purge_access_event",
  issue_report: "retention_purge_issue_report",
  affiliate_click: "retention_purge_affiliate_click", // JOB-27 (T-52): off until the privacy owner records a period (PRIV-7); detaches attribution evidence, then removes the raw click
} as const;
export type RetentionClass = keyof typeof RETENTION_PURGE_FN;

/** The classes an operator may give a period: not the two the database refuses (T-59b), and the raw body of a payment callback, which `payments/jobs.ts` blanks. */
export const RETENTION_SETTABLE = ["signal_event", "system_log", "job", "job_dead", "issue_report", "affiliate_click", "payment_callback"] as const;
export type SettableRetentionClass = (typeof RETENTION_SETTABLE)[number];
/** Set by a migration and named in the privacy policy (D-33: 90 days), so shown and not changed here. */
const DECIDED = ["payment_proof", "transfer_claim_sender"] as const;
export type ShownRetentionClass = SettableRetentionClass | (typeof DECIDED)[number] | "audit_log" | "access_event";
const SHOWN: readonly ShownRetentionClass[] = [...RETENTION_SETTABLE, ...DECIDED, "audit_log", "access_event"];

/** Longest period the form takes: a century, so the date arithmetic of the purge cannot overflow. */
const DAYS_MAX = 36_500;

/**
 * T-208: the shortest period that does not break something that reads the class. Not advice on how long to keep it: that is the owner's decision (Q-11).
 * A class that is not named has no reader that counts on its age.
 */
export async function retentionMinimum(exec: Executor, dataClass: string): Promise<{ days: number; why: string } | null> {
  if (dataClass === "signal_event") return { days: CUSTOM_RANGE_MAX_DAYS, why: "Statistik toko menghitung corong penjualan dari data ini, sampai setahun ke belakang." };
  if (dataClass === "system_log") return { days: 30, why: "Halaman Integrasi membaca hasil terakhir tiap penyedia dari 30 hari log." }; // `consoleProviderHealth`
  if (dataClass === "job") return { days: 3, why: "Email pesanan telat memakai catatan ini supaya satu pesanan tidak memicu dua email." }; // `WINDOW_HOURS` in late-orders.ts
  if (dataClass === "affiliate_click") {
    const [p] = await exec.execute<{ days: number }>(sql`select attribution_window_days as days from public.affiliate_policy where id = 1`);
    return p ? { days: p.days, why: "Klik masih bisa menghasilkan komisi selama masa atribusi." } : null; // the purge itself also skips a click that has not expired (migration 0032)
  }
  return null;
}

async function checkPeriod(exec: Executor, dataClass: string, days: number): Promise<void> {
  if (!Number.isInteger(days) || days < 1 || days > DAYS_MAX) throw new DomainError("retention_period", `Masa simpan harus angka bulat 1 sampai ${DAYS_MAX.toLocaleString("id-ID")} hari.`);
  const least = await retentionMinimum(exec, dataClass);
  if (least && days < least.days) throw new DomainError("retention_minimum", `Paling pendek ${least.days} hari. ${least.why}`);
}

/** Rows deleted per function call, and calls per sweep: one sweep is bounded (JOB-27 "bounded batch per run"). */
export const PURGE_BATCH = 1000;
export const PURGE_MAX_BATCHES = 50;

/**
 * Set (days >= 1, and not under `retentionMinimum`) or clear (null) the retention period of a class; clearing turns the purge off again. Requires the
 * capability `ops.jobs.manage`. The change itself runs in the owner-side function `retention_set_period`, which
 * re-checks the actor's grant in the database, validates the input and records an append-only event in a table that
 * no purge class touches: the platform login cannot write the period table directly.
 */
export async function setRetentionPeriod(op: OperatorScope, input: { dataClass: RetentionClass | "payment_callback"; days: number | null; reason: string }): Promise<void> {
  await requirePlatformCap(op, "ops.jobs.manage");
  const reason = input.reason.trim();
  if (!reason) throw new DomainError("reason_required", "Alasan wajib diisi.");
  await op.exec.transaction(async (tx) => {
    if (input.days !== null) await checkPeriod(tx, input.dataClass, input.days);
    await tx.execute(sql`select retention_set_period(${input.dataClass}, ${input.days}::integer, ${op.userId}, ${reason})`);
    // The audit viewer reads audit_log; the append-only retention_policy_event is the copy no purge class can delete.
    await tx.insert(auditLog).values({ actorUserId: op.userId, action: "retention.set", storeId: null, reason: `class:${input.dataClass} days:${input.days ?? "off"} ${reason}`.slice(0, 500) });
  });
}

export type RetentionRow = {
  dataClass: ShownRetentionClass;
  /** Null: nothing is deleted. */
  days: number | null;
  /** `by` null: set by a migration, not by a person. */
  last: { at: Date; days: number | null; by: string | null; reason: string } | null;
  minimum: { days: number; why: string } | null;
  settable: boolean;
};
/** T-208: every class with a purge, its period and who changed it last. */
export async function retentionOverview(op: OperatorScope): Promise<RetentionRow[]> {
  await requirePlatformCap(op, "ops.jobs.manage");
  const rows = await op.exec.execute<{ class: string; days: number | null; at: Date | string | null; set_to: number | null; by: string | null; reason: string | null }>(sql`
    select c.class, p.period_days as days, e.created_at as at, e.period_days as set_to, u.name as by, e.reason
      from public.retention_class c
      left join public.retention_policy p on p.class = c.class
      left join lateral (select * from public.retention_policy_event x where x.class = c.class order by x.id desc limit 1) e on true
      left join public."user" u on u.id = e.actor_user_id`);
  const found = new Map(rows.map((r) => [r.class, r]));
  return Promise.all(SHOWN.map(async (dataClass) => {
    const r = found.get(dataClass);
    const settable = (RETENTION_SETTABLE as readonly string[]).includes(dataClass);
    return { dataClass, days: r?.days ?? null, last: r?.at ? { at: new Date(r.at), days: r.set_to, by: r.by, reason: r.reason! } : null, minimum: settable ? await retentionMinimum(op.exec, dataClass) : null, settable };
  }));
}

/** One sweep deletes no more than this, so neither does the preview count further. */
export const RETENTION_PREVIEW_MAX = PURGE_BATCH * PURGE_MAX_BATCHES;
const PREVIEW_TIMEOUT_MS = 2_000;
/** What the purge of a class takes, as its SQL function has it: the two that blank a row carry `false` as the filter of the registry. */
const BLANKED: Record<string, string> = {
  issue_report: "(context <> '{}'::jsonb or description <> '[retained metadata only]' or resolution_note is not null)",
  payment_callback: "raw_body is not null",
};

/**
 * T-208: how many rows are older than `days` now, before the period is saved. Bounded twice: it stops counting at `RETENTION_PREVIEW_MAX` and gives up after two
 * seconds (null), since not every class has an index on its age. A row the purge skips because another row still names it is counted, so this is the upper end.
 */
export async function retentionPreview(op: OperatorScope, input: { dataClass: SettableRetentionClass; days: number }): Promise<{ rows: number; more: boolean } | null> {
  await requirePlatformCap(op, "ops.jobs.manage");
  if (!RETENTION_SETTABLE.includes(input.dataClass)) throw new DomainError("not_found", "Jenis data tidak ditemukan.");
  await checkPeriod(op.exec, input.dataClass, input.days);
  try {
    return await op.exec.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local statement_timeout = ${PREVIEW_TIMEOUT_MS}`));
      const [c] = await tx.execute<{ table_name: string; time_column: string; row_filter: string }>(sql`select table_name, time_column, row_filter from public.retention_class where class = ${input.dataClass}`);
      const taken = BLANKED[input.dataClass] ?? (input.dataClass === "affiliate_click" ? "expires_at <= now()" : c!.row_filter); // fixed text, written by migrations
      const [r] = await tx.execute<{ n: number }>(sql`
        select count(*)::int as n from (select 1 from public.${sql.identifier(c!.table_name)}
          where ${sql.identifier(c!.time_column)} < now() - make_interval(days => ${input.days}::int) and (${sql.raw(taken)}) limit ${RETENTION_PREVIEW_MAX + 1}) x`);
      return { rows: Math.min(r!.n, RETENTION_PREVIEW_MAX), more: r!.n > RETENTION_PREVIEW_MAX };
    });
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === "57014") return null; // canceled by the timeout
    throw err;
  }
}

/** One bounded batch through the class's purge function; returns the number of rows deleted (0 when disabled). */
export async function purgeBatch(exec: Executor, dataClass: RetentionClass, batch = PURGE_BATCH): Promise<number> {
  const fn = RETENTION_PURGE_FN[dataClass];
  const rows = await exec.execute<{ n: string }>(`select ${fn}(${Math.trunc(batch)}) as n`);
  return Number(rows[0]!.n);
}

/** Purge a class until a batch comes back short or the sweep bound is reached. */
export async function purgeClass(exec: Executor, dataClass: RetentionClass): Promise<number> {
  let total = 0;
  for (let i = 0; i < PURGE_MAX_BATCHES; i++) {
    const n = await purgeBatch(exec, dataClass);
    total += n;
    if (n < PURGE_BATCH) break;
  }
  return total;
}

// Sweep kinds: one daily platform job per kind (registered in `platform_job_kind` by the migration). catchUp 0:
// a missed day needs no second sweep, the next one covers it.
const SWEEPS: Record<string, RetentionClass[]> = {
  "retention.signal_event": ["signal_event"],
  "retention.system_log": ["system_log"],
  "retention.audit_log": ["audit_log"],
  "retention.job": ["job", "job_dead"],
  "retention.access_event": ["access_event"],
  "retention.issue_report": ["issue_report"],
  "retention.affiliate_click": ["affiliate_click"],
};
for (const [kind, classes] of Object.entries(SWEEPS)) {
  registerSchedule({ kind, period: "day", catchUp: 0 });
  registerPlatformHandler(kind, async ({ db }) => {
    for (const c of classes) await purgeClass(db, c);
  });
}
