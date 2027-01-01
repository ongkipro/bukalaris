ALTER TABLE "store_mengantar_request" ADD COLUMN "has_account" boolean GENERATED ALWAYS AS (provider_account_id is not null) STORED NOT NULL;--> statement-breakpoint
-- ===== T-241 part 2 (ADR-0018 decisions 3, 4 and 10) =====
-- 1. Opening the requests of stores takes two operators (live-setting.ts); closing stays immediate.
INSERT INTO public.four_eyes_rule (action_key, capability, phase, max_validity, active) VALUES ('providers.account_requests_on', 'providers.manage', 'P1', interval '24 hours', true);--> statement-breakpoint
-- 2. The seller login reads how the key arrived, and whose consent and address a request carries: the owner has to know with which e-mail to sign in
--    (the service shows it to that owner only). The step-up reference moves only with the owner's repeat, checked below.
GRANT SELECT (connected_via) ON public.store_shipping_account TO bukalaris_app;--> statement-breakpoint
GRANT SELECT (user_id, account_email) ON public.store_mengantar_consent TO bukalaris_app;--> statement-breakpoint
GRANT SELECT (consent_id, has_account), UPDATE (step_up_ref) ON public.store_mengantar_request TO bukalaris_app;--> statement-breakpoint
-- 3. Body identical to 0077 apart from the part 2 block.
CREATE OR REPLACE FUNCTION public.mengantar_request_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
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
    -- T-241 part 2: this owner has an account for this address already; its key is asked for again below instead.
    IF EXISTS (SELECT 1 FROM public.store_mengantar_request r JOIN public.store_mengantar_consent o ON o.store_id = r.store_id AND o.id = r.consent_id
                 JOIN public.store_mengantar_consent n ON n.store_id = NEW.store_id AND n.id = NEW.consent_id AND n.user_id = o.user_id AND n.account_email = o.account_email
                WHERE r.store_id = NEW.store_id AND r.environment = NEW.environment AND r.provider_account_id IS NOT NULL) THEN
      RAISE EXCEPTION 'this address has an account of this store already' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  -- T-241 part 2: the owner asks for the current key of the account this request opened. The same owner and address as in the consent, a step-up of this
  -- transaction, and no key stored any more: the worker then connects it into the empty account, as the first time. Nothing else of the row moves.
  -- A request that a pasted key or a change of owner closed after its account was opened takes the same way.
  IF NEW.state = 'key_pending' AND (OLD.state = 'connected' OR (OLD.state = 'closed' AND OLD.provider_account_id IS NOT NULL)) THEN
    PERFORM 1 FROM public.store_shipping_account a WHERE a.store_id = NEW.store_id AND a.kind = 'seller_owned' FOR UPDATE; -- a key being pasted right now is seen below
    IF (NEW.id, NEW.store_id, NEW.environment, NEW.external_id, NEW.consent_id, NEW.created_at, NEW.provider_account_id, NEW.attempts) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.environment, OLD.external_id, OLD.consent_id, OLD.created_at, OLD.provider_account_id, OLD.attempts)
       OR NEW.generation <> OLD.generation + 1
       OR EXISTS (SELECT 1 FROM public.store_shipping_account a WHERE a.store_id = NEW.store_id AND a.kind = 'seller_owned' AND a.sealed_key IS NOT NULL)
       OR NOT EXISTS (SELECT 1 FROM public.store_mengantar_consent c
                        JOIN public."user" u ON u.id = c.user_id AND u.email = c.account_email AND u.email_verified
                        JOIN public.membership m ON m.store_id = c.store_id AND m.user_id = c.user_id AND m.role = 'owner'
                        JOIN public.store_step_up_proof pr ON pr.id = NEW.step_up_ref AND pr.store_id = c.store_id AND pr.user_id = c.user_id
                       WHERE c.store_id = NEW.store_id AND c.id = NEW.consent_id
                         AND pr.action_key = 'integrations.provider_key' AND pr.subject_kind = 'store' AND pr.subject_id = 'mengantar_request' AND pr.consumed_at = pg_catalog.now()) THEN
      RAISE EXCEPTION 'the key of an account is asked for again by its owner, with a step-up, after the stored one is gone' USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.connected_at := NULL;
    NEW.lease_until := NULL;
    NEW.next_try_at := NULL;
    NEW.result_code := NULL;
    NEW.result_field := NULL;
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
END $$;
