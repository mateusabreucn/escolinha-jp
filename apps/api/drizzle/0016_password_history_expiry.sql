-- DEV-338: a password expires one year after it is set, and the last 5 hashes are kept so a
-- password can't be set again. Additive only. Every stored password gets one year from this
-- migration (nobody is locked out on deploy) and becomes its user's first history row.
CREATE TABLE "password_history" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "password_history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"password_hash" varchar NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "password_history" ADD CONSTRAINT "password_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "password_history_user_id_idx" ON "password_history" USING btree ("user_id","id");--> statement-breakpoint
UPDATE "users" SET "password_expires_at" = now() + interval '1 year' WHERE "password_hash" IS NOT NULL;--> statement-breakpoint
INSERT INTO "password_history" ("user_id", "password_hash") SELECT "id", "password_hash" FROM "users" WHERE "password_hash" IS NOT NULL;
