// Restore replay of erasures (T-33, SEC-23, D-52; 14-SLA-DISASTER-RECOVERY restore rules 2 and 4), run by scripts/db-restore-rehearsal.sh:
//   node src/erasure-replay.ts --restored <restored database> --source <source database>
//   node src/erasure-replay.ts --restored <restored database> --source-lost
// Named arguments only: the restored copy is the one written, the source is only read, and a swap must not be one typo away.
// Matches every erasure the source database knows (order redactions, seller session erasures, the sessions they left without data) to the
// restored copy and writes nothing while one of them names another store, order or session there, while the copy holds a record or session
// erasure the source lacks, or while the copy is past the source (a swapped run); then re-applies them through the redaction's own code,
// verifies every planned order and session and prints one line
// `erasure_replayed=N expected=N ...`. Exit 0: every erasure verified; 1: one is not (the batches applied before stay committed, and a rerun is
// idempotent), the source does not match (nothing written), or the run failed; 2: usage. `--source-lost` is the explicit acknowledgement that the
// source is gone: only the copy's own records are replayed and erasures made after the dump stay lost (docs/RUNBOOK.md "Restore rehearsal").
// Both pools are PLATFORM_DATABASE_URL (bukalaris_platform, proven before the first query, SEC-25) with the database name as a connection
// option and proven by `current_database()`; the source pool is read-only. Nothing printed holds a URL, a session handle or buyer data.
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { createDb, verifyDbIdentity, type Db } from "./client.ts";
import { sanitizeError } from "./ops/jobs/jobs.ts";
import { applyReplay, planReplay, readErasures, verifyReplay } from "./seller/commerce/privacy.ts";

const LOCAL_NAME = /^bukalaris(_[A-Za-z0-9_]+)?$/; // the same rule as refuse_unless_local_name in scripts/_lib.sh
const USAGE = "usage: node src/erasure-replay.ts --restored <restored bukalaris* database> (--source <source bukalaris* database> | --source-lost)";
/** The root cause's message without anything URL-shaped (a connection string carries the password). */
export const safeError = (err: unknown) => sanitizeError(err).replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "[url]");

/** `--restored <db>` with `--source <db>` or `--source-lost`, each exactly once; null on anything else (usage). */
export function replayArgs(argv: string[]): { restored: string; source: string | null } | null {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { restored: { type: "string", multiple: true }, source: { type: "string", multiple: true }, "source-lost": { type: "boolean" } },
      strict: true,
      allowPositionals: false,
    });
    const [restored, ...moreRestored] = values.restored ?? [];
    const [source, ...moreSources] = values.source ?? [];
    const lost = values["source-lost"] === true;
    if (!restored || moreRestored.length > 0 || moreSources.length > 0 || !LOCAL_NAME.test(restored) || lost === (source !== undefined)) return null;
    if (source !== undefined && (!LOCAL_NAME.test(source) || source === restored)) return null;
    return { restored, source: source ?? null };
  } catch {
    return null; // an unknown option, a positional argument or a missing value
  }
}

/**
 * A platform pool on database `name` (PLATFORM_DATABASE_URL with the name as a connection option), proven before it is returned: the role
 * (SEC-25), `current_database()` and, when `readOnly`, `default_transaction_read_only`. A URL `database` parameter would win over the option,
 * so it is refused; any other URL parameter that changes the database or the read-only setting fails the proof. Closed when the proof fails.
 */
