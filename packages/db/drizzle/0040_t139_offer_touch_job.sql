-- ===== T-139 (D-64, D-50): a seller save that touches a product's affiliate offer no longer waits for orders.
-- A price edit, a new variant and every image write touched the product's affiliate_offer row inside the seller's transaction
-- (affiliate_product_touch: a revision bump that the catalog projection runs on). An order in flight holds that row shared
-- (D-64 step 7), and PostgreSQL grants a new shared lock past a waiting update, so during a flash sale such a save could wait
-- for as long as orders kept coming. These three triggers now leave the ID-only job that a stock count crossing zero already
-- leaves (D-50, `affiliate.offer.stock`): the worker touches the offer after the commit, with the same revision bump and the same
-- projection job, which reads the product live. The product trigger keeps its touch: its writers hold the product for update
-- (`lockProduct`, bounded at 5 s), so no order holds the offer at that moment. The function serves every touch now, so it is
-- renamed; the stock trigger follows it. The job kind, its handler's function and the `stock:` key keep their names, so pending rows stay valid.
-- Review: the worker serves every store, so its touch must not wait for orders either. `affiliate_offer_stock_touch` skips an offer an order holds and says
-- so; the handler then leaves the touch for later. An image's alt text is not projected, so an alt edit no longer leaves a touch.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER FUNCTION public.affiliate_stock_enqueue() RENAME TO affiliate_offer_touch_enqueue;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.affiliate_offer_touch_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_store bigint; v_product bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_store := OLD.store_id;
    v_product := OLD.product_id;
  ELSE
    v_store := NEW.store_id;
    v_product := NEW.product_id;
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliate_offer o WHERE o.store_id = v_store AND o.product_id = v_product) THEN
    INSERT INTO public.job (kind, store_id, key, payload)
    VALUES ('affiliate.offer.stock', v_store, 'stock:' || v_product || ':' || pg_catalog.pg_current_xact_id()::text, pg_catalog.jsonb_build_object('productId', v_product))
    ON CONFLICT (kind, key) DO NOTHING;
    PERFORM pg_catalog.pg_notify('bukalaris_jobs', 'affiliate.offer.stock');
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_offer_touch_enqueue() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
DROP TRIGGER affiliate_variant_insert_touch ON public.variant;--> statement-breakpoint
DROP TRIGGER affiliate_variant_touch ON public.variant;--> statement-breakpoint
DROP TRIGGER affiliate_media_touch ON public.media;--> statement-breakpoint
CREATE TRIGGER affiliate_variant_insert_touch AFTER INSERT ON public.variant FOR EACH ROW EXECUTE FUNCTION public.affiliate_offer_touch_enqueue();--> statement-breakpoint
CREATE TRIGGER affiliate_variant_touch AFTER UPDATE ON public.variant FOR EACH ROW WHEN (OLD.price IS DISTINCT FROM NEW.price) EXECUTE FUNCTION public.affiliate_offer_touch_enqueue();--> statement-breakpoint
CREATE TRIGGER affiliate_media_touch AFTER INSERT OR DELETE OR UPDATE OF position, product_id ON public.media FOR EACH ROW EXECUTE FUNCTION public.affiliate_offer_touch_enqueue();--> statement-breakpoint
DROP FUNCTION public.affiliate_offer_stock_touch(bigint, bigint);--> statement-breakpoint
CREATE FUNCTION public.affiliate_offer_stock_touch(p_store bigint, p_product bigint) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id bigint;
BEGIN
  -- Never wait for an order that holds the offer shared (D-64 step 7): false tells the caller to touch it later.
  SELECT o.id INTO v_id FROM public.affiliate_offer o WHERE o.store_id = p_store AND o.product_id = p_product FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN
    RETURN NOT EXISTS (SELECT 1 FROM public.affiliate_offer o WHERE o.store_id = p_store AND o.product_id = p_product);
  END IF;
  UPDATE public.affiliate_offer o SET updated_by = o.updated_by WHERE o.id = v_id;
  RETURN true;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_offer_stock_touch(bigint, bigint) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_offer_stock_touch(bigint, bigint) TO bukalaris_platform;
