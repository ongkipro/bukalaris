import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { store } from "../schema.ts";
import { approvalRequest } from "../ops/schema-ops.ts";
import type { PaymentCustomer, PaymentInstruction } from "../payments/contract.ts";
import { taxIdentity, taxPolicyVersion } from "../tax/schema-tax.ts";

// DATA-10 (T-50): platform-owned subscription, plan/config and invoice records, distinct from buyer `order`, buyer `payment_attempt`,
// seller `ledger_entry` and seller proceeds. Migration 0013 (hand-written section T-50) adds row-level security, grants, guards,
// the resolver and the seeds; the invariants below are CHECKs, partial unique indexes and composite foreign keys, not service code.

const instant = (name: string) => timestamp(name, { withTimezone: true });
const idr = (name: string) => bigint(name, { mode: "number" });

/**
 * The versioned billing configuration (`subscription_plan` / config version, DATA-10). Append-only: a price, trial/grace or PPN
 * change is a new row whose `effective_from` is its creation instant (prospective). The one all-feature plan is the named plan
 * code `all_feature`. There is no PPN rate here: the rate is the effective `vat_output` `tax_policy_version` of T-65.
 */
export const subscriptionPlan = pgTable("subscription_plan", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  planCode: text("plan_code").notNull(), version: integer("version").notNull(), effectiveFrom: instant("effective_from").notNull(),
  monthlyDppIdr: idr("monthly_dpp_idr").notNull(),
  /** T-197: the DPP of a whole term of 3, 6 and 12 months (`planPrice` reads the four). */
  dpp3mIdr: idr("dpp_3m_idr").notNull(), dpp6mIdr: idr("dpp_6m_idr").notNull(), dpp12mIdr: idr("dpp_12m_idr").notNull(), trialDays: integer("trial_days").notNull(), graceDays: integer("grace_days").notNull(),
  ppnEnabled: boolean("ppn_enabled").notNull().default(false), entitlements: jsonb("entitlements").$type<{ allFeatures: true }>().notNull().default(sql`'{"allFeatures": true}'::jsonb`),
  reason: text("reason").notNull(), createdBy: text("created_by").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  unique("subscription_plan_version_uq").on(t.planCode, t.version), unique("subscription_plan_effective_uq").on(t.planCode, t.effectiveFrom),
  check("subscription_plan_values_chk", sql`${t.monthlyDppIdr} > 0 and ${t.monthlyDppIdr} <= 9007199254740991 and ${t.trialDays} between 0 and 60 and ${t.graceDays} between 0 and 60 and ${t.version} > 0 and ${t.planCode} ~ '^[a-z][a-z0-9_]{1,31}$'`),
  // T-197: a longer term never costs more per month than a shorter one.
  check("subscription_plan_terms_chk", sql`${t.dpp3mIdr} > 0 and ${t.dpp6mIdr} > 0 and ${t.dpp12mIdr} > 0 and ${t.dpp3mIdr} <= 3 * ${t.monthlyDppIdr} and ${t.dpp6mIdr} <= 2 * ${t.dpp3mIdr} and ${t.dpp12mIdr} <= 2 * ${t.dpp6mIdr}`),
]);

/**
 * T-206: a price that waits for its date; at most one waits. The first billing run after `starts_at` copies it into a `subscription_plan` version
 * (`plan_id`), or an operator takes it back before (`withdrawn_at`). The price, the date and the reason never change (column grants).
 */
