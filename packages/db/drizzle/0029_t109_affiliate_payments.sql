CREATE TABLE "affiliate_bank_account" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_bank_account_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"affiliate_id" bigint NOT NULL,
	"bank_code" text NOT NULL,
	"account_number" text NOT NULL,
	"holder_name" text NOT NULL,
	"step_up_session_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_bank_account_chk" CHECK ("affiliate_bank_account"."bank_code" ~ '^[A-Z0-9]{2,12}$' and "affiliate_bank_account"."account_number" ~ '^[0-9]{5,24}$' and char_length(btrim("affiliate_bank_account"."holder_name")) between 2 and 120)
);
--> statement-breakpoint
CREATE TABLE "affiliate_correction" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_correction_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"affiliate_id" bigint NOT NULL,
	"commission_id" bigint,
	"amount_idr" bigint NOT NULL,
	"reason" text NOT NULL,
	"payment_id" bigint,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_correction_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "affiliate_correction_chk" CHECK ("affiliate_correction"."amount_idr" <> 0 and char_length(btrim("affiliate_correction"."reason")) between 1 and 300 and char_length(btrim("affiliate_correction"."created_by")) between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "affiliate_payment" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_payment_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"affiliate_id" bigint NOT NULL,
	"kind" text DEFAULT 'payment' NOT NULL,
	"reverses_payment_id" bigint,
	"amount_idr" bigint NOT NULL,
	"method" text,
	"payer_bank_code" text,
	"payer_account_name" text,
	"payee_bank_code" text,
	"payee_account_number" text,
	"bank_reference" text,
	"transferred_at" timestamp with time zone,
	"reason" text,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_payment_reverses_uq" UNIQUE("reverses_payment_id"),
	CONSTRAINT "affiliate_payment_store_id_uq" UNIQUE("store_id","id"),
	CONSTRAINT "affiliate_payment_shape_chk" CHECK (("affiliate_payment"."kind" = 'payment' and "affiliate_payment"."reverses_payment_id" is null and "affiliate_payment"."amount_idr" > 0 and "affiliate_payment"."reason" is null and "affiliate_payment"."method" in ('bank_transfer')
        and "affiliate_payment"."payer_bank_code" ~ '^[A-Z0-9]{2,12}$' and "affiliate_payment"."payee_bank_code" ~ '^[A-Z0-9]{2,12}$' and "affiliate_payment"."payee_account_number" ~ '^[0-9]{5,24}$'
        and char_length(btrim("affiliate_payment"."payer_account_name")) between 2 and 120 and char_length(btrim("affiliate_payment"."bank_reference")) between 3 and 64 and "affiliate_payment"."transferred_at" is not null)
      or ("affiliate_payment"."kind" = 'reversal' and "affiliate_payment"."reverses_payment_id" is not null and "affiliate_payment"."amount_idr" < 0 and char_length(btrim(coalesce("affiliate_payment"."reason", ''))) between 1 and 300 and "affiliate_payment"."method" is null
        and "affiliate_payment"."payer_bank_code" is null and "affiliate_payment"."payer_account_name" is null and "affiliate_payment"."payee_bank_code" is null and "affiliate_payment"."payee_account_number" is null and "affiliate_payment"."bank_reference" is null and "affiliate_payment"."transferred_at" is null)),
	CONSTRAINT "affiliate_payment_actor_chk" CHECK (char_length(btrim("affiliate_payment"."recorded_by")) between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "affiliate_payment_item" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_payment_item_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"payment_id" bigint NOT NULL,
	"commission_id" bigint,
	"correction_id" bigint,
	"amount_idr" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_payment_item_commission_uq" UNIQUE("payment_id","commission_id"),
	CONSTRAINT "affiliate_payment_item_correction_uq" UNIQUE("payment_id","correction_id"),
	CONSTRAINT "affiliate_payment_item_chk" CHECK ((("affiliate_payment_item"."commission_id" is null) <> ("affiliate_payment_item"."correction_id" is null)) and "affiliate_payment_item"."amount_idr" <> 0 and ("affiliate_payment_item"."commission_id" is null or "affiliate_payment_item"."amount_idr" > 0))
);
--> statement-breakpoint
CREATE TABLE "affiliate_payment_response" (
	"payment_id" bigint PRIMARY KEY NOT NULL,
	"store_id" bigint NOT NULL,
	"affiliate_id" bigint NOT NULL,
	"outcome" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_payment_response_chk" CHECK ("affiliate_payment_response"."outcome" in ('confirmed', 'disputed') and (("affiliate_payment_response"."outcome" = 'disputed') = ("affiliate_payment_response"."reason" is not null)) and ("affiliate_payment_response"."reason" is null or char_length(btrim("affiliate_payment_response"."reason")) between 3 and 300))
);
--> statement-breakpoint
CREATE TABLE "affiliate_programme_freeze" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_programme_freeze_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"reason" text NOT NULL,
	"frozen_by" text NOT NULL,
	"frozen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lift_reason" text,
	"lifted_by" text,
	"lifted_at" timestamp with time zone,
	CONSTRAINT "affiliate_programme_freeze_chk" CHECK (char_length(btrim("affiliate_programme_freeze"."reason")) between 1 and 300 and char_length(btrim("affiliate_programme_freeze"."frozen_by")) between 1 and 120
        and (("affiliate_programme_freeze"."lifted_at" is null) = ("affiliate_programme_freeze"."lifted_by" is null)) and (("affiliate_programme_freeze"."lifted_at" is null) = ("affiliate_programme_freeze"."lift_reason" is null))
        and ("affiliate_programme_freeze"."lift_reason" is null or char_length(btrim("affiliate_programme_freeze"."lift_reason")) between 1 and 300))
);
--> statement-breakpoint
CREATE TABLE "affiliate_terms_acceptance" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "affiliate_terms_acceptance_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"kind" text DEFAULT 'programme' NOT NULL,
	"version" integer NOT NULL,
	"accepted_by" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_terms_acceptance_uq" UNIQUE("store_id","kind","version"),
	CONSTRAINT "affiliate_terms_acceptance_chk" CHECK ("affiliate_terms_acceptance"."kind" = 'programme' and char_length(btrim("affiliate_terms_acceptance"."accepted_by")) between 1 and 120)
);
--> statement-breakpoint
CREATE TABLE "affiliate_terms_version" (
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"draft" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_terms_version_pk" PRIMARY KEY("kind","version"),
	CONSTRAINT "affiliate_terms_version_chk" CHECK ("affiliate_terms_version"."kind" in ('programme', 'notice') and "affiliate_terms_version"."version" >= 1 and char_length(btrim("affiliate_terms_version"."title")) between 5 and 200 and char_length(btrim("affiliate_terms_version"."body")) between 50 and 20000)
);
--> statement-breakpoint
ALTER TABLE "affiliate_commission" ADD COLUMN "payment_id" bigint;--> statement-breakpoint
ALTER TABLE "affiliate_commission" ADD CONSTRAINT "affiliate_commission_store_id_uq" UNIQUE("store_id","id");--> statement-breakpoint
ALTER TABLE "affiliate_membership" ADD COLUMN "notice_version" integer;--> statement-breakpoint
ALTER TABLE "affiliate_policy" ADD COLUMN "arrears_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliate_bank_account" ADD CONSTRAINT "affiliate_bank_account_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_correction" ADD CONSTRAINT "affiliate_correction_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_correction" ADD CONSTRAINT "affiliate_correction_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_correction" ADD CONSTRAINT "affiliate_correction_commission_fk" FOREIGN KEY ("store_id","commission_id") REFERENCES "public"."affiliate_commission"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_correction" ADD CONSTRAINT "affiliate_correction_payment_fk" FOREIGN KEY ("store_id","payment_id") REFERENCES "public"."affiliate_payment"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment" ADD CONSTRAINT "affiliate_payment_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment" ADD CONSTRAINT "affiliate_payment_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment" ADD CONSTRAINT "affiliate_payment_reverses_fk" FOREIGN KEY ("store_id","reverses_payment_id") REFERENCES "public"."affiliate_payment"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment_item" ADD CONSTRAINT "affiliate_payment_item_payment_fk" FOREIGN KEY ("store_id","payment_id") REFERENCES "public"."affiliate_payment"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment_item" ADD CONSTRAINT "affiliate_payment_item_commission_fk" FOREIGN KEY ("store_id","commission_id") REFERENCES "public"."affiliate_commission"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment_item" ADD CONSTRAINT "affiliate_payment_item_correction_fk" FOREIGN KEY ("store_id","correction_id") REFERENCES "public"."affiliate_correction"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment_response" ADD CONSTRAINT "affiliate_payment_response_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_payment_response" ADD CONSTRAINT "affiliate_payment_response_payment_fk" FOREIGN KEY ("store_id","payment_id") REFERENCES "public"."affiliate_payment"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_programme_freeze" ADD CONSTRAINT "affiliate_programme_freeze_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_terms_acceptance" ADD CONSTRAINT "affiliate_terms_acceptance_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_terms_acceptance" ADD CONSTRAINT "affiliate_terms_acceptance_version_fk" FOREIGN KEY ("kind","version") REFERENCES "public"."affiliate_terms_version"("kind","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_bank_account_affiliate_idx" ON "affiliate_bank_account" USING btree ("affiliate_id","id");--> statement-breakpoint
CREATE INDEX "affiliate_correction_pair_idx" ON "affiliate_correction" USING btree ("store_id","affiliate_id","id");--> statement-breakpoint
CREATE INDEX "affiliate_payment_pair_idx" ON "affiliate_payment" USING btree ("store_id","affiliate_id","id");--> statement-breakpoint
CREATE INDEX "affiliate_payment_affiliate_idx" ON "affiliate_payment" USING btree ("affiliate_id","id");--> statement-breakpoint
CREATE INDEX "affiliate_payment_item_commission_idx" ON "affiliate_payment_item" USING btree ("commission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "affiliate_programme_freeze_open_uq" ON "affiliate_programme_freeze" USING btree ("store_id") WHERE "affiliate_programme_freeze"."lifted_at" is null;--> statement-breakpoint
ALTER TABLE "affiliate_commission" ADD CONSTRAINT "affiliate_commission_payment_fk" FOREIGN KEY ("store_id","payment_id") REFERENCES "public"."affiliate_payment"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_commission" ADD CONSTRAINT "affiliate_commission_payment_chk" CHECK (("affiliate_commission"."status" in ('paid', 'confirmed', 'disputed')) = ("affiliate_commission"."payment_id" is not null));--> statement-breakpoint
ALTER TABLE "affiliate_policy" ADD CONSTRAINT "affiliate_policy_arrears_chk" CHECK ("affiliate_policy"."arrears_days" between 1 and 365);--> statement-breakpoint
ALTER TABLE "four_eyes_rule" DROP CONSTRAINT "four_eyes_rule_cap_chk";--> statement-breakpoint
ALTER TABLE "operator_grant" DROP CONSTRAINT "operator_grant_cap_chk";--> statement-breakpoint
ALTER TABLE "operator_grant_event" DROP CONSTRAINT "operator_grant_event_cap_chk";--> statement-breakpoint
ALTER TABLE "four_eyes_rule" ADD CONSTRAINT "four_eyes_rule_cap_chk" CHECK ("four_eyes_rule"."capability" in ('dashboard.read', 'tenants.read', 'tenants.manage', 'tenants.verify', 'shipping.manage', 'billing.read', 'billing.manage', 'finance.read', 'payouts.process', 'refunds.process', 'payouts.reconcile', 'ledger.adjust', 'affiliate.accounts.read', 'affiliate.accounts.review', 'affiliate.policy.manage', 'affiliate.payout.process', 'affiliate.disputes.manage', 'affiliate.arrears.read', 'affiliate.programme.freeze', 'accounts.read', 'accounts.support', 'accounts.suspend', 'accounts.identifiers.review', 'accounts.reveal', 'members.recover', 'cases.read', 'cases.write', 'moderation.manage', 'complaints.manage', 'privacy.requests.manage', 'incidents.manage', 'compliance.read', 'privacy.export.approve', 'tax.read', 'tax.manage', 'tax.approve', 'tax.remit', 'tax.documents.issue', 'tax.identity.review', 'tax.period.close', 'settings.manage', 'providers.read', 'providers.manage', 'logs.read', 'ops.read', 'audit.read', 'audit.export', 'ops.issues.report', 'ops.issues.manage', 'ops.issues.attachments', 'ops.jobs.manage', 'updates.write', 'updates.publish', 'staff.read', 'staff.manage', 'access.review', 'break_glass.approve'));--> statement-breakpoint
ALTER TABLE "operator_grant" ADD CONSTRAINT "operator_grant_cap_chk" CHECK ("operator_grant"."capability" in ('dashboard.read', 'tenants.read', 'tenants.manage', 'tenants.verify', 'shipping.manage', 'billing.read', 'billing.manage', 'finance.read', 'payouts.process', 'refunds.process', 'payouts.reconcile', 'ledger.adjust', 'affiliate.accounts.read', 'affiliate.accounts.review', 'affiliate.policy.manage', 'affiliate.payout.process', 'affiliate.disputes.manage', 'affiliate.arrears.read', 'affiliate.programme.freeze', 'accounts.read', 'accounts.support', 'accounts.suspend', 'accounts.identifiers.review', 'accounts.reveal', 'members.recover', 'cases.read', 'cases.write', 'moderation.manage', 'complaints.manage', 'privacy.requests.manage', 'incidents.manage', 'compliance.read', 'privacy.export.approve', 'tax.read', 'tax.manage', 'tax.approve', 'tax.remit', 'tax.documents.issue', 'tax.identity.review', 'tax.period.close', 'settings.manage', 'providers.read', 'providers.manage', 'logs.read', 'ops.read', 'audit.read', 'audit.export', 'ops.issues.report', 'ops.issues.manage', 'ops.issues.attachments', 'ops.jobs.manage', 'updates.write', 'updates.publish', 'staff.read', 'staff.manage', 'access.review', 'break_glass.approve'));--> statement-breakpoint
ALTER TABLE "operator_grant_event" ADD CONSTRAINT "operator_grant_event_cap_chk" CHECK ("operator_grant_event"."capability" in ('dashboard.read', 'tenants.read', 'tenants.manage', 'tenants.verify', 'shipping.manage', 'billing.read', 'billing.manage', 'finance.read', 'payouts.process', 'refunds.process', 'payouts.reconcile', 'ledger.adjust', 'affiliate.accounts.read', 'affiliate.accounts.review', 'affiliate.policy.manage', 'affiliate.payout.process', 'affiliate.disputes.manage', 'affiliate.arrears.read', 'affiliate.programme.freeze', 'accounts.read', 'accounts.support', 'accounts.suspend', 'accounts.identifiers.review', 'accounts.reveal', 'members.recover', 'cases.read', 'cases.write', 'moderation.manage', 'complaints.manage', 'privacy.requests.manage', 'incidents.manage', 'compliance.read', 'privacy.export.approve', 'tax.read', 'tax.manage', 'tax.approve', 'tax.remit', 'tax.documents.issue', 'tax.identity.review', 'tax.period.close', 'settings.manage', 'providers.read', 'providers.manage', 'logs.read', 'ops.read', 'audit.read', 'audit.export', 'ops.issues.report', 'ops.issues.manage', 'ops.issues.attachments', 'ops.jobs.manage', 'updates.write', 'updates.publish', 'staff.read', 'staff.manage', 'access.review', 'break_glass.approve'));--> statement-breakpoint

-- ===== T-109 affiliate payment records, shared statement, arrears and the frozen programme (ADR-0015 decisions 4 to 9; C-A2, C-A5, C-A7, C-A8; D-29, D-31, D-32, D-38 A; D-39) =====
-- Hand-written; everything of T-109 that drizzle-kit does not generate sits in this one section. (The generated part above was reordered by hand in one
-- place: the `affiliate_commission_store_id_uq` key is added before the foreign keys that reference it.) Function bodies keep to the definer invariant:
-- pinned search_path, every relation schema-qualified, no dynamic SQL. Nothing here rewrites an existing row: the new columns start NULL (payment pointer,
-- notice version) or at the decided default (arrears days 14), so every existing obligation stays as it is and becomes payable exactly as before.

-- 1. Isolation and grants (the isolation registry is the source; the T-59 contract block is regenerated from it). Payments, their items, corrections,
--    the affiliate's answers, freezes and terms acceptances are store records (`tenant`); the affiliate reads its side through the statement functions
--    below. The seller writes payments, items, corrections and its terms acceptance itself (guards below hold every rule for every role); answers are
--    written only by affiliate_respond_payment(); freezes only by the Owner console (platform pool). Bank details are the affiliate's own (`affiliate`).
ALTER TABLE public.affiliate_payment ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_payment FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_payment USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_payment_item ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_payment_item FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_payment_item USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_correction ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_correction FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_correction USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_payment_response ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_payment_response FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_payment_response USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_programme_freeze ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_programme_freeze FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_programme_freeze USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_terms_acceptance ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_terms_acceptance FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.affiliate_terms_acceptance USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
ALTER TABLE public.affiliate_bank_account ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.affiliate_bank_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY affiliate_isolation ON public.affiliate_bank_account USING (affiliate_id = public.app_affiliate_id()) WITH CHECK (affiliate_id = public.app_affiliate_id());--> statement-breakpoint
REVOKE ALL ON public.affiliate_payment, public.affiliate_payment_item, public.affiliate_correction, public.affiliate_payment_response, public.affiliate_programme_freeze,
  public.affiliate_terms_version, public.affiliate_terms_acceptance, public.affiliate_bank_account FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT ON public.affiliate_payment, public.affiliate_payment_item, public.affiliate_correction, public.affiliate_terms_acceptance, public.affiliate_bank_account TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.affiliate_payment_response, public.affiliate_programme_freeze, public.affiliate_terms_version TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.affiliate_payment, public.affiliate_payment_item, public.affiliate_correction, public.affiliate_payment_response, public.affiliate_terms_version, public.affiliate_terms_acceptance, public.affiliate_bank_account TO bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.affiliate_programme_freeze TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (arrears_days, updated_by) ON public.affiliate_policy TO bukalaris_platform;--> statement-breakpoint

-- 2. The texts of decision 8, version 1 each, DRAFT (owner-approved wording replaces them as a new version; `draft` stays true until then, like T-116).
--    Append-only through the T-116 guard.
INSERT INTO public.affiliate_terms_version (kind, version, title, body, draft, created_by) VALUES
  ('programme', 1, 'Syarat Program Afiliasi Toko (DRAF)',
   E'DRAF — belum disetujui pemilik platform dan belum ditinjau penasihat hukum.\n\n1. Komisi afiliasi adalah kewajiban toko Anda.\nKomisi setiap pesanan yang diatribusikan ke afiliator menjadi kewajiban toko Anda dan dibayar langsung oleh Anda kepada afiliator, di luar Bukalaris. Bukalaris tidak memegang, menjamin, menalangi, atau memotong komisi dari penjualan Anda.\n\n2. Catatan pembayaran.\nSetiap pembayaran komisi Anda catat di Bukalaris beserta data transaksi bank yang Anda ketik sendiri. Catatan yang sudah tersimpan tidak bisa diubah; kesalahan diperbaiki dengan catatan pembatalan.\n\n3. Tunggakan.\nKomisi yang sudah dapat dibayar dan belum dibayar lebih lama dari batas yang ditetapkan platform terlihat sebagai tunggakan oleh afiliator dan oleh Bukalaris. Bukalaris dapat membekukan program afiliasi toko Anda: tidak ada anggota dan atribusi baru, sedangkan kewajiban yang sudah ada tetap harus dibayar.',
   true, 'migration:T-109'),
  ('notice', 1, 'Pemberitahuan untuk Afiliator (DRAF)',
   E'DRAF — belum disetujui pemilik platform dan belum ditinjau penasihat hukum.\n\nKomisi Anda adalah kewajiban toko yang Anda promosikan dan dibayar langsung oleh toko tersebut. Bukalaris tidak memegang, menjamin, atau menalangi komisi, dan tidak membayar komisi apa pun. Bukalaris mencatat komisi dan pembayaran yang dicatat toko agar Anda dan toko membaca angka yang sama, dan menandai tunggakan.',
   true, 'migration:T-109')
ON CONFLICT (kind, version) DO NOTHING;--> statement-breakpoint
CREATE TRIGGER affiliate_terms_version_append_only BEFORE UPDATE OR DELETE ON public.affiliate_terms_version FOR EACH ROW EXECUTE FUNCTION public.seller_terms_immutable_guard();--> statement-breakpoint

-- 3. The store's acceptance of the programme terms (decision 8): append-only, only the CURRENT version, only by an owner of the store.
CREATE FUNCTION public.affiliate_terms_acceptance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a terms acceptance is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'a terms acceptance is never edited' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NEW.version IS DISTINCT FROM (SELECT pg_catalog.max(t.version) FROM public.affiliate_terms_version t WHERE t.kind = NEW.kind) THEN
    RAISE EXCEPTION 'only the current terms version can be accepted' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership m WHERE m.store_id = NEW.store_id AND m.user_id = NEW.accepted_by AND m.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store accepts the programme terms' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.accepted_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_terms_acceptance_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_terms_acceptance_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_terms_acceptance FOR EACH ROW EXECUTE FUNCTION public.affiliate_terms_acceptance_guard();--> statement-breakpoint

-- 4. Freeze (decision 7, C-A8): written by one operator with a reason (the console service audits it); an open freeze is lifted once, with its own reason.
--    Freezing and lifting take the store's programme row FOR UPDATE, and every activation of a membership takes it FOR SHARE (section 12), so a freeze
--    and an approval serialise: an approval committed first stands, an approval after the freeze sees it (D-39 F).
CREATE FUNCTION public.affiliate_programme_freeze_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a programme freeze is never deleted; it is lifted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.affiliate_seller_policy s WHERE s.store_id = NEW.store_id FOR UPDATE;
  IF TG_OP = 'INSERT' THEN
    IF NEW.lifted_at IS NOT NULL OR NEW.lifted_by IS NOT NULL OR NEW.lift_reason IS NOT NULL THEN
      RAISE EXCEPTION 'a freeze starts open' USING ERRCODE = 'check_violation';
    END IF;
    NEW.frozen_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.store_id, NEW.reason, NEW.frozen_by, NEW.frozen_at) IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.reason, OLD.frozen_by, OLD.frozen_at)
     OR OLD.lifted_at IS NOT NULL OR NEW.lifted_by IS NULL THEN
    RAISE EXCEPTION 'a freeze is only lifted, once' USING ERRCODE = 'check_violation';
  END IF;
  NEW.lifted_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_programme_freeze_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_programme_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_programme_freeze FOR EACH ROW EXECUTE FUNCTION public.affiliate_programme_freeze_guard();--> statement-breakpoint

