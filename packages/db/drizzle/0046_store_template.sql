-- ===== Storefront theme (`etalase` | `butik`) on the store; `store.theme` stays the layout (`responsive` | `mobile`).
-- Constant default on a new NOT NULL column rewrites nothing in PostgreSQL 17; the check constraint reads `store` once.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "template" text DEFAULT 'etalase' NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_template_chk" CHECK ("store"."template" in ('etalase', 'butik'));--> statement-breakpoint
-- ===== Column UPDATE grant for `bukalaris_app`, matching T-81's allowlist (0017) and T-136 (0041):
-- the app role may update presentation settings only, never store identity or lifecycle.
GRANT UPDATE ("template") ON TABLE "public"."store" TO bukalaris_app;
