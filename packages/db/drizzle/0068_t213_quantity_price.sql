ALTER TABLE "variant" ADD COLUMN "bulk_min_quantity" integer;--> statement-breakpoint
ALTER TABLE "variant" ADD COLUMN "bulk_price_idr" bigint;--> statement-breakpoint
ALTER TABLE "variant" ADD CONSTRAINT "variant_bulk_chk" CHECK (("variant"."bulk_min_quantity" is null) = ("variant"."bulk_price_idr" is null) and ("variant"."bulk_min_quantity" is null or ("variant"."bulk_min_quantity" between 2 and 99 and "variant"."bulk_price_idr" > 0)));--> statement-breakpoint
-- ===== T-213: "Ganti varian" compares the price of the line's quantity, as src/seller/commerce/quantity-price.ts does; the rest is 0060 unchanged.
CREATE OR REPLACE FUNCTION public.order_line_change_variant(p_order bigint, p_from bigint, p_to bigint) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_store bigint := public.app_store_id();
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public."order" WHERE store_id = v_store AND id = p_order FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('awaiting_confirmation', 'on_hold', 'awaiting_payment', 'placed', 'processing')
     OR EXISTS (SELECT 1 FROM public.shipment s WHERE s.store_id = v_store AND s.order_id = p_order AND s.status NOT IN ('cancelled', 'failed')) THEN
    RAISE EXCEPTION 'the goods of order % can no longer change', p_order USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.order_line (order_id, store_id, variant_id, variant_catalog_id, product_title, variant_title, product_kind, track_stock, unit_price, quantity, line_total)
  SELECT l.order_id, l.store_id, n.id, n.catalog_id, l.product_title, n.title, l.product_kind, n.track_stock, l.unit_price, l.quantity, l.line_total
    FROM public.order_line l
    JOIN public.variant v ON v.store_id = l.store_id AND v.id = l.variant_id
    JOIN public.variant n ON n.store_id = l.store_id AND n.id = p_to AND n.product_id = v.product_id
     AND l.unit_price = CASE WHEN l.quantity >= n.bulk_min_quantity AND n.bulk_price_idr < n.price THEN n.bulk_price_idr ELSE n.price END
   WHERE l.store_id = v_store AND l.order_id = p_order AND l.variant_id = p_from AND l.product_kind = 'physical';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a line changes only to a variant of the same physical product at the same price' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.order_line_financials SET variant_id = p_to WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
  DELETE FROM public.order_line_cost WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
  DELETE FROM public.order_line WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
END $$;
