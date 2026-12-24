import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, Executor } from "../client.ts";
import { applyTransition } from "../seller/commerce/orders.ts";
import { DomainError } from "../platform/scoped.ts";
import { type JobContext, markDispatched, registerHandler, registerPlatformHandler } from "../ops/jobs/jobs.ts";
import { registerReconciler } from "../ops/jobs/manage.ts";
import { registerSchedule } from "../ops/jobs/scheduler.ts";
import { job, JOB_PRIORITIES, order, PROVIDER_ENVIRONMENTS } from "../schema.ts";
import { withStore } from "../platform/tenant.ts";
import { getOrderAttempt, getPaymentAttempt, markCreationOutcome, paymentCreateInput, PAYMENT_ADVICE_POLL, PAYMENT_INSTRUCTION, PAYMENT_VERIFY, recordPaymentInquiry, redactPaymentCallbacks, storeInstruction, type Attempt, type PaymentScope } from "./attempts.ts";
import { PaymentContractError } from "./contract.ts";
import { gatewayEnabled } from "./gateway.ts";
import { platformProviders, type PaymentAdapter } from "./providers.ts";
import { paymentAttempt } from "./schema-payments.ts";
import {
  ADVICE_BATCH_SIZE, ADVICE_INTERVAL_MS, ADVICE_MAX_POLLS, CLOSED_ORDER_CHECK_INTERVAL_MS, PAYMENT_EXPIRY_ACTOR, REDACT_BATCH_SIZE, STATUS_CHECK_BATCH_SIZE, STATUS_CHECK_LOOKBACK_MS,
  UNPAID_EXPIRY_BATCH_SIZE, UNPAID_EXPIRY_GRACE_MS, UNPAID_EXPIRY_MAX_BACKOFF_MS, UNPAID_EXPIRY_MAX_CHECKS,
} from "./settings.ts";
import { attemptAdapter, keyInUseSince, logCode, PERMANENT_ACCOUNT_CODES, resealPaymentCredentials, sellerInquiryTrusted } from "./seller.ts";

// Worker side of the AutoLaris contract (T-49): instruction creation, verify-by-pull, the advice observation poll
// (JOB-25) and the callback-body redaction sweep. Importing this module registers the kinds, the reconcilers and the
// schedules (side effect, like notify.ts and fulfillment.ts); the web app imports it through checkout.ts so the enqueuing
// process knows the kind policies. Every provider call sits behind the T-74 dispatch fence.

export const PAYMENT_CALLBACK_REDACT = "payment.callback_redact";
/** T-106 decision 23: the scheduled status check of attempts on the stores' own keys; the payment-ring re-seal (JOB-23). */
export const PAYMENT_STATUS_CHECK = "payment.status_check";
export const PAYMENT_CREDENTIAL_RESEAL = "payment.credentials.reseal";
/** T-88: the expiry sweep of unpaid orders on the stores' own AutoLaris accounts. */
export const PAYMENT_ORDER_EXPIRE = "payment.order_expire";

let override: PaymentAdapter | null = null;
/** The adapter the reconcilers pull from (they run without a job context). Tests inject theirs; production uses the one `Providers` carries. */
export const setPaymentAdapter = (adapter: PaymentAdapter | null): void => {
  override = adapter;
};
export const activePaymentAdapter = (): PaymentAdapter => override ?? platformProviders().payment;

const instructionPayload = z.object({ orderId: z.number().int().positive(), attemptId: z.uuid().optional() });
const verifyPayload = z.object({ attemptId: z.uuid(), source: z.enum(["recheck"]).optional() });
/**
 * The adapter for an attempt, or null when the store's own account cannot be used now (no key, production off, environment moved, no
 * transport, or an envelope that does not open): no call is made, and only a code is logged (review finding 1: a plain Error from
 * `unsealCredential` must not abort the whole check for every store).
 */
async function adapterOrNull(db: Executor, a: Attempt, platform: PaymentAdapter) {
  try {
    return await attemptAdapter(db, a, platform);
  } catch (err) {
    logCode("payment.seller_key.unusable", a.storeId, err);
    return null;
  }
}

/**
 * Create the payment instruction for a persisted attempt. The `reff_id` already exists (checkout transaction), so every
 * retry replays the same one. Channels are checked against the provider's own list first. The dispatch fence is set
 * right before the single `/submit` call: a crash or error after it leaves the job `unknown`, never a second bill.
 * A definite provider rejection (`rc` not `00`) ends the attempt as `failed`; everything else is an unknown outcome.
 */
