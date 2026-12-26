SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "landing_traffic_daily" (
	"store_id" bigint NOT NULL,
	"landing_page_id" bigint NOT NULL,
	"day" date NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "landing_traffic_daily_store_id_day_landing_page_id_pk" PRIMARY KEY("store_id","day","landing_page_id"),
	CONSTRAINT "landing_traffic_daily_count_chk" CHECK ("landing_traffic_daily"."visits" >= 0)
);
--> statement-breakpoint
ALTER TABLE "cart" ADD COLUMN "landing_page_id" bigint;--> statement-breakpoint
ALTER TABLE "order" ADD COLUMN "landing_page_id" bigint;--> statement-breakpoint
ALTER TABLE "landing_traffic_daily" ADD CONSTRAINT "landing_traffic_daily_page_fk" FOREIGN KEY ("store_id","landing_page_id") REFERENCES "public"."landing_page"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart" ADD CONSTRAINT "cart_landing_page_fk" FOREIGN KEY ("store_id","landing_page_id") REFERENCES "public"."landing_page"("store_id","id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "cart" VALIDATE CONSTRAINT "cart_landing_page_fk";--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_landing_page_fk" FOREIGN KEY ("store_id","landing_page_id") REFERENCES "public"."landing_page"("store_id","id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "order" VALIDATE CONSTRAINT "order_landing_page_fk";--> statement-breakpoint

-- ===== T-204 S-09 (amends D-96): results per landing page. Daily visits of a page without a visitor, under the store policy; the app role adds and counts up,
-- nobody deletes a row, the platform pool has no access. The two nullable "landing_page_id" columns stay null for carts and orders made before this migration.
-- An existing cart learns its landing page when the buyer orders from one: the app role may update that column of a cart and no other.
ALTER TABLE public.landing_traffic_daily ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.landing_traffic_daily FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.landing_traffic_daily USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.landing_traffic_daily TO bukalaris_app;--> statement-breakpoint
GRANT UPDATE (landing_page_id) ON public.cart TO bukalaris_app;
