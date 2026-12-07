import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attendanceFixtures, type SessionBody } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  attendanceRecords,
  attendanceSessions,
  trainingAssignments,
} from '../../db/schema/index.js';

// Opening and reading a roll call (M6-D1 to D5, D24, D25), the summary on "Minha semana" and the
// guard on assignments with a roll call. Marks, add and remove: attendance.records.int.test.ts.

/** 12:00 in Rio Verde on Tuesday 2026-12-01. */
const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const TOMORROW = '2026-12-02';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-open');
const { call, caller, rollCall, open, read, opened, mark } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

const recordFor = (body: SessionBody, athleteId: string) =>
  body.records.find((record) => record.athleteId === athleteId);

describe('POST /assignments/:id/attendance (open the roll call)', () => {
  it('opens with the frozen list: active athletes unmarked, on leave excused "Afastado", inactive left out', async () => {
    const s = await rollCall(TODAY);
    const response = await open(s.assignmentId, s.coach);

    expect(response.statusCode).toBe(201);
    const body = response.json<SessionBody>();
    expect(body).toMatchObject({
      assignmentId: s.assignmentId,
      date: TODAY,
      openedAt: NOW.toISOString(),
      openedBy: { userId: s.coach.userId },
    });
    expect(body.records.map((record) => record.athleteId).sort()).toEqual(
      [s.athletes.active, s.athletes.onLeave].sort(),
    );
    expect(recordFor(body, s.athletes.active)).toMatchObject({
      status: null,
      effectiveStatus: null,
      note: null,
      markedAt: null,
      markedBy: null,
      added: false,
      personalized: false,
      justification: null,
    });
    expect(recordFor(body, s.athletes.onLeave)).toMatchObject({
      status: 'excused',
      effectiveStatus: 'excused',
      note: 'Afastado',
      markedAt: null,
      markedBy: null,
    });
  });

  it('audits the opening as attendance.open on the session', async () => {
    const s = await rollCall(TODAY);
    const body = await opened(s.assignmentId, s.coach);

    const audit = await f.auditOf(body.id);
    expect(audit.map((row) => row.action)).toEqual(['attendance.open']);
    expect(audit[0]!.actorUserId).toBe(s.coach.userId);
  });

  it('returns the existing session with 200 when opened again, with one session and one audit row', async () => {
    const s = await rollCall(TODAY);
    const first = await opened(s.assignmentId, s.coach);
    const again = await open(s.assignmentId, s.coach);

    expect(again.statusCode).toBe(200);
    expect(again.json<SessionBody>().id).toBe(first.id);
    expect(await f.sessionRows(s.assignmentId)).toHaveLength(1);
    expect((await f.auditOf(first.id)).map((row) => row.action)).toEqual(['attendance.open']);
  });

  it('answers 409 attendance_not_open_yet before the assignment date, creating nothing', async () => {
    const s = await rollCall(TOMORROW);
    const response = await open(s.assignmentId, s.coach);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_not_open_yet');
    expect(await f.sessionRows(s.assignmentId)).toEqual([]);
  });

  it('answers 409 attendance_month_closed for a date in a closed month, naming the month', async () => {
    const s = await rollCall('2026-10-20');
    const response = await open(s.assignmentId, s.coach);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)).toMatchObject({ code: 'attendance_month_closed' });
    expect(errorOf(response).message).toContain('outubro de 2026');
    expect(await f.sessionRows(s.assignmentId)).toEqual([]);
  });

  it('opens a closed month while it is reopened', async () => {
    const s = await rollCall('2026-10-20');
    const admin = await caller(['admin']);
    await f.reopen('2026-10-01', admin, { closesAt: new Date('2026-12-05T15:00:00Z') });

    expect((await open(s.assignmentId, s.coach)).statusCode).toBe(201);
  });

  it('lets management open any roll call and the coach of the athlete open an individual one', async () => {
    const s = await rollCall(TODAY);
    const manager = await caller(['management']);
    expect((await open(s.assignmentId, manager)).statusCode).toBe(201);

    const individual = await f.insertAssignment(
      s.training.id,
      { athleteId: s.athletes.active },
      { date: TODAY, createdBy: s.coach.userId },
    );
    const body = await opened(individual, s.coach);
    expect(body.records.map((record) => record.athleteId)).toEqual([s.athletes.active]);
  });

  it('includes an athlete customized onto a copy on the same date, with the badge', async () => {
    const s = await rollCall(TODAY);
    const customized = await f.createAthlete();
    const excluded = await f.createAthlete();
    await f.addMember(s.groupId, customized);
    await f.addMember(s.groupId, excluded);
    const copy = await call('POST', `/api/assignments/${s.assignmentId}/customize`, s.coach, {
      athleteId: customized,
    });
    expect(copy.statusCode).toBe(201);
    const exclusion = await call('POST', `/api/assignments/${s.assignmentId}/exclusions`, s.coach, {
      athleteId: excluded,
      reason: 'Viagem',
    });
    expect(exclusion.statusCode).toBe(204);

    const body = await opened(s.assignmentId, s.coach);
    expect(recordFor(body, customized)).toMatchObject({ personalized: true, status: null });
    expect(recordFor(body, excluded)).toBeUndefined();
    expect(recordFor(body, s.athletes.active)?.personalized).toBe(false);
  });

  it('leaves out an inactive athlete even when customized onto a copy on the same date (M6-D5)', async () => {
    const s = await rollCall(TODAY);
    const customized = await f.createAthlete();
    await f.addMember(s.groupId, customized);
    const copy = await call('POST', `/api/assignments/${s.assignmentId}/customize`, s.coach, {
      athleteId: customized,
    });
    expect(copy.statusCode).toBe(201);
    await f.setStatus(customized, 'inactive');

    const body = await opened(s.assignmentId, s.coach);
    expect(recordFor(body, customized)).toBeUndefined();
  });

  it('leaves out a customized athlete whose copy is on another date', async () => {
    const s = await rollCall(TODAY);
    const customized = await f.createAthlete();
    await f.addMember(s.groupId, customized);
    const copy = await call('POST', `/api/assignments/${s.assignmentId}/customize`, s.coach, {
      athleteId: customized,
    });
    const { assignmentId: copyId } = copy.json<{ assignmentId: string }>();
    await db()
      .update(trainingAssignments)
      .set({ date: '2026-11-30' })
      .where(eq(trainingAssignments.id, copyId));

    const body = await opened(s.assignmentId, s.coach);
    expect(recordFor(body, customized)).toBeUndefined();
  });

  it('keeps the list frozen when the roster, exclusions or statuses change afterwards', async () => {
    const s = await rollCall(TODAY);
    const body = await opened(s.assignmentId, s.coach);
    const before = body.records.map((record) => record.athleteId).sort();

    const newcomer = await f.createAthlete();
    await f.addMember(s.groupId, newcomer);
    await call('POST', `/api/assignments/${s.assignmentId}/exclusions`, s.coach, {
      athleteId: s.athletes.active,
      reason: null,
    });
    await f.setStatus(s.athletes.inactive, 'active');
    await f.setStatus(s.athletes.onLeave, 'active');

    const now = (await read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(now.records.map((record) => record.athleteId).sort()).toEqual(before);
    expect(recordFor(now, s.athletes.onLeave)).toMatchObject({
      status: 'excused',
      note: 'Afastado',
    });
  });

  it('keeps out an athlete whose person was deleted, before and after opening (M6-D25)', async () => {
    const s = await rollCall(TODAY);
    const gone = await f.createAthlete();
    await f.addMember(s.groupId, gone);
    await f.deletePersonOf(gone);
    const body = await opened(s.assignmentId, s.coach);
    expect(recordFor(body, gone)).toBeUndefined();

    await f.deletePersonOf(s.athletes.active);
    const now = (await read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(recordFor(now, s.athletes.active)).toBeUndefined();
    // The row stays in the database (M6-D25).
    expect(await f.recordOf(body.id, s.athletes.active)).toBeDefined();
  });

  describe('denied', () => {
    it('answers 401 without a session', async () => {
      const s = await rollCall(TODAY);
      expect((await open(s.assignmentId, null)).statusCode).toBe(401);
      expect(await f.sessionRows(s.assignmentId)).toEqual([]);
    });

    it('answers 400 for an id that is not a uuid', async () => {
      const s = await rollCall(TODAY);
      expect((await open('nope', s.coach)).statusCode).toBe(400);
    });

    it('answers 404 to the coach of another group, a guardian and the athlete, with nothing written', async () => {
      const s = await rollCall(TODAY);
      const otherCoach = await caller(['coach']);
      await f.createGroup(otherCoach);
      const member = await f.athleteCaller();
      await f.addMember(s.groupId, member.athleteId);
      const guardian = await f.guardianOf(member.athleteId);

      for (const who of [otherCoach, guardian, member]) {
        const response = await open(s.assignmentId, who);
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('assignment_not_found');
      }
      expect(await f.sessionRows(s.assignmentId)).toEqual([]);
    });

    it('answers 404 for an assignment that does not exist', async () => {
      const coach = await caller(['coach']);
      const response = await open('00000000-0000-4000-8000-000000000000', coach);
      expect(response.statusCode).toBe(404);
    });
  });
});

