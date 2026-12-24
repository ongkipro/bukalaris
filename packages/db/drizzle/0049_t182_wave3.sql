SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "order" DROP CONSTRAINT "order_source_chk";--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "public_address" text;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "public_city" text;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "public_email" text;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "instagram" text;--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "tiktok" text;--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD COLUMN "event_key" text;--> statement-breakpoint
ALTER TABLE "affiliate_link" ADD COLUMN "product_id" bigint;--> statement-breakpoint
ALTER TABLE "affiliate_link" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "affiliate_membership" ADD COLUMN "reason_shared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "media" VALIDATE CONSTRAINT "media_store_id_store_id_fk";--> statement-breakpoint
ALTER TABLE "affiliate_link" ADD CONSTRAINT "affiliate_link_product_fk" FOREIGN KEY ("store_id","product_id") REFERENCES "public"."product"("store_id","id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "affiliate_link" VALIDATE CONSTRAINT "affiliate_link_product_fk";--> statement-breakpoint
CREATE INDEX "mail_outbox_order_idx" ON "mail_outbox" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_event_key_unique" UNIQUE("event_key");--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_source_chk" CHECK ("order"."source" in ('direct', 'search', 'social', 'whatsapp', 'meta_ads', 'google_ads', 'tiktok_ads', 'affiliate', 'other', 'chat')) NOT VALID;--> statement-breakpoint
ALTER TABLE "order" VALIDATE CONSTRAINT "order_source_chk";--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_public_contact_chk" CHECK (("store"."public_address" is null or char_length(btrim("store"."public_address")) between 1 and 300) and ("store"."public_city" is null or char_length(btrim("store"."public_city")) between 1 and 100) and ("store"."public_email" is null or ("store"."public_email" ~ '^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+$' and char_length("store"."public_email") <= 254))) NOT VALID;--> statement-breakpoint
ALTER TABLE "store" VALIDATE CONSTRAINT "store_public_contact_chk";--> statement-breakpoint
ALTER TABLE "store" ADD CONSTRAINT "store_social_chk" CHECK (("store"."instagram" is null or "store"."instagram" ~ '^[a-z0-9_][a-z0-9._]{0,29}$') and ("store"."tiktok" is null or "store"."tiktok" ~ '^[a-z0-9._]{2,24}$')) NOT VALID;--> statement-breakpoint
ALTER TABLE "store" VALIDATE CONSTRAINT "store_social_chk";--> statement-breakpoint
ALTER TABLE "affiliate_link" ADD CONSTRAINT "affiliate_link_destination_chk" CHECK ("affiliate_link"."offer_id" is null or "affiliate_link"."product_id" is null) NOT VALID;--> statement-breakpoint
ALTER TABLE "affiliate_link" VALIDATE CONSTRAINT "affiliate_link_destination_chk";--> statement-breakpoint
ALTER TABLE "affiliate_link" ADD CONSTRAINT "affiliate_link_label_chk" CHECK ("affiliate_link"."label" is null or char_length(btrim("affiliate_link"."label")) between 1 and 60) NOT VALID;--> statement-breakpoint
ALTER TABLE "affiliate_link" VALIDATE CONSTRAINT "affiliate_link_label_chk";--> statement-breakpoint
ALTER TABLE "affiliate_membership" ADD CONSTRAINT "affiliate_membership_shared_chk" CHECK (not "affiliate_membership"."reason_shared" or "affiliate_membership"."status_reason" is not null) NOT VALID;--> statement-breakpoint
ALTER TABLE "affiliate_membership" VALIDATE CONSTRAINT "affiliate_membership_shared_chk";--> statement-breakpoint

-- ===== T-182 (wave 3): what the store publishes about itself (C55). Empty for every existing store; the seller role may change these columns only here.
GRANT UPDATE (public_address, public_city, public_email, instagram, tiktok) ON public.store TO bukalaris_app;--> statement-breakpoint


-- ===== T-182 (C50): did the buyer's mails of one order go out? Only an order of the calling store, nothing for a redacted one. Never the address, the body
-- or a provider reference. 'accepted' means the mail server took it, not that it was read or delivered; a bounce counts as failed.
CREATE FUNCTION public.order_mail_status(p_order bigint) RETURNS TABLE (r_mail_id bigint, r_subject text, r_status text, r_created_at timestamptz, r_accepted_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id, m.subject, CASE m.delivery_status WHEN 'bounced' THEN 'failed' ELSE m.delivery_status END, m.created_at, m.delivered_at
    FROM public.mail_outbox m JOIN public."order" o ON o.id = m.order_id
   WHERE o.id = p_order AND o.store_id = public.app_store_id() AND m.recipient = 'buyer'
     AND NOT EXISTS (SELECT 1 FROM public.order_redaction r WHERE r.order_id = o.id)
   ORDER BY m.id
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_mail_status(bigint) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.order_mail_status(bigint) TO bukalaris_app;--> statement-breakpoint

-- ===== T-182 (C58): a link may lead to any product of its store. The destination stays fixed like the token; the label may change. Old links are untouched.
CREATE OR REPLACE FUNCTION public.affiliate_selector_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT a.status INTO v_status FROM public.affiliate a WHERE a.id = NEW.affiliate_id FOR SHARE;
    IF v_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'only an active affiliate account creates links and codes' USING ERRCODE = 'check_violation'; END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'affiliate_link' THEN
    IF NEW.id <> OLD.id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.token <> OLD.token OR NEW.store_id <> OLD.store_id OR NEW.offer_id IS DISTINCT FROM OLD.offer_id OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.source <> OLD.source OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'a link keeps its token and destination' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.code <> OLD.code OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'a code never changes' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status <> OLD.status AND NOT (OLD.status = 'active' AND NEW.status = 'revoked') THEN RAISE EXCEPTION 'a revoked selector stays revoked' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.affiliate_capture_click(p_token text, p_mode text) RETURNS TABLE(r_store_slug text, r_product_path text, r_click_id text, r_expires_at timestamp with time zone) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l record; v_now timestamptz; v_days integer; v_id text; v_expires timestamptz;
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('capture', 'refused_rate', 'non_navigation', 'redirect_only') THEN RAISE EXCEPTION 'affiliate: unknown click mode' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{16,64}$' THEN RETURN; END IF;
  SELECT lk.id AS link_id, lk.affiliate_id, lk.store_id, lk.offer_id, s.slug AS store_slug, COALESCE(pr.slug, pr.catalog_id::text) AS product_path
    INTO l
    FROM public.affiliate_link lk
    JOIN public.affiliate a ON a.id = lk.affiliate_id
    JOIN public.store s ON s.id = lk.store_id
    LEFT JOIN public.affiliate_offer o ON o.store_id = lk.store_id AND o.id = lk.offer_id AND o.status = 'active'
    LEFT JOIN public.product pr ON pr.store_id = lk.store_id AND pr.id = COALESCE(lk.product_id, o.product_id) AND pr.status = 'active'
   WHERE lk.token = p_token AND lk.status = 'active' AND (lk.expires_at IS NULL OR pg_catalog.now() < lk.expires_at) AND a.status = 'active' AND s.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = lk.store_id AND b.affiliate_id = lk.affiliate_id);
  IF NOT FOUND THEN RETURN; END IF;
  IF p_mode = 'capture' THEN
    v_now := pg_catalog.clock_timestamp();
    SELECT g.attribution_window_days INTO v_days FROM public.affiliate_policy g WHERE g.id = 1;
    v_id := 'c' || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
    v_expires := v_now + pg_catalog.make_interval(days => v_days);
    INSERT INTO public.affiliate_click (id, link_id, affiliate_id, store_id, offer_id, captured_at, expires_at)
    VALUES (v_id, l.link_id, l.affiliate_id, l.store_id, l.offer_id, v_now, v_expires);
    PERFORM public.affiliate_bump('click_captured', l.affiliate_id);
  ELSIF p_mode = 'refused_rate' THEN
    PERFORM public.affiliate_bump('click_refused_rate', l.affiliate_id);
  ELSIF p_mode = 'non_navigation' THEN
    PERFORM public.affiliate_bump('click_non_navigation', l.affiliate_id);
  END IF;
  RETURN QUERY SELECT l.store_slug, l.product_path, v_id, v_expires;
END $$;--> statement-breakpoint

-- ===== T-182 (C59): clicks, orders and commission per link of the signed-in affiliate for WIB days p_from to p_to (both included, 90 at most). Totals only:
-- no order, click or buyer. A void commission counts neither as order nor as money. r_clicks is NULL when raw clicks of the period may already be retired
-- (retention_policy), never a false zero. One row with r_link_id NULL holds orders without a link: won by a typed code, or their click is gone.
CREATE FUNCTION public.affiliate_link_results(p_from date, p_to date) RETURNS TABLE (r_link_id bigint, r_clicks bigint, r_orders bigint, r_commission_idr bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_aff bigint := public.app_affiliate_id(); v_lo timestamptz; v_hi timestamptz; v_kept timestamptz;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 89 THEN RAISE EXCEPTION 'affiliate_link_results: a period of 1 to 90 days' USING ERRCODE = 'invalid_parameter_value'; END IF;
  v_lo := p_from::timestamp AT TIME ZONE 'Asia/Jakarta';
  v_hi := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Jakarta';
  SELECT pg_catalog.now() - pg_catalog.make_interval(days => rp.period_days) INTO v_kept FROM public.retention_policy rp WHERE rp.class = 'affiliate_click';
  RETURN QUERY
  SELECT l.id, CASE WHEN GREATEST(v_lo, l.created_at) < v_kept THEN NULL ELSE COALESCE(k.n, 0) END, COALESCE(w.n, 0), COALESCE(w.idr, 0)
    FROM public.affiliate_link l
    LEFT JOIN (SELECT c.link_id, pg_catalog.count(*) AS n FROM public.affiliate_click c
                WHERE c.affiliate_id = v_aff AND c.captured_at >= v_lo AND c.captured_at < v_hi GROUP BY c.link_id) k ON k.link_id = l.id
    LEFT JOIN (SELECT c.link_id, pg_catalog.count(*) AS n, pg_catalog.sum(m.commission_idr)::bigint AS idr
                 FROM public.affiliate_commission m JOIN public.affiliate_attribution a ON a.order_id = m.order_id JOIN public.affiliate_click c ON c.id = a.click_id
                WHERE m.affiliate_id = v_aff AND m.status <> 'void' AND m.created_at >= v_lo AND m.created_at < v_hi GROUP BY c.link_id) w ON w.link_id = l.id
   WHERE l.affiliate_id = v_aff
  UNION ALL
  SELECT NULL::bigint, NULL::bigint, pg_catalog.count(*), pg_catalog.sum(m.commission_idr)::bigint
    FROM public.affiliate_commission m JOIN public.affiliate_attribution a ON a.order_id = m.order_id
   WHERE m.affiliate_id = v_aff AND m.status <> 'void' AND a.click_id IS NULL AND m.created_at >= v_lo AND m.created_at < v_hi
  HAVING pg_catalog.count(*) > 0;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_link_results(date, date) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_link_results(date, date) TO bukalaris_app;--> statement-breakpoint

-- ===== T-182 (C60): the affiliate reads a reason only when the review said it is shared. Every stored reason keeps reason_shared = false and stays hidden.
GRANT UPDATE (reason_shared) ON public.affiliate_membership TO bukalaris_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.affiliate_membership_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a membership is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status <> 'active') THEN
    PERFORM 1 FROM public.affiliate_seller_policy s WHERE s.store_id = NEW.store_id FOR SHARE; -- serialises with a freeze (section 4)
    IF EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = NEW.store_id AND f.lifted_at IS NULL) THEN
      RAISE EXCEPTION 'the store programme is frozen: no new membership' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT ((NEW.status = 'pending' AND NEW.reviewed_by IS NULL AND NEW.reviewed_at IS NULL AND NEW.status_reason IS NULL)
         OR (NEW.status = 'active' AND NEW.reviewed_by = 'system:auto_approve' AND NEW.reviewed_at IS NOT NULL AND NEW.status_reason IS NULL)) THEN
      RAISE EXCEPTION 'a membership starts pending, or active when the store approves automatically' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.notice_version IS NULL THEN RAISE EXCEPTION 'an application records the affiliate notice version it accepted' USING ERRCODE = 'check_violation'; END IF;
    NEW.revision := 1;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.store_id <> OLD.store_id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'the membership identity is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = OLD.status THEN
    IF (NEW.display_name, NEW.channels, NEW.application_note, NEW.notice_version, NEW.status_reason, NEW.reason_shared, NEW.reviewed_by, NEW.reviewed_at)
       IS DISTINCT FROM (OLD.display_name, OLD.channels, OLD.application_note, OLD.notice_version, OLD.status_reason, OLD.reason_shared, OLD.reviewed_by, OLD.reviewed_at) THEN
      RAISE EXCEPTION 'a membership changes only with its state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('active', 'rejected'))
       OR (OLD.status = 'active' AND NEW.status = 'suspended')
       OR (OLD.status = 'suspended' AND NEW.status = 'active')
       OR (OLD.status = 'rejected' AND NEW.status = 'pending')) THEN
    RAISE EXCEPTION 'illegal membership transition % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'pending' THEN
    IF NEW.notice_version IS NULL THEN RAISE EXCEPTION 'an application records the affiliate notice version it accepted' USING ERRCODE = 'check_violation'; END IF;
    NEW.status_reason := NULL;
    NEW.reason_shared := false;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
  ELSE
    IF (NEW.display_name, NEW.channels, NEW.application_note, NEW.notice_version) IS DISTINCT FROM (OLD.display_name, OLD.channels, OLD.application_note, OLD.notice_version) THEN
      RAISE EXCEPTION 'the application changes only with a new application' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.reviewed_by IS NULL OR pg_catalog.btrim(NEW.reviewed_by) = '' THEN RAISE EXCEPTION 'a membership review names its reviewer' USING ERRCODE = 'check_violation'; END IF;
    IF pg_catalog.lower(pg_catalog.btrim(NEW.reviewed_by)) LIKE 'system:%' THEN RAISE EXCEPTION 'a system reviewer is written only by automatic approval' USING ERRCODE = 'check_violation'; END IF;
    NEW.reviewed_at := pg_catalog.now();
    -- A rejection or suspension always follows 'pending' or 'active', so each one starts unshared and a review that does not say so stays hidden (T-182).
    IF NEW.status = 'active' THEN NEW.reason_shared := false; END IF;
  END IF;
  NEW.revision := OLD.revision + 1;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END $$;--> statement-breakpoint
