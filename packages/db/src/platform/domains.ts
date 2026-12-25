import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { enqueue } from "../ops/jobs/jobs.ts";
import { auditLog, store, storeDomain } from "../schema.ts";
import { containing, searchText } from "../seller/commerce/search.ts";
import { forgetCustomHosts } from "./custom-host.ts";
import { customHostCandidate, parseCustomHost, recordName } from "./domain-name.ts";
import { customDomainMode, customDomainTarget, DomainProviderError, proofRecordName, type DomainObservation, type DomainProvider } from "./domain-provider.ts";
import { hit } from "./rate-limit.ts";
import { DomainError, inStore, requireCap, requireRead, type OperatorScope, type SellerScope } from "./scoped.ts";

// T-15 (SC-18, DOM-2, DOM-3): a store's own domains. The seller's half writes what the seller wants and queues `domain.sync`; the worker's half
// (`syncDomain`) is the only code that speaks to the provider and the only one that can declare a domain served.

/** Domains of one store at a time, one being removed included: each costs a certificate and counts for the platform's bill. */
export const STORE_DOMAIN_LIMIT = 5;
export const RL_DOMAIN = { add: { limit: 10, windowSec: 86_400 }, check: { limit: 5, windowSec: 60 } } as const;
/** A claim that never got its DNS gives the host back after this long. The provider stops looking after about the same time. */
export const DOMAIN_CLAIM_DAYS = 7;
/** Hosts looked at per run of the sweep: 1.200 an hour, one after the other. */
export const DOMAIN_SWEEP_BATCH = 20;
/** The actor of what the worker decided. */
export const DOMAIN_ACTOR = "system:domains";
export const DOMAIN_SYNC = "domain.sync";
export const DOMAIN_SWEEP = "domain.sweep";

type Row = typeof storeDomain.$inferSelect;
/** `lost`: it was served and the provider no longer serves it; the store is back at its own address until it returns. */
export type DomainState = "waiting" | "active" | "lost" | "removing";
const stateOf = (d: Pick<Row, "status" | "activatedAt" | "removalRequestedAt">): DomainState => (d.removalRequestedAt ? "removing" : d.status === "active" ? "active" : d.activatedAt ? "lost" : "waiting");
const live = sql`${storeDomain.status} <> 'removed'`;

export type SellerDomain = { id: number; host: string; state: DomainState; primary: boolean; reason: string | null; checkedAt: Date | null; /** What the seller types in the name field of the DNS panel: the part before the registered name. */ record: string; proof: { record: string; value: string } | null };
/** `target` is what the one CNAME record of every domain points at; null while this deployment has no provider. */
export async function sellerDomains(s: SellerScope): Promise<{ target: string | null; domains: SellerDomain[] }> {
  requireRead(s, "domains.manage");
  const rows = await inStore(s, ({ exec, storeId }) => exec.select().from(storeDomain).where(and(eq(storeDomain.storeId, storeId), live)).orderBy(asc(storeDomain.id)));
  return {
    target: customDomainMode() === "off" ? null : customDomainTarget(),
    domains: rows.map((d) => ({
      id: d.id, host: d.host, state: stateOf(d), primary: d.isPrimary, reason: d.failureReason, checkedAt: d.checkedAt, record: recordName(d.host),
      proof: d.proofToken && !d.provedAt ? { record: proofRecordName(recordName(d.host)), value: d.proofToken } : null,
    })),
  };
}

const audit = (s: SellerScope, action: string) => s.exec.insert(auditLog).values({ actorUserId: s.userId, storeId: s.storeId, action });
const queueSync = (s: SellerScope, domainId: number, refresh = false) => enqueue(s.exec, { kind: DOMAIN_SYNC, storeId: s.storeId, key: `${DOMAIN_SYNC}:${domainId}:${randomUUID()}`, payload: { domainId, refresh } });
const gone = () => new DomainError("not_found", "Domain tidak ditemukan.");
const limited = async (s: SellerScope, what: keyof typeof RL_DOMAIN) => {
  const { count, retryAfterSec } = await hit(s.exec, `domain-${what}:store:${s.storeId}`, RL_DOMAIN[what]);
  if (count > RL_DOMAIN[what].limit) throw new DomainError("rate_limited", what === "check" ? `Terlalu sering dicek. Coba lagi dalam ${retryAfterSec} detik.` : "Terlalu banyak domain ditambahkan hari ini. Coba lagi besok.");
};

