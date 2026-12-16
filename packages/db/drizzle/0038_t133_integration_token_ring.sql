-- ===== T-133 (SEC-22, D-63): the integration-token ring and its re-seal job.
-- The hourly `integration.tokens.reseal` job (JOB-40, registered in `storefront/jobs.ts`, body `resealIntegrationTokens` in
-- `storefront/signals.ts`) moves every Meta and TikTok server token to the first key of `KEYRING_INTEGRATION_TOKENS`.
-- 1. A platform job runs only when its kind is listed here.
INSERT INTO public.platform_job_kind (kind) VALUES ('integration.tokens.reseal') ON CONFLICT (kind) DO NOTHING;--> statement-breakpoint
-- 2. The job locks each destination row and rewrites its envelope as the platform role. Like the payment-ring re-seal (migration 0020), the
--    platform role gains UPDATE on the one envelope column only; it also lets the row be locked once the T-59 contract narrows the grants.
GRANT UPDATE (token_ciphertext) ON public.signal_destination TO bukalaris_platform;
