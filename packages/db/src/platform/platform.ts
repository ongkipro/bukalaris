import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { accountStatusEvent, auditLog, membership, order, product, store, storeSubscription } from "../schema.ts";
import { containing, searchText } from "../seller/commerce/search.ts";
import { pageAt } from "./page.ts";
import { DomainError, type OperatorScope } from "./scoped.ts";
import { isReservedHostLabel, validClaimableLabel } from "./host.ts";
import { sellingBlockers } from "../payments/setup-checklist.ts";
import { hasPlatformCap, requirePlatformCap } from "../ops/capabilities.ts";
import { DEMO_STORE_SLUGS, newStoresSince, wibWindow, type OrderDays } from "../ops/console-figures.ts";
import { billingStateSql, coveredUntilSql, endsFirstSql, lockedAtSql, vipNowSql } from "../billing/access.ts";
import { auditOfStore } from "../ops/console-redaction.ts";
import { governed, reasonCode } from "../ops/accounts-governance.ts";
import { notifyOwners } from "../ops/jobs/notify.ts";
import { supportContact } from "./support.ts";

// Owner console tenant lifecycle (SA-02/SA-03, PR-1). Cross-store reads here are deliberate and require an OperatorScope
// plus an explicit capability (T-60, IAM-15): `tenants.read` to list, `audit.read` for store audit rows, `tenants.manage` to change.

export const STORES_PAGE_SIZE = 25;
export const STORE_BILLING_STATES = ["active", "trial", "past_due", "suspended", "vip"] as const;
export type StoreBillingState = (typeof STORE_BILLING_STATES)[number];
/**
 * Groups the overview counts and the list shows: created in the last 30 WIB days, with an order in the window (demo stores left out, as in
 * `consoleOrders`), by a paid period that runs or is still to come (paid ahead) or free months that cover today, as in `subscriptionFigures`, that cannot sell yet (`sellingBlockers`), and that sold before but not in the
 * last 14 WIB days. The last two are about active stores only.
 */
export const STORE_GROUPS = ["new", "selling", "paying", "comp", "ending", "unready", "quiet"] as const;
export type StoreGroup = (typeof STORE_GROUPS)[number];
const BILLING_GROUPS: readonly StoreGroup[] = ["paying", "comp", "ending"];
const coveredBy = (kind: "subscription" | "comp") => sql`exists (select 1 from subscription_invoice i where i.store_id = ${store.id} and i.kind = ${kind} and i.status = 'paid'
  and (i.kind = 'subscription' or i.period_start <= (now() at time zone 'Asia/Jakarta')::date) and i.period_end > (now() at time zone 'Asia/Jakarta')::date)`;
export const STORE_SORTS = ["id", "orders", "last", "ends"] as const;
export type StoreSort = (typeof STORE_SORTS)[number];
/**
 * One page of the stores for SA-02 with the count of every status under the same search (D-91). `q`: name, slug or the exact id. Order figures (C19)
 * are the last `days` WIB days and the newest order, test and cancelled ones left out, as the seller counts them. The subscription (its filter and the
 * `ends` sort too) needs `billing.read` as well: without it the column is absent and the two choices are ignored.
 */
