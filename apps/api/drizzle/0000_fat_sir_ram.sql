CREATE TABLE "foundation_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" varchar,
	"cnpj" varchar,
	"address" varchar,
	"phone" varchar,
	"email" varchar,
	"low_attendance_threshold" integer DEFAULT 60 NOT NULL,
	"low_attendance_min_days" integer DEFAULT 3 NOT NULL,
	CONSTRAINT "foundation_settings_single_row" CHECK ("foundation_settings"."id" = 1)
);