-- 5. Bank details (decision 9, C-A7): a change is a new row, written only in the affiliate's own context and only with a FRESH second-factor verification
--    of the affiliate's own live session that no earlier change used (the session's MFA record is newer than the previous row: single use, like a proof).
--    The same statement writes the audit row and the e-mail notice to the affiliate's address; there is no 72-hour hold (Bukalaris pays nothing). The
--    window equals STEP_UP_WINDOW_SECONDS (300 s). Never edited, never deleted.
CREATE FUNCTION public.affiliate_bank_account_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user text; v_email text; v_last timestamptz; v_masked text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'bank details are never edited or deleted; a change is a new row' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('affiliate_bank_account:' || NEW.affiliate_id::text, 0));
  SELECT a.user_id, u.email INTO v_user, v_email FROM public.affiliate a JOIN public."user" u ON u.id = a.user_id WHERE a.id = NEW.affiliate_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate % does not exist', NEW.affiliate_id USING ERRCODE = 'foreign_key_violation'; END IF;
  SELECT pg_catalog.max(b.created_at) INTO v_last FROM public.affiliate_bank_account b WHERE b.affiliate_id = NEW.affiliate_id;
  IF NOT EXISTS (SELECT 1 FROM public.session s JOIN public.session_mfa mf ON mf.session_id = s.id AND mf.user_id = s.user_id
                  WHERE s.id = NEW.step_up_session_id AND s.user_id = v_user AND s.expires_at > pg_catalog.now()
                    AND mf.verified_at > pg_catalog.now() - pg_catalog.make_interval(secs => 300) AND (v_last IS NULL OR mf.verified_at > v_last)) THEN
    RAISE EXCEPTION 'reauth_required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  v_masked := NEW.bank_code || ' ••••' || pg_catalog.right(NEW.account_number, 4);
  INSERT INTO public.audit_log (actor_user_id, store_id, action, subject_kind, subject_id, reason, access_level, outcome)
  VALUES (v_user, NULL, 'affiliate.bank_details.change', 'affiliate', NEW.affiliate_id::text, v_masked, 'write', 'allowed');
  PERFORM public.mail_enqueue(v_email, 'Rekening penerima komisi afiliasi Anda diubah',
    'Rekening penerima komisi di akun afiliasi Bukalaris Anda baru saja diganti ke ' || v_masked || ' atas nama ' || NEW.holder_name
      || '. Jika bukan Anda yang mengubahnya, segera ganti kata sandi, amankan akun Anda, dan beri tahu toko yang membayar komisi Anda.',
    NULL, NULL, NULL, NULL, NULL);
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_bank_account_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_bank_account_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_bank_account FOR EACH ROW EXECUTE FUNCTION public.affiliate_bank_account_guard();--> statement-breakpoint

