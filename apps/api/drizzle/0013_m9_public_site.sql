CREATE TYPE "public"."site_partner_kind" AS ENUM('realization', 'sponsor', 'partner', 'supervision', 'timing', 'insurance');--> statement-breakpoint
CREATE TABLE "site_partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "site_partner_kind" NOT NULL,
	"name" varchar(120) NOT NULL,
	"logo_file_id" uuid,
	"link_url" varchar(500),
	"position" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_partners_kind_position_unique" UNIQUE("kind","position") DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "site_partners_position_non_negative" CHECK ("site_partners"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "site_races" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"circuit_year" integer NOT NULL,
	"title" varchar(120) NOT NULL,
	"race_date" date NOT NULL,
	"city" varchar(120) NOT NULL,
	"place" varchar(160),
	"image_file_id" uuid,
	"registration_url" varchar(500),
	"note" varchar(120),
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_races_circuit_year_range" CHECK ("site_races"."circuit_year" between 2000 and 2100)
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"active_circuit_year" integer NOT NULL,
	"hero_headline" varchar(80),
	"hero_subline" varchar(160),
	"hero_image_file_id" uuid,
	"about_text" text,
	"about_image_file_id" uuid,
	"about_numbers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"instagram_url" varchar(500),
	"whatsapp" varchar(30),
	"opening_hours" varchar(160),
	"directions_note" varchar(240),
	"map_url" varchar(500),
	"show_races" boolean DEFAULT true NOT NULL,
	"show_about" boolean DEFAULT true NOT NULL,
	"show_partners" boolean DEFAULT true NOT NULL,
	"show_news" boolean DEFAULT true NOT NULL,
	"show_events" boolean DEFAULT true NOT NULL,
	"sample_content" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_single_row" CHECK ("site_settings"."id" = 1),
	CONSTRAINT "site_settings_active_circuit_year_range" CHECK ("site_settings"."active_circuit_year" between 2000 and 2100),
	CONSTRAINT "site_settings_about_text_length" CHECK ("site_settings"."about_text" is null or char_length("site_settings"."about_text") <= 2000),
	CONSTRAINT "site_settings_about_numbers_max_4" CHECK (jsonb_typeof("site_settings"."about_numbers") = 'array' and jsonb_array_length("site_settings"."about_numbers") <= 4)
);
--> statement-breakpoint
ALTER TABLE "post_images" ADD COLUMN "public_file_id" uuid;--> statement-breakpoint
ALTER TABLE "site_partners" ADD CONSTRAINT "site_partners_logo_file_id_files_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_races" ADD CONSTRAINT "site_races_image_file_id_files_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_hero_image_file_id_files_id_fk" FOREIGN KEY ("hero_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_about_image_file_id_files_id_fk" FOREIGN KEY ("about_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_races_circuit_year_date_idx" ON "site_races" USING btree ("circuit_year","race_date");--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_public_file_id_files_id_fk" FOREIGN KEY ("public_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_public_file_id_unique" UNIQUE("public_file_id");