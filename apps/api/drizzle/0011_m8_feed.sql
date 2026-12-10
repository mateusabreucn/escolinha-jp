CREATE TYPE "public"."post_target_kind" AS ENUM('everyone', 'role', 'group', 'athlete');--> statement-breakpoint
CREATE TYPE "public"."post_target_role" AS ENUM('coach', 'athlete', 'guardian');--> statement-breakpoint
CREATE TYPE "public"."post_type" AS ENUM('notice', 'news', 'achievement', 'poll');--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'post_image';--> statement-breakpoint
CREATE TABLE "feed_reads" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "poll_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"label" varchar(100) NOT NULL,
	CONSTRAINT "poll_options_post_position_unique" UNIQUE("post_id","position"),
	CONSTRAINT "poll_options_position_non_negative" CHECK ("poll_options"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "poll_votes" (
	"option_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"voted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "poll_votes_option_id_user_id_pk" PRIMARY KEY("option_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "post_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "post_comments_body_length" CHECK (char_length("post_comments"."body") <= 2000),
	CONSTRAINT "post_comments_deleted_pair" CHECK (("post_comments"."deleted_at" is null) = ("post_comments"."deleted_by" is null))
);
--> statement-breakpoint
CREATE TABLE "post_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"caption" varchar(200),
	CONSTRAINT "post_images_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "post_images_post_position_unique" UNIQUE("post_id","position"),
	CONSTRAINT "post_images_position_non_negative" CHECK ("post_images"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "post_likes" (
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_likes_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "post_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"kind" "post_target_kind" NOT NULL,
	"role" "post_target_role",
	"group_id" uuid,
	"athlete_id" uuid,
	CONSTRAINT "post_targets_kind_matches_column" CHECK (("post_targets"."kind" = 'everyone' and num_nonnulls("post_targets"."role", "post_targets"."group_id", "post_targets"."athlete_id") = 0)
        or ("post_targets"."kind" = 'role' and "post_targets"."role" is not null and num_nonnulls("post_targets"."group_id", "post_targets"."athlete_id") = 0)
        or ("post_targets"."kind" = 'group' and "post_targets"."group_id" is not null and num_nonnulls("post_targets"."role", "post_targets"."athlete_id") = 0)
        or ("post_targets"."kind" = 'athlete' and "post_targets"."athlete_id" is not null and num_nonnulls("post_targets"."role", "post_targets"."group_id") = 0))
);
--> statement-breakpoint
CREATE TABLE "posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "post_type" NOT NULL,
	"title" varchar(120) NOT NULL,
	"body" text,
	"author_user_id" uuid NOT NULL,
	"important" boolean DEFAULT false NOT NULL,
	"pinned_at" timestamp with time zone,
	"pinned_by" uuid,
	"is_public" boolean DEFAULT false NOT NULL,
	"comments_open" boolean DEFAULT true NOT NULL,
	"poll_multiple" boolean,
	"poll_closes_at" timestamp with time zone,
	"poll_closed_at" timestamp with time zone,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "posts_body_length" CHECK ("posts"."body" is null or char_length("posts"."body") <= 5000),
	CONSTRAINT "posts_body_required_unless_poll" CHECK ("posts"."type" = 'poll' or "posts"."body" is not null),
	CONSTRAINT "posts_pinned_pair" CHECK (("posts"."pinned_at" is null) = ("posts"."pinned_by" is null)),
	CONSTRAINT "posts_deleted_pair" CHECK (("posts"."deleted_at" is null) = ("posts"."deleted_by" is null)),
	CONSTRAINT "posts_poll_columns_only_for_polls" CHECK ("posts"."type" = 'poll'
        or num_nonnulls("posts"."poll_multiple", "posts"."poll_closes_at", "posts"."poll_closed_at") = 0),
	CONSTRAINT "posts_poll_requires_multiple" CHECK ("posts"."type" <> 'poll' or "posts"."poll_multiple" is not null),
	CONSTRAINT "posts_public_not_poll" CHECK (not "posts"."is_public" or "posts"."type" <> 'poll')
);
--> statement-breakpoint
ALTER TABLE "feed_reads" ADD CONSTRAINT "feed_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poll_options" ADD CONSTRAINT "poll_options_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_option_id_poll_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."poll_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_likes" ADD CONSTRAINT "post_likes_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_likes" ADD CONSTRAINT "post_likes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_targets" ADD CONSTRAINT "post_targets_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_targets" ADD CONSTRAINT "post_targets_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_targets" ADD CONSTRAINT "post_targets_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_pinned_by_users_id_fk" FOREIGN KEY ("pinned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "poll_votes_post_user_idx" ON "poll_votes" USING btree ("post_id","user_id");--> statement-breakpoint
CREATE INDEX "post_comments_post_created_idx" ON "post_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "post_targets_post_everyone_unique" ON "post_targets" USING btree ("post_id") WHERE "post_targets"."kind" = 'everyone';--> statement-breakpoint
CREATE UNIQUE INDEX "post_targets_post_role_unique" ON "post_targets" USING btree ("post_id","role") WHERE "post_targets"."kind" = 'role';--> statement-breakpoint
CREATE UNIQUE INDEX "post_targets_post_group_unique" ON "post_targets" USING btree ("post_id","group_id") WHERE "post_targets"."kind" = 'group';--> statement-breakpoint
CREATE UNIQUE INDEX "post_targets_post_athlete_unique" ON "post_targets" USING btree ("post_id","athlete_id") WHERE "post_targets"."kind" = 'athlete';--> statement-breakpoint
CREATE INDEX "post_targets_group_idx" ON "post_targets" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "post_targets_athlete_idx" ON "post_targets" USING btree ("athlete_id");--> statement-breakpoint
CREATE INDEX "posts_feed_order_idx" ON "posts" USING btree ("pinned_at" DESC NULLS LAST,"created_at" DESC NULLS FIRST) WHERE "posts"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "posts_author_idx" ON "posts" USING btree ("author_user_id");