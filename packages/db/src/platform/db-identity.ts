import type postgres from "postgres";
import { ROLES } from "./isolation-registry.ts";

// Runtime database role identity proof (SEC-25, ADR-0005, T-76).
// Prevents a pool labelled for a narrow role from silently running as superuser,
// bukalaris_owner, or a BYPASSRLS role — including when a privileged login uses
// SET ROLE / startup options to masquerade as a narrow current_user.

export type ExpectedPoolRole = "bukalaris_app" | "bukalaris_platform";

export interface DatabaseIdentity {
  role: string;
  sessionRole: string;
  isSuperuser: boolean;
  hasBypassRls: boolean;
}

const IDENTITY_ERROR_BRAND = Symbol.for("bukalaris.db.DatabaseIdentityError");

export class DatabaseIdentityError extends Error {
  readonly [IDENTITY_ERROR_BRAND] = true;
  readonly envVar: string;
  readonly expectedRole: ExpectedPoolRole;
  readonly actualRole: string;
  readonly sessionRole: string;
  readonly isSuperuser: boolean;
  readonly hasBypassRls: boolean;

  constructor(
    message: string,
    info: { envVar: string; expectedRole: ExpectedPoolRole; actualRole: string; sessionRole?: string; isSuperuser: boolean; hasBypassRls: boolean },
  ) {
    super(message);
    this.name = "DatabaseIdentityError";
    this.envVar = info.envVar;
    this.expectedRole = info.expectedRole;
    this.actualRole = info.actualRole;
    this.sessionRole = info.sessionRole ?? info.actualRole;
    this.isSuperuser = info.isSuperuser;
    this.hasBypassRls = info.hasBypassRls;
  }
}

function isDatabaseIdentityError(value: unknown): value is DatabaseIdentityError {
  return (
    value instanceof DatabaseIdentityError ||
    (value instanceof Error && (value as unknown as Record<symbol, unknown>)[IDENTITY_ERROR_BRAND] === true)
  );
}

/** Unwrap a DatabaseIdentityError across Turbopack chunks and DrizzleQueryError.cause chains. */
export function findDatabaseIdentityError(err: unknown): DatabaseIdentityError | null {
  let cur: unknown = err;
  for (let depth = 0; depth < 6 && cur != null; depth++) {
    if (isDatabaseIdentityError(cur)) return cur;
    if (typeof cur === "object" && "cause" in cur) cur = (cur as { cause?: unknown }).cause;
    else break;
  }
  return null;
}

/**
 * Pure identity policy check against `ROLES` in isolation-registry.ts.
 * Error messages always name `envVar` and never include a connection URL or credential.
 */
export function assertExpectedDatabaseIdentity(identity: DatabaseIdentity, expectedRole: ExpectedPoolRole, envVar: string): void {
  const expectedBypassRls = ROLES[expectedRole].bypassrls;
  const info = {
    envVar,
    expectedRole,
    actualRole: identity.role,
    sessionRole: identity.sessionRole,
    isSuperuser: identity.isSuperuser,
    hasBypassRls: identity.hasBypassRls,
  };

  if (identity.sessionRole !== identity.role) {
    throw new DatabaseIdentityError(
      `${envVar} database identity proof failed: session_user "${identity.sessionRole}" differs from current_user "${identity.role}" (expected "${expectedRole}")`,
      info,
    );
  }
  if (identity.isSuperuser) {
    throw new DatabaseIdentityError(
      `${envVar} database identity proof failed: refusing superuser role "${identity.role}" (expected "${expectedRole}")`,
      info,
    );
  }
  if (!expectedBypassRls && identity.hasBypassRls) {
    throw new DatabaseIdentityError(
      `${envVar} database identity proof failed: refusing BYPASSRLS role "${identity.role}" (expected "${expectedRole}" with NOBYPASSRLS)`,
      info,
    );
  }
  if (identity.role !== expectedRole) {
    throw new DatabaseIdentityError(
      `${envVar} database identity proof failed: connected as role "${identity.role}", expected "${expectedRole}"`,
      info,
    );
  }
  if (expectedBypassRls && !identity.hasBypassRls) {
    throw new DatabaseIdentityError(
      `${envVar} database identity proof failed: role "${identity.role}" lacks expected BYPASSRLS attribute`,
      info,
    );
  }
}

interface IdentityRow {
  role: string;
  session_role: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
}

/**
 * Ask PostgreSQL for both `current_user` and `session_user` plus their privilege flags
 * (`pg_catalog.pg_roles` is readable by all roles). Checking `session_user` prevents
 * a privileged login from spoofing `current_user` via startup `options=-c role=...`.
 */
