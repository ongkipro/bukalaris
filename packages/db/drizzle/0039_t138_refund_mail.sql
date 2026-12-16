ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_uq";--> statement-breakpoint
ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_event_chk";--> statement-breakpoint
DROP INDEX "order_seller_refund_order_idx";--> statement-breakpoint
ALTER TABLE "order_notification" ADD COLUMN "refund_id" bigint;--> statement-breakpoint
ALTER TABLE "order_seller_refund" ADD CONSTRAINT "order_seller_refund_order_uq" UNIQUE("store_id","order_id","id");--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_refund_fk" FOREIGN KEY ("store_id","order_id","refund_id") REFERENCES "public"."order_seller_refund"("store_id","order_id","id") ON DELETE cascade ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_uq" UNIQUE NULLS NOT DISTINCT("order_id","event","recipient","to_email","refund_id");--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_refund_chk" CHECK (("order_notification"."event" = 'refunded') = ("order_notification"."refund_id" is not null) and ("order_notification"."event" <> 'refunded' or "order_notification"."recipient" = 'buyer'));--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_event_chk" CHECK ("order_notification"."event" in ('created', 'confirmed', 'shipped', 'cancelled', 'refunded'));;--> statement-breakpoint

-- ===== T-138 (D-66): a refund mail's notification names its refund.
-- The new column is null in every existing row, so the key is added NOT VALID and then validated (AGENTS.md: no foreign key on a populated table
-- without it). It cascades: refunds are append-only (payment_evidence_guard), so only the demo reset ever deletes one.
ALTER TABLE "order_notification" VALIDATE CONSTRAINT "order_notification_refund_fk";--> statement-breakpoint
-- The app role updates only the buyer address (the T-43 redaction), so only the worker writes the event, the recipient and the refund.
REVOKE UPDATE ON public.order_notification FROM bukalaris_app;--> statement-breakpoint
GRANT UPDATE (to_email) ON public.order_notification TO bukalaris_app;
