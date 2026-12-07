import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  attendanceFixtures,
  type MarksResult,
  type SessionBody,
} from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { attendanceMonthReopenings } from '../../db/schema/index.js';

// Batch marks with last-write-wins (M6-D7), the month gate (M6-D11, D12), the audit (M6-D10), and
// adding and removing athletes (M6-D9).

/** 12:00 in Rio Verde on 2026-12-01: the roll call opens at this instant. */
const OPENED = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const at = (minutes: number) => new Date(OPENED.getTime() + minutes * 60_000);
const iso = (minutes: number) => at(minutes).toISOString();

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let clock = OPENED;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-marks');
const { caller, rollCall, opened, mark, read, addAthlete, removeAthlete } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
});

beforeEach(() => {
  clock = OPENED;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

/** An opened roll call of today: `active` is unmarked, `onLeave` is excused "Afastado". */
async function session() {
  clock = OPENED;
  const s = await rollCall(TODAY);
  const body = await opened(s.assignmentId, s.coach);
  return { ...s, sessionId: body.id };
}

async function marks(
  sessionId: string,
  who: Caller,
  records: Parameters<typeof mark>[2],
): Promise<MarksResult> {
  const response = await mark(sessionId, who, records);
  expect(response.statusCode).toBe(200);
  return response.json<MarksResult>();
}

async function stored(sessionId: string, athleteId: string) {
  const row = await f.recordOf(sessionId, athleteId);
  return { status: row?.status ?? null, markedAt: row?.markedAt?.toISOString() ?? null };
}

const audited = async (sessionId: string, action = 'attendance.update') =>
  (await f.auditOf(sessionId)).filter((row) => row.action === action);

describe('PUT /attendance/sessions/:id/records (batch marks, M6-D7)', () => {
  it('applies a mark, stores the authenticated user as marked_by and echoes it as applied', async () => {
    const s = await session();
    clock = at(5);
    const mine = { athleteId: s.athletes.active, status: 'present' as const, markedAt: iso(2) };
    const result = await marks(s.sessionId, s.coach, [mine]);

    expect(result).toEqual({ applied: [mine], stale: [], rejected: [] });
    const row = await f.recordOf(s.sessionId, s.athletes.active);
    expect(row).toMatchObject({ status: 'present', markedAt: at(2), markedBy: s.coach.userId });
  });

  it('reports an older mark as stale with the stored value, keeping the newer one', async () => {
    const s = await session();
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(5) },
    ]);
    const older = { athleteId: s.athletes.active, status: 'absent' as const, markedAt: iso(3) };
    const result = await marks(s.sessionId, s.coach, [older]);

    expect(result.stale).toEqual([{ ...older, current: { status: 'present', markedAt: iso(5) } }]);
    expect(result.applied).toEqual([]);
    expect(await stored(s.sessionId, s.athletes.active)).toEqual({
      status: 'present',
      markedAt: iso(5),
    });
  });

  it('changes nothing when the same batch is sent twice, and answers the same', async () => {
    const s = await session();
    clock = at(10);
    const batch = [
      { athleteId: s.athletes.active, status: 'absent' as const, markedAt: iso(4) },
      { athleteId: s.athletes.onLeave, status: 'present' as const, markedAt: iso(5) },
    ];
    const first = await marks(s.sessionId, s.coach, batch);
    const rowsBefore = await f.recordRows(s.sessionId);
    const auditBefore = await f.auditOf(s.sessionId);
    clock = at(20);
    const second = await marks(s.sessionId, s.coach, batch);

    expect(second).toEqual(first);
    expect(await f.recordRows(s.sessionId)).toEqual(rowsBefore);
    expect(await f.auditOf(s.sessionId)).toEqual(auditBefore);
  });

  it('clamps a markedAt in the future to the server time', async () => {
    const s = await session();
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(90) },
    ]);
    expect(await stored(s.sessionId, s.athletes.active)).toEqual({
      status: 'present',
      markedAt: iso(10),
    });
  });

  it('clamps a markedAt before the opening to the opening', async () => {
    const s = await session();
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: '2026-11-30T10:00:00Z' },
    ]);
    expect(await stored(s.sessionId, s.athletes.active)).toEqual({
      status: 'present',
      markedAt: OPENED.toISOString(),
    });
  });

  it('a phone clock ahead: a resend after a newer mark by someone else never overwrites it', async () => {
    const s = await session();
    const manager = await caller(['management']);
    // The phone thinks it is one hour later; its batch arrives at +5 and is clamped to +5.
    clock = at(5);
    const ahead = { athleteId: s.athletes.active, status: 'present' as const, markedAt: iso(65) };
    await marks(s.sessionId, s.coach, [ahead]);
    // Management corrects it at +10.
    clock = at(10);
    await marks(s.sessionId, manager, [
      { athleteId: s.athletes.active, status: 'absent', markedAt: iso(10) },
    ]);
    // The phone never got the first answer and resends the same batch at +30.
    clock = at(30);
    const resent = await marks(s.sessionId, s.coach, [ahead]);

    expect(resent.applied).toEqual([]);
    expect(resent.stale).toEqual([{ ...ahead, current: { status: 'absent', markedAt: iso(10) } }]);
    expect(await stored(s.sessionId, s.athletes.active)).toEqual({
      status: 'absent',
      markedAt: iso(10),
    });
  });

  it('a phone clock ahead: its own correction after its own mark is reported, never silently lost', async () => {
    const s = await session();
    clock = at(5);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(65) },
    ]);
    clock = at(6);
    const correction = {
      athleteId: s.athletes.active,
      status: 'absent' as const,
      markedAt: iso(66),
    };
    const result = await marks(s.sessionId, s.coach, [correction]);

    // Either the server holds the correction, or it says what it holds instead.
    const holds = await stored(s.sessionId, s.athletes.active);
    if (result.applied.length === 1) expect(holds.status).toBe('absent');
    else expect(result.stale).toEqual([{ ...correction, current: holds }]);
  });

  it('a phone clock behind: a tap and its correction in one batch keep the correction', async () => {
    const s = await session();
    clock = at(10);
    const result = await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: '2026-11-30T10:00:00Z' },
      { athleteId: s.athletes.active, status: 'absent', markedAt: '2026-11-30T10:00:05Z' },
    ]);
    expect(result.applied).toHaveLength(2);
    expect((await stored(s.sessionId, s.athletes.active)).status).toBe('absent');
  });

  it('a phone clock behind: a correction in a later batch is reported stale with what won, never lost silently', async () => {
    const s = await session();
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: '2026-11-30T10:00:00Z' },
    ]);
    clock = at(12);
    const correction = {
      athleteId: s.athletes.active,
      status: 'absent' as const,
      markedAt: '2026-11-30T10:00:05Z',
    };
    const result = await marks(s.sessionId, s.coach, [correction]);
    const holds = await stored(s.sessionId, s.athletes.active);
    if (result.applied.length === 1) expect(holds.status).toBe('absent');
    else expect(result.stale).toEqual([{ ...correction, current: holds }]);
  });

  it('keeps the first of two different marks with the same time (first writer wins on a tie)', async () => {
    const s = await session();
    const manager = await caller(['management']);
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(5) },
    ]);
    const tie = { athleteId: s.athletes.active, status: 'absent' as const, markedAt: iso(5) };
    const result = await marks(s.sessionId, manager, [tie]);

    expect(result.stale).toEqual([{ ...tie, current: { status: 'present', markedAt: iso(5) } }]);
    expect((await stored(s.sessionId, s.athletes.active)).status).toBe('present');
  });

  it('judges the same athlete twice in one batch by time: the later tap wins wherever it is', async () => {
    const s = await session();
    clock = at(10);
    const later = { athleteId: s.athletes.active, status: 'absent' as const, markedAt: iso(6) };
    const earlier = { athleteId: s.athletes.active, status: 'present' as const, markedAt: iso(4) };
    const result = await marks(s.sessionId, s.coach, [later, earlier]);

    expect(result.applied).toEqual([later]);
    expect(result.stale).toEqual([{ ...earlier, current: { status: 'absent', markedAt: iso(6) } }]);
    expect((await stored(s.sessionId, s.athletes.active)).status).toBe('absent');
  });

  it('clears a mark with status null, and an older tap arriving after the clear is stale', async () => {
    const s = await session();
    clock = at(10);
    await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(3) },
    ]);
    const cleared = await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: null, markedAt: iso(6) },
    ]);
    expect(cleared.applied).toHaveLength(1);
    expect(await stored(s.sessionId, s.athletes.active)).toEqual({
      status: null,
      markedAt: iso(6),
    });

    const late = { athleteId: s.athletes.active, status: 'absent' as const, markedAt: iso(5) };
    const result = await marks(s.sessionId, s.coach, [late]);
    expect(result.stale).toEqual([{ ...late, current: { status: null, markedAt: iso(6) } }]);
  });

  it('applies the first tap on an athlete on leave and audits the change from excused', async () => {
    const s = await session();
    clock = at(10);
    const result = await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.onLeave, status: 'present', markedAt: '2026-11-30T09:00:00Z' },
    ]);
    expect(result.applied).toHaveLength(1);
    expect((await stored(s.sessionId, s.athletes.onLeave)).status).toBe('present');
    const [row] = await audited(s.sessionId);
    expect(row!.changes).toMatchObject({
      athleteId: { before: s.athletes.onLeave, after: s.athletes.onLeave },
      status: { before: 'excused', after: 'present' },
    });
  });

  it('rejects marks for athletes not in the session and for removed ones, applying the others', async () => {
    const s = await session();
    const stranger = await f.createAthlete();
    const removed = await f.createAthlete();
    await addAthlete(s.sessionId, s.coach, removed);
    await removeAthlete(s.sessionId, s.coach, removed, 'Saiu do grupo antes desta data');
    clock = at(10);
    const result = await marks(s.sessionId, s.coach, [
      { athleteId: stranger, status: 'present', markedAt: iso(2) },
      { athleteId: removed, status: 'present', markedAt: iso(2) },
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(2) },
    ]);

    expect(result.rejected).toEqual([
      { athleteId: stranger, status: 'present', markedAt: iso(2), code: 'athlete_not_in_session' },
      { athleteId: removed, status: 'present', markedAt: iso(2), code: 'athlete_removed' },
    ]);
    expect(result.applied.map((entry) => entry.athleteId)).toEqual([s.athletes.active]);
    expect(await f.recordOf(s.sessionId, stranger)).toBeUndefined();
  });

  it('rejects a mark for an athlete whose person was deleted as not in the session (M6-D25)', async () => {
    const s = await session();
    await f.deletePersonOf(s.athletes.active);
    clock = at(10);
    const result = await marks(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: iso(2) },
    ]);
    expect(result.rejected.map((entry) => entry.code)).toEqual(['athlete_not_in_session']);
    expect((await stored(s.sessionId, s.athletes.active)).status).toBeNull();
  });

  describe('audit (M6-D10)', () => {
    it('does not audit a first mark but audits a later change with before and after', async () => {
      const s = await session();
      clock = at(10);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(2) },
      ]);
      expect(await audited(s.sessionId)).toEqual([]);

      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'absent', markedAt: iso(4) },
      ]);
      const rows = await audited(s.sessionId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actorUserId: s.coach.userId });
      expect(rows[0]!.changes).toMatchObject({ status: { before: 'present', after: 'absent' } });
    });

    it('does not audit a newer tap with the same status', async () => {
      const s = await session();
      clock = at(10);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(2) },
      ]);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(4) },
      ]);
      expect(await audited(s.sessionId)).toEqual([]);
      expect((await stored(s.sessionId, s.athletes.active)).markedAt).toBe(iso(4));
    });

    it('audits a clear and the status set after it', async () => {
      const s = await session();
      clock = at(10);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(2) },
      ]);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: null, markedAt: iso(3) },
      ]);
      await marks(s.sessionId, s.coach, [
        { athleteId: s.athletes.active, status: 'absent', markedAt: iso(4) },
      ]);
      const rows = await audited(s.sessionId);
      expect(rows.map((row) => row.changes)).toEqual([
        expect.objectContaining({ status: { before: 'present', after: null } }),
        expect.objectContaining({ status: { before: null, after: 'absent' } }),
      ]);
    });
  });

  describe('month gate (M6-D11, D12)', () => {
    // One open reopening per month: each test starts without any.
    afterEach(async () => {
      await db().delete(attendanceMonthReopenings);
    });

    /** A roll call on 2026-11-20, opened on that day. */
    async function novemberSession() {
      clock = new Date('2026-11-20T15:00:00Z');
      const s = await rollCall('2026-11-20');
      const body = await opened(s.assignmentId, s.coach);
      return { ...s, sessionId: body.id };
    }
    const novemberMark = (athleteId: string) => ({
      athleteId,
      status: 'present' as const,
      markedAt: '2026-11-20T15:10:00Z',
    });

    it('accepts marks until 23:59:59 of day 5 in Rio Verde', async () => {
      const s = await novemberSession();
      clock = new Date('2026-12-06T02:59:59Z');
      const result = await marks(s.sessionId, s.coach, [novemberMark(s.athletes.active)]);
      expect(result.applied).toHaveLength(1);
    });

    it('refuses the whole batch from 00:00 of day 6 with 409 naming the month, storing nothing', async () => {
      const s = await novemberSession();
      clock = new Date('2026-12-06T03:00:00Z');
      const response = await mark(s.sessionId, s.coach, [
        novemberMark(s.athletes.active),
        novemberMark('00000000-0000-4000-8000-000000000000'),
      ]);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('attendance_month_closed');
      expect(errorOf(response).message).toContain('novembro de 2026');
      expect((await stored(s.sessionId, s.athletes.active)).status).toBeNull();
    });

    it('accepts marks in a reopened month and audits first marks with the reopening id', async () => {
      const s = await novemberSession();
      const admin = await caller(['admin']);
      const reopeningId = await f.reopen('2026-11-01', admin, {
        closesAt: new Date('2026-12-12T15:00:00Z'),
      });
      clock = new Date('2026-12-08T15:00:00Z');
      const result = await marks(s.sessionId, s.coach, [novemberMark(s.athletes.active)]);

      expect(result.applied).toHaveLength(1);
      const rows = await audited(s.sessionId);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.changes).toMatchObject({
        status: { before: null, after: 'present' },
        reopeningId: { after: reopeningId },
      });
    });

    it('refuses a month whose reopening expired even though nobody closed it', async () => {
      const s = await novemberSession();
      const admin = await caller(['admin']);
      await f.reopen('2026-11-01', admin, { closesAt: new Date('2026-12-08T15:00:00Z') });
      clock = new Date('2026-12-08T15:00:01Z');
      const response = await mark(s.sessionId, s.coach, [novemberMark(s.athletes.active)]);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('attendance_month_closed');
    });

    it('refuses a month whose reopening was closed with "Fechar mês"', async () => {
      const s = await novemberSession();
      const admin = await caller(['admin']);
      await f.reopen('2026-11-01', admin, {
        closesAt: new Date('2026-12-12T15:00:00Z'),
        closedAt: new Date('2026-12-07T15:00:00Z'),
      });
      clock = new Date('2026-12-08T15:00:00Z');
      expect((await mark(s.sessionId, s.coach, [novemberMark(s.athletes.active)])).statusCode).toBe(
        409,
      );
    });

    it('ignores the reopening of another month', async () => {
      const s = await novemberSession();
      const admin = await caller(['admin']);
      await f.reopen('2026-10-01', admin, { closesAt: new Date('2026-12-12T15:00:00Z') });
      clock = new Date('2026-12-08T15:00:00Z');
      expect((await mark(s.sessionId, s.coach, [novemberMark(s.athletes.active)])).statusCode).toBe(
        409,
      );
    });

    it('refuses add and remove in a closed month', async () => {
      const s = await novemberSession();
      const extra = await f.createAthlete();
      clock = new Date('2026-12-06T03:00:00Z');
      const added = await addAthlete(s.sessionId, s.coach, extra);
      const removed = await removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Saiu');
      expect([added.statusCode, removed.statusCode]).toEqual([409, 409]);
      expect(errorOf(added).code).toBe('attendance_month_closed');
      expect(await f.recordOf(s.sessionId, extra)).toBeUndefined();
      expect((await f.recordOf(s.sessionId, s.athletes.active))?.removedAt).toBeNull();
    });
  });

  describe('denied', () => {
    it('answers 401 without a session', async () => {
      const s = await session();
      const response = await mark(s.sessionId, null, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(1) },
      ]);
      expect(response.statusCode).toBe(401);
    });

    it('answers 404 to the coach of another group and to a guardian, with nothing written', async () => {
      const s = await session();
      const otherCoach = await caller(['coach']);
      await f.createGroup(otherCoach);
      const guardian = await f.guardianOf(s.athletes.active);
      const extra = await f.createAthlete();
      const rowsBefore = await f.recordRows(s.sessionId);
      clock = at(10);
      for (const who of [otherCoach, guardian]) {
        const marked = await mark(s.sessionId, who, [
          { athleteId: s.athletes.active, status: 'present', markedAt: iso(1) },
        ]);
        const added = await addAthlete(s.sessionId, who, extra);
        const removed = await removeAthlete(s.sessionId, who, s.athletes.active, 'Saiu');
        for (const response of [marked, added, removed]) {
          expect(response.statusCode).toBe(404);
          expect(errorOf(response).code).toBe('attendance_session_not_found');
        }
      }
      expect(await f.recordRows(s.sessionId)).toEqual(rowsBefore);
      expect(await audited(s.sessionId, 'attendance.athlete_add')).toEqual([]);
    });

    it('answers 404 to an outsider even when the month is closed', async () => {
      const s = await session();
      const otherCoach = await caller(['coach']);
      clock = new Date('2027-01-06T03:00:00Z');
      const response = await mark(s.sessionId, otherCoach, [
        { athleteId: s.athletes.active, status: 'present', markedAt: iso(1) },
      ]);
      expect(response.statusCode).toBe(404);
    });

    it('answers 400 for a bad status, a markedAt without a zone and an empty batch', async () => {
      const s = await session();
      for (const records of [
        [{ athleteId: s.athletes.active, status: 'late', markedAt: iso(1) }],
        [{ athleteId: s.athletes.active, status: 'present', markedAt: '2026-12-01T12:00:00' }],
        [],
      ]) {
        const response = await f.call(
          'PUT',
          `/api/attendance/sessions/${s.sessionId}/records`,
          s.coach,
          { records },
        );
        expect(response.statusCode).toBe(400);
      }
    });
  });
});

