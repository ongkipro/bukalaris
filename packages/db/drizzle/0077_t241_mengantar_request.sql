-- T-241 (ADR-0018, D-134): a store may ask Bukalaris to open its Mengantar account. Additive: the version before it never reads the new tables or columns.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "store_mengantar_consent" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_mengantar_consent_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"text_version" integer NOT NULL,
	"account_name" text NOT NULL,
	"account_email" text NOT NULL,
	"account_phone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_mengantar_consent_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "store_mengantar_consent_values_chk" CHECK ("store_mengantar_consent"."text_version" > 0 and length(btrim("store_mengantar_consent"."account_name")) >= 3 and length("store_mengantar_consent"."account_name") <= 100 and length("store_mengantar_consent"."account_email") between 3 and 254 and "store_mengantar_consent"."account_phone" ~ '^628[0-9]{7,12}$')
);
--> statement-breakpoint
CREATE TABLE "store_mengantar_request" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_mengantar_request_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"environment" text NOT NULL,
	"external_id" text NOT NULL,
	"consent_id" bigint NOT NULL,
	"step_up_ref" uuid NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"generation" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"next_try_at" timestamp with time zone,
	"result_code" text,
	"result_field" text,
	"provider_account_id" text,
	"connected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_mengantar_request_external_uq" UNIQUE("external_id"),
	CONSTRAINT "store_mengantar_request_consent_uq" UNIQUE("consent_id"),
	CONSTRAINT "store_mengantar_request_step_up_uq" UNIQUE("step_up_ref"),
	CONSTRAINT "store_mengantar_request_external_chk" CHECK ("store_mengantar_request"."environment" in ('sandbox', 'production') and "store_mengantar_request"."external_id" ~ ('^bukalaris:' || "store_mengantar_request"."environment" || ':[0-9a-f-]{36}$')),
	CONSTRAINT "store_mengantar_request_state_chk" CHECK ("store_mengantar_request"."state" in ('queued', 'unknown', 'key_pending', 'restricted', 'connected', 'email_taken', 'needs_input', 'cancelled', 'closed')),
	CONSTRAINT "store_mengantar_request_values_chk" CHECK ("store_mengantar_request"."attempts" >= 0 and "store_mengantar_request"."generation" >= 0 and coalesce("store_mengantar_request"."result_code", 'x') ~ '^[a-z_]{1,40}$' and coalesce("store_mengantar_request"."result_field", 'name') in ('name', 'email', 'phone') and coalesce("store_mengantar_request"."provider_account_id", 'x') ~ '^\S{1,100}$'),
	CONSTRAINT "store_mengantar_request_account_chk" CHECK (("store_mengantar_request"."state" not in ('key_pending', 'connected') or "store_mengantar_request"."provider_account_id" is not null) and ("store_mengantar_request"."state" = 'connected') = ("store_mengantar_request"."connected_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "provider_live_setting" ADD COLUMN "account_requests_open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_live_setting" ADD COLUMN "account_requests_blocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_shipping_account" ADD COLUMN "connected_via" text DEFAULT 'own_key' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_mengantar_consent" ADD CONSTRAINT "store_mengantar_consent_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_mengantar_request" ADD CONSTRAINT "store_mengantar_request_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_mengantar_request" ADD CONSTRAINT "store_mengantar_request_consent_fk" FOREIGN KEY ("store_id","consent_id") REFERENCES "public"."store_mengantar_consent"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_mengantar_request_open_uq" ON "store_mengantar_request" USING btree ("store_id","environment") WHERE "store_mengantar_request"."state" in ('queued', 'unknown', 'key_pending', 'restricted');--> statement-breakpoint
CREATE UNIQUE INDEX "store_mengantar_request_account_uq" ON "store_mengantar_request" USING btree ("environment","provider_account_id") WHERE "store_mengantar_request"."provider_account_id" is not null;--> statement-breakpoint
ALTER TABLE "store_shipping_account" ADD CONSTRAINT "shipping_account_via_chk" CHECK ("store_shipping_account"."connected_via" = 'own_key' or ("store_shipping_account"."connected_via" = 'request' and "store_shipping_account"."kind" = 'seller_owned'));--> statement-breakpoint
-- ===== T-241 (ADR-0018 decisions 1, 4, 5, 7 and 8) =====
-- 1. Tenant tables under FORCE RLS. The seller login adds a consent and a request and reads neutral columns of the request only: never the account id, the lease or
--    the identity that was sent. The worker carries the request out. Nobody deletes a row but the owner-side demo reset below.
REVOKE ALL ON public.store_mengantar_consent, public.store_mengantar_request FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
ALTER TABLE public.store_mengantar_consent ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_mengantar_consent FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_mengantar_consent USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.store_mengantar_request ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_mengantar_request FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_mengantar_request USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT INSERT (store_id, user_id, text_version, account_name, account_email, account_phone), SELECT (id, store_id) ON public.store_mengantar_consent TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.store_mengantar_consent TO bukalaris_platform;--> statement-breakpoint
GRANT INSERT (store_id, environment, consent_id, step_up_ref), SELECT (id, store_id, environment, state, attempts, generation, next_try_at, result_code, result_field, created_at, updated_at), UPDATE (state, generation, updated_at) ON public.store_mengantar_request TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, UPDATE ON public.store_mengantar_request TO bukalaris_platform;--> statement-breakpoint
-- The seller login records that a pasted key is an own key; the worker may add the empty account row of a store that never had one.
GRANT UPDATE (connected_via) ON public.store_shipping_account TO bukalaris_app;--> statement-breakpoint
GRANT INSERT (store_id, kind, status, external_user_id, environment) ON public.store_shipping_account TO bukalaris_platform;--> statement-breakpoint

-- 2. The life of a request, for every login. Definer: the seller login may not read the consent or the account id this compares.
CREATE FUNCTION public.mengantar_request_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_app boolean := NOT (pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') OR pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER'));
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.shipping_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION '% is never deleted', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_TABLE_NAME = 'store_mengantar_consent' THEN
    RAISE EXCEPTION 'store_mengantar_consent is append-only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Random and made here, so an id never repeats, not in another database either.
    NEW.external_id := 'bukalaris:' || NEW.environment || ':' || pg_catalog.gen_random_uuid()::text;
    IF NEW.state <> 'queued' OR NEW.attempts <> 0 OR NEW.generation <> 0 OR NEW.lease_until IS NOT NULL OR NEW.provider_account_id IS NOT NULL OR NEW.result_code IS NOT NULL THEN
      RAISE EXCEPTION 'a request starts queued' USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- The consent and the step-up of the same owner, both of this transaction, for the verified login e-mail of that owner.
    IF NOT EXISTS (SELECT 1 FROM public.store_mengantar_consent c
                     JOIN public."user" u ON u.id = c.user_id AND u.email = c.account_email AND u.email_verified
                     JOIN public.membership m ON m.store_id = c.store_id AND m.user_id = c.user_id AND m.role = 'owner'
                     JOIN public.store_step_up_proof pr ON pr.id = NEW.step_up_ref AND pr.store_id = c.store_id AND pr.user_id = c.user_id
                    WHERE c.store_id = NEW.store_id AND c.id = NEW.consent_id AND c.created_at = pg_catalog.now()
                      AND pr.action_key = 'integrations.provider_key' AND pr.subject_kind = 'store' AND pr.subject_id = 'mengantar_request' AND pr.consumed_at = pg_catalog.now()) THEN
      RAISE EXCEPTION 'a request needs the consent and step-up of the owner, for the verified e-mail' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  -- What is sent never changes: the external id, and through the consent the name, e-mail and phone. A repeat asks for the same account.
  IF (NEW.id, NEW.store_id, NEW.environment, NEW.external_id, NEW.consent_id, NEW.step_up_ref, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.environment, OLD.external_id, OLD.consent_id, OLD.step_up_ref, OLD.created_at)
     OR (OLD.provider_account_id IS NOT NULL AND NEW.provider_account_id IS DISTINCT FROM OLD.provider_account_id) THEN
    RAISE EXCEPTION 'the identity of a request is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.state IN ('connected', 'email_taken', 'needs_input', 'cancelled', 'closed') THEN
    RAISE EXCEPTION 'a finished request does not change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.generation < OLD.generation OR (NEW.state IN ('cancelled', 'closed') AND NEW.generation = OLD.generation) THEN
    RAISE EXCEPTION 'the generation of a request only grows' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- From `queued` the way leads over `unknown`, written before a call. A request with an account, or one that waits for a person, never looks as if it had none.
  IF (OLD.state = 'queued' AND NEW.state NOT IN ('queued', 'unknown', 'cancelled', 'closed')) OR (OLD.state = 'queued' AND NEW.state = 'unknown' AND NEW.attempts <= OLD.attempts)
     OR (OLD.state = 'restricted' AND NEW.state NOT IN ('restricted', 'closed')) OR NEW.attempts < OLD.attempts - 1
     OR (NEW.state = 'cancelled' AND (OLD.state <> 'queued' OR OLD.attempts <> 0))
     OR (NEW.state = 'connected' AND (OLD.state <> 'key_pending' OR NEW.connected_at IS DISTINCT FROM pg_catalog.now()))
     OR (NEW.state IN ('queued', 'unknown') AND (NEW.provider_account_id IS NOT NULL OR OLD.state IN ('key_pending', 'restricted'))) OR (OLD.state = 'key_pending' AND NEW.state NOT IN ('key_pending', 'restricted', 'connected', 'closed')) THEN
    RAISE EXCEPTION 'a request cannot move from % to %', OLD.state, NEW.state USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_app AND NEW.state NOT IN ('cancelled', 'closed') THEN
    RAISE EXCEPTION 'the seller login only cancels or closes a request' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Closing belongs to a pasted key: without its step-up in this transaction, closing would only make room for a second account.
  IF v_app AND NEW.state = 'closed' AND NOT EXISTS (SELECT 1 FROM public.store_step_up_proof pr WHERE pr.store_id = NEW.store_id
       AND pr.action_key = 'integrations.provider_key' AND pr.subject_kind = 'store' AND pr.subject_id = 'mengantar' AND pr.consumed_at = pg_catalog.now()) THEN
    RAISE EXCEPTION 'a request is closed by a pasted key only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.mengantar_request_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER mengantar_request_guard BEFORE INSERT OR UPDATE OR DELETE ON public.store_mengantar_request FOR EACH ROW EXECUTE FUNCTION public.mengantar_request_guard();--> statement-breakpoint
CREATE TRIGGER mengantar_consent_append_only BEFORE UPDATE OR DELETE ON public.store_mengantar_consent FOR EACH ROW EXECUTE FUNCTION public.mengantar_request_guard();--> statement-breakpoint

-- 3. A key without its consent is refused, also from the worker. Body identical to 0019 apart from the T-241 block. Bound to the change of the row, not to the login.
CREATE OR REPLACE FUNCTION public.provider_account_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_app boolean := NOT (pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') OR pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER'));
  v_new jsonb := pg_catalog.to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN pg_catalog.to_jsonb(OLD) ELSE NULL END;
  v_fresh boolean;
  v_provider text := CASE WHEN TG_TABLE_NAME = 'store_shipping_account' THEN 'mengantar' ELSE 'autolaris' END;