registerHandler(PAYMENT_INSTRUCTION, async ({ db, providers }, j) => {
  if (!gatewayEnabled()) return;
  const { orderId, attemptId } = instructionPayload.parse(j.payload);
  const scope: PaymentScope = { exec: db, storeId: j.storeId };
  const a = attemptId ? await getPaymentAttempt(scope, attemptId) : await getOrderAttempt(scope, orderId);
  if (!a || a.requestState === "accepted" || a.requestState === "failed") return;
  const [o] = await withStore(db, j.storeId, (tx) => tx.select({ status: order.status }).from(order).where(and(eq(order.storeId, j.storeId), eq(order.id, orderId))));
  if (o?.status !== "awaiting_payment") {
    if (a.requestState === "in_progress") await markCreationOutcome(scope, a, "failed"); // never reached the provider
    return;
  }
  // T-106: an attempt on the store's own account is created with THAT store's key. A permanent refusal (no key, production off, account moved)
  // ends the attempt as failed without a provider call (the buyer may ask for a new one); anything else (database, no transport yet, key ring)
  // is transient: thrown before the dispatch fence, so the job retries with backoff (confirmation review item 2).
  let bound: Awaited<ReturnType<typeof attemptAdapter>>;
  try {
    bound = await attemptAdapter(db, a, providers.payment);
  } catch (err) {
    if (!(err instanceof DomainError && PERMANENT_ACCOUNT_CODES.has(err.code))) throw err;
    await markCreationOutcome(scope, a, "failed");
    return;
  }
  if (!(await bound.adapter.listChannels()).some((c) => c.code === a.channelCode)) {
    await markCreationOutcome(scope, a, "failed"); // the provider no longer offers it; nothing was created
    return;
  }
  const input = paymentCreateInput(a, {}, bound.profile);
  await markDispatched(db, j);
  try {
    await storeInstruction(scope, a, await bound.adapter.submit(input));
  } catch (err) {
    if (err instanceof PaymentContractError && err.code === "rejected") {
      await markCreationOutcome(scope, a, "failed");
      return;
    }
    await markCreationOutcome(scope, a, "unknown");
    throw err; // dispatched: the job becomes `unknown` and the reconciler decides
  }
});

/**
 * `unknown` payment.instruction: ask the adapter whether it holds the bill for the same `reff_id`. A found bill is stored and
 * the job is done; a provider that knows nothing is `absent` (the job may run again with the same `reff_id`); an adapter
 * that cannot tell (no recovery call exists on a live account) stays `unknown` for manual recovery.
 */
registerReconciler(PAYMENT_INSTRUCTION, async (db, j) => {
  if (!gatewayEnabled()) return "unknown";
  if (j.storeId === null) return "done";
  const { orderId, attemptId } = instructionPayload.parse(j.payload);
  const scope: PaymentScope = { exec: db, storeId: j.storeId };
  const a = attemptId ? await getPaymentAttempt(scope, attemptId) : await getOrderAttempt(scope, orderId);
  if (!a || a.requestState === "accepted" || a.requestState === "failed") return "done";
  const bound = await adapterOrNull(db, a, activePaymentAdapter());
  if (!bound?.adapter.recoverCreate) return "unknown";
  try {
    const found = await bound.adapter.recoverCreate(paymentCreateInput(a, {}, bound.profile));
    if (!found) return "absent";
    await storeInstruction(scope, a, found);
    return "done";
  } catch {
    return "unknown";
  }
});

/** Verification by pull (D-21 K): the callback only enqueued this; the provider inquiry decides. */
registerHandler(PAYMENT_VERIFY, async ({ db, providers }, j) => {
  if (!gatewayEnabled()) return;
  const { attemptId, source } = verifyPayload.parse(j.payload);
  const scope: PaymentScope = { exec: db, storeId: j.storeId };
  const [a] = await withStore(db, j.storeId, (tx) => tx.select().from(paymentAttempt).where(and(eq(paymentAttempt.storeId, j.storeId), eq(paymentAttempt.id, attemptId))));
  if (!a || a.status === "paid") return;
  if (!a.transactionId) throw new Error("payment instruction not stored yet"); // not dispatched: retried with backoff
  // T-106: the pull runs on the owning store's key (never the platform account) for an attempt on the store's own account.
  const bound = await adapterOrNull(db, a, providers.payment);
  if (!bound) return; // the account cannot be used now; the scheduled status check covers the attempt once it can
  await markDispatched(db, j);
  await recordPaymentInquiry(scope, a.id, await bound.adapter.advice({ transactionId: a.transactionId }), { source: source ?? "callback", mode: bound.adapter.mode });
});

