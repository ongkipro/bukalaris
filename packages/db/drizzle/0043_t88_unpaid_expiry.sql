-- ===== T-88: an unpaid prepaid order on the store's own AutoLaris account expires; a payment that arrives after that is refundable.
-- 1. A late payment never sets the order's `paid_at` (the order stays cancelled), so the T-107 guard refused the refund the seller owes for it. The
--    guard now also accepts the settlement evidence of the order itself: an attempt on the store's own account that the provider reported paid, or the
--    append-only manual confirmation. The sum stays within the bill, or within what came in when the buyer paid more than one bill of the order: each of
--    them is owed back. Every other rule (seller-owned order, serialised per order) is unchanged from 0022.
CREATE OR REPLACE FUNCTION public.order_seller_refund_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_bill bigint;
  v_in bigint;
  v_done bigint;
BEGIN
  SELECT f.payable_idr + f.buyer_fee_idr INTO v_bill FROM public.order_financials f WHERE f.store_id = NEW.store_id AND f.order_id = NEW.order_id AND f.money_mode = 'seller_owned';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'money_boundary: a seller refund is recorded only on an order paid to the store''s own accounts' USING ERRCODE = 'BKMB1';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.paid_at IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.payment_attempt a WHERE a.store_id = NEW.store_id AND a.order_id = NEW.order_id AND a.payment_account_id IS NOT NULL AND a.status = 'paid')
     AND NOT EXISTS (SELECT 1 FROM public.payment_manual_confirmation m WHERE m.store_id = NEW.store_id AND m.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'money_boundary: a refund is recorded only on a paid order' USING ERRCODE = 'BKMB1';
  END IF;
  SELECT coalesce(sum(a.total_idr), 0) INTO v_in FROM public.payment_attempt a WHERE a.store_id = NEW.store_id AND a.order_id = NEW.order_id AND a.payment_account_id IS NOT NULL
    AND (a.status = 'paid' OR EXISTS (SELECT 1 FROM public.payment_manual_confirmation m WHERE m.store_id = a.store_id AND m.attempt_id = a.id));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('order_seller_refund:' || NEW.store_id || ':' || NEW.order_id, 0));
  SELECT sum(r.amount_idr) INTO v_done FROM public.order_seller_refund r WHERE r.store_id = NEW.store_id AND r.order_id = NEW.order_id;
  IF v_done IS NULL THEN v_done := 0; END IF;
  IF v_done + NEW.amount_idr > greatest(v_bill, v_in) THEN
    RAISE EXCEPTION 'money_boundary: recorded refunds never exceed what the buyer paid' USING ERRCODE = 'BKMB1';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_seller_refund_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint

-- 2. The scheduled sweep (`expireUnpaidPrepaidOrders`, payments/jobs.ts).
INSERT INTO public.platform_job_kind (kind) VALUES ('payment.order_expire') ON CONFLICT (kind) DO NOTHING;