describe('GET /assignments/:id/attendance (read the roll call)', () => {
  it('answers 404 attendance_not_open to a manager before the roll call opens', async () => {
    const s = await rollCall(TODAY);
    const response = await read(s.assignmentId, s.coach);
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('attendance_not_open');
  });

  it('answers an outsider the same 404 whether or not the roll call exists', async () => {
    const s = await rollCall(TODAY);
    const outsider = await caller(['coach']);
    const before = await read(s.assignmentId, outsider);
    await opened(s.assignmentId, s.coach);
    const after = await read(s.assignmentId, outsider);

    expect(before.statusCode).toBe(404);
    expect(after.statusCode).toBe(404);
    expect(errorOf(before)).toEqual(errorOf(after));
    expect(errorOf(after).code).toBe('assignment_not_found');
  });

  it('answers 401 without a session', async () => {
    const s = await rollCall(TODAY);
    expect((await read(s.assignmentId, null)).statusCode).toBe(401);
  });

  it('answers 404 to a guardian of a listed athlete', async () => {
    const s = await rollCall(TODAY);
    await opened(s.assignmentId, s.coach);
    const guardian = await f.guardianOf(s.athletes.active);
    expect((await read(s.assignmentId, guardian)).statusCode).toBe(404);
  });

  it('shows who marked, by name', async () => {
    const s = await rollCall(TODAY);
    const body = await opened(s.assignmentId, s.coach);
    const marked = await mark(body.id, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: '2026-12-01T15:00:00.000Z' },
    ]);
    expect(marked.statusCode).toBe(200);

    const now = (await read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(recordFor(now, s.athletes.active)).toMatchObject({
      status: 'present',
      effectiveStatus: 'present',
      markedAt: '2026-12-01T15:00:00.000Z',
      markedBy: { userId: s.coach.userId },
    });
  });

  describe('effective status and the justification badge (M6-D15)', () => {
    async function absentScenario() {
      const s = await rollCall(TODAY);
      const body = await opened(s.assignmentId, s.coach);
      await mark(body.id, s.coach, [
        { athleteId: s.athletes.active, status: 'absent', markedAt: NOW.toISOString() },
      ]);
      return s;
    }

    const recordNow = async (s: Awaited<ReturnType<typeof absentScenario>>) =>
      recordFor((await read(s.assignmentId, s.coach)).json<SessionBody>(), s.athletes.active);

    it('counts an absence as excused when an accepted justification covers the day', async () => {
      const s = await absentScenario();
      await f.justify(s.athletes.active, s.coach, {
        fromDate: '2026-11-28',
        toDate: '2026-12-03',
        status: 'accepted',
      });
      expect(await recordNow(s)).toMatchObject({
        status: 'absent',
        effectiveStatus: 'excused',
        justification: 'accepted',
      });
    });

    it('shows a pending justification as a badge without changing the effective status', async () => {
      const s = await absentScenario();
      await f.justify(s.athletes.active, s.coach, {
        fromDate: TODAY,
        toDate: TODAY,
        status: 'pending',
      });
      expect(await recordNow(s)).toMatchObject({
        effectiveStatus: 'absent',
        justification: 'pending',
      });
    });

    it('ignores refused and cancelled justifications, another date and another athlete', async () => {
      const s = await absentScenario();
      await f.justify(s.athletes.active, s.coach, {
        fromDate: TODAY,
        toDate: TODAY,
        status: 'refused',
      });
      await f.justify(s.athletes.active, s.coach, {
        fromDate: TODAY,
        toDate: TODAY,
        status: 'cancelled',
      });
      await f.justify(s.athletes.active, s.coach, {
        fromDate: '2026-11-20',
        toDate: '2026-11-30',
        status: 'accepted',
      });
      await f.justify(s.athletes.onLeave, s.coach, {
        fromDate: TODAY,
        toDate: TODAY,
        status: 'accepted',
      });
      expect(await recordNow(s)).toMatchObject({ effectiveStatus: 'absent', justification: null });
    });
  });
});

