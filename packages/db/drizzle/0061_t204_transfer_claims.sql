CREATE TABLE "subscription_transfer_claim" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "subscription_transfer_claim_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"invoice_id" uuid NOT NULL,
	"transfer_date" date NOT NULL,
	"sender_name" text,
	"status" text DEFAULT 'open' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" text,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	CONSTRAINT "subscription_transfer_claim_name_chk" CHECK (("subscription_transfer_claim"."sender_name" is null and "subscription_transfer_claim"."status" <> 'open') or length(btrim("subscription_transfer_claim"."sender_name")) between 2 and 100),
	CONSTRAINT "subscription_transfer_claim_state_chk" CHECK ("subscription_transfer_claim"."status" in ('open','recorded','not_found','handled') and ("subscription_transfer_claim"."status" = 'open') = ("subscription_transfer_claim"."ended_at" is null) and ("subscription_transfer_claim"."status" = 'open') = ("subscription_transfer_claim"."ended_by" is null) and ("subscription_transfer_claim"."status" in ('not_found','handled')) = (nullif(btrim("subscription_transfer_claim"."end_reason"), '') is not null))
);
--> statement-breakpoint
CREATE TABLE "subscription_transfer_correction" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "subscription_transfer_correction_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"invoice_id" uuid NOT NULL,
	"approval_id" bigint NOT NULL,
	"reason" text NOT NULL,
	"corrected_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"settlement_ref" text NOT NULL,
	"settled_by" text NOT NULL,
	"coverage_applied_at" timestamp with time zone NOT NULL,
	"covered_until" timestamp with time zone NOT NULL,
	"restored_start" timestamp with time zone,
	"restored_until" timestamp with time zone,
	CONSTRAINT "subscription_transfer_correction_invoice_id_unique" UNIQUE("invoice_id"),
	CONSTRAINT "subscription_transfer_correction_approval_id_unique" UNIQUE("approval_id"),
	CONSTRAINT "subscription_transfer_correction_reason_chk" CHECK (length(btrim("subscription_transfer_correction"."reason")) between 5 and 500),
	CONSTRAINT "subscription_transfer_correction_period_chk" CHECK (("subscription_transfer_correction"."restored_start" is null) = ("subscription_transfer_correction"."restored_until" is null) and ("subscription_transfer_correction"."restored_until" is null or "subscription_transfer_correction"."restored_until" < "subscription_transfer_correction"."covered_until"))
);
--> statement-breakpoint
ALTER TABLE "subscription_transfer_claim" ADD CONSTRAINT "subscription_transfer_claim_invoice_fk" FOREIGN KEY ("store_id","invoice_id") REFERENCES "public"."subscription_invoice"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_transfer_correction" ADD CONSTRAINT "subscription_transfer_correction_approval_id_approval_request_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approval_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_transfer_correction" ADD CONSTRAINT "subscription_transfer_correction_invoice_fk" FOREIGN KEY ("store_id","invoice_id") REFERENCES "public"."subscription_invoice"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_transfer_claim_open_uq" ON "subscription_transfer_claim" USING btree ("invoice_id") WHERE "subscription_transfer_claim"."status" = 'open';--> statement-breakpoint
CREATE INDEX "subscription_transfer_claim_store_idx" ON "subscription_transfer_claim" USING btree ("store_id","invoice_id");--> statement-breakpoint
CREATE INDEX "subscription_transfer_correction_store_idx" ON "subscription_transfer_correction" USING btree ("store_id","id");--> statement-breakpoint

-- ===== T-204 G-03, G-06: a seller's "Saya sudah transfer", and taking back a transfer recorded by mistake (hand-written) =====

INSERT INTO public.four_eyes_rule (action_key, capability, phase, max_validity, active) VALUES ('billing.correct_transfer', 'billing.manage', 'P1', interval '24 hours', true);--> statement-breakpoint

-- ── subscription_transfer_claim: the seller states it, the team ends it, once ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.subscription_transfer_claim_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.billing_evidence_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a transfer claim is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW.id, NEW.store_id, NEW.invoice_id, NEW.created_by, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.invoice_id, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a transfer claim stays with its invoice' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'open' THEN
    IF NEW.sender_name IS NOT NULL OR (to_jsonb(NEW) - 'sender_name') IS DISTINCT FROM (to_jsonb(OLD) - 'sender_name') THEN
      RAISE EXCEPTION 'of an ended claim only the sender name is erased' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'open' THEN
    IF (NEW.transfer_date, NEW.sender_name) IS DISTINCT FROM (OLD.transfer_date, OLD.sender_name) THEN
      RAISE EXCEPTION 'ending a claim does not change what the seller said' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'recorded' AND NOT EXISTS (SELECT 1 FROM public.subscription_invoice i WHERE i.id = NEW.invoice_id AND i.status = 'paid' AND i.settlement_source = 'bookkeeping') THEN
      RAISE EXCEPTION 'a claim is recorded only with the transfer itself' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'handled' AND EXISTS (SELECT 1 FROM public.subscription_invoice i WHERE i.id = NEW.invoice_id AND i.status = 'pending') THEN
      RAISE EXCEPTION 'a claim on an unpaid invoice is recorded or not found' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER subscription_transfer_claim_guard BEFORE UPDATE OR DELETE ON public.subscription_transfer_claim FOR EACH ROW EXECUTE FUNCTION public.subscription_transfer_claim_guard();--> statement-breakpoint