export async function queryDatabaseIdentity(
  client: postgres.Sql,
  expectedRole: ExpectedPoolRole = "bukalaris_app",
  envVar = "DATABASE_URL",
): Promise<DatabaseIdentity> {
  const rows = (await client.unsafe(
    "select current_user as role, session_user as session_role, (cur.rolsuper or ses.rolsuper) as rolsuper, (cur.rolbypassrls or ses.rolbypassrls) as rolbypassrls from pg_catalog.pg_roles cur join pg_catalog.pg_roles ses on ses.rolname = session_user where cur.rolname = current_user",
  )) as unknown as IdentityRow[];
  const row = rows[0];
  if (!row || typeof row.role !== "string" || typeof row.session_role !== "string") {
    throw new DatabaseIdentityError(`${envVar} database identity proof failed: pg_roles returned no row for current_user/session_user`, {
      envVar,
      expectedRole,
      actualRole: "unknown",
      sessionRole: "unknown",
      isSuperuser: false,
      hasBypassRls: false,
    });
  }
  return {
    role: row.role,
    sessionRole: row.session_role,
    isSuperuser: Boolean(row.rolsuper),
    hasBypassRls: Boolean(row.rolbypassrls),
  };
}

export interface PoolIdentityGuard {
  guardedClient: postgres.Sql;
  verify: () => Promise<void>;
  isVerified: () => boolean;
  fatalError: () => DatabaseIdentityError | null;
}

/**
 * Deferred PendingQuery-compatible wrapper used ONLY before the one-time proof completes.
 * Supports Drizzle's `.unsafe(q, p)` and `.unsafe(q, p).values()` without issuing the user query
 * until `verify()` succeeds. Once verified, calls go straight to `client` with zero wrapper overhead.
 */
function deferredQuery(run: (asValues: boolean) => Promise<unknown>) {
  let asValues = false;
  let promise: Promise<unknown> | undefined;
  const exec = () => (promise ??= run(asValues));
  const handle = {
    values() {
      asValues = true;
      return handle;
    },
    then(onFulfilled?: ((value: unknown) => unknown) | null, onRejected?: ((reason: unknown) => unknown) | null) {
      return exec().then(onFulfilled, onRejected);
    },
    catch(onRejected?: ((reason: unknown) => unknown) | null) {
      return exec().catch(onRejected);
    },
    finally(onFinally?: (() => void) | null) {
      return exec().finally(onFinally);
    },
  };
  return handle;
}

const GUARDED_ASYNC_METHODS = new Set<string | symbol>(["begin", "listen", "reserve", "notify", "largeObject", "subscribe"]);
const GUARDED_QUERY_METHODS = new Set<string | symbol>(["unsafe", "file"]);

/**
 * Wrap a postgres.js pool so its connected role is proven once before any query, transaction,
 * LISTEN/NOTIFY, file query, large-object call, or subscription runs. A wrong/over-privileged
 * role permanently locks and closes the pool; a transient connectivity failure keeps
 * `isVerified() === false` so readiness stays 503 and retries later.
 */
export function guardPoolClient(client: postgres.Sql, expectedRole: ExpectedPoolRole, envVar: string): PoolIdentityGuard {
  let verified = false;
  let inflight: Promise<void> | null = null;
  let fatal: DatabaseIdentityError | null = null;

  const verify = (): Promise<void> => {
    if (fatal) return Promise.reject(fatal);
    if (verified) return Promise.resolve();
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const identity = await queryDatabaseIdentity(client, expectedRole, envVar);
        assertExpectedDatabaseIdentity(identity, expectedRole, envVar);
        verified = true;
      } catch (err) {
        const idErr = findDatabaseIdentityError(err);
        if (idErr) {
          fatal = idErr;
          void client.end({ timeout: 1 }).catch(() => {});
          throw idErr;
        }
        throw err;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };

  const guardedClient = new Proxy(client, {
    apply(target, thisArg, argArray) {
      // Non-tagged helper calls (`sql("col")`, `sql({ a: 1 })`) synchronously build SQL fragments with no DB I/O. Keep this test at least as
      // broad as the driver's own: since postgres.js 3.4.11 a query needs an Array with a `raw` array, so anything with a `raw` array waits here.
      const isTaggedTemplate = Array.isArray((argArray[0] as { raw?: unknown } | undefined)?.raw);
      if (verified || !isTaggedTemplate) return Reflect.apply(target, thisArg, argArray);
      return deferredQuery(async (asValues) => {
        await verify();
        const q = Reflect.apply(target, thisArg, argArray) as postgres.PendingQuery<postgres.Row[]>;
        return asValues ? q.values() : q;
      });
    },
    get(target, prop) {
      if (GUARDED_QUERY_METHODS.has(prop)) {
        const fn = Reflect.get(target, prop, target) as (...args: unknown[]) => postgres.PendingQuery<postgres.Row[]>;
        return (...args: unknown[]) => {
          if (verified) return Reflect.apply(fn, target, args);
          return deferredQuery(async (asValues) => {
            await verify();
            const q = Reflect.apply(fn, target, args);
            return asValues ? q.values() : q;
          });
        };
      }
      if (GUARDED_ASYNC_METHODS.has(prop)) {
        const fn = Reflect.get(target, prop, target) as (...args: unknown[]) => Promise<unknown>;
        return (...args: unknown[]) => {
          if (verified) return Reflect.apply(fn, target, args);
          return verify().then(() => Reflect.apply(fn, target, args));
        };
      }
      return Reflect.get(target, prop, target);
    },
  });

  return {
    guardedClient,
    verify,
    isVerified: () => verified,
    fatalError: () => fatal,
  };
}