describe('the M5 guard on an assignment with a roll call (M6-D24)', () => {
  it('refuses to delete it with 409 assignment_has_attendance', async () => {
    const s = await rollCall(TODAY);
    await opened(s.assignmentId, s.coach);
    const response = await call('DELETE', `/api/assignments/${s.assignmentId}`, s.coach);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('assignment_has_attendance');
    expect(await f.sessionRows(s.assignmentId)).toHaveLength(1);
  });

  it('refuses a date change but still accepts time and location changes', async () => {
    const s = await rollCall(TODAY);
    await opened(s.assignmentId, s.coach);
    const moved = await call('PATCH', `/api/assignments/${s.assignmentId}`, s.coach, {
      date: '2026-11-30',
    });
    expect(moved.statusCode).toBe(409);
    expect(errorOf(moved).code).toBe('assignment_has_attendance');

    const timed = await call('PATCH', `/api/assignments/${s.assignmentId}`, s.coach, {
      date: TODAY,
      startTime: '08:00',
      endTime: '09:30',
    });
    expect(timed.statusCode).toBe(200);
    const [row] = await db()
      .select()
      .from(trainingAssignments)
      .where(eq(trainingAssignments.id, s.assignmentId));
    expect(row!.date).toBe(TODAY);
  });

  it('still deletes an assignment without a roll call', async () => {
    const s = await rollCall(TODAY);
    expect((await call('DELETE', `/api/assignments/${s.assignmentId}`, s.coach)).statusCode).toBe(
      204,
    );
  });
});

