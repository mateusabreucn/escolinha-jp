CREATE TYPE "public"."mark_author" AS ENUM('staff', 'family');--> statement-breakpoint
CREATE TYPE "public"."mark_context" AS ENUM('training', 'competition');--> statement-breakpoint
CREATE TYPE "public"."qualification_kind" AS ENUM('by_place', 'by_time', 'by_referee', 'by_jury', 'by_draw');--> statement-breakpoint
CREATE TYPE "public"."result_phase" AS ENUM('heat', 'qualification', 'semifinal', 'semifinal_by_time', 'final', 'final_by_time', 'single');--> statement-breakpoint
CREATE TYPE "public"."result_status" AS ENUM('ok', 'dns', 'dnf', 'dq', 'nm');--> statement-breakpoint
CREATE TYPE "public"."timing_method" AS ENUM('electronic', 'manual');--> statement-breakpoint
CREATE TYPE "public"."training_mark_review_action" AS ENUM('exclude', 'correct');--> statement-breakpoint
CREATE TABLE "athlete_record_highlights" (
	"athlete_id" uuid NOT NULL,
	"discipline_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "athlete_record_highlights_athlete_id_discipline_id_pk" PRIMARY KEY("athlete_id","discipline_id")
);
--> statement-breakpoint
CREATE TABLE "competition_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"participation_id" uuid NOT NULL,
	"discipline_id" uuid NOT NULL,
	"category_id" uuid,
	"phase" "result_phase" NOT NULL,
	"heat_number" integer,
	"lane" integer,
	"bib" varchar(10),
	"position" integer,
	"status" "result_status" DEFAULT 'ok' NOT NULL,
	"mark_text" varchar,
	"mark_value" numeric,
	"timing" "timing_method",
	"wind_mps" numeric(3, 1),
	"dq_rule" varchar(20),
	"qualification" "qualification_kind",
	"points" integer,
	"attempts" jsonb,
	"notes" varchar(500),
	"entered_as" "mark_author" NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_results_participation_discipline_phase_unique" UNIQUE("participation_id","discipline_id","phase"),
	CONSTRAINT "competition_results_heat_number_range" CHECK ("competition_results"."heat_number" between 1 and 99),
	CONSTRAINT "competition_results_lane_range" CHECK ("competition_results"."lane" between 1 and 20),
	CONSTRAINT "competition_results_position_range" CHECK ("competition_results"."position" between 1 and 999),
	CONSTRAINT "competition_results_mark_value_positive" CHECK ("competition_results"."mark_value" > 0),
	CONSTRAINT "competition_results_mark_pair" CHECK (("competition_results"."mark_text" is null) = ("competition_results"."mark_value" is null)),
	CONSTRAINT "competition_results_wind_range" CHECK ("competition_results"."wind_mps" between -9.9 and 9.9),
	CONSTRAINT "competition_results_dq_rule_only_with_dq" CHECK ("competition_results"."dq_rule" is null or "competition_results"."status" = 'dq'),
	CONSTRAINT "competition_results_points_range" CHECK ("competition_results"."points" between 0 and 99999),
	CONSTRAINT "competition_results_mark_only_when_ok" CHECK ("competition_results"."status" = 'ok' or "competition_results"."mark_value" is null),
	CONSTRAINT "competition_results_ok_needs_mark_or_position" CHECK ("competition_results"."status" <> 'ok' or num_nonnulls("competition_results"."mark_value", "competition_results"."position") > 0)
);
--> statement-breakpoint
CREATE TABLE "personal_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"athlete_id" uuid NOT NULL,
	"discipline_id" uuid NOT NULL,
	"date" date NOT NULL,
	"context" "mark_context" NOT NULL,
	"mark_text" varchar NOT NULL,
	"mark_value" numeric NOT NULL,
	"timing" "timing_method",
	"wind_mps" numeric(3, 1),
	"competition_name" varchar,
	"level" "competition_level",
	"city" varchar,
	"state" char(2),
	"position" integer,
	"notes" text,
	"entered_as" "mark_author" NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_marks_mark_value_positive" CHECK ("personal_marks"."mark_value" > 0),
	CONSTRAINT "personal_marks_wind_range" CHECK ("personal_marks"."wind_mps" between -9.9 and 9.9),
	CONSTRAINT "personal_marks_position_range" CHECK ("personal_marks"."position" between 1 and 999),
	CONSTRAINT "personal_marks_competition_name_by_context" CHECK (("personal_marks"."context" = 'competition') = ("personal_marks"."competition_name" is not null)),
	CONSTRAINT "personal_marks_competition_fields_only_for_competitions" CHECK ("personal_marks"."context" = 'competition'
        or num_nonnulls("personal_marks"."level", "personal_marks"."city", "personal_marks"."state", "personal_marks"."position") = 0)
);
--> statement-breakpoint
CREATE TABLE "training_mark_reviews" (
	"feedback_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"set_number" integer NOT NULL,
	"action" "training_mark_review_action" NOT NULL,
	"original_value" numeric NOT NULL,
	"corrected_text" varchar,
	"corrected_value" numeric,
	"reason" text NOT NULL,
	"reviewed_by" uuid NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_mark_reviews_feedback_id_item_id_set_number_pk" PRIMARY KEY("feedback_id","item_id","set_number"),
	CONSTRAINT "training_mark_reviews_correction_by_action" CHECK (("training_mark_reviews"."action" = 'correct') = ("training_mark_reviews"."corrected_text" is not null)
        and ("training_mark_reviews"."action" = 'correct') = ("training_mark_reviews"."corrected_value" is not null))
);
--> statement-breakpoint
ALTER TABLE "training_items" ADD COLUMN "discipline_id" uuid;--> statement-breakpoint
ALTER TABLE "athlete_record_highlights" ADD CONSTRAINT "athlete_record_highlights_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athlete_record_highlights" ADD CONSTRAINT "athlete_record_highlights_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_participation_id_event_participations_id_fk" FOREIGN KEY ("participation_id") REFERENCES "public"."event_participations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_results" ADD CONSTRAINT "competition_results_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_marks" ADD CONSTRAINT "personal_marks_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_marks" ADD CONSTRAINT "personal_marks_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_marks" ADD CONSTRAINT "personal_marks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_marks" ADD CONSTRAINT "personal_marks_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_mark_reviews" ADD CONSTRAINT "training_mark_reviews_feedback_id_training_feedbacks_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."training_feedbacks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_mark_reviews" ADD CONSTRAINT "training_mark_reviews_item_id_training_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."training_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_mark_reviews" ADD CONSTRAINT "training_mark_reviews_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "competition_results_discipline_idx" ON "competition_results" USING btree ("discipline_id");--> statement-breakpoint
CREATE INDEX "personal_marks_athlete_discipline_idx" ON "personal_marks" USING btree ("athlete_id","discipline_id");--> statement-breakpoint
ALTER TABLE "training_items" ADD CONSTRAINT "training_items_discipline_id_disciplines_id_fk" FOREIGN KEY ("discipline_id") REFERENCES "public"."disciplines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_items" ADD CONSTRAINT "training_items_discipline_needs_recorded_result" CHECK ("training_items"."discipline_id" is null or "training_items"."records_result");