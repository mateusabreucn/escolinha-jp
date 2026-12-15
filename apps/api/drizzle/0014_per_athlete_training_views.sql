-- DEV-324: the seen marker is kept per athlete reached, not only per user and assignment.
-- The rows that exist are written again for the athletes each one could have covered:
--   1. the athletes the user acts for (their own, or a guardian's children) that the assignment
--      reaches; 2. if there are none (a coach or manager), every athlete the assignment reaches.
-- "Reaches" is the same rule as the API: group members on the assignment date, minus exclusions,
-- plus a direct athlete, plus athletes with an answer. seen_at is kept. A marker on an assignment
-- that reaches nobody is dropped: there is no athlete left to show "Novo" on.
ALTER TABLE "training_views" DROP CONSTRAINT "training_views_user_id_assignment_id_pk";--> statement-breakpoint
ALTER TABLE "training_views" ADD COLUMN "athlete_id" uuid;--> statement-breakpoint
INSERT INTO "training_views" ("user_id", "assignment_id", "athlete_id", "seen_at")
WITH "reached" AS (
	SELECT ta."id" AS "assignment_id", gm."athlete_id"
	FROM "training_assignments" ta
	JOIN "group_members" gm
		ON gm."group_id" = ta."group_id"
		AND gm."joined_at" <= ta."date"
		AND (gm."left_at" IS NULL OR gm."left_at" > ta."date")
	WHERE NOT EXISTS (
		SELECT 1 FROM "training_assignment_exclusions" x
		WHERE x."assignment_id" = ta."id" AND x."athlete_id" = gm."athlete_id"
	)
	UNION
	SELECT ta."id", ta."athlete_id"
	FROM "training_assignments" ta
	WHERE ta."athlete_id" IS NOT NULL
	UNION
	SELECT ta."id", fb."athlete_id"
	FROM "training_assignments" ta
	JOIN "training_feedbacks" fb ON fb."assignment_id" = ta."id"
	WHERE NOT EXISTS (
		SELECT 1 FROM "training_assignment_exclusions" x
		WHERE x."assignment_id" = ta."id" AND x."athlete_id" = fb."athlete_id"
	)
),
"family" AS (
	SELECT v."user_id", v."assignment_id", r."athlete_id"
	FROM "training_views" v
	JOIN "users" u ON u."id" = v."user_id"
	JOIN "reached" r ON r."assignment_id" = v."assignment_id"
	JOIN "athletes" a ON a."id" = r."athlete_id"
	WHERE v."athlete_id" IS NULL
		AND (
			a."person_id" = u."person_id"
			OR EXISTS (
				SELECT 1 FROM "athlete_guardians" g
				WHERE g."athlete_id" = r."athlete_id" AND g."guardian_person_id" = u."person_id"
			)
		)
),
"resolved" AS (
	SELECT "user_id", "assignment_id", "athlete_id" FROM "family"
	UNION
	SELECT v."user_id", v."assignment_id", r."athlete_id"
	FROM "training_views" v
	JOIN "reached" r ON r."assignment_id" = v."assignment_id"
	WHERE v."athlete_id" IS NULL
		AND NOT EXISTS (
			SELECT 1 FROM "family" f
			WHERE f."user_id" = v."user_id" AND f."assignment_id" = v."assignment_id"
		)
)
SELECT v."user_id", v."assignment_id", s."athlete_id", v."seen_at"
FROM "resolved" s
JOIN "training_views" v
	ON v."user_id" = s."user_id" AND v."assignment_id" = s."assignment_id"
WHERE v."athlete_id" IS NULL;--> statement-breakpoint
DELETE FROM "training_views" WHERE "athlete_id" IS NULL;--> statement-breakpoint
ALTER TABLE "training_views" ALTER COLUMN "athlete_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_athlete_id_athletes_id_fk" FOREIGN KEY ("athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_views" ADD CONSTRAINT "training_views_user_id_assignment_id_athlete_id_pk" PRIMARY KEY("user_id","assignment_id","athlete_id");