export async function listStores(op: OperatorScope, { q = "", status, billing, group, days = 30, sort = "last", page = 1 }: { q?: string; status?: "active" | "suspended" | undefined; billing?: StoreBillingState | undefined; group?: StoreGroup | undefined; /** The window of the order column. */ days?: OrderDays; sort?: StoreSort; page?: number } = {}) {
  await requirePlatformCap(op, "tenants.read");
  const withBilling = await hasPlatformCap(op, "billing.read");
  const text = searchText(q);
  const { from, to } = wibWindow(days);
  const real = sql`o.store_id = ${store.id} and not o.test_order and o.status <> 'cancelled'`;
  const inWindow = sql`${real} and o.created_at >= ${from.toISOString()}::timestamptz and o.created_at < ${to.toISOString()}::timestamptz`;
  const unready = group === "unready" ? await sellingBlockers(op) : null;
  const groups: Record<StoreGroup, SQL> = {
    new: sql`${store.createdAt} >= ${newStoresSince().toISOString()}::timestamptz`,
    selling: sql`${store.slug} not like ${DEMO_STORE_SLUGS} and exists (select 1 from ${order} o where ${inWindow})`,
    paying: sql`${coveredBy("subscription")} and not ${vipNowSql}`,
    comp: sql`${coveredBy("comp")} and not ${vipNowSql}`,
    ending: sql`${coveredUntilSql} > now() and ${coveredUntilSql} <= now() + interval '7 days' and not ${vipNowSql}`,
    unready: inArray(store.id, [...(unready?.keys() ?? [])]),
    quiet: sql`${store.status} = 'active' and exists (select 1 from ${order} o where ${real}) and not exists (select 1 from ${order} o where ${real} and o.created_at >= ${wibWindow(14).from.toISOString()}::timestamptz)`,
  };
  const found = and(
    text ? or(ilike(store.name, containing(text)), ilike(store.slug, containing(text)), /^[1-9]\d{0,14}$/.test(text) ? eq(store.id, Number(text)) : undefined) : undefined,
    withBilling && billing ? sql`${storeSubscription.storeId} is not null and ${billingStateSql} = ${billing}` : undefined,
    group && (withBilling || !BILLING_GROUPS.includes(group)) ? groups[group] : undefined,
  );
  const [counts] = await op.exec
    .select({ all: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${store.status} = 'active')::int`, suspended: sql<number>`count(*) filter (where ${store.status} = 'suspended')::int` })
    .from(store)
    .leftJoin(storeSubscription, eq(storeSubscription.storeId, store.id))
    .where(found);
  const total = counts![status ?? "all"];
  const at = pageAt(total, page, STORES_PAGE_SIZE);
  // lazy: both figures are read per store; sorting by one reads every matching store, so keep a daily roll-up when the list has thousands of them.
  const ordersIn = sql<number>`(select count(*)::int from ${order} o where ${inWindow})`;
  const lastOrder = sql<Date | string | null>`(select max(o.created_at) from ${order} o where ${real})`;
  const by = sort === "orders" ? [desc(ordersIn)] : sort === "last" ? [sql`${lastOrder} desc nulls last`] : sort === "ends" && withBilling ? endsFirstSql : [];
  const rows = await op.exec
    .select({
      id: store.id,
      slug: store.slug,
      name: store.name,
      status: store.status,
      products: sql<number>`(select count(*)::int from ${product} p where p.store_id = ${store.id})`,
      createdAt: store.createdAt,
      orders: ordersIn,
      lastOrderAt: lastOrder,
      ...(withBilling ? { billingState: billingStateSql, coveredUntil: sql<Date | string | null>`${coveredUntilSql}`, lockedAt: sql<Date | string | null>`${lockedAtSql}` } : {}),
    })
    .from(store)
    .leftJoin(storeSubscription, eq(storeSubscription.storeId, store.id))
    .where(and(found, status && eq(store.status, status)))
    .orderBy(...by, asc(store.id))
    .limit(STORES_PAGE_SIZE)
    .offset(at.offset);
  const blockers = unready ?? (await sellingBlockers(op, rows.map((r) => r.id)));
  const stores = rows.map(({ billingState, coveredUntil, lockedAt, lastOrderAt, ...r }) => ({
    ...r,
    /** The first thing that keeps an active store from selling, an owner who has no account yet before anything else; null when nothing does. */
    blocker: blockers.get(r.id) ?? null,
    lastOrderAt: lastOrderAt ? new Date(lastOrderAt) : null,
    /** `until` null: VIP without an end. `lockedAt`: past due and suspended only. */
    subscription: billingState && (coveredUntil || billingState === "vip") ? { state: billingState, until: coveredUntil ? new Date(coveredUntil) : null, lockedAt: lockedAt ? new Date(lockedAt) : null } : null,
  }));
  return { stores, counts: counts!, total, page: at.page, pages: at.pages, withBilling };
}

export async function storeAudit(op: OperatorScope, storeId: number) {
  await requirePlatformCap(op, "audit.read");
  return op.exec.select().from(auditLog).where(auditOfStore(storeId)).orderBy(desc(auditLog.id)).limit(20);
}

/** A page shows a run of spaces as one, so that is what a person copies from it. */
const oneSpace = (s: string) => s.trim().replace(/\s+/g, " ");
const transition = z.strictObject({
  status: z.enum(["active", "suspended"]),
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500),
  /** Why, as a code (a select in the UI). Defaults to the generic code for callers that only have text. */
  reasonCode: reasonCode.default("operator_decision"),
  /** An open `support_case` (id or `C-000123`). Optional for a store lifecycle change; every identity action (T-63 slice 4) requires one. */
  caseId: z.union([z.number().int().positive(), z.string().regex(/^C-\d{6,}$/)]).optional(),
  /** What the owners read in the mail as the reason of a suspension. The console always sends it; `reason` stays with the team. */
  ownerMessage: z.string().trim().min(5, "Pesan untuk pemilik minimal 5 karakter.").max(500, "Pesan untuk pemilik terlalu panjang.").optional(),
  /** What the operator typed as the store's name before suspending it; the console always sends it. */
  storeName: z.string().max(200).optional(),
});

/** The mail of a status change. The recorded reason is written for the team and never in it; `message` is what the operator wrote for the owners. */
function statusMail(name: string, status: "active" | "suspended", message?: string): { subject: string; text: string } {
  const { whatsapp, email } = supportContact();
  const contact = [whatsapp && `WhatsApp: https://wa.me/${whatsapp}`, email && `Email: ${email}`].filter(Boolean);
  const suspended = status === "suspended";
  return {
    subject: suspended ? `Toko ${name} ditangguhkan` : `Penangguhan toko ${name} dicabut`,
    text: [
      suspended ? `Toko ${name} ditangguhkan oleh tim Bukalaris. Selama ditangguhkan, toko dan checkout tidak bisa dibuka pembeli, dan kamu tidak bisa mengelola toko ini. Tagihan langganan baru tidak dibuat selama itu.` : `Penangguhan toko ${name} sudah dicabut oleh tim Bukalaris.`,
      ...(suspended && message ? [`Alasan: ${message}`] : []),
      suspended ? (message ? "Keberatan? Hubungi tim Bukalaris." : "Untuk menanyakan alasannya, hubungi tim Bukalaris.") : "Ada pertanyaan? Hubungi tim Bukalaris.",
      ...contact,
    ].join("\n"),
  };
}

/**
 * Suspend or reactivate a store (SA-02/SA-03, IAM-5). One compare-and-swap decides the move (`WHERE status <> target`), so two staff
 * members acting at once yield one change, one `account_status_event` and one `conflict`; the event, the audit row (with the
 * reason code and case), the mail to the owners and the change are one transaction. Suspension is independent of billing: nothing here reads or writes a
 * subscription, an invoice or a ledger (the billing cycle passes over a suspended store, T-209), so lifting a suspension never clears a debt and paying never lifts a suspension.
 */
export async function setStoreStatus(op: OperatorScope, storeId: number, raw: unknown): Promise<void> {
  const i = transition.parse(raw);
  await governed(
    op,
    { capability: "tenants.manage", action: `store.${i.status}`, subjectKind: "store", subjectId: String(storeId), storeId, reasonCode: i.reasonCode, reason: i.reason, case: { ref: i.caseId, required: false, target: { kind: "store", id: String(storeId) } } },
    async (tx, cited) => {
      const moved = await tx.update(store).set({ status: i.status }).where(and(eq(store.id, storeId), ne(store.status, i.status))).returning({ name: store.name });
      if (moved[0] && i.status === "suspended" && i.storeName !== undefined && oneSpace(i.storeName) !== oneSpace(moved[0].name)) throw new DomainError("name_mismatch", "Nama toko tidak cocok. Tidak ada yang berubah.");
      if (moved.length === 0) {
        const [s] = await tx.select({ id: store.id }).from(store).where(eq(store.id, storeId));
        throw s ? new DomainError("conflict", "Toko sudah dalam status itu (mungkin diubah staf lain).") : new DomainError("not_found", "Toko tidak ditemukan.");
      }
      await tx.insert(accountStatusEvent).values({
        subjectKind: "store",
        subjectId: String(storeId),
        fromStatus: i.status === "suspended" ? "active" : "suspended",
        toStatus: i.status,
        reasonCode: i.reasonCode,
        reasonNote: i.reason,
        actorUserId: op.userId,
        caseId: cited?.id ?? null,
      });
      const mail = statusMail(moved[0]!.name, i.status, i.ownerMessage);
      await notifyOwners(tx, storeId, mail.subject, mail.text);
    },
  );
}

/**
 * Platform-side store creation with its first owner (used by seed and tests). Creation by `tenants.manage` staff is the approval:
 * there is no store application path and no pre-approval state, and no verification record is ever required (ADR-0011 section 5).
 * The first status event (`null -> active`) is written in the same transaction.
 */
export async function createStore(op: OperatorScope, input: { slug: string; name: string; ownerUserId: string }) {
  await requirePlatformCap(op, "tenants.manage");
  const normalizedSlug = input.slug.trim().toLowerCase();
  if (isReservedHostLabel(normalizedSlug) || !validClaimableLabel(normalizedSlug)) {
    throw new DomainError("slug_reserved", "Slug toko ini dicadangkan oleh platform.");
  }
  return op.exec.transaction(async (tx) => {
    const [s] = await tx.insert(store).values({ slug: normalizedSlug, name: input.name }).returning({ id: store.id });
    await tx.insert(membership).values({ storeId: s!.id, userId: input.ownerUserId, role: "owner" });
    await tx.insert(auditLog).values({ actorUserId: op.userId, storeId: s!.id, action: "store.create" });
    await tx.insert(accountStatusEvent).values({ subjectKind: "store", subjectId: String(s!.id), fromStatus: null, toStatus: "active", reasonCode: "store_created", actorUserId: op.userId });
    return s!.id;
  });
}
