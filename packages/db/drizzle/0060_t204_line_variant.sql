-- ===== T-204 S-07: another variant of the same product on an order line, before the parcel is booked.
-- The financial snapshot stays written once: only the variant a line points at may follow its order line, while every amount, rate and line number stays.
-- The login roles have no UPDATE on order_line_financials and no UPDATE or DELETE on order_line; order_line_change_variant() below is the one writer.
CREATE OR REPLACE FUNCTION public.financial_snapshot_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  o public."order"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.ledger_reset', true) = 'demo' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION '% is never deleted', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'order_line_financials' AND pg_catalog.to_jsonb(NEW) - 'variant_id' = pg_catalog.to_jsonb(OLD) - 'variant_id' AND EXISTS (
      SELECT 1 FROM public.order_line a
        JOIN public.order_line b ON b.store_id = a.store_id AND b.order_id = a.order_id AND b.quantity = a.quantity AND b.unit_price = a.unit_price AND b.line_total = a.line_total
        JOIN public.variant va ON va.store_id = a.store_id AND va.id = a.variant_id
        JOIN public.variant vb ON vb.store_id = b.store_id AND vb.id = b.variant_id AND vb.product_id = va.product_id
       WHERE a.store_id = OLD.store_id AND a.order_id = OLD.order_id
         AND a.variant_id = (pg_catalog.to_jsonb(OLD) ->> 'variant_id')::bigint AND b.variant_id = (pg_catalog.to_jsonb(NEW) ->> 'variant_id')::bigint
    ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION '% is written once and never changed', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_TABLE_NAME = 'order_financials' THEN
    SELECT * INTO o FROM public."order" WHERE store_id = NEW.store_id AND id = NEW.order_id;
    IF NOT FOUND OR o.total <> NEW.payable_idr OR o.subtotal <> NEW.subtotal_idr OR o.shipping_fee <> NEW.shipping_charged_idr THEN
      RAISE EXCEPTION 'order_financials must equal the totals of its order' USING ERRCODE = 'check_violation';
    END IF;
    IF o.payment_method <> 'cod' AND (NEW.cod_fee_idr <> 0 OR NEW.cod_fee_vat_idr <> 0) THEN
      RAISE EXCEPTION 'a prepaid order carries no COD fee' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'shipment_cost' THEN
    PERFORM 1 FROM public.order_financials f WHERE f.store_id = NEW.store_id AND f.order_id = NEW.order_id AND f.shipping_charged_idr = NEW.shipping_charged_idr;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'shipment_cost copies the shipping charged of the order financials' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.shipping_debit_entry_id IS NULL AND NEW.seller_shipping_debit_idr > 0 THEN
      RAISE EXCEPTION 'a seller shipping debit needs its ledger entry' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.shipping_debit_entry_id IS NOT NULL THEN
      PERFORM 1 FROM public.ledger_entry e WHERE e.store_id = NEW.store_id AND e.id = NEW.shipping_debit_entry_id AND e.order_id = NEW.order_id AND e.kind = 'shipping_debit' AND e.amount_idr = -NEW.seller_shipping_debit_idr;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'the shipping debit entry must be this order''s debit of the same amount' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- The store comes from the transaction (app_store_id), never from the caller. Stock, history and audit are written by the service in the same transaction.
-- The new line gets the present cost of the new variant through order_line_cost_copy, as a sale does; the cost of the variant that stays in the shop goes.
CREATE FUNCTION public.order_line_change_variant(p_order bigint, p_from bigint, p_to bigint) RETURNS void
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
    JOIN public.variant n ON n.store_id = l.store_id AND n.id = p_to AND n.product_id = v.product_id AND n.price = l.unit_price
   WHERE l.store_id = v_store AND l.order_id = p_order AND l.variant_id = p_from AND l.product_kind = 'physical';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a line changes only to a variant of the same physical product at the same price' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.order_line_financials SET variant_id = p_to WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
  DELETE FROM public.order_line_cost WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
  DELETE FROM public.order_line WHERE store_id = v_store AND order_id = p_order AND variant_id = p_from;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_line_change_variant(bigint, bigint, bigint) FROM PUBLIC, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.order_line_change_variant(bigint, bigint, bigint) TO bukalaris_app;
