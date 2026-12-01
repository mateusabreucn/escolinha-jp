CREATE TYPE "public"."block_kind" AS ENUM('warmup', 'drills', 'main', 'cooldown');--> statement-breakpoint
CREATE TYPE "public"."group_coach_role" AS ENUM('lead', 'assistant');--> statement-breakpoint
CREATE TYPE "public"."mood" AS ENUM('exhausted', 'ok', 'good', 'great');--> statement-breakpoint
CREATE TYPE "public"."training_mode" AS ENUM('prescribed', 'pdf');--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'training_pdf';--> statement-breakpoint
CREATE TABLE "coaches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"cref" varchar,
	"bio" text,
	CONSTRAINT "coaches_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "feedback_comment_reads" (
	"user_id" uuid NOT NULL,
	"feedback_id" uuid NOT NULL,
	"last_read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "feedback_comment_reads_user_id_feedback_id_pk" PRIMARY KEY("user_id","feedback_id")
);
--> statement-breakpoint
CREATE TABLE "group_coaches" (
	"group_id" uuid NOT NULL,
	"coach_id" uuid NOT NULL,
	"role" "group_coach_role" DEFAULT 'lead' NOT NULL,
	CONSTRAINT "group_coaches_group_id_coach_id_pk" PRIMARY KEY("group_id","coach_id")
);
--> statement-breakpoint
CREATE TABLE "group_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"joined_at" date NOT NULL,
	"left_at" date,
	"added_by" uuid,
	CONSTRAINT "group_members_left_after_joined" CHECK ("group_members"."left_at" is null or "group_members"."left_at" > "group_members"."joined_at")
);
--> statement-breakpoint
CREATE TABLE "group_recommended_modalities" (
	"group_id" uuid NOT NULL,
	"modality_id" uuid NOT NULL,
	CONSTRAINT "group_recommended_modalities_group_id_modality_id_pk" PRIMARY KEY("group_id","modality_id")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar NOT NULL,
	"color" varchar,
	"recommended_level_id" uuid,
	"recommended_category_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "training_assignment_exclusions" (
	"assignment_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"reason" varchar,
	CONSTRAINT "training_assignment_exclusions_assignment_id_athlete_id_pk" PRIMARY KEY("assignment_id","athlete_id")
);
--> statement-breakpoint
CREATE TABLE "training_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"training_id" uuid NOT NULL,
	"group_id" uuid,
	"athlete_id" uuid,
	"date" date NOT NULL,
	"start_time" time,
	"end_time" time,
	"location_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_assignments_one_target" CHECK (("training_assignments"."group_id" is null) <> ("training_assignments"."athlete_id" is null)),
	CONSTRAINT "training_assignments_end_after_start" CHECK ("training_assignments"."start_time" is null or "training_assignments"."end_time" is null or "training_assignments"."end_time" > "training_assignments"."start_time")
);
--> statement-breakpoint
CREATE TABLE "training_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"training_id" uuid NOT NULL,
	"kind" "block_kind" NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "training_feedback_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "training_feedback_comments_body_length" CHECK (char_length("training_feedback_comments"."body") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "training_feedbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"completed" boolean NOT NULL,
	"rpe" smallint,
	"mood" "mood",
	"has_pain" boolean,
	"pain_location" varchar,
	"comment" text,
	"submitted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_feedbacks_rpe_range" CHECK ("training_feedbacks"."rpe" is null or "training_feedbacks"."rpe" between 1 and 10),
	CONSTRAINT "training_feedbacks_pain_location_needs_pain" CHECK ("training_feedbacks"."pain_location" is null or "training_feedbacks"."has_pain" is true)
);
--> statement-breakpoint
CREATE TABLE "training_item_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"set_number" integer NOT NULL,
	"result_text" varchar,
	"result_value" numeric,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "training_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"exercise" varchar NOT NULL,
	"sets" integer,
	"reps" varchar,
	"distance" varchar,
	"target" varchar,
	"rest" varchar,
	"notes" text,
	"records_result" boolean DEFAULT false NOT NULL,
	"result_measurement" "measurement",
	CONSTRAINT "training_items_result_measurement_check" CHECK (("training_items"."records_result" and "training_items"."result_measurement" is not null
        and "training_items"."result_measurement" in ('time', 'distance', 'height'))
        or (not "training_items"."records_result" and "training_items"."result_measurement" is null))
);
--> statement-breakpoint
CREATE TABLE "training_views" (
	"user_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_views_user_id_assignment_id_pk" PRIMARY KEY("user_id","assignment_id")
);
--> statement-breakpoint
CREATE TABLE "trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coach_id" uuid NOT NULL,
	"title" varchar NOT NULL,
	"goal" text,
	"mode" "training_mode" NOT NULL,
	"pdf_file_id" uuid,
	"notes" text,
	"source_training_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coaches" ADD CONSTRAINT "coaches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_comment_reads" ADD CONSTRAINT "feedback_comment_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_comment_reads" ADD CONSTRAINT "feedback_comment_reads_feedback_id_training_feedbacks_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."training_feedbacks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_coaches" ADD CONSTRAINT "group_coaches_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_coaches" ADD CONSTRAINT "group_coaches_coach_id_coaches_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."coaches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_recommended_modalities" ADD CONSTRAINT "group_recommended_modalities_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_recommended_modalities" ADD CONSTRAINT "group_recommended_modalities_modality_id_modalities_id_fk" FOREIGN KEY ("modality_id") REFERENCES "public"."modalities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_recommended_level_id_technical_levels_id_fk" FOREIGN KEY ("recommended_level_id") REFERENCES "public"."technical_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_recommended_category_id_categories_id_fk" FOREIGN KEY ("recommended_category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignment_exclusions" ADD CONSTRAINT "training_assignment_exclusions_assignment_id_training_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."training_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignment_exclusions" ADD CONSTRAINT "training_assignment_exclusions_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_blocks" ADD CONSTRAINT "training_blocks_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedback_comments" ADD CONSTRAINT "training_feedback_comments_feedback_id_training_feedbacks_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."training_feedbacks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedback_comments" ADD CONSTRAINT "training_feedback_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedback_comments" ADD CONSTRAINT "training_feedback_comments_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedbacks" ADD CONSTRAINT "training_feedbacks_assignment_id_training_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."training_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedbacks" ADD CONSTRAINT "training_feedbacks_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_feedbacks" ADD CONSTRAINT "training_feedbacks_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_item_results" ADD CONSTRAINT "training_item_results_feedback_id_training_feedbacks_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."training_feedbacks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_item_results" ADD CONSTRAINT "training_item_results_item_id_training_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."training_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_items" ADD CONSTRAINT "training_items_block_id_training_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."training_blocks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_assignment_id_training_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."training_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_coach_id_coaches_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."coaches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_source_training_id_trainings_id_fk" FOREIGN KEY ("source_training_id") REFERENCES "public"."trainings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_members_open_unique" ON "group_members" USING btree ("group_id","athlete_id") WHERE "group_members"."left_at" is null;--> statement-breakpoint
CREATE INDEX "group_members_open_athlete_idx" ON "group_members" USING btree ("athlete_id") WHERE "group_members"."left_at" is null;--> statement-breakpoint
CREATE INDEX "training_assignments_date_idx" ON "training_assignments" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "training_blocks_training_position_unique" ON "training_blocks" USING btree ("training_id","position");--> statement-breakpoint
CREATE INDEX "training_feedback_comments_feedback_idx" ON "training_feedback_comments" USING btree ("feedback_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "training_feedbacks_assignment_athlete_unique" ON "training_feedbacks" USING btree ("assignment_id","athlete_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_item_results_feedback_item_set_unique" ON "training_item_results" USING btree ("feedback_id","item_id","set_number");--> statement-breakpoint
CREATE UNIQUE INDEX "training_items_block_position_unique" ON "training_items" USING btree ("block_id","position");--> statement-breakpoint
-- M5-D4: every user who already holds the coach role gets a coaches row.
INSERT INTO "coaches" ("user_id") SELECT "user_id" FROM "user_roles" WHERE "role" = 'coach' ON CONFLICT ("user_id") DO NOTHING;