-- 6. The payment record (decision 5). BEFORE: an insert needs a membership of the pair (any state: a suspended member is still owed), which it locks so
--    payments and corrections of one pair are serialised; a payment's transfer time is not in the future; a reversal undoes one payment of the same pair,
--    exactly its negative amount, never a payment the affiliate confirmed. A recorded payment is never edited or deleted, by ANY role (the owner-side demo
--    reset aside). The recorder is an owner of the store (D-39 nit, like the terms acceptance). AFTER a reversal: the commissions it covered go back to
--    `payable` and its corrections are open again (they apply to the next payment).
CREATE FUNCTION public.affiliate_payment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o public.affiliate_payment%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a recorded affiliate payment is never deleted; a mistake is fixed by a reversing record' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'a recorded affiliate payment is never edited; a mistake is fixed by a reversing record' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_WHEN = 'AFTER' THEN
    IF NEW.kind = 'reversal' THEN
      UPDATE public.affiliate_commission c SET status = 'payable', payment_id = NULL WHERE c.store_id = NEW.store_id AND c.payment_id = NEW.reverses_payment_id;
      UPDATE public.affiliate_correction k SET payment_id = NULL WHERE k.store_id = NEW.store_id AND k.payment_id = NEW.reverses_payment_id;
    END IF;
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.affiliate_membership m WHERE m.store_id = NEW.store_id AND m.affiliate_id = NEW.affiliate_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate % holds no membership of store %', NEW.affiliate_id, NEW.store_id USING ERRCODE = 'check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership ow WHERE ow.store_id = NEW.store_id AND ow.user_id = NEW.recorded_by AND ow.role = 'owner') THEN
    RAISE EXCEPTION 'only an owner of the store records an affiliate payment' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := pg_catalog.now();
  IF NEW.kind = 'payment' THEN
    IF NEW.transferred_at > pg_catalog.now() THEN RAISE EXCEPTION 'the transfer time lies in the future' USING ERRCODE = 'check_violation'; END IF;
  ELSE
    SELECT * INTO o FROM public.affiliate_payment p WHERE p.store_id = NEW.store_id AND p.id = NEW.reverses_payment_id FOR UPDATE;
    IF NOT FOUND OR o.kind <> 'payment' OR o.affiliate_id <> NEW.affiliate_id OR NEW.amount_idr <> -o.amount_idr THEN
      RAISE EXCEPTION 'a reversal undoes one payment of the same affiliate, for exactly its amount' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM public.affiliate_payment_response r WHERE r.payment_id = o.id AND r.outcome = 'confirmed') THEN
      RAISE EXCEPTION 'a payment the affiliate confirmed is not reversed' USING ERRCODE = 'BKAP4';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_payment_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_payment_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_payment FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_guard();--> statement-breakpoint
