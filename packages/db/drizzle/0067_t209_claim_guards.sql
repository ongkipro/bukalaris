ALTER TABLE "subscription_transfer_claim" DROP CONSTRAINT "subscription_transfer_claim_name_chk";--> statement-breakpoint
ALTER TABLE "subscription_transfer_claim" ADD CONSTRAINT "subscription_transfer_claim_name_chk" CHECK (("subscription_transfer_claim"."sender_name" is null and "subscription_transfer_claim"."status" <> 'open') or ("subscription_transfer_claim"."sender_name" is not null and length(btrim("subscription_transfer_claim"."sender_name")) between 2 and 100));--> statement-breakpoint

-- ===== T-209: review of 0061 (hand-written) =====

-- As 0061, plus: an open claim always names its sender. The check above let a null through, because `null between 2 and 100` is null and a check passes on null.
CREATE OR REPLACE FUNCTION public.subscription_claim_transfer(p_invoice uuid, p_date date, p_sender text, p_actor text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_store bigint := public.app_store_id(); v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  IF v_store IS NULL OR NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = v_store AND m.user_id = p_actor AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store says a transfer was sent' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_date IS NULL OR p_date > v_today OR p_date < v_today - 90 THEN
    RAISE EXCEPTION 'the transfer date is within the last 90 days' USING ERRCODE = 'check_violation';
  END IF;
  IF p_sender IS NULL OR pg_catalog.length(pg_catalog.btrim(p_sender)) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'a transfer claim names its sender' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM public.store_subscription WHERE store_id = v_store FOR UPDATE;
  PERFORM 1 FROM public.subscription_invoice i WHERE i.id = p_invoice AND i.store_id = v_store AND i.kind = 'subscription' AND i.status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_pending'; END IF;
  UPDATE public.subscription_transfer_claim SET transfer_date = p_date, sender_name = p_sender, updated_at = pg_catalog.now() WHERE invoice_id = p_invoice AND store_id = v_store AND status = 'open';
  IF FOUND THEN RETURN 'changed'; END IF;
  INSERT INTO public.subscription_transfer_claim (store_id, invoice_id, transfer_date, sender_name, created_by) VALUES (v_store, p_invoice, p_date, p_sender, p_actor);
  INSERT INTO public.subscription_event (store_id, kind, invoice_id, actor, detail) VALUES (v_store, 'transfer_claimed', p_invoice, p_actor, '{}'::jsonb);
  RETURN 'sent';
END $$;--> statement-breakpoint

-- As 0061, plus: whoever voids an unpaid invoice, the open claim holds it, as in `subscription_void_pending`.
CREATE OR REPLACE FUNCTION "subscription_invoice_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.billing_evidence_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a subscription invoice is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW."id", NEW."store_id", NEW."number", NEW."period_index", NEW."term_months", NEW."period_start", NEW."period_end", NEW."kind", NEW."plan_id", NEW."dpp_idr", NEW."ppn_enabled", NEW."ppn_rate_bps", NEW."tax_policy_version_id", NEW."ppn_idr", NEW."total_idr", NEW."due_at", NEW."created_at", NEW."source", NEW."created_by", NEW."comp_request_key")
     IS DISTINCT FROM (OLD."id", OLD."store_id", OLD."number", OLD."period_index", OLD."term_months", OLD."period_start", OLD."period_end", OLD."kind", OLD."plan_id", OLD."dpp_idr", OLD."ppn_enabled", OLD."ppn_rate_bps", OLD."tax_policy_version_id", OLD."ppn_idr", OLD."total_idr", OLD."due_at", OLD."created_at", OLD."source", OLD."created_by", OLD."comp_request_key") THEN
    RAISE EXCEPTION 'the identity and amount snapshot of an invoice are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'void' THEN
    RAISE EXCEPTION 'a void invoice is final' USING ERRCODE = 'check_violation';
  END IF;
  -- A lapse is the one end an open claim does not stop (0061): the period is over whatever the answer is.
  IF OLD."status" = 'pending' AND NEW."status" = 'void' AND NEW."void_reason" IS DISTINCT FROM 'lapsed' THEN
    IF EXISTS (SELECT 1 FROM public."subscription_transfer_claim" c WHERE c."invoice_id" = OLD."id" AND c."status" = 'open') THEN
      RAISE EXCEPTION 'an invoice with an open transfer claim is not voided' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF OLD."status" = 'paid' AND NEW."status" = 'void' AND OLD."settlement_source" = 'bookkeeping' AND NEW."settlement_ref" IS NULL AND NEW."settled_by" IS NULL AND NEW."coverage_applied_at" IS NULL THEN
    IF EXISTS (SELECT 1 FROM public."subscription_transfer_correction" c WHERE c."invoice_id" = OLD."id" AND c."created_at" = pg_catalog.now()) THEN RETURN NEW; END IF;
  END IF;
  IF OLD."status" = 'paid' AND (NEW."status" <> 'paid' OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at" OR NEW."settlement_source" IS DISTINCT FROM OLD."settlement_source"
     OR NEW."settlement_ref" IS DISTINCT FROM OLD."settlement_ref" OR NEW."settled_by" IS DISTINCT FROM OLD."settled_by") THEN
    RAISE EXCEPTION 'a paid invoice is never changed or regressed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."coverage_applied_at" IS NOT NULL AND NEW."coverage_applied_at" IS DISTINCT FROM OLD."coverage_applied_at" THEN
    RAISE EXCEPTION 'coverage is applied once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