describe('adding and removing athletes (M6-D9)', () => {
  it('adds an athlete marked present with added = true and audits it', async () => {
    const s = await session();
    const extra = await f.createAthlete();
    clock = at(10);
    const response = await addAthlete(s.sessionId, s.coach, extra);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      athleteId: extra,
      status: 'present',
      effectiveStatus: 'present',
      added: true,
      markedAt: iso(10),
      markedBy: { userId: s.coach.userId },
    });
    expect(await f.recordOf(s.sessionId, extra)).toMatchObject({ markedBy: s.coach.userId });
    const [row] = await audited(s.sessionId, 'attendance.athlete_add');
    expect(row!.changes).toMatchObject({ athleteId: { after: extra } });
  });

  it('adds an athlete on leave', async () => {
    const s = await session();
    const extra = await f.createAthlete();
    await f.setStatus(extra, 'on_leave');
    expect((await addAthlete(s.sessionId, s.coach, extra)).statusCode).toBe(201);
  });

  it('refuses an inactive athlete, one already in the session, and a deleted or unknown one', async () => {
    const s = await session();
    const inactive = await f.createAthlete();
    await f.setStatus(inactive, 'inactive');
    const gone = await f.createAthlete();
    await f.deletePersonOf(gone);

    const refusedInactive = await addAthlete(s.sessionId, s.coach, inactive);
    expect(refusedInactive.statusCode).toBe(409);
    expect(errorOf(refusedInactive).code).toBe('athlete_inactive');

    const twice = await addAthlete(s.sessionId, s.coach, s.athletes.active);
    expect(twice.statusCode).toBe(409);
    expect(errorOf(twice).code).toBe('athlete_already_in_session');

    for (const id of [gone, '00000000-0000-4000-8000-000000000000']) {
      const response = await addAthlete(s.sessionId, s.coach, id);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('athlete_not_found');
    }
    expect(await f.recordOf(s.sessionId, inactive)).toBeUndefined();
  });

  it('removes with a reason: hidden from the read, audited with the reason redacted', async () => {
    const s = await session();
    clock = at(10);
    const response = await removeAthlete(
      s.sessionId,
      s.coach,
      s.athletes.active,
      'Saiu do grupo antes desta data',
    );
    expect(response.statusCode).toBe(204);

    const body = (await read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(body.records.map((record) => record.athleteId)).not.toContain(s.athletes.active);
    expect(await f.recordOf(s.sessionId, s.athletes.active)).toMatchObject({
      removedAt: at(10),
      removedBy: s.coach.userId,
      removedReason: 'Saiu do grupo antes desta data',
    });
    const [row] = await audited(s.sessionId, 'attendance.athlete_remove');
    expect(row!.changes).toMatchObject({ reason: { redacted: true } });
    expect(JSON.stringify(row!.changes)).not.toContain('Saiu do grupo');
  });

  it('adds a removed athlete back, marked present again', async () => {
    const s = await session();
    clock = at(10);
    await removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Engano');
    clock = at(12);
    const response = await addAthlete(s.sessionId, s.coach, s.athletes.active);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ status: 'present', markedAt: iso(12) });
    expect(await f.recordOf(s.sessionId, s.athletes.active)).toMatchObject({
      removedAt: null,
      removedBy: null,
      removedReason: null,
    });
  });

  it('answers 400 without a reason and 404 athlete_not_in_session for someone not listed', async () => {
    const s = await session();
    for (const reason of [undefined, '', '   ', 'x'.repeat(201)]) {
      expect(
        (await removeAthlete(s.sessionId, s.coach, s.athletes.active, reason)).statusCode,
      ).toBe(400);
    }
    const stranger = await f.createAthlete();
    const response = await removeAthlete(s.sessionId, s.coach, stranger, 'Saiu');
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('athlete_not_in_session');
  });

  it('answers 404 athlete_not_in_session for the record of a deleted person, changing nothing (M6-D25)', async () => {
    const s = await session();
    await f.deletePersonOf(s.athletes.active);
    clock = at(10);
    const response = await removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Saiu');

    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('athlete_not_in_session');
    expect(await f.recordOf(s.sessionId, s.athletes.active)).toMatchObject({
      removedAt: null,
      removedBy: null,
      removedReason: null,
    });
    expect(await audited(s.sessionId, 'attendance.athlete_remove')).toEqual([]);
  });

  it('answers 204 and writes nothing when the athlete is already removed', async () => {
    const s = await session();
    await removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Saiu');
    const again = await removeAthlete(s.sessionId, s.coach, s.athletes.active, 'Outro motivo');
    expect(again.statusCode).toBe(204);
    expect(await audited(s.sessionId, 'attendance.athlete_remove')).toHaveLength(1);
    expect((await f.recordOf(s.sessionId, s.athletes.active))?.removedReason).toBe('Saiu');
  });
});

