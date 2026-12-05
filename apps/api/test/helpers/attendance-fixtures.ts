import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import type { Db } from '../../src/db/client.js';
import {
  athletes,
  attendanceJustifications,
  attendanceMonthReopenings,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  people,
} from '../../src/db/schema/index.js';
import { feedbackFixtures, type Caller } from './feedback-fixtures.js';
import { multipartForm } from './files.js';
import { TEST_APP_URL } from './test-config.js';

// Fixtures for the roll call tests (M6 spec §5): a group with a coach and three members (active,
// on leave, inactive), a training assigned to the group on a date, and helpers for the routes.

export type AthleteStatus = 'active' | 'on_leave' | 'inactive';

export interface AttendanceMarkInput {
  athleteId: string;
  status: 'present' | 'absent' | 'excused' | null;
  markedAt: string;
}

export interface SessionBody {
  id: string;
  assignmentId: string;
  date: string;
  openedAt: string;
  openedBy: { userId: string; fullName: string };
  records: {
    athleteId: string;
    fullName: string;
    status: string | null;
    effectiveStatus: string | null;
    note: string | null;
    markedAt: string | null;
    markedBy: { userId: string; fullName: string } | null;
    added: boolean;
    personalized: boolean;
    justification: 'accepted' | 'pending' | null;
  }[];
}

export interface MarksResult {
  applied: AttendanceMarkInput[];
  stale: (AttendanceMarkInput & {
    current: { status: string | null; markedAt: string | null };
  })[];
  rejected: (AttendanceMarkInput & { code: string })[];
}

export function attendanceFixtures(getDb: () => Db, getApp: () => FastifyInstance, prefix: string) {
  const f = feedbackFixtures(getDb, getApp, prefix);

  async function setStatus(athleteId: string, status: AthleteStatus) {
    await getDb().update(athletes).set({ status }).where(eq(athletes.id, athleteId));
  }

  async function deletePersonOf(athleteId: string) {
    const [row] = await getDb()
      .select({ personId: athletes.personId })
      .from(athletes)
      .where(eq(athletes.id, athleteId));
    await getDb()
      .update(people)
      .set({ deletedAt: new Date('2026-11-30T12:00:00Z') })
      .where(eq(people.id, row!.personId));
  }

  /** A coached group with an active, an on-leave and an inactive member, assigned on `date`. */
  async function rollCall(date: string) {
    const coach = await f.caller(['coach']);
    const groupId = await f.createGroup(coach);
    const active = await f.createAthlete();
    const onLeave = await f.createAthlete();
    const inactive = await f.createAthlete();
    for (const id of [active, onLeave, inactive]) await f.addMember(groupId, id);
    await setStatus(onLeave, 'on_leave');
    await setStatus(inactive, 'inactive');
    const training = await f.createTraining(coach);
    const assignmentId = await f.insertAssignment(
      training.id,
      { groupId },
      { date, createdBy: coach.userId },
    );
    return { coach, groupId, training, assignmentId, athletes: { active, onLeave, inactive } };
  }

  type Reply = Promise<LightMyRequestResponse>;

  const open = (assignmentId: string, who: Caller | null): Reply =>
    f.call('POST', `/api/assignments/${assignmentId}/attendance`, who);

  const read = (assignmentId: string, who: Caller | null): Reply =>
    f.call('GET', `/api/assignments/${assignmentId}/attendance`, who);

  const mark = (sessionId: string, who: Caller | null, records: AttendanceMarkInput[]): Reply =>
    f.call('PUT', `/api/attendance/sessions/${sessionId}/records`, who, { records });

  const addAthlete = (sessionId: string, who: Caller | null, athleteId: string): Reply =>
    f.call('POST', `/api/attendance/sessions/${sessionId}/athletes`, who, { athleteId });

  const removeAthlete = (
    sessionId: string,
    who: Caller | null,
    athleteId: string,
    reason: unknown,
  ): Reply =>
    f.call('POST', `/api/attendance/sessions/${sessionId}/athletes/${athleteId}/remove`, who, {
      reason,
    });

  /** Opens the roll call as `who` and returns the session body (201 expected). */
  async function opened(assignmentId: string, who: Caller): Promise<SessionBody> {
    const response = await open(assignmentId, who);
    expect(response.statusCode).toBe(201);
    return response.json<SessionBody>();
  }

  async function sessionRows(assignmentId: string) {
    return getDb()
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.assignmentId, assignmentId));
  }

  async function recordRows(sessionId: string) {
    return getDb()
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.sessionId, sessionId))
      .orderBy(asc(attendanceRecords.athleteId));
  }

  async function recordOf(sessionId: string, athleteId: string) {
    const [row] = await getDb()
      .select()
      .from(attendanceRecords)
      .where(
        and(eq(attendanceRecords.sessionId, sessionId), eq(attendanceRecords.athleteId, athleteId)),
      );
    return row;
  }

  async function auditOf(sessionId: string) {
    return getDb()
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entity, 'attendance_session'), eq(auditLogs.entityId, sessionId)))
      .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
  }

  async function reopen(
    month: string,
    by: Caller,
    values: { closesAt: Date; closedAt?: Date | null },
  ): Promise<string> {
    const [row] = await getDb()
      .insert(attendanceMonthReopenings)
      .values({
        month,
        reason: 'Correção de chamada',
        reopenedBy: by.userId,
        reopenedAt: new Date(values.closesAt.getTime() - 7 * 86_400_000),
        closesAt: values.closesAt,
        closedAt: values.closedAt ?? null,
        closedBy: values.closedAt ? by.userId : null,
      })
      .returning({ id: attendanceMonthReopenings.id });
    return row!.id;
  }

  async function justify(
    athleteId: string,
    by: Caller,
    values: {
      fromDate: string;
      toDate: string;
      status: 'pending' | 'accepted' | 'refused' | 'cancelled';
    },
  ) {
    const decided = values.status === 'accepted' || values.status === 'refused';
    const [row] = await getDb()
      .insert(attendanceJustifications)
      .values({
        athleteId,
        fromDate: values.fromDate,
        toDate: values.toDate,
        reason: 'Consulta médica',
        status: values.status,
        submittedBy: by.userId,
        decidedBy: decided ? by.userId : null,
        decidedAt: decided ? new Date('2026-11-30T12:00:00Z') : null,
      })
      .returning({ id: attendanceJustifications.id });
    return row!.id;
  }

  /** Submits a justification through the route (multipart, no file), as the panel does. */
  function submitJustification(
    athleteId: string,
    who: Caller,
    fields: { fromDate: string; toDate: string; reason: string },
  ): Reply {
    const { payload, headers } = multipartForm(
      Object.entries(fields).map(([name, value]) => ({ name, value })),
    );
    return getApp().inject({
      method: 'POST',
      url: `/api/athletes/${athleteId}/attendance/justifications`,
      headers: { ...headers, origin: TEST_APP_URL },
      cookies: { jp_session: who.cookie },
      payload,
    });
  }

  return {
    ...f,
    submitJustification,
    setStatus,
    deletePersonOf,
    rollCall,
    open,
    read,
    mark,
    addAthlete,
    removeAthlete,
    opened,
    sessionRows,
    recordRows,
    recordOf,
    auditOf,
    reopen,
    justify,
  };
}