describe('GET /assignments/week: the roll call summary', () => {
  type WeekBody = {
    assignments: {
      id: string;
      attendance: { sessionId: string; marked: number; expected: number } | null;
    }[];
  };
  const summaryOf = async (s: { assignmentId: string; coach: Parameters<typeof read>[1] }) => {
    const response = await call('GET', '/api/assignments/week?week=2026-W49', s.coach);
    expect(response.statusCode).toBe(200);
    return response.json<WeekBody>().assignments.find((item) => item.id === s.assignmentId)
      ?.attendance;
  };

  it('is null before the roll call opens', async () => {
    const s = await rollCall(TODAY);
    expect(await summaryOf(s)).toBeNull();
  });

  it('counts marked and expected records, leaving out removed ones and deleted persons', async () => {
    const s = await rollCall(TODAY);
    const extra = await f.createAthlete();
    const gone = await f.createAthlete();
    const removed = await f.createAthlete();
    for (const id of [extra, gone, removed]) await f.addMember(s.groupId, id);
    const body = await opened(s.assignmentId, s.coach);
    // active, on leave (excused, so marked), extra, gone, removed.
    await mark(body.id, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: NOW.toISOString() },
      { athleteId: gone, status: 'present', markedAt: NOW.toISOString() },
      { athleteId: removed, status: 'absent', markedAt: NOW.toISOString() },
    ]);
    await f.removeAthlete(body.id, s.coach, removed, 'Saiu do grupo antes desta data');
    await f.deletePersonOf(gone);

    expect(await summaryOf(s)).toEqual({ sessionId: body.id, marked: 2, expected: 3 });
  });

  /** The on-leave athlete (1 marked) plus the unmarked `active` one and what `arrange` adds. */
  async function openedForSummary() {
    const s = await rollCall(TODAY);
    const body = await opened(s.assignmentId, s.coach);
    return { ...s, sessionId: body.id };
  }

  it('counts an unmarked athlete with an accepted justification on the session date', async () => {
    const s = await openedForSummary();
    await f.justify(s.athletes.active, s.coach, {
      fromDate: TODAY,
      toDate: TODAY,
      status: 'accepted',
    });
    expect(await summaryOf(s)).toEqual({ sessionId: s.sessionId, marked: 2, expected: 2 });
  });

  it.each(['pending', 'refused', 'cancelled'] as const)(
    'does not count a %s justification',
    async (status) => {
      const s = await openedForSummary();
      await f.justify(s.athletes.active, s.coach, { fromDate: TODAY, toDate: TODAY, status });
      expect(await summaryOf(s)).toEqual({ sessionId: s.sessionId, marked: 1, expected: 2 });
    },
  );

  it('does not count a justification of another day or of another athlete', async () => {
    const s = await openedForSummary();
    for (const day of ['2026-11-30', '2026-12-02']) {
      await f.justify(s.athletes.active, s.coach, {
        fromDate: day,
        toDate: day,
        status: 'accepted',
      });
    }
    await f.justify(await f.createAthlete(), s.coach, {
      fromDate: TODAY,
      toDate: TODAY,
      status: 'accepted',
    });
    expect(await summaryOf(s)).toEqual({ sessionId: s.sessionId, marked: 1, expected: 2 });
  });

  it('counts a justified record once, also when marked, and never a removed one', async () => {
    const s = await openedForSummary();
    const period = { fromDate: '2026-11-30', toDate: '2026-12-02', status: 'accepted' as const };
    // Two accepted periods over the same day, on a record that already has a status.
    await f.justify(s.athletes.onLeave, s.coach, period);
    await f.justify(s.athletes.onLeave, s.coach, period);
    await f.justify(s.athletes.active, s.coach, period);
    expect(await summaryOf(s)).toEqual({ sessionId: s.sessionId, marked: 2, expected: 2 });

    await f.removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Engano');
    expect(await summaryOf(s)).toEqual({ sessionId: s.sessionId, marked: 1, expected: 1 });
  });
});

describe('database rows', () => {
  it('stores the session with the date and the opener, and one record per expected athlete', async () => {
    const s = await rollCall(TODAY);
    const body = await opened(s.assignmentId, s.coach);
    const [session] = await db()
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.id, body.id));
    expect(session).toMatchObject({ date: TODAY, openedBy: s.coach.userId, openedAt: NOW });
    const records = await db()
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.sessionId, body.id))
      .orderBy(asc(attendanceRecords.athleteId));
    expect(records).toHaveLength(2);
  });
});