export const subscriptionPriceSchedule = pgTable("subscription_price_schedule", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  monthlyDppIdr: idr("monthly_dpp_idr").notNull(), dpp3mIdr: idr("dpp_3m_idr").notNull(), dpp6mIdr: idr("dpp_6m_idr").notNull(), dpp12mIdr: idr("dpp_12m_idr").notNull(),
  startsAt: instant("starts_at").notNull(), reason: text("reason").notNull(), createdBy: text("created_by").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
  planId: bigint("plan_id", { mode: "number" }).references(() => subscriptionPlan.id), withdrawnAt: instant("withdrawn_at"), withdrawnBy: text("withdrawn_by"),
}, (t) => [
  uniqueIndex("subscription_price_schedule_waiting_uq").on(sql`(true)`).where(sql`${t.planId} is null and ${t.withdrawnAt} is null`),
  check("subscription_price_schedule_terms_chk", sql`${t.monthlyDppIdr} > 0 and ${t.dpp3mIdr} > 0 and ${t.dpp6mIdr} > 0 and ${t.dpp12mIdr} > 0 and ${t.dpp3mIdr} <= 3 * ${t.monthlyDppIdr} and ${t.dpp6mIdr} <= 2 * ${t.dpp3mIdr} and ${t.dpp12mIdr} <= 2 * ${t.dpp6mIdr}`),
  check("subscription_price_schedule_end_chk", sql`(${t.withdrawnAt} is null) = (${t.withdrawnBy} is null) and (${t.planId} is null or ${t.withdrawnAt} is null) and ${t.startsAt} > ${t.createdAt}`),
]);

/**
 * One per store (primary key). `billing_anchor_date` is the Jakarta date of `trial_ends_at`; both move only with a trial extension before the first
 * invoice (T-198). `vip` is the state of a store with an open `store_vip` row: covered, free. Platform writes; the store reads.
 */
export const storeSubscription = pgTable("store_subscription", {
  storeId: bigint("store_id", { mode: "number" }).primaryKey().references(() => store.id),
  planId: bigint("plan_id", { mode: "number" }).notNull().references(() => subscriptionPlan.id),
  status: text("status", { enum: ["trial", "active", "past_due", "suspended", "vip"] }).notNull().default("trial"),
  trialEndsAt: instant("trial_ends_at").notNull(), billingAnchorDate: date("billing_anchor_date").notNull(),
  currentPeriodStart: instant("current_period_start"), currentPeriodEnd: instant("current_period_end"),
  pastDueAt: instant("past_due_at"), graceEndsAt: instant("grace_ends_at"),
  createdAt: instant("created_at").notNull().defaultNow(), updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  check("store_subscription_status_chk", sql`${t.status} in ('trial','active','past_due','suspended','vip')`),
  check("store_subscription_period_chk", sql`(${t.currentPeriodStart} is null) = (${t.currentPeriodEnd} is null) and (${t.currentPeriodStart} is null or ${t.currentPeriodStart} < ${t.currentPeriodEnd})`),
  check("store_subscription_anchor_chk", sql`${t.billingAnchorDate} = (${t.trialEndsAt} at time zone 'Asia/Jakarta')::date`),
  check("store_subscription_grace_chk", sql`(${t.status} in ('past_due','suspended')) = (${t.pastDueAt} is not null) and (${t.pastDueAt} is null) = (${t.graceEndsAt} is null) and (${t.graceEndsAt} is null or ${t.graceEndsAt} >= ${t.pastDueAt})`),
  check("store_subscription_active_chk", sql`${t.status} <> 'active' or ${t.currentPeriodEnd} is not null`),
]);