describe('the "Afastado" note (DEV-212)', () => {
  const noteOf = async (sessionId: string, athleteId: string) =>
    (await f.recordOf(sessionId, athleteId))?.note;

  /** An opened roll call with two athletes on leave, both excused "Afastado". */
  async function twoOnLeave() {
    clock = OPENED;
    const s = await rollCall(TODAY);
    const second = await f.createAthlete();
    await f.addMember(s.groupId, second);
    await f.setStatus(second, 'on_leave');
    const body = await opened(s.assignmentId, s.coach);
    clock = at(10);
    return { ...s, sessionId: body.id, first: s.athletes.onLeave, second };
  }

  it.each(['present', 'absent'] as const)('is cleared by a single %s mark', async (status) => {
    const s = await twoOnLeave();
    await marks(s.sessionId, s.coach, [{ athleteId: s.first, status, markedAt: iso(5) }]);

    expect(await noteOf(s.sessionId, s.first)).toBeNull();
    // The untouched record of the other athlete on leave still reads as it entered.
    expect(await f.recordOf(s.sessionId, s.second)).toMatchObject({
      status: 'excused',
      note: 'Afastado',
    });
    const records = (await read(s.assignmentId, s.coach)).json<SessionBody>().records;
    expect(records.find((r) => r.athleteId === s.first)).toMatchObject({ status, note: null });
  });

  it('is cleared for every present or absent mark of a batch', async () => {
    const s = await twoOnLeave();
    await marks(s.sessionId, s.coach, [
      { athleteId: s.first, status: 'present', markedAt: iso(5) },
      { athleteId: s.second, status: 'absent', markedAt: iso(5) },
    ]);
    expect(await noteOf(s.sessionId, s.first)).toBeNull();
    expect(await noteOf(s.sessionId, s.second)).toBeNull();
  });

  it('stays cleared when the same batch corrects a present mark back to excused', async () => {
    const s = await twoOnLeave();
    await marks(s.sessionId, s.coach, [
      { athleteId: s.first, status: 'present', markedAt: iso(4) },
      { athleteId: s.first, status: 'excused', markedAt: iso(5) },
    ]);
    expect(await noteOf(s.sessionId, s.first)).toBeNull();
  });

  it.each(['excused', null] as const)('is kept by a %s mark', async (status) => {
    const s = await twoOnLeave();
    await marks(s.sessionId, s.coach, [{ athleteId: s.first, status, markedAt: iso(5) }]);
    expect(await noteOf(s.sessionId, s.first)).toBe('Afastado');
  });

  it('is kept when a present mark is stale or rejected', async () => {
    const s = await twoOnLeave();
    await marks(s.sessionId, s.coach, [
      { athleteId: s.first, status: 'excused', markedAt: iso(5) },
    ]);
    await removeAthlete(s.sessionId, s.coach, s.second, 'Engano');
    const result = await marks(s.sessionId, s.coach, [
      { athleteId: s.first, status: 'present', markedAt: iso(3) },
      { athleteId: s.second, status: 'present', markedAt: iso(6) },
    ]);
    expect(result.stale).toHaveLength(1);
    expect(result.rejected).toHaveLength(1);
    expect(await noteOf(s.sessionId, s.first)).toBe('Afastado');
    expect(await noteOf(s.sessionId, s.second)).toBe('Afastado');
  });

  it('is cleared when a removed athlete is added back', async () => {
    const s = await twoOnLeave();
    await removeAthlete(s.sessionId, s.coach, s.first, 'Engano');
    const response = await addAthlete(s.sessionId, s.coach, s.first);

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ status: 'present', note: null });
    expect(await noteOf(s.sessionId, s.first)).toBeNull();
  });
});
