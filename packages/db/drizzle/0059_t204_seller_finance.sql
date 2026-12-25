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
--> statement-breakpoint

CREATE TABLE "order_bank_transfer_extension" (
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"seq" integer NOT NULL,
	"days" integer NOT NULL,
	"previous_expires_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_bank_transfer_extension_pk" PRIMARY KEY("store_id","order_id","seq"),
	CONSTRAINT "order_bank_transfer_extension_chk" CHECK ("order_bank_transfer_extension"."seq" > 0 and "order_bank_transfer_extension"."days" between 1 and 3 and "order_bank_transfer_extension"."expires_at" > "order_bank_transfer_extension"."previous_expires_at")
);
--> statement-breakpoint
ALTER TABLE "order_bank_transfer_extension" ADD CONSTRAINT "order_bank_transfer_extension_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- ===== T-204 S-08: the store gives the buyer of an unpaid bank transfer more time. =====
-- A store table under the store policy, append-only. The frozen record of the order (`order_bank_transfer`) is not touched; the platform login reads
-- the rows for the expiry sweep.
ALTER TABLE public.order_bank_transfer_extension ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_bank_transfer_extension FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_bank_transfer_extension USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT ON public.order_bank_transfer_extension TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.order_bank_transfer_extension TO bukalaris_platform;--> statement-breakpoint

-- Under the lock of the order (the expiry sweep takes the same one): the order still waits for its transfer, the deadline in force has not passed, the
-- writer is an owner of the store, and all extensions of the order together stay within seven days. Both ends of the row are computed here.
CREATE FUNCTION public.order_bank_transfer_extension_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_deadline timestamptz;
  v_days bigint;
  v_seq integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'an extension of a payment deadline is never changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.payment_method = 'bank_transfer' AND o.status = 'awaiting_payment' FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.bank_transfer_confirmation c WHERE c.store_id = NEW.store_id AND c.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'only an unpaid bank-transfer order gets more time' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = NEW.store_id AND m.user_id = NEW.actor_user_id AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store extends a payment deadline' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pg_catalog.max(x.expires_at), COALESCE(pg_catalog.sum(x.days), 0), COALESCE(pg_catalog.max(x.seq), 0) INTO v_deadline, v_days, v_seq
    FROM public.order_bank_transfer_extension x WHERE x.store_id = NEW.store_id AND x.order_id = NEW.order_id;
  SELECT GREATEST(t.expires_at, v_deadline) INTO v_deadline FROM public.order_bank_transfer t WHERE t.store_id = NEW.store_id AND t.order_id = NEW.order_id;
  IF v_deadline IS NULL OR v_deadline <= pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'a payment deadline is extended before it passes' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.seq <> v_seq + 1 THEN
    RAISE EXCEPTION 'extensions follow each other' USING ERRCODE = 'check_violation';
  END IF;
  IF v_days + NEW.days > 7 THEN
    RAISE EXCEPTION 'a payment deadline is extended by at most seven days in all' USING ERRCODE = 'check_violation';
  END IF;
  NEW.previous_expires_at := v_deadline;
  NEW.expires_at := v_deadline + NEW.days * interval '24 hours';
  NEW.created_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_bank_transfer_extension_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_bank_transfer_extension_guard BEFORE INSERT OR UPDATE ON public.order_bank_transfer_extension FOR EACH ROW EXECUTE FUNCTION public.order_bank_transfer_extension_guard();
--> statement-breakpoint

ALTER TABLE "order_bank_transfer" ADD COLUMN "unique_code" integer;--> statement-breakpoint
ALTER TABLE "store_bank_transfer" ADD COLUMN "unique_code" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_bank_transfer" ADD CONSTRAINT "order_bank_transfer_code_chk" CHECK ("order_bank_transfer"."unique_code" between 1 and 999);--> statement-breakpoint

-- ===== T-204 S-04: a unique code on the amount of a transfer, only for a store that turned it on ==================================================
-- Two new columns, both without effect on existing rows: every store starts with the code off and no order placed before has one. The guard is what makes
-- the code usable: the store has it on, the order is unpaid with something to pay, and no other unpaid transfer order of the store has the same code or
-- waits for the same amount. It locks the settings row of the store, so orders placed at the same moment are checked one after the other.
CREATE FUNCTION public.order_bank_transfer_code_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_on boolean;
  v_total bigint;
BEGIN
  SELECT s.unique_code INTO v_on FROM public.store_bank_transfer s WHERE s.store_id = NEW.store_id FOR UPDATE;
  IF v_on IS NOT TRUE THEN
    RAISE EXCEPTION 'the store has no unique code on its transfers' USING ERRCODE = 'check_violation';
  END IF;
  SELECT o.total INTO v_total FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.status = 'awaiting_payment';
  IF v_total IS NULL OR v_total <= 0 THEN
    RAISE EXCEPTION 'a unique code needs an unpaid order with a bill' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.order_bank_transfer t JOIN public."order" o ON o.store_id = t.store_id AND o.id = t.order_id
              WHERE t.store_id = NEW.store_id AND o.status = 'awaiting_payment'
                AND (t.unique_code = NEW.unique_code OR o.total + COALESCE(t.unique_code, 0) = v_total + NEW.unique_code)) THEN
    RAISE EXCEPTION 'another unpaid order waits for this unique code or amount' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_bank_transfer_code_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_bank_transfer_code_guard BEFORE INSERT ON public.order_bank_transfer FOR EACH ROW WHEN (NEW.unique_code IS NOT NULL) EXECUTE FUNCTION public.order_bank_transfer_code_guard();
