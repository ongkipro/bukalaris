CREATE TABLE "store_domain" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_domain_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"host" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"provider_ref" text,
	"hostname_state" text,
	"certificate_state" text,
	"failure_reason" text,
	"checked_at" timestamp with time zone,
	"proof_token" text,
	"proved_at" timestamp with time zone,
	"pending_since" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	"removal_requested_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"sync_until" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_domain_status_chk" CHECK ("store_domain"."status" in ('pending', 'active', 'removed')),
	CONSTRAINT "store_domain_host_chk" CHECK (char_length("store_domain"."host") between 4 and 64 and "store_domain"."host" ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,63}$' and "store_domain"."host" !~ '(^|[.])xn--'),
	CONSTRAINT "store_domain_primary_chk" CHECK (not "store_domain"."is_primary" or ("store_domain"."status" = 'active' and "store_domain"."removal_requested_at" is null)),
	CONSTRAINT "store_domain_active_chk" CHECK ("store_domain"."status" <> 'active' or ("store_domain"."activated_at" is not null and "store_domain"."provider_ref" is not null and ("store_domain"."proof_token" is null or "store_domain"."proved_at" is not null))),
	CONSTRAINT "store_domain_removed_chk" CHECK (("store_domain"."status" = 'removed') = ("store_domain"."removed_at" is not null) and ("store_domain"."status" <> 'removed' or "store_domain"."removal_requested_at" is not null)),
	CONSTRAINT "store_domain_observed_chk" CHECK (coalesce(char_length("store_domain"."provider_ref"), 1) <= 100 and coalesce("store_domain"."hostname_state", 'x') ~ '^[a-z_]{1,40}$' and coalesce("store_domain"."certificate_state", 'x') ~ '^[a-z_]{1,40}$' and coalesce("store_domain"."failure_reason", 'x') ~ '^[a-z_]{1,40}$')
);
--> statement-breakpoint
ALTER TABLE "store_domain" ADD CONSTRAINT "store_domain_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_domain_live_host_uq" ON "store_domain" USING btree ("host") WHERE "store_domain"."status" <> 'removed';--> statement-breakpoint
CREATE UNIQUE INDEX "store_domain_primary_uq" ON "store_domain" USING btree ("store_id") WHERE "store_domain"."is_primary";--> statement-breakpoint
CREATE INDEX "store_domain_store_idx" ON "store_domain" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "store_domain_host_idx" ON "store_domain" USING btree ("host");--> statement-breakpoint

-- ===== T-15 (DOM-2, DOM-3): seller domains. The seller claims a host, asks for its removal and picks the primary one; what the provider says is written
-- by the worker alone, so no request of the web app can declare a domain served.
ALTER TABLE public.store_domain ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_domain FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_domain USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.store_domain FROM bukalaris_platform;--> statement-breakpoint
GRANT SELECT ON public.store_domain TO bukalaris_app;--> statement-breakpoint
GRANT INSERT (store_id, host, created_by), UPDATE (is_primary, removal_requested_at) ON public.store_domain TO bukalaris_app;--> statement-breakpoint
GRANT SELECT, UPDATE ON public.store_domain TO bukalaris_platform;--> statement-breakpoint
GRANT SELECT ON public.store_domain TO bukalaris_resolver;--> statement-breakpoint

-- A host that was served for another store keeps that store's CNAME, which would hand it to whoever claims it next: such a claim starts with a token its
-- owner must publish as a TXT record. SECURITY DEFINER because the row that says so belongs to another store.
CREATE FUNCTION public.store_domain_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.removal_requested_at IS NOT NULL THEN RAISE EXCEPTION 'a domain claim starts pending' USING ERRCODE = 'check_violation'; END IF;
    NEW.proof_token := CASE WHEN EXISTS (SELECT 1 FROM public.store_domain d WHERE d.host = NEW.host AND d.store_id <> NEW.store_id AND d.activated_at IS NOT NULL)
      THEN 'bukalaris-' || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '') END;
    NEW.proved_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.status = 'removed' THEN RAISE EXCEPTION 'a removed domain claim never changes; the host is claimed again' USING ERRCODE = 'check_violation'; END IF;
  IF (NEW.id, NEW.store_id, NEW.host, NEW.created_by) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.host, OLD.created_by) OR NEW.proof_token IS DISTINCT FROM OLD.proof_token THEN
    RAISE EXCEPTION 'a domain claim keeps its store, host and proof' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.removal_requested_at IS NOT NULL AND (NEW.removal_requested_at IS DISTINCT FROM OLD.removal_requested_at OR (NEW.status = 'active' AND OLD.status <> 'active')) THEN
    RAISE EXCEPTION 'a requested removal is final' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'active' AND OLD.status <> 'active' AND (NEW.hostname_state IS DISTINCT FROM 'active' OR NEW.certificate_state IS DISTINCT FROM 'active') THEN
    RAISE EXCEPTION 'a domain is served only when its host and its certificate are both active' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.store_domain_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER store_domain_guard BEFORE INSERT OR UPDATE ON public.store_domain FOR EACH ROW EXECUTE FUNCTION public.store_domain_guard();--> statement-breakpoint

-- What the proxy and the link builder may learn: the store address behind a served host, and the served primary host of a store. An inactive claim, a claim
-- being removed and a store that is not active all answer nothing.
CREATE FUNCTION public.resolve_store_by_host(p_host text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT s.slug FROM public.store_domain d JOIN public.store s ON s.id = d.store_id WHERE d.host = p_host AND d.status = 'active' AND d.removal_requested_at IS NULL AND s.status = 'active' $$;--> statement-breakpoint
CREATE FUNCTION public.resolve_primary_host(p_slug text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT d.host FROM public.store s JOIN public.store_domain d ON d.store_id = s.id WHERE s.slug = p_slug AND s.status = 'active' AND d.is_primary AND d.status = 'active' AND d.removal_requested_at IS NULL $$;--> statement-breakpoint
GRANT CREATE ON SCHEMA public TO bukalaris_resolver;--> statement-breakpoint
ALTER FUNCTION public.resolve_store_by_host(text) OWNER TO bukalaris_resolver;--> statement-breakpoint
ALTER FUNCTION public.resolve_primary_host(text) OWNER TO bukalaris_resolver;--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM bukalaris_resolver;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_store_by_host(text), public.resolve_primary_host(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_store_by_host(text) TO bukalaris_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_primary_host(text) TO bukalaris_app, bukalaris_platform;--> statement-breakpoint
INSERT INTO public.platform_job_kind (kind) VALUES ('domain.sweep') ON CONFLICT (kind) DO NOTHING;