/** An inquiry that crashed after dispatch is reconciled by pulling again, never by re-dispatching the job blindly. */
registerReconciler(PAYMENT_VERIFY, async (db, j) => {
  if (!gatewayEnabled()) return "unknown";
  if (j.storeId === null) return "done";
  const { attemptId } = verifyPayload.parse(j.payload);
  const [a] = await withStore(db, j.storeId, (tx) => tx.select().from(paymentAttempt).where(and(eq(paymentAttempt.storeId, j.storeId!), eq(paymentAttempt.id, attemptId))));
  if (!a || a.status === "paid") return "done";
  if (!a.transactionId) return "unknown";
  const bound = await adapterOrNull(db, a, activePaymentAdapter());
  if (!bound) return "unknown";
  try {
    await recordPaymentInquiry({ exec: db, storeId: j.storeId }, a.id, await bound.adapter.advice({ transactionId: a.transactionId }), { source: "reconcile", mode: bound.adapter.mode });
    return "done";
  } catch {
    return "unknown";
  }
});

/**
 * JOB-25: bounded, observe-only poll of the provider inquiry for open attempts (`ADVICE_MAX_POLLS` regular polls every
 * `ADVICE_INTERVAL_MS`, plus one final poll after expiry). It records the classified response and never changes a payment,
 * an order or money. Returns the number of attempts polled.
 */
export async function pollAdvice(db: Db, adapter: PaymentAdapter): Promise<number> {
  if (!gatewayEnabled()) return 0;
  const due = await db
    .select({ id: paymentAttempt.id, storeId: paymentAttempt.storeId, transactionId: paymentAttempt.transactionId })
    .from(paymentAttempt)
    .where(
      and(
        eq(paymentAttempt.requestState, "accepted"), ne(paymentAttempt.status, "paid"), isNotNull(paymentAttempt.transactionId),
        isNull(paymentAttempt.paymentAccountId), // T-106: attempts on a store's own key belong to the status check below, never to the platform adapter
        or(
          and(sql`${paymentAttempt.advicePolls} < ${ADVICE_MAX_POLLS}`, lte(paymentAttempt.nextAdviceAt, sql`now()`), gt(paymentAttempt.expiresAt, sql`now()`)),
          and(lte(paymentAttempt.expiresAt, sql`now()`), sql`${paymentAttempt.finalAdviceAt} is null`),
        ),
      ),
    )
    .orderBy(asc(paymentAttempt.nextAdviceAt), asc(paymentAttempt.id))
    .limit(ADVICE_BATCH_SIZE);
  for (const a of due) {
    let raw: unknown;
    try {
      raw = await adapter.advice({ transactionId: a.transactionId! });
    } catch {
      raw = { rc: "error" }; // an unreachable provider is an unknown observation; the poll stays bounded either way
    }
    await recordPaymentInquiry({ exec: db, storeId: a.storeId }, a.id, raw, { source: "poll", mode: adapter.mode });
    await withStore(db, a.storeId, (tx) =>
      tx
        .update(paymentAttempt)
        .set({
          advicePolls: sql`${paymentAttempt.advicePolls} + 1`,
          nextAdviceAt: sql`now() + ${ADVICE_INTERVAL_MS} * interval '1 millisecond'`,
          finalAdviceAt: sql`case when ${paymentAttempt.expiresAt} <= now() then now() else ${paymentAttempt.finalAdviceAt} end`,
        })
        .where(and(eq(paymentAttempt.storeId, a.storeId), eq(paymentAttempt.id, a.id))),
    );
  }
  return due.length;
}