export async function addDomain(scope: SellerScope, input: unknown): Promise<{ id: number; host: string }> {
  requireCap(scope, "domains.manage");
  if (customDomainMode() === "off") throw new DomainError("domains_off", "Domain sendiri belum tersedia.");
  const host = parseCustomHost(input);
  await limited(scope, "add"); // outside the transaction: a refused claim still counts, so nobody can ask host by host which ones are taken
  return inStore(scope, async (s) => {
    await s.exec.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`store_domain:${s.storeId}`}, 0))`);
    const mine = await s.exec.select({ host: storeDomain.host }).from(storeDomain).where(and(eq(storeDomain.storeId, s.storeId), live));
    if (mine.some((d) => d.host === host)) throw new DomainError("domain_exists", "Domain ini sudah ada di daftar tokomu.");
    if (mine.length >= STORE_DOMAIN_LIMIT) throw new DomainError("domain_limit", `Paling banyak ${STORE_DOMAIN_LIMIT} domain per toko.`);
    // By hand: this role may write these three columns only, and the query builder names every column.
    const [made] = (await s.exec.execute(sql`insert into store_domain (store_id, host, created_by) values (${s.storeId}, ${host}, ${s.userId}) on conflict (host) where status <> 'removed' do nothing returning id`)) as unknown as { id: string }[];
    if (!made) throw new DomainError("domain_taken", "Domain ini sudah dipakai toko lain.");
    await audit(s, `domain.add:${host}`);
    await queueSync(s, Number(made.id));
    return { id: Number(made.id), host };
  });
}

/** Asks the worker to look now and waits a moment for its answer. False: the answer is still on its way. */
export async function checkDomain(scope: SellerScope, id: number, waitMs = 4_000): Promise<boolean> {
  requireCap(scope, "domains.manage");
  const read = () => inStore(scope, async ({ exec, storeId }) => (await exec.select({ checkedAt: storeDomain.checkedAt }).from(storeDomain).where(and(eq(storeDomain.id, id), eq(storeDomain.storeId, storeId), live, isNull(storeDomain.removalRequestedAt))))[0]);
  const before = await read();
  if (!before) throw gone();
  await limited(scope, "check");
  await inStore(scope, (s) => queueSync(s, id, true));
  for (const end = Date.now() + waitMs; Date.now() < end; ) {
    await new Promise((done) => setTimeout(done, 400));
    if ((await read())?.checkedAt?.getTime() !== before.checkedAt?.getTime()) {
      forgetCustomHosts();
      return true;
    }
  }
  return false;
}

/** The address every store link uses from now on: one of the served domains, or null for `<slug>.<store root>`. */
export async function setPrimaryDomain(scope: SellerScope, id: number | null): Promise<void> {
  requireCap(scope, "domains.manage");
  await inStore(scope, async (s) => {
    await s.exec.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`store_domain:${s.storeId}`}, 0))`);
    await s.exec.update(storeDomain).set({ isPrimary: false }).where(and(eq(storeDomain.storeId, s.storeId), storeDomain.isPrimary));
    if (id !== null) {
      const [chosen] = await s.exec
        .update(storeDomain)
        .set({ isPrimary: true })
        .where(and(eq(storeDomain.id, id), eq(storeDomain.storeId, s.storeId), eq(storeDomain.status, "active"), isNull(storeDomain.removalRequestedAt)))
        .returning({ host: storeDomain.host });
      if (!chosen) throw new DomainError("domain_not_active", "Domain ini belum aktif.");
    }
    const which = id === null ? "default" : String(id);
    await audit(s, `domain.primary:${which}`);
  });
  forgetCustomHosts();
}

/** The domain is not served from the moment this commits; the provider's record and the claim itself go with the queued job. */
export async function removeDomain(scope: SellerScope, id: number): Promise<void> {
  requireCap(scope, "domains.manage");
  await inStore(scope, async (s) => {
    const [row] = await s.exec
      .update(storeDomain)
      .set({ removalRequestedAt: sql`now()`, isPrimary: false })
      .where(and(eq(storeDomain.id, id), eq(storeDomain.storeId, s.storeId), live, isNull(storeDomain.removalRequestedAt)))
      .returning({ host: storeDomain.host });
    if (!row) throw gone();
    await audit(s, `domain.remove:${row.host}`);
    await queueSync(s, id);
  });
  forgetCustomHosts();
}

