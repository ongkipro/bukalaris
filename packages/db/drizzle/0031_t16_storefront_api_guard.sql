CREATE TABLE "storefront_idempotency" (
	"store_id" bigint NOT NULL,
	"channel_id" bigint NOT NULL,
	"operation" text NOT NULL,
	"key" text NOT NULL,
	"request_sha256" text NOT NULL,
	"status_code" integer,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storefront_idempotency_pk" PRIMARY KEY("store_id","channel_id","operation","key"),
	CONSTRAINT "storefront_idempotency_key_chk" CHECK (char_length("storefront_idempotency"."key") between 16 and 128)
);
--> statement-breakpoint
ALTER TABLE "storefront_idempotency" ADD CONSTRAINT "storefront_idempotency_channel_fk" FOREIGN KEY ("store_id","channel_id") REFERENCES "public"."storefront_channel"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "storefront_idempotency_created_idx" ON "storefront_idempotency" USING btree ("created_at");--> statement-breakpoint
-- ===== T-16/T-19 Storefront API replay records: a store table (`tenant`, isolation registry). The app role claims, replays and completes a key
-- inside the store context; the platform pool (cleanup) only reads and purges records past 24 hours.
ALTER TABLE public.storefront_idempotency ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.storefront_idempotency FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.storefront_idempotency USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.storefront_idempotency FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.storefront_idempotency TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, DELETE ON public.storefront_idempotency TO bukalaris_platform;
