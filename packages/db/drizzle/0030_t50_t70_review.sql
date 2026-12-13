DROP INDEX "subscription_invoice_period_index_uq";--> statement-breakpoint
DROP INDEX "subscription_invoice_comp_period_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_invoice_period_uq" ON "subscription_invoice" USING btree ("store_id","period_index") WHERE "subscription_invoice"."status" <> 'void';--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_slug_not_reserved_chk" CHECK ("store"."slug" not in ('owner', 'app', 'checkout', 'affiliate', 'buyer', 'logs', 'www', 'api', 'mail', 'status', 'docs', 'assets', 'cdn', 'cname', 'berkah', 'bos'));