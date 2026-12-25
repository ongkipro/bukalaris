-- ===== T-203: two gaps in the billing guards found by the independent review (hand-written) =====
-- Both functions are those of migration 0054, unchanged but for the condition named here.

-- The evidence of a payment (bank reference, who settled it) is as final as the payment.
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
  IF OLD."status" = 'paid' AND (NEW."status" <> 'paid' OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at" OR NEW."settlement_source" IS DISTINCT FROM OLD."settlement_source"
     OR NEW."settlement_ref" IS DISTINCT FROM OLD."settlement_ref" OR NEW."settled_by" IS DISTINCT FROM OLD."settled_by") THEN
    RAISE EXCEPTION 'a paid invoice is never changed or regressed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."coverage_applied_at" IS NOT NULL AND NEW."coverage_applied_at" IS DISTINCT FROM OLD."coverage_applied_at" THEN
    RAISE EXCEPTION 'coverage is applied once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- Covered time is not taken away by emptying it either (NULL < x is not true).
CREATE OR REPLACE FUNCTION "store_subscription_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.billing_evidence_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a store subscription is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW."store_id", NEW."plan_id", NEW."created_at")
     IS DISTINCT FROM (OLD."store_id", OLD."plan_id", OLD."created_at") THEN
    RAISE EXCEPTION 'the plan and the start of a subscription are written once' USING ERRCODE = 'check_violation';
  END IF;
  -- T-198: a running trial may be made longer, within 60 days of the store's start and before anything was billed or covered. The anchor follows (CHECK).
  IF (NEW."trial_ends_at", NEW."billing_anchor_date") IS DISTINCT FROM (OLD."trial_ends_at", OLD."billing_anchor_date")
     AND NOT (NEW."trial_ends_at" > OLD."trial_ends_at" AND OLD."trial_ends_at" > pg_catalog.now() AND NEW."trial_ends_at" <= OLD."created_at" + INTERVAL '60 days'
              AND OLD."status" = 'trial' AND NEW."current_period_end" IS NULL AND OLD."current_period_end" IS NULL
              AND NOT EXISTS (SELECT 1 FROM public."subscription_invoice" i WHERE i."store_id" = OLD."store_id" AND i."status" <> 'void')) THEN
    RAISE EXCEPTION 'the trial end and billing anchor move only with an extension of a running trial that has no invoice' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."current_period_end" IS NOT NULL AND (NEW."current_period_end" IS NULL OR NEW."current_period_end" < OLD."current_period_end") THEN
    RAISE EXCEPTION 'covered time never moves backwards' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
