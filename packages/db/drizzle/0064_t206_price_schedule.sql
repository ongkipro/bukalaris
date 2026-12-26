CREATE TABLE "subscription_price_schedule" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "subscription_price_schedule_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"monthly_dpp_idr" bigint NOT NULL,
	"dpp_3m_idr" bigint NOT NULL,
	"dpp_6m_idr" bigint NOT NULL,
	"dpp_12m_idr" bigint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plan_id" bigint,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by" text,
	CONSTRAINT "subscription_price_schedule_terms_chk" CHECK ("subscription_price_schedule"."monthly_dpp_idr" > 0 and "subscription_price_schedule"."dpp_3m_idr" > 0 and "subscription_price_schedule"."dpp_6m_idr" > 0 and "subscription_price_schedule"."dpp_12m_idr" > 0 and "subscription_price_schedule"."dpp_3m_idr" <= 3 * "subscription_price_schedule"."monthly_dpp_idr" and "subscription_price_schedule"."dpp_6m_idr" <= 2 * "subscription_price_schedule"."dpp_3m_idr" and "subscription_price_schedule"."dpp_12m_idr" <= 2 * "subscription_price_schedule"."dpp_6m_idr"),
	CONSTRAINT "subscription_price_schedule_end_chk" CHECK (("subscription_price_schedule"."withdrawn_at" is null) = ("subscription_price_schedule"."withdrawn_by" is null) and ("subscription_price_schedule"."plan_id" is null or "subscription_price_schedule"."withdrawn_at" is null) and "subscription_price_schedule"."starts_at" > "subscription_price_schedule"."created_at")
);
--> statement-breakpoint
ALTER TABLE "subscription_price_schedule" ADD CONSTRAINT "subscription_price_schedule_plan_id_subscription_plan_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_price_schedule_waiting_uq" ON "subscription_price_schedule" USING btree ((true)) WHERE "subscription_price_schedule"."plan_id" is null and "subscription_price_schedule"."withdrawn_at" is null;--> statement-breakpoint

-- ===== T-206: a dearer price waits for its date ======================================================================================================
-- A new, empty table: every plan version stays as it is and in force as it was. The amounts and the date are written once; the platform role only links the
-- version the price became, or takes the price back. A store reads what is coming, never the reason or who asked.
REVOKE ALL ON public.subscription_price_schedule FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT (id, monthly_dpp_idr, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, starts_at, plan_id, withdrawn_at) ON public.subscription_price_schedule TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.subscription_price_schedule TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (plan_id, withdrawn_at, withdrawn_by) ON public.subscription_price_schedule TO bukalaris_platform;