/**
 * T-106 decision 23: the scheduled status check of attempts on the stores' own keys. Covers accepted, unpaid attempts that have not expired
 * more than 24 hours ago, NEWEST FIRST in bounded batches (a backlog cannot starve recent orders); each store's attempts are checked with that
 * store's key only, and a check settles only through `recordPaymentInquiry` (paid code + allow-listed word + equal amount). An attempt whose
 * account cannot be used now is pushed back like a checked one, so it never blocks the batch. T-88: the bills of an order cancelled in the last 24
 * hours are checked too, hourly once past the regular lookback, so a payment that was on its way when the order expired is still found without a
 * callback. Returns the number of attempts checked.
 */
export async function checkSellerPayments(db: Db, platform: PaymentAdapter, now = new Date()): Promise<number> {
  if (!gatewayEnabled()) return 0;
  const lookback = new Date(now.getTime() - STATUS_CHECK_LOOKBACK_MS);
  const due = await db
    .select()
    .from(paymentAttempt)
    .where(and(
      isNotNull(paymentAttempt.paymentAccountId), eq(paymentAttempt.requestState, "accepted"), ne(paymentAttempt.status, "paid"), isNotNull(paymentAttempt.transactionId),
      lte(paymentAttempt.nextAdviceAt, now),
      or(gt(paymentAttempt.expiresAt, lookback), sql`exists (select 1 from ${order} o where o.store_id = ${paymentAttempt.storeId} and o.id = ${paymentAttempt.orderId} and o.status = 'cancelled' and o.updated_at > ${lookback.toISOString()}::timestamptz)`),
    ))
    .orderBy(desc(paymentAttempt.createdAt), asc(paymentAttempt.id))
    .limit(STATUS_CHECK_BATCH_SIZE);
  // One adapter (or null) per store and attempt environment; a store whose key cannot be used is cached as null for this round.
  const bound = new Map<string, Awaited<ReturnType<typeof adapterOrNull>>>();
  for (const a of due) {
    try {
      const k = `${a.storeId}:${a.environment}`;
      if (!bound.has(k)) bound.set(k, await adapterOrNull(db, a, platform));
      const b = bound.get(k);
      if (b) {
        let raw: unknown = null;
        try {
          raw = await b.adapter.advice({ transactionId: a.transactionId! });
        } catch (err) {
          logCode("payment.status_check.unreachable", a.storeId, err); // nothing recorded, checked again next round
        }
        if (raw !== null) await recordPaymentInquiry({ exec: db, storeId: a.storeId }, a.id, raw, { source: "status_check", mode: b.adapter.mode });
      }
    } catch (err) {
      logCode("payment.status_check.failed", a.storeId, err); // one attempt never stops the batch
    } finally {
      // Always moved forward, so a failing attempt cannot hold the head of the batch.
      await withStore(db, a.storeId, (tx) =>
        tx.update(paymentAttempt).set({ advicePolls: sql`${paymentAttempt.advicePolls} + 1`, nextAdviceAt: sql`now() + ${a.expiresAt > lookback ? ADVICE_INTERVAL_MS : CLOSED_ORDER_CHECK_INTERVAL_MS} * interval '1 millisecond'` })
          .where(and(eq(paymentAttempt.storeId, a.storeId), eq(paymentAttempt.id, a.id))),
      );
    }
  }
  return due.length;
}
registerPlatformHandler(PAYMENT_STATUS_CHECK, async ({ db, providers }: JobContext) => {
  if (!gatewayEnabled()) return;
  await checkSellerPayments(db, providers.payment);
}, { replaySafe: true, priority: JOB_PRIORITIES.money });
registerSchedule({ kind: PAYMENT_STATUS_CHECK, period: "minute", catchUp: 0, enabled: gatewayEnabled });

const orderAttempts = (tx: Executor, storeId: number, orderId: number) => tx.select().from(paymentAttempt).where(and(eq(paymentAttempt.storeId, storeId), eq(paymentAttempt.orderId, orderId)));

/**
 * Ask the provider, on the store's own key, about every bill the order ever had: any of them can still have been paid. Returns the bills it calls
 * unpaid right now; "paid" when the inquiry settled one through the one settlement path; "unclear" when an answer is unknown, or is a "not paid" from a
 * key saved after the bill was made (it may be another account; a paid answer still counts). A lost answer, and an account that cannot be opened, are
 * recorded as an unknown observation, so the checks are bounded. Throws when a bill cannot be asked about (creation open, account unusable).
 */