CREATE TRIGGER affiliate_payment_apply AFTER INSERT ON public.affiliate_payment FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_guard();--> statement-breakpoint

-- 7. Checked at COMMIT for every recorded payment (decision 5): its amount equals the sum of its items (covered commissions at their full amount and
--    applied corrections), it covers something, and no correction of the pair is left open (a correction applies to the NEXT payment). SQLSTATE BKAP1 /
--    BKAP3. Review M-1: the check runs for the payment row AND for every item row (two constraint triggers, one function), so an item added after
--    `SET CONSTRAINTS ... IMMEDIATE` already fired the payment's check is checked again when it is written (immediate) or at COMMIT (deferred).
CREATE FUNCTION public.affiliate_payment_sum_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.affiliate_payment%ROWTYPE; v_items integer; v_sum numeric;
BEGIN
  IF TG_TABLE_NAME = 'affiliate_payment' THEN
    p := NEW;
  ELSE
    SELECT * INTO p FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.id = NEW.payment_id;
  END IF;
  IF p.kind IS DISTINCT FROM 'payment' THEN RETURN NULL; END IF;
  SELECT pg_catalog.count(*), COALESCE(pg_catalog.sum(i.amount_idr), 0) INTO v_items, v_sum FROM public.affiliate_payment_item i WHERE i.store_id = p.store_id AND i.payment_id = p.id;
  IF v_items = 0 OR v_sum <> p.amount_idr THEN
    RAISE EXCEPTION 'payment %: the amount % must equal the sum % of its covered commissions and corrections', p.id, p.amount_idr, v_sum USING ERRCODE = 'BKAP1';
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliate_correction k WHERE k.store_id = p.store_id AND k.affiliate_id = p.affiliate_id AND k.payment_id IS NULL) THEN
    RAISE EXCEPTION 'payment %: every open correction of this affiliate applies to the next payment', p.id USING ERRCODE = 'BKAP3';
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_payment_sum_check() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER affiliate_payment_sum_check AFTER INSERT ON public.affiliate_payment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_sum_check();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER affiliate_payment_item_sum_check AFTER INSERT ON public.affiliate_payment_item DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_sum_check();--> statement-breakpoint

-- 8. What a payment covers. Items are added only in the transaction that recorded the payment: the payment row's `xmin` must be this transaction's id
--    (review M-1; exact, unlike a timestamp; a payment written inside a savepoint carries the subtransaction's id and is refused, fail closed; the
--    services write payment and items in one top-level transaction). A commission item locks the obligation and needs it
--    `payable` NOW (row lock, re-read after a concurrent payment commits): a commission is covered by at most one non-reversed payment, under
--    concurrency (SQLSTATE BKAP2); its amount is the full obligation. A correction item needs the correction open, at its own amount. AFTER: the
--    commission becomes `paid` with its payment pointer, the correction is marked applied. Items are never edited or deleted.
CREATE FUNCTION public.affiliate_payment_item_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.affiliate_payment%ROWTYPE; c public.affiliate_commission%ROWTYPE; k public.affiliate_correction%ROWTYPE; v_xmin xid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a payment item is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'a payment item is never edited' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF TG_WHEN = 'AFTER' THEN
    IF NEW.commission_id IS NOT NULL THEN
      UPDATE public.affiliate_commission x SET status = 'paid', payment_id = NEW.payment_id WHERE x.store_id = NEW.store_id AND x.id = NEW.commission_id;
    ELSE
      UPDATE public.affiliate_correction x SET payment_id = NEW.payment_id WHERE x.store_id = NEW.store_id AND x.id = NEW.correction_id;
    END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO p FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.id = NEW.payment_id;
  SELECT x.xmin INTO v_xmin FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.id = NEW.payment_id;
  -- the 32-bit xmin repeats after 2^32 transactions; the payment's own transaction time (created_at defaults to now()) pins it to this transaction
  IF NOT FOUND OR p.kind <> 'payment' OR v_xmin <> pg_catalog.pg_current_xact_id()::xid OR p.created_at <> pg_catalog.now() THEN
    RAISE EXCEPTION 'items are added only to a payment recorded in this transaction' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.commission_id IS NOT NULL THEN
    SELECT * INTO c FROM public.affiliate_commission x WHERE x.store_id = NEW.store_id AND x.id = NEW.commission_id FOR UPDATE;
    IF NOT FOUND OR c.affiliate_id <> p.affiliate_id THEN RAISE EXCEPTION 'the commission belongs to another affiliate' USING ERRCODE = 'check_violation'; END IF;
    IF c.status <> 'payable' THEN
      RAISE EXCEPTION 'commission % is %: only a payable commission not covered by another payment can be paid', c.id, c.status USING ERRCODE = 'BKAP2';
    END IF;
    IF NEW.amount_idr <> c.commission_idr THEN RAISE EXCEPTION 'a commission is paid in full' USING ERRCODE = 'check_violation'; END IF;
  ELSE
    SELECT * INTO k FROM public.affiliate_correction x WHERE x.store_id = NEW.store_id AND x.id = NEW.correction_id FOR UPDATE;
    IF NOT FOUND OR k.affiliate_id <> p.affiliate_id OR k.payment_id IS NOT NULL OR NEW.amount_idr <> k.amount_idr THEN
      RAISE EXCEPTION 'a correction is applied once, at its amount, to a payment of its affiliate' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  NEW.created_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_payment_item_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_payment_item_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_payment_item FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_item_guard();--> statement-breakpoint
CREATE TRIGGER affiliate_payment_item_apply AFTER INSERT ON public.affiliate_payment_item FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_item_guard();--> statement-breakpoint