BEGIN
  -- T-105: a pickup registration belongs to one provider account; a key or environment change of a seller row drops it (every role).
  IF TG_OP = 'UPDATE' AND v_provider = 'mengantar' AND v_old->>'kind' = 'seller_owned'
     AND (v_new->>'key_fingerprint', v_new->>'environment') IS DISTINCT FROM (v_old->>'key_fingerprint', v_old->>'environment') THEN
    NEW.pickup_registered_at := NULL;
    NEW.pickup_address_id := NULL;
    v_new := pg_catalog.to_jsonb(NEW);
  END IF;
  -- T-241 (ADR-0018 decision 7), every login: how a key arrived moves only with the key, and a key from a request needs that request.
  IF v_provider = 'mengantar' THEN
    -- A web process of the version before does not know the column: what a seller pastes over a requested key is an own key (its step-up is asked for below).
    IF v_app AND TG_OP = 'UPDATE' AND v_old->>'connected_via' = 'request' AND v_new->>'connected_via' = 'request'
       AND v_new->>'sealed_key' IS NOT NULL AND v_new->>'sealed_key' IS DISTINCT FROM v_old->>'sealed_key' THEN
      NEW.connected_via := 'own_key';
      v_new := pg_catalog.to_jsonb(NEW);
    END IF;
    -- The worker re-seals a stored key under another ring key and does nothing else with it (`shipping_account_seller_chk` ties the hint to the key, so removing it changes the hint): envelope, ring key id and the
    -- fingerprint that depends on it move together, everything that says whose key it is stays. That the text inside is the same cannot be seen from here.
    IF TG_OP = 'UPDATE' AND v_old->>'kind' = 'seller_owned' AND v_old->>'sealed_key' IS NOT NULL AND NOT v_app AND NOT pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER')
       AND ((v_new->>'key_hint', v_new->>'environment', v_new->>'step_up_ref', v_new->>'connected_via') IS DISTINCT FROM (v_old->>'key_hint', v_old->>'environment', v_old->>'step_up_ref', v_old->>'connected_via')
            OR (v_new->>'sealed_key' IS DISTINCT FROM v_old->>'sealed_key') <> (v_new->>'key_id' IS DISTINCT FROM v_old->>'key_id')
            OR (v_new->>'sealed_key' IS NOT DISTINCT FROM v_old->>'sealed_key' AND v_new->>'key_fingerprint' IS DISTINCT FROM v_old->>'key_fingerprint')) THEN
      RAISE EXCEPTION 'the worker only re-seals a stored key' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_fresh := v_new->>'sealed_key' IS NOT NULL AND (v_old->>'sealed_key' IS NULL OR v_old->>'connected_via' IS DISTINCT FROM v_new->>'connected_via');
    IF TG_OP = 'UPDATE' AND v_new->>'connected_via' IS DISTINCT FROM v_old->>'connected_via' AND v_new->>'sealed_key' IS NOT DISTINCT FROM v_old->>'sealed_key' THEN
      RAISE EXCEPTION 'how a key arrived moves only with the key' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_new->>'connected_via' = 'request' AND v_new->>'sealed_key' IS NOT NULL AND v_new->>'sealed_key' IS DISTINCT FROM v_old->>'sealed_key' THEN
      IF v_app THEN
        RAISE EXCEPTION 'a requested key is written by the worker only' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF v_fresh THEN
        IF v_old->>'sealed_key' IS NOT NULL THEN
          RAISE EXCEPTION 'a requested key never replaces a pasted one' USING ERRCODE = 'insufficient_privilege';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.store_mengantar_request r
                         JOIN public.store_mengantar_consent c ON c.store_id = r.store_id AND c.id = r.consent_id
                         JOIN public.store_step_up_proof pr ON pr.id = r.step_up_ref AND pr.store_id = r.store_id AND pr.user_id = c.user_id
                         JOIN public."user" u ON u.id = c.user_id AND u.email = c.account_email AND u.email_verified
                         JOIN public.membership m ON m.store_id = r.store_id AND m.user_id = c.user_id AND m.role = 'owner'
                        WHERE r.store_id = (v_new->>'store_id')::bigint AND r.environment = v_new->>'environment' AND r.step_up_ref = (v_new->>'step_up_ref')::uuid
                          AND r.state = 'connected' AND r.connected_at = pg_catalog.now()
                          AND pr.action_key = 'integrations.provider_key' AND pr.subject_kind = 'store' AND pr.subject_id = 'mengantar_request' AND pr.consumed_at IS NOT NULL) THEN
          RAISE EXCEPTION 'a requested key needs the consent and step-up of a request of this store and environment' USING ERRCODE = 'insufficient_privilege';
        END IF;
      ELSIF (v_new->>'step_up_ref', v_new->>'environment') IS DISTINCT FROM (v_old->>'step_up_ref', v_old->>'environment') THEN
        RAISE EXCEPTION 'a requested key keeps its request' USING ERRCODE = 'insufficient_privilege'; -- the re-seal changes the envelope only
      END IF;
    ELSIF v_fresh AND v_new->>'kind' = 'seller_owned' AND NOT v_app AND NOT pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER') THEN
      -- Otherwise the worker could pass the rule above by calling the key a pasted one. It re-seals pasted keys; it never connects one.
      RAISE EXCEPTION 'a pasted key is connected by its owner only' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  IF NOT v_app THEN RETURN NEW; END IF;
  IF v_provider = 'mengantar' AND (v_new->>'kind' IS DISTINCT FROM 'seller_owned' OR (TG_OP = 'UPDATE' AND v_old->>'kind' IS DISTINCT FROM 'seller_owned')) THEN
    RAISE EXCEPTION 'a seller writes only its own provider account' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_new->>'sealed_key' IS NOT NULL OR v_new->>'status' <> 'needs_key' OR v_new->>'last_result' IS NOT NULL OR v_new->>'step_up_ref' IS NOT NULL THEN
      RAISE EXCEPTION 'a provider account starts empty; its key is written with a step-up' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (v_new->>'sealed_key', v_new->>'key_id', v_new->>'key_fingerprint', v_new->>'environment') IS DISTINCT FROM (v_old->>'sealed_key', v_old->>'key_id', v_old->>'key_fingerprint', v_old->>'environment') THEN
    IF NOT EXISTS (SELECT 1 FROM public.store_step_up_proof pr WHERE pr.id = (v_new->>'step_up_ref')::uuid AND pr.store_id = (v_new->>'store_id')::bigint
                   AND pr.action_key = 'integrations.provider_key' AND pr.subject_kind = 'store' AND pr.subject_id = v_provider AND pr.consumed_at = pg_catalog.now()) THEN
      RAISE EXCEPTION 'a provider key change needs a step-up proof consumed in this transaction' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF v_new->>'step_up_ref' IS DISTINCT FROM v_old->>'step_up_ref' THEN
    RAISE EXCEPTION 'the step-up reference moves only with a key change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- T-105: the readiness columns (ADR-0013 decision 12) carry the time of the statement that wrote them.
  IF v_new->>'last_checked_at' IS DISTINCT FROM v_old->>'last_checked_at' AND v_new->>'last_checked_at' IS NOT NULL
     AND (v_new->>'last_checked_at')::timestamptz <> pg_catalog.now() THEN
    RAISE EXCEPTION 'a connection check is recorded at the time it ran' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_new->>'last_result' = 'ready' AND v_new->>'last_result' IS DISTINCT FROM v_old->>'last_result'
     AND (v_new->>'last_checked_at' IS NULL OR (v_new->>'last_checked_at')::timestamptz <> pg_catalog.now()) THEN
    RAISE EXCEPTION 'a passed check is recorded with its check time' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_provider = 'mengantar' AND v_new->>'pickup_registered_at' IS NOT NULL
     AND (v_new->>'pickup_registered_at', v_new->>'pickup_address_id') IS DISTINCT FROM (v_old->>'pickup_registered_at', v_old->>'pickup_address_id')
     AND ((v_new->>'pickup_registered_at')::timestamptz <> pg_catalog.now() OR v_new->>'status' <> 'active' OR v_new->>'last_result' IS DISTINCT FROM 'ready') THEN
    RAISE EXCEPTION 'a pickup registration is recorded at the time it ran, on a connected key that passed its check' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- 4. Local demo reset (owner connection only): the requests and consents of a demo store go with its shipping accounts. Body identical to 0018 apart from those two lines.
