-- ===== T-222: the operator company on the printed invoice. The app role has no privilege on tax_entity_profile (0012); this gives it the name and the registered address of the
-- newest version and nothing else: no NPWP, no last digits, no sealed value.
CREATE FUNCTION public.invoice_issuer() RETURNS TABLE (legal_name text, registered_address text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.legal_name, p.registered_address FROM public.tax_entity_profile p ORDER BY p.version DESC LIMIT 1
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.invoice_issuer() FROM PUBLIC, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.invoice_issuer() TO bukalaris_app;