export async function openReplayDb(base: string, name: string, readOnly = false): Promise<Db> {
  if (hasDatabaseParam(base)) throw new Error("PLATFORM_DATABASE_URL must not carry a database parameter");
  const db = createDb(base, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform", database: name, readOnly });
  try {
    await assertReplayDb(db, name, readOnly);
    return db;
  } catch (err) {
    await db.$client.end({ timeout: 5 });
    throw err;
  }
}

/** The proof of `openReplayDb` on an open pool. */
export async function assertReplayDb(db: Db, name: string, readOnly: boolean): Promise<void> {
  await verifyDbIdentity(db);
  const [row] = await db.execute<{ db: string; ro: string }>(sql`select current_database() as db, current_setting('default_transaction_read_only') as ro`);
  if (row?.db !== name) throw new Error(`the connection for ${name} reached another database`);
  if (readOnly && row.ro !== "on") throw new Error(`the connection to ${name} is not read-only`);
}

/** postgres.js reads URL parameters as `URLSearchParams` does (percent-decoded), and a `database` one overrides the database option. */
const hasDatabaseParam = (url: string) => url.includes("?") && new URLSearchParams(url.slice(url.indexOf("?") + 1)).has("database");

async function main(argv: string[]): Promise<number> {
  const parsed = replayArgs(argv);
  if (!parsed) {
    console.error(USAGE);
    return 2;
  }
  const { restored: target, source } = parsed;
  const base = process.env.PLATFORM_DATABASE_URL;
  if (!base) {
    console.error("erasure: PLATFORM_DATABASE_URL is not set (the replay runs as bukalaris_platform)");
    return 2;
  }
  if (hasDatabaseParam(base)) {
    console.error("erasure: PLATFORM_DATABASE_URL must not carry a database parameter: the databases are the arguments");
    return 2;
  }
  let restored: Db | undefined;
  let origin: Db | undefined;
  try {
    restored = await openReplayDb(base, target);
    if (source) origin = await openReplayDb(base, source, true);
    else console.error("erasure: WARNING --source-lost: only the restored copy's own records are replayed; erasures made after the dump cannot be (docs/RUNBOOK.md)");
    const plan = await planReplay(restored, origin ? await readErasures(origin) : null);
    for (const m of plan.mismatches) console.error(`erasure: mismatch: ${m}`);
    let written = 0;
    let verified = { orders: 0, sessions: 0, failures: [] as Awaited<ReturnType<typeof verifyReplay>>["failures"] };
    if (plan.mismatches.length === 0) {
      ({ written } = await applyReplay(restored, plan));
      verified = await verifyReplay(restored, plan);
    } else {
      console.error("erasure: nothing was written: the source does not match the restored copy (swapped databases, a wrong source, or a re-created one)");
      verified.orders = plan.batches.reduce((n, b) => n + b.records.length, 0);
      verified.sessions = new Set([...plan.batches.flatMap((b) => b.sessions), ...plan.erasures.flatMap((e) => e.sessions), ...[...plan.emptySessions.values()].flat()]).size;
    }
    for (const f of verified.failures) {
      if (f.kind === "session") console.error(`erasure: checkout session ${f.storeId}/${f.sessionId} still holds buyer data`);
      else {
        const what = [f.recorded ? "" : "has no order_redaction row", f.holding.length ? `still holds buyer data (${f.holding.join(", ")})` : ""].filter(Boolean).join(" and ");
        console.error(`erasure: order ${f.storeId}/${f.orderId} redacted at ${f.recordedAt} ${what}`);
      }
    }
    // Held: planned and verified; nothing is held after a mismatch, because nothing was replayed.
    const held = (kind: "order" | "session", planned: number) => (plan.mismatches.length > 0 ? 0 : planned - verified.failures.filter((f) => f.kind === kind).length);
    const [orders, sessions] = [held("order", verified.orders), held("session", verified.sessions)];
    console.log(
      `erasure_replayed=${orders + sessions} expected=${verified.orders + verified.sessions} orders=${orders}/${verified.orders} sessions=${sessions}/${verified.sessions}` +
        ` written=${written} orders_absent=${plan.absent} session_erasures=${plan.erasures.length} mismatches=${plan.mismatches.length} source=${source ?? "none"}`,
    );
    return plan.mismatches.length > 0 || verified.failures.length > 0 ? 1 : 0;
  } catch (err) {
    console.error(`erasure: replay failed: ${safeError(err)}`);
    return 1;
  } finally {
    await Promise.all([restored?.$client.end({ timeout: 5 }), origin?.$client.end({ timeout: 5 })]);
  }
}

if (process.argv[1]?.endsWith("erasure-replay.ts")) process.exitCode = await main(process.argv.slice(2));
