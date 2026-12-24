SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "store_menu" (
	"store_id" bigint NOT NULL,
	"menu" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_menu_store_id_menu_pk" PRIMARY KEY("store_id","menu"),
	CONSTRAINT "store_menu_menu_chk" CHECK ("store_menu"."menu" in ('header', 'footer'))
);
--> statement-breakpoint
CREATE TABLE "store_menu_item" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_menu_item_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"menu" text NOT NULL,
	"parent_id" bigint,
	"position" integer NOT NULL,
	"label" text NOT NULL,
	"target" text NOT NULL,
	"collection_id" bigint,
	"page_id" bigint,
	"landing_page_id" bigint,
	"url" text,
	CONSTRAINT "store_menu_item_menu_id_uq" UNIQUE("store_id","menu","id"),
	CONSTRAINT "store_menu_item_text_chk" CHECK (length(btrim("store_menu_item"."label")) between 1 and 40 and "store_menu_item"."position" >= 0),
	CONSTRAINT "store_menu_item_level_chk" CHECK ("store_menu_item"."parent_id" is null or "store_menu_item"."menu" = 'header'),
	CONSTRAINT "store_menu_item_target_chk" CHECK ("store_menu_item"."target" in ('home', 'products', 'promo', 'collection', 'page', 'landing', 'url') and ("store_menu_item"."target" = 'collection') = ("store_menu_item"."collection_id" is not null) and ("store_menu_item"."target" = 'page') = ("store_menu_item"."page_id" is not null) and ("store_menu_item"."target" = 'landing') = ("store_menu_item"."landing_page_id" is not null) and ("store_menu_item"."target" = 'url') = ("store_menu_item"."url" is not null)),
	CONSTRAINT "store_menu_item_url_chk" CHECK ("store_menu_item"."url" is null or (length("store_menu_item"."url") <= 2000 and "store_menu_item"."url" ~ '^https://[^/\s@]+(:[0-9]+)?(/[^\s]*)?$'))
);
--> statement-breakpoint
CREATE TABLE "product_review" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_review_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"store_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"rating" integer NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"buyer_name" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"reply" text,
	"replied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_review_line_uq" UNIQUE("order_id","variant_id"),
	CONSTRAINT "product_review_rating_chk" CHECK ("product_review"."rating" between 1 and 5),
	CONSTRAINT "product_review_status_chk" CHECK ("product_review"."status" in ('waiting', 'shown', 'hidden')),
	CONSTRAINT "product_review_text_chk" CHECK (length("product_review"."body") <= 1000 and ("product_review"."reply" is null) = ("product_review"."replied_at" is null) and ("product_review"."reply" is null or length(btrim("product_review"."reply")) between 1 and 1000))
);
--> statement-breakpoint
ALTER TABLE "store" ADD COLUMN "reviews_auto_show" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_store_id_uq" UNIQUE("store_id","id");--> statement-breakpoint
ALTER TABLE "store_menu" ADD CONSTRAINT "store_menu_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_menu_fk" FOREIGN KEY ("store_id","menu") REFERENCES "public"."store_menu"("store_id","menu") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_parent_fk" FOREIGN KEY ("store_id","menu","parent_id") REFERENCES "public"."store_menu_item"("store_id","menu","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_collection_fk" FOREIGN KEY ("store_id","collection_id") REFERENCES "public"."collection"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_page_fk" FOREIGN KEY ("store_id","page_id") REFERENCES "public"."page"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_menu_item" ADD CONSTRAINT "store_menu_item_landing_fk" FOREIGN KEY ("store_id","landing_page_id") REFERENCES "public"."landing_page"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."order"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_line_fk" FOREIGN KEY ("order_id","variant_id") REFERENCES "public"."order_line"("order_id","variant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_product_fk" FOREIGN KEY ("store_id","product_id") REFERENCES "public"."product"("store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_review_product_idx" ON "product_review" USING btree ("store_id","product_id","status","created_at");--> statement-breakpoint

-- ===== T-170 (SC-09): the store's own header and footer menu, and product reviews.
-- Three new tenant tables under the store policy. "page_store_id_uq" stands above the menu item's foreign key that needs it; every foreign key
-- added here is on an empty table, and the new store column has a constant default, so nothing is rewritten or backfilled.
ALTER TABLE public.store_menu ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_menu FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_menu USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_menu TO bukalaris_app;--> statement-breakpoint
ALTER TABLE public.store_menu_item ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.store_menu_item FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.store_menu_item USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.store_menu_item TO bukalaris_app;--> statement-breakpoint
ALTER TABLE public.product_review ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.product_review FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.product_review USING (store_id = public.app_store_id()) WITH CHECK (store_id = public.app_store_id());--> statement-breakpoint
-- A review never moves to another order, product or date, and nobody deletes one: the app role updates only what the buyer, the seller and the redaction
-- write. The platform pool (retention, the restore replay) can only clear the personal columns.
GRANT SELECT, INSERT ON public.product_review TO bukalaris_app;--> statement-breakpoint
GRANT UPDATE (body, buyer_name, rating, replied_at, reply, status, updated_at) ON public.product_review TO bukalaris_app;--> statement-breakpoint
GRANT SELECT ON public.product_review TO bukalaris_platform;--> statement-breakpoint
GRANT UPDATE (body, buyer_name, replied_at, reply, updated_at) ON public.product_review TO bukalaris_platform;--> statement-breakpoint
-- The seller's choice between showing a review at once and approving it first; a column grant, like the store's other settings (0017, 0041).
GRANT UPDATE (reviews_auto_show) ON public.store TO bukalaris_app;
