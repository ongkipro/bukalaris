CREATE TABLE "subscription_faktur" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "subscription_faktur_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"invoice_id" uuid NOT NULL,
	"faktur_number" text NOT NULL,
	"faktur_date" date NOT NULL,
	"tax_identity_id" bigint,
	"status" text DEFAULT 'issued' NOT NULL,
	"recorded_by" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" text,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	CONSTRAINT "subscription_faktur_faktur_number_unique" UNIQUE("faktur_number"),
	CONSTRAINT "subscription_faktur_number_chk" CHECK ("subscription_faktur"."faktur_number" ~ '^[0-9]{17}$'),
	CONSTRAINT "subscription_faktur_state_chk" CHECK ("subscription_faktur"."status" in ('issued','cancelled','replaced') and ("subscription_faktur"."status" = 'issued') = ("subscription_faktur"."ended_at" is null) and ("subscription_faktur"."status" = 'issued') = ("subscription_faktur"."ended_by" is null) and ("subscription_faktur"."status" = 'issued') = (nullif(btrim("subscription_faktur"."end_reason"), '') is null))
);
--> statement-breakpoint
ALTER TABLE "tax_identity" ADD COLUMN "registered_address_sealed" text;--> statement-breakpoint
ALTER TABLE "subscription_faktur" ADD CONSTRAINT "subscription_faktur_tax_identity_id_tax_identity_id_fk" FOREIGN KEY ("tax_identity_id") REFERENCES "public"."tax_identity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_faktur" ADD CONSTRAINT "subscription_faktur_invoice_fk" FOREIGN KEY ("store_id","invoice_id") REFERENCES "public"."subscription_invoice"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_faktur_issued_uq" ON "subscription_faktur" USING btree ("invoice_id") WHERE "subscription_faktur"."status" = 'issued';--> statement-breakpoint
CREATE INDEX "subscription_faktur_store_idx" ON "subscription_faktur" USING btree ("store_id","invoice_id");--> statement-breakpoint
ALTER TABLE "tax_identity" ADD CONSTRAINT "tax_identity_address" CHECK (("tax_identity"."registered_address_sealed" is not null) = ("tax_identity"."subject_kind" = 'store' and "tax_identity"."status" <> 'withdrawn'));--> statement-breakpoint

-- ===== T-202: the store's tax data, the faktur register and the corrected PPN policy (hand-written) =====

-- ── tax_identity: a sealed address, and a version named by a faktur is kept ───────────────────────────────────────────────────────────────
-- As 0012, plus `registered_address_sealed` and the second reference.
CREATE OR REPLACE FUNCTION public.tax_identity_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'identity cannot be deleted' USING ERRCODE = '42501'; END IF;
  IF (to_jsonb(NEW) - ARRAY['status','reviewed_by','reviewed_at','rejection_reason_code','id_sealed','registered_name_sealed','id_key_version','id_fingerprint','fingerprint_key_id','registered_address_sealed']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','reviewed_by','reviewed_at','rejection_reason_code','id_sealed','registered_name_sealed','id_key_version','id_fingerprint','fingerprint_key_id','registered_address_sealed']) THEN
    RAISE EXCEPTION 'identity versions immutable' USING ERRCODE = '42501';
  END IF;
  -- Review evidence changes only together with a status change (wave 2 review).
  IF NEW.status = OLD.status AND (NEW.reviewed_by, NEW.reviewed_at, NEW.rejection_reason_code) IS DISTINCT FROM (OLD.reviewed_by, OLD.reviewed_at, OLD.rejection_reason_code) THEN
    RAISE EXCEPTION 'review evidence changes only with a status change' USING ERRCODE = '42501';
  END IF;
  IF ROW(NEW.id_sealed,NEW.registered_name_sealed,NEW.id_key_version,NEW.id_fingerprint,NEW.fingerprint_key_id,NEW.registered_address_sealed)
     IS DISTINCT FROM ROW(OLD.id_sealed,OLD.registered_name_sealed,OLD.id_key_version,OLD.id_fingerprint,OLD.fingerprint_key_id,OLD.registered_address_sealed) THEN
    IF NEW.status = 'withdrawn' AND NEW.id_sealed IS NULL AND NEW.registered_name_sealed IS NULL AND NEW.id_key_version IS NULL AND NEW.id_fingerprint IS NULL AND NEW.fingerprint_key_id IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.tax_computation c WHERE c.tax_identity_id = OLD.id) OR EXISTS (SELECT 1 FROM public.subscription_faktur f WHERE f.tax_identity_id = OLD.id) THEN RAISE EXCEPTION 'referenced identity retained' USING ERRCODE = '23514'; END IF;
    ELSIF NOT (current_user = 'bukalaris_owner' AND NEW.id_key_version IS DISTINCT FROM OLD.id_key_version
      AND NEW.id_fingerprint IS NOT DISTINCT FROM OLD.id_fingerprint AND NEW.fingerprint_key_id IS NOT DISTINCT FROM OLD.fingerprint_key_id
      AND NEW.status = OLD.status) THEN RAISE EXCEPTION 'sealed identity immutable' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'submitted' AND NEW.status IN ('in_review','withdrawn','superseded')) OR
    (OLD.status = 'in_review' AND NEW.status IN ('approved','rejected')) OR
    (OLD.status = 'approved' AND NEW.status IN ('superseded','revoked')) OR
    (OLD.status IN ('superseded','rejected','revoked') AND NEW.status = 'withdrawn')) THEN
    RAISE EXCEPTION 'invalid identity transition' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

