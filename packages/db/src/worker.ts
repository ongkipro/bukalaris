// Outbox worker (T-32): `node src/worker.ts [--once]`. Same image as the web app,
// different command. Polls for due jobs at a bounded interval, wakes early on the
// `pg_notify` sent by `enqueue`, and on SIGTERM/SIGINT finishes the batch in
// flight, stops claiming and exits. Also runs the periodic enqueuer (JOB-21, T-74) every
// SCHEDULER_TICK_MS; any number of workers may do so, the database keeps it to one job per
// period. `--once` only drains due jobs. Logs JSON lines; never secrets or buyer data.
import { hostname } from "node:os";
import { sql } from "drizzle-orm";
import { exitOnUncaught, findDatabaseIdentityError, platformDb, verifyDbIdentity } from "./client.ts";
import { JOB_CHANNEL, runOnce, sanitizeError } from "./ops/jobs/jobs.ts";
import "./ops/jobs/retention.ts"; // registers the retention sweeps and their daily schedules (T-74)
import { reconcileUnknownJobs } from "./ops/jobs/manage.ts";
import "./ops/console-approvals.ts"; // registers the approval.expire sweeper (JOB-12, T-62)
import { schedulerTick } from "./ops/jobs/scheduler.ts";
import { requireOrderLinkSecret } from "./ops/jobs/notify.ts"; // registers the order e-mail handler (T-36)
import "./ops/jobs/late-orders.ts"; // T-201: the mail to the owners when orders wait 48 or 72 hours for the store
import "./ops/jobs/sold-out.ts"; // T-205: the mail to the owners when a product on a published landing page sells out
import "./ops/jobs/notice-mail.ts"; // T-207: a platform notice to the owners by mail
import "./ops/jobs/mail.ts"; // T-73 delivery and credential-body expiry sweep
import { configuredMailTransport, requireMailConfiguration } from "./platform/mail-transport.ts";
import { assertProductionSecrets } from "./platform/boot-secrets.ts";
import { assertProductionConfig } from "./platform/production-config.ts";
import { paymentGateway } from "./payments/gateway.ts";
import "./storefront/signals.ts"; // registers the signal.* handlers (T-38)
import "./shipping/fulfillment.ts"; // registers the shipment.* handlers (T-39)
import "./shipping/jobs.ts"; // recovery of an existing account when an operator asks (JOB-08), shipping key re-seal (JOB-23), parcel and account reads (JOB-37)
import "./storefront/jobs.ts"; // T-133 hourly integration token re-seal (JOB-40)
import "./platform/domain-jobs.ts"; // T-15 seller domains: domain.sync and the minute sweep (JOB-41, JOB-42)
import "./buyer/jobs.ts"; // registers the buyer.resolve handler (JOB-10, T-57)
import "./affiliate/jobs.ts"; // registers the affiliate.catalog.project handler (JOB-20, T-52)
import "./billing/jobs.ts"; // registers subscription.instruction / subscription.verify, their reconcilers and the hourly billing.cycle schedule (T-50)
import "./payments/bank-transfer.ts"; // T-113: the expiry sweep of unpaid bank-transfer orders (bank_transfer.expire)
import "./payments/jobs.ts"; // registers payment.instruction / payment.verify, their reconcilers and the JOB-25 poll + callback redaction schedules (T-49)
import "./ledger/release.ts"; // registers JOB-24 ledger.release (T-37)
import "./ledger/reconciliation.ts"; // registers JOB-33 cod.reconciliation.poll, a no-op while provider reconciliation is off (T-37)

exitOnUncaught();
const once = process.argv.includes("--once");
const workerId = `${hostname()}:${process.pid}`;
const pollMs = Math.min(Math.max(Number(process.env.WORKER_POLL_MS) || 2_000, 100), 30_000);
const batch = Math.min(Math.max(Number(process.env.WORKER_BATCH) || 10, 1), 100);
const tickMs = Math.min(Math.max(Number(process.env.SCHEDULER_TICK_MS) || 30_000, 1_000), 300_000);
const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), level: "info", event, workerId, ...fields }));