/** What ends a served domain: the provider no longer serves the host or has no certificate for it. A renewal under way ends nothing. */
const HOST_SERVED = ["active", "active_redeploying"];
const CERTIFICATE_GONE = ["expired", "deleted", "inactive", "deactivating", "pending_deletion", "pending_cleanup"];
const SYNC_LEASE_SEC = 60;
/** What must be left of the lease to remove a host: more than one request to the provider may take (10 s). */
const REMOVE_LEASE_LEFT_SEC = 15;

/**
 * One conversation with the provider about one claim (`domain.sync`, `domain.sweep`). No transaction is open while the provider is asked: a lease on the row
 * keeps a second worker away, and the answer is written only if the seller did not ask for removal meanwhile. Safe to repeat at any point.
 */
export async function syncDomain(db: Db, provider: DomainProvider, id: number, opts: { refresh?: boolean } = {}): Promise<void> {
  const mine = eq(storeDomain.id, id);
  const [d] = await db
    .update(storeDomain)
    .set({ syncUntil: sql`now() + make_interval(secs => ${SYNC_LEASE_SEC})` })
    .where(and(mine, live, or(isNull(storeDomain.syncUntil), sql`${storeDomain.syncUntil} < now()`)))
    .returning();
  if (!d) {
    const [row] = await db.select({ status: storeDomain.status }).from(storeDomain).where(mine);
    if (row && row.status !== "removed") throw new Error("domain is being checked by another worker");
    return;
  }
  const done = { syncUntil: null, checkedAt: sql`now()` };
  // Every write below is ours only while the lease is: after a stall another worker may have finished this claim, and the host may be another store's. (A Date has no microseconds.)
  const held = and(mine, live, sql`date_trunc('milliseconds', ${storeDomain.syncUntil}) = ${d.syncUntil!.toISOString()}::timestamptz`);
  try {
    if (d.removalRequestedAt) {
      // The record the provider holds now: the reference kept here is an old one when removal was asked for while a new record was being made.
      const ref = (await provider.find(d.host))?.ref ?? d.providerRef;
      if ((await db.select({ id: storeDomain.id }).from(storeDomain).where(and(held, sql`${storeDomain.syncUntil} > now() + make_interval(secs => ${REMOVE_LEASE_LEFT_SEC})`))).length === 0) throw new Error("domain lease was lost");
      if (ref) await provider.remove(ref);
      await db.update(storeDomain).set({ ...done, status: "removed", removedAt: sql`now()` }).where(held);
      return;
    }
    // `addDomain` refuses these; a row written past it must not make the provider serve a host of ours.
    if (!customHostCandidate(d.host)) throw new DomainProviderError("rejected", "platform_host");
    const known = d.providerRef ? await (opts.refresh ? provider.refresh(d.providerRef) : provider.get(d.providerRef)) : null;
    const seen = known ?? (await provider.find(d.host)) ?? (await provider.create(d.host).catch((err: unknown): DomainObservation => {
      // The provider just said twice that it does not have this host: a served one is gone, also when it cannot be made again now.
      if (d.status !== "active" || !(err instanceof DomainProviderError)) throw err;
      return { ref: d.providerRef!, host: d.host, hostnameState: "deleted", certificateState: "deleted", reason: err.kind === "rejected" ? "rejected" : null };
    }));
    if (seen.host !== d.host) throw new DomainProviderError("unavailable", "other_host");
    const ready = seen.hostnameState === "active" && seen.certificateState === "active";
    const proved = !d.proofToken || d.provedAt !== null || (ready && (await provider.proofs(d.host)).includes(d.proofToken));
    const serve = d.status === "active" ? HOST_SERVED.includes(seen.hostnameState) && !CERTIFICATE_GONE.includes(seen.certificateState) : ready && proved;
    const turned = serve !== (d.status === "active");
    await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(storeDomain)
        .set({
          ...done,
          providerRef: seen.ref,
          hostnameState: seen.hostnameState,
          certificateState: seen.certificateState,
          failureReason: serve ? null : ready ? "proof" : (seen.reason ?? (seen.hostnameState === "active" ? "certificate" : "dns")),
          ...(d.proofToken && proved && !d.provedAt && { provedAt: sql`now()` }),
          ...(turned && serve && { status: "active" as const, activatedAt: sql`now()` }),
          ...(turned && !serve && { status: "pending" as const, isPrimary: false, pendingSince: sql`now()` }),
        })
        .where(and(held, isNull(storeDomain.removalRequestedAt)))
        .returning({ id: storeDomain.id });
      const to = serve ? "active" : "lost";
      if (saved && turned) await tx.insert(auditLog).values({ actorUserId: DOMAIN_ACTOR, storeId: d.storeId, action: `domain.${to}:${d.host}` });
      if (!saved) await tx.update(storeDomain).set({ syncUntil: null }).where(held); // removal was asked meanwhile: its own job goes on from here
    });
  } catch (err) {
    // An unreachable provider says nothing about the domain: it stays what it was. A refusal of this host is an answer.
    const refused = err instanceof DomainProviderError && err.kind === "rejected";
    // `sync_until` in the past frees the lease and marks the attempt, so the sweep asks for the other hosts before this one.
    await db.update(storeDomain).set(refused ? { ...done, ...(d.status === "pending" && { failureReason: "rejected" }) } : { syncUntil: sql`now()` }).where(held);
    if (!refused || d.removalRequestedAt) throw err;
  } finally {
    forgetCustomHosts();
  }
}

