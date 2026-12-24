CREATE TABLE "billing_transfer_account" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "billing_transfer_account_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"bank" text NOT NULL,
	"account_number" text NOT NULL,
	"holder" text NOT NULL,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_transfer_account_chk" CHECK (length(btrim("billing_transfer_account"."bank")) between 2 and 60 and "billing_transfer_account"."account_number" ~ '^[0-9]{5,30}$' and length(btrim("billing_transfer_account"."holder")) between 2 and 120)
);
--> statement-breakpoint
CREATE TABLE "store_vip" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_vip_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"reason" text NOT NULL,
	"granted_by" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"resume_until" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"end_reason" text,
	CONSTRAINT "store_vip_reason_chk" CHECK (length(btrim("store_vip"."reason")) between 5 and 500),
	CONSTRAINT "store_vip_end_chk" CHECK (("store_vip"."ended_at" is null) = ("store_vip"."ended_by" is null) and ("store_vip"."ended_at" is null) = ("store_vip"."end_reason" is null) and ("store_vip"."ends_at" is null or "store_vip"."ends_at" > "store_vip"."granted_at")),
	CONSTRAINT "store_vip_resume_chk" CHECK (("store_vip"."resume_until" is null) = ("store_vip"."ends_at" is null and "store_vip"."ended_at" is null) and ("store_vip"."resume_until" is null or "store_vip"."resume_until" >= coalesce("store_vip"."ended_at", "store_vip"."ends_at")))
);
--> statement-breakpoint
ALTER TABLE "store_subscription" DROP CONSTRAINT "store_subscription_status_chk";--> statement-breakpoint
ALTER TABLE "subscription_invoice" ADD COLUMN "term_months" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plan" ADD COLUMN "dpp_3m_idr" bigint;--> statement-breakpoint
ALTER TABLE "subscription_plan" ADD COLUMN "dpp_6m_idr" bigint;--> statement-breakpoint
ALTER TABLE "subscription_plan" ADD COLUMN "dpp_12m_idr" bigint;--> statement-breakpoint
ALTER TABLE "store_vip" ADD CONSTRAINT "store_vip_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_vip_open_uq" ON "store_vip" USING btree ("store_id") WHERE "store_vip"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "store_vip_store_idx" ON "store_vip" USING btree ("store_id","id");--> statement-breakpoint
ALTER TABLE "store_subscription" ADD CONSTRAINT "store_subscription_status_chk" CHECK ("store_subscription"."status" in ('trial','active','past_due','suspended','vip'));--> statement-breakpoint
ALTER TABLE "subscription_invoice" ADD CONSTRAINT "subscription_invoice_term_chk" CHECK ("subscription_invoice"."term_months" in (1, 3, 6, 12) and ("subscription_invoice"."kind" <> 'comp' or "subscription_invoice"."term_months" = 1) and "subscription_invoice"."period_index" <= 4000);--> statement-breakpoint
-- Edited by hand: the plan table is append-only and populated, so the versions before T-197 get the price they had (N times the month) before NOT NULL and the CHECK.
ALTER TABLE "subscription_plan" DISABLE TRIGGER "subscription_plan_guard_mut";--> statement-breakpoint
UPDATE "subscription_plan" SET "dpp_3m_idr" = 3 * "monthly_dpp_idr", "dpp_6m_idr" = 6 * "monthly_dpp_idr", "dpp_12m_idr" = 12 * "monthly_dpp_idr";--> statement-breakpoint
ALTER TABLE "subscription_plan" ENABLE TRIGGER "subscription_plan_guard_mut";--> statement-breakpoint
ALTER TABLE "subscription_plan" ALTER COLUMN "dpp_3m_idr" SET NOT NULL, ALTER COLUMN "dpp_6m_idr" SET NOT NULL, ALTER COLUMN "dpp_12m_idr" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plan" ADD CONSTRAINT "subscription_plan_terms_chk" CHECK ("subscription_plan"."dpp_3m_idr" > 0 and "subscription_plan"."dpp_6m_idr" > 0 and "subscription_plan"."dpp_12m_idr" > 0 and "subscription_plan"."dpp_3m_idr" <= 3 * "subscription_plan"."monthly_dpp_idr" and "subscription_plan"."dpp_6m_idr" <= 2 * "subscription_plan"."dpp_3m_idr" and "subscription_plan"."dpp_12m_idr" <= 2 * "subscription_plan"."dpp_6m_idr");--> statement-breakpoint

