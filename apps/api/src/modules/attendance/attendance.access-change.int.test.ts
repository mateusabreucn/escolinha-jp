import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attendanceFixtures } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  eventParticipations,
  events,
} from '../../db/schema/index.js';

// DEV-250 (M7 review, finding 1): an open event takes no participation from its roll calls (M6-D9),
// so turning it exclusive (M7-D4) must give one to every athlete with a live record, or a family
// would see the title of an event whose participation list lacks their athlete (M7-D33).

/** 12:00 in Rio Verde on Tue 1 December 2026. */
const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const YESTERDAY = '2026-11-30';
const MONTH = '2026-12';
const NOVEMBER = '2026-11';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let clock = NOW;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-access');
const { call, caller, createAthlete, addAthlete, removeAthlete } = f;

let manager: Caller;
let coach: Caller;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
  manager = await caller(['management']);
  coach = await caller(['coach']);
});

beforeEach(() => {
  clock = NOW;
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

/** 30 November to 2 December, open, counting for attendance. */
async function insertEvent(values: Partial<typeof events.$inferInsert> = {}): Promise<string> {
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Festival de Atletismo',
      type: 'foundation_event',
      access: 'open',
      startsAt: new Date('2026-11-30T12:00:00Z'),
      endsAt: new Date('2026-12-02T20:00:00Z'),
      countsForAttendance: true,
      createdBy: manager.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

async function participate(
  eventId: string,
  athleteId: string,
  rsvp: 'pending' | 'yes' | 'no',
): Promise<void> {
  await db()
    .insert(eventParticipations)
    .values({
      eventId,
      athleteId,
      origin: 'convoked',
      addedBy: manager.userId,
      rsvp,
      ...(rsvp === 'pending' ? {} : { rsvpBy: manager.userId, rsvpAt: NOW }),
    });
}

async function openDay(eventId: string, date = TODAY): Promise<string> {
  const response = await call('POST', `/api/events/${eventId}/attendance/${date}`, coach);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ id: string }>().id;
}

async function addTo(sessionId: string, athleteId: string): Promise<void> {
  const response = await addAthlete(sessionId, coach, athleteId);
  expect(response.statusCode, response.body).toBe(201);
}

const patch = (eventId: string, body: object, who: Caller = manager) =>
  call('PATCH', `/api/events/${eventId}`, who, body);

const participationsOf = (eventId: string) =>
  db()
    .select()
    .from(eventParticipations)
    .where(eq(eventParticipations.eventId, eventId))
    .orderBy(asc(eventParticipations.athleteId));

const convokeAudits = (eventId: string) =>
  db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, eventId), eq(auditLogs.action, 'event.convoke')));

const idsOf = (rows: { athleteId: string }[]) => rows.map((row) => row.athleteId).sort();

