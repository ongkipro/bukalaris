SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "published_title" text;--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "published_body" text;--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
-- ===== T-3 SC-07/SC-08 (D-48): backfill before the CHECK (bukalaris_owner has BYPASSRLS, so FORCE RLS on "page" does not hide rows).
-- A page that was published before this migration stays live with its current title and body.
UPDATE "page" SET "published_title" = "title", "published_body" = "body", "published_at" = "updated_at" WHERE "status" = 'published';--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_published_snapshot_chk" CHECK ("page"."status" <> 'published' or ("page"."published_title" is not null and "page"."published_body" is not null and "page"."published_at" is not null));