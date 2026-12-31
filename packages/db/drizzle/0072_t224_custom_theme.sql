-- ===== T-224 (D-120): a place for a custom theme of one store. A nullable column without a default rewrites nothing; the checks read `store` once.
-- No UPDATE grant for `bukalaris_app` on `custom_template` (0017: column grants only): only the Owner console gives or takes a custom theme.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "store" DROP CONSTRAINT "store_template_chk";--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "custom_template" text;--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_custom_template_chk" CHECK ("store"."custom_template" in ('custom-a', 'custom-b'));--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_template_chk" CHECK ("store"."template" in ('etalase', 'minimalis', 'galeri') or "store"."template" is not distinct from "store"."custom_template");
