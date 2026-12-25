CREATE TABLE "order_own_waybill_end" (
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"outcome" text NOT NULL,
	"happened_on" date NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_own_waybill_end_pk" PRIMARY KEY("store_id","order_id"),
	CONSTRAINT "order_own_waybill_end_chk" CHECK ("order_own_waybill_end"."outcome" in ('completed', 'returned') and length(btrim("order_own_waybill_end"."reason")) between 5 and 500)
);
--> statement-breakpoint
CREATE TABLE "order_return_line" (
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"sellable" integer,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_return_line_pk" PRIMARY KEY("order_id","variant_id"),
	CONSTRAINT "order_return_line_chk" CHECK ("order_return_line"."quantity" > 0 and ("order_return_line"."sellable" is null or "order_return_line"."sellable" between 0 and "order_return_line"."quantity") and ("order_return_line"."sellable" is null) = ("order_return_line"."decided_by" is null) and ("order_return_line"."sellable" is null) = ("order_return_line"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "order_own_waybill_end" ADD CONSTRAINT "order_own_waybill_end_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_return_line" ADD CONSTRAINT "order_return_line_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_return_line" ADD CONSTRAINT "order_return_line_line_fk" FOREIGN KEY ("order_id","variant_id") REFERENCES "public"."order_line"("order_id","variant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_return_line_open_idx" ON "order_return_line" USING btree ("store_id","order_id") WHERE "order_return_line"."sellable" is null;--> statement-breakpoint

-- ===== T-193: the owner ends an order shipped with an own waybill. T-194: returned goods wait for a check. =====
-- Two store tables under the store policy. The seller login may add a record of the owner, never change or delete one; on a return line it writes only the decision.
ALTER TABLE public.order_own_waybill_end ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_own_waybill_end FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_own_waybill_end USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.order_return_line ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.order_return_line FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.order_return_line USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT ON public.order_own_waybill_end TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.order_return_line TO bukalaris_app;--> statement-breakpoint
GRANT UPDATE (sellable, decided_by, decided_at) ON public.order_return_line TO bukalaris_app;--> statement-breakpoint

-- T-193. The record is refused unless the order is a physical one on its way, its money never touches Bukalaris (frozen `seller_owned`: a seller can never
-- create a platform credit, ADR-0006 decision 4), no courier booking gives it a status, the writer is an owner of the store, and the day lies between the
-- day it was shipped and today (WIB). An ended booking (cancelled, failed) or one that never reached the courier (awaiting_account without a courier order)
-- gives no status, unless the order still carries that booking's waybill. The record carries the time of its transaction, whatever the caller sends.
CREATE FUNCTION public.order_own_waybill_end_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  o record;
  v_shipped timestamptz;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'the end of an order is recorded once and never changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := pg_catalog.now();
  SELECT x.status, x.has_physical, x.tracking_number, x.created_at INTO o FROM public."order" x WHERE x.store_id = NEW.store_id AND x.id = NEW.order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'shipped' OR NOT o.has_physical THEN
    RAISE EXCEPTION 'only a parcel on its way is ended by the owner' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.order_financials f WHERE f.store_id = NEW.store_id AND f.order_id = NEW.order_id AND f.money_mode = 'seller_owned') THEN
    RAISE EXCEPTION 'an order whose money Bukalaris holds is ended by the courier or by an approved manual completion' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shipment s WHERE s.store_id = NEW.store_id AND s.order_id = NEW.order_id
               AND (COALESCE(s.tracking_number, '') = COALESCE(o.tracking_number, '')
                 OR NOT (s.status IN ('cancelled', 'failed') OR (s.status = 'awaiting_account' AND s.provider_order_id IS NULL)))) THEN
    RAISE EXCEPTION 'the courier decides the end of a parcel booked on the courier account' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = NEW.store_id AND m.user_id = NEW.actor_user_id AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store ends an order' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pg_catalog.max(h.created_at) INTO v_shipped FROM public.order_status_history h
   WHERE h.store_id = NEW.store_id AND h.order_id = NEW.order_id AND h.to_status = 'shipped' AND h.from_status <> 'shipped';
  IF NEW.happened_on > (pg_catalog.now() AT TIME ZONE 'Asia/Jakarta')::date OR NEW.happened_on < (COALESCE(v_shipped, o.created_at) AT TIME ZONE 'Asia/Jakarta')::date THEN
    RAISE EXCEPTION 'the day lies between the day the order was shipped and today' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_own_waybill_end_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_own_waybill_end_guard BEFORE INSERT OR UPDATE ON public.order_own_waybill_end FOR EACH ROW EXECUTE FUNCTION public.order_own_waybill_end_guard();--> statement-breakpoint

-- The guard of migration 0025, unchanged but for that exception.
CREATE OR REPLACE FUNCTION "order_status_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = OLD."status" THEN
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD."status" = 'awaiting_confirmation' AND NEW."status" IN ('on_hold', 'placed', 'cancelled')) OR
    (OLD."status" = 'on_hold' AND NEW."status" IN ('placed', 'cancelled')) OR
    (OLD."status" = 'awaiting_payment' AND ((NEW."status" = 'placed' AND NEW."has_physical") OR NEW."status" = 'cancelled')) OR
    (OLD."status" = 'awaiting_payment' AND NEW."status" = 'completed' AND NOT NEW."has_physical") OR
    (OLD."status" = 'placed' AND ((NEW."status" IN ('processing', 'shipped', 'completed') AND NEW."has_physical") OR NEW."status" = 'cancelled')) OR
    (OLD."status" = 'processing' AND NEW."status" IN ('shipped', 'completed', 'cancelled')) OR
    (OLD."status" = 'shipped' AND NEW."status" IN ('completed', 'returned', 'cancelled')) OR
    (OLD."status" = 'shipped' AND NEW."status" = 'processing' AND NEW."shipping_account_kind" = 'seller_owned' AND NEW."tracking_number" IS NULL
      AND (pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') OR pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER')))
  ) THEN
    RAISE EXCEPTION 'order status % -> % is not a legal move', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" IN ('completed', 'returned')
     AND NOT (NOT NEW."has_physical" AND OLD."status" = 'awaiting_payment' AND NEW."status" = 'completed')
     AND NOT (pg_catalog.pg_has_role(session_user, 'bukalaris_platform', 'MEMBER') OR pg_catalog.pg_has_role(session_user, 'bukalaris_owner', 'MEMBER')) THEN
    -- T-193: the one exception is a parcel shipped with an own waybill, ended by the owner's record of this very transaction.
    IF NOT (OLD."status" = 'shipped' AND EXISTS (SELECT 1 FROM public.order_own_waybill_end r
              WHERE r.store_id = NEW."store_id" AND r.order_id = NEW."id" AND r.outcome = NEW."status" AND r.created_at = pg_catalog.now())) THEN
      RAISE EXCEPTION 'only the courier writer or an approved manual completion moves an order to % (the seller login cannot)', NEW."status" USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- T-194. Whoever moves an order to `returned` (the courier writer, the owner's record), its tracked lines wait for a check instead of going back to stock.
-- The login roles never write a line themselves. Under FORCE ROW LEVEL SECURITY the function sees only the store of the transaction, so a move without that
-- context is refused: otherwise the goods would vanish from stock without anybody being asked.
CREATE FUNCTION public.order_return_lines() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.store_id IS DISTINCT FROM public.app_store_id() THEN
    RAISE EXCEPTION 'an order becomes returned only inside the context of its store' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.order_return_line (store_id, order_id, variant_id, quantity)
  SELECT l.store_id, l.order_id, l.variant_id, l.quantity FROM public.order_line l WHERE l.store_id = NEW.store_id AND l.order_id = NEW.id AND l.track_stock;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_return_lines() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER order_return_lines AFTER UPDATE OF status ON public."order" FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'returned') EXECUTE FUNCTION public.order_return_lines();--> statement-breakpoint

-- A line is decided once, so its sellable units can never go back to stock twice.
CREATE FUNCTION public.order_return_line_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.sellable IS NOT NULL OR NEW.sellable IS NULL OR (NEW.store_id, NEW.order_id, NEW.variant_id, NEW.quantity, NEW.created_at) IS DISTINCT FROM (OLD.store_id, OLD.order_id, OLD.variant_id, OLD.quantity, OLD.created_at) THEN
    RAISE EXCEPTION 'a return line is decided once and never changed' USING ERRCODE = 'check_violation';
  END IF;
  NEW.decided_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER order_return_line_guard BEFORE UPDATE ON public.order_return_line FOR EACH ROW EXECUTE FUNCTION public.order_return_line_guard();
