-- ===== T-52 (D-50): one attribution decision per order transaction, and no affiliate offer lock inside the order's stock updates.
-- 1. affiliate_resolve_core runs twice in the order transaction: at the plan, then again inside affiliate_record_attribution as its guard. A block, a
--    revoke or a programme freeze committed in between left the record without a selector (it raised and the order failed); an unblock, a membership or
--    account reactivation or an automatic approval moved the attribution to another affiliate. The resolver now takes a shared store eligibility lock (held to the commit) before it reads, and every writer of the store's eligibility takes
--    the exclusive form first; the chosen code or link row is share-locked with its affiliate and membership, so a revoke waits for the order. The body is the
--    0029 one (programme freeze included); CREATE OR REPLACE keeps the signature, owner and grants.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.affiliate_resolve_core(p_store bigint, p_order bigint, p_code text, p_clicks text[])
RETURNS TABLE (r_affiliate_id bigint, r_method text, r_click_id text, r_code_id bigint, r_outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_phone text; v_test boolean; v_aff bigint; v_aff_phone text; v_method text; v_click text; v_code bigint;
BEGIN
  SELECT public.buyer_canonical_phone(o.buyer_phone), o.test_order INTO v_phone, v_test FROM public."order" o WHERE o.store_id = p_store AND o.id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate: order % of store % does not exist', p_order, p_store USING ERRCODE = 'no_data_found'; END IF;
  -- D-50: held to the commit, so the second run (the record) sees what the first (the plan) saw; writers of the store's eligibility take the exclusive form first.
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('affiliate_eligibility', p_store));
  IF v_test OR EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = p_store AND f.lifted_at IS NULL) THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, NULL::bigint, 'none'::text;
    RETURN;
  END IF;
  IF p_code IS NOT NULL THEN
    SELECT c.id, c.affiliate_id, a.contact_phone INTO v_code, v_aff, v_aff_phone
      FROM public.affiliate_code c JOIN public.affiliate a ON a.id = c.affiliate_id
      JOIN public.affiliate_membership m ON m.store_id = p_store AND m.affiliate_id = a.id AND m.status = 'active'
     WHERE c.code = p_code AND c.status = 'active' AND (c.expires_at IS NULL OR pg_catalog.now() < c.expires_at) AND a.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = a.id)
       FOR SHARE OF c, a, m; -- D-50: a revoke of the chosen code waits for this order
    IF FOUND THEN v_method := 'code'; END IF;
  END IF;
  IF v_method IS NULL AND p_clicks IS NOT NULL AND pg_catalog.cardinality(p_clicks) > 0 THEN
    SELECT k.id, k.affiliate_id, a.contact_phone INTO v_click, v_aff, v_aff_phone
      FROM public.affiliate_click k
      JOIN public.affiliate_link l ON l.id = k.link_id AND l.affiliate_id = k.affiliate_id AND l.store_id = k.store_id
      JOIN public.affiliate a ON a.id = k.affiliate_id
      JOIN public.affiliate_membership m ON m.store_id = p_store AND m.affiliate_id = a.id AND m.status = 'active'
     WHERE k.id = ANY (p_clicks[1:5]) AND k.store_id = p_store AND pg_catalog.now() < k.expires_at AND l.status = 'active' AND a.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = a.id)
     ORDER BY k.captured_at DESC, k.id DESC
     LIMIT 1
       FOR SHARE OF l, a, m; -- D-50: a revoke of the chosen link waits for this order
    IF FOUND THEN v_method := 'link'; END IF;
  END IF;
  IF v_method IS NULL THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, NULL::bigint, 'none'::text;
  ELSIF v_phone IS NULL OR v_aff_phone = v_phone THEN
    RETURN QUERY SELECT v_aff, v_method, v_click, v_code, 'self_referral'::text;
  ELSE
    RETURN QUERY SELECT v_aff, v_method, v_click, v_code, 'selected'::text;
  END IF;