async function confirmedUnpaid(db: Db, platform: PaymentAdapter, attempts: Attempt[]): Promise<Set<string> | "paid" | "unclear"> {
  const unpaid = new Set<string>();
  for (const a of attempts) {
    if (a.requestState === "failed") continue; // the provider holds no bill
    if (a.paymentAccountId === null || a.requestState !== "accepted" || !a.transactionId) throw new DomainError("bill_unresolved", "Status tagihan ini tidak bisa dicek.");
    const bound = await adapterOrNull(db, a, platform);
    let raw: unknown = { rc: "error" };
    try {
      if (bound) raw = await bound.adapter.advice({ transactionId: a.transactionId });
    } catch (err) {
      logCode("payment.order_expire.unreachable", a.storeId, err, a.orderId);
    }
    const r = await recordPaymentInquiry({ exec: db, storeId: a.storeId }, a.id, raw, { source: "expiry_check", mode: (bound?.adapter ?? platform).mode });
    if (!bound) throw new DomainError("account_unusable", "Akun pembayaran toko tidak bisa dibuka.");
    if (r.classification === "paid") return "paid";
    if (r.classification !== "pending" || !r.applied) return "unclear";
    const since = await keyInUseSince(db, a.storeId); // read after the answer: a key saved meanwhile is newer than the bill too
    if (!since || since > a.createdAt) return "unclear";
    unpaid.add(a.id);
  }
  return unpaid;
}

/**
 * T-88 (PR-4, Q-10): cancel the unpaid prepaid orders of stores on their own AutoLaris account and give the stock back, once, through the one status
 * writer. COD, bank transfer (its own window, T-113) and platform-held orders are never read. Nothing is guessed about money: an order goes only on a
 * fresh "not paid" for each of its bills, re-checked under the order lock that a settlement takes first, so a payment and the expiry are serialised.
 * The payment that wins keeps the order; one that arrives later is an anomaly the seller refunds. In a live environment the sweep does nothing while
 * the provider's status words are unconfirmed (`AUTOLARIS_PAID.verified`). Returns the number of orders cancelled.
 */
export async function expireUnpaidPrepaidOrders(db: Db, platform: PaymentAdapter, limit = UNPAID_EXPIRY_BATCH_SIZE): Promise<number> {
  const environments = PROVIDER_ENVIRONMENTS.filter(sellerInquiryTrusted);
  if (environments.length === 0) return 0;
  // lazy: scans the open orders without an index of their own; add a partial index on awaiting_payment when that shows in the slow-query log.
  const due = (await db.execute(sql`
    select o.store_id, o.id, a.id as attempt_id, c.checks
      from public."order" o
      join public.order_financials f on f.store_id = o.store_id and f.order_id = o.id and f.money_mode = 'seller_owned'
      join public.store_payment_account p on p.store_id = o.store_id
      left join lateral (select * from public.payment_attempt x where x.store_id = o.store_id and x.order_id = o.id order by x.attempt_no desc limit 1) a on true
      cross join lateral (select coalesce(max(n), 0)::int as checks from (
        select count(*) as n from public.payment_observation v join public.payment_attempt x on x.store_id = v.store_id and x.id = v.attempt_id
         where x.store_id = o.store_id and x.order_id = o.id and v.source = 'expiry_check' and v.created_at > a.expires_at group by x.id) q) c
     where o.status = 'awaiting_payment' and o.payment_method = 'manual_transfer'
       and coalesce(a.expires_at, o.created_at) <= now() - ${UNPAID_EXPIRY_GRACE_MS} * interval '1 millisecond'
       and coalesce(a.environment, p.environment) in ${environments}
       and not exists (select 1 from public.payment_attempt x where x.store_id = o.store_id and x.order_id = o.id and x.request_state in ('in_progress', 'unknown'))
       and (a.id is null or a.next_advice_at <= now()) and c.checks < ${UNPAID_EXPIRY_MAX_CHECKS}
     order by coalesce(a.next_advice_at, o.created_at) limit ${limit}`)) as unknown as { store_id: string; id: string; attempt_id: string | null; checks: number }[];
  let n = 0;
  for (const r of due) {
    const storeId = Number(r.store_id), orderId = Number(r.id);
    let wait = Math.min(ADVICE_INTERVAL_MS * 2 ** r.checks, UNPAID_EXPIRY_MAX_BACKOFF_MS);
    let closed = false; // cancelled here, or found paid
    try {
      const attempts = await withStore(db, storeId, (tx) => orderAttempts(tx, storeId, orderId));
      const unpaid = await confirmedUnpaid(db, platform, attempts);
      const cancelled = typeof unpaid !== "string" && (await withStore(db, storeId, (tx) => cancelUnpaid(tx, storeId, orderId, unpaid)));
      if (cancelled) n++;
      closed = cancelled || unpaid === "paid";
    } catch (err) {
      logCode("payment.order_expire.failed", storeId, err, orderId); // one order never stops the batch
      wait = UNPAID_EXPIRY_MAX_BACKOFF_MS;
    } finally {
      // The last check of an order that stays open is said once, whatever kept it: the sweep never reads it again and the seller decides.
      if (!closed && r.checks + 1 >= UNPAID_EXPIRY_MAX_CHECKS) logCode("payment.order_expire.gave_up", storeId, new DomainError("no_clear_answer", ""), orderId);
      if (r.attempt_id) await withStore(db, storeId, (tx) => tx.update(paymentAttempt).set({ nextAdviceAt: sql`now() + ${wait} * interval '1 millisecond'` }).where(and(eq(paymentAttempt.storeId, storeId), eq(paymentAttempt.id, r.attempt_id!))));
    }
  }
  return n;
}

