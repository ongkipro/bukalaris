// Maintenance command (T-30): `node src/cleanup.ts` deletes idle open carts and old
// rate-limit windows, then exits. Run it from cron or a scheduler (same image as the
// worker, different command). Checked-out carts are never touched (see cleanupIdleCarts). Since T-45 it also sweeps idle
// checkout sessions to `abandoned` (60 minutes) and purges sessions older than 30 days, so schedule it at least every 15 minutes.
import { sweepCheckoutSessions } from "./seller/commerce/abandoned.ts";
import { cleanupIdleCarts } from "./seller/commerce/checkout.ts";
import { exitOnUncaught, findDatabaseIdentityError, platformDb, verifyDbIdentity } from "./client.ts";
import { sanitizeError } from "./ops/jobs/jobs.ts";
import { recordCleanupRun } from "./ops/jobs/scheduler.ts";
import { purgeExpiredSessions } from "./platform/accounts.ts";
import { redactStaleOrders, retentionDays } from "./seller/commerce/privacy.ts";
import { purgeSignalContext } from "./storefront/signals.ts";
import { purgeIdempotency } from "./storefront/idempotency.ts";
import { eraseClaimSenders } from "./billing/transfer-claim.ts";
import { purgeProofFiles } from "./payments/bank-transfer.ts";
import { unlinkProofFile } from "./payments/proof-store.ts";

/** Default: a week. Override with CART_IDLE_HOURS (integer hours >= 1). */
const idleHours = Number(process.env.CART_IDLE_HOURS ?? 168);
exitOnUncaught();
const db = platformDb(); // maintenance spans every store: bukalaris_platform (BYPASSRLS)
try {
  await verifyDbIdentity(db); // SEC-25 / T-76: prove bukalaris_platform before any cleanup statement
  const sessions = await sweepCheckoutSessions(db); // T-45: before the carts, so a cart whose session was just purged can go in the same run
  const result = await cleanupIdleCarts(db, { idleHours });
  const idempotency = await purgeIdempotency(db); // T-16/T-19: Storefront API replay records past 24 hours
  const signals = await purgeSignalContext(db); // T-38: click context / match data older than 30 days
  const proofs = await purgeProofFiles(db, unlinkProofFile); // T-113 (D-33): proof-of-transfer files 90 days after the order closed (retention class payment_proof)
  const signIns = await purgeExpiredSessions(db); // S6: sign-ins that expired more than 30 days ago, with their IP address and device
  const claimSenders = await eraseClaimSenders(db); // T-204: the sender's name of a transfer claim, 90 days after the claim ended (retention class transfer_claim_sender)
  // T-43: buyer-data retention. Disabled until the privacy owner sets BUYER_DATA_RETENTION_DAYS (Q-11).
  const days = retentionDays();
  const retention = days === null ? { enabled: false } : { enabled: true, days, ...(await redactStaleOrders(db, { days })) };
  await recordCleanupRun(db, "done"); // S7: shown on /admin/ops
  console.log(
    JSON.stringify({ ts: new Date().toISOString(), level: "info", event: "cleanup", idleHours, ...result, checkoutSessions: sessions, expiredSignIns: signIns, idempotencyRecords: idempotency, proofFiles: proofs, claimSenders, signalContexts: signals.contexts, signalEvents: signals.events, buyerRetention: retention }),
  );
} catch (err) {
  const idErr = findDatabaseIdentityError(err);
  if (idErr) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "db_identity_failed", envVar: idErr.envVar, error: idErr.message }));
  } else {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "cleanup_failed", error: sanitizeError(err) }));
    // The run failed either way; when this cannot be written either, the last good run grows old on the page.
    await recordCleanupRun(db, "failed").catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await db.$client.end({ timeout: 5 });
}