/** A platform invoice for one store and period (`kind = 'subscription'`) or an audited Rp0 comp grant (`kind = 'comp'`). Amount snapshots survive config edits. */
export const subscriptionInvoice = pgTable("subscription_invoice", {
  id: uuid("id").primaryKey().defaultRandom(), storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
  /** The unique local payment reference of the invoice (`SUB-<ts9><hex3>`), stable for every entry point and every attempt. */
  number: text("number").notNull().unique(),
  /** T-197: the invoice covers the anchor periods `period_index` to `period_index + term_months - 1`. */
  termMonths: integer("term_months").notNull().default(1),
  periodIndex: integer("period_index").notNull(), periodStart: date("period_start").notNull(), periodEnd: date("period_end").notNull(),
  kind: text("kind", { enum: ["subscription", "comp"] }).notNull().default("subscription"),
  status: text("status", { enum: ["pending", "paid", "void"] }).notNull().default("pending"),
  planId: bigint("plan_id", { mode: "number" }).notNull().references(() => subscriptionPlan.id),
  dppIdr: idr("dpp_idr").notNull(), ppnEnabled: boolean("ppn_enabled").notNull().default(false), ppnRateBps: integer("ppn_rate_bps"),
  taxPolicyVersionId: bigint("tax_policy_version_id", { mode: "number" }), taxTypeCode: text("tax_type_code"), taxCategoryCode: text("tax_category_code"),
  ppnIdr: idr("ppn_idr").notNull().default(0), totalIdr: idr("total_idr").notNull(),
  dueAt: instant("due_at").notNull(), createdAt: instant("created_at").notNull().defaultNow(), paidAt: instant("paid_at"), voidedAt: instant("voided_at"), voidReason: text("void_reason"),
  /** `cron`, `seller`, `operator` or `comp`, and the actor that asked (`system:billing`, a seller user id or an operator user id). */
  source: text("source", { enum: ["cron", "seller", "operator", "comp"] }).notNull(), createdBy: text("created_by").notNull(), reason: text("reason"),
  /** `provider` (verified settlement), `comp` (explicit grant) or `bookkeeping` (a bank transfer recorded by two operators). */
  settlementSource: text("settlement_source", { enum: ["provider", "comp", "bookkeeping"] }), settlementRef: text("settlement_ref"), settledBy: text("settled_by"),
  /** Set once, with the coverage extension and the `coverage_applied` event: the exactly-once entitlement marker. */
  coverageAppliedAt: instant("coverage_applied_at"),
  compRequestKey: text("comp_request_key"),
}, (t) => [
  unique("subscription_invoice_store_id_uq").on(t.storeId, t.id),
  // T-50 review: one live invoice per (store, period) whatever its kind, so a comp and a subscription invoice can never both stand for one period.
  // T-197: over several months the same rule is the exclusion constraint `subscription_invoice_overlap_excl` (migration 0054, hand-written: Drizzle models none).
  uniqueIndex("subscription_invoice_period_uq").on(t.storeId, t.periodIndex).where(sql`${t.status} <> 'void'`),
  uniqueIndex("subscription_invoice_period_dates_uq").on(t.storeId, t.periodStart, t.periodEnd).where(sql`${t.kind} = 'subscription' and ${t.status} <> 'void'`),
  uniqueIndex("subscription_invoice_pending_uq").on(t.storeId, t.periodStart, t.periodEnd).where(sql`${t.status} = 'pending'`),
  uniqueIndex("subscription_invoice_comp_key_uq").on(t.compRequestKey).where(sql`${t.kind} = 'comp'`),
  index("subscription_invoice_store_idx").on(t.storeId, t.periodIndex),
  foreignKey({ name: "subscription_invoice_policy_fk", columns: [t.taxPolicyVersionId, t.taxTypeCode, t.taxCategoryCode], foreignColumns: [taxPolicyVersion.id, taxPolicyVersion.taxTypeCode, taxPolicyVersion.categoryCode] }),
  check("subscription_invoice_number_chk", sql`${t.number} ~ '^SUB-[0-9A-Z]{9}[0-9A-F]{3}$'`),
  check("subscription_invoice_period_chk", sql`${t.periodIndex} >= 0 and ${t.periodEnd} > ${t.periodStart}`),
  check("subscription_invoice_term_chk", sql`${t.termMonths} in (1, 3, 6, 12) and (${t.kind} <> 'comp' or ${t.termMonths} = 1) and ${t.periodIndex} <= 4000`),
  check("subscription_invoice_amount_chk", sql`${t.dppIdr} >= 0 and ${t.ppnIdr} >= 0 and ${t.totalIdr} = ${t.dppIdr} + ${t.ppnIdr} and ${t.totalIdr} <= 9007199254740991`),
  check("subscription_invoice_comp_chk", sql`(${t.kind} = 'comp') = (${t.compRequestKey} is not null) and (${t.kind} <> 'comp' or (${t.dppIdr} = 0 and ${t.ppnIdr} = 0 and ${t.totalIdr} = 0 and ${t.source} = 'comp' and ${t.status} = 'paid' and ${t.settlementSource} = 'comp'))`),
  check("subscription_invoice_subscription_chk", sql`${t.kind} <> 'subscription' or (${t.dppIdr} > 0 and ${t.source} in ('cron','seller','operator') and ${t.settlementSource} is distinct from 'comp')`),
  check("subscription_invoice_ppn_chk", sql`(${t.ppnEnabled} = (${t.taxPolicyVersionId} is not null)) and (${t.ppnEnabled} = (${t.ppnRateBps} is not null)) and (${t.taxPolicyVersionId} is null) = (${t.taxTypeCode} is null) and (${t.taxTypeCode} is null) = (${t.taxCategoryCode} is null) and (${t.taxTypeCode} is null or (${t.taxTypeCode} = 'vat_output' and ${t.taxCategoryCode} = 'subscription')) and (${t.ppnEnabled} or ${t.ppnIdr} = 0) and (${t.ppnRateBps} is null or ${t.ppnRateBps} between 0 and 10000)`),
  check("subscription_invoice_state_chk", sql`${t.status} in ('pending','paid','void') and (${t.status} = 'paid') = (${t.paidAt} is not null) and (${t.status} = 'void') = (${t.voidedAt} is not null) and (${t.status} <> 'void' or nullif(btrim(${t.voidReason}), '') is not null) and (${t.status} <> 'paid' or ${t.settlementSource} is not null) and (${t.status} = 'paid' or ${t.settlementSource} is null)`),
  check("subscription_invoice_coverage_chk", sql`${t.coverageAppliedAt} is null or (${t.status} = 'paid' and ${t.settlementSource} in ('provider','comp','bookkeeping'))`),
]);