/** Under the order lock: still unpaid, no newer bill, no answer other than the one just read, and no payment notice waiting for its check. */
async function cancelUnpaid(tx: Executor, storeId: number, orderId: number, unpaid: ReadonlySet<string>): Promise<boolean> {
  const [o] = await tx.select({ status: order.status, method: order.paymentMethod, createdAt: order.createdAt }).from(order).where(and(eq(order.storeId, storeId), eq(order.id, orderId))).for("update");
  if (o?.status !== "awaiting_payment" || o.method !== "manual_transfer") return false;
  const attempts = await orderAttempts(tx, storeId, orderId);
  const since = attempts.length ? Math.max(...attempts.map((a) => a.expiresAt.getTime())) : o.createdAt.getTime(); // the newest bill's expiry
  if (since + UNPAID_EXPIRY_GRACE_MS > Date.now() || !attempts.every((a) => a.requestState === "failed" || (a.status === "pending" && unpaid.has(a.id)))) return false;
  const [claim] = await tx.select({ id: job.id }).from(job).where(and(eq(job.storeId, storeId), eq(job.kind, PAYMENT_VERIFY), ne(job.status, "done"), inArray(sql`${job.payload}->>'attemptId'`, [...unpaid]))).limit(1);
  if (claim) return false;
  await applyTransition(tx, storeId, orderId, "cancel", "Pembayaran belum diterima sampai 24 jam setelah batas waktu; stok dikembalikan", PAYMENT_EXPIRY_ACTOR);
  return true;
}
registerPlatformHandler(PAYMENT_ORDER_EXPIRE, async ({ db, providers }: JobContext) => {
  if (!gatewayEnabled()) return;
  await expireUnpaidPrepaidOrders(db, providers.payment);
}, { replaySafe: true });
registerSchedule({ kind: PAYMENT_ORDER_EXPIRE, period: "minute", catchUp: 0, enabled: gatewayEnabled });

registerPlatformHandler(PAYMENT_CREDENTIAL_RESEAL, async ({ db }: JobContext) => {
  if (!gatewayEnabled()) return;
  await resealPaymentCredentials(db);
}, { replaySafe: true });
registerSchedule({ kind: PAYMENT_CREDENTIAL_RESEAL, period: "hour", catchUp: 0, enabled: gatewayEnabled });

registerPlatformHandler(PAYMENT_ADVICE_POLL, async ({ db, providers }: JobContext) => {
  if (!gatewayEnabled()) return;
  await pollAdvice(db, providers.payment);
});
registerSchedule({ kind: PAYMENT_ADVICE_POLL, period: "minute", catchUp: 0, enabled: gatewayEnabled });

/** Daily: blank the raw callback bodies older than the owner-set period (OFF until a period is set); digests stay. */
registerPlatformHandler(PAYMENT_CALLBACK_REDACT, async ({ db }: JobContext) => {
  while ((await redactPaymentCallbacks(db)) === REDACT_BATCH_SIZE);
});
registerSchedule({ kind: PAYMENT_CALLBACK_REDACT, period: "day", catchUp: 0 });