-- ===== T-197 T-198 =====
-- Hand-written. T-197: terms of 1, 3, 6 and 12 months, PPN 11% on top, the account a seller transfers to. T-198: VIP stores and a longer trial.

-- ── One live invoice for every period of a store ─────────────────────────────────────────────────────────────────────────────────────────
-- An invoice covers the periods [period_index, period_index + term_months). Two non-void invoices of one store never share one. The store and the period are
-- one number (4096 periods per store; period_index <= 4000 is a CHECK), so a plain range index does it without an extension.
ALTER TABLE public.subscription_invoice ADD CONSTRAINT subscription_invoice_overlap_excl
  EXCLUDE USING gist (int8range(store_id * 4096 + period_index, store_id * 4096 + period_index + term_months) WITH &&) WHERE (status <> 'void');--> statement-breakpoint

-- ── Row-level security and grants (the isolation registry) ───────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.store_vip ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_vip FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_vip USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.store_vip, public.billing_transfer_account FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT (store_id, ends_at, ended_at, resume_until) ON public.store_vip TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.store_vip TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (ended_at, ended_by, end_reason, resume_until) ON public.store_vip TO bukalaris_platform;--> statement-breakpoint
GRANT SELECT (id, bank, account_number, holder) ON public.billing_transfer_account TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.billing_transfer_account TO bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER billing_transfer_account_append_only BEFORE UPDATE OR DELETE ON public.billing_transfer_account FOR EACH ROW EXECUTE FUNCTION public.subscription_evidence_guard();--> statement-breakpoint
INSERT INTO public.four_eyes_rule (action_key, capability, phase, max_validity, active) VALUES
  ('billing.transfer_account', 'billing.manage', 'P1', interval '24 hours', true),
  ('billing.vip', 'billing.manage', 'P1', interval '24 hours', true);--> statement-breakpoint

-- ── store_vip: a grant starts open, on a store without an unpaid invoice; only its end is written, once ─────────────────────────────────────
CREATE FUNCTION public.store_vip_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.billing_evidence_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'the VIP history is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.ended_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.subscription_invoice i WHERE i.store_id = NEW.store_id AND i.status = 'pending') THEN
      RAISE EXCEPTION 'a VIP grant starts open, on a store without an unpaid invoice' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL OR (NEW.id, NEW.store_id, NEW.reason, NEW.granted_by, NEW.granted_at, NEW.ends_at) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.reason, OLD.granted_by, OLD.granted_at, OLD.ends_at) THEN
    RAISE EXCEPTION 'only the end of a VIP grant is written, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER store_vip_guard BEFORE INSERT OR UPDATE OR DELETE ON public.store_vip FOR EACH ROW EXECUTE FUNCTION public.store_vip_guard();--> statement-breakpoint

-- ── The guards of 0013 with the term, the VIP rule and the longer trial ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION "subscription_invoice_guard"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  s public."store_subscription"%ROWTYPE;
  p public."subscription_plan"%ROWTYPE;
  v public."tax_policy_version"%ROWTYPE;
  d date;
  v_start date;
  v_end date;
  v_base numeric;
  v_tax numeric;
  v_internal boolean := pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') OR pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER');