/**
 * T-202: the faktur pajak the team made by hand in Coretax for one paid invoice, as a record of its number and date. Nothing here talks to a tax service. A record is never
 * rewritten: cancelling or replacing one closes it with a reason, and the next faktur of that invoice is a new row (guard trigger, migration 0057).
 */
export const subscriptionFaktur = pgTable("subscription_faktur", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull(), invoiceId: uuid("invoice_id").notNull(),
  fakturNumber: text("faktur_number").notNull().unique(), fakturDate: date("faktur_date").notNull(),
  /** The version of the store's tax data in force when it was recorded; null when the store had given none. */
  taxIdentityId: bigint("tax_identity_id", { mode: "number" }).references(() => taxIdentity.id),
  status: text("status", { enum: ["issued", "cancelled", "replaced"] }).notNull().default("issued"),
  recordedBy: text("recorded_by").notNull(), recordedAt: instant("recorded_at").notNull().defaultNow(),
  endedBy: text("ended_by"), endedAt: instant("ended_at"), endReason: text("end_reason"),
}, (t) => [
  foreignKey({ name: "subscription_faktur_invoice_fk", columns: [t.storeId, t.invoiceId], foreignColumns: [subscriptionInvoice.storeId, subscriptionInvoice.id] }),
  uniqueIndex("subscription_faktur_issued_uq").on(t.invoiceId).where(sql`${t.status} = 'issued'`),
  index("subscription_faktur_store_idx").on(t.storeId, t.invoiceId),
  check("subscription_faktur_number_chk", sql`${t.fakturNumber} ~ '^[0-9]{17}$'`),
  check("subscription_faktur_state_chk", sql`${t.status} in ('issued','cancelled','replaced') and (${t.status} = 'issued') = (${t.endedAt} is null) and (${t.status} = 'issued') = (${t.endedBy} is null) and (${t.status} = 'issued') = (nullif(btrim(${t.endReason}), '') is null)`),
]);

/**
 * T-204 (G-03): the store owner says a transfer for one invoice was sent. A statement, never a payment: nothing here settles, extends or prices anything. Written only by
 * `subscription_claim_transfer` (migration 0061), one open row per invoice; the end is written once and the sender's name is erased after the retention period.
 */
