ALTER TABLE "store" ADD COLUMN "closed_until" date;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "closed_message" text;--> statement-breakpoint
ALTER TABLE "variant" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_closed_message_chk" CHECK ("store"."closed_message" is null or ("store"."closed_until" is not null and char_length(btrim("store"."closed_message")) between 1 and 160));--> statement-breakpoint
-- ===== T-204 store availability (N-16 hidden variants, R-05 holiday pause): hand-written
-- Both columns of the store are settings of its owner; `hidden` is covered by the table grant of `variant`. The defaults keep every present
-- variant visible and every store open, and add no table rewrite.
GRANT UPDATE (closed_until, closed_message) ON public.store TO bukalaris_app;--> statement-breakpoint
-- The affiliate offer shows the lowest price and the stock of the variants on sale, so hiding or showing one refreshes it as a price change does (T-139).
DROP TRIGGER affiliate_variant_touch ON public.variant;--> statement-breakpoint
CREATE TRIGGER affiliate_variant_touch AFTER UPDATE ON public.variant FOR EACH ROW WHEN (OLD.price IS DISTINCT FROM NEW.price OR OLD.hidden IS DISTINCT FROM NEW.hidden) EXECUTE FUNCTION public.affiliate_offer_touch_enqueue();
