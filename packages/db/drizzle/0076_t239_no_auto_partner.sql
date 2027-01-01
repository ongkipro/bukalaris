-- T-239: no store is registered with the courier aggregator by itself. A new store gets no waiting Partner row any more, and the rows that still wait
-- are closed for good: the identities of accounts are retained (shipping_account_guard), and `disabled` cannot be left again.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
-- Waiting ticks of the two retired schedules. First, so that the lock below is held for the store rows only; one that is written later ends in a handler that does nothing.
DELETE FROM public.job WHERE kind IN ('shipping.account.sweep', 'shipping.account.sync') AND status = 'pending';--> statement-breakpoint
-- A store that is being created right now finishes first, so the row its old trigger wrote is seen below; the next one gets the new trigger.
LOCK TABLE public.store IN SHARE MODE;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.shipping_store_bootstrap() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.store_shipping_account (store_id, kind, status, external_user_id)
  VALUES (NEW.id, 'platform_master', 'active', 'store:' || NEW.id::text)
  ON CONFLICT (store_id, kind) DO NOTHING;
  RETURN NEW;
END $$;--> statement-breakpoint
UPDATE public.store_shipping_account SET status = 'disabled', provisioning_until = NULL, next_retry_at = NULL, updated_at = pg_catalog.now()
WHERE kind = 'partner_managed' AND status = 'pending' AND sealed_key IS NULL AND mengantar_seller_id IS NULL
  AND (provisioning_until IS NULL OR provisioning_until <= pg_catalog.now()); -- one that is being answered right now keeps its answer; nothing asks again for it
