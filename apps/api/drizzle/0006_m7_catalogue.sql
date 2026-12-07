CREATE TYPE "public"."discipline_kind" AS ENUM('individual', 'relay', 'combined');--> statement-breakpoint
CREATE TABLE "category_disciplines" (
	"category_id" uuid NOT NULL,
	"sex" "sex" NOT NULL,
	"discipline_id" uuid NOT NULL,
	CONSTRAINT "category_disciplines_category_id_sex_discipline_id_pk" PRIMARY KEY("category_id","sex","discipline_id")
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "code" varchar;--> statement-breakpoint
ALTER TABLE "disciplines" ADD COLUMN "code" varchar;--> statement-breakpoint
ALTER TABLE "disciplines" ADD COLUMN "kind" "discipline_kind" DEFAULT 'individual' NOT NULL;--> statement-breakpoint
ALTER TABLE "disciplines" ADD COLUMN "distance_m" integer;--> statement-breakpoint
ALTER TABLE "disciplines" ADD COLUMN "wind_measured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "disciplines" ADD COLUMN "official" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "modalities" ADD COLUMN "code" varchar;--> statement-breakpoint
-- Backfill (hand-written). Existing points disciplines become `combined` before the CHECK below.
UPDATE "disciplines" SET "kind" = 'combined' WHERE "measurement" = 'points';--> statement-breakpoint
-- A code goes only to a row that still has its default name. Names are not unique, so one row per
-- code: the active one first, then the one at the seeded level of the tree.
UPDATE "modalities" SET "code" = "picked"."code" FROM (
	SELECT DISTINCT ON ("defaults"."code") "m"."id", "defaults"."code"
	FROM (VALUES
		('Corrida', 'running', true),
		('Velocidade', 'sprints', false),
		('Meio-fundo', 'middle_distance', false),
		('Fundo', 'long_distance', false),
		('Barreiras', 'hurdles', false),
		('Campo', 'field', true),
		('Saltos', 'jumps', false),
		('Arremessos', 'throws', false)
	) AS "defaults" ("name", "code", "top_level")
	JOIN "modalities" AS "m" ON "m"."name" = "defaults"."name"
	ORDER BY "defaults"."code", "m"."active" DESC, ("m"."parent_id" IS NULL) = "defaults"."top_level" DESC, "m"."id"
) AS "picked" WHERE "modalities"."id" = "picked"."id";--> statement-breakpoint
UPDATE "categories" SET "code" = "picked"."code" FROM (
	SELECT DISTINCT ON ("defaults"."code") "c"."id", "defaults"."code"
	FROM (VALUES
		('Iniciação', 'initiation'),
		('Sub-14', 'u14'),
		('Sub-16', 'u16'),
		('Sub-18', 'u18'),
		('Sub-20', 'u20'),
		('Sub-23', 'u23'),
		('Adulto', 'adult')
	) AS "defaults" ("name", "code")
	JOIN "categories" AS "c" ON "c"."name" = "defaults"."name"
	ORDER BY "defaults"."code", "c"."active" DESC, "c"."position", "c"."id"
) AS "picked" WHERE "categories"."id" = "picked"."id";--> statement-breakpoint
ALTER TABLE "category_disciplines" ADD CONSTRAINT "category_disciplines_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_disciplines" ADD CONSTRAINT "category_disciplines_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_code_unique" UNIQUE("code");--> statement-breakpoint
ALTER TABLE "disciplines" ADD CONSTRAINT "disciplines_code_unique" UNIQUE("code");--> statement-breakpoint
ALTER TABLE "modalities" ADD CONSTRAINT "modalities_code_unique" UNIQUE("code");--> statement-breakpoint
ALTER TABLE "disciplines" ADD CONSTRAINT "disciplines_combined_is_points" CHECK (("disciplines"."kind" = 'combined') = ("disciplines"."measurement" = 'points'));--> statement-breakpoint
ALTER TABLE "disciplines" ADD CONSTRAINT "disciplines_distance_positive" CHECK ("disciplines"."distance_m" > 0);