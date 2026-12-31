// Worker registrations of the T-48 jobs (JOB-08, JOB-23). Imported by `worker.ts` only, like `billing/jobs.ts` and `payments/jobs.ts`:
// a module that merely needs the account services must not add schedules to the process.
import { registerHandler, registerPlatformHandler } from "../ops/jobs/jobs.ts";
import { registerSchedule } from "../ops/jobs/scheduler.ts";
import { resealShippingKeys, SHIPPING_ACCOUNT_SCAN_SWEEP, SHIPPING_PARCEL_SWEEP, sweepAccountScans, sweepParcels } from "./sync.ts";
import { provisionShippingAccount, SHIPPING_ACCOUNT_PROVISION, SHIPPING_CREDENTIAL_RESEAL } from "./accounts.ts";

// A store-scoped recovery job, queued only by the Owner console for an account that exists: no schedule registers a store by itself (T-239). And the key
// re-seal under the leading ring key (JOB-23). Both replay-safe: each is idempotent on its own rows.
registerHandler(SHIPPING_ACCOUNT_PROVISION, async ({ db }, j) => { await provisionShippingAccount(db, j.storeId); }, { replaySafe: true });
// A worker of the version before may write one more tick of the two retired schedules while it is being replaced: such a tick ends here and does nothing.
for (const kind of ["shipping.account.sweep", "shipping.account.sync"]) registerPlatformHandler(kind, async () => {}, { replaySafe: true });
registerSchedule({ kind: SHIPPING_CREDENTIAL_RESEAL, period: "hour", catchUp: 0 });
// JOB-23: the account keys first, then the Webhook Secret envelopes, the second even when the first fails (T-133, `resealShippingKeys`).
registerPlatformHandler(SHIPPING_CREDENTIAL_RESEAL, async ({ db }) => { await resealShippingKeys(db); }, { replaySafe: true });
// T-115 (ADR-0013 decisions 41, 43 and 45): the scheduled read of every non-final parcel on a store's own account (each minute, the stalest of each
// store first) and the account scan (foreign parcels, balance and invoices; each hour, least recently scanned stores first). Importing `sync.ts`
// also registers the per-store scan handler.
registerSchedule({ kind: SHIPPING_PARCEL_SWEEP, period: "minute", catchUp: 0 });
registerPlatformHandler(SHIPPING_PARCEL_SWEEP, async ({ db }) => { await sweepParcels(db); }, { replaySafe: true });
registerSchedule({ kind: SHIPPING_ACCOUNT_SCAN_SWEEP, period: "hour", catchUp: 0 });
registerPlatformHandler(SHIPPING_ACCOUNT_SCAN_SWEEP, async ({ db }) => { await sweepAccountScans(db); }, { replaySafe: true });
