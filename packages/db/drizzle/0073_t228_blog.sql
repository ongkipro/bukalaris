-- T-228 (D-122): articles of the store blog are pages of their own kind, with a cover, a category and the day they first went live.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "store_menu_item" DROP CONSTRAINT "store_menu_item_target_chk";--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "kind" text DEFAULT 'page' NOT NULL;--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "cover_media_id" bigint;--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "page" ADD COLUMN "first_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_cover_fk" FOREIGN KEY ("store_id","cover_media_id") REFERENCES "public"."media"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_store_kind_idx" ON "page" USING btree ("store_id","kind","status","first_published_at");--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_kind_chk" CHECK ("page"."kind" in ('page', 'post'));--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_post_chk" CHECK ("page"."kind" = 'post' or ("page"."cover_media_id" is null and "page"."category" is null));--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_category_chk" CHECK (length(btrim("page"."category")) between 1 and 40);--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_target_chk" CHECK ("store_menu_item"."target" in ('home', 'products', 'promo', 'blog', 'collection', 'page', 'landing', 'url') and ("store_menu_item"."target" = 'collection') = ("store_menu_item"."collection_id" is not null) and ("store_menu_item"."target" = 'page') = ("store_menu_item"."page_id" is not null) and ("store_menu_item"."target" = 'landing') = ("store_menu_item"."landing_page_id" is not null) and ("store_menu_item"."target" = 'url') = ("store_menu_item"."url" is not null));--> statement-breakpoint
-- ===== T-228: the live pages of today went live no later than their last publish (bukalaris_owner has BYPASSRLS, as in 0035).
UPDATE "page" SET "first_published_at" = "published_at" WHERE "published_at" IS NOT NULL;
