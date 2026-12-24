-- ===== T-201: the hourly look for orders that wait too long for their store runs without a store, like every sweep.
INSERT INTO public.platform_job_kind (kind) VALUES ('order.late_sweep') ON CONFLICT (kind) DO NOTHING;
