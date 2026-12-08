import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  attendanceRecords,
  athleteDocuments,
  attendanceSessions,
  auditLogs,
  categories,
  competitionResults,
  disciplines,
  documentTypes,
  eventParticipations,
  events,
  files,
  groupMembers,
  modalities,
  participationDisciplines,
  people,
  travelAuthorizations,
} from '../../db/schema/index.js';

// Participations (M7 spec §5, M7-D5, D6, D7, D9; DEV-226): convocation, join, RSVP, the
// participant list, disciplines and removal, the event row lock on each, and the caller's own
// athletes on the staff views of an event.

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'participations');
const { call, caller } = f;

let u14: string;
let u16: string;
let modalityId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    now: () => NOW,
  });
  gate = postgres(database.url, { max: 2, onnotice: () => undefined });
  // The fixture athletes are born in 2012: 14 in 2026 (Sub-16), 13 in 2025 (Sub-14).
  const [a, b] = await db()
    .insert(categories)
    .values([
      { code: 'u14', name: 'Sub-14', ageMin: 12, ageMax: 13, position: 2 },
      { code: 'u16', name: 'Sub-16', ageMin: 14, ageMax: 15, position: 3 },
    ])
    .returning({ id: categories.id });
  u14 = a!.id;
  u16 = b!.id;
  const [modality] = await db()
    .insert(modalities)
    .values({ name: 'Velocidade' })
    .returning({ id: modalities.id });
  modalityId = modality!.id;
});

afterAll(async () => {
  await app.close();
  await gate.end({ timeout: 2 });
  await connection.close();
  await database.stop();
});

type NewEvent = Partial<typeof events.$inferInsert>;

/** An event stored directly, as management would have created it: Sat 12 Dec, not started. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const creator = await caller(['management']);
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Copa Rio Verde',
      type: 'external_competition',
      access: 'exclusive',
      startsAt: new Date('2026-12-12T11:00:00Z'),
      endsAt: new Date('2026-12-12T20:00:00Z'),
      createdBy: creator.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

/** Started on Mon 7 Dec, ends on Thu 10 Dec. */
const STARTED: NewEvent = {
  startsAt: new Date('2026-12-07T11:00:00Z'),
  endsAt: new Date('2026-12-10T20:00:00Z'),
};

async function participate(eventId: string, athleteId: string, extra: object = {}) {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId, ...extra })
    .returning({ id: eventParticipations.id });
  return row!.id;
}

/** `count` fixtures made one after the other: the fixture counters are not safe in parallel. */
async function inOrder<T>(count: number, make: () => Promise<T>): Promise<T[]> {
  const made: T[] = [];
  for (let index = 0; index < count; index += 1) made.push(await make());
  return made;
}

async function setStatus(athleteId: string, status: 'active' | 'on_leave' | 'inactive') {
  await db().update(athletes).set({ status }).where(eq(athletes.id, athleteId));
}

async function setBirthDate(athleteId: string, birthDate: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ birthDate }).where(eq(people.id, row!.personId));
}

async function discipline(values: Partial<typeof disciplines.$inferInsert> = {}): Promise<string> {
  const [row] = await db()
    .insert(disciplines)
    .values({
      modalityId,
      name: `Prova ${randomUUID().slice(0, 8)}`,
      measurement: 'time',
      better: 'lower',
      ...values,
    })
    .returning({ id: disciplines.id });
  return row!.id;
}

async function participationsOf(eventId: string) {
  return db()
    .select()
    .from(eventParticipations)
    .where(eq(eventParticipations.eventId, eventId))
    .orderBy(asc(eventParticipations.athleteId));
}

async function participationRow(id: string) {
  const [row] = await db().select().from(eventParticipations).where(eq(eventParticipations.id, id));
  return row;
}

async function auditFor(entityId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.entityId, entityId))
    .orderBy(asc(auditLogs.id));
}

/** Everything a refused participation write could have changed about one event. */
async function snapshot(eventId: string) {
  const rows = await participationsOf(eventId);
  const ids = rows.map((row) => row.id);
  return {
    event: (await db().select().from(events).where(eq(events.id, eventId)))[0],
    participations: rows,
    disciplines:
      ids.length === 0
        ? []
        : await db()
            .select()
            .from(participationDisciplines)
            .where(inArray(participationDisciplines.participationId, ids))
            .orderBy(asc(participationDisciplines.disciplineId)),
    audit: await auditFor(eventId),
    participationAudit:
      ids.length === 0
        ? []
        : await db().select().from(auditLogs).where(inArray(auditLogs.entityId, ids)),
  };
}

const convoke = (eventId: string, who: Caller | null, body: object) =>
  call('POST', `/api/events/${eventId}/convocations`, who, body);
const join = (eventId: string, who: Caller | null, athleteId: string) =>
  call('POST', `/api/events/${eventId}/join`, who, { athleteId });
const answer = (participationId: string, who: Caller | null, rsvp: string) =>
  call('PUT', `/api/participations/${participationId}/rsvp`, who, { rsvp });
const setDisciplines = (participationId: string, who: Caller | null, disciplineIds: string[]) =>
  call('PUT', `/api/participations/${participationId}/disciplines`, who, { disciplineIds });
const remove = (eventId: string, participationId: string, who: Caller | null) =>
  call('DELETE', `/api/events/${eventId}/participations/${participationId}`, who);
const list = (eventId: string, who: Caller | null) =>
  call('GET', `/api/events/${eventId}/participations`, who);