BEGIN
  SELECT * INTO s FROM public."store_subscription" WHERE "store_id" = NEW."store_id" FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the store has no subscription' USING ERRCODE = 'check_violation'; END IF;
  -- T-198: a VIP grant holds the subscription row while it voids and inserts, so this read sees it or the grant sees this invoice.
  IF EXISTS (SELECT 1 FROM public."store_vip" x WHERE x."store_id" = NEW."store_id" AND x."ended_at" IS NULL AND (x."ends_at" IS NULL OR x."ends_at" > pg_catalog.now())) THEN
    RAISE EXCEPTION 'a VIP store gets no invoice' USING ERRCODE = 'check_violation';
  END IF;
  v_start := (s."billing_anchor_date" + (NEW."period_index" * INTERVAL '1 month'))::date;
  v_end := (s."billing_anchor_date" + ((NEW."period_index" + NEW."term_months") * INTERVAL '1 month'))::date;
  IF NEW."period_start" <> v_start OR NEW."period_end" <> v_end THEN
    RAISE EXCEPTION 'the period does not follow the billing period formula for this subscription anchor' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO p FROM public."subscription_plan" WHERE "id" = NEW."plan_id";
  IF NOT FOUND OR p."effective_from" > pg_catalog.now()
     OR EXISTS (SELECT 1 FROM public."subscription_plan" q WHERE q."plan_code" = p."plan_code" AND q."effective_from" > p."effective_from" AND q."effective_from" <= pg_catalog.now()) THEN
    RAISE EXCEPTION 'the invoice must use the plan version in force now' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v_internal AND (NEW."kind" <> 'subscription' OR NEW."source" <> 'seller' OR NEW."status" <> 'pending' OR NEW."paid_at" IS NOT NULL OR NEW."settlement_source" IS NOT NULL
                         OR NEW."settlement_ref" IS NOT NULL OR NEW."settled_by" IS NOT NULL OR NEW."coverage_applied_at" IS NOT NULL OR NEW."voided_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'a seller can only start a pending subscription invoice' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."kind" = 'subscription' THEN
    IF NEW."status" <> 'pending' OR NEW."coverage_applied_at" IS NOT NULL THEN
      RAISE EXCEPTION 'a subscription invoice starts pending and uncovered' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."dpp_idr" IS DISTINCT FROM (CASE NEW."term_months" WHEN 1 THEN p."monthly_dpp_idr" WHEN 3 THEN p."dpp_3m_idr" WHEN 6 THEN p."dpp_6m_idr" WHEN 12 THEN p."dpp_12m_idr" END) OR NEW."ppn_enabled" <> p."ppn_enabled" THEN
      RAISE EXCEPTION 'the invoice amounts must be the plan version snapshot' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."ppn_enabled" THEN
      d := (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date;
      SELECT * INTO v FROM public."tax_policy_version" t
       WHERE t."id" = NEW."tax_policy_version_id" AND t."tax_type_code" = 'vat_output' AND t."category_code" = 'subscription' AND t."status" = 'confirmed' AND t."rate_method" = 'per_payment'
         AND t."effective_from" <= d AND (t."effective_to" IS NULL OR d < t."effective_to");
      IF NOT FOUND OR pg_catalog.jsonb_array_length(v."brackets") <> 1 OR (v."brackets" -> 0 ->> 'up_to_idr') IS NOT NULL THEN
        RAISE EXCEPTION 'the PPN snapshot needs the effective flat vat_output policy' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW."ppn_rate_bps" <> (v."brackets" -> 0 ->> 'rate_bps')::integer THEN
        RAISE EXCEPTION 'the PPN rate snapshot does not match the policy' USING ERRCODE = 'check_violation';
      END IF;
      v_base := NEW."dpp_idr"::numeric * v."base_fraction_bps" / 10000;
      v_base := CASE v."rounding" WHEN 'floor' THEN pg_catalog.floor(v_base) WHEN 'ceil' THEN pg_catalog.ceil(v_base) ELSE pg_catalog.floor(v_base + 0.5) END;
      v_tax := v_base * NEW."ppn_rate_bps" / 10000;
      v_tax := CASE v."rounding" WHEN 'floor' THEN pg_catalog.floor(v_tax) WHEN 'ceil' THEN pg_catalog.ceil(v_tax) ELSE pg_catalog.floor(v_tax + 0.5) END;
      IF NEW."ppn_idr" <> v_tax THEN
        RAISE EXCEPTION 'the PPN amount does not match the effective policy' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  ELSIF NOT v_internal THEN
    RAISE EXCEPTION 'only the platform grants comp coverage' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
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
  IF OLD."status" = 'paid' AND (NEW."status" <> 'paid' OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at" OR NEW."settlement_source" IS DISTINCT FROM OLD."settlement_source") THEN
    RAISE EXCEPTION 'a paid invoice is never changed or regressed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."coverage_applied_at" IS NOT NULL AND NEW."coverage_applied_at" IS DISTINCT FROM OLD."coverage_applied_at" THEN
    RAISE EXCEPTION 'coverage is applied once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "subscription_event_writer"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'subscription_invoice' THEN
    INSERT INTO public."subscription_event" ("store_id", "kind", "invoice_id", "to_status", "actor", "detail")
      VALUES (NEW."store_id", 'invoice_created', NEW."id", NEW."status", NEW."created_by",
              pg_catalog.jsonb_build_object('kind', NEW."kind", 'source', NEW."source", 'periodIndex', NEW."period_index", 'termMonths', NEW."term_months", 'totalIdr', NEW."total_idr", 'number', NEW."number"));
  ELSE
    INSERT INTO public."subscription_event" ("store_id", "kind", "invoice_id", "attempt_id", "to_status", "actor", "detail")
      VALUES (NEW."store_id", 'attempt_created', NEW."invoice_id", NEW."id", NEW."status", NEW."created_by",
              pg_catalog.jsonb_build_object('channel', NEW."channel_code", 'totalIdr', NEW."total_idr", 'reference', NEW."local_reference"));
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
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
  IF OLD."current_period_end" IS NOT NULL AND NEW."current_period_end" < OLD."current_period_end" THEN
    RAISE EXCEPTION 'covered time never moves backwards' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION reset_demo_billing(p_store_ids bigint[]) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ids bigint[];
  v_total bigint := 0;
  v_n bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace = pg_catalog.pg_my_temp_schema() AND c.relname LIKE 'pg\_%') THEN
    RAISE EXCEPTION 'reset refused: a temporary relation shadows a system catalog' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pg_catalog.array_agg(s.id) INTO v_ids FROM public.store s WHERE s.id = ANY (p_store_ids) AND s.slug LIKE 'demo-%';
  IF v_ids IS NULL THEN RETURN 0; END IF;
  PERFORM pg_catalog.set_config('bukalaris.billing_evidence_reset', 'demo', true);
  DELETE FROM public.subscription_event WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_notice WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_payment_callback WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_payment_attempt WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_invoice WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.store_vip WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.store_subscription WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  PERFORM pg_catalog.set_config('bukalaris.billing_evidence_reset', '', true);
  RETURN v_total;
END
$$;--> statement-breakpoint

-- ── Replacing an unpaid invoice (another term, a VIP grant, a longer trial) ────────────────────────────────────────────────────────────────
-- The app role holds no UPDATE on invoices. This voids the unpaid invoices of the caller's own store (app_store_id(), never an argument), except the ones that already
-- have the wanted term, and says why it refuses: `attempt_live` while an online payment could still take money, `approval_open` while a recorded transfer waits for
-- its second person. The caller creates the new invoice in the same transaction. Locks: subscription, invoices; an attempt being inserted holds its invoice row.
CREATE FUNCTION public.subscription_void_pending(p_reason text, p_actor text, p_keep_term integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_store bigint := public.app_store_id();
  v_ids uuid[];
  v_id uuid;
  v_index integer;
BEGIN
  IF v_store IS NULL OR p_reason NOT IN ('term_changed', 'vip', 'trial_extended', 'lapsed') OR nullif(pg_catalog.btrim(p_actor), '') IS NULL THEN
    RAISE EXCEPTION 'a store, a known reason and an actor are needed' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_reason NOT IN ('term_changed', 'lapsed') AND NOT pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') AND NOT pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER') THEN
    RAISE EXCEPTION 'a seller only changes the term or closes a lapsed invoice' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.store_subscription WHERE store_id = v_store FOR UPDATE;
  IF p_reason = 'lapsed' THEN
    -- An unpaid invoice ends with its first period (D-20, no back-billing), as the hourly cycle closes it; the clock is the database's.
    FOR v_id, v_index IN
      UPDATE public.subscription_invoice i SET status = 'void', voided_at = pg_catalog.now(), void_reason = 'lapsed' FROM public.store_subscription s
       WHERE i.store_id = v_store AND s.store_id = v_store AND i.kind = 'subscription' AND i.status = 'pending'
         AND (s.billing_anchor_date + (i.period_index + 1) * INTERVAL '1 month')::date <= (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date
      RETURNING i.id, i.period_index
    LOOP
      INSERT INTO public.subscription_event (store_id, kind, invoice_id, from_status, to_status, actor, detail)
        VALUES (v_store, 'invoice_lapsed', v_id, 'pending', 'void', p_actor, pg_catalog.jsonb_build_object('periodIndex', v_index));
    END LOOP;
    RETURN 'ok';
  END IF;
  -- Not before the branch above: a seller who pays goes on to insert an attempt, and one who holds the invoice deadlocks with one who already inserted.
  PERFORM 1 FROM public.subscription_invoice WHERE store_id = v_store AND status = 'pending' ORDER BY period_index FOR UPDATE;
  SELECT pg_catalog.array_agg(i.id) INTO v_ids FROM public.subscription_invoice i
   WHERE i.store_id = v_store AND i.kind = 'subscription' AND i.status = 'pending' AND (p_keep_term IS NULL OR i.term_months <> p_keep_term);
  IF v_ids IS NULL THEN RETURN 'ok'; END IF;
  IF EXISTS (SELECT 1 FROM public.subscription_payment_attempt a WHERE a.invoice_id = ANY (v_ids) AND a.status IN ('pending', 'unknown') AND a.request_state <> 'failed'
               AND (a.request_state <> 'accepted' OR a.expires_at > pg_catalog.now())) THEN
    RETURN 'attempt_live';
  END IF;
  IF EXISTS (SELECT 1 FROM public.approval_request r WHERE r.action_key = 'billing.mark_paid' AND r.target_id = ANY (v_ids::text[]) AND r.status IN ('pending', 'approved') AND r.expires_at > pg_catalog.now()) THEN
    RETURN 'approval_open';
  END IF;
  UPDATE public.subscription_invoice SET status = 'void', voided_at = pg_catalog.now(), void_reason = p_reason WHERE id = ANY (v_ids);
  INSERT INTO public.subscription_event (store_id, kind, invoice_id, from_status, to_status, actor, detail)
    SELECT v_store, 'invoice_voided', x, 'pending', 'void', p_actor, pg_catalog.jsonb_build_object('reason', p_reason) FROM pg_catalog.unnest(v_ids) x;
  RETURN 'ok';
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.subscription_void_pending(text, text, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.subscription_void_pending(text, text, integer) TO bukalaris_app, bukalaris_platform;--> statement-breakpoint

-- ── The owner's decision of 2026-12-25 ───────────────────────────────────────────────────────────────────────────────────────────────────
-- PPN 11% on top of the price, paid by the subscribing seller. A flat rate on the whole price; confirmed as the owner's decision, not by a tax adviser. A policy that is
-- already in force stays (somebody confirmed it in the console); then the new plan version uses that one.
DO $$
DECLARE d date := (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date; v bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.billing_effective_vat(d)) THEN
    INSERT INTO public.tax_policy_version (tax_type_code, category_code, version, status, effective_from, effective_to, tax_label, source_citation, base_fraction_bps, rate_method, brackets, rounding, recognition_event, identity_kinds_accepted, authored_by)
      SELECT 'vat_output', 'subscription', coalesce(max(p.version), 0) + 1, 'draft', d, min(p.effective_from) FILTER (WHERE p.status = 'confirmed' AND p.effective_from > d),
             'PPN 11%', 'Keputusan pemilik 2026-12-25: PPN 11% di atas harga, dibayar penjual yang berlangganan. Belum dikonfirmasi konsultan pajak.', 10000, 'per_payment',
             '[{"up_to_idr": null, "rate_bps": 1100}]'::jsonb, 'half_up', 'invoice_created', ARRAY['npwp'], 'system:migration'
        FROM public.tax_policy_version p WHERE p.tax_type_code = 'vat_output' AND p.category_code = 'subscription'
      RETURNING id INTO v;
    UPDATE public.tax_policy_version SET status = 'submitted' WHERE id = v;
    UPDATE public.tax_policy_version SET status = 'confirmed', confirmed_by = 'system:migration', confirmed_at = pg_catalog.now(), confirmation_basis = 'owner_decision' WHERE id = v;
  END IF;
END $$;--> statement-breakpoint
INSERT INTO public.subscription_plan (plan_code, version, effective_from, monthly_dpp_idr, dpp_3m_idr, dpp_6m_idr, dpp_12m_idr, trial_days, grace_days, ppn_enabled, reason, created_by)
  SELECT 'all_feature', max(version) + 1, now(), 125000, 360000, 690000, 1250000, 14, 3, true,
         'Keputusan pemilik 2026-12-25: Rp125.000 per toko per bulan sebelum PPN, 3 bulan Rp360.000, 6 bulan Rp690.000, 12 bulan Rp1.250.000, PPN 11% ditambahkan, trial 14 hari, grace 3 hari', 'system:migration'
    FROM public.subscription_plan WHERE plan_code = 'all_feature';
