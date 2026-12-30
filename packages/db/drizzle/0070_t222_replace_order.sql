-- T-222: "Ubah pesanan" ends an order and places another one in its stead. The new order names the old one; the column stays null everywhere else.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "order" ADD COLUMN "replaces_order_id" bigint;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_replaces_fk" FOREIGN KEY ("store_id","replaces_order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "order" VALIDATE CONSTRAINT "order_replaces_fk";--> statement-breakpoint
CREATE UNIQUE INDEX "order_replaces_uq" ON "order" USING btree ("store_id","replaces_order_id") WHERE "order"."replaces_order_id" is not null;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_replaces_chk" CHECK ("order"."replaces_order_id" <> "order"."id");--> statement-breakpoint

-- ===== T-222: the link is written with the new order and never changes, and the old order is over by then: `cancelled` is terminal (order_status_guard), so
-- no buyer ever has two live orders for one sale. A paid order is never replaced. The function runs as the caller, under the store policy.
CREATE FUNCTION public.order_replaces_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.replaces_order_id IS DISTINCT FROM OLD.replaces_order_id THEN
      RAISE EXCEPTION 'the replaced order is named once, at submit' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.replaces_order_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.replaces_order_id AND o.status = 'cancelled' AND o.paid_at IS NULL) THEN
    RAISE EXCEPTION 'order % can only be replaced once it is cancelled and unpaid', NEW.replaces_order_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.order_replaces_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER order_replaces_guard BEFORE INSERT OR UPDATE OF replaces_order_id ON public."order" FOR EACH ROW EXECUTE FUNCTION public.order_replaces_guard();