-- 9. A manual correction (decision 4, D-38 A): of the pair (membership locked, like a payment), about an obligation that was delivered and not voided if it
--    names one, created open, by an owner of the store. Afterwards only its payment pointer moves: set by an item of an unreversed payment, cleared by the
--    reversal of that payment.
CREATE FUNCTION public.affiliate_correction_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a correction is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_id IS NOT NULL THEN RAISE EXCEPTION 'a correction starts open' USING ERRCODE = 'check_violation'; END IF;
    PERFORM 1 FROM public.affiliate_membership m WHERE m.store_id = NEW.store_id AND m.affiliate_id = NEW.affiliate_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'affiliate % holds no membership of store %', NEW.affiliate_id, NEW.store_id USING ERRCODE = 'check_violation'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.membership ow WHERE ow.store_id = NEW.store_id AND ow.user_id = NEW.created_by AND ow.role = 'owner') THEN
      RAISE EXCEPTION 'only an owner of the store records a correction' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.commission_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.affiliate_commission c WHERE c.store_id = NEW.store_id AND c.id = NEW.commission_id
                                                      AND c.affiliate_id = NEW.affiliate_id AND c.delivered_at IS NOT NULL AND c.status <> 'void') THEN
      RAISE EXCEPTION 'a correction names a delivered obligation of the same affiliate' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.store_id, NEW.affiliate_id, NEW.commission_id, NEW.amount_idr, NEW.reason, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.store_id, OLD.affiliate_id, OLD.commission_id, OLD.amount_idr, OLD.reason, OLD.created_by, OLD.created_at)
     OR NOT ((OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.affiliate_payment_item i WHERE i.store_id = NEW.store_id AND i.payment_id = NEW.payment_id AND i.correction_id = NEW.id)
              AND NOT EXISTS (SELECT 1 FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.reverses_payment_id = NEW.payment_id))
          OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS NULL
              AND EXISTS (SELECT 1 FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.reverses_payment_id = OLD.payment_id))) THEN
    RAISE EXCEPTION 'a correction is never edited; only its payment applies or a reversal reopens it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_correction_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_correction_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_correction FOR EACH ROW EXECUTE FUNCTION public.affiliate_correction_guard();--> statement-breakpoint

-- 10. The affiliate's answer to one payment (decision 4; D-39: per payment, once): of its own, not reversed, confirmed or disputed with a reason. AFTER:
--     the payment's `paid` commissions take the answer. Never edited or deleted. Written through affiliate_respond_payment() in the affiliate's context.
CREATE FUNCTION public.affiliate_payment_response_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.affiliate_payment%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'an answer to a payment is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'an answer to a payment is never edited' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF TG_WHEN = 'AFTER' THEN
    UPDATE public.affiliate_commission c SET status = NEW.outcome WHERE c.store_id = NEW.store_id AND c.payment_id = NEW.payment_id AND c.status = 'paid';
    RETURN NULL;
  END IF;
  SELECT * INTO p FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.id = NEW.payment_id FOR UPDATE;
  IF NOT FOUND OR p.kind <> 'payment' OR p.affiliate_id <> NEW.affiliate_id
     OR EXISTS (SELECT 1 FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.reverses_payment_id = NEW.payment_id) THEN
    RAISE EXCEPTION 'only a recorded, unreversed payment of this affiliate is answered' USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := pg_catalog.now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_payment_response_guard() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
CREATE TRIGGER affiliate_payment_response_guard BEFORE INSERT OR UPDATE OR DELETE ON public.affiliate_payment_response FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_response_guard();--> statement-breakpoint
CREATE TRIGGER affiliate_payment_response_apply AFTER INSERT ON public.affiliate_payment_response FOR EACH ROW EXECUTE FUNCTION public.affiliate_payment_response_guard();--> statement-breakpoint

CREATE FUNCTION public.affiliate_respond_payment(p_payment bigint, p_outcome text, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_aff bigint := public.app_affiliate_id(); v_store bigint;
BEGIN
  IF v_aff IS NULL THEN RAISE EXCEPTION 'affiliate_respond_payment: no affiliate context' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT p.store_id INTO v_store FROM public.affiliate_payment p WHERE p.id = p_payment AND p.affiliate_id = v_aff AND p.kind = 'payment';
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate_respond_payment: no such payment' USING ERRCODE = 'no_data_found'; END IF;
  INSERT INTO public.affiliate_payment_response (payment_id, store_id, affiliate_id, outcome, reason)
  VALUES (p_payment, v_store, v_aff, p_outcome, CASE WHEN p_outcome = 'disputed' THEN NULLIF(pg_catalog.btrim(p_reason), '') END);
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_respond_payment(bigint, text, text) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_respond_payment(bigint, text, text) TO bukalaris_app;--> statement-breakpoint

-- 11. Obligation guard, now with the T-109 states (body otherwise identical to 0028). `payment_id` is the one non-reversed payment covering the obligation:
--     payable -> paid only with an item of that payment (written by the item trigger above); paid -> confirmed | disputed only with the affiliate's answer
--     to that payment; paid | disputed -> payable only when that payment was reversed (the pointer is cleared). A confirmed obligation is final.
CREATE OR REPLACE FUNCTION public.affiliate_commission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t public.affiliate_attribution%ROWTYPE; v_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a commission obligation is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.delivered_at IS NOT NULL OR NEW.payable_at IS NOT NULL OR NEW.void_reason IS NOT NULL OR NEW.voided_at IS NOT NULL OR NEW.payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'a commission obligation starts pending' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO t FROM public.affiliate_attribution a WHERE a.store_id = NEW.store_id AND a.order_id = NEW.order_id;
    IF NOT FOUND OR t.affiliate_id <> NEW.affiliate_id OR t.commission_idr <> NEW.commission_idr OR t.commission_base_idr <> NEW.commission_base_idr OR t.hold_days <> NEW.hold_days THEN
      RAISE EXCEPTION 'the obligation must equal the attribution of its order' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.store_id <> OLD.store_id OR NEW.order_id <> OLD.order_id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.commission_base_idr <> OLD.commission_base_idr
     OR NEW.commission_idr <> OLD.commission_idr OR NEW.hold_days <> OLD.hold_days OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a frozen commission obligation is never rewritten' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.delivered_at IS DISTINCT FROM OLD.delivered_at OR NEW.payable_at IS DISTINCT FROM OLD.payable_at THEN
    SELECT o.status INTO v_status FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id;
    IF OLD.delivered_at IS NOT NULL OR NEW.delivered_at IS NULL OR OLD.status <> 'pending' OR v_status IS DISTINCT FROM 'completed'
       OR NEW.payable_at IS DISTINCT FROM NEW.delivered_at + pg_catalog.make_interval(days => NEW.hold_days) THEN
      RAISE EXCEPTION 'delivery is stamped once, on a completed order, with the hold the order froze' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status <> OLD.status THEN
    IF NOT ((OLD.status = 'pending' AND NEW.status = 'void' AND OLD.delivered_at IS NULL AND NEW.delivered_at IS NULL)
         OR (OLD.status = 'pending' AND NEW.status = 'payable' AND NEW.payable_at IS NOT NULL AND NEW.payable_at <= pg_catalog.now())
         OR (OLD.status = 'payable' AND NEW.status = 'paid' AND OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL
             AND EXISTS (SELECT 1 FROM public.affiliate_payment_item i JOIN public.affiliate_payment p ON p.store_id = i.store_id AND p.id = i.payment_id
                          WHERE i.store_id = NEW.store_id AND i.payment_id = NEW.payment_id AND i.commission_id = NEW.id AND p.kind = 'payment' AND p.affiliate_id = NEW.affiliate_id)
             AND NOT EXISTS (SELECT 1 FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.reverses_payment_id = NEW.payment_id))
         OR (OLD.status = 'paid' AND NEW.status IN ('confirmed', 'disputed') AND NEW.payment_id = OLD.payment_id
             AND EXISTS (SELECT 1 FROM public.affiliate_payment_response r WHERE r.payment_id = OLD.payment_id AND r.outcome = NEW.status))
         OR (OLD.status IN ('paid', 'disputed') AND NEW.status = 'payable' AND NEW.payment_id IS NULL
             AND EXISTS (SELECT 1 FROM public.affiliate_payment x WHERE x.store_id = NEW.store_id AND x.reverses_payment_id = OLD.payment_id))) THEN
      RAISE EXCEPTION 'illegal commission transition % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'void' THEN NEW.voided_at := pg_catalog.now(); END IF;
  ELSIF NEW.void_reason IS DISTINCT FROM OLD.void_reason OR NEW.voided_at IS DISTINCT FROM OLD.voided_at OR NEW.payment_id IS DISTINCT FROM OLD.payment_id THEN
    RAISE EXCEPTION 'a void reason or a payment changes only with its state' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END $$;--> statement-breakpoint

-- 12. Membership guard: a frozen programme takes no new member (no move to `active`, automatic approval included); the application records the notice
--     version the affiliate accepted (required on every new application, changes only with a new application). Otherwise identical to 0028 as amended by the T-108 follow-up (case-insensitive `system:` refusal).
CREATE OR REPLACE FUNCTION public.affiliate_membership_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a membership is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status <> 'active') THEN
    PERFORM 1 FROM public.affiliate_seller_policy s WHERE s.store_id = NEW.store_id FOR SHARE; -- serialises with a freeze (section 4)
    IF EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = NEW.store_id AND f.lifted_at IS NULL) THEN
      RAISE EXCEPTION 'the store programme is frozen: no new membership' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT ((NEW.status = 'pending' AND NEW.reviewed_by IS NULL AND NEW.reviewed_at IS NULL AND NEW.status_reason IS NULL)
         OR (NEW.status = 'active' AND NEW.reviewed_by = 'system:auto_approve' AND NEW.reviewed_at IS NOT NULL AND NEW.status_reason IS NULL)) THEN
      RAISE EXCEPTION 'a membership starts pending, or active when the store approves automatically' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.notice_version IS NULL THEN RAISE EXCEPTION 'an application records the affiliate notice version it accepted' USING ERRCODE = 'check_violation'; END IF;
    NEW.revision := 1;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.store_id <> OLD.store_id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'the membership identity is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = OLD.status THEN
    IF (NEW.display_name, NEW.channels, NEW.application_note, NEW.notice_version, NEW.status_reason, NEW.reviewed_by, NEW.reviewed_at)
       IS DISTINCT FROM (OLD.display_name, OLD.channels, OLD.application_note, OLD.notice_version, OLD.status_reason, OLD.reviewed_by, OLD.reviewed_at) THEN
      RAISE EXCEPTION 'a membership changes only with its state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('active', 'rejected'))
       OR (OLD.status = 'active' AND NEW.status = 'suspended')
       OR (OLD.status = 'suspended' AND NEW.status = 'active')
       OR (OLD.status = 'rejected' AND NEW.status = 'pending')) THEN
    RAISE EXCEPTION 'illegal membership transition % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'pending' THEN
    IF NEW.notice_version IS NULL THEN RAISE EXCEPTION 'an application records the affiliate notice version it accepted' USING ERRCODE = 'check_violation'; END IF;
    NEW.status_reason := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
  ELSE
    IF (NEW.display_name, NEW.channels, NEW.application_note, NEW.notice_version) IS DISTINCT FROM (OLD.display_name, OLD.channels, OLD.application_note, OLD.notice_version) THEN
      RAISE EXCEPTION 'the application changes only with a new application' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.reviewed_by IS NULL OR pg_catalog.btrim(NEW.reviewed_by) = '' THEN RAISE EXCEPTION 'a membership review names its reviewer' USING ERRCODE = 'check_violation'; END IF;
    IF pg_catalog.lower(pg_catalog.btrim(NEW.reviewed_by)) LIKE 'system:%' THEN RAISE EXCEPTION 'a system reviewer is written only by automatic approval' USING ERRCODE = 'check_violation'; END IF;
    NEW.reviewed_at := pg_catalog.now();
  END IF;
  NEW.revision := OLD.revision + 1;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END $$;--> statement-breakpoint

