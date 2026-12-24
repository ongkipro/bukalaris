CREATE TABLE "store_note" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_note_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"author_user_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_note_body_chk" CHECK (length(btrim("store_note"."body")) between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "store_note" ADD CONSTRAINT "store_note_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_note" ADD CONSTRAINT "store_note_author_user_id_platform_operator_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."platform_operator"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_note_store_idx" ON "store_note" USING btree ("store_id","id");--> statement-breakpoint

-- ===== T-199: the team's own notes about a store.
-- A tenant table without any grant to bukalaris_app, so no seller role reads or writes it, not even for its own store.
ALTER TABLE public.store_note ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_note FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_note USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
REVOKE ALL ON public.store_note FROM PUBLIC, bukalaris_app, bukalaris_platform;--> statement-breakpoint
GRANT SELECT, INSERT ON public.store_note TO bukalaris_platform;--> statement-breakpoint
-- Append-only: nobody changes a note, and no login role holds DELETE. The owner connection may delete, for the local demo reset only.
CREATE TRIGGER store_note_append_only BEFORE UPDATE ON public.store_note FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
