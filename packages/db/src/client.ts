import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";
import {
  assertExpectedDatabaseIdentity,
  DatabaseIdentityError,
  findDatabaseIdentityError,
  guardPoolClient,
  queryDatabaseIdentity,
  type DatabaseIdentity,
  type ExpectedPoolRole,
  type PoolIdentityGuard,
} from "./platform/db-identity.ts";

export { assertExpectedDatabaseIdentity, DatabaseIdentityError, findDatabaseIdentityError, queryDatabaseIdentity, type DatabaseIdentity, type ExpectedPoolRole };

export interface CreateDbOptions {
  /** When set, the pool proves its PostgreSQL role and flags once before running any query (SEC-25, T-76). */
  expectedRole?: ExpectedPoolRole;
  /** Database name instead of the URL's path. A `database` query parameter in the URL still wins, so a caller that needs certainty refuses one and checks `current_database()`. */
  database?: string;
  /** Every connection starts with `default_transaction_read_only` on (a startup parameter; a URL parameter of the same name wins, so check it after connecting). */
  readOnly?: boolean;
}

interface GlobalDbState {
  guards: WeakMap<object, PoolIdentityGuard>;
  shared?: Db;
  platform?: Db;
}

const GLOBAL_DB_STATE = Symbol.for("bukalaris.db.state");
const globalState: GlobalDbState = ((globalThis as Record<symbol, GlobalDbState | undefined>)[GLOBAL_DB_STATE] ??= {
  guards: new WeakMap<object, PoolIdentityGuard>(),
});

export function createDb(url: string | undefined, name = "DATABASE_URL", opts?: CreateDbOptions) {
  if (!url) throw new Error(`${name} is not set`);
  const raw = postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    onnotice: () => {},
    ...(opts?.database && { database: opts.database }),
    ...(opts?.readOnly && { connection: { default_transaction_read_only: true } }),
  });
  const guard = opts?.expectedRole ? guardPoolClient(raw, opts.expectedRole, name) : undefined;
  const client = guard ? guard.guardedClient : raw;
  const instance = Object.assign(drizzle(client, { schema }), { $client: client });
  if (guard) globalState.guards.set(instance, guard);
  return instance;
}

export type Db = ReturnType<typeof createDb>;
/** A Db or an open transaction; every service accepts either. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

/** Prove a guarded pool's PostgreSQL role identity now (idempotent once verified). */
export async function verifyDbIdentity(instance: Db): Promise<void> {
  const guard = globalState.guards.get(instance);
  if (!guard) throw new Error("verifyDbIdentity called on a pool without an expectedRole");
  await guard.verify();
}

/** True iff the guarded pool has completed its role identity proof. */
export function isDbIdentityVerified(instance: Db): boolean {
  return globalState.guards.get(instance)?.isVerified() ?? false;
}

/**
 * Request pool of the web app: role `bukalaris_app` (NOBYPASSRLS). Store-owned tables are
 * only readable inside a store context (tenant.ts), so a forgotten predicate yields nothing.
 * Lazy so `next build` needs no database; shared via globalThis so Turbopack instrumentation
 * and route chunks reuse one pool and one verification state.
 */
export function db(): Db {
  return (globalState.shared ??= createDb(process.env.DATABASE_URL, "DATABASE_URL", { expectedRole: "bukalaris_app" }));
}

/**
 * Privileged pool: role `bukalaris_platform` (BYPASSRLS). Only for OperatorScope (Super
 * Admin), the worker/cleanup processes and the cross-store resolvers inside this package
 * (ADR-0005 §4). Storefront, checkout and seller code never import it (rls.test.ts guards
 * the apps/web import boundary).
 */
export function platformDb(): Db {
  return (globalState.platform ??= createDb(process.env.PLATFORM_DATABASE_URL, "PLATFORM_DATABASE_URL", { expectedRole: "bukalaris_platform" }));
}

/**
 * Prove both web-process pools (`DATABASE_URL` = bukalaris_app, `PLATFORM_DATABASE_URL` = bukalaris_platform).
 * Rejects immediately if either pool fails with a `DatabaseIdentityError` (so a hung/slow sibling pool
 * cannot mask a misconfigured role behind a timeout), while still waiting for both pools on non-identity
 * errors so a fast transient error on one pool cannot hide a role violation on the other.
 */
export function verifyWebDatabaseIdentities(): Promise<void> {
  const tasks = [
    (async () => verifyDbIdentity(db()))(),
    (async () => verifyDbIdentity(platformDb()))(),
  ];
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let remaining = tasks.length;
    let firstOtherError: unknown = null;
    let hasOtherError = false;

    for (const task of tasks) {
      task.then(
        () => {
          remaining--;
          if (!settled && remaining === 0) {
            settled = true;
            if (hasOtherError) reject(firstOtherError);
            else resolve();
          }
        },
        (err) => {
          const idErr = findDatabaseIdentityError(err);
          if (idErr) {
            if (!settled) {
              settled = true;
              reject(idErr);
            }
            return;
          }
          if (!hasOtherError) {
            hasOtherError = true;
            firstOtherError = err;
          }
          remaining--;
          if (!settled && remaining === 0) {
            settled = true;
            reject(firstOtherError);
          }
        },
      );
    }
  });
}

/** True iff both web pools exist and have passed the SEC-25 identity proof in this process. */
export function isWebDatabaseIdentityVerified(): boolean {
  return Boolean(globalState.shared && globalState.platform && isDbIdentityVerified(globalState.shared) && isDbIdentityVerified(globalState.platform));
}
