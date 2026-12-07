CREATE TYPE "public"."competition_level" AS ENUM('municipal', 'regional', 'state', 'national', 'international', 'school');--> statement-breakpoint
CREATE TYPE "public"."event_access" AS ENUM('open', 'exclusive');--> statement-breakpoint
CREATE TYPE "public"."event_type" AS ENUM('external_competition', 'foundation_event', 'meeting', 'uniform_delivery', 'social', 'other');--> statement-breakpoint
CREATE TYPE "public"."participation_origin" AS ENUM('convoked', 'joined');--> statement-breakpoint
CREATE TYPE "public"."rsvp" AS ENUM('pending', 'yes', 'no');--> statement-breakpoint
-- Note (hand-written). Nothing below may use the two new `file_kind` values: Postgres refuses a value
-- in the transaction that adds it, and the migrator runs every pending migration in one.
ALTER TYPE "public"."file_kind" ADD VALUE 'event_authorization_template';--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'travel_authorization';--> statement-breakpoint
CREATE TABLE "calendar_feed_tokens" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_feed_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "event_categories" (
	"event_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "event_categories_event_id_category_id_pk" PRIMARY KEY("event_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "event_participations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"origin" "participation_origin" NOT NULL,
	"rsvp" "rsvp" DEFAULT 'pending' NOT NULL,
	"rsvp_by" uuid,
	"rsvp_at" timestamp with time zone,
	"added_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_participations_event_athlete_unique" UNIQUE("event_id","athlete_id"),
	CONSTRAINT "event_participations_rsvp_pair" CHECK (("event_participations"."rsvp_by" is null) = ("event_participations"."rsvp_at" is null))
);
--> statement-breakpoint
CREATE TABLE "event_views" (
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_views_user_id_event_id_pk" PRIMARY KEY("user_id","event_id")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar NOT NULL,
	"type" "event_type" NOT NULL,
	"access" "event_access" DEFAULT 'exclusive' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"location_text" varchar,
	"city" varchar,
	"state" char(2),
	"level" "competition_level",
	"organizer_name" varchar,
	"description" text,
	"info_url" varchar,
	"results_url" varchar,
	"show_on_website" boolean DEFAULT false NOT NULL,
	"counts_for_attendance" boolean DEFAULT false NOT NULL,
	"requires_travel_authorization" boolean DEFAULT false NOT NULL,
	"authorization_template_file_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_authorization_template_file_id_unique" UNIQUE("authorization_template_file_id"),
	CONSTRAINT "events_ends_after_starts" CHECK ("events"."ends_at" > "events"."starts_at"),
	CONSTRAINT "events_cancel_columns_together" CHECK (num_nulls("events"."cancelled_at", "events"."cancelled_by", "events"."cancel_reason") in (0, 3)),
	CONSTRAINT "events_competition_fields_only_for_competitions" CHECK ("events"."type" = 'external_competition'
        or num_nonnulls("events"."level", "events"."organizer_name") = 0),
	CONSTRAINT "events_website_requires_open_event" CHECK (not "events"."show_on_website" or "events"."access" = 'open')
);
--> statement-breakpoint
CREATE TABLE "participation_disciplines" (
	"participation_id" uuid NOT NULL,
	"discipline_id" uuid NOT NULL,
	CONSTRAINT "participation_disciplines_participation_id_discipline_id_pk" PRIMARY KEY("participation_id","discipline_id")
);
--> statement-breakpoint
CREATE TABLE "travel_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"participation_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"file_id" uuid NOT NULL,
	"status" "document_status" DEFAULT 'pending' NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	CONSTRAINT "travel_authorizations_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "travel_authorizations_participation_version_unique" UNIQUE("participation_id","version"),
	CONSTRAINT "travel_authorizations_reviewed_columns" CHECK (("travel_authorizations"."status" <> 'pending') = ("travel_authorizations"."reviewed_by" is not null)
        and ("travel_authorizations"."status" <> 'pending') = ("travel_authorizations"."reviewed_at" is not null)),
	CONSTRAINT "travel_authorizations_resubmission_has_note" CHECK ("travel_authorizations"."status" <> 'resubmit_requested' or "travel_authorizations"."review_note" is not null)
);
--> statement-breakpoint
ALTER TABLE "athletes" ADD COLUMN "cbat_number" varchar(12);--> statement-breakpoint
ALTER TABLE "athletes" ADD COLUMN "cbat_inscription_valid_until" date;--> statement-breakpoint
ALTER TABLE "athletes" ADD COLUMN "sus_card_number" varchar(15);--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD COLUMN "cbat_club_code" varchar;--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD COLUMN "cbat_club_acronym" varchar;--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD COLUMN "travel_authorization_template_file_id" uuid;--> statement-breakpoint
ALTER TABLE "calendar_feed_tokens" ADD CONSTRAINT "calendar_feed_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_categories" ADD CONSTRAINT "event_categories_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_categories" ADD CONSTRAINT "event_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participations" ADD CONSTRAINT "event_participations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participations" ADD CONSTRAINT "event_participations_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participations" ADD CONSTRAINT "event_participations_rsvp_by_users_id_fk" FOREIGN KEY ("rsvp_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participations" ADD CONSTRAINT "event_participations_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_views" ADD CONSTRAINT "event_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_views" ADD CONSTRAINT "event_views_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_authorization_template_file_id_files_id_fk" FOREIGN KEY ("authorization_template_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participation_disciplines" ADD CONSTRAINT "participation_disciplines_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participation_disciplines" ADD CONSTRAINT "participation_disciplines_participation_fk" FOREIGN KEY ("participation_id") REFERENCES "public"."event_participations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_authorizations" ADD CONSTRAINT "travel_authorizations_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_authorizations" ADD CONSTRAINT "travel_authorizations_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_authorizations" ADD CONSTRAINT "travel_authorizations_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_authorizations" ADD CONSTRAINT "travel_authorizations_participation_fk" FOREIGN KEY ("participation_id") REFERENCES "public"."event_participations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_participations_athlete_idx" ON "event_participations" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD CONSTRAINT "foundation_settings_travel_template_file_fk" FOREIGN KEY ("travel_authorization_template_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_cbat_number_unique" UNIQUE("cbat_number");--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD CONSTRAINT "foundation_settings_travel_template_file_unique" UNIQUE("travel_authorization_template_file_id");--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_sus_card_number_digits" CHECK ("athletes"."sus_card_number" ~ '^[0-9]{15}$');