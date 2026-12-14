-- ===== T-59c (2026-12-15): close the two app-role paths that rested on a transaction setting any app-role SQL can choose (ADR-0005 amendment,
-- "Limit of the GUC contexts"). Neither path has a caller: store-less audit rows are written by the platform login (lib/auth.ts, lib/context.ts), and
-- no app-pool code reads buyer identifiers (the buyer portal, T-58, is not built; it will read its own identifiers through a session-bound function).
-- ALTER POLICY takes an exclusive lock on audit_log, which every audited write inserts into: fail fast instead of queueing them behind a long transaction.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
-- 1. audit_log: the app role may insert only rows of its own store; the `app.audit_writer` branch and its function go.
ALTER POLICY tenant_isolation ON "audit_log" USING ("store_id" = app_store_id()) WITH CHECK ("store_id" = app_store_id());--> statement-breakpoint
DROP FUNCTION IF EXISTS app_audit_writer();--> statement-breakpoint
-- 2. buyer_identifier (canonical phone and e-mail of every buyer): no app privilege at all. With SELECT, an injected statement could set
-- `app.buyer_id` to each id in turn and read the whole directory. The own-buyer policy stays for the future function path.
REVOKE ALL ON "buyer_identifier" FROM bukalaris_app;
