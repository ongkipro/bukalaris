ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_uq";--> statement-breakpoint
ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_event_chk";--> statement-breakpoint
ALTER TABLE "order_notification" ADD COLUMN "proof_id" uuid;--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_proof_fk" FOREIGN KEY ("store_id","proof_id") REFERENCES "public"."payment_proof"("store_id","id") ON DELETE cascade ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_uq" UNIQUE NULLS NOT DISTINCT("order_id","event","recipient","to_email","refund_id","proof_id");--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_proof_chk" CHECK (("order_notification"."event" = 'proof_rejected') = ("order_notification"."proof_id" is not null) and ("order_notification"."event" not in ('paid', 'proof_rejected') or "order_notification"."recipient" = 'buyer'));--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_event_chk" CHECK ("order_notification"."event" in ('created', 'confirmed', 'shipped', 'cancelled', 'refunded', 'paid', 'proof_rejected', 'booking_failed', 'booking_unknown', 'awaiting_balance', 'parcel_problem', 'returning', 'returned'));--> statement-breakpoint

-- ===== T-205: a "proof rejected" mail names its proof; the owners' parcel alerts are recorded once per order, state and address.
-- The new column is null in every existing row, so the key is added NOT VALID and then validated. It cascades for the demo reset only.
ALTER TABLE "order_notification" VALIDATE CONSTRAINT "order_notification_proof_fk";
