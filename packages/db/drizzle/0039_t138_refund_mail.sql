ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_uq";--> statement-breakpoint
ALTER TABLE "order_notification" DROP CONSTRAINT "order_notification_event_chk";--> statement-breakpoint
ALTER TABLE "order_notification" ADD COLUMN "refund_id" bigint;--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_uq" UNIQUE NULLS NOT DISTINCT("order_id","event","recipient","to_email","refund_id");--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_refund_chk" CHECK (("order_notification"."event" = 'refunded') = ("order_notification"."refund_id" is not null));--> statement-breakpoint
ALTER TABLE "order_notification" ADD CONSTRAINT "order_notification_event_chk" CHECK ("order_notification"."event" in ('created', 'confirmed', 'shipped', 'cancelled', 'refunded'));