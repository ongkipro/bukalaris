-- ===== T-181: the seller may choose a voucher code (4 to 20 characters A-Z 0-9). A generated code stays 24 hexadecimal characters.
-- The new rule accepts every stored code, so nothing is backfilled. Codes are stored in capitals and `discount_code_uq` (store, digest) keeps them
-- unique per store; `promotion_counter_guard` (0015) still refuses any change of a code.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "discount" DROP CONSTRAINT "discount_code_chk";--> statement-breakpoint
ALTER TABLE "discount" ADD CONSTRAINT "discount_code_chk" CHECK (("discount"."code" ~ '^[A-Z0-9]{4,20}$' or "discount"."code" ~ '^[A-F0-9]{24}$') and "discount"."code_sha256" ~ '^[a-f0-9]{64}$');
