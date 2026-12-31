-- T-238 (D-133): an order cancelled before delivery gives its flash sale quota back. Additive: the version before it never reads the new column. No backfill: quota lost before this stays lost.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "flash_sale_redemption" ADD COLUMN "released_at" timestamp with time zone;--> statement-breakpoint
-- ===== T-238: the evidence row stays; only `released_at` is written, once. The platform login needs it too: the expiry of unpaid orders runs on it.
GRANT UPDATE (released_at) ON public.flash_sale_redemption TO bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.promotion_evidence_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_catalog.current_setting('bukalaris.promotion_reset', true) = 'demo' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'discount_redemption' THEN
    IF (pg_catalog.to_jsonb(NEW) - 'released_at') = (pg_catalog.to_jsonb(OLD) - 'released_at')
      AND pg_catalog.to_jsonb(OLD) ->> 'released_at' IS NULL AND pg_catalog.to_jsonb(NEW) ->> 'released_at' IS NOT NULL
      AND EXISTS (SELECT 1 FROM public."order" o JOIN public.order_status_history h ON h.store_id = o.store_id AND h.order_id = o.id
        WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.status = 'cancelled' AND h.to_status = 'cancelled' AND h.actor_user_id = 'buyer:order-link') THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'flash_sale_redemption' THEN
    -- T-238: once, and only for a cancelled order that no other order replaced (D-117).
    IF (pg_catalog.to_jsonb(NEW) - 'released_at') = (pg_catalog.to_jsonb(OLD) - 'released_at')
      AND pg_catalog.to_jsonb(OLD) ->> 'released_at' IS NULL AND pg_catalog.to_jsonb(NEW) ->> 'released_at' IS NOT NULL
      AND EXISTS (SELECT 1 FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.status = 'cancelled'
        AND NOT EXISTS (SELECT 1 FROM public."order" n WHERE n.store_id = o.store_id AND n.replaces_order_id = o.id)) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.promotion_counter_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v public.discount%ROWTYPE; s public.flash_sale%ROWTYPE; p public.variant%ROWTYPE;
BEGIN
  -- T-231: one use comes back, only within the trigger promotion_voucher_release, and nothing else of the row changes. Who may lower a counter at all: promotion_counter_lower_guard below.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('discount', 'discount_buyer_usage') AND pg_catalog.pg_trigger_depth() > 1
    AND (pg_catalog.to_jsonb(NEW) - 'used_count') = (pg_catalog.to_jsonb(OLD) - 'used_count') AND (pg_catalog.to_jsonb(NEW) ->> 'used_count')::integer = (pg_catalog.to_jsonb(OLD) ->> 'used_count')::integer - 1 THEN
    RETURN NEW;
  END IF;
  -- T-238: flash pieces come back within the trigger promotion_flash_release, and nothing else of the row changes. This stands before the price check below: a normal price lowered since must not block a cancellation.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'flash_sale_item' AND pg_catalog.pg_trigger_depth() > 1
    AND (pg_catalog.to_jsonb(NEW) - 'sold_count') = (pg_catalog.to_jsonb(OLD) - 'sold_count') AND (pg_catalog.to_jsonb(NEW) ->> 'sold_count')::integer < (pg_catalog.to_jsonb(OLD) ->> 'sold_count')::integer THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.promotion_reset', true) = 'demo' THEN RETURN OLD; END IF; -- the owner-only demo reset below, nothing else
    RAISE EXCEPTION 'promotion counters and evidence are not deleted' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'discount' THEN
    IF TG_OP = 'UPDATE' AND (NEW.store_id <> OLD.store_id OR NEW.code <> OLD.code OR NEW.code_sha256 <> OLD.code_sha256 OR NEW.created_at <> OLD.created_at OR NEW.used_count < OLD.used_count) THEN
      RAISE EXCEPTION 'voucher identity and consumed quota are immutable' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.used_count > OLD.used_count AND (NEW.used_count <> OLD.used_count + 1 OR NEW.status <> 'active' OR pg_catalog.clock_timestamp() NOT BETWEEN NEW.starts_at AND NEW.ends_at) THEN
      RAISE EXCEPTION 'voucher reservation outside its window' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'discount_buyer_usage' THEN
    SELECT * INTO v FROM public.discount WHERE store_id = NEW.store_id AND id = NEW.discount_id;
    IF NOT FOUND OR (v.buyer_usage_limit IS NOT NULL AND NEW.used_count > v.buyer_usage_limit) THEN RAISE EXCEPTION 'buyer voucher quota exhausted' USING ERRCODE = '23514'; END IF;
    IF TG_OP = 'UPDATE' AND (NEW.store_id <> OLD.store_id OR NEW.discount_id <> OLD.discount_id OR NEW.phone_fingerprint <> OLD.phone_fingerprint OR NEW.used_count <> OLD.used_count + 1) THEN
      RAISE EXCEPTION 'buyer counter can only increment once' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'flash_sale_item' THEN
    SELECT * INTO p FROM public.variant WHERE store_id = NEW.store_id AND id = NEW.variant_id;
    IF NOT FOUND OR p.product_id <> NEW.product_id OR NEW.sale_price_idr >= p.price THEN RAISE EXCEPTION 'flash variant and product must match and price must decrease' USING ERRCODE = '23514'; END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.store_id <> OLD.store_id OR NEW.flash_sale_id <> OLD.flash_sale_id OR NEW.variant_id <> OLD.variant_id OR NEW.product_id <> OLD.product_id OR NEW.sold_count < OLD.sold_count THEN RAISE EXCEPTION 'flash identity and sold stock are immutable' USING ERRCODE = '23514'; END IF;
      IF NEW.sold_count > OLD.sold_count THEN
        SELECT * INTO s FROM public.flash_sale WHERE store_id = NEW.store_id AND id = NEW.flash_sale_id;
        IF s.status <> 'active' OR pg_catalog.clock_timestamp() NOT BETWEEN s.starts_at AND s.ends_at THEN RAISE EXCEPTION 'flash reservation outside its window' USING ERRCODE = '23514'; END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
-- Runs as the owner of the tables, who alone may lower the counter; the caller has no right to run or attach it. The trigger holds "once" by itself too, should its guard ever be off.
-- A counter below the row's quantity can only come from a repair by hand: then it stays as it is, because a cancellation must not fail on it (D-133).
CREATE FUNCTION public.promotion_flash_release() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.flash_sale_item SET sold_count = sold_count - NEW.quantity WHERE store_id = NEW.store_id AND id = NEW.item_id AND sold_count >= NEW.quantity;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.promotion_flash_release() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER promotion_flash_release AFTER UPDATE OF released_at ON public.flash_sale_redemption FOR EACH ROW WHEN (OLD.released_at IS NULL AND NEW.released_at IS NOT NULL) EXECUTE FUNCTION public.promotion_flash_release();--> statement-breakpoint
-- The guard of the voucher counters (0074) now holds this one too; only its message changes. Not SECURITY DEFINER on purpose: it reads who is changing the row.
CREATE OR REPLACE FUNCTION public.promotion_counter_lower_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_user <> (SELECT pg_catalog.pg_get_userbyid(c.relowner) FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID) THEN
    RAISE EXCEPTION 'promotion counters are lowered by their release only' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER promotion_counter_lower_guard BEFORE UPDATE ON public.flash_sale_item FOR EACH ROW WHEN (NEW.sold_count < OLD.sold_count) EXECUTE FUNCTION public.promotion_counter_lower_guard();