-- 13. Apply (0028 section 5) with the two T-109 rules: the application states the affiliate-notice version the affiliate accepted (decision 8; a stale
--     version is SQLSTATE BKAF2, so the portal can show the current text again), and a frozen programme takes no application (the same BKAF1 as every
--     other refusal). The old three-argument function is replaced, not overloaded.
DROP FUNCTION public.affiliate_apply(bigint, text, text[]);--> statement-breakpoint
CREATE FUNCTION public.affiliate_apply(p_store bigint, p_notice_version integer, p_note text, p_channels text[]) RETURNS TABLE (r_membership_id bigint, r_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_aff bigint := public.app_affiliate_id(); v_name text; v_auto boolean; v_note text := NULLIF(pg_catalog.btrim(p_note), ''); v_channels text[] := COALESCE(p_channels, '{}'::text[]);
  v_notice integer; m public.affiliate_membership%ROWTYPE;
BEGIN
  IF v_aff IS NULL THEN RAISE EXCEPTION 'affiliate_apply: no affiliate context' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_store IS NULL OR (v_note IS NOT NULL AND pg_catalog.char_length(v_note) > 500) OR pg_catalog.cardinality(v_channels) > 5
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(v_channels) c(v) WHERE c.v IS NULL OR pg_catalog.char_length(pg_catalog.btrim(c.v)) NOT BETWEEN 1 AND 200) THEN
    RAISE EXCEPTION 'affiliate_apply: invalid application' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT pg_catalog.max(t.version) INTO v_notice FROM public.affiliate_terms_version t WHERE t.kind = 'notice';
  IF v_notice IS NULL OR p_notice_version IS NULL OR p_notice_version <> v_notice THEN RAISE EXCEPTION 'affiliate_apply: the notice version is not the current one' USING ERRCODE = 'BKAF2'; END IF;
  SELECT a.display_name INTO v_name FROM public.affiliate a WHERE a.id = v_aff AND a.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1'; END IF;
  SELECT s.auto_approve INTO v_auto FROM public.affiliate_seller_policy s JOIN public.store st ON st.id = s.store_id AND st.status = 'active'
   WHERE s.store_id = p_store AND s.participation = 'open' FOR SHARE OF s;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = v_aff)
     OR EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = p_store AND f.lifted_at IS NULL) THEN
    RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1';
  END IF;
  SELECT * INTO m FROM public.affiliate_membership x WHERE x.store_id = p_store AND x.affiliate_id = v_aff FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.affiliate_membership (store_id, affiliate_id, status, display_name, channels, application_note, notice_version, reviewed_by, reviewed_at)
    VALUES (p_store, v_aff, CASE WHEN v_auto THEN 'active' ELSE 'pending' END, v_name, v_channels, v_note, v_notice,
            CASE WHEN v_auto THEN 'system:auto_approve' END, CASE WHEN v_auto THEN pg_catalog.now() END)
    ON CONFLICT (store_id, affiliate_id) DO NOTHING
    RETURNING * INTO m;
    IF m.id IS NULL THEN -- a concurrent application of the same affiliate won: answer with it
      SELECT * INTO m FROM public.affiliate_membership x WHERE x.store_id = p_store AND x.affiliate_id = v_aff;
    END IF;
  ELSIF m.status = 'rejected' THEN
    UPDATE public.affiliate_membership x SET status = 'pending', display_name = v_name, channels = v_channels, application_note = v_note, notice_version = v_notice WHERE x.id = m.id RETURNING * INTO m;
  ELSIF m.status = 'suspended' THEN
    RAISE EXCEPTION 'affiliate_apply: unavailable' USING ERRCODE = 'BKAF1';
  END IF;
  RETURN QUERY SELECT m.id, m.status;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_apply(bigint, integer, text, text[]) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_apply(bigint, integer, text, text[]) TO bukalaris_app;--> statement-breakpoint

-- 14. A frozen programme attributes nothing (decision 7): the selection finds nobody (code and click), a code of the store is not usable (RL-CODE counts it
--     like any unusable code), and the attribution guard refuses for every writer. Bodies otherwise identical to 0028. Existing obligations are untouched:
--     delivery, release, payment, answer and correction all keep working on a frozen store.
CREATE OR REPLACE FUNCTION public.affiliate_resolve_core(p_store bigint, p_order bigint, p_code text, p_clicks text[])
RETURNS TABLE (r_affiliate_id bigint, r_method text, r_click_id text, r_code_id bigint, r_outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_phone text; v_test boolean; v_aff bigint; v_aff_phone text; v_method text; v_click text; v_code bigint;
BEGIN
  SELECT public.buyer_canonical_phone(o.buyer_phone), o.test_order INTO v_phone, v_test FROM public."order" o WHERE o.store_id = p_store AND o.id = p_order;
  IF NOT FOUND THEN RAISE EXCEPTION 'affiliate: order % of store % does not exist', p_order, p_store USING ERRCODE = 'no_data_found'; END IF;
  IF v_test OR EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = p_store AND f.lifted_at IS NULL) THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, NULL::bigint, 'none'::text;
    RETURN;
  END IF;
  IF p_code IS NOT NULL THEN
    SELECT c.id, c.affiliate_id, a.contact_phone INTO v_code, v_aff, v_aff_phone
      FROM public.affiliate_code c JOIN public.affiliate a ON a.id = c.affiliate_id
      JOIN public.affiliate_membership m ON m.store_id = p_store AND m.affiliate_id = a.id AND m.status = 'active'
     WHERE c.code = p_code AND c.status = 'active' AND (c.expires_at IS NULL OR pg_catalog.now() < c.expires_at) AND a.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = a.id)
       FOR SHARE OF a, m;
    IF FOUND THEN v_method := 'code'; END IF;
  END IF;
  IF v_method IS NULL AND p_clicks IS NOT NULL AND pg_catalog.cardinality(p_clicks) > 0 THEN
    SELECT k.id, k.affiliate_id, a.contact_phone INTO v_click, v_aff, v_aff_phone
      FROM public.affiliate_click k
      JOIN public.affiliate_link l ON l.id = k.link_id AND l.affiliate_id = k.affiliate_id AND l.store_id = k.store_id
      JOIN public.affiliate a ON a.id = k.affiliate_id
      JOIN public.affiliate_membership m ON m.store_id = p_store AND m.affiliate_id = a.id AND m.status = 'active'
     WHERE k.id = ANY (p_clicks[1:5]) AND k.store_id = p_store AND pg_catalog.now() < k.expires_at AND l.status = 'active' AND a.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = a.id)
     ORDER BY k.captured_at DESC, k.id DESC
     LIMIT 1
       FOR SHARE OF a, m;
    IF FOUND THEN v_method := 'link'; END IF;
  END IF;
  IF v_method IS NULL THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, NULL::bigint, 'none'::text;
  ELSIF v_phone IS NULL OR v_aff_phone = v_phone THEN
    RETURN QUERY SELECT v_aff, v_method, v_click, v_code, 'self_referral'::text;
  ELSE
    RETURN QUERY SELECT v_aff, v_method, v_click, v_code, 'selected'::text;
  END IF;
