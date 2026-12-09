import type { AttendanceStatus, EventType, JustificationStatus } from '@escolinha/shared';
import { and, asc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  athletes,
  attendanceJustifications,
  attendanceRecords,
  attendanceSessions,
  events,
  groupMembers,
  groups,
  people,
  trainingAssignments,
  trainings,
} from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';

// Loads the rows the frequency is computed from (M6-D15, D17, D18, D20). No number is computed
// here: the service passes these rows to the shared rules.

export interface MonthBounds {
  firstDay: string;
  lastDay: string;
}

export interface NamedAthlete {
  id: string;
  fullName: string;
}

/** The athlete with their name when the person was not deleted (M6-D25). */
export async function findLiveAthleteNamed(
  db: DbExecutor,
  id: string,
): Promise<NamedAthlete | undefined> {
  const [row] = await db
    .select({ id: athletes.id, fullName: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), isNull(people.deletedAt)));
  return row;
}

/**
 * A membership covering at least one day of the month (M5-D9: the left day itself is outside):
 * joined by its last day, and not left on or before its first.
 */
const membershipInMonth = (month: MonthBounds): SQL =>
  and(
    lte(groupMembers.joinedAt, month.lastDay),
    or(isNull(groupMembers.leftAt), gt(groupMembers.leftAt, month.firstDay)),
  ) as SQL;

/**
 * A roll call the frequency reads (M7-D35): a training one always, an event one only while its
 * event counts for attendance and is not cancelled. The query joins `events` on the session.
 */
const countingSession = or(
  isNull(attendanceSessions.eventId),
  and(eq(events.countsForAttendance, true), isNull(events.cancelledAt)),
) as SQL;

/**
 * The athletes of the report (M6-D20), whose person was not deleted, by name: with a group, those
 * who were members of it during the month; without one, every athlete with a roll call record of
 * the month (not removed, of a roll call that counts, M7-D35) or a membership touching it. In
 * both, an athlete made inactive on or before the month's first day is listed only with such a
 * record (M6-D25): `left_at` is a Rio Verde calendar date, cleared when the athlete returns.
 */
export async function reportAthletes(
  db: DbExecutor,
  month: MonthBounds,
  groupId: string | undefined,
): Promise<NamedAthlete[]> {
  const member = db
    .select({ athleteId: groupMembers.athleteId })
    .from(groupMembers)
    .where(
      and(
        membershipInMonth(month),
        groupId === undefined ? undefined : eq(groupMembers.groupId, groupId),
      ),
    );
  const recorded = db
    .select({ athleteId: attendanceRecords.athleteId })
    .from(attendanceRecords)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
    .leftJoin(events, eq(events.id, attendanceSessions.eventId))
    .where(
      and(
        countingSession,
        isNull(attendanceRecords.removedAt),
        gte(attendanceSessions.date, month.firstDay),
        lte(attendanceSessions.date, month.lastDay),
      ),
    );
  const selected =
    groupId === undefined
      ? or(inArray(athletes.id, member), inArray(athletes.id, recorded))
      : inArray(athletes.id, member);
  return db
    .select({ id: athletes.id, fullName: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        isNull(people.deletedAt),
        selected,
        or(
          isNull(athletes.leftAt),
          gt(athletes.leftAt, month.firstDay),
          inArray(athletes.id, recorded),
        ),
      ),
    )
    .orderBy(asc(people.fullName), asc(athletes.id));
}