/** Waits until exactly one backend of the test database waits for a lock. */
async function untilOneWaitsForALock() {
  await vi.waitFor(
    async () => {
      const [row] = await gate<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
      `;
      expect(row?.n).toBe(1);
    },
    { timeout: 5000, interval: 20 },
  );
}

/**
 * Runs `request` while another transaction has run `change` on the event and not committed yet,
 * then commits it. The request must wait for the row and see the change.
 */
async function racingCommit(
  change: (sql: postgres.ReservedSql) => Promise<unknown>,
  request: () => Promise<LightMyRequestResponse>,
): Promise<LightMyRequestResponse> {
  const other = await gate.reserve();
  try {
    await other`begin`;
    await change(other);
    const pending = request();
    await untilOneWaitsForALock();
    await other`commit`;
    return await pending;
  } finally {
    other.release();
  }
}

const cancelIn = (eventId: string, userId: string) => (sql: postgres.ReservedSql) => sql`
  update events set cancelled_at = now(), cancelled_by = ${userId}, cancel_reason = 'Chuva'
  where id = ${eventId}
`;

describe('POST /events/:id/convocations', () => {
  it('convokes a group snapshot and athletes, skipping the inactive and the already participating, audited', async () => {
    const coach = await caller(['coach']);
    const groupId = await f.createGroup(coach);
    const member = await f.createAthlete();
    const onLeave = await f.createAthlete();
    const inactive = await f.createAthlete();
    const left = await f.createAthlete();
    const future = await f.createAthlete();
    const direct = await f.createAthlete();
    const already = await f.createAthlete();
    await f.addMember(groupId, member);
    await f.addMember(groupId, onLeave);
    await f.addMember(groupId, inactive);
    await f.addMember(groupId, already);
    await db()
      .insert(groupMembers)
      .values([
        { groupId, athleteId: left, joinedAt: '2026-10-01', leftAt: '2026-12-01' },
        { groupId, athleteId: future, joinedAt: '2026-12-20' },
      ]);
    await setStatus(onLeave, 'on_leave');
    await setStatus(inactive, 'inactive');
    const eventId = await insertEvent();
    const existing = await participate(eventId, already);

    const response = await convoke(eventId, coach, { groupIds: [groupId], athleteIds: [direct] });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      added: { athleteId: string; participationId: string; name: string }[];
      skipped: { athleteId: string; name: string; reason: string }[];
    }>();
    expect(body.added.map((row) => row.athleteId).sort()).toEqual([member, onLeave, direct].sort());
    expect(body.skipped).toEqual(
      expect.arrayContaining([
        { athleteId: inactive, name: expect.any(String) as string, reason: 'athlete_inactive' },
        { athleteId: already, name: expect.any(String) as string, reason: 'already_participating' },
      ]),
    );
    expect(body.skipped).toHaveLength(2);

    const rows = await participationsOf(eventId);
    expect(rows.map((row) => row.athleteId).sort()).toEqual(
      [member, onLeave, direct, already].sort(),
    );
    const added = rows.filter((row) => row.id !== existing);
    for (const row of added) {
      expect(row).toMatchObject({
        origin: 'convoked',
        rsvp: 'pending',
        rsvpBy: null,
        addedBy: coach.userId,
      });
      expect(body.added).toContainEqual({
        athleteId: row.athleteId,
        participationId: row.id,
        name: expect.any(String) as string,
      });
    }
    const [audit] = await auditFor(eventId);
    expect(audit).toMatchObject({ action: 'event.convoke', actorUserId: coach.userId });
    expect(audit!.changes).toMatchObject({
      addedCount: { before: null, after: 3 },
      skippedCount: { before: null, after: 2 },
    });
    expect((audit!.changes as { athleteIds: { after: string[] } }).athleteIds.after.sort()).toEqual(
      [member, onLeave, direct].sort(),
    );

    // A later roster change never changes the convocation (snapshot).
    const late = await f.createAthlete();
    await f.addMember(groupId, late);
    expect((await participationsOf(eventId)).map((row) => row.athleteId)).not.toContain(late);
  });

  it('works for management on an open event and on a past event', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const open = await insertEvent({ access: 'open' });
    const past = await insertEvent({
      startsAt: new Date('2026-11-01T11:00:00Z'),
      endsAt: new Date('2026-11-01T20:00:00Z'),
    });
    expect((await convoke(open, manager, { athleteIds: [athlete] })).statusCode).toBe(200);
    expect((await convoke(past, manager, { athleteIds: [athlete] })).statusCode).toBe(200);
    expect(await participationsOf(open)).toHaveLength(1);
    expect(await participationsOf(past)).toHaveLength(1);
  });

  it('inserts each athlete once when two convocations run at the same time', async () => {
    const coach = await caller(['coach']);
    const ids = await inOrder(6, () => f.createAthlete());
    const eventId = await insertEvent();

    const [first, second] = await Promise.all([
      convoke(eventId, coach, { athleteIds: ids }),
      convoke(eventId, await caller(['management']), { athleteIds: [...ids].reverse() }),
    ]);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const added = [first, second].flatMap((response) =>
      response.json<{ added: { athleteId: string }[] }>().added.map((row) => row.athleteId),
    );
    expect(added.sort()).toEqual([...ids].sort());
    expect((await participationsOf(eventId)).map((row) => row.athleteId)).toEqual([...ids].sort());
  });

  it('answers 409 event_cancelled on a cancelled event, database unchanged', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const before = await snapshot(eventId);
    const response = await convoke(eventId, manager, { athleteIds: [athlete] });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('waits for a cancel being committed and answers 409, inserting nothing', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent();
    const response = await racingCommit(cancelIn(eventId, manager.userId), () =>
      convoke(eventId, manager, { athleteIds: [athlete] }),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await participationsOf(eventId)).toEqual([]);
  });

  it('refuses a family (404 or 403), an unknown event, no session and invalid bodies, database unchanged', async () => {
    const member = await f.athleteCaller();
    const guardian = await f.guardianOf(member.athleteId);
    const stranger = await f.athleteCaller();
    const exclusive = await insertEvent();
    await participate(exclusive, member.athleteId);
    const open = await insertEvent({ access: 'open' });
    const before = [await snapshot(exclusive), await snapshot(open)];
    const body = { athleteIds: [stranger.athleteId] };

    expect((await convoke(exclusive, stranger, body)).statusCode).toBe(404);
    expect((await convoke(exclusive, member, body)).statusCode).toBe(403);
    expect((await convoke(exclusive, guardian, body)).statusCode).toBe(403);
    expect((await convoke(open, stranger, body)).statusCode).toBe(403);
    expect((await convoke(exclusive, null, body)).statusCode).toBe(401);
    const manager = await caller(['management']);
    expect((await convoke(UNKNOWN, manager, body)).statusCode).toBe(404);
    expect((await convoke(exclusive, manager, {})).statusCode).toBe(400);
    expect((await convoke(exclusive, manager, { groupIds: [], athleteIds: [] })).statusCode).toBe(
      400,
    );
    expect((await convoke('not-a-uuid', manager, body)).statusCode).toBe(400);
    const unknownAthlete = await convoke(exclusive, manager, { athleteIds: [UNKNOWN] });
    expect(unknownAthlete.statusCode).toBe(400);
    expect(errorOf(unknownAthlete).code).toBe('athlete_not_found');
    const unknownGroup = await convoke(exclusive, manager, { groupIds: [UNKNOWN] });
    expect(unknownGroup.statusCode).toBe(400);
    expect(errorOf(unknownGroup).code).toBe('group_not_found');
    expect([await snapshot(exclusive), await snapshot(open)]).toEqual(before);
  });
});

describe('POST /events/:id/join', () => {
  it('creates a joined participation answered yes for the athlete (201), then returns it (200), not audited', async () => {
    const member = await f.athleteCaller();
    const eventId = await insertEvent({ access: 'open' });

    const created = await join(eventId, member, member.athleteId);
    expect(created.statusCode).toBe(201);
    const body = created.json<{ id: string }>();
    expect(body).toEqual({
      id: expect.any(String) as string,
      eventId,
      athleteId: member.athleteId,
      origin: 'joined',
      rsvp: 'yes',
      rsvpAt: NOW.toISOString(),
    });
    expect(await participationRow(body.id)).toMatchObject({
      origin: 'joined',
      rsvp: 'yes',
      rsvpBy: member.userId,
      addedBy: member.userId,
    });

    const again = await join(eventId, member, member.athleteId);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(created.json());
    expect(await participationsOf(eventId)).toHaveLength(1);
    expect(await auditFor(eventId)).toEqual([]);
    expect(await auditFor(body.id)).toEqual([]);
  });

  it('lets a linked guardian join, and an athlete on leave', async () => {
    const athlete = await f.createAthlete();
    const guardian = await f.guardianOf(athlete);
    await setStatus(athlete, 'on_leave');
    const eventId = await insertEvent({ access: 'open' });
    const response = await join(eventId, guardian, athlete);
    expect(response.statusCode).toBe(201);
    expect((await participationsOf(eventId))[0]).toMatchObject({ rsvpBy: guardian.userId });
  });

  it('answers 404 on an exclusive event, even for a family that sees it, database unchanged', async () => {
    const member = await f.athleteCaller();
    const sibling = await f.createAthlete();
    const guardian = await f.guardianOf(member.athleteId);
    const { athleteGuardians } = await import('../../db/schema/index.js');
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: sibling, guardianPersonId: guardian.personId, relationship: 'mother' });
    const eventId = await insertEvent();
    await participate(eventId, member.athleteId);
    const before = await snapshot(eventId);

    expect((await join(eventId, guardian, sibling)).statusCode).toBe(404);
    expect((await join(eventId, member, member.athleteId)).statusCode).toBe(404);
    const outsider = await f.athleteCaller();
    expect((await join(eventId, outsider, outsider.athleteId)).statusCode).toBe(404);
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('answers 409 event_started, event_cancelled and athlete_inactive, database unchanged', async () => {
    const member = await f.athleteCaller();
    const manager = await caller(['management']);
    const started = await insertEvent({ access: 'open', ...STARTED });
    const cancelled = await insertEvent({
      access: 'open',
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const open = await insertEvent({ access: 'open' });
    const before = [await snapshot(started), await snapshot(cancelled), await snapshot(open)];

    const late = await join(started, member, member.athleteId);
    expect(late.statusCode).toBe(409);
    expect(errorOf(late).code).toBe('event_started');
    const off = await join(cancelled, member, member.athleteId);
    expect(off.statusCode).toBe(409);
    expect(errorOf(off).code).toBe('event_cancelled');
    await setStatus(member.athleteId, 'inactive');
    const inactive = await join(open, member, member.athleteId);
    expect(inactive.statusCode).toBe(409);
    expect(errorOf(inactive).code).toBe('athlete_inactive');
    expect([await snapshot(started), await snapshot(cancelled), await snapshot(open)]).toEqual(
      before,
    );
  });

  it("refuses another family's athlete (404), staff for an athlete they do not act for (403), no session (401) and a bad body (400)", async () => {
    const member = await f.athleteCaller();
    const other = await f.createAthlete();
    const eventId = await insertEvent({ access: 'open' });
    const before = await snapshot(eventId);

    const foreign = await join(eventId, member, other);
    expect(foreign.statusCode).toBe(404);
    expect((await join(eventId, await f.guardianOf(member.athleteId), other)).statusCode).toBe(404);
    expect((await join(eventId, await caller(['management']), other)).statusCode).toBe(403);
    expect((await join(eventId, await caller(['coach']), other)).statusCode).toBe(403);
    expect((await join(eventId, null, member.athleteId)).statusCode).toBe(401);
    expect((await join(UNKNOWN, member, member.athleteId)).statusCode).toBe(404);
    expect((await call('POST', `/api/events/${eventId}/join`, member, {})).statusCode).toBe(400);
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('waits for an access change being committed: an event turned exclusive answers 404', async () => {
    const member = await f.athleteCaller();
    const eventId = await insertEvent({ access: 'open' });
    const response = await racingCommit(
      (sql) => sql`update events set access = 'exclusive' where id = ${eventId}`,
      () => join(eventId, member, member.athleteId),
    );
    expect(response.statusCode).toBe(404);
    expect(await participationsOf(eventId)).toEqual([]);
  });
});

describe('PUT /participations/:id/rsvp', () => {
  it('records the answer of the athlete and of a guardian until the start, last answer wins, not audited', async () => {
    const member = await f.athleteCaller();
    const guardian = await f.guardianOf(member.athleteId);
    const eventId = await insertEvent();
    const id = await participate(eventId, member.athleteId);

    const yes = await answer(id, member, 'yes');
    expect(yes.statusCode).toBe(200);
    expect(yes.json()).toEqual({
      id,
      eventId,
      athleteId: member.athleteId,
      origin: 'convoked',
      rsvp: 'yes',
      rsvpAt: NOW.toISOString(),
    });
    const no = await answer(id, guardian, 'no');
    expect(no.statusCode).toBe(200);
    expect(await participationRow(id)).toMatchObject({ rsvp: 'no', rsvpBy: guardian.userId });
    expect(await auditFor(id)).toEqual([]);
  });

  it('answers 409 event_started for the family after the start, database unchanged', async () => {
    const member = await f.athleteCaller();
    const guardian = await f.guardianOf(member.athleteId);
    const eventId = await insertEvent(STARTED);
    const id = await participate(eventId, member.athleteId);
    const before = await snapshot(eventId);
    for (const who of [member, guardian]) {
      const response = await answer(id, who, 'yes');
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('event_started');
    }
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('lets staff and any coach answer on behalf after the start, audited event.rsvp_on_behalf', async () => {
    const coach = await caller(['coach']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent(STARTED);
    const id = await participate(eventId, athlete);

    const response = await answer(id, coach, 'yes');
    expect(response.statusCode).toBe(200);
    expect(await participationRow(id)).toMatchObject({ rsvp: 'yes', rsvpBy: coach.userId });
    const [audit] = await auditFor(id);
    expect(audit).toMatchObject({
      action: 'event.rsvp_on_behalf',
      entity: 'event_participation',
      actorUserId: coach.userId,
      changes: {
        rsvp: { before: 'pending', after: 'yes' },
        eventId: { before: eventId, after: eventId },
        athleteId: { before: athlete, after: athlete },
      },
    });

    const manager = await caller(['management']);
    expect((await answer(id, manager, 'no')).statusCode).toBe(200);
    expect(await auditFor(id)).toHaveLength(2);
  });

  it('treats a coach who is also the guardian as staff: answers after the start, audited', async () => {
    const athlete = await f.createAthlete();
    const coach = await caller(['coach']);
    const { athleteGuardians } = await import('../../db/schema/index.js');
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: athlete, guardianPersonId: coach.personId, relationship: 'father' });
    const eventId = await insertEvent(STARTED);
    const id = await participate(eventId, athlete);
    expect((await answer(id, coach, 'no')).statusCode).toBe(200);
    expect((await auditFor(id))[0]).toMatchObject({ action: 'event.rsvp_on_behalf' });
  });

  it('answers 409 event_cancelled for everyone, and refuses outsiders, no session and bad bodies, database unchanged', async () => {
    const member = await f.athleteCaller();
    const manager = await caller(['management']);
    const cancelled = await insertEvent({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const cancelledId = await participate(cancelled, member.athleteId);
    const open = await insertEvent({ access: 'open' });
    const openId = await participate(open, member.athleteId);
    const before = [await snapshot(cancelled), await snapshot(open)];

    for (const who of [member, manager]) {
      const response = await answer(cancelledId, who, 'yes');
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('event_cancelled');
    }
    // Another family never sees the participation, even on an open event.
    const stranger = await f.athleteCaller();
    expect((await answer(openId, stranger, 'yes')).statusCode).toBe(404);
    const hidden = await answer(cancelledId, stranger, 'yes');
    expect(hidden.statusCode).toBe(404);
    // The same answer as an unknown id: nothing tells a hidden participation exists.
    expect(hidden.json()).toEqual((await answer(UNKNOWN, stranger, 'yes')).json());
    const hiddenDisciplines = await setDisciplines(cancelledId, stranger, []);
    expect(hiddenDisciplines.json()).toEqual((await setDisciplines(UNKNOWN, stranger, [])).json());
    expect((await answer(openId, null, 'yes')).statusCode).toBe(401);
    expect((await answer(UNKNOWN, manager, 'yes')).statusCode).toBe(404);
    expect((await answer(openId, member, 'pending')).statusCode).toBe(400);
    expect((await answer('nope', member, 'yes')).statusCode).toBe(400);
    expect([await snapshot(cancelled), await snapshot(open)]).toEqual(before);
  });

  it('waits for a cancel being committed and answers 409, keeping the old answer', async () => {
    const member = await f.athleteCaller();
    const manager = await caller(['management']);
    const eventId = await insertEvent();
    const id = await participate(eventId, member.athleteId);
    const response = await racingCommit(cancelIn(eventId, manager.userId), () =>
      answer(id, member, 'yes'),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await participationRow(id)).toMatchObject({ rsvp: 'pending', rsvpBy: null });
  });
});

interface ParticipantRow {
  participationId: string;
  athleteId: string;
  name: string;
  category: { id: string; name: string } | null;
  athleteStatus: string;
  origin: string;
  rsvp: string;
  rsvpAt: string | null;
  disciplines: { id: string; name: string }[];
  warnings: string[];
  travelAuthorization?: { required: boolean; status: string; overdue: boolean };
  checklist?: {
    documents: { documentTypeId: string; name: string; status: string }[];
    cbatWarnings: string[];
    ready: boolean;
  } | null;
}

describe('GET /events/:id/participations', () => {
  it('gives management the checklist view and a coach the list view without checklist fields', async () => {
    const coach = await caller(['coach']);
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const other = await f.createAthlete();
    const eventId = await insertEvent({ requiresTravelAuthorization: true });
    const id = await participate(eventId, athlete, {
      rsvp: 'yes',
      rsvpBy: manager.userId,
      rsvpAt: NOW,
    });
    await participate(eventId, other);
    const hundred = await discipline({ name: '100 m' });
    await db()
      .insert(participationDisciplines)
      .values({ participationId: id, disciplineId: hundred });

    const staff = await list(eventId, manager);
    expect(staff.statusCode).toBe(200);
    const staffBody = staff.json<{ view: string; participants: ParticipantRow[] }>();
    expect(staffBody.view).toBe('checklist');
    expect(staffBody.participants).toHaveLength(2);
    const row = staffBody.participants.find((p) => p.participationId === id)!;
    expect(row).toEqual({
      participationId: id,
      athleteId: athlete,
      name: expect.any(String) as string,
      category: { id: u16, name: 'Sub-16' },
      athleteStatus: 'active',
      sex: null,
      origin: 'convoked',
      rsvp: 'yes',
      rsvpAt: NOW.toISOString(),
      disciplines: [{ id: hundred, name: '100 m' }],
      warnings: [],
      travelAuthorization: { required: true, status: 'missing', overdue: false },
      checklist: {
        documents: [],
        cbatWarnings: ['cbat_number_missing', 'cbat_inscription_missing'],
        ready: false,
      },
    });

    const coachView = await list(eventId, coach);
    expect(coachView.statusCode).toBe(200);
    const coachBody = coachView.json<{ view: string; participants: ParticipantRow[] }>();
    expect(coachBody.view).toBe('list');
    expect(coachBody.participants).toHaveLength(2);
    for (const participant of coachBody.participants) {
      expect(participant).not.toHaveProperty('travelAuthorization');
      expect(participant).not.toHaveProperty('checklist');
    }
  });

  it('has no checklist field in the coach view schema (OpenAPI)', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(response.statusCode).toBe(200);
    const spec = response.json<{ components: { schemas: Record<string, unknown> } }>();
    const coachRow = JSON.stringify(spec.components.schemas.EventParticipantListRow);
    expect(coachRow).toBeDefined();
    expect(coachRow).not.toMatch(/travelAuthorization|document|cbat|ready/i);
    expect(JSON.stringify(spec.components.schemas.EventParticipantChecklistRow)).toMatch(
      /travelAuthorization/,
    );
  });

  it('refuses the family (404 exclusive without participation, 403 when they see the event) and no session', async () => {
    const member = await f.athleteCaller();
    const stranger = await f.athleteCaller();
    const exclusive = await insertEvent();
    await participate(exclusive, member.athleteId);
    const open = await insertEvent({ access: 'open' });
    expect((await list(exclusive, stranger)).statusCode).toBe(404);
    expect((await list(exclusive, member)).statusCode).toBe(403);
    expect((await list(exclusive, await f.guardianOf(member.athleteId))).statusCode).toBe(403);
    expect((await list(open, stranger)).statusCode).toBe(403);
    expect((await list(exclusive, null)).statusCode).toBe(401);
    expect((await list(UNKNOWN, await caller(['coach']))).statusCode).toBe(404);
  });
});

describe('PUT /participations/:id/disciplines', () => {
  it('replaces the disciplines for any coach, and clears them with an empty list', async () => {
    const coach = await caller(['coach']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent();
    const id = await participate(eventId, athlete);
    const [a, b] = [await discipline(), await discipline()];

    const set = await setDisciplines(id, coach, [a, b]);
    expect(set.statusCode).toBe(200);
    expect(set.json()).toEqual({ disciplineIds: [a, b].sort(), warnings: [] });
    const cleared = await setDisciplines(id, coach, []);
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toEqual({ disciplineIds: [], warnings: [] });
    expect(
      await db()
        .select()
        .from(participationDisciplines)
        .where(eq(participationDisciplines.participationId, id)),
    ).toEqual([]);
  });

  it('warns, never blocks, a Sub-14 or Sub-16 athlete in more than 3 individual disciplines', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const adult = await f.createAthlete();
    await setBirthDate(adult, '1990-01-01');
    const eventId = await insertEvent();
    const id = await participate(eventId, athlete);
    const adultId = await participate(eventId, adult);
    const individual = await Promise.all([1, 2, 3, 4].map(() => discipline()));
    const relay = await discipline({ kind: 'relay' });

    const three = await setDisciplines(id, manager, [...individual.slice(0, 3), relay]);
    expect(three.json()).toMatchObject({ warnings: [] });
    const four = await setDisciplines(id, manager, individual);
    expect(four.statusCode).toBe(200);
    expect(four.json()).toMatchObject({ warnings: ['individual_disciplines_over_limit'] });
    const adultFour = await setDisciplines(adultId, manager, individual);
    expect(adultFour.json()).toMatchObject({ warnings: [] });

    const rows = (await list(eventId, manager)).json<{ participants: ParticipantRow[] }>()
      .participants;
    expect(rows.find((row) => row.participationId === id)!.warnings).toEqual([
      'individual_disciplines_over_limit',
    ]);
    expect(u14).toBeDefined();
  });

  it('answers 409 discipline_inactive for a new inactive discipline and keeps one already set', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent();
    const id = await participate(eventId, athlete);
    const kept = await discipline();
    const inactive = await discipline({ active: false });
    expect((await setDisciplines(id, manager, [kept])).statusCode).toBe(200);
    const before = await snapshot(eventId);

    const refused = await setDisciplines(id, manager, [kept, inactive]);
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused).code).toBe('discipline_inactive');
    expect(await snapshot(eventId)).toEqual(before);

    await db().update(disciplines).set({ active: false }).where(eq(disciplines.id, kept));
    const other = await discipline();
    expect((await setDisciplines(id, manager, [kept, other])).statusCode).toBe(200);

    const unknown = await setDisciplines(id, manager, [UNKNOWN]);
    expect(unknown.statusCode).toBe(400);
    expect(errorOf(unknown).code).toBe('discipline_not_found');
  });

  it('refuses the family (404 or 403), a cancelled event (409), no session and bad bodies, database unchanged', async () => {
    const member = await f.athleteCaller();
    const manager = await caller(['management']);
    const eventId = await insertEvent();
    const id = await participate(eventId, member.athleteId);
    const cancelled = await insertEvent({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const cancelledId = await participate(cancelled, member.athleteId);
    const d = await discipline();
    const before = [await snapshot(eventId), await snapshot(cancelled)];

    expect((await setDisciplines(id, member, [d])).statusCode).toBe(403);
    expect((await setDisciplines(id, await f.guardianOf(member.athleteId), [d])).statusCode).toBe(
      403,
    );
    expect((await setDisciplines(id, await f.athleteCaller(), [d])).statusCode).toBe(404);
    expect((await setDisciplines(id, null, [d])).statusCode).toBe(401);
    expect((await setDisciplines(UNKNOWN, manager, [d])).statusCode).toBe(404);
    const off = await setDisciplines(cancelledId, manager, [d]);
    expect(off.statusCode).toBe(409);
    expect(errorOf(off).code).toBe('event_cancelled');
    expect((await setDisciplines(id, manager, [d, d])).statusCode).toBe(400);
    expect(
      (await call('PUT', `/api/participations/${id}/disciplines`, manager, {})).statusCode,
    ).toBe(400);
    expect([await snapshot(eventId), await snapshot(cancelled)]).toEqual(before);
  });
});

describe('DELETE /events/:id/participations/:participationId', () => {
  it('removes a participation whose athlete only has roll call records elsewhere', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent(STARTED);
    const otherEventId = await insertEvent(STARTED);
    const id = await participate(eventId, athlete);
    await participate(otherEventId, athlete);
    const training = await f.scenario('2026-12-01');
    const sessions = await db()
      .insert(attendanceSessions)
      .values([
        { eventId: otherEventId, date: '2026-12-01', openedBy: manager.userId },
        { assignmentId: training.assignmentId, date: '2026-12-01', openedBy: manager.userId },
      ])
      .returning({ id: attendanceSessions.id });
    await db()
      .insert(attendanceRecords)
      .values(sessions.map((session) => ({ sessionId: session.id, athleteId: athlete })));

    expect((await remove(eventId, id, manager)).statusCode).toBe(204);
  });

  it('removes a participation with its disciplines for any coach, audited', async () => {
    const coach = await caller(['coach']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent();
    const id = await participate(eventId, athlete);
    await db()
      .insert(participationDisciplines)
      .values({ participationId: id, disciplineId: await discipline() });

    const response = await remove(eventId, id, coach);
    expect(response.statusCode).toBe(204);
    expect(await participationRow(id)).toBeUndefined();
    const [audit] = await auditFor(eventId);
    expect(audit).toMatchObject({
      action: 'event.participation_remove',
      entity: 'event',
      actorUserId: coach.userId,
      changes: {
        participationId: { before: id, after: null },
        athleteId: { before: athlete, after: null },
      },
    });
  });

  it('answers 409 participation_has_records with a result, an authorization or a roll call record not removed', async () => {
    const manager = await caller(['management']);
    const eventId = await insertEvent(STARTED);
    const [withResult, withAuthorization, withRecord, withRemovedRecord] = await inOrder(4, () =>
      f.createAthlete(),
    );
    const resultId = await participate(eventId, withResult!);
    const authorizationId = await participate(eventId, withAuthorization!);
    const recordId = await participate(eventId, withRecord!);
    const removedRecordId = await participate(eventId, withRemovedRecord!);

    await db()
      .insert(competitionResults)
      .values({
        participationId: resultId,
        disciplineId: await discipline(),
        phase: 'final',
        position: 1,
        enteredAs: 'staff',
        createdBy: manager.userId,
      });
    const [file] = await db()
      .insert(files)
      .values({
        storageKey: `files/${randomUUID()}`,
        bucket: 'local',
        originalName: 'Autorizacao.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        kind: 'travel_authorization',
        uploadedBy: manager.userId,
      })
      .returning({ id: files.id });
    await db().insert(travelAuthorizations).values({
      participationId: authorizationId,
      version: 1,
      fileId: file!.id,
      uploadedBy: manager.userId,
    });
    const [session] = await db()
      .insert(attendanceSessions)
      .values({ eventId, date: '2026-12-07', openedBy: manager.userId })
      .returning({ id: attendanceSessions.id });
    await db()
      .insert(attendanceRecords)
      .values([
        { sessionId: session!.id, athleteId: withRecord! },
        {
          sessionId: session!.id,
          athleteId: withRemovedRecord!,
          removedAt: NOW,
          removedBy: manager.userId,
          removedReason: 'Convocado por engano',
        },
      ]);
    const before = await snapshot(eventId);

    for (const id of [resultId, authorizationId, recordId]) {
      const response = await remove(eventId, id, manager);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('participation_has_records');
    }
    expect(await snapshot(eventId)).toEqual(before);
    expect((await remove(eventId, removedRecordId, manager)).statusCode).toBe(204);
  });

  it('refuses the family (404 or 403), another event, a cancelled event and no session, database unchanged', async () => {
    const member = await f.athleteCaller();
    const manager = await caller(['management']);
    const eventId = await insertEvent();
    const id = await participate(eventId, member.athleteId);
    const otherEvent = await insertEvent();
    const cancelled = await insertEvent({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    const cancelledId = await participate(cancelled, member.athleteId);
    const before = [await snapshot(eventId), await snapshot(cancelled)];

    expect((await remove(eventId, id, member)).statusCode).toBe(403);
    expect((await remove(eventId, id, await f.guardianOf(member.athleteId))).statusCode).toBe(403);
    expect((await remove(eventId, id, await f.athleteCaller())).statusCode).toBe(404);
    expect((await remove(eventId, id, null)).statusCode).toBe(401);
    expect((await remove(otherEvent, id, manager)).statusCode).toBe(404);
    expect((await remove(eventId, UNKNOWN, manager)).statusCode).toBe(404);
    const off = await remove(cancelled, cancelledId, manager);
    expect(off.statusCode).toBe(409);
    expect(errorOf(off).code).toBe('event_cancelled');
    expect([await snapshot(eventId), await snapshot(cancelled)]).toEqual(before);
  });

  it('waits for a cancel being committed and answers 409, keeping the participation', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const eventId = await insertEvent();
    const id = await participate(eventId, athlete);
    const response = await racingCommit(cancelIn(eventId, manager.userId), () =>
      remove(eventId, id, manager),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await participationRow(id)).toBeDefined();
  });
});

describe('lock order', () => {
  it('runs edits, cancels, convocations, joins, answers and removals of one event at once without a deadlock or a 500', async () => {
    const manager = await caller(['management']);
    const coach = await caller(['coach']);
    const members = await inOrder(4, () => f.athleteCaller());
    const eventId = await insertEvent({ access: 'open' });
    const convoked = await inOrder(3, () => f.createAthlete());
    const answered = await participate(eventId, members[0]!.athleteId);
    const removable = await participate(eventId, await f.createAthlete());

    const responses = await Promise.all([
      call('PATCH', `/api/events/${eventId}`, manager, { title: 'Copa editada' }),
      convoke(eventId, coach, { athleteIds: convoked }),
      join(eventId, members[1]!, members[1]!.athleteId),
      join(eventId, members[2]!, members[2]!.athleteId),
      answer(answered, members[0]!, 'yes'),
      remove(eventId, removable, coach),
      convoke(eventId, manager, { athleteIds: [...convoked].reverse() }),
      call('PATCH', `/api/events/${eventId}`, manager, { location: 'Estádio' }),
      join(eventId, members[3]!, members[3]!.athleteId),
    ]);
    for (const response of responses) expect(response.statusCode).toBeLessThan(500);
    expect(responses.map((response) => response.statusCode)).toEqual([
      200, 200, 201, 201, 200, 204, 200, 200, 201,
    ]);
  });
});

describe("the caller's own athletes on the staff views of GET /events/:id", () => {
  interface OwnAthlete {
    athleteId: string;
    participation: { id: string } | null;
    canJoin: boolean;
    canAnswer: boolean;
    canUpload: boolean;
  }
  const athletesOf = async (eventId: string, who: Caller) => {
    const response = await call('GET', `/api/events/${eventId}`, who);
    expect(response.statusCode).toBe(200);
    return response.json<{ view: string; athletes: OwnAthlete[] }>();
  };

  it('gives a coach who is a guardian their athletes, answering in the staff window', async () => {
    const athlete = await f.createAthlete();
    const coach = await caller(['coach']);
    const { athleteGuardians } = await import('../../db/schema/index.js');
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: athlete, guardianPersonId: coach.personId, relationship: 'father' });
    const eventId = await insertEvent({ ...STARTED, requiresTravelAuthorization: true });
    const id = await participate(eventId, athlete);

    const body = await athletesOf(eventId, coach);
    expect(body.view).toBe('coach');
    expect(body.athletes).toEqual([
      {
        athleteId: athlete,
        name: expect.any(String) as string,
        participation: { id, origin: 'convoked', rsvp: 'pending' },
        canJoin: false,
        canAnswer: true,
        canUpload: true,
      },
    ]);
  });

  it('gives a manager who is the athlete their participation and Participar, never the upload', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete(manager.personId);
    await setBirthDate(athlete, '2012-05-01');
    const open = await insertEvent({ access: 'open', requiresTravelAuthorization: true });
    const exclusive = await insertEvent({ requiresTravelAuthorization: true });
    const id = await participate(exclusive, athlete);

    const openBody = await athletesOf(open, manager);
    expect(openBody.view).toBe('full');
    expect(openBody.athletes).toEqual([
      {
        athleteId: athlete,
        name: expect.any(String) as string,
        participation: null,
        canJoin: true,
        canAnswer: false,
        canUpload: false,
      },
    ]);
    const exclusiveBody = await athletesOf(exclusive, manager);
    expect(exclusiveBody.athletes).toEqual([
      expect.objectContaining({
        athleteId: athlete,
        participation: { id, origin: 'convoked', rsvp: 'pending' },
        canAnswer: true,
        canUpload: false,
      }),
    ]);
  });

  it('lists nobody for staff who act for nobody, and not their athlete on an exclusive event without a participation', async () => {
    const manager = await caller(['management']);
    const coach = await caller(['coach']);
    await f.createAthlete(coach.personId);
    const exclusive = await insertEvent();
    expect((await athletesOf(exclusive, manager)).athletes).toEqual([]);
    expect((await athletesOf(exclusive, coach)).athletes).toEqual([]);
  });

  it('also returns the athletes on the full view of a write (create answers with an empty list)', async () => {
    const manager = await caller(['management']);
    const response = await call('POST', '/api/events', manager, {
      title: 'Reunião de pais',
      type: 'meeting',
      access: 'open',
      startsAt: '2026-12-19T08:00:00-03:00',
      endsAt: '2026-12-19T10:00:00-03:00',
      categoryIds: [],
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ view: 'full', athletes: [] });
    expect(
      await db()
        .select()
        .from(eventParticipations)
        .where(and(eq(eventParticipations.eventId, response.json<{ id: string }>().id))),
    ).toEqual([]);
  });
});

describe('visibility and the participation lock', () => {
  it('answers 404 event_not_found to a join on an exclusive event, also for a coach who is a guardian of a convoked athlete', async () => {
    const athlete = await f.createAthlete();
    const sibling = await f.createAthlete();
    const coach = await caller(['coach']);
    const { athleteGuardians } = await import('../../db/schema/index.js');
    await db()
      .insert(athleteGuardians)
      .values([
        { athleteId: athlete, guardianPersonId: coach.personId, relationship: 'father' },
        { athleteId: sibling, guardianPersonId: coach.personId, relationship: 'father' },
      ]);
    const guardian = await f.guardianOf(athlete);
    const eventId = await insertEvent();
    await participate(eventId, athlete);
    const before = await snapshot(eventId);

    for (const [who, athleteId] of [
      [coach, sibling],
      [coach, athlete],
      [guardian, athlete],
    ] as const) {
      const response = await join(eventId, who, athleteId);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('event_not_found');
    }
    expect(await snapshot(eventId)).toEqual(before);
  });

  it("answers 404 participation_not_found, not 403, to another family on an open event's participation, database unchanged", async () => {
    const owner = await f.athleteCaller();
    const stranger = await f.athleteCaller();
    const eventId = await insertEvent({ access: 'open' });
    const id = await participate(eventId, owner.athleteId);
    const d = await discipline();
    const before = await snapshot(eventId);

    for (const response of [
      await setDisciplines(id, stranger, [d]),
      await remove(eventId, id, stranger),
      await setDisciplines(id, await f.guardianOf(stranger.athleteId), [d]),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('participation_not_found');
    }
    expect(await snapshot(eventId)).toEqual(before);
  });

  it('waits for a removal being committed: the answer then finds no participation (404, never a 500)', async () => {
    const member = await f.athleteCaller();
    const eventId = await insertEvent();
    const id = await participate(eventId, member.athleteId);
    const response = await racingCommit(
      (sql) => sql`delete from event_participations where id = ${id}`,
      () => answer(id, member, 'yes'),
    );
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('participation_not_found');
  });

  it('waits for a result being committed: the removal then sees it (409, never a 500)', async () => {
    const manager = await caller(['management']);
    const eventId = await insertEvent(STARTED);
    const id = await participate(eventId, await f.createAthlete());
    const disciplineId = await discipline();
    const response = await racingCommit(
      (sql) => sql`
        insert into competition_results
          (participation_id, discipline_id, phase, position, entered_as, created_by)
        values (${id}, ${disciplineId}, 'final', 1, 'staff', ${manager.userId})
      `,
      () => remove(eventId, id, manager),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('participation_has_records');
    expect(await participationRow(id)).toBeDefined();
  });
});

describe('the competition checklist of GET /events/:id/participations (M7-D10)', () => {
  /** A document type the test owns, so other tests' types never reach its checklist. */
  async function documentType(values: Partial<typeof documentTypes.$inferInsert>) {
    const [row] = await db()
      .insert(documentTypes)
      .values({
        name: `Documento ${randomUUID().slice(0, 8)}`,
        requirement: 'competition',
        ...values,
      })
      .returning({ id: documentTypes.id });
    return row!.id;
  }

  async function document(
    athleteId: string,
    documentTypeId: string,
    version: number,
    status: 'pending' | 'approved' | 'resubmit_requested',
    expiresAt: string | null = null,
  ) {
    const staff = await caller(['management']);
    const [file] = await db()
      .insert(files)
      .values({
        storageKey: `files/${randomUUID()}`,
        bucket: 'local',
        originalName: 'documento.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        kind: 'athlete_document',
        uploadedBy: staff.userId,
      })
      .returning({ id: files.id });
    await db()
      .insert(athleteDocuments)
      .values({
        athleteId,
        documentTypeId,
        fileId: file!.id,
        version,
        status,
        expiresAt,
        uploadedBy: staff.userId,
        ...(status === 'pending' ? {} : { reviewedBy: staff.userId, reviewedAt: NOW }),
        ...(status === 'resubmit_requested' ? { reviewNote: 'Ilegível' } : {}),
      });
  }

  async function authorization(
    participationId: string,
    version: number,
    status: 'pending' | 'approved' | 'resubmit_requested',
  ) {
    const staff = await caller(['management']);
    const [file] = await db()
      .insert(files)
      .values({
        storageKey: `files/${randomUUID()}`,
        bucket: 'local',
        originalName: 'termo.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        kind: 'travel_authorization',
        uploadedBy: staff.userId,
      })
      .returning({ id: files.id });
    await db()
      .insert(travelAuthorizations)
      .values({
        participationId,
        version,
        status,
        fileId: file!.id,
        uploadedBy: staff.userId,
        ...(status === 'pending' ? {} : { reviewedBy: staff.userId, reviewedAt: NOW }),
        ...(status === 'resubmit_requested' ? { reviewNote: 'Ilegível' } : {}),
      });
  }

  async function setCbat(athleteId: string, cbatNumber: string | null, validUntil: string | null) {
    await db()
      .update(athletes)
      .set({ cbatNumber, cbatInscriptionValidUntil: validUntil })
      .where(eq(athletes.id, athleteId));
  }

  const rowsOf = async (eventId: string) => {
    const response = await list(eventId, await caller(['management']));
    expect(response.statusCode).toBe(200);
    const body = response.json<{ view: string; participants: ParticipantRow[] }>();
    expect(body.view).toBe('checklist');
    return new Map(body.participants.map((row) => [row.athleteId, row]));
  };

  it('judges documents on the start date, warns about CBAt and says "Pronto" only when all is approved', async () => {
    // Only the competition types of this test exist in its checklist: deactivate the others.
    await db().update(documentTypes).set({ active: false });
    const manager = await caller(['management']);
    const identity = await documentType({ name: 'AAA Identidade' });
    const minorsOnly = await documentType({ name: 'AAB Termo dos pais', minorsOnly: true });
    await documentType({ name: 'AAC Inativo', active: false });
    await documentType({ name: 'AAD Ficha', requirement: 'enrollment' });
    const eventId = await insertEvent({ requiresTravelAuthorization: true });
    const yes = { rsvp: 'yes', rsvpBy: manager.userId, rsvpAt: NOW };

    /** An athlete with both documents approved (the second valid until the start day) and CBAt. */
    const complete = async (rsvp: object = yes) => {
      const athleteId = await f.createAthlete();
      await document(athleteId, identity, 1, 'approved');
      await document(athleteId, minorsOnly, 1, 'approved', '2026-12-12');
      await setCbat(athleteId, `${Math.floor(Math.random() * 1e9)}`, '2027-12-31');
      return { athleteId, participationId: await participate(eventId, athleteId, rsvp) };
    };

    const ready = await complete();
    await authorization(ready.participationId, 1, 'approved');
    const missing = await complete();
    const pending = await complete();
    await authorization(pending.participationId, 1, 'pending');
    const resubmit = await complete();
    await authorization(resubmit.participationId, 1, 'approved');
    await authorization(resubmit.participationId, 2, 'resubmit_requested');
    const declined = await complete({ rsvp: 'no', rsvpBy: manager.userId, rsvpAt: NOW });
    const unanswered = await complete({});
    await authorization(unanswered.participationId, 1, 'approved');
    const adult = await complete();
    await setBirthDate(adult.athleteId, '2000-01-01');

    const expired = await f.createAthlete();
    await document(expired, identity, 1, 'approved', '2026-12-11');
    await document(expired, minorsOnly, 1, 'approved', null);
    await document(expired, minorsOnly, 2, 'pending', null);
    await setCbat(expired, null, '2026-12-11');
    await authorization(await participate(eventId, expired, yes), 1, 'approved');
    const noCbat = await f.createAthlete();
    await participate(eventId, noCbat, yes);

    const rows = await rowsOf(eventId);
    const statusesOf = (athleteId: string) =>
      rows.get(athleteId)!.checklist!.documents.map((d) => [d.name, d.status]);

    expect(rows.get(ready.athleteId)).toMatchObject({
      travelAuthorization: { required: true, status: 'approved', overdue: false },
      checklist: {
        documents: [
          { documentTypeId: identity, name: 'AAA Identidade', status: 'approved' },
          { documentTypeId: minorsOnly, name: 'AAB Termo dos pais', status: 'approved' },
        ],
        cbatWarnings: [],
        ready: true,
      },
    });
    for (const [who, status] of [
      [missing, 'missing'],
      [pending, 'pending'],
      [resubmit, 'resubmit_requested'],
    ] as const) {
      expect(rows.get(who.athleteId)).toMatchObject({
        travelAuthorization: { required: true, status },
        checklist: { ready: false },
      });
    }
    expect(rows.get(declined.athleteId)).toMatchObject({
      travelAuthorization: { required: false },
      checklist: { ready: false },
    });
    expect(rows.get(unanswered.athleteId)?.checklist?.ready).toBe(false);
    expect(rows.get(adult.athleteId)).toMatchObject({
      travelAuthorization: { required: false, status: 'missing' },
      checklist: { ready: true },
    });
    expect(statusesOf(adult.athleteId)).toEqual([['AAA Identidade', 'approved']]);

    expect(statusesOf(expired)).toEqual([
      ['AAA Identidade', 'expired'],
      ['AAB Termo dos pais', 'pending'],
    ]);
    expect(rows.get(expired)?.checklist).toMatchObject({
      cbatWarnings: ['cbat_number_missing', 'cbat_inscription_ends_before_event'],
      ready: false,
    });
    expect(statusesOf(noCbat)).toEqual([
      ['AAA Identidade', 'missing'],
      ['AAB Termo dos pais', 'missing'],
    ]);
    expect(rows.get(noCbat)?.checklist?.cbatWarnings).toEqual([
      'cbat_number_missing',
      'cbat_inscription_missing',
    ]);
    await db().update(documentTypes).set({ active: false });
  });

  it('marks a required authorization still owed after the start as overdue', async () => {
    const eventId = await insertEvent({ ...STARTED, requiresTravelAuthorization: true });
    const owed = await f.createAthlete();
    await participate(eventId, owed);
    const sent = await f.createAthlete();
    await authorization(await participate(eventId, sent), 1, 'pending');
    const rows = await rowsOf(eventId);
    expect(rows.get(owed)?.travelAuthorization).toEqual({
      required: true,
      status: 'missing',
      overdue: true,
    });
    expect(rows.get(sent)?.travelAuthorization?.overdue).toBe(false);
  });

  it('has no checklist for an event that is not a competition, but keeps the authorization', async () => {
    const eventId = await insertEvent({
      type: 'foundation_event',
      requiresTravelAuthorization: true,
    });
    const athleteId = await f.createAthlete();
    await participate(eventId, athleteId);
    expect((await rowsOf(eventId)).get(athleteId)).toMatchObject({
      travelAuthorization: { required: true, status: 'missing' },
      checklist: null,
    });
  });
});

describe('athletes whose person was deleted (M6-D25)', () => {
  async function deletePerson(athleteId: string) {
    const [row] = await db()
      .select({ personId: athletes.personId })
      .from(athletes)
      .where(eq(athletes.id, athleteId));
    await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
  }

  it('leaves them out of the participant list and of the counts', async () => {
    const manager = await caller(['management']);
    const eventId = await insertEvent();
    const kept = await f.createAthlete();
    const gone = await f.createAthlete();
    await participate(eventId, kept);
    await participate(eventId, gone);
    await deletePerson(gone);

    for (const who of [manager, await caller(['coach'])]) {
      const body = (await list(eventId, who)).json<{ participants: ParticipantRow[] }>();
      expect(body.participants.map((row) => row.athleteId)).toEqual([kept]);
      expect((await call('GET', `/api/events/${eventId}`, who)).json()).toMatchObject({
        participantCount: 1,
      });
      const rows = (await call('GET', '/api/events?month=2026-12', who)).json<
        { id: string; participantCount: number }[]
      >();
      expect(rows.find((row) => row.id === eventId)?.participantCount).toBe(1);
    }
  });

  it('never convokes them, by id (400 athlete_not_found, nothing added) or through a group', async () => {
    const coach = await caller(['coach']);
    const groupId = await f.createGroup(coach);
    const member = await f.createAthlete();
    const gone = await f.createAthlete();
    await f.addMember(groupId, member);
    await f.addMember(groupId, gone);
    await deletePerson(gone);
    const eventId = await insertEvent();
    const before = await snapshot(eventId);

    const byId = await convoke(eventId, coach, { athleteIds: [gone] });
    expect(byId.statusCode).toBe(400);
    expect(errorOf(byId).code).toBe('athlete_not_found');
    expect(await snapshot(eventId)).toEqual(before);

    const byGroup = await convoke(eventId, coach, { groupIds: [groupId] });
    expect(byGroup.statusCode).toBe(200);
    const body = byGroup.json<{
      added: { athleteId: string }[];
      skipped: { athleteId: string }[];
    }>();
    expect(body.added.map((row) => row.athleteId)).toEqual([member]);
    expect(body.skipped).toEqual([]);
    expect((await participationsOf(eventId)).map((row) => row.athleteId)).toEqual([member]);
  });

  it("leaves them out of a guardian's own athletes, the event they reach and their participation", async () => {
    const gone = await f.createAthlete();
    const sibling = await f.createAthlete();
    const guardian = await f.guardianOf(gone);
    const { athleteGuardians } = await import('../../db/schema/index.js');
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: sibling, guardianPersonId: guardian.personId, relationship: 'mother' });
    const exclusive = await insertEvent();
    const id = await participate(exclusive, gone);
    const open = await insertEvent({ access: 'open' });
    await deletePerson(gone);

    const openBody = (await call('GET', `/api/events/${open}`, guardian)).json<{
      athletes: { athleteId: string }[];
    }>();
    expect(openBody.athletes.map((row) => row.athleteId)).toEqual([sibling]);
    expect((await call('GET', `/api/events/${exclusive}`, guardian)).statusCode).toBe(404);
    const before = await snapshot(exclusive);
    const response = await answer(id, await caller(['management']), 'yes');
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('participation_not_found');
    const joined = await join(open, guardian, gone);
    expect(joined.statusCode).toBe(404);
    expect(await snapshot(exclusive)).toEqual(before);
  });
});