END $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.affiliate_code_valid(p_store bigint, p_code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_store IS NULL OR p_store IS DISTINCT FROM public.app_store_id() THEN RAISE EXCEPTION 'affiliate: the store does not match the transaction context' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_code IS NULL OR p_code !~ '^[A-Z0-9]{4,24}$' THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = p_store AND f.lifted_at IS NULL) AND EXISTS (
    SELECT 1 FROM public.affiliate_code c JOIN public.affiliate a ON a.id = c.affiliate_id
      JOIN public.affiliate_membership m ON m.store_id = p_store AND m.affiliate_id = a.id AND m.status = 'active'
     WHERE c.code = p_code AND c.status = 'active' AND (c.expires_at IS NULL OR pg_catalog.now() < c.expires_at) AND a.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.affiliate_block b WHERE b.store_id = p_store AND b.affiliate_id = a.id));
END $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.affiliate_attribution_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE f public.order_financials%ROWTYPE; v_lines integer; v_rated integer; v_base numeric; v_commission numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_catalog.current_setting('bukalaris.affiliate_reset', true) = 'demo' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'an affiliate attribution is never deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id OR NEW.order_id <> OLD.order_id OR NEW.store_id <> OLD.store_id OR NEW.affiliate_id <> OLD.affiliate_id OR NEW.source <> OLD.source OR NEW.method <> OLD.method
       OR NEW.code_id IS DISTINCT FROM OLD.code_id OR NEW.window_days <> OLD.window_days OR NEW.hold_days <> OLD.hold_days OR NEW.policy_revision <> OLD.policy_revision
       OR NEW.seller_policy_revision <> OLD.seller_policy_revision OR NEW.commission_base_idr <> OLD.commission_base_idr OR NEW.commission_idr <> OLD.commission_idr OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'a frozen attribution is never rewritten' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.click_id IS DISTINCT FROM OLD.click_id THEN
      IF NEW.click_id IS NOT NULL OR OLD.click_id IS NULL OR NEW.click_detached_at IS NULL OR pg_catalog.current_setting('bukalaris.affiliate_retention', true) <> 'on' THEN
        RAISE EXCEPTION 'the click reference is only detached by the retention job' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF NEW.click_detached_at IS DISTINCT FROM OLD.click_detached_at THEN
      RAISE EXCEPTION 'the click reference is only detached by the retention job' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.status <> OLD.status AND NOT ((OLD.status = 'pending' AND NEW.status IN ('credited', 'void')) OR (OLD.status = 'credited' AND NEW.status = 'paid_out')) THEN
      RAISE EXCEPTION 'illegal attribution transition % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.eligible_at IS NOT NULL AND NEW.eligible_at IS DISTINCT FROM OLD.eligible_at THEN RAISE EXCEPTION 'eligible_at is set once' USING ERRCODE = 'check_violation'; END IF;
    IF NEW.status = OLD.status AND (NEW.credit_ref IS DISTINCT FROM OLD.credit_ref OR NEW.void_reason IS DISTINCT FROM OLD.void_reason) THEN
      RAISE EXCEPTION 'a reference changes only with its state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'pending' OR NEW.eligible_at IS NOT NULL OR NEW.credit_ref IS NOT NULL OR NEW.void_reason IS NOT NULL THEN
    RAISE EXCEPTION 'an attribution starts pending' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.affiliate_programme_freeze fz WHERE fz.store_id = NEW.store_id AND fz.lifted_at IS NULL) THEN
    RAISE EXCEPTION 'the affiliate programme of store % is frozen: no new attribution', NEW.store_id USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO f FROM public.order_financials o WHERE o.store_id = NEW.store_id AND o.order_id = NEW.order_id;
  IF NOT FOUND OR f.affiliate_id IS NOT NULL OR f.affiliate_commission_idr <> 0 THEN
    RAISE EXCEPTION 'the attribution needs the financial snapshot of its order, without a commission deduction' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM public.affiliate_membership m WHERE m.store_id = NEW.store_id AND m.affiliate_id = NEW.affiliate_id AND m.status = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'affiliate % holds no active membership of store %', NEW.affiliate_id, NEW.store_id USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public."order" o WHERE o.store_id = NEW.store_id AND o.id = NEW.order_id AND o.test_order) THEN
    RAISE EXCEPTION 'a sandbox test order earns no commission' USING ERRCODE = 'check_violation';
  END IF;
  SELECT pg_catalog.count(*), pg_catalog.count(l.commission_rate_bps), pg_catalog.sum(l.commission_base_idr) FILTER (WHERE l.commission_rate_bps > 0), pg_catalog.floor(pg_catalog.sum(l.commission_base_idr::numeric * l.commission_rate_bps) / 10000)
    INTO v_lines, v_rated, v_base, v_commission
    FROM public.order_line_financials l WHERE l.store_id = NEW.store_id AND l.order_id = NEW.order_id;
  IF v_lines = 0 OR v_rated <> v_lines OR v_base IS DISTINCT FROM NEW.commission_base_idr::numeric OR v_commission IS DISTINCT FROM NEW.commission_idr::numeric THEN
    RAISE EXCEPTION 'the commission must be the single floor of the line bases at their frozen rates' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

-- 15. One statement for both sides (decision 6): the same functions answer the seller (store context: every affiliate of the store) and the affiliate (own
--     context: every store it is a member of); with both or neither context they answer nothing. Per pair: count and sum per state, the oldest `payable`,
--     the overdue part (`payable` longer than `affiliate_policy.arrears_days` since `payable_at`, strictly), open corrections, the net owed (payable plus
--     open corrections, signed) and the freeze. D-39 A (review M-2): a pair is IN ARREARS only when something is overdue AND the net owed is above zero,
--     so a deduction that cancels the payable amount is no arrears. Lines, payments and corrections never carry an order id or any buyer data (PRIV-7);
--     the receiving account is masked for both sides.
CREATE FUNCTION public.affiliate_statement() RETURNS TABLE (r_store_id bigint, r_store_name text, r_affiliate_id bigint, r_affiliate_name text,
  r_pending_count bigint, r_pending_idr bigint, r_payable_count bigint, r_payable_idr bigint, r_paid_count bigint, r_paid_idr bigint,
  r_confirmed_count bigint, r_confirmed_idr bigint, r_disputed_count bigint, r_disputed_idr bigint, r_oldest_payable_at timestamptz,
  r_overdue_count bigint, r_overdue_idr bigint, r_open_corrections_idr bigint, r_net_owed_idr bigint, r_in_arrears boolean, r_arrears_days integer, r_frozen boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT q.store_id, q.store_name, q.affiliate_id, q.display_name, q.pending_n, q.pending_idr, q.payable_n, q.payable_idr, q.paid_n, q.paid_idr,
         q.confirmed_n, q.confirmed_idr, q.disputed_n, q.disputed_idr, q.oldest, q.overdue_n, q.overdue_idr, q.corrections_idr,
         q.payable_idr + q.corrections_idr, q.overdue_n > 0 AND q.payable_idr + q.corrections_idr > 0, q.arrears_days, q.frozen
    FROM (
      SELECT m.store_id, s.name AS store_name, m.affiliate_id, m.display_name,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'pending') AS pending_n, COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'pending'), 0)::bigint AS pending_idr,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'payable') AS payable_n, COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'payable'), 0)::bigint AS payable_idr,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'paid') AS paid_n, COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'paid'), 0)::bigint AS paid_idr,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'confirmed') AS confirmed_n, COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'confirmed'), 0)::bigint AS confirmed_idr,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'disputed') AS disputed_n, COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'disputed'), 0)::bigint AS disputed_idr,
             pg_catalog.min(c.payable_at) FILTER (WHERE c.status = 'payable') AS oldest,
             pg_catalog.count(c.id) FILTER (WHERE c.status = 'payable' AND c.payable_at + pg_catalog.make_interval(days => g.arrears_days) < pg_catalog.now()) AS overdue_n,
             COALESCE(pg_catalog.sum(c.commission_idr) FILTER (WHERE c.status = 'payable' AND c.payable_at + pg_catalog.make_interval(days => g.arrears_days) < pg_catalog.now()), 0)::bigint AS overdue_idr,
             COALESCE((SELECT pg_catalog.sum(k.amount_idr) FROM public.affiliate_correction k WHERE k.store_id = m.store_id AND k.affiliate_id = m.affiliate_id AND k.payment_id IS NULL), 0)::bigint AS corrections_idr,
             g.arrears_days,
             EXISTS (SELECT 1 FROM public.affiliate_programme_freeze f WHERE f.store_id = m.store_id AND f.lifted_at IS NULL) AS frozen
        FROM public.affiliate_membership m
        JOIN public.store s ON s.id = m.store_id
        JOIN public.affiliate_policy g ON g.id = 1
        LEFT JOIN public.affiliate_commission c ON c.store_id = m.store_id AND c.affiliate_id = m.affiliate_id
       WHERE (public.app_affiliate_id() IS NULL AND m.store_id = public.app_store_id()) OR (public.app_store_id() IS NULL AND m.affiliate_id = public.app_affiliate_id())
       GROUP BY m.store_id, s.name, m.affiliate_id, m.display_name, g.arrears_days) q
   ORDER BY q.store_id, q.affiliate_id
