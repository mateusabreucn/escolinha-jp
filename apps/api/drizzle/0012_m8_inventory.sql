CREATE TYPE "public"."stock_movement_kind" AS ENUM('in', 'out', 'return', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."stock_movement_reason" AS ENUM('purchase', 'donation', 'initial_count', 'used', 'damaged', 'lost', 'delivery', 'loan_return', 'correction', 'other');--> statement-breakpoint
CREATE TABLE "inventory_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(80) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "inventory_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" varchar(500),
	"loanable" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_variants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"label" varchar(40) NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"min_quantity" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_variants_item_label_unique" UNIQUE("item_id","label"),
	CONSTRAINT "inventory_variants_quantity_non_negative" CHECK ("inventory_variants"."quantity" >= 0),
	CONSTRAINT "inventory_variants_min_quantity_non_negative" CHECK ("inventory_variants"."min_quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL,
	"kind" "stock_movement_kind" NOT NULL,
	"reason" "stock_movement_reason" NOT NULL,
	"delta" integer NOT NULL,
	"quantity_after" integer NOT NULL,
	"note" varchar(200),
	"loan_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_delta_matches_kind" CHECK (("stock_movements"."kind" in ('in', 'return') and "stock_movements"."delta" > 0)
        or ("stock_movements"."kind" = 'out' and "stock_movements"."delta" < 0)
        or ("stock_movements"."kind" = 'adjustment' and "stock_movements"."delta" <> 0)),
	CONSTRAINT "stock_movements_quantity_after_non_negative" CHECK ("stock_movements"."quantity_after" >= 0),
	CONSTRAINT "stock_movements_correction_requires_note" CHECK ("stock_movements"."reason" <> 'correction' or ("stock_movements"."note" is not null and length(btrim("stock_movements"."note")) > 0)),
	CONSTRAINT "stock_movements_kind_reason_pair" CHECK (("stock_movements"."kind" = 'in' and "stock_movements"."reason" in ('purchase', 'donation', 'initial_count', 'other'))
        or ("stock_movements"."kind" = 'out' and "stock_movements"."reason" in ('used', 'damaged', 'lost', 'other', 'delivery'))
        or ("stock_movements"."kind" = 'return' and "stock_movements"."reason" = 'loan_return')
        or ("stock_movements"."kind" = 'adjustment' and "stock_movements"."reason" = 'correction'))
);
--> statement-breakpoint
CREATE TABLE "uniform_loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"athlete_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"returned_quantity" integer DEFAULT 0 NOT NULL,
	"lost_quantity" integer DEFAULT 0 NOT NULL,
	"note" varchar(200),
	"lent_by" uuid NOT NULL,
	"lent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uniform_loans_quantity_range" CHECK ("uniform_loans"."quantity" between 1 and 20),
	CONSTRAINT "uniform_loans_returned_non_negative" CHECK ("uniform_loans"."returned_quantity" >= 0),
	CONSTRAINT "uniform_loans_lost_non_negative" CHECK ("uniform_loans"."lost_quantity" >= 0),
	CONSTRAINT "uniform_loans_counters_within_quantity" CHECK ("uniform_loans"."returned_quantity" + "uniform_loans"."lost_quantity" <= "uniform_loans"."quantity"),
	CONSTRAINT "uniform_loans_closed_when_settled" CHECK (("uniform_loans"."closed_at" is not null) = ("uniform_loans"."returned_quantity" + "uniform_loans"."lost_quantity" = "uniform_loans"."quantity"))
);
--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_category_id_inventory_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."inventory_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_variants" ADD CONSTRAINT "inventory_variants_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_variant_id_inventory_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_loan_id_uniform_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."uniform_loans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uniform_loans" ADD CONSTRAINT "uniform_loans_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uniform_loans" ADD CONSTRAINT "uniform_loans_variant_id_inventory_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uniform_loans" ADD CONSTRAINT "uniform_loans_lent_by_users_id_fk" FOREIGN KEY ("lent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_category_name_active_unique" ON "inventory_items" USING btree ("category_id","name") WHERE "inventory_items"."active";--> statement-breakpoint
CREATE INDEX "stock_movements_variant_created_idx" ON "stock_movements" USING btree ("variant_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movements_created_at_idx" ON "stock_movements" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "uniform_loans_athlete_idx" ON "uniform_loans" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "uniform_loans_open_idx" ON "uniform_loans" USING btree ("closed_at") WHERE "uniform_loans"."closed_at" is null;--> statement-breakpoint
CREATE FUNCTION "stock_movements_forbid_change"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'stock_movements is append-only: % is not allowed', TG_OP USING ERRCODE = 'restrict_violation';
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "stock_movements_append_only" BEFORE UPDATE OR DELETE ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION "stock_movements_forbid_change"();
--> statement-breakpoint
CREATE TRIGGER "stock_movements_no_truncate" BEFORE TRUNCATE ON "stock_movements" FOR EACH STATEMENT EXECUTE FUNCTION "stock_movements_forbid_change"();
--> statement-breakpoint
INSERT INTO "inventory_categories" ("name", "sort_order")
VALUES
	('Uniformes', 1),
	('Material de treino', 2),
	('Material de prova', 3),
	('Outros', 4)
ON CONFLICT ("name") DO NOTHING;