ALTER TABLE public.subscription_transfer_claim ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.subscription_transfer_claim FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.subscription_transfer_claim USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.subscription_transfer_claim FROM bukalaris_app, bukalaris_platform;--> statement-breakpoint
-- The seller reads its own statement and the answer, not who answered. Nobody inserts but the function below.
GRANT SELECT (id, store_id, invoice_id, transfer_date, sender_name, status, created_at, updated_at, ended_at, end_reason) ON public.subscription_transfer_claim TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.subscription_transfer_claim TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (status, ended_by, ended_at, end_reason, sender_name) ON public.subscription_transfer_claim TO bukalaris_platform;--> statement-breakpoint

-- The store comes from app_store_id(), never from an argument. Under the subscription lock, as recording, voiding and changing the term are: a claim never lands on an invoice
-- that one of those just ended, and each of those sees the claim. It touches the claim alone: no status, period or amount.
CREATE FUNCTION public.subscription_claim_transfer(p_invoice uuid, p_date date, p_sender text, p_actor text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_store bigint := public.app_store_id(); v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  IF v_store IS NULL OR NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = v_store AND m.user_id = p_actor AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store says a transfer was sent' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_date IS NULL OR p_date > v_today OR p_date < v_today - 90 THEN
    RAISE EXCEPTION 'the transfer date is within the last 90 days' USING ERRCODE = 'check_violation';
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
REVOKE ALL ON FUNCTION public.subscription_claim_transfer(uuid, date, text, text) FROM PUBLIC, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.subscription_claim_transfer(uuid, date, text, text) TO bukalaris_app;--> statement-breakpoint

-- The sender's name is erased 90 days after the claim ended, the period of a proof of transfer (D-33). `row_filter` false: the generic purge deletes no row, the cleanup
-- command erases the name.
INSERT INTO public.retention_class (class, table_name, time_column, row_filter) VALUES ('transfer_claim_sender', 'subscription_transfer_claim', 'ended_at', 'false');--> statement-breakpoint
INSERT INTO public.retention_policy (class, period_days) VALUES ('transfer_claim_sender', 90);--> statement-breakpoint
INSERT INTO public.retention_policy_event (class, period_days, actor_user_id, reason)
  VALUES ('transfer_claim_sender', 90, 'migration:T-204', 'The sender name of a subscription transfer is erased 90 days after the claim ended, as a proof of transfer (D-33)');--> statement-breakpoint

-- As 0054, plus: an open claim holds the invoice like a recorded transfer that waits for its second person (never a lapse, so no claim stops the hourly cycle), and the
-- unpaid invoice after a corrected one goes with it.
CREATE OR REPLACE FUNCTION public.subscription_void_pending(p_reason text, p_actor text, p_keep_term integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_store bigint := public.app_store_id();
  v_ids uuid[];
  v_id uuid;
  v_index integer;
BEGIN
  IF v_store IS NULL OR p_reason NOT IN ('term_changed', 'vip', 'trial_extended', 'lapsed', 'transfer_corrected') OR nullif(pg_catalog.btrim(p_actor), '') IS NULL THEN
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
  IF EXISTS (SELECT 1 FROM public.subscription_transfer_claim c WHERE c.invoice_id = ANY (v_ids) AND c.status = 'open') THEN
    RETURN 'claim_open';
  END IF;
  UPDATE public.subscription_invoice SET status = 'void', voided_at = pg_catalog.now(), void_reason = p_reason WHERE id = ANY (v_ids);
  INSERT INTO public.subscription_event (store_id, kind, invoice_id, from_status, to_status, actor, detail)
    SELECT v_store, 'invoice_voided', x, 'pending', 'void', p_actor, pg_catalog.jsonb_build_object('reason', p_reason) FROM pg_catalog.unnest(v_ids) x;
  RETURN 'ok';
END $$;--> statement-breakpoint

-- ── subscription_transfer_correction: the one way out of `paid` ───────────────────────────────────────────────────────────────────────────
-- BEFORE: every condition, and what is undone comes from the database, whatever the caller sent. AFTER: the invoice and the covered time, together.
CREATE FUNCTION public.subscription_transfer_correction_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  i public.subscription_invoice%ROWTYPE;
  s public.store_subscription%ROWTYPE;
  v_before jsonb;
BEGIN
  IF TG_WHEN = 'AFTER' THEN
    UPDATE public.subscription_invoice SET status = 'void', voided_at = NEW.created_at, void_reason = 'transfer_corrected', paid_at = NULL, settlement_source = NULL, settlement_ref = NULL, settled_by = NULL, coverage_applied_at = NULL
     WHERE id = NEW.invoice_id;
    -- Without covered time the store is where it began; the service derives the state of today right after.
    UPDATE public.store_subscription SET current_period_start = NEW.restored_start, current_period_end = NEW.restored_until, updated_at = NEW.created_at,
        status = CASE WHEN NEW.restored_until IS NULL THEN 'trial' ELSE status END, past_due_at = CASE WHEN NEW.restored_until IS NULL THEN NULL ELSE past_due_at END, grace_ends_at = CASE WHEN NEW.restored_until IS NULL THEN NULL ELSE grace_ends_at END
     WHERE store_id = NEW.store_id;
    RETURN NULL;
  END IF;
  SELECT * INTO s FROM public.store_subscription WHERE store_id = NEW.store_id FOR UPDATE;
  SELECT * INTO i FROM public.subscription_invoice WHERE id = NEW.invoice_id AND store_id = NEW.store_id FOR UPDATE;
  IF i.id IS NULL OR i.kind <> 'subscription' OR i.status <> 'paid' OR i.settlement_source <> 'bookkeeping' OR i.coverage_applied_at IS NULL THEN
    RAISE EXCEPTION 'only a recorded bank transfer is corrected' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.approval_request r WHERE r.id = NEW.approval_id AND r.action_key = 'billing.correct_transfer' AND r.target_id = i.id::text AND r.status = 'executed') THEN
    RAISE EXCEPTION 'a correction needs its own approval' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM public.subscription_faktur f WHERE f.invoice_id = i.id) THEN
    RAISE EXCEPTION 'an invoice that ever had a faktur is not corrected' USING ERRCODE = 'check_violation';
  END IF;
  IF s.current_period_end IS DISTINCT FROM (i.period_end::timestamp AT TIME ZONE 'Asia/Jakarta')
     OR EXISTS (SELECT 1 FROM public.subscription_invoice n WHERE n.store_id = i.store_id AND n.status <> 'void' AND n.period_index > i.period_index)
     OR EXISTS (SELECT 1 FROM public.store_vip v WHERE v.store_id = i.store_id AND (v.ended_at IS NULL OR v.granted_at >= i.coverage_applied_at)) THEN
    RAISE EXCEPTION 'only the latest covered period is corrected' USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.detail -> 'before' INTO v_before FROM public.subscription_event e WHERE e.invoice_id = i.id AND e.kind = 'coverage_applied';
  IF v_before IS NULL THEN RAISE EXCEPTION 'the covered time before this transfer is not known' USING ERRCODE = 'check_violation'; END IF;
  NEW.created_at := pg_catalog.now();
  NEW.paid_at := i.paid_at; NEW.settlement_ref := i.settlement_ref; NEW.settled_by := i.settled_by; NEW.coverage_applied_at := i.coverage_applied_at;
  NEW.covered_until := s.current_period_end; NEW.restored_start := (v_before ->> 'start')::timestamptz; NEW.restored_until := (v_before ->> 'until')::timestamptz;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER subscription_transfer_correction_guard BEFORE INSERT ON public.subscription_transfer_correction FOR EACH ROW EXECUTE FUNCTION public.subscription_transfer_correction_guard();--> statement-breakpoint