$$;--> statement-breakpoint
CREATE FUNCTION public.affiliate_statement_lines() RETURNS TABLE (r_commission_id bigint, r_store_id bigint, r_affiliate_id bigint, r_status text,
  r_commission_base_idr bigint, r_commission_idr bigint, r_created_at timestamptz, r_delivered_at timestamptz, r_payable_at timestamptz, r_payment_id bigint, r_overdue boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT c.id, c.store_id, c.affiliate_id, c.status, c.commission_base_idr, c.commission_idr, c.created_at, c.delivered_at, c.payable_at, c.payment_id,
         c.status = 'payable' AND c.payable_at + pg_catalog.make_interval(days => g.arrears_days) < pg_catalog.now()
    FROM public.affiliate_commission c JOIN public.affiliate_policy g ON g.id = 1
   WHERE (public.app_affiliate_id() IS NULL AND c.store_id = public.app_store_id()) OR (public.app_store_id() IS NULL AND c.affiliate_id = public.app_affiliate_id())
   ORDER BY c.id
$$;--> statement-breakpoint
CREATE FUNCTION public.affiliate_statement_payments() RETURNS TABLE (r_payment_id bigint, r_store_id bigint, r_affiliate_id bigint, r_kind text, r_reverses_payment_id bigint,
  r_amount_idr bigint, r_method text, r_payer_bank_code text, r_payer_account_name text, r_payee_bank_code text, r_payee_account_masked text, r_bank_reference text,
  r_transferred_at timestamptz, r_reason text, r_recorded_at timestamptz, r_reversed_by bigint, r_response text, r_response_reason text, r_responded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.store_id, p.affiliate_id, p.kind, p.reverses_payment_id, p.amount_idr, p.method, p.payer_bank_code, p.payer_account_name, p.payee_bank_code,
         CASE WHEN p.payee_account_number IS NULL THEN NULL ELSE '••••' || pg_catalog.right(p.payee_account_number, 4) END,
         p.bank_reference, p.transferred_at, p.reason, p.created_at, x.id, r.outcome, r.reason, r.created_at
    FROM public.affiliate_payment p
    LEFT JOIN public.affiliate_payment x ON x.store_id = p.store_id AND x.reverses_payment_id = p.id
    LEFT JOIN public.affiliate_payment_response r ON r.payment_id = p.id
   WHERE (public.app_affiliate_id() IS NULL AND p.store_id = public.app_store_id()) OR (public.app_store_id() IS NULL AND p.affiliate_id = public.app_affiliate_id())
   ORDER BY p.id
$$;--> statement-breakpoint
CREATE FUNCTION public.affiliate_statement_corrections() RETURNS TABLE (r_correction_id bigint, r_store_id bigint, r_affiliate_id bigint, r_commission_id bigint,
  r_amount_idr bigint, r_reason text, r_payment_id bigint, r_created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT k.id, k.store_id, k.affiliate_id, k.commission_id, k.amount_idr, k.reason, k.payment_id, k.created_at
    FROM public.affiliate_correction k
   WHERE (public.app_affiliate_id() IS NULL AND k.store_id = public.app_store_id()) OR (public.app_store_id() IS NULL AND k.affiliate_id = public.app_affiliate_id())
   ORDER BY k.id
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_statement(), public.affiliate_statement_lines(), public.affiliate_statement_payments(), public.affiliate_statement_corrections() FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_statement(), public.affiliate_statement_lines(), public.affiliate_statement_payments(), public.affiliate_statement_corrections() TO bukalaris_app;--> statement-breakpoint

-- 16. The affiliate's bank details as the paying store sees them (decision 9, D-31 OPEN-A4; D-39 C and D): a store sees anything only while the
--     membership is `active` or `suspended` AND the pair has commission history (a `pending` or `rejected` applicant shows nothing); the account number and
--     holder name are unmasked only when the caller asks for it (the service asks only for the store's finance role) AND the store owes this affiliate a
--     `payable` commission, whatever the membership state (a suspended member is still owed). Otherwise masked.
CREATE FUNCTION public.affiliate_payee_account(p_affiliate bigint, p_reveal boolean) RETURNS TABLE (r_bank_code text, r_account text, r_holder_name text, r_revealed boolean, r_changed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_store bigint := public.app_store_id(); v_full boolean;
BEGIN
  IF v_store IS NULL OR public.app_affiliate_id() IS NOT NULL THEN RAISE EXCEPTION 'affiliate_payee_account: store context only' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.affiliate_membership m WHERE m.store_id = v_store AND m.affiliate_id = p_affiliate AND m.status IN ('active', 'suspended'))
     OR NOT EXISTS (SELECT 1 FROM public.affiliate_commission c WHERE c.store_id = v_store AND c.affiliate_id = p_affiliate) THEN
    RETURN;
  END IF;
  v_full := COALESCE(p_reveal, false)
    AND EXISTS (SELECT 1 FROM public.affiliate_commission c WHERE c.store_id = v_store AND c.affiliate_id = p_affiliate AND c.status = 'payable');
  RETURN QUERY
    SELECT b.bank_code, CASE WHEN v_full THEN b.account_number ELSE '••••' || pg_catalog.right(b.account_number, 4) END,
           CASE WHEN v_full THEN b.holder_name ELSE pg_catalog.left(b.holder_name, 1) || '•••' END, v_full, b.created_at
      FROM public.affiliate_bank_account b WHERE b.affiliate_id = p_affiliate ORDER BY b.id DESC LIMIT 1;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.affiliate_payee_account(bigint, boolean) FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.affiliate_payee_account(bigint, boolean) TO bukalaris_app;--> statement-breakpoint

-- 17. Local demo reset (0028 section 14) with the T-109 store records first (answers, items and corrections reference payments and obligations).
CREATE OR REPLACE FUNCTION public.reset_demo_affiliate(p_store_ids bigint[]) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_ids bigint[]; v_total bigint := 0; v_n bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace = pg_catalog.pg_my_temp_schema() AND c.relname LIKE 'pg\_%') THEN
    RAISE EXCEPTION 'reset refused: a temporary relation shadows a system catalog' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pg_catalog.array_agg(s.id) INTO v_ids FROM public.store s WHERE s.id = ANY (p_store_ids) AND s.slug LIKE 'demo-%';
  IF v_ids IS NULL THEN RETURN 0; END IF;
  PERFORM pg_catalog.set_config('bukalaris.affiliate_reset', 'demo', true);
  DELETE FROM public.affiliate_payment_response WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_payment_item WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_correction WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_commission WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_payment WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_attribution WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_click WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_link WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_catalog WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_block WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_membership WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_programme_freeze WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_terms_acceptance WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_offer WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  DELETE FROM public.affiliate_seller_policy WHERE store_id = ANY (v_ids); GET DIAGNOSTICS v_n = ROW_COUNT; v_total := v_total + v_n;
  PERFORM pg_catalog.set_config('bukalaris.affiliate_reset', '', true);
  RETURN v_total;
END $$;
