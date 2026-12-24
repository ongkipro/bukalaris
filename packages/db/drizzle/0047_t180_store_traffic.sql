SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "product_traffic_daily" (
	"store_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"cart_adds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_traffic_daily_store_id_day_product_id_pk" PRIMARY KEY("store_id","day","product_id"),
	CONSTRAINT "product_traffic_daily_count_chk" CHECK ("product_traffic_daily"."views" >= 0 and "product_traffic_daily"."cart_adds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_traffic_daily" (
	"store_id" bigint NOT NULL,
	"day" date NOT NULL,
	"source" text NOT NULL,
	"device" text NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	"product_visits" integer DEFAULT 0 NOT NULL,
	"cart_visits" integer DEFAULT 0 NOT NULL,
	"checkout_visits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "store_traffic_daily_store_id_day_source_device_pk" PRIMARY KEY("store_id","day","source","device"),
	CONSTRAINT "store_traffic_daily_enum_chk" CHECK ("store_traffic_daily"."source" in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other') and "store_traffic_daily"."device" in ('phone', 'tablet', 'desktop')),
	CONSTRAINT "store_traffic_daily_count_chk" CHECK ("store_traffic_daily"."visits" >= 0 and "store_traffic_daily"."product_visits" >= 0 and "store_traffic_daily"."cart_visits" >= 0 and "store_traffic_daily"."checkout_visits" >= 0)
);
--> statement-breakpoint
ALTER TABLE "cart" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "order" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "product_traffic_daily" ADD CONSTRAINT "product_traffic_daily_product_fk" FOREIGN KEY ("store_id","product_id") REFERENCES "public"."product"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_traffic_daily" ADD CONSTRAINT "store_traffic_daily_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart" ADD CONSTRAINT "cart_source_chk" CHECK ("cart"."source" in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other')) NOT VALID;--> statement-breakpoint
ALTER TABLE "cart" VALIDATE CONSTRAINT "cart_source_chk";--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_source_chk" CHECK ("order"."source" in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other')) NOT VALID;--> statement-breakpoint
ALTER TABLE "order" VALIDATE CONSTRAINT "order_source_chk";--> statement-breakpoint

-- ===== T-180 (D-96): the store's own visit counters under the store policy. Daily totals without a visitor; the app role adds and counts up, nobody
-- deletes a row, the platform pool has no access. The two nullable "source" columns stay null for carts and orders made before this migration.
ALTER TABLE public.store_traffic_daily ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_traffic_daily FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_traffic_daily USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.store_traffic_daily TO bukalaris_app;--> statement-breakpoint
ALTER TABLE public.product_traffic_daily ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.product_traffic_daily FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.product_traffic_daily USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.product_traffic_daily TO bukalaris_app;