export const subscriptionTransferClaim = pgTable("subscription_transfer_claim", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull(), invoiceId: uuid("invoice_id").notNull(),
  transferDate: date("transfer_date").notNull(), /** Personal data; null once erased. */ senderName: text("sender_name"),
  /** `recorded`: the team recorded the transfer. `not_found`: it could not be found. `handled`: dealt with elsewhere, for an invoice that can no longer be paid. */
  status: text("status", { enum: ["open", "recorded", "not_found", "handled"] }).notNull().default("open"),
  createdBy: text("created_by").notNull(), createdAt: instant("created_at").notNull().defaultNow(), updatedAt: instant("updated_at").notNull().defaultNow(),
  endedBy: text("ended_by"), endedAt: instant("ended_at"), /** The seller reads it. */ endReason: text("end_reason"),
}, (t) => [
  foreignKey({ name: "subscription_transfer_claim_invoice_fk", columns: [t.storeId, t.invoiceId], foreignColumns: [subscriptionInvoice.storeId, subscriptionInvoice.id] }),
  uniqueIndex("subscription_transfer_claim_open_uq").on(t.invoiceId).where(sql`${t.status} = 'open'`),
  index("subscription_transfer_claim_store_idx").on(t.storeId, t.invoiceId),
  check("subscription_transfer_claim_name_chk", sql`(${t.senderName} is null and ${t.status} <> 'open') or (${t.senderName} is not null and length(btrim(${t.senderName})) between 2 and 100)`),
  check("subscription_transfer_claim_state_chk", sql`${t.status} in ('open','recorded','not_found','handled') and (${t.status} = 'open') = (${t.endedAt} is null) and (${t.status} = 'open') = (${t.endedBy} is null) and (${t.status} in ('not_found','handled')) = (nullif(btrim(${t.endReason}), '') is not null)`),
]);

/**
 * T-204 (G-06): a bank transfer that was recorded by mistake, taken back by two people. Append-only. The guard of migration 0061 fills in what was undone from the database
 * itself, and only the transaction that writes this row may take the invoice out of `paid` and put the covered time back.
 */
export const subscriptionTransferCorrection = pgTable("subscription_transfer_correction", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull(), invoiceId: uuid("invoice_id").notNull().unique(),
  approvalId: bigint("approval_id", { mode: "number" }).notNull().unique().references(() => approvalRequest.id),
  reason: text("reason").notNull(), correctedBy: text("corrected_by").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
  paidAt: instant("paid_at").notNull(), settlementRef: text("settlement_ref").notNull(), settledBy: text("settled_by").notNull(), coverageAppliedAt: instant("coverage_applied_at").notNull(),
  coveredUntil: instant("covered_until").notNull(), restoredStart: instant("restored_start"), restoredUntil: instant("restored_until"),
}, (t) => [
  foreignKey({ name: "subscription_transfer_correction_invoice_fk", columns: [t.storeId, t.invoiceId], foreignColumns: [subscriptionInvoice.storeId, subscriptionInvoice.id] }),
  index("subscription_transfer_correction_store_idx").on(t.storeId, t.id),
  check("subscription_transfer_correction_reason_chk", sql`length(btrim(${t.reason})) between 5 and 500`),
  check("subscription_transfer_correction_period_chk", sql`(${t.restoredStart} is null) = (${t.restoredUntil} is null) and (${t.restoredUntil} is null or ${t.restoredUntil} < ${t.coveredUntil})`),
]);

