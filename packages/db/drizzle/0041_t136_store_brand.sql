-- ===== T-136 (UI-1, D-69): the seller's brand tokens on the store: an accent from the landing pages' curated palette (`ink`, the
-- neutral look every store has today, is the default) and a logo rendered at upload like a product image (D-54). The new columns
-- have constant defaults or are null, so adding them rewrites nothing; the two checks read the store table once.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "accent" text DEFAULT 'ink' NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "logo_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "logo_width" integer;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "logo_height" integer;--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_accent_chk" CHECK ("store"."accent" in ('ink', 'teal', 'emerald', 'amber', 'rose', 'indigo'));--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_logo_chk" CHECK ("store"."logo_version" >= 0 and ("store"."logo_width" is null) = ("store"."logo_height" is null) and ("store"."logo_width" is null or ("store"."logo_version" > 0 and "store"."logo_width" between 1 and 10000 and "store"."logo_height" between 1 and 10000)));;--> statement-breakpoint
-- ===== T-136: the seller's settings save writes the accent, and the logo upload and removal write the logo columns, as the app role.
-- Column grants, like T-81's allowlist (0017): the app role still may not write the store's identity or lifecycle.
GRANT UPDATE ("accent", "logo_version", "logo_width", "logo_height") ON TABLE "public"."store" TO bukalaris_app;
