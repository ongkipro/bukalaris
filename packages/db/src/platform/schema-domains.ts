import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { store } from "../schema.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });

/** Written by the worker alone. A row whose removal was asked for (`removal_requested_at`) is not served from that moment, whatever its status. */
export const DOMAIN_STATUSES = ["pending", "active", "removed"] as const;

/**
 * T-15 (DOM-2, DOM-3): one claim of one host by one store. A claim never comes back from `removed`: the host is claimed again as a new row, so late
 * work on an old claim can reach nothing else. `is_primary` is the store's primary-domain relation: being a column of the claim it can only name a
 * domain of the same store, and the checks below keep it on a served one. No primary row means `<slug>.<store root>`.
 */
export const storeDomain = pgTable(
  "store_domain",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: bigint("store_id", { mode: "number" }).notNull().references(() => store.id),
    host: text("host").notNull(),
    status: text("status", { enum: DOMAIN_STATUSES }).notNull().default("pending"),
    isPrimary: boolean("is_primary").notNull().default(false),
    /** The provider's id of the host; null until the provider confirmed it. */
    providerRef: text("provider_ref"),
    /** What the provider last said of the host and of its certificate, in its own words. */
    hostnameState: text("hostname_state"),
    certificateState: text("certificate_state"),
    /** One of the codes of `domains.ts`, never the provider's text. */
    failureReason: text("failure_reason"),
    checkedAt: at("checked_at"),
    /** Set by the insert guard when the host was served for another store before: the CNAME left behind proves nothing, so a TXT record must (fresh proof). */
    proofToken: text("proof_token"),
    provedAt: at("proved_at"),
    /** Since when the claim waits; a claim that waits too long gives the host back. */
    pendingSince: at("pending_since").notNull().defaultNow(),
    activatedAt: at("activated_at"),
    removalRequestedAt: at("removal_requested_at"),
    removedAt: at("removed_at"),
    /** One provider conversation per claim at a time. */
    syncUntil: at("sync_until"),
    createdBy: text("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("store_domain_live_host_uq").on(t.host).where(sql`${t.status} <> 'removed'`),
    uniqueIndex("store_domain_primary_uq").on(t.storeId).where(sql`${t.isPrimary}`),
    index("store_domain_store_idx").on(t.storeId),
    index("store_domain_host_idx").on(t.host),
    check("store_domain_status_chk", sql`${t.status} in ('pending', 'active', 'removed')`),
    check("store_domain_host_chk", sql`char_length(${t.host}) between 4 and 64 and ${t.host} ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,63}$' and ${t.host} !~ '(^|[.])xn--'`),
    check("store_domain_primary_chk", sql`not ${t.isPrimary} or (${t.status} = 'active' and ${t.removalRequestedAt} is null)`),
    check("store_domain_active_chk", sql`${t.status} <> 'active' or (${t.activatedAt} is not null and ${t.providerRef} is not null and (${t.proofToken} is null or ${t.provedAt} is not null))`),
    check("store_domain_removed_chk", sql`(${t.status} = 'removed') = (${t.removedAt} is not null) and (${t.status} <> 'removed' or ${t.removalRequestedAt} is not null)`),
    check("store_domain_observed_chk", sql`coalesce(char_length(${t.providerRef}), 1) <= 100 and coalesce(${t.hostnameState}, 'x') ~ '^[a-z_]{1,40}$' and coalesce(${t.certificateState}, 'x') ~ '^[a-z_]{1,40}$' and coalesce(${t.failureReason}, 'x') ~ '^[a-z_]{1,40}$'`),
  ],
);
