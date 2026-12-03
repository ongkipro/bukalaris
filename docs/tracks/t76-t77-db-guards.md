# Track Report — T-76 (Runtime DB Identity Proof) & T-77 (Migration Journal + Provider Fixture Provenance)

Branch `task/t76-t77-db-guards` (PR #39). Scope: SEC-25 runtime database role identity proof at boot and first query (`T-76`), plus DEL-2 Drizzle migration journal guard and provider fixture provenance enforcement (`T-77`).

## What changed

### T-76 — Runtime database identity proof at boot (SEC-25, ADR-0005)
- `packages/db/src/platform/db-identity.ts`:
  - `queryDatabaseIdentity`: queries `pg_catalog.pg_roles` for both `current_user` and `session_user` (preventing startup `options=-c role=...` masquerading), OR-ing `rolsuper` and `rolbypassrls`.
  - `assertExpectedDatabaseIdentity`: enforces `ROLES` from `isolation-registry.ts` (`bukalaris_app`: non-superuser, `NOBYPASSRLS`; `bukalaris_platform`: non-superuser, intentional `BYPASSRLS` per ADR-0005, never `bukalaris_owner` or `bukalaris_app`), naming the env var (`DATABASE_URL` / `PLATFORM_DATABASE_URL`) and never including connection strings or passwords.
  - `guardPoolClient`: wraps `postgres.Sql` so `unsafe`, `file`, tagged templates, `begin`, `listen`, `reserve`, `notify`, `largeObject`, and `subscribe` all prove role identity once before executing. A role violation permanently locks and closes the pool; transient connectivity errors leave `isVerified() === false`.
  - `findDatabaseIdentityError`: unwraps `DrizzleQueryError.cause` chains and recognizes cross-chunk instances via `Symbol.for("bukalaris.db.DatabaseIdentityError")`.
- `packages/db/src/client.ts`:
  - Wires `expectedRole: "bukalaris_app"` onto `db()` and `expectedRole: "bukalaris_platform"` onto `platformDb()`, sharing singletons and guards via `globalThis[Symbol.for("bukalaris.db.state")]` across Turbopack chunks.
  - Adds `verifyDbIdentity`, `isDbIdentityVerified`, `verifyWebDatabaseIdentities` (fast-fails immediately on any `DatabaseIdentityError` while waiting on sibling transient errors), and `isWebDatabaseIdentityVerified`.
- `packages/db/src/worker.ts` & `packages/db/src/cleanup.ts`: prove `bukalaris_platform` before claiming jobs or running cleanup; exit code 1 with sanitized `db_identity_failed` log on role mismatch.
- `apps/web/src/instrumentation.ts` & `apps/web/src/lib/boot-proof.ts`: run bounded boot identity proof on Node startup and call `process.exit(1)` on `DatabaseIdentityError` (Next.js 16.4.5 standalone swallows throws from `register()`).
- `apps/web/src/app/api/ready/route.ts`: stays 503 until both web pools pass the identity proof and `select 1` succeeds.
- `apps/web/e2e/ops.spec.ts` & `apps/web/e2e/security-headers.spec.ts`: fixed standalone server spawn in `security-headers.spec.ts` (previously passed superuser `E2E_DATABASE_URL`) and `ops.spec.ts` (`PLATFORM_DATABASE_URL`); added standalone boot refusal E2E test with `E2E_OWNER_DATABASE_URL`.
- `scripts/verify-docker.sh`: asserts `/api/ready` returns `200` alongside `/api/health`.
- `docs/04-SYSTEM-ARCHITECTURE.md` (`HTTP-03`) & `docs/12-SECURITY-ARCHITECTURE.md` (`SEC-25`): updated to reflect implemented behavior and clarify `bukalaris_platform` `BYPASSRLS` alignment with ADR-0005.

### T-77 — Migration journal guard & provider fixture provenance (DEL-2)
- `scripts/check-migrations.mjs` & `scripts/check-migrations.test.mjs`: read-only guard validating `packages/db/drizzle/meta/_journal.json` (strictly increasing `when` with running-max tracking, 1:1 `.sql` mapping both ways, unique sequential `idx`, unique safe `tag`). Wired into `package.json` `"migrations:check"` and `"verify"` (therefore CI).
- `packages/db/test/fixtures/mengantar/*.json` & `packages/db/test/shipping.test.ts`: added explicit `_provenance` metadata (`kind: "captured"`, `capturedAt: "2026-10-06"`, `environment: "mengantar-production"`, sanitized `source` from `docs/tracks/shipping.md`) to all 5 Mengantar fixtures; stripped `_provenance` in `shipping.test.ts` fixture loader.
- `packages/db/test/t77-fixture-provenance.test.ts`: enforces `_provenance` (`captured` or `synthetic`) and scans for unredacted keys/quoted JSON secrets across `packages/db/test/fixtures/**`.
- `docs/15-DELIVERY-MIGRATIONS.md`: documented `pnpm migrations:check` enforcement.

## Mutation checks & broken-copy proofs

1. **T-76 mutation check:** Temporarily disabled the `!expectedBypassRls && identity.hasBypassRls` branch in `packages/db/src/platform/db-identity.ts` and ran `vitest run test/t76-db-identity.test.ts` -> **3 named tests failed** (`pure policy check...`, `refuses the owner URL...`, `refuses a BYPASSRLS scratch role...`). Restored -> all tests pass.
2. **T-77 migration guard broken copy:** Copied `packages/db/drizzle` to a temp dir, set `entries[1].when = entries[0].when - 10`, added `9999_orphan.sql`, ran `node scripts/check-migrations.mjs <tmp>` -> **exit 1** reporting both non-increasing `when` and orphan SQL file.
3. **T-77 fixture provenance broken copy:** Exercised inside `packages/db/test/t77-fixture-provenance.test.ts` against a disposable temp copy containing unmarked JSON, incomplete `captured` marker + unredacted URL key, quoted JSON `client_secret`, incomplete `synthetic` marker, and non-JSON file -> all 6 violations flagged.

## Independent R3 review

Conducted by an independent read-only reviewer subagent (`8a84b9dc`):
- Round 1 caught 6 Warnings + 6 Nits (`session_user` vs `current_user` SET ROLE spoofing, fast-fail `DatabaseIdentityError` masking under sibling timeout, unguarded `notify`/`file`/`largeObject`/`subscribe` methods, `unsafe` 2-arg overload + non-tagged `sql()` calls, JSON key-value secret regex quote gap, empty `pg_roles` missing `envVar`, Turbopack duplicate pool chunks). All 6 Warnings + 6 Nits fixed.
- Round 2 caught 1 cross-chunk `instanceof DatabaseIdentityError` issue introduced by `globalThis` pool sharing; fixed with `Symbol.for("bukalaris.db.DatabaseIdentityError")` brand + `apps/web/src/lib/boot-proof.ts` extraction eliminating the Turbopack Edge Runtime `process.exit` build warning.