/** Every minute: claims that waited too long are given back, and the domains whose last look is oldest are looked at again. */
export async function sweepDomains(db: Db, provider: DomainProvider): Promise<number> {
  const expired = await db
    .update(storeDomain)
    .set({ removalRequestedAt: sql`now()` })
    .where(and(eq(storeDomain.status, "pending"), isNull(storeDomain.removalRequestedAt), sql`${storeDomain.pendingSince} < now() - make_interval(days => ${DOMAIN_CLAIM_DAYS})`))
    .returning({ storeId: storeDomain.storeId, host: storeDomain.host });
  if (expired.length) await db.insert(auditLog).values(expired.map((d) => ({ actorUserId: DOMAIN_ACTOR, storeId: d.storeId, action: `domain.expire:${d.host}` })));
  const due = await db
    .select({ id: storeDomain.id })
    .from(storeDomain)
    .where(and(live, or(isNull(storeDomain.syncUntil), sql`${storeDomain.syncUntil} < now()`), sql`coalesce(${storeDomain.checkedAt}, '-infinity') < now() - case when ${storeDomain.status} = 'active' and ${storeDomain.removalRequestedAt} is null then interval '1 hour' else interval '5 minutes' end`))
    .orderBy(sql`greatest(${storeDomain.checkedAt}, ${storeDomain.syncUntil}) asc nulls first`, asc(storeDomain.id))
    .limit(DOMAIN_SWEEP_BATCH);
  let failed: unknown;
  for (const { id } of due) {
    try {
      await syncDomain(db, provider, id);
    } catch (err) {
      if (!(err instanceof DomainProviderError)) failed = err;
      else {
        // Not a failed job: the next minute asks again, and retries of every minute's job would queue behind a slow provider in front of paid orders.
        console.error(JSON.stringify({ level: "error", event: "domain.sweep", domainId: id, message: err.message }));
        if (err.kind === "unavailable") break; // the rest would fail the same way
      }
    }
  }
  if (failed) throw failed;
  return due.length;
}

export type ConsoleDomain = { id: number; host: string; storeId: number; storeName: string; state: DomainState; primary: boolean; reason: string | null; hostnameState: string | null; certificateState: string | null; checkedAt: Date | null; createdAt: Date };
export const DOMAIN_PAGE = 25;
/** SA-19: every live claim of every store, the ones that need a look first. Reads only; the provider's reference stays out. */
export async function consoleDomains(op: OperatorScope, opts: { q?: string; page?: number } = {}): Promise<{ on: boolean; rows: ConsoleDomain[]; total: number }> {
  await requirePlatformCap(op, "tenants.manage");
  const text = searchText(opts.q ?? "");
  const rows = await op.exec
    .select({ d: storeDomain, storeName: store.name, total: sql<number>`(count(*) over ())::int` })
    .from(storeDomain)
    .innerJoin(store, eq(store.id, storeDomain.storeId))
    .where(and(live, text ? or(ilike(storeDomain.host, containing(text)), ilike(store.name, containing(text)), ilike(store.slug, containing(text))) : undefined))
    .orderBy(sql`${storeDomain.status} = 'active'`, desc(storeDomain.id))
    .limit(DOMAIN_PAGE)
    .offset(((opts.page ?? 1) - 1) * DOMAIN_PAGE);
  return {
    on: customDomainMode() !== "off",
    rows: rows.map(({ d, storeName }) => ({ id: d.id, host: d.host, storeId: d.storeId, storeName, state: stateOf(d), primary: d.isPrimary, reason: d.failureReason, hostnameState: d.hostnameState, certificateState: d.certificateState, checkedAt: d.checkedAt, createdAt: d.createdAt })),
    total: rows[0]?.total ?? 0,
  };
}
