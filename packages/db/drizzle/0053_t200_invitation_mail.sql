-- ===== T-200: where the mail of each open invitation stands, for the seller's member page.
-- The app role cannot read the mail queue. This returns the state alone, for the invitations of the store of the transaction: no address, subject or body.
CREATE FUNCTION public.invitation_mail_status() RETURNS TABLE (r_invitation_id bigint, r_status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT i.id, m.delivery_status
    FROM public.store_invitation i JOIN public.mail_outbox m ON m.one_time_purpose = 'invitation' AND m.to_email = i.email AND m.expires_at = i.expires_at
   WHERE i.store_id = public.app_store_id() AND i.accepted_at IS NULL AND i.revoked_at IS NULL
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.invitation_mail_status() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.invitation_mail_status() TO bukalaris_app;