// Fail before claiming anything: production cannot silently use the local mail sink, and an unknown gateway stops the start (D-79).
paymentGateway();
configuredMailTransport(requireMailConfiguration());
assertProductionSecrets("worker"); // SEC-22 (T-131, D-61)
assertProductionConfig("worker"); // T-160
requireOrderLinkSecret();
const db = platformDb(); // worker role: bukalaris_platform (BYPASSRLS), PLATFORM_DATABASE_URL only
let stopping = false;
let wake: () => void = () => {};
const stop = (signal: string) => {
  if (stopping) return;
  stopping = true;
  log("stopping", { signal });
  wake();
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));

// Prove the worker's database role before claiming any job (SEC-25, T-76).
// A wrong/over-privileged role stops the process immediately; a database that is not up yet
// delays startup into the retry loop (where the guarded pool proves identity before any query).
try {
  await verifyDbIdentity(db);
} catch (err) {
  const idErr = findDatabaseIdentityError(err);
  if (idErr) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "db_identity_failed", workerId, envVar: idErr.envVar, error: idErr.message }));
    await db.$client.end({ timeout: 5 }).catch(() => {});
    process.exit(1);
  }
  if (once) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "poll_failed", workerId, error: sanitizeError(err) }));
    await db.$client.end({ timeout: 5 }).catch(() => {});
    process.exit(1);
  }
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "poll_failed", workerId, error: sanitizeError(err) }));
}

// LISTEN uses its own connection; acquired lazily so a database that is not up yet
// (fresh environment, restart) delays the worker instead of killing it.
let listener: { unlisten(): Promise<void> } | null = null;
log("started", { once, pollMs, batch, tickMs });
let lastTick = 0;

while (true) {
  let outcomes: Awaited<ReturnType<typeof runOnce>> = [];
  try {
    if (!once && !listener) listener = await db.$client.listen(JOB_CHANNEL, () => wake());
    if (!once && Date.now() - lastTick >= tickMs) {
      lastTick = Date.now();
      try {
        // The DATABASE clock, never this process's: one worker with a wrong clock must not move the cursors or the heartbeat.
        const [row] = await db.execute<{ now: string }>(sql`select now() as now`);
        const { enqueued } = await schedulerTick(db, { now: new Date(row!.now), tickIntervalMs: tickMs + pollMs }); // worst-case gap between two ticks of this loop
        if (enqueued.length) log("scheduler", { enqueued });
      } catch (err) {
        if (findDatabaseIdentityError(err)) throw err;
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "scheduler_tick_failed", workerId, error: sanitizeError(err) }));
      }
      try {
        await reconcileUnknownJobs(db); // kinds with a registered reconciler settle their `unknown` jobs; the rest wait for an operator
      } catch (err) {
        if (findDatabaseIdentityError(err)) throw err;
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "reconcile_failed", workerId, error: sanitizeError(err) }));
      }
    }
    outcomes = await runOnce(db, { workerId, batch });
    for (const o of outcomes) log("job", o);
  } catch (err) {
    const idErr = findDatabaseIdentityError(err);
    if (idErr) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "db_identity_failed", workerId, envVar: idErr.envVar, error: idErr.message }));
      process.exitCode = 1;
      break;
    }
    // Database unreachable or a claim failed: nothing was marked; retry after the poll interval.
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "poll_failed", workerId, error: sanitizeError(err) }));
    if (once) process.exitCode = 1;
  }
  if (once || stopping) break;
  // Non-empty batch: more work may be due, claim again right away. Empty: idle until
  // the poll interval elapses, a notification arrives or a stop signal is received.
  if (outcomes.length === 0) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, pollMs);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    wake = () => {};
    if (stopping) break;
  }
}
await listener?.unlisten().catch(() => {});
await db.$client.end({ timeout: 5 }).catch(() => {});
log("stopped");
