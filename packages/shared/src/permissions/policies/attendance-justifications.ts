import { staffFamilyOrCoachOfAthlete, type AthleteRef } from '../athlete-access.js';
import {
  decidesJustificationsOf,
  isUsableJustification,
  justificationSubmitOutcome,
  type AttendanceJustificationRef,
} from '../attendance-access.js';
import { isActorUser } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

const submitJustification: Rule<AthleteRef> = (actor, athlete) =>
  justificationSubmitOutcome(actor, athlete) !== 'denied';

/** Pending, or decided again while its months are open (the service checks the months). */
const decideJustification: Rule<AttendanceJustificationRef> = (actor, justification) =>
  isUsableJustification(justification) &&
  justification.status !== 'cancelled' &&
  decidesJustificationsOf(actor, justification);

/**
 * The submitter, while it is pending, and only while they still read that athlete's
 * justifications: an unlinked guardian or an ex-coach no longer acts on it.
 */
const cancelJustification: Rule<AttendanceJustificationRef> = (actor, justification) =>
  isUsableJustification(justification) &&
  justification.status === 'pending' &&
  isActorUser(actor, justification.submittedBy) &&
  staffFamilyOrCoachOfAthlete(actor, justification);

/**
 * Justifications of absence (M6-D14, D19). The reason and the file are health tier: whoever may
 * not `read` gets 404.
 *
 * - `submit`: staff, the athlete, linked guardians, a coach of the athlete. Whether it is accepted
 *   at once comes from `justificationSubmitOutcome`, never re-derived by the caller.
 * - `read` (list, one, its file): the same people; takes the athlete or the loaded justification.
 * - `decide`: staff and a coach of the athlete, on a pending, accepted or refused one.
 * - `cancel`: the submitter, on their own pending one.
 */
export const attendanceJustificationsPolicy = definePolicy('attendanceJustifications', {
  submit: submitJustification,
  read: staffFamilyOrCoachOfAthlete,
  decide: decideJustification,
  cancel: cancelJustification,
});