describe('PATCH /events/:id from open to exclusive', () => {
  it('gives a participation to every athlete with a live record in any roll call of the event', async () => {
    const eventId = await insertEvent();
    const first = await createAthlete();
    const second = await createAthlete();
    await openDay(eventId, YESTERDAY).then((id) => addTo(id, first));
    const today = await openDay(eventId, TODAY);
    await addTo(today, second);
    expect(await participationsOf(eventId)).toHaveLength(0);

    const response = await patch(eventId, { access: 'exclusive' });

    expect(response.statusCode, response.body).toBe(200);
    const rows = await participationsOf(eventId);
    expect(idsOf(rows)).toEqual([first, second].sort());
    for (const row of rows) {
      expect(row).toMatchObject({
        origin: 'convoked',
        rsvp: 'yes',
        rsvpBy: manager.userId,
        addedBy: manager.userId,
      });
      expect(row.rsvpAt).toEqual(NOW);
    }
  });

  it('audits one event.convoke with counts and ids only', async () => {
    const eventId = await insertEvent();
    const athlete = await createAthlete();
    await openDay(eventId).then((id) => addTo(id, athlete));

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    const audits = await convokeAudits(eventId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: manager.userId });
    expect(audits[0]?.changes).toEqual({
      groupIds: { before: null, after: [] },
      addedCount: { before: null, after: 1 },
      skippedCount: { before: null, after: 0 },
      athleteIds: { before: null, after: [athlete] },
    });
  });

  it('leaves alone an athlete who already has a participation, whatever the answer', async () => {
    const eventId = await insertEvent();
    const declined = await createAthlete();
    const pending = await createAthlete();
    await participate(eventId, declined, 'no');
    await participate(eventId, pending, 'pending');
    const session = await openDay(eventId);
    await addTo(session, declined);
    await addTo(session, pending);
    const before = await participationsOf(eventId);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect(await participationsOf(eventId)).toEqual(before);
    expect(await convokeAudits(eventId)).toHaveLength(0);
  });

  it('creates nothing for a removed record', async () => {
    const eventId = await insertEvent();
    const removed = await createAthlete();
    const kept = await createAthlete();
    const session = await openDay(eventId);
    await addTo(session, removed);
    await addTo(session, kept);
    expect((await removeAthlete(session, coach, removed, 'Engano')).statusCode).toBe(204);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect(idsOf(await participationsOf(eventId))).toEqual([kept]);
  });

  it('creates nothing for an athlete whose person was deleted', async () => {
    const eventId = await insertEvent();
    const gone = await createAthlete();
    const kept = await createAthlete();
    const session = await openDay(eventId);
    await addTo(session, gone);
    await addTo(session, kept);
    await f.deletePersonOf(gone);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect(idsOf(await participationsOf(eventId))).toEqual([kept]);
    const [audit] = await convokeAudits(eventId);
    expect(audit?.changes).toMatchObject({
      addedCount: { after: 1 },
      athleteIds: { after: [kept] },
    });
  });

  it('creates nothing for an athlete without any record, nor for another event', async () => {
    const eventId = await insertEvent();
    const otherEvent = await insertEvent();
    const bystander = await createAthlete();
    const elsewhere = await createAthlete();
    await openDay(otherEvent).then((id) => addTo(id, elsewhere));
    await openDay(eventId);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect(await participationsOf(eventId)).toHaveLength(0);
    expect(await participationsOf(otherEvent)).toHaveLength(0);
    expect(bystander).not.toBe(elsewhere);
    expect(await convokeAudits(eventId)).toHaveLength(0);
  });

  it('is idempotent: a second edit, with the same access or not, creates nothing more', async () => {
    const eventId = await insertEvent();
    const athlete = await createAthlete();
    await openDay(eventId).then((id) => addTo(id, athlete));
    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);
    const after = await participationsOf(eventId);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);
    expect((await patch(eventId, { title: 'Festival de Verão' })).statusCode).toBe(200);

    expect(await participationsOf(eventId)).toEqual(after);
    expect(await convokeAudits(eventId)).toHaveLength(1);
  });

  it('creates nothing while the access stays open, and nothing going back to open', async () => {
    const eventId = await insertEvent();
    const athlete = await createAthlete();
    const session = await openDay(eventId);
    await addTo(session, athlete);

    expect((await patch(eventId, { access: 'open' })).statusCode).toBe(200);
    expect((await patch(eventId, { title: 'Festival de Verão' })).statusCode).toBe(200);
    expect(await participationsOf(eventId)).toHaveLength(0);

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);
    expect(await participationsOf(eventId)).toHaveLength(1);

    // Back to open: the participation stays, and a later add on the open event adds none.
    expect((await patch(eventId, { access: 'open' })).statusCode).toBe(200);
    const late = await createAthlete();
    await addTo(session, late);
    expect(idsOf(await participationsOf(eventId))).toEqual([athlete]);
    expect(await convokeAudits(eventId)).toHaveLength(1);
  });

  it('changes nothing when the edit is refused', async () => {
    const eventId = await insertEvent();
    const athlete = await createAthlete();
    await openDay(eventId).then((id) => addTo(id, athlete));
    const family = await f.athleteCaller();

    for (const who of [coach, family]) {
      const response = await patch(eventId, { access: 'exclusive' }, who);
      expect([403, 404]).toContain(response.statusCode);
    }
    const invalid = await patch(eventId, { access: 'exclusive', endsAt: '2026-11-29T12:00:00Z' });
    expect(invalid.statusCode).toBe(400);

    expect(await participationsOf(eventId)).toHaveLength(0);
    const [event] = await db().select().from(events).where(eq(events.id, eventId));
    expect(event?.access).toBe('open');
    expect(await convokeAudits(eventId)).toHaveLength(0);
  });

  it('keeps the records and sessions as they were', async () => {
    const eventId = await insertEvent();
    const athlete = await createAthlete();
    await openDay(eventId).then((id) => addTo(id, athlete));
    const read = async () => ({
      sessions: await db()
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.eventId, eventId)),
      records: await db().select().from(attendanceRecords),
    });
    const before = await read();

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect(await read()).toEqual(before);
  });
});

describe('what a family sees once the event is exclusive', () => {
  it('shows the event, in the athlete month and by itself, only to the family of a participant', async () => {
    const eventId = await insertEvent({
      startsAt: new Date('2026-12-01T12:00:00Z'),
      endsAt: new Date('2026-12-01T20:00:00Z'),
    });
    const member = await f.athleteCaller();
    const stranger = await f.athleteCaller();
    await openDay(eventId).then((id) => addTo(id, member.athleteId));

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    const month = await call(
      'GET',
      `/api/athletes/${member.athleteId}/attendance?month=${MONTH}`,
      member,
    );
    expect(month.statusCode, month.body).toBe(200);
    expect(
      month.json<{ days: { sessions: { event: unknown }[] }[] }>().days[0]?.sessions[0]?.event,
    ).toEqual({
      id: eventId,
      title: 'Festival de Atletismo',
      type: 'foundation_event',
    });
    // The participation exists, so the event is readable by the family that sees its title.
    expect((await call('GET', `/api/events/${eventId}`, member)).statusCode).toBe(200);

    // Another family gets neither the event nor the athlete's month.
    const hidden = await call('GET', `/api/events/${eventId}`, stranger);
    expect(hidden.statusCode).toBe(404);
    expect(errorOf(hidden).code).toBe('event_not_found');
    const foreign = await call(
      'GET',
      `/api/athletes/${member.athleteId}/attendance?month=${MONTH}`,
      stranger,
    );
    expect([403, 404]).toContain(foreign.statusCode);
    expect(foreign.body).not.toContain('Festival de Atletismo');
  });

  it('lists no event data to the family of an athlete who is in no roll call of it', async () => {
    const eventId = await insertEvent();
    const inRollCall = await createAthlete();
    const outside = await f.athleteCaller();
    await openDay(eventId).then((id) => addTo(id, inRollCall));

    expect((await patch(eventId, { access: 'exclusive' })).statusCode).toBe(200);

    expect((await call('GET', `/api/events/${eventId}`, outside)).statusCode).toBe(404);
    const month = await call(
      'GET',
      `/api/athletes/${outside.athleteId}/attendance?month=${NOVEMBER}`,
      outside,
    );
    expect(month.statusCode).toBe(200);
    expect(month.body).not.toContain('Festival de Atletismo');
    expect(idsOf(await participationsOf(eventId))).toEqual([inRollCall]);
  });
});