DROP FUNCTION public.affiliate_own_memberships();--> statement-breakpoint
CREATE FUNCTION public.affiliate_own_memberships() RETURNS TABLE (r_membership_id bigint, r_store_id bigint, r_store_slug text, r_store_name text, r_status text, r_created_at timestamptz, r_reviewed_at timestamptz, r_reason text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.id, m.store_id, s.slug, s.name, m.status, m.created_at, m.reviewed_at, CASE WHEN m.reason_shared THEN m.status_reason END
    FROM public.affiliate_membership m JOIN public.store s ON s.id = m.store_id
   WHERE m.affiliate_id = public.app_affiliate_id()
   ORDER BY m.id
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_own_memberships() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_own_memberships() TO bukalaris_app;--> statement-breakpoint

-- ===== T-182 (C61): mail an affiliate about a decided membership or a recorded payment of the calling store. The caller names the record, never the address,
-- and learns only whether a mail was written. The key (membership and its revision, or the payment) makes one mail per event; the row lock makes a
-- concurrent second call wait and see it. Call it in the transaction of the change: a rollback takes the mail with it. The texts are checked before the
-- address is read, so no constraint error can print it.
CREATE FUNCTION public.affiliate_notify(p_kind text, p_id bigint, p_subject text, p_text text, p_html text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_aff bigint; v_key text; v_to text; v_mail bigint;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('membership', 'payment') OR p_subject IS NULL OR pg_catalog.btrim(p_subject) = '' OR pg_catalog.char_length(p_subject) > 300 OR p_subject ~ '[[:cntrl:]]'
     OR p_text IS NULL OR pg_catalog.btrim(p_text) = '' THEN
    RAISE EXCEPTION 'affiliate_notify: a known event, a one-line subject and a text' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_kind = 'membership' THEN
    SELECT m.affiliate_id, 'affiliate-membership:' || m.id || ':' || m.revision INTO v_aff, v_key
      FROM public.affiliate_membership m WHERE m.id = p_id AND m.store_id = public.app_store_id() AND m.status <> 'pending' FOR UPDATE;
  ELSE
    SELECT p.affiliate_id, 'affiliate-payment:' || p.id INTO v_aff, v_key
      FROM public.affiliate_payment p WHERE p.id = p_id AND p.store_id = public.app_store_id() AND p.kind = 'payment' FOR UPDATE;
  END IF;
  IF v_aff IS NULL THEN RAISE EXCEPTION 'affiliate_notify: outside scope' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF EXISTS (SELECT 1 FROM public.mail_outbox o WHERE o.event_key = v_key) THEN RETURN false; END IF;
  SELECT u.email INTO v_to FROM public.affiliate a JOIN public."user" u ON u.id = a.user_id WHERE a.id = v_aff;
  v_mail := public.mail_enqueue(v_to, p_subject, p_text, p_html, NULL, NULL, NULL, NULL);
  UPDATE public.mail_outbox SET event_key = v_key WHERE id = v_mail;
  RETURN true;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_notify(text, bigint, text, text, text) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_notify(text, bigint, text, text, text) TO bukalaris_app;