END $$;--> statement-breakpoint
-- 2. The exclusive lock in the application path, for an automatic approval only.
CREATE OR REPLACE FUNCTION public.affiliate_apply(p_store bigint, p_notice_version integer, p_note text, p_channels text[]) RETURNS TABLE (r_membership_id bigint, r_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_aff bigint := public.app_affiliate_id(); v_name text; v_auto boolean; v_note text := NULLIF(pg_catalog.btrim(p_note), ''); v_channels text[] := COALESCE(p_channels, '{}'::text[]);
  v_notice integer; m public.affiliate_membership%ROWTYPE;
BEGIN
  IF v_aff IS NULL THEN RAISE EXCEPTION 'affiliate_apply: no affiliate context' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_store IS NULL OR (v_note IS NOT NULL AND pg_catalog.char_length(v_note) > 500) OR pg_catalog.cardinality(v_channels) > 5
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(v_channels) c(v) WHERE c.v IS NULL OR pg_catalog.char_length(pg_catalog.btrim(c.v)) NOT BETWEEN 1 AND 200) THEN
    RAISE EXCEPTION 'affiliate_apply: invalid application' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT pg_catalog.max(t.version) INTO v_notice FROM public.affiliate_terms_version t WHERE t.kind = 'notice';
  IF v_notice IS NULL OR p_notice_version IS NULL OR p_notice_version <> v_notice THEN RAISE EXCEPTION 'affiliate_apply: the notice version is not the current one' USING ERRCODE = 'BKAF2'; END IF;
  SELECT a.display_name INTO v_name FROM public.affiliate a WHERE a.id = v_aff AND a.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1'; END IF;
  SELECT s.auto_approve INTO v_auto FROM public.affiliate_seller_policy s JOIN public.store st ON st.id = s.store_id AND st.status = 'active'
   WHERE s.store_id = p_store AND s.participation = 'open' FOR SHARE OF s;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = v_aff)
     OR EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = p_store AND f.lifted_at IS NULL) THEN
    RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1';
  END IF;
  -- D-50: an automatic approval makes the affiliate eligible at once (a new row nobody could have locked): wait for the store's orders that are
  -- between their attribution plan and record. Bounded, and only after the refusals above, so an application to a closed store queues nothing.
  IF v_auto THEN
    PERFORM pg_catalog.set_config('lock_timeout', '5s', true);
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('affiliate_eligibility', p_store));
    PERFORM pg_catalog.set_config('lock_timeout', '0', true);
  END IF;
  SELECT * INTO m FROM public.affiliate_membership x WHERE x.store_id = p_store AND x.affiliate_id = v_aff FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.affiliate_membership (store_id, affiliate_id, status, display_name, channels, application_note, notice_version, reviewed_by, reviewed_at)
    VALUES (p_store, v_aff, CASE WHEN v_auto THEN 'active' ELSE 'pending' END, v_name, v_channels, v_note, v_notice,
            CASE WHEN v_auto THEN 'system:auto_approve' END, CASE WHEN v_auto THEN pg_catalog.now() END)
    ON CONFLICT (store_id, affiliate_id) DO NOTHING
    RETURNING * INTO m;
    IF m.id IS NULL THEN -- a concurrent application of the same affiliate won: answer with it
      SELECT * INTO m FROM public.affiliate_membership x WHERE x.store_id = p_store AND x.affiliate_id = v_aff;
    END IF;
  ELSIF m.status = 'rejected' THEN
    UPDATE public.affiliate_membership x SET status = 'pending', display_name = v_name, channels = v_channels, application_note = v_note, notice_version = v_notice WHERE x.id = m.id RETURNING * INTO m;
  ELSIF m.status = 'suspended' THEN
    RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1';
  END IF;
  RETURN QUERY SELECT m.id, m.status;
END $$;--> statement-breakpoint
-- 3. A stock count crossing zero inside an order touched the product's affiliate_offer row (revision bump for the catalog projection) between two variant
--    updates, and two orders on variants of one product deadlocked on it. That touch now leaves the order: an ID-only job, keyed by product and transaction so
--    two orders never wait on each other's job row; the worker touches the offer on the platform pool after the order committed (same revision bump, same
--    projection job). Price changes (seller edits) keep the synchronous touch.
CREATE FUNCTION public.affiliate_offer_stock_touch(p_store bigint, p_product bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.affiliate_offer o SET updated_by = o.updated_by WHERE o.store_id = p_store AND o.product_id = p_product;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_offer_stock_touch(bigint, bigint) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_offer_stock_touch(bigint, bigint) TO bukalaris_platform;--> statement-breakpoint
CREATE FUNCTION public.affiliate_stock_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.affiliate_offer o WHERE o.store_id = NEW.store_id AND o.product_id = NEW.product_id) THEN
    INSERT INTO public.job (kind, store_id, key, payload)
    VALUES ('affiliate.offer.stock', NEW.store_id, 'stock:' || NEW.product_id || ':' || pg_catalog.pg_current_xact_id()::text, pg_catalog.jsonb_build_object('productId', NEW.product_id))
    ON CONFLICT (kind, key) DO NOTHING;
    PERFORM pg_catalog.pg_notify('bukalaris_jobs', 'affiliate.offer.stock');
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_stock_enqueue() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
DROP TRIGGER affiliate_variant_touch ON public.variant;--> statement-breakpoint
CREATE TRIGGER affiliate_variant_touch AFTER UPDATE ON public.variant FOR EACH ROW WHEN (OLD.price IS DISTINCT FROM NEW.price) EXECUTE FUNCTION public.affiliate_product_touch();--> statement-breakpoint
CREATE TRIGGER affiliate_variant_stock_enqueue AFTER UPDATE ON public.variant FOR EACH ROW WHEN ((OLD.stock > 0) IS DISTINCT FROM (NEW.stock > 0)) EXECUTE FUNCTION public.affiliate_stock_enqueue();
