import { JUSTIFICATION_STATUSES, type JustificationStatus } from '../attendance/labels.js';
import {
  athleteIdOf,
  coachesAthlete,
  isStaff,
  staffFamilyOrCoachOfAthlete,
  type AthleteRef,
} from './athlete-access.js';
import { isUsableAssignment, managesAssignment, type AssignmentRef } from './coach-access.js';
import type { Actor } from './types.js';

// Attendance rules (M6 spec §4.1). They add no relationship rule of their own: sessions follow
// the assignment's managers (`managesAssignment`), athletes follow `athlete-access.ts`.

/** A loaded roll call (`attendance_sessions`) with the assignment it was opened on (M6-D1). */
export interface AttendanceSessionRef {
  sessionId: string;
  assignment: AssignmentRef;
}

/**
 * A loaded justification (M6-D14): its athlete, its status and the user who submitted it
 * (`submitted_by`). Reading one takes it as an `AthleteRef`: the rule is the athlete's.
 */
export interface AttendanceJustificationRef extends AthleteRef {
  justificationId: string;
  status: JustificationStatus;
  submittedBy: string;
}

/**
 * The report (M6-D20): `{ kind: 'report' }` asks whether the actor opens it at all,
 * `{ kind: 'athlete', athleteId }` whether one athlete's row is theirs to see.
 */
export type AttendanceReportRef = { kind: 'report' } | ({ kind: 'athlete' } & AthleteRef);

/**
 * What a justification submission becomes (M6-D14): `accepted` at once when its author may decide
 * it, `pending` for the athlete and linked guardians, `denied` for anyone else.
 */
export type JustificationSubmitOutcome = 'denied' | 'pending' | 'accepted';

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

/** A session with a non-empty id on a usable assignment. */
export const isUsableSession = (session: AttendanceSessionRef | null | undefined): boolean =>
  isNonEmptyString(session?.sessionId) && isUsableAssignment(session.assignment);

/** The roll call's managers: the managers of its assignment (M6-D3), on a usable session. */
export const managesSession = (
  actor: Actor,
  session: AttendanceSessionRef | null | undefined,
): boolean => isUsableSession(session) && managesAssignment(actor, session?.assignment);

/**
 * Who decides an athlete's justifications, and whose submission is therefore accepted at once
 * (M6-D14): management, admin and a current coach of the athlete (M5-D1). The panel has no
 * coached list, so there the coach branch answers no and the API sends the outcome as a flag.
 */
export function decidesJustificationsOf(
  actor: Actor,
  athlete: AthleteRef | null | undefined,
): boolean {
  const athleteId = athleteIdOf(athlete);
  if (athleteId === null) return false;
  return isStaff(actor) || coachesAthlete(actor, athleteId);
}

/**
 * The outcome of submitting a justification for this athlete. The API stores the justification as
 * `accepted` (decided by its author) or `pending` from this answer and never re-derives it; the
 * `attendanceJustifications.submit` rule is "not denied". A coach who is also the athlete or
 * their guardian is accepted at once: the matrix gives the coach's right.
 */
export function justificationSubmitOutcome(
  actor: Actor,
  athlete: AthleteRef | null | undefined,
): JustificationSubmitOutcome {
  if (decidesJustificationsOf(actor, athlete)) return 'accepted';
  return staffFamilyOrCoachOfAthlete(actor, athlete as AthleteRef) ? 'pending' : 'denied';
}

/** A loaded justification with usable ids, a submitter and a known status. */
export function isUsableJustification(
  justification: AttendanceJustificationRef | null | undefined,
): boolean {
  return (
    isNonEmptyString(justification?.justificationId) &&
    athleteIdOf(justification) !== null &&
    isNonEmptyString(justification.submittedBy) &&
    (JUSTIFICATION_STATUSES as readonly unknown[]).includes(justification.status)
  );
}
