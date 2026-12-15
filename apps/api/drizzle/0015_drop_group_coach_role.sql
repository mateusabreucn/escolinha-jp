-- DEV-321: every coach of a group has the same rights (DEV-181), so the role is unused. The
-- column goes with its enum, which nothing else uses.
ALTER TABLE "group_coaches" DROP COLUMN "role";--> statement-breakpoint
DROP TYPE "public"."group_coach_role";