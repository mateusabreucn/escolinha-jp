import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { attendanceFixtures, type MarksResult } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { racingCommit } from '../../../test/helpers/lock-race.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  attendanceMonthReopenings,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  eventParticipations,
  events,
} from '../../db/schema/index.js';

// Event roll calls (M7-D32, D33, D36, D8; DEV-231): opening one per event day with its frozen
// list, the M6 writes on it, the guards on the event, and the locks that keep them from racing.

/** 12:00 in Rio Verde on Tue 1 December 2026. */
const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';
const GATE = 4344;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
let clock = NOW;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-events');
const { call, caller, createAthlete, setStatus, mark, addAthlete, removeAthlete } = f;

let manager: Caller;
let coach: Caller;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  gate = postgres(database.url, { max: 2, onnotice: () => undefined });
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
  await gate.unsafe(`
    create function test_gate() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock_shared(${GATE});
      return null;
    end $$;
  `);
  manager = await caller(['management']);
  coach = await caller(['coach']);
});

beforeEach(() => {
  clock = NOW;
});

afterEach(async () => {
  await gate.unsafe(`
    drop trigger if exists test_gate on attendance_sessions;
    drop trigger if exists test_gate on attendance_records;
    select pg_advisory_unlock_all();
  `);
  await db().delete(attendanceMonthReopenings);
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

// Fixtures

type NewEvent = Partial<typeof events.$inferInsert>;

/** An event of today (09:00 to 17:00 in Rio Verde) that counts for attendance. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Festival de Atletismo',
      type: 'foundation_event',
      access: 'exclusive',
      startsAt: new Date('2026-12-01T12:00:00Z'),
      endsAt: new Date('2026-12-01T20:00:00Z'),
      countsForAttendance: true,
      createdBy: manager.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

/** 30 November to 2 December. */
const THREE_DAYS: NewEvent = {
  startsAt: new Date('2026-11-30T12:00:00Z'),
  endsAt: new Date('2026-12-02T20:00:00Z'),
};

async function participate(
  eventId: string,
  athleteId: string,
  rsvp: 'pending' | 'yes' | 'no' = 'yes',
): Promise<string> {
  const [row] = await db()
    .insert(eventParticipations)
    .values({
      eventId,
      athleteId,
      origin: 'convoked',
      addedBy: manager.userId,
      rsvp,
      ...(rsvp === 'pending' ? {} : { rsvpBy: manager.userId, rsvpAt: NOW }),
    })
    .returning({ id: eventParticipations.id });
  return row!.id;
}

/** An event with one athlete who answered yes. */
async function oneAthlete(values: NewEvent = {}) {
  const eventId = await insertEvent(values);
  const athleteId = await createAthlete();
  const participationId = await participate(eventId, athleteId);
  return { eventId, athleteId, participationId };
}

const open = (eventId: string, who: Caller | null, date = TODAY) =>
  call('POST', `/api/events/${eventId}/attendance/${date}`, who);
const read = (eventId: string, who: Caller | null, date = TODAY) =>
  call('GET', `/api/events/${eventId}/attendance/${date}`, who);
const days = (eventId: string, who: Caller | null) =>
  call('GET', `/api/events/${eventId}/attendance`, who);
const patch = (eventId: string, body: object) =>
  call('PATCH', `/api/events/${eventId}`, manager, body);
const cancel = (eventId: string) =>
  call('POST', `/api/events/${eventId}/cancel`, manager, { reason: 'Chuva' });
const destroy = (eventId: string) => call('DELETE', `/api/events/${eventId}`, manager);
const removeParticipation = (eventId: string, participationId: string) =>
  call('DELETE', `/api/events/${eventId}/participations/${participationId}`, manager);

interface EventSession {
  id: string;
  eventId: string;
  date: string;
  openedBy: { userId: string };
  records: {
    athleteId: string;
    status: string | null;
    note: string | null;
    added: boolean;
    personalized: boolean;
  }[];
}

async function opened(eventId: string, who: Caller = coach, date = TODAY): Promise<EventSession> {
  const response = await open(eventId, who, date);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<EventSession>();
}

const present = (athleteId: string) => ({
  athleteId,
  status: 'present' as const,
  markedAt: clock.toISOString(),
});

function expectError(response: LightMyRequestResponse, status: number, code: string) {
  expect(response.statusCode, response.body).toBe(status);
  expect(errorOf(response).code).toBe(code);
}

/** Everything a roll call write or an event guard could change. */
async function snapshot(eventId: string) {
  const sessions = await db()
    .select()
    .from(attendanceSessions)
    .where(eq(attendanceSessions.eventId, eventId))
    .orderBy(asc(attendanceSessions.date));
  const records = await db()
    .select({ record: attendanceRecords })
    .from(attendanceRecords)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
    .where(eq(attendanceSessions.eventId, eventId))
    .orderBy(asc(attendanceRecords.sessionId), asc(attendanceRecords.athleteId));
  return {
    event: await db().select().from(events).where(eq(events.id, eventId)),
    sessions,
    records,
    participations: await db()
      .select()
      .from(eventParticipations)
      .where(eq(eventParticipations.eventId, eventId))
      .orderBy(asc(eventParticipations.athleteId)),
    audit: (await db().select({ id: auditLogs.id }).from(auditLogs)).length,
  };
}

const auditOf = (entityId: string, action: string) =>
  db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, entityId), eq(auditLogs.action, action)));

describe('POST /events/:id/attendance/:date', () => {
  it('opens for any coach, freezing the yes and pending answers of an exclusive event', async () => {
    const eventId = await insertEvent();
    const yes = await createAthlete();
    const pending = await createAthlete();
    const no = await createAthlete();
    const inactive = await createAthlete();
    const onLeave = await createAthlete();
    await participate(eventId, yes, 'yes');
    await participate(eventId, pending, 'pending');
    await participate(eventId, no, 'no');
    await participate(eventId, inactive, 'yes');
    await participate(eventId, onLeave, 'yes');
    await setStatus(inactive, 'inactive');
    await setStatus(onLeave, 'on_leave');

    const session = await opened(eventId);

    expect(session).toMatchObject({ eventId, date: TODAY, openedBy: { userId: coach.userId } });
    expect(session.records.map((r) => r.athleteId).sort()).toEqual([yes, pending, onLeave].sort());
    expect(session.records.find((r) => r.athleteId === onLeave)).toMatchObject({
      status: 'excused',
      note: 'Afastado',
      added: false,
      personalized: false,
    });
    expect(session.records.find((r) => r.athleteId === yes)).toMatchObject({ status: null });
    expect(await auditOf(session.id, 'attendance.open')).toHaveLength(1);
  });

  it('freezes only the yes answers of an open event, and keeps the list after an access change', async () => {
    const eventId = await insertEvent({ access: 'open', ...THREE_DAYS });
    const yes = await createAthlete();
    const pending = await createAthlete();
    await participate(eventId, yes, 'yes');
    await participate(eventId, pending, 'pending');

    const first = await opened(eventId, manager);
    expect(first.records.map((r) => r.athleteId)).toEqual([yes]);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);
    expect((await read(eventId, coach)).json<EventSession>().records).toHaveLength(1);
    const earlier = await opened(eventId, coach, '2026-11-30');
    expect(earlier.records.map((r) => r.athleteId).sort()).toEqual([yes, pending].sort());
  });

  it('creates no record for a participant whose person is deleted (M6-D25)', async () => {
    const { eventId, athleteId } = await oneAthlete();
    const deleted = await createAthlete();
    await participate(eventId, deleted);
    await f.deletePersonOf(deleted);

    const session = await opened(eventId);

    const stored = (await snapshot(eventId)).records.map(({ record }) => record.athleteId);
    expect(stored).toEqual([athleteId]);
    expect(session.records.map((r) => r.athleteId)).toEqual([athleteId]);
  });

  it('answers 200 with the same session when opened again', async () => {
    const { eventId } = await oneAthlete();
    const first = await opened(eventId);
    const again = await open(eventId, manager);
    expect(again.statusCode).toBe(200);
    expect(again.json<EventSession>().id).toBe(first.id);
    expect((await snapshot(eventId)).sessions).toHaveLength(1);
  });

  it('gives one session to two opens at once: 201 and 200', async () => {
    const { eventId } = await oneAthlete();
    await closeGate('attendance_sessions', 'insert');

    const first = open(eventId, coach);
    await waitForWaiters(1);
    const second = open(eventId, manager);
    await waitForWaiters(2);
    await openGate();

    const results = await Promise.all([first, second]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 201]);
    expect(new Set(results.map((r) => r.json<EventSession>().id)).size).toBe(1);
    const after = await snapshot(eventId);
    expect(after.sessions).toHaveLength(1);
    expect(after.records).toHaveLength(1);
    expect(await auditOf(after.sessions[0]!.id, 'attendance.open')).toHaveLength(1);
  });

  it.each([
    ['a date outside the event', {}, '2026-12-02', 400, 'date_outside_event'],
    ['an unchecked event', { countsForAttendance: false }, TODAY, 409, 'event_attendance_disabled'],
    ['a day still to come', THREE_DAYS, '2026-12-02', 409, 'attendance_not_open_yet'],
    [
      'a closed month',
      { startsAt: new Date('2026-10-10T12:00:00Z'), endsAt: new Date('2026-10-10T20:00:00Z') },
      '2026-10-10',
      409,
      'attendance_month_closed',
    ],
  ])('refuses %s, changing nothing', async (_, values: NewEvent, date, status, code) => {
    const { eventId } = await oneAthlete(values);
    const before = await snapshot(eventId);
    expectError(await open(eventId, coach, date), status, code);
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('refuses a cancelled event, changing nothing', async () => {
    const { eventId } = await oneAthlete();
    expect((await cancel(eventId)).statusCode).toBe(200);
    const before = await snapshot(eventId);
    expectError(await open(eventId, coach), 409, 'event_cancelled');
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('answers 401, 403 to a family that sees the event and 404 to one that does not', async () => {
    const eventId = await insertEvent();
    const athlete = await f.athleteCaller();
    await participate(eventId, athlete.athleteId);
    const guardian = await f.guardianOf(athlete.athleteId);
    const outsider = await f.athleteCaller();
    const before = await snapshot(eventId);

    for (const request of [open, read]) {
      expect((await request(eventId, null)).statusCode).toBe(401);
      expect((await request(eventId, athlete)).statusCode).toBe(403);
      expect((await request(eventId, guardian)).statusCode).toBe(403);
      expectError(await request(eventId, outsider), 404, 'event_not_found');
      expectError(await request(UNKNOWN, coach), 404, 'event_not_found');
    }
    expect((await days(eventId, athlete)).statusCode).toBe(403);
    expectError(await days(eventId, outsider), 404, 'event_not_found');
    expect(await snapshot(eventId)).toEqual(before);
  });
});

describe('reading', () => {
  it('lists every event day with its session summary or none', async () => {
    const { eventId, athleteId } = await oneAthlete(THREE_DAYS);
    const second = await createAthlete();
    await participate(eventId, second);
    const session = await opened(eventId);
    await mark(session.id, coach, [present(athleteId)]);

    const response = await days(eventId, coach);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      days: [
        { date: '2026-11-30', session: null },
        { date: TODAY, session: { id: session.id, marked: 1, expected: 2 } },
        { date: '2026-12-02', session: null },
      ],
    });
  });

  it('answers 404 attendance_not_open for a day without a session', async () => {
    const { eventId } = await oneAthlete();
    expectError(await read(eventId, coach), 404, 'attendance_not_open');
  });

  it('keeps reading the marks of an unchecked or cancelled event', async () => {
    const { eventId } = await oneAthlete();
    const session = await opened(eventId);
    await patch(eventId, { countsForAttendance: false });
    expect((await read(eventId, coach)).json<EventSession>().id).toBe(session.id);
    await cancel(eventId);
    expect((await read(eventId, coach)).statusCode).toBe(200);
  });
});

describe('the M6 writes on an event session', () => {
  it('marks, adds, removes and audits for management and any coach', async () => {
    const { eventId, athleteId } = await oneAthlete({ access: 'open' });
    const session = await opened(eventId);
    const other = await caller(['coach']);
    const extra = await createAthlete();

    const marked = await mark(session.id, other, [present(athleteId)]);
    expect(marked.statusCode).toBe(200);
    expect(marked.json<MarksResult>().applied).toHaveLength(1);
    const added = await addAthlete(session.id, manager, extra);
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ athleteId: extra, status: 'present', added: true });
    expect((await removeAthlete(session.id, coach, extra, 'Engano')).statusCode).toBe(204);

    expect(await auditOf(session.id, 'attendance.athlete_add')).toHaveLength(1);
    expect(await auditOf(session.id, 'attendance.athlete_remove')).toHaveLength(1);
    // An open event takes no participation from the roll call (M6-D9 unchanged).
    expect((await snapshot(eventId)).participations).toHaveLength(1);
  });

  it('adds the participation too on an exclusive event, audited', async () => {
    const { eventId } = await oneAthlete();
    const session = await opened(eventId);
    const extra = await createAthlete();

    expect((await addAthlete(session.id, coach, extra)).statusCode).toBe(201);

    const [participation] = await db()
      .select()
      .from(eventParticipations)
      .where(
        and(eq(eventParticipations.eventId, eventId), eq(eventParticipations.athleteId, extra)),
      );
    expect(participation).toMatchObject({
      origin: 'convoked',
      rsvp: 'yes',
      rsvpBy: coach.userId,
      addedBy: coach.userId,
    });
    const [audit] = await auditOf(eventId, 'event.convoke');
    expect(audit?.changes).toMatchObject({ athleteIds: { after: [extra] } });
  });

  it('keeps the participation an athlete already has, whatever the answer', async () => {
    const { eventId } = await oneAthlete();
    const declined = await createAthlete();
    await participate(eventId, declined, 'no');
    const session = await opened(eventId);
    const before = (await snapshot(eventId)).participations;

    expect((await addAthlete(session.id, coach, declined)).statusCode).toBe(201);

    expect((await snapshot(eventId)).participations).toEqual(before);
    expect(await auditOf(eventId, 'event.convoke')).toHaveLength(0);
  });

  it('answers 404 to anyone who is not event staff, changing nothing', async () => {
    const { eventId, athleteId } = await oneAthlete();
    const session = await opened(eventId);
    const family = await f.athleteCaller();
    await participate(eventId, family.athleteId);
    const extra = await createAthlete();
    const before = await snapshot(eventId);

    for (const response of [
      await mark(session.id, family, [present(athleteId)]),
      await addAthlete(session.id, family, extra),
      await removeAthlete(session.id, family, athleteId, 'Engano'),
    ]) {
      expectError(response, 404, 'attendance_session_not_found');
    }
    expect(await snapshot(eventId)).toEqual(before);
  });

  it.each([
    [
      'event_attendance_disabled',
      (eventId: string) => patch(eventId, { countsForAttendance: false }),
    ],
    ['event_cancelled', cancel],
  ])('refuses mark, add and open with %s, changing nothing', async (code, change) => {
    const { eventId, athleteId } = await oneAthlete();
    const session = await opened(eventId);
    const extra = await createAthlete();
    expect((await change(eventId)).statusCode).toBe(200);
    const before = await snapshot(eventId);

    expectError(await mark(session.id, coach, [present(athleteId)]), 409, code);
    expectError(await addAthlete(session.id, coach, extra), 409, code);
    expectError(await open(eventId, coach), 409, code);
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('refuses to remove an athlete from the roll call of a cancelled event, changing nothing', async () => {
    const { eventId, athleteId } = await oneAthlete();
    const session = await opened(eventId);
    expect((await cancel(eventId)).statusCode).toBe(200);
    const before = await snapshot(eventId);

    expectError(
      await removeAthlete(session.id, coach, athleteId, 'Engano'),
      409,
      'event_cancelled',
    );
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('keeps refusing a cancelled event that also stopped counting, with event_cancelled', async () => {
    const { eventId, athleteId } = await oneAthlete();
    const session = await opened(eventId);
    expect((await patch(eventId, { countsForAttendance: false })).statusCode).toBe(200);
    expect((await cancel(eventId)).statusCode).toBe(200);
    const before = await snapshot(eventId);

    expectError(
      await removeAthlete(session.id, coach, athleteId, 'Engano'),
      409,
      'event_cancelled',
    );
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('refuses writes once the month closes, and takes them again while reopened', async () => {
    const { eventId, athleteId } = await oneAthlete();
    const session = await opened(eventId);
    clock = new Date('2027-01-06T15:00:00Z');
    const before = await snapshot(eventId);
    expectError(
      await mark(session.id, coach, [present(athleteId)]),
      409,
      'attendance_month_closed',
    );
    expectError(
      await addAthlete(session.id, coach, await createAthlete()),
      409,
      'attendance_month_closed',
    );
    expect(await snapshot(eventId)).toEqual(before);

    await f.reopen('2026-12-01', manager, { closesAt: new Date('2027-01-10T15:00:00Z') });
    expect((await mark(session.id, coach, [present(athleteId)])).statusCode).toBe(200);
  });
});

describe('removing an athlete from the roll call of an event that does not count (DEV-251)', () => {
  /** An event whose roll call has one athlete, then stops counting for attendance. */
  async function uncheckedWithRollCall() {
    const { eventId, athleteId, participationId } = await oneAthlete();
    const session = await opened(eventId);
    expect((await patch(eventId, { countsForAttendance: false })).statusCode).toBe(200);
    return { eventId, athleteId, participationId, session };
  }

  it('lets staff remove the athlete, audited, and then the participation can be removed', async () => {
    const { eventId, athleteId, participationId, session } = await uncheckedWithRollCall();
    expectError(
      await removeParticipation(eventId, participationId),
      409,
      'participation_has_records',
    );

    const removal = await removeAthlete(session.id, coach, athleteId, 'Engano');

    expect(removal.statusCode, removal.body).toBe(204);
    const { record } = (await snapshot(eventId)).records[0]!;
    expect(record).toMatchObject({ athleteId, removedBy: coach.userId });
    expect(record.removedAt).not.toBeNull();
    expect(await auditOf(session.id, 'attendance.athlete_remove')).toHaveLength(1);

    const participation = await removeParticipation(eventId, participationId);
    expect(participation.statusCode, participation.body).toBe(204);
    expect((await snapshot(eventId)).participations).toHaveLength(0);
  });

  it('still refuses to mark and to add, changing nothing', async () => {
    const { athleteId, eventId, session } = await uncheckedWithRollCall();
    const extra = await createAthlete();
    const before = await snapshot(eventId);

    expectError(
      await mark(session.id, coach, [present(athleteId)]),
      409,
      'event_attendance_disabled',
    );
    expectError(await addAthlete(session.id, coach, extra), 409, 'event_attendance_disabled');
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('answers 404 to anyone who is not event staff, changing nothing', async () => {
    const { athleteId, eventId, session } = await uncheckedWithRollCall();
    const family = await f.athleteCaller();
    await participate(eventId, family.athleteId);
    const before = await snapshot(eventId);

    expectError(
      await removeAthlete(session.id, family, athleteId, 'Engano'),
      404,
      'attendance_session_not_found',
    );
    expect((await removeAthlete(session.id, null, athleteId, 'Engano')).statusCode).toBe(401);
    expect(await snapshot(eventId)).toEqual(before);
  });
});

describe('guards on the event (M7-D8, D32, D36)', () => {
  it('never deletes an event with a session, participations or not', async () => {
    const eventId = await insertEvent();
    await opened(eventId);
    const before = await snapshot(eventId);
    expectError(await destroy(eventId), 409, 'event_has_attendance');
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('refuses a date change that leaves a session day outside the event', async () => {
    const { eventId } = await oneAthlete(THREE_DAYS);
    await opened(eventId);
    const before = await snapshot(eventId);
    expectError(
      await patch(eventId, { endsAt: '2026-11-30T20:00:00Z' }),
      409,
      'event_has_attendance',
    );
    expect(await snapshot(eventId)).toEqual(before);
    // Shrinking around the session day is fine.
    expect((await patch(eventId, { startsAt: '2026-12-01T12:00:00Z' })).statusCode).toBe(200);
  });

  it('refuses cancel and the checkbox while a session day is in a closed month', async () => {
    // A session of November on an event still running when November closes (6 December).
    const { eventId } = await oneAthlete({
      startsAt: new Date('2026-11-30T12:00:00Z'),
      endsAt: new Date('2026-12-08T20:00:00Z'),
    });
    await opened(eventId, coach, '2026-11-30');
    clock = new Date('2026-12-07T15:00:00Z');
    const before = await snapshot(eventId);

    expectError(await cancel(eventId), 409, 'attendance_month_closed');
    expectError(
      await patch(eventId, { countsForAttendance: false }),
      409,
      'attendance_month_closed',
    );
    expect(await snapshot(eventId)).toEqual(before);
    // An edit that touches neither is still taken.
    expect((await patch(eventId, { title: 'Festival' })).statusCode).toBe(200);

    await f.reopen('2026-11-01', manager, { closesAt: new Date('2026-12-10T15:00:00Z') });
    expect((await patch(eventId, { countsForAttendance: false })).statusCode).toBe(200);
    expect((await cancel(eventId)).statusCode).toBe(200);
  });

  it('cancels an event of a closed month that never had a roll call', async () => {
    const { eventId } = await oneAthlete({
      startsAt: new Date('2026-10-10T12:00:00Z'),
      endsAt: new Date('2026-10-10T20:00:00Z'),
    });
    expect((await cancel(eventId)).statusCode).toBe(200);
  });
});

// Concurrency. A test-only trigger makes one transaction wait, at a chosen statement, on an
// advisory lock the test holds; the other request then starts and the row locks must hold it.

async function closeGate(table: string, event: 'insert' | 'update') {
  await gate.unsafe(
    `create trigger test_gate before ${event} on ${table}
     for each statement execute function test_gate()`,
  );
  await gate`select pg_advisory_lock(${GATE})`;
}

async function openGate() {
  await gate`select pg_advisory_unlock(${GATE})`;
}

async function waitForWaiters(count: number) {
  await vi.waitFor(
    async () => {
      const [row] = await gate<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
      `;
      expect(row?.n).toBe(count);
    },
    { timeout: 5000, interval: 20 },
  );
}

/** Holds `first` at its write, starts `second`, which must wait for it, then lets both finish. */
async function inTurn(
  table: string,
  event: 'insert' | 'update',
  first: () => Promise<LightMyRequestResponse>,
  second: () => Promise<LightMyRequestResponse>,
) {
  await closeGate(table, event);
  const one = first();
  await waitForWaiters(1);
  const two = second();
  await waitForWaiters(2);
  await openGate();
  return Promise.all([one, two]);
}

describe('concurrency', () => {
  it('makes a delete wait for an open in progress, then refuse it', async () => {
    const eventId = await insertEvent();
    const [first, second] = await inTurn(
      'attendance_sessions',
      'insert',
      () => open(eventId, coach),
      () => destroy(eventId),
    );
    expect(first.statusCode).toBe(201);
    expectError(second, 409, 'event_has_attendance');
  });

  it('makes a date change wait for an open in progress, then refuse it', async () => {
    const { eventId } = await oneAthlete();
    const [first, second] = await inTurn(
      'attendance_sessions',
      'insert',
      () => open(eventId, coach),
      () =>
        patch(eventId, {
          startsAt: '2026-12-02T12:00:00Z',
          endsAt: '2026-12-02T20:00:00Z',
        }),
    );
    expect(first.statusCode).toBe(201);
    expectError(second, 409, 'event_has_attendance');
  });

  it('makes a participation removal wait for the open that lists the athlete', async () => {
    const s = await oneAthlete();
    const [first, second] = await inTurn(
      'attendance_records',
      'insert',
      () => open(s.eventId, coach),
      () => removeParticipation(s.eventId, s.participationId),
    );
    expect(first.statusCode).toBe(201);
    expectError(second, 409, 'participation_has_records');
  });

  it('makes a participation removal wait for an add of the same athlete', async () => {
    const s = await oneAthlete({ access: 'open' });
    const session = await opened(s.eventId);
    const extra = await createAthlete();
    const participationId = await participate(s.eventId, extra, 'pending');
    const [first, second] = await inTurn(
      'attendance_records',
      'insert',
      () => addAthlete(session.id, coach, extra),
      () => removeParticipation(s.eventId, participationId),
    );
    expect(first.statusCode).toBe(201);
    expectError(second, 409, 'participation_has_records');
  });

  it('makes a cancel wait for a mark in progress', async () => {
    const s = await oneAthlete();
    const session = await opened(s.eventId);
    const [first, second] = await inTurn(
      'attendance_records',
      'update',
      () => mark(session.id, coach, [present(s.athleteId)]),
      () => cancel(s.eventId),
    );
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
  });

  it.each([
    ['event_cancelled', 'cancelled_at = now(), cancelled_by = created_by, cancel_reason = $2'],
    ['event_attendance_disabled', 'counts_for_attendance = (length($2) = 0)'],
  ])('makes a mark and an open wait for the change, then answer %s', async (code, change) => {
    const s = await oneAthlete(THREE_DAYS);
    const session = await opened(s.eventId);
    const apply = (sql: postgres.ReservedSql) =>
      sql.unsafe(`update events set ${change} where id = $1`, [s.eventId, 'Chuva']);

    expectError(
      await racingCommit(gate, apply, () => mark(session.id, coach, [present(s.athleteId)])),
      409,
      code,
    );
    expectError(
      await racingCommit(gate, apply, () => open(s.eventId, coach, '2026-11-30')),
      409,
      code,
    );
    const after = await snapshot(s.eventId);
    expect(after.sessions).toHaveLength(1);
    expect(after.records[0]?.record.status).toBeNull();
  });

  it('makes a cancel wait for "Fechar mês", then refuse it', async () => {
    const { eventId } = await oneAthlete();
    await opened(eventId);
    clock = new Date('2027-01-07T15:00:00Z');
    const reopeningId = await f.reopen('2026-12-01', manager, {
      closesAt: new Date('2027-01-10T15:00:00Z'),
    });
    const response = await racingCommit(
      gate,
      (sql) =>
        sql`update attendance_month_reopenings set closed_at = now(), closed_by = reopened_by
            where id = ${reopeningId}`,
      () => cancel(eventId),
    );
    expectError(response, 409, 'attendance_month_closed');
  });
});