CREATE OR REPLACE FUNCTION public.reset_demo_shipping(p_store_ids bigint[]) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_ids bigint[]; v_n bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace = pg_catalog.pg_my_temp_schema() AND c.relname LIKE 'pg\_%') THEN
    RAISE EXCEPTION 'reset refused: a temporary relation shadows a system catalog' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pg_catalog.array_agg(s.id) INTO v_ids FROM public.store s WHERE s.id = ANY (p_store_ids) AND s.slug LIKE 'demo-%';
  IF v_ids IS NULL THEN RETURN 0; END IF;
  SELECT pg_catalog.count(DISTINCT b.id) INTO v_n FROM public.reconciliation_batch b JOIN public.store_shipping_account a ON a.id = b.shipping_account_id WHERE a.store_id = ANY (v_ids);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'demo reset refused: % reconciliation batch(es) reference the shipping accounts of these demo stores and batches are never deleted; drop and recreate the local demo database instead', v_n USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public."order" o WHERE o.store_id = ANY (v_ids)) THEN
    RAISE EXCEPTION 'demo reset refused: orders of these demo stores still reference their shipping accounts; delete the orders first' USING ERRCODE = 'restrict_violation';
  END IF;
  DELETE FROM public.store_payment_account WHERE store_id = ANY (v_ids);
  PERFORM pg_catalog.set_config('bukalaris.shipping_reset', 'demo', true);
  DELETE FROM public.store_mengantar_request WHERE store_id = ANY (v_ids);
  DELETE FROM public.store_mengantar_consent WHERE store_id = ANY (v_ids);
  DELETE FROM public.store_shipping_account WHERE store_id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;--> statement-breakpoint

-- 5. The handler of these waiting jobs was removed (T-239).
DELETE FROM public.job WHERE kind = 'shipping.account.provision' AND status = 'pending';