DROP FUNCTION public.tax_identity_reseal(bigint, text, text, text, text);--> statement-breakpoint

CREATE FUNCTION public.tax_identity_reseal(identity_id bigint, previous_key text, next_key text, identifier_envelope text, name_envelope text, address_envelope text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF next_key IS NULL OR next_key !~ '^[a-z0-9._:-]{1,64}$' THEN RAISE EXCEPTION 'invalid key id' USING ERRCODE = '22023'; END IF;
  UPDATE public.tax_identity SET id_key_version = next_key, id_sealed = identifier_envelope, registered_name_sealed = name_envelope, registered_address_sealed = address_envelope
    WHERE id = identity_id AND id_key_version = previous_key AND previous_key <> next_key;
  RETURN FOUND;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tax_identity_reseal(bigint, text, text, text, text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.tax_identity_reseal(bigint, text, text, text, text, text) TO bukalaris_platform;--> statement-breakpoint

-- The table's only policy is the affiliate's own row, so the app role sees no row of a store. These two functions are the seller's way in: both take the store from
-- app_store_id(), never from an argument, and the read gives the last four digits, never a sealed value.
CREATE FUNCTION public.store_tax_identity() RETURNS TABLE (r_id bigint, r_version integer, r_status text, r_payee_class text, r_id_kind text, r_id_last4 text, r_submitted_at timestamptz, r_request_key text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT t.id, t.version, t.status, t.payee_class, t.id_kind, t.id_last4, t.submitted_at, t.client_request_key
    FROM public.tax_identity t WHERE t.subject_kind = 'store' AND t.store_id = public.app_store_id() ORDER BY t.version DESC LIMIT 1
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.store_tax_identity() FROM PUBLIC, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.store_tax_identity() TO bukalaris_app;--> statement-breakpoint

CREATE FUNCTION public.store_tax_identity_submit(p_version integer, p_payee_class text, p_id_kind text, p_id_sealed text, p_key text, p_last4 text, p_fingerprint text, p_fingerprint_key text, p_name_sealed text, p_address_sealed text, p_request_key text, p_actor text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_store bigint := public.app_store_id(); v_latest integer; v_id bigint;
BEGIN
  IF v_store IS NULL OR NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = v_store AND m.user_id = p_actor AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store gives its tax data' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tax_identity:store:' || v_store, 0));
  v_latest := (SELECT coalesce(pg_catalog.max(t.version), 0) FROM public.tax_identity t WHERE t.store_id = v_store);
  -- The version is part of what the seal is bound to, so a number that is no longer the next one cannot be repaired here.
  IF p_version IS NULL OR p_version <> v_latest + 1 THEN RAISE EXCEPTION 'the tax data changed meanwhile' USING ERRCODE = 'serialization_failure'; END IF;
  FOR v_id IN UPDATE public.tax_identity SET status = 'superseded' WHERE store_id = v_store AND status IN ('submitted', 'approved') RETURNING id LOOP
    INSERT INTO public.tax_event (entity_kind, entity_id, event, actor_user_id) VALUES ('identity', v_id, 'superseded', p_actor);
  END LOOP;
  INSERT INTO public.tax_identity (subject_kind, store_id, version, payee_class, id_kind, id_sealed, id_key_version, id_last4, id_fingerprint, fingerprint_key_id, registered_name_sealed, registered_address_sealed, client_request_key)
    VALUES ('store', v_store, p_version, p_payee_class, p_id_kind, p_id_sealed, p_key, p_last4, p_fingerprint, p_fingerprint_key, p_name_sealed, p_address_sealed, p_request_key) RETURNING id INTO v_id;
  INSERT INTO public.tax_event (entity_kind, entity_id, event, actor_user_id, request_id) VALUES ('identity', v_id, 'submitted', p_actor, p_request_key);
  RETURN v_id;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.store_tax_identity_submit(integer, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.store_tax_identity_submit(integer, text, text, text, text, text, text, text, text, text, text, text) TO bukalaris_app;--> statement-breakpoint

-- ── The faktur register ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.subscription_faktur_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.billing_evidence_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a faktur record is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'issued' OR NEW.status NOT IN ('cancelled', 'replaced')
       OR (to_jsonb(NEW) - ARRAY['status', 'ended_by', 'ended_at', 'end_reason']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'ended_by', 'ended_at', 'end_reason']) THEN
      RAISE EXCEPTION 'a faktur record is only closed, once' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'issued' OR NOT EXISTS (SELECT 1 FROM public.subscription_invoice i WHERE i.id = NEW.invoice_id AND i.store_id = NEW.store_id AND i.kind = 'subscription' AND i.status = 'paid' AND i.ppn_idr > 0) THEN
    RAISE EXCEPTION 'a faktur belongs to a paid invoice with PPN' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.faktur_date > (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date THEN
    RAISE EXCEPTION 'a faktur date is not in the future' USING ERRCODE = 'check_violation';
  END IF;
  -- The row lock makes an erasure of this version wait, and tax_identity_guard then sees the faktur; the foreign key alone locks only the key.
  IF NEW.tax_identity_id IS NOT NULL THEN
    PERFORM 1 FROM public.tax_identity t WHERE t.id = NEW.tax_identity_id AND t.subject_kind = 'store' AND t.store_id = NEW.store_id AND t.status <> 'withdrawn' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'the tax data belongs to another store or was erased' USING ERRCODE = 'check_violation'; END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER subscription_faktur_guard BEFORE INSERT OR UPDATE OR DELETE ON public.subscription_faktur FOR EACH ROW EXECUTE FUNCTION public.subscription_faktur_guard();--> statement-breakpoint
ALTER TABLE public.subscription_faktur ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.subscription_faktur FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.subscription_faktur USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.subscription_faktur FROM bukalaris_app, bukalaris_platform;--> statement-breakpoint
-- The seller reads the number and the date, not who recorded it or why it was closed.
GRANT SELECT (store_id, invoice_id, faktur_number, faktur_date, status) ON public.subscription_faktur TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, INSERT ON public.subscription_faktur TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (status, ended_by, ended_at, end_reason) ON public.subscription_faktur TO bukalaris_platform;--> statement-breakpoint

-- As 0054, plus the faktur records of the demo stores.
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

-- ── The PPN policy of 0054, corrected ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- The tax point is the money arriving, not the invoice, and a private person is a buyer by NIK. A confirmed policy is immutable, so the one the migration itself wrote is
-- retired and a corrected version takes its place from today, at the same rate and rounding. A policy that a person confirmed is left alone. A retired version is not in force
-- on any date (billing_effective_vat reads confirmed ones), so its end date may lie one day ahead when both migrations run on the same day.
DO $$
DECLARE d date := (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date; o public.tax_policy_version%ROWTYPE; v bigint;
BEGIN
  FOR o IN SELECT * FROM public.tax_policy_version p WHERE p.tax_type_code = 'vat_output' AND p.category_code = 'subscription' AND p.status = 'confirmed'
             AND p.authored_by = 'system:migration' AND p.confirmed_by = 'system:migration' AND p.recognition_event = 'invoice_created' AND (p.effective_to IS NULL OR p.effective_to > d) LOOP
    UPDATE public.tax_policy_version SET status = 'retired', effective_to = greatest(d, o.effective_from + 1) WHERE id = o.id;
    INSERT INTO public.tax_policy_version (tax_type_code, category_code, version, status, effective_from, effective_to, tax_label, source_citation, base_fraction_bps, rate_method, brackets, rounding, recognition_event, identity_kinds_accepted, authored_by, supersedes_version_id)
      SELECT o.tax_type_code, o.category_code, max(p.version) + 1, 'draft', greatest(d, o.effective_from), o.effective_to, o.tax_label,
             'Keputusan pemilik 2026-12-25: PPN 11% di atas harga, dibayar penjual yang berlangganan. PMK 131/2024 Pasal 3: 12% x DPP nilai lain (11/12 harga), hasilnya sama dengan 11% x harga untuk harga kelipatan Rp100. Terutang saat uang masuk. Belum dikonfirmasi konsultan pajak.',
             o.base_fraction_bps, o.rate_method, o.brackets, o.rounding, 'payment_confirmed', ARRAY['npwp', 'nik'], 'system:migration', o.id
        FROM public.tax_policy_version p WHERE p.tax_type_code = o.tax_type_code AND p.category_code = o.category_code
      RETURNING id INTO v;
    UPDATE public.tax_policy_version SET status = 'submitted' WHERE id = v;
    UPDATE public.tax_policy_version SET status = 'confirmed', confirmed_by = 'system:migration', confirmed_at = pg_catalog.now(), confirmation_basis = 'owner_decision' WHERE id = v;
  END LOOP;
END $$;