/** Separate from buyer attempts. Settlement compares the provider amount with `total_idr` (invoice total plus any gateway fee added to this attempt). */
export const subscriptionPaymentAttempt = pgTable("subscription_payment_attempt", {
  id: uuid("id").primaryKey().defaultRandom(), storeId: bigint("store_id", { mode: "number" }).notNull(), invoiceId: uuid("invoice_id").notNull(),
  ownerKind: text("owner_kind").notNull().default("subscription_invoice"), ownerId: text("owner_id").notNull(),
  /** Unique local reference of this attempt (`SUB-<ts9><hex3>`); the provider `reff_id` is the 29-digit one of the T-49 contract. */
  localReference: text("local_reference").notNull().unique(), reffId: text("reff_id").notNull().unique(), channelCode: text("channel_code").notNull(),
  customer: jsonb("customer").$type<PaymentCustomer>().notNull(),
  amountIdr: idr("amount_idr").notNull(), adminFeeIdr: idr("admin_fee_idr").notNull(), totalIdr: idr("total_idr").notNull(), providerFeeIdr: idr("provider_fee_idr"),
  transactionId: text("transaction_id").unique(), instruction: jsonb("instruction").$type<PaymentInstruction>(),
  requestState: text("request_state", { enum: ["in_progress", "accepted", "failed", "unknown"] }).notNull().default("in_progress"),
  status: text("status", { enum: ["pending", "paid", "unknown", "expired"] }).notNull().default("pending"),
  revision: integer("revision").notNull().default(1), expiresAt: instant("expires_at").notNull(), paidAt: instant("paid_at"), createdAt: instant("created_at").notNull().defaultNow(),
  createdBy: text("created_by").notNull(),
}, (t) => [
  unique("subscription_payment_attempt_store_id_uq").on(t.storeId, t.id),
  foreignKey({ name: "subscription_payment_attempt_invoice_fk", columns: [t.storeId, t.invoiceId], foreignColumns: [subscriptionInvoice.storeId, subscriptionInvoice.id] }),
  // At most ONE live or uncertain instruction per invoice, in the database. `expired` and `failed` and `paid` leave the set; an
  // `unknown` creation or inquiry stays in it, so a timeout never yields a second bill. Expired attempts are replaced under this index.
  uniqueIndex("subscription_payment_attempt_live_uq").on(t.invoiceId).where(sql`${t.status} in ('pending','unknown') and ${t.requestState} <> 'failed'`),
  index("subscription_payment_attempt_invoice_idx").on(t.invoiceId, t.createdAt),
  check("subscription_payment_attempt_owner_chk", sql`${t.ownerKind} = 'subscription_invoice' and ${t.ownerId} = ${t.invoiceId}::text`),
  check("subscription_payment_attempt_channel_chk", sql`${t.channelCode} in ('VABCA','VABNI','VABRI','VAMANDIRI','VAPERMATA','QRIS')`),
  check("subscription_payment_attempt_amount_chk", sql`${t.amountIdr} > 0 and ${t.adminFeeIdr} >= 0 and ${t.totalIdr} = ${t.amountIdr} + ${t.adminFeeIdr} and ${t.totalIdr} <= 9007199254740991 and (${t.providerFeeIdr} is null or ${t.providerFeeIdr} >= 0)`),
  check("subscription_payment_attempt_state_chk", sql`${t.requestState} in ('in_progress','accepted','failed','unknown') and ${t.status} in ('pending','paid','unknown','expired') and ${t.revision} > 0`),
  check("subscription_payment_attempt_accepted_chk", sql`(${t.requestState} <> 'accepted' or (${t.transactionId} is not null and ${t.instruction} is not null)) and (${t.status} <> 'paid') = (${t.paidAt} is null)`),
  check("subscription_payment_attempt_reference_chk", sql`${t.localReference} ~ '^SUB-[0-9A-Z]{9}[0-9A-F]{3}$' and ${t.reffId} ~ '^[0-9]{1,30}$'`),
]);

/** Callback evidence only: the digest and the shape of each distinct body, never the body (verification is by pull, D-21 K). */
export const subscriptionPaymentCallback = pgTable("subscription_payment_callback", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull(), attemptId: uuid("attempt_id").notNull(),
  bodySha256: text("body_sha256").notNull(), bodyShape: jsonb("body_shape").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  unique("subscription_payment_callback_digest_uq").on(t.attemptId, t.bodySha256),
  foreignKey({ name: "subscription_payment_callback_attempt_fk", columns: [t.storeId, t.attemptId], foreignColumns: [subscriptionPaymentAttempt.storeId, subscriptionPaymentAttempt.id] }),
  check("subscription_payment_callback_digest_chk", sql`${t.bodySha256} ~ '^[a-f0-9]{64}$'`),
]);

/**
 * Append-only history of subscriptions, invoices and attempts. Rows for invoice and attempt creation are written by triggers; the
 * rest by the platform services. The partial unique indexes make the entitlement and the paid settlement exactly-once.
 */
