CREATE TYPE "public"."attendance_status" AS ENUM('present', 'absent', 'excused');--> statement-breakpoint
CREATE TYPE "public"."justification_status" AS ENUM('pending', 'accepted', 'refused', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'attendance_justification';--> statement-breakpoint
CREATE TABLE "attendance_justifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"athlete_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"reason" text NOT NULL,
	"file_id" uuid,
	"status" "justification_status" DEFAULT 'pending' NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	CONSTRAINT "attendance_justifications_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "attendance_justifications_to_after_from" CHECK ("attendance_justifications"."to_date" >= "attendance_justifications"."from_date"),
	CONSTRAINT "attendance_justifications_max_days" CHECK ("attendance_justifications"."to_date" - "attendance_justifications"."from_date" <= 30),
	CONSTRAINT "attendance_justifications_decided_columns" CHECK (("attendance_justifications"."status" in ('accepted', 'refused')) = ("attendance_justifications"."decided_by" is not null)
        and ("attendance_justifications"."status" in ('accepted', 'refused')) = ("attendance_justifications"."decided_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "attendance_month_reopenings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month" date NOT NULL,
	"reason" text NOT NULL,
	"reopened_by" uuid NOT NULL,
	"reopened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid
);
--> statement-breakpoint
CREATE TABLE "attendance_records" (
	"session_id" uuid NOT NULL,
	"athlete_id" uuid NOT NULL,
	"status" "attendance_status",
	"note" text,
	"marked_at" timestamp with time zone,
	"marked_by" uuid,
	"added" boolean DEFAULT false NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"removed_reason" text,
	CONSTRAINT "attendance_records_session_id_athlete_id_pk" PRIMARY KEY("session_id","athlete_id"),
	CONSTRAINT "attendance_records_marked_pair" CHECK (("attendance_records"."marked_at" is null) = ("attendance_records"."marked_by" is null)),
	CONSTRAINT "attendance_records_removal_complete" CHECK (num_nulls("attendance_records"."removed_at", "attendance_records"."removed_by", "attendance_records"."removed_reason") in (0, 3))
);
--> statement-breakpoint
CREATE TABLE "attendance_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"date" date NOT NULL,
	"opened_by" uuid NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_sessions_assignment_id_unique" UNIQUE("assignment_id")
);
--> statement-breakpoint
CREATE TABLE "scheduled_runs" (
	"job" varchar NOT NULL,
	"period" varchar NOT NULL,
	"ran_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_runs_job_period_pk" PRIMARY KEY("job","period")
);
--> statement-breakpoint
ALTER TABLE "foundation_settings" ADD COLUMN "notice_email" varchar;--> statement-breakpoint
ALTER TABLE "attendance_justifications" ADD CONSTRAINT "attendance_justifications_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_justifications" ADD CONSTRAINT "attendance_justifications_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_justifications" ADD CONSTRAINT "attendance_justifications_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_justifications" ADD CONSTRAINT "attendance_justifications_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_month_reopenings" ADD CONSTRAINT "attendance_month_reopenings_reopened_by_users_id_fk" FOREIGN KEY ("reopened_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_month_reopenings" ADD CONSTRAINT "attendance_month_reopenings_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_id_attendance_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."attendance_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_marked_by_users_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_assignment_id_training_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."training_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_justifications_athlete_period_idx" ON "attendance_justifications" USING btree ("athlete_id","from_date","to_date");--> statement-breakpoint
CREATE INDEX "attendance_justifications_status_idx" ON "attendance_justifications" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_month_reopenings_open_month_unique" ON "attendance_month_reopenings" USING btree ("month") WHERE "attendance_month_reopenings"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "attendance_records_athlete_idx" ON "attendance_records" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "attendance_sessions_date_idx" ON "attendance_sessions" USING btree ("date");