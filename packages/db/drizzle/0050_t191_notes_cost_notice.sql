CREATE TABLE "order_line_cost" (
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"unit_cost_idr" bigint NOT NULL,
	CONSTRAINT "order_line_cost_order_id_variant_id_pk" PRIMARY KEY("order_id","variant_id"),
	CONSTRAINT "order_line_cost_idr_chk" CHECK ("order_line_cost"."unit_cost_idr" between 0 and 1000000000000)
);
--> statement-breakpoint
CREATE TABLE "order_note" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_note_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"author_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_note_subject_chk" CHECK ("order_note"."subject" in ('order', 'customer')),
	CONSTRAINT "order_note_body_chk" CHECK (length(btrim("order_note"."body")) >= 1 and char_length("order_note"."body") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "variant_cost" (
	"store_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"cost_idr" bigint NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "variant_cost_store_id_variant_id_pk" PRIMARY KEY("store_id","variant_id"),
	CONSTRAINT "variant_cost_idr_chk" CHECK ("variant_cost"."cost_idr" between 0 and 1000000000000)
);
--> statement-breakpoint
CREATE TABLE "platform_notice" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "platform_notice_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"title" text NOT NULL,
	"body" text NOT NULL,
	"tone" text DEFAULT 'info' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_notice_text_chk" CHECK (char_length(btrim("platform_notice"."title")) between 3 and 80 and char_length(btrim("platform_notice"."body")) between 3 and 500),
	CONSTRAINT "platform_notice_tone_chk" CHECK ("platform_notice"."tone" in ('info', 'warning')),
	CONSTRAINT "platform_notice_period_chk" CHECK ("platform_notice"."ends_at" > "platform_notice"."starts_at"),
	CONSTRAINT "platform_notice_ended_chk" CHECK (("platform_notice"."ended_at" is null) = ("platform_notice"."ended_by" is null))
);
--> statement-breakpoint
ALTER TABLE "order_line_cost" ADD CONSTRAINT "order_line_cost_line_fk" FOREIGN KEY ("order_id","variant_id") REFERENCES "public"."order_line"("order_id","variant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_line_cost" ADD CONSTRAINT "order_line_cost_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_note" ADD CONSTRAINT "order_note_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_cost" ADD CONSTRAINT "variant_cost_variant_fk" FOREIGN KEY ("store_id","variant_id") REFERENCES "public"."variant"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_line_cost_store_idx" ON "order_line_cost" USING btree ("store_id","order_id");--> statement-breakpoint
CREATE INDEX "order_note_order_idx" ON "order_note" USING btree ("store_id","order_id","id");--> statement-breakpoint
CREATE INDEX "platform_notice_running_idx" ON "platform_notice" USING btree ("ends_at");--> statement-breakpoint

-- ===== T-191 (D-107): notes, cost price, notice. Three store tables under the store policy, and one table every seller reads.
-- order_note is buyer data: a note goes with the order it hangs on (scrubOrders), which the retention job also runs on the platform pool, hence its DELETE.
ALTER TABLE public.order_note ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_note FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_note USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.variant_cost ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.variant_cost FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.variant_cost USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.order_line_cost ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_line_cost FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_line_cost USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.platform_notice FROM bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.order_note TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, DELETE ON public.order_note TO bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variant_cost TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.order_line_cost TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.platform_notice TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.platform_notice TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (ended_at, ended_by) ON public.platform_notice TO bukalaris_platform;--> statement-breakpoint

-- The cost of a unit is frozen with the sale, whichever way the order is made. The calling role never writes order_line_cost itself; under FORCE ROW LEVEL
-- SECURITY the function sees and writes only the store of the transaction, so a line written outside a store context simply gets no cost.
CREATE FUNCTION public.order_line_cost_copy() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.order_line_cost (store_id, order_id, variant_id, unit_cost_idr)
  SELECT NEW.store_id, NEW.order_id, NEW.variant_id, c.cost_idr FROM public.variant_cost c WHERE c.store_id = NEW.store_id AND c.variant_id = NEW.variant_id;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_line_cost_copy() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_line_cost_copy AFTER INSERT ON public.order_line FOR EACH ROW EXECUTE FUNCTION public.order_line_cost_copy();
