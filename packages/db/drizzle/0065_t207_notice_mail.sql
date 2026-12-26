ALTER TABLE "platform_notice" ADD COLUMN "by_mail" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_notice" ADD COLUMN "mails_queued" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_notice" ADD COLUMN "mailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_notice" ADD CONSTRAINT "platform_notice_mail_chk" CHECK ("platform_notice"."mails_queued" >= 0 and ("platform_notice"."by_mail" or ("platform_notice"."mails_queued" = 0 and "platform_notice"."mailed_at" is null)));--> statement-breakpoint

-- ===== T-207: a notice that also goes by e-mail =====================================================================================================
-- Every notice published before this stays what it was: a band only, never mailed. `by_mail` is written once, with the notice; the worker counts.
GRANT UPDATE (mails_queued, mailed_at) ON public.platform_notice TO bukalaris_platform;--> statement-breakpoint
INSERT INTO public.platform_job_kind (kind) VALUES ('notice.mail') ON CONFLICT (kind) DO NOTHING;
