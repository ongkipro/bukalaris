-- ===== T-52 review P3 (2026-12-14): the click retention sweep also requires the click's attribution window to have ended (`expires_at <= now()`),
-- so a retention period shorter than the window can never retire a click that could still attribute an order. Same signature, owner, search_path
-- and grants as migration 0016 (CREATE OR REPLACE keeps them); registered in DEFINER_FUNCTIONS unchanged.
CREATE OR REPLACE FUNCTION public.retention_purge_affiliate_click(p_batch integer) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_days integer; v_id text; v_n bigint := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace = pg_catalog.pg_my_temp_schema() AND c.relname LIKE 'pg\_%') THEN
    RAISE EXCEPTION 'retention purge refused: a temporary relation shadows a system catalog' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_batch IS NULL OR p_batch < 1 OR p_batch > 10000 THEN RAISE EXCEPTION 'retention purge: batch must be between 1 and 10000' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT rp.period_days INTO v_days FROM public.retention_policy rp WHERE rp.class = 'affiliate_click';
  IF NOT FOUND THEN RETURN 0; END IF;
  PERFORM pg_catalog.set_config('bukalaris.affiliate_retention', 'on', true);
  FOR v_id IN
    SELECT k.id FROM public.affiliate_click k WHERE k.captured_at < pg_catalog.now() - pg_catalog.make_interval(days => v_days) AND k.expires_at <= pg_catalog.now() ORDER BY k.captured_at, k.id LIMIT p_batch FOR UPDATE OF k SKIP LOCKED
  LOOP
    UPDATE public.affiliate_attribution a SET click_id = NULL, click_detached_at = pg_catalog.now() WHERE a.click_id = v_id;
    DELETE FROM public.affiliate_click k WHERE k.id = v_id;
    v_n := v_n + 1;
  END LOOP;
  PERFORM pg_catalog.set_config('bukalaris.affiliate_retention', '', true);
  RETURN v_n;
END $$;--> statement-breakpoint
