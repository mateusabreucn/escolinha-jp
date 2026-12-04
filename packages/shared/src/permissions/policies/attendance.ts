import { isCoach, isStaff, staffFamilyOrCoachOfAthlete } from '../athlete-access.js';
import {
  decidesJustificationsOf,
  managesSession,
  type AttendanceReportRef,
  type AttendanceSessionRef,
} from '../attendance-access.js';
import { managesAssignment, type AssignmentRef } from '../coach-access.js';
import { definePolicy, type Rule } from '../define-policy.js';

/** Before the session exists: the assignment's managers (M6-D3). */
const openRollCall: Rule<AssignmentRef> = (actor, assignment) =>
  managesAssignment(actor, assignment);

const manageSession: Rule<AttendanceSessionRef> = (actor, session) =>
  managesSession(actor, session);

/**
 * The whole report: staff and every current coach (the rows then narrow it). One row: staff on
 * every athlete, a coach on the athletes they coach today (the deciders of M6-D14 are the same
 * people, so that rule is reused). Family never opens the report; they read `readAthlete`.
 */
const readReport: Rule<AttendanceReportRef> = (actor, report) => {
  if (report?.kind === 'report') return isStaff(actor) || isCoach(actor);
  if (report?.kind === 'athlete') return decidesJustificationsOf(actor, report);
  return false;
};

/**
 * Attendance (M6 spec §4.1). Session actions take the loaded roll call with its assignment and
 * follow the assignment's managers (M5-D8 as amended by DEV-184); `open` takes the assignment,
 * since the session does not exist yet. Whether the month is open, and the date rules, are the
 * service's (M6-D4, D11).
 *
 * - `open`, `mark`, `manageAthletes` (add and remove), `read`: the assignment's managers.
 * - `readAthlete` (one athlete's months and days): staff, the athlete, linked guardians, a coach
 *   who coaches the athlete (M6-D19).
 * - `report`: `{ kind: 'report' }` staff and coaches; `{ kind: 'athlete', athleteId }` per row.
 */
export const attendancePolicy = definePolicy('attendance', {
  open: openRollCall,
  mark: manageSession,
  manageAthletes: manageSession,
  read: manageSession,
  readAthlete: staffFamilyOrCoachOfAthlete,
  report: readReport,
});