CREATE TRIGGER subscription_transfer_correction_apply AFTER INSERT ON public.subscription_transfer_correction FOR EACH ROW EXECUTE FUNCTION public.subscription_transfer_correction_guard();--> statement-breakpoint
CREATE TRIGGER subscription_transfer_correction_append_only BEFORE UPDATE OR DELETE ON public.subscription_transfer_correction FOR EACH ROW EXECUTE FUNCTION public.subscription_evidence_guard();--> statement-breakpoint
ALTER TABLE public.subscription_transfer_correction ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.subscription_transfer_correction FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.subscription_transfer_correction USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.subscription_transfer_correction FROM bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT ON public.subscription_transfer_correction TO bukalaris_platform;--> statement-breakpoint

-- As 0058, plus the one exception each: inside the transaction that wrote the correction (`created_at` is that transaction's clock, set by the guard above).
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
  IF OLD."current_period_end" IS NOT NULL AND (NEW."current_period_end" IS NULL OR NEW."current_period_end" < OLD."current_period_end") THEN
    IF NOT EXISTS (SELECT 1 FROM public."subscription_transfer_correction" c JOIN public."subscription_invoice" i ON i."id" = c."invoice_id" AND i."status" = 'void'
                    WHERE c."store_id" = OLD."store_id" AND c."created_at" = pg_catalog.now() AND c."covered_until" = OLD."current_period_end"
                      AND c."restored_start" IS NOT DISTINCT FROM NEW."current_period_start" AND c."restored_until" IS NOT DISTINCT FROM NEW."current_period_end") THEN
      RAISE EXCEPTION 'covered time never moves backwards' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- As 0057, plus the claims and corrections of the demo stores.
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
  DELETE FROM public.subscription_faktur WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_transfer_claim WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.subscription_transfer_correction WHERE store_id = ANY (v_ids);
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
$$;