/** The groups each athlete belonged to during the month, by name. */
export async function groupsInMonth(
  db: DbExecutor,
  athleteIds: readonly string[],
  month: MonthBounds,
): Promise<{ athleteId: string; id: string; name: string }[]> {
  if (athleteIds.length === 0) return [];
  return db
    .selectDistinct({ athleteId: groupMembers.athleteId, id: groups.id, name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(inArray(groupMembers.athleteId, [...athleteIds]), membershipInMonth(month)))
    .orderBy(asc(groups.name), asc(groups.id));
}

/** One roll call record of an athlete in the month, with what the athlete's month shows of it. */
export interface MonthRecord {
  athleteId: string;
  sessionId: string;
  /** Null for an event roll call, as `training` and `group` are. */
  assignmentId: string | null;
  date: string;
  status: AttendanceStatus | null;
  note: string | null;
  removedAt: Date | null;
  training: { id: string; title: string } | null;
  /** The event of an event roll call (M7-D35); null for a training one. */
  event: { id: string; title: string; type: EventType } | null;
  group: { id: string; name: string } | null;
  startTime: string | null;
  endTime: string | null;
}

/**
 * The records of these athletes in the roll calls of the month that count (M7-D35), removed ones
 * left out (M6-D9), by date and time.
 */
export async function monthRecords(
  db: DbExecutor,
  athleteIds: readonly string[],
  month: MonthBounds,
): Promise<MonthRecord[]> {
  if (athleteIds.length === 0) return [];
  const rows = await db
    .select({
      athleteId: attendanceRecords.athleteId,
      sessionId: attendanceSessions.id,
      assignmentId: attendanceSessions.assignmentId,
      date: attendanceSessions.date,
      status: attendanceRecords.status,
      note: attendanceRecords.note,
      removedAt: attendanceRecords.removedAt,
      trainingId: trainings.id,
      trainingTitle: trainings.title,
      groupId: groups.id,
      groupName: groups.name,
      eventId: events.id,
      eventTitle: events.title,
      eventType: events.type,
      startTime: trainingAssignments.startTime,
      endTime: trainingAssignments.endTime,
    })
    .from(attendanceRecords)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
    .leftJoin(trainingAssignments, eq(trainingAssignments.id, attendanceSessions.assignmentId))
    .leftJoin(trainings, eq(trainings.id, trainingAssignments.trainingId))
    .leftJoin(groups, eq(groups.id, trainingAssignments.groupId))
    .leftJoin(events, eq(events.id, attendanceSessions.eventId))
    .where(
      and(
        countingSession,
        inArray(attendanceRecords.athleteId, [...athleteIds]),
        isNull(attendanceRecords.removedAt),
        gte(attendanceSessions.date, month.firstDay),
        lte(attendanceSessions.date, month.lastDay),
      ),
    )
    .orderBy(
      asc(attendanceSessions.date),
      sql`${trainingAssignments.startTime} asc nulls last`,
      asc(attendanceSessions.openedAt),
      asc(attendanceSessions.id),
    );
  return rows.map(
    ({
      trainingId,
      trainingTitle,
      groupId,
      groupName,
      eventId,
      eventTitle,
      eventType,
      ...row
    }) => ({
      ...row,
      startTime: row.startTime?.slice(0, 5) ?? null,
      endTime: row.endTime?.slice(0, 5) ?? null,
      training: trainingId === null ? null : { id: trainingId, title: trainingTitle ?? '' },
      group: groupId === null ? null : { id: groupId, name: groupName ?? '' },
      event: eventId === null ? null : { id: eventId, title: eventTitle!, type: eventType! },
    }),
  );
}

export interface PeriodRow {
  athleteId: string;
  fromDate: string;
  toDate: string;
  status: JustificationStatus;
}

/** The accepted and pending justifications of these athletes whose period touches the month. */
export async function justificationPeriods(
  db: DbExecutor,
  athleteIds: readonly string[],
  month: MonthBounds,
): Promise<PeriodRow[]> {
  if (athleteIds.length === 0) return [];
  return db
    .select({
      athleteId: attendanceJustifications.athleteId,
      fromDate: attendanceJustifications.fromDate,
      toDate: attendanceJustifications.toDate,
      status: attendanceJustifications.status,
    })
    .from(attendanceJustifications)
    .where(
      and(
        inArray(attendanceJustifications.athleteId, [...athleteIds]),
        inArray(attendanceJustifications.status, ['accepted', 'pending']),
        lte(attendanceJustifications.fromDate, month.lastDay),
        gte(attendanceJustifications.toDate, month.firstDay),
      ),
    );
}

/** One record of a roll call, of any athlete: what says whether the roll call was taken. */
export interface SessionMark {
  sessionId: string;
  status: AttendanceStatus | null;
  removedAt: Date | null;
}

/**
 * Every record of these roll calls (M6-D17), of every athlete: also removed ones (the shared rule
 * leaves them out) and those of athletes who are not listed or were deleted later, so a roll call
 * that was taken stays taken for the others.
 */
export async function sessionMarks(
  db: DbExecutor,
  sessionIds: readonly string[],
): Promise<SessionMark[]> {
  if (sessionIds.length === 0) return [];
  return db
    .select({
      sessionId: attendanceRecords.sessionId,
      status: attendanceRecords.status,
      removedAt: attendanceRecords.removedAt,
    })
    .from(attendanceRecords)
    .where(inArray(attendanceRecords.sessionId, [...sessionIds]));
}
