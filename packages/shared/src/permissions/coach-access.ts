import {
  athleteIdOf,
  coachesAthlete,
  isCoach,
  isLinkedGuardian,
  isSelf,
  isStaff,
  type AthleteRef,
} from './athlete-access.js';
import type { GroupCoachRole } from '../trainings/labels.js';
import type { Actor } from './types.js';

// Coach rules (M5 spec §4.1). Every coach-scoped rule asks `isCoach` (M5-D4). Rows name coaches
// by user id (`coaches.user_id`), which the service reads together with the loaded row.

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

/** A real array at runtime (a JavaScript caller may pass anything), keeping the element type. */
export const isList = <T>(value: readonly T[] | null | undefined): value is readonly T[] =>
  Array.isArray(value);

/** The resource names this actor: a non-empty user id equal to theirs. */
export const isActorUser = (actor: Actor, userId: unknown): boolean =>
  isNonEmptyString(userId) && userId === actor.userId;

/** One coach of a group: the user behind `group_coaches.coach_id`, and their role there. */
export interface GroupCoachRef {
  userId: string;
  role: GroupCoachRole;
}

/** A loaded group with its coaches (`group_coaches` joined to `coaches.user_id`). */
export interface GroupRef {
  groupId: string;
  coaches: readonly GroupCoachRef[];
}

/** A loaded training and the user behind its owner (`trainings.coach_id`). */
export interface TrainingRef {
  trainingId: string;
  ownerUserId: string;
}

/**
 * A training as read: plus the athletes, among those the actor acts for, that one of its
 * assignments reaches (M5-D9). Staff and coaches read every training; family only through reach.
 */
export interface TrainingReadRef extends TrainingRef {
  reachedAthleteIds: readonly string[];
}

/** Who an assignment is for: one group (with its coaches) or one athlete (M5-D8). */
export type AssignmentTargetRef =
  { kind: 'group'; group: GroupRef } | { kind: 'athlete'; athleteId: string };

/** A loaded assignment: its target and the user who created it (`created_by`). */
export interface AssignmentRef {
  assignmentId: string;
  createdBy: string | null;
  target: AssignmentTargetRef;
}

/** An athlete's answer to an assignment, sent or not yet (M5-D13, D14). */
export interface FeedbackTargetRef extends AthleteRef {
  assignment: AssignmentRef;
}

/** A sent answer: the thread under it exists only from then on (M5-D12). */
export interface FeedbackRef extends FeedbackTargetRef {
  feedbackId: string;
}

/**
 * A thread as written to (DEV-172): plus whether the athlete can log in now (a `users` row for
 * the athlete's person, `active` and not deleted). A guardian posts only when they cannot.
 */
export interface ThreadRef extends FeedbackRef {
  athleteHasActiveLogin: boolean;
}

/** One comment of a thread (DEV-172), as the service loads it. */
export interface CommentRef extends ThreadRef {
  comment: {
    authorUserId: string;
    deleted: boolean;
    /** A comment by a coach, management or admin (not family) was posted after this one. */
    staffRepliedAfter: boolean;
  };
}

/** The group's coach entries, or null when the resource is not a usable group. */
function coachesOf(group: GroupRef | null | undefined): readonly GroupCoachRef[] | null {
  if (!isNonEmptyString(group?.groupId) || !isList(group.coaches)) return null;
  return group.coaches;
}

export const isUsableGroup = (group: GroupRef | null | undefined): boolean =>
  coachesOf(group) !== null;

/**
 * A current coach listed on the group. Lead and assistant give the same rights (DEV-181): the
 * stored role is never read here.
 */
export function coachesGroup(actor: Actor, group: GroupRef | null | undefined): boolean {
  const coaches = coachesOf(group);
  if (coaches === null || !isCoach(actor)) return false;
  return coaches.some((coach) => isActorUser(actor, coach?.userId));
}

export const isUsableTraining = (training: TrainingRef | null | undefined): boolean =>
  isNonEmptyString(training?.trainingId) && isNonEmptyString(training.ownerUserId);

/** A target that names a usable group or a non-empty athlete id. */
export function isUsableTarget(target: AssignmentTargetRef | null | undefined): boolean {
  if (target?.kind === 'group') return isUsableGroup(target.group);
  if (target?.kind === 'athlete') return isNonEmptyString(target.athleteId);
  return false;
}

export const isUsableAssignment = (assignment: AssignmentRef | null | undefined): boolean =>
  isNonEmptyString(assignment?.assignmentId) && isUsableTarget(assignment.target);

/**
 * "Assignment managers" (M5-D8 as amended by DEV-184): staff on every assignment; for a group
 * target, the group's current coaches; for an athlete target, every coach who coaches that
 * athlete today (M5-D1) and the coach who created it. Coaches are equal: whoever coaches the
 * athlete handles their individual trainings, answers and comments included. Every branch needs
 * the stored `coach` role (M5-D4). Owning the training, or having created a group assignment,
 * gives nothing. The panel has no coached list (`GET /auth/me`), so there the coach-of-athlete
 * branch answers no: the API sends the outcome instead (`AssignmentDetail.canUpdate`,
 * `.canDelete`, `exclusions[].personalized.canOpen`).
 */
export function managesAssignment(
  actor: Actor,
  assignment: AssignmentRef | null | undefined,
): boolean {
  if (!isUsableAssignment(assignment)) return false;
  if (isStaff(actor)) return true;
  const { target, createdBy } = assignment as AssignmentRef;
  if (target.kind === 'group') return coachesGroup(actor, target.group);
  return (
    isCoach(actor) && (isActorUser(actor, createdBy) || coachesAthlete(actor, target.athleteId))
  );
}

/** The athlete themself or a linked guardian, on a usable athlete id. */
export function isFamilyOf(actor: Actor, resource: AthleteRef | null | undefined): boolean {
  const athleteId = athleteIdOf(resource);
  return athleteId !== null && (isSelf(actor, athleteId) || isLinkedGuardian(actor, athleteId));
}

/** Staff, the assignment's managers, or the athlete's family, on that athlete's answer. */
export function readsFeedback(actor: Actor, target: FeedbackTargetRef | null | undefined): boolean {
  if (athleteIdOf(target) === null || !isUsableAssignment(target?.assignment)) return false;
  return managesAssignment(actor, target?.assignment) || isFamilyOf(actor, target);
}

/** The thread under a sent answer: the same people as `readsFeedback` (M5-D12). */
export const reachesThread = (actor: Actor, feedback: FeedbackRef | null | undefined): boolean =>
  isNonEmptyString(feedback?.feedbackId) && readsFeedback(actor, feedback);