export const subscriptionEvent = pgTable("subscription_event", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
  kind: text("kind").notNull(), invoiceId: uuid("invoice_id"), attemptId: uuid("attempt_id"), fromStatus: text("from_status"), toStatus: text("to_status"),
  actor: text("actor").notNull(), detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`), createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  index("subscription_event_store_idx").on(t.storeId, t.id),
  uniqueIndex("subscription_event_coverage_uq").on(t.invoiceId).where(sql`${t.kind} = 'coverage_applied'`),
  uniqueIndex("subscription_event_paid_uq").on(t.attemptId).where(sql`${t.kind} = 'attempt_paid'`),
  check("subscription_event_kind_chk", sql`${t.kind} ~ '^[a-z][a-z_]{2,40}$'`),
]);

/** One message intent per store, kind and reference: the unique key is what makes a replayed cycle send nothing twice. A `reminder` (T-204) is asked for by the team, its reference holds the WIB day. */
export const subscriptionNotice = pgTable("subscription_notice", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
  kind: text("kind", { enum: ["trial_ending", "invoice_ready", "past_due", "grace_ending", "suspended", "reminder"] }).notNull(), ref: text("ref").notNull(),
  recipients: integer("recipients").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [unique("subscription_notice_uq").on(t.storeId, t.kind, t.ref), check("subscription_notice_recipients_chk", sql`${t.recipients} >= 0`)]);

/** Singleton platform controls: the billing-job freeze used after a restore (RUNBOOK) and the dunning switch (off until real mail delivery has evidence). */
export const billingControl = pgTable("billing_control", {
  id: integer("id").primaryKey().default(1), jobsFrozen: boolean("jobs_frozen").notNull().default(false), dunningEnabled: boolean("dunning_enabled").notNull().default(false),
  reason: text("reason"), changedBy: text("changed_by"), changedAt: instant("changed_at").notNull().defaultNow(),
}, (t) => [check("billing_control_singleton_chk", sql`${t.id} = 1`)]);


/**
 * T-198: a store that uses Bukalaris free of charge ("VIP"). Append-only history: a grant is a row, its end is written once on that row. At most one
 * open row per store (partial unique index). While it runs the billing state is `vip` and `subscription_invoice_guard` refuses every invoice.
 * `resume_until` is how long the store stays covered after the VIP time; for a VIP with an end date it is known from the start, so nothing waits for the cron.
 */
export const storeVip = pgTable("store_vip", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(), storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
  reason: text("reason").notNull(), grantedBy: text("granted_by").notNull(), grantedAt: instant("granted_at").notNull().defaultNow(),
  endsAt: instant("ends_at"), resumeUntil: instant("resume_until"),
  endedAt: instant("ended_at"), endedBy: text("ended_by"), endReason: text("end_reason"),
}, (t) => [
  uniqueIndex("store_vip_open_uq").on(t.storeId).where(sql`${t.endedAt} is null`),
  index("store_vip_store_idx").on(t.storeId, t.id),
  check("store_vip_reason_chk", sql`length(btrim(${t.reason})) between 5 and 500`),
  check("store_vip_end_chk", sql`(${t.endedAt} is null) = (${t.endedBy} is null) and (${t.endedAt} is null) = (${t.endReason} is null) and (${t.endsAt} is null or ${t.endsAt} > ${t.grantedAt})`),
  check("store_vip_resume_chk", sql`(${t.resumeUntil} is null) = (${t.endsAt} is null and ${t.endedAt} is null) and (${t.resumeUntil} is null or ${t.resumeUntil} >= coalesce(${t.endedAt}, ${t.endsAt}))`),
]);

/** T-197: the bank account that receives subscription payments, as the seller sees it. Append-only versions, the newest one counts; ships empty. */
export const billingTransferAccount = pgTable("billing_transfer_account", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  bank: text("bank").notNull(), accountNumber: text("account_number").notNull(), holder: text("holder").notNull(),
  reason: text("reason").notNull(), createdBy: text("created_by").notNull(), createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [check("billing_transfer_account_chk", sql`length(btrim(${t.bank})) between 2 and 60 and ${t.accountNumber} ~ '^[0-9]{5,30}$' and length(btrim(${t.holder})) between 2 and 120`)]);
