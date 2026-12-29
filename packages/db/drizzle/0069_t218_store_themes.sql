-- ===== T-218 (D-116): three storefront themes with settings. Butik became Minimalis; its stores move along before the new check reads them.
-- A constant default on a new NOT NULL column rewrites nothing in PostgreSQL 17; the checks read `store` once.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "store" DROP CONSTRAINT "store_template_chk";--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "theme_config" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_theme_config_chk" CHECK (jsonb_typeof("store"."theme_config") = 'object');--> statement-breakpoint
UPDATE "store" SET "template" = 'minimalis' WHERE "template" = 'butik';--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_template_chk" CHECK ("store"."template" in ('etalase', 'minimalis', 'galeri'));--> statement-breakpoint
-- ===== Column UPDATE grant for `bukalaris_app`, as for `template` (0046): the app role updates presentation settings only, never store identity or lifecycle.
GRANT UPDATE ("theme_config") ON TABLE "public"."store" TO bukalaris_app;
