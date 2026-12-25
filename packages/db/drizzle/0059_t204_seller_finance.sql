CREATE TABLE "order_cod_payout" (
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"seq" integer NOT NULL,
	"received_on" date,
	"courier_ref" text,
	"reason" text,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_cod_payout_pk" PRIMARY KEY("store_id","order_id","seq"),
	CONSTRAINT "order_cod_payout_chk" CHECK ("order_cod_payout"."seq" > 0 and ("order_cod_payout"."seq" % 2 = 1) = ("order_cod_payout"."received_on" is not null) and ("order_cod_payout"."seq" % 2 = 0) = ("order_cod_payout"."reason" is not null)
      and ("order_cod_payout"."reason" is null or length(btrim("order_cod_payout"."reason")) between 5 and 300)
      and ("order_cod_payout"."courier_ref" is null or ("order_cod_payout"."received_on" is not null and length(btrim("order_cod_payout"."courier_ref")) between 1 and 100)))
);
--> statement-breakpoint
ALTER TABLE "order_cod_payout" ADD CONSTRAINT "order_cod_payout_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- ===== T-204 S-03: the store notes that the courier paid out a delivered COD order. =====
-- A store table under the store policy, append-only: the seller login adds rows and never changes or deletes one.
ALTER TABLE public.order_cod_payout ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_cod_payout FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_cod_payout USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT ON public.order_cod_payout TO bukalaris_app;--> statement-breakpoint

-- The note is refused unless the order is a delivered COD order on the store's own courier account, the writer is an owner of the store, the row is the
-- next one of its order (odd: arrived, even: taken back, by the CHECK), and the day lies between the delivery and today (WIB). It locks the order, so two
-- notes on one order follow each other.
CREATE FUNCTION public.order_cod_payout_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  o record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a COD payout note is never changed, a further one takes it back' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := pg_catalog.now();
  SELECT x.payment_method, x.status, x.paid_at INTO o FROM public."order" x WHERE x.store_id = NEW.store_id AND x.id = NEW.order_id FOR UPDATE;
  IF NOT FOUND OR o.payment_method <> 'cod' OR o.status <> 'completed' OR o.paid_at IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.order_financials f WHERE f.store_id = NEW.store_id AND f.order_id = NEW.order_id AND f.money_mode = 'seller_owned') THEN
    RAISE EXCEPTION 'a payout is noted on a delivered COD order of the store''s own account' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = NEW.store_id AND m.user_id = NEW.actor_user_id AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store notes a COD payout' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.seq <> (SELECT COALESCE(pg_catalog.max(p.seq), 0) + 1 FROM public.order_cod_payout p WHERE p.store_id = NEW.store_id AND p.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'COD payout notes follow each other' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.received_on > (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date OR NEW.received_on < (o.paid_at AT TIME ZONE 'Asia/Jakarta')::date THEN
    RAISE EXCEPTION 'the payout day lies between the delivery and today' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_cod_payout_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_cod_payout_guard BEFORE INSERT OR UPDATE ON public.order_cod_payout FOR EACH ROW EXECUTE FUNCTION public.order_cod_payout_guard();
