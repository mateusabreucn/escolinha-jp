import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  categories,
  competitionResults,
  disciplines,
  eventParticipations,
  events,
  modalities,
  people,
} from '../../db/schema/index.js';

// Competition results (M7 spec §5, M7-D17, D18, D27; DEV-230).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'results');
const { call, caller } = f;

let u14: string;
let u16: string;
let modalityId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  gate = postgres(database.url, { max: 3, onnotice: () => undefined });
  // The fixture athletes are born in 2012: 14 in 2026 (Sub-16).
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

/** Started on Mon 7 Dec, ends on Thu 10 Dec: results are open. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const creator = await caller(['management']);
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Copa Rio Verde',
      type: 'external_competition',
      access: 'exclusive',
      startsAt: new Date('2026-12-07T11:00:00Z'),
      endsAt: new Date('2026-12-10T20:00:00Z'),
      createdBy: creator.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

async function participate(eventId: string, athleteId: string): Promise<string> {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId })
    .returning({ id: eventParticipations.id });
  return row!.id;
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

async function nameAthlete(athleteId: string, fullName: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ fullName }).where(eq(people.id, row!.personId));
}

async function deletePerson(athleteId: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
}

/** A started event with one athlete (with a login) in it, and a timed discipline. */
async function scene(event: NewEvent = {}) {
  const member = await f.athleteCaller();
  const eventId = await insertEvent(event);
  const participationId = await participate(eventId, member.athleteId);
  const disciplineId = await discipline();
  return { member, eventId, participationId, disciplineId };
}

async function insertResult(
  participationId: string,
  disciplineId: string,
  values: Partial<typeof competitionResults.$inferInsert> = {},
): Promise<string> {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(competitionResults)
    .values({
      participationId,
      disciplineId,
      phase: 'final',
      markText: '12"50',
      markValue: '12500',
      enteredAs: 'staff',
      createdBy: staff.userId,
      ...values,
    })
    .returning({ id: competitionResults.id });
  return row!.id;
}

const rowsOf = (participationId: string) =>
  db()
    .select()
    .from(competitionResults)
    .where(eq(competitionResults.participationId, participationId))
    .orderBy(asc(competitionResults.id));

async function rowById(id: string) {
  const [row] = await db().select().from(competitionResults).where(eq(competitionResults.id, id));
  return row;
}

const auditFor = (entityId: string) =>
  db().select().from(auditLogs).where(eq(auditLogs.entityId, entityId)).orderBy(asc(auditLogs.id));

/** Everything a refused write could have changed. */
async function snapshot() {
  return {
    results: await db().select().from(competitionResults).orderBy(asc(competitionResults.id)),
    audit: await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity, 'competition_result'))
      .orderBy(asc(auditLogs.id)),
  };
}

const create = (participationId: string, who: Caller | null, body: object) =>
  call('POST', `/api/participations/${participationId}/results`, who, body);
const edit = (id: string, who: Caller | null, body: object) =>
  call('PATCH', `/api/competition-results/${id}`, who, body);
const erase = (id: string, who: Caller | null) =>
  call('DELETE', `/api/competition-results/${id}`, who);
const list = (eventId: string, who: Caller | null) =>
  call('GET', `/api/events/${eventId}/results`, who);

interface Result {
  id: string;
  participationId: string;
  athleteId: string;
  athleteName: string;
  discipline: { id: string; name: string };
  category: { id: string; name: string } | null;
  phase: string;
  heatNumber: number | null;
  lane: number | null;
  bib: string | null;
  position: number | null;
  status: string;
  mark: string | null;
  markValue: number | null;
  timing: string | null;
  wind: number | null;
  dqRule: string | null;
  qualification: string | null;
  points: number | null;
  attempts: unknown;
  notes: string | null;
  medal: string | null;
  enteredAs: string;
  canEdit: boolean;
  resultDate: string;
}
interface ResultList {
  results: Result[];
}

/** A refusal with this status and code, and nothing changed in the database. */
async function refused(
  request: () => Promise<LightMyRequestResponse>,
  status: number,
  code: string,
) {
  const before = await snapshot();
  const response = await request();
  expect(response.statusCode).toBe(status);
  expect(errorOf(response).code).toBe(code);
  expect(await snapshot()).toEqual(before);
}

describe('POST /participations/:id/results', () => {
  it('stores a CBAt sheet row with the normalized mark, wind, category of the year and medal', async () => {
    const coach = await caller(['coach']);
    const { member, participationId } = await scene();
    await db()
      .update(people)
      .set({ birthDate: '2012-05-01' })
      .where(eq(people.id, member.personId));
    const disciplineId = await discipline({ windMeasured: true, name: '100 m' });

    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      heatNumber: 2,
      lane: 4,
      bib: ' 117 ',
      position: 2,
      mark: '12.50',
      timing: 'electronic',
      wind: '+1,8',
      qualification: 'by_place',
      notes: '',
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<Result>();
    expect(body).toMatchObject({
      participationId,
      athleteId: member.athleteId,
      athleteName: expect.any(String) as string,
      discipline: { id: disciplineId, name: '100 m' },
      category: { id: u16, name: 'Sub-16' },
      phase: 'final',
      heatNumber: 2,
      lane: 4,
      bib: '117',
      position: 2,
      status: 'ok',
      mark: '12.50',
      markValue: 12500,
      timing: 'electronic',
      wind: 1.8,
      dqRule: null,
      qualification: 'by_place',
      points: null,
      attempts: null,
      notes: null,
      medal: 'silver',
      enteredAs: 'staff',
      canEdit: true,
    });
    const [row] = await rowsOf(participationId);
    expect(row).toMatchObject({
      markText: '12.50',
      markValue: '12500',
      windMps: '1.8',
      categoryId: u16,
      enteredAs: 'staff',
      createdBy: coach.userId,
      updatedBy: null,
    });
  });

  it('keeps a chosen category, and none when null is sent', async () => {
    const manager = await caller(['management']);
    const { participationId, disciplineId } = await scene();
    const other = await create(participationId, manager, {
      disciplineId,
      phase: 'heat',
      position: 1,
      categoryId: u14,
    });
    const none = await create(participationId, manager, {
      disciplineId,
      phase: 'final',
      position: 1,
      categoryId: null,
    });
    expect(other.json<Result>().category).toEqual({ id: u14, name: 'Sub-14' });
    expect(none.json<Result>().category).toBeNull();
  });

  it('stores field attempts as sent', async () => {
    const coach = await caller(['coach']);
    const { participationId } = await scene();
    const disciplineId = await discipline({ measurement: 'distance', better: 'higher' });
    const attempts = [{ outcome: 'mark', mark: '5,20', wind: '+0,4' }, { outcome: 'foul' }];
    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'single',
      mark: '5,20',
      attempts,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().attempts).toEqual(attempts);
    expect(response.json<Result>().markValue).toBe(5200);
  });

  it('lets the athlete and a linked guardian record their own, as family rows', async () => {
    const { member, participationId, disciplineId } = await scene();
    const guardian = await f.guardianOf(member.athleteId);
    const own = await create(participationId, member, {
      disciplineId,
      phase: 'heat',
      mark: '13"00',
    });
    const linked = await create(participationId, guardian, {
      disciplineId,
      phase: 'final',
      position: 4,
    });
    expect(own.statusCode).toBe(201);
    expect(linked.statusCode).toBe(201);
    expect([own.json<Result>(), linked.json<Result>()]).toMatchObject([
      { enteredAs: 'family', canEdit: true, medal: null },
      { enteredAs: 'family', canEdit: true, medal: null },
    ]);
  });

  it('records as staff a coach who is also the guardian', async () => {
    const { member, participationId, disciplineId } = await scene();
    const coach = await caller(['coach']);
    await db().insert(athleteGuardians).values({
      athleteId: member.athleteId,
      guardianPersonId: coach.personId,
      relationship: 'father',
    });
    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
    });
    expect(response.json<Result>().enteredAs).toBe('staff');
  });

  it('audits the creation with the values and which athlete and event they are of', async () => {
    const coach = await caller(['coach']);
    const { member, eventId, participationId, disciplineId } = await scene();
    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
      mark: '12"50',
    });
    const [audit] = await auditFor(response.json<Result>().id);
    expect(audit).toMatchObject({
      action: 'competition_result.create',
      entity: 'competition_result',
      actorUserId: coach.userId,
    });
    expect(audit!.changes).toMatchObject({
      eventId: { before: null, after: eventId },
      athleteId: { before: null, after: member.athleteId },
      participationId: { before: null, after: participationId },
      disciplineId: { before: null, after: disciplineId },
      phase: { before: null, after: 'final' },
      position: { before: null, after: 1 },
      mark: { before: null, after: '12"50' },
      enteredAs: { before: null, after: 'staff' },
    });
  });

  it.each([
    ['status ok without a mark or a position', {}, 'result_status_conflict'],
    [
      'a mark with a status that has none',
      { status: 'dns', mark: '12"00' },
      'result_status_conflict',
    ],
    [
      'a rule number without disqualification',
      { position: 1, dqRule: 'TR17' },
      'result_status_conflict',
    ],
    ['a mark of the wrong measurement', { mark: '5,20 m' }, 'invalid_mark'],
    ['a mark that is no mark', { mark: 'rápido' }, 'invalid_mark'],
    ['a wind that is no wind', { mark: '12"00', wind: '20' }, 'invalid_wind'],
    ['an unknown discipline', { position: 1, disciplineId: UNKNOWN }, 'discipline_not_found'],
    ['an unknown category', { position: 1, categoryId: UNKNOWN }, 'category_not_found'],
    ['a position out of range', { position: 1000 }, 'validation_failed'],
    ['an unknown phase', { position: 1, phase: 'quarterfinal' }, 'validation_failed'],
    ['notes too long', { position: 1, notes: 'x'.repeat(501) }, 'validation_failed'],
  ])('answers 400 to %s, database unchanged', async (_name, extra, code) => {
    const coach = await caller(['coach']);
    const { participationId } = await scene();
    const disciplineId = await discipline({ windMeasured: true });
    await refused(
      () => create(participationId, coach, { disciplineId, phase: 'final', ...extra }),
      400,
      code,
    );
  });

  it('answers 400 invalid_wind to a wind on a discipline that does not measure it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    await refused(
      () =>
        create(participationId, coach, {
          disciplineId,
          phase: 'final',
          mark: '12"00',
          wind: '+1,0',
        }),
      400,
      'invalid_wind',
    );
  });

  it('accepts a disqualification with its rule and no mark', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      status: 'dq',
      dqRule: 'TR17.3',
      position: 1,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json<Result>()).toMatchObject({ dqRule: 'TR17.3', mark: null, medal: null });
  });

  it('answers 409 result_exists for the same participation, discipline and phase', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const body = { disciplineId, phase: 'final', position: 1 };
    expect((await create(participationId, coach, body)).statusCode).toBe(201);
    await refused(() => create(participationId, coach, body), 409, 'result_exists');
    expect((await create(participationId, coach, { ...body, phase: 'heat' })).statusCode).toBe(201);
  });

  it('keeps one of two creations at the same moment; the other gets 409, never a 500', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const body = { disciplineId, phase: 'final', position: 1 };
    const responses = await Promise.all([
      create(participationId, coach, body),
      create(participationId, coach, body),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    expect(errorOf(responses.find((r) => r.statusCode === 409)!).code).toBe('result_exists');
    expect(await rowsOf(participationId)).toHaveLength(1);
  });

  it('answers 409 discipline_inactive for a deactivated discipline', async () => {
    const coach = await caller(['coach']);
    const { participationId } = await scene();
    const disciplineId = await discipline({ active: false });
    await refused(
      () => create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
      409,
      'discipline_inactive',
    );
  });

  it("opens on the event's start day, before the start instant", async () => {
    const coach = await caller(['coach']);
    const today = await scene({
      startsAt: new Date('2026-12-08T21:00:00Z'),
      endsAt: new Date('2026-12-08T23:00:00Z'),
    });
    const body = { disciplineId: today.disciplineId, phase: 'final', position: 1 };
    expect((await create(today.participationId, coach, body)).statusCode).toBe(201);
  });

  it('answers 409 event_not_started before the start day, database unchanged', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene({
      startsAt: new Date('2026-12-09T11:00:00Z'),
      endsAt: new Date('2026-12-09T20:00:00Z'),
    });
    await refused(
      () => create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
      409,
      'event_not_started',
    );
  });

  it('answers 409 event_cancelled on a cancelled event, database unchanged', async () => {
    const manager = await caller(['management']);
    const { participationId, disciplineId } = await scene({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    await refused(
      () => create(participationId, manager, { disciplineId, phase: 'final', position: 1 }),
      409,
      'event_cancelled',
    );
  });

  it('answers 401 without a session, database unchanged', async () => {
    const { participationId, disciplineId } = await scene();
    await refused(
      () => create(participationId, null, { disciplineId, phase: 'final', position: 1 }),
      401,
      'unauthorized',
    );
  });

  it('answers 404 to another family, on an exclusive and on an open event, database unchanged', async () => {
    const stranger = await f.athleteCaller();
    const strangerGuardian = await f.guardianOf(stranger.athleteId);
    for (const access of ['exclusive', 'open'] as const) {
      const { participationId, disciplineId } = await scene({ access });
      for (const who of [stranger, strangerGuardian, await caller()]) {
        await refused(
          () => create(participationId, who, { disciplineId, phase: 'final', position: 1 }),
          404,
          'participation_not_found',
        );
      }
    }
  });

  it('answers 404 for the athlete whose person was deleted, even to staff', async () => {
    const coach = await caller(['coach']);
    const { member, participationId, disciplineId } = await scene();
    await deletePerson(member.athleteId);
    await refused(
      () => create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
      404,
      'participation_not_found',
    );
  });
});

describe('PATCH /competition-results/:id', () => {
  it('changes only what is sent, re-reads the medal and audits before and after', async () => {
    const coach = await caller(['coach']);
    const { member, eventId, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 4, lane: 3 });

    const response = await edit(id, coach, { position: 3 });

    expect(response.statusCode).toBe(200);
    expect(response.json<Result>()).toMatchObject({
      position: 3,
      lane: 3,
      mark: '12"50',
      markValue: 12500,
      medal: 'bronze',
      enteredAs: 'staff',
    });
    expect(await rowById(id)).toMatchObject({ position: 3, updatedBy: coach.userId });
    const [audit] = await auditFor(id);
    expect(audit).toMatchObject({ action: 'competition_result.update', actorUserId: coach.userId });
    expect(audit!.changes).toEqual({
      position: { before: 4, after: 3 },
      eventId: { before: eventId, after: eventId },
      athleteId: { before: member.athleteId, after: member.athleteId },
    });
  });

  it('clears with null and moves to another status', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { lane: 3 });
    const response = await edit(id, coach, {
      status: 'dnf',
      mark: null,
      lane: null,
      categoryId: null,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<Result>()).toMatchObject({
      status: 'dnf',
      mark: null,
      markValue: null,
      lane: null,
      category: null,
    });
  });

  it('accepts unchanged values and each single field without a 500; an empty body is 400', async () => {
    const coach = await caller(['coach']);
    const { participationId } = await scene();
    const wind = await discipline({ windMeasured: true });
    const id = await insertResult(participationId, wind, {
      position: 1,
      heatNumber: 1,
      lane: 2,
      bib: '10',
      windMps: '1.0',
      timing: 'manual',
      qualification: 'by_time',
      points: 10,
      notes: 'ok',
      categoryId: u16,
    });
    const bodies = [
      { disciplineId: wind },
      { categoryId: u16 },
      { phase: 'final' },
      { heatNumber: 1 },
      { lane: 2 },
      { bib: '10' },
      { position: 1 },
      { status: 'ok' },
      { mark: '12"50' },
      { timing: 'manual' },
      { wind: '+1,0' },
      { dqRule: null },
      { qualification: 'by_time' },
      { points: 10 },
      { attempts: null },
      { notes: 'ok' },
    ];
    for (const body of bodies) {
      const response = await edit(id, coach, body);
      expect([Object.keys(body)[0], response.statusCode]).toEqual([Object.keys(body)[0], 200]);
    }
    // Nothing changed, so nothing was written or audited.
    expect(await rowById(id)).toMatchObject({
      disciplineId: wind,
      markValue: '12500',
      updatedBy: null,
    });
    expect(await auditFor(id)).toEqual([]);
    await refused(() => edit(id, coach, {}), 400, 'validation_failed');
    await refused(() => edit(id, coach, { unknown: 1 }), 400, 'validation_failed');
  });

  it.each([
    ['clearing the only mark of an ok row', { mark: null }, 'result_status_conflict'],
    ['a status that keeps the stored mark', { status: 'dns' }, 'result_status_conflict'],
    ['a rule number on an ok row', { dqRule: 'TR17' }, 'result_status_conflict'],
    ['a mark that is no mark', { mark: 'x' }, 'invalid_mark'],
    ['a wind on a discipline without it', { wind: '1,0' }, 'invalid_wind'],
    ['an unknown discipline', { disciplineId: UNKNOWN }, 'discipline_not_found'],
    ['an unknown category', { categoryId: UNKNOWN }, 'category_not_found'],
  ])('answers 400 to %s, database unchanged', async (_name, body, code) => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    await refused(() => edit(id, coach, body), 400, code);
  });

  it('reads the stored mark again when the discipline changes', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    const points = await discipline({
      measurement: 'points',
      better: 'higher',
      kind: 'combined',
    });
    await refused(() => edit(id, coach, { disciplineId: points }), 400, 'invalid_mark');

    const jump = await discipline({ measurement: 'distance', better: 'higher' });
    const moved = await edit(id, coach, { disciplineId: jump, mark: '5,20' });
    expect(moved.json<Result>()).toMatchObject({ mark: '5,20', markValue: 5200 });
    const back = await edit(id, coach, { disciplineId });
    expect(back.json<Result>()).toMatchObject({ mark: '5,20', markValue: 5200 });
    expect((await rowById(id))!.markValue).toBe('5200');
  });

  it('refuses to move a stored wind to a discipline that does not measure it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const windy = await discipline({ windMeasured: true });
    const id = await insertResult(participationId, windy, { windMps: '1.0' });
    await refused(() => edit(id, coach, { disciplineId }), 400, 'invalid_wind');
  });

  it('answers 409 result_exists when the change collides, database unchanged', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    await insertResult(participationId, disciplineId, { phase: 'final' });
    const heat = await insertResult(participationId, disciplineId, { phase: 'heat' });
    await refused(() => edit(heat, coach, { phase: 'final' }), 409, 'result_exists');
  });

  it('answers 409 discipline_inactive when changing to a deactivated one, keeping the set one', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    const inactive = await discipline({ active: false });
    await refused(() => edit(id, coach, { disciplineId: inactive }), 409, 'discipline_inactive');
    await db().update(disciplines).set({ active: false }).where(eq(disciplines.id, disciplineId));
    expect((await edit(id, coach, { position: 2 })).statusCode).toBe(200);
  });

  it('answers 409 event_cancelled and event_not_started, database unchanged', async () => {
    const manager = await caller(['management']);
    const { eventId, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    await db()
      .update(events)
      .set({ startsAt: new Date('2026-12-09T11:00:00Z') })
      .where(eq(events.id, eventId));
    await refused(() => edit(id, manager, { position: 1 }), 409, 'event_not_started');
    await refused(() => erase(id, manager), 409, 'event_not_started');
    await db()
      .update(events)
      .set({ cancelledAt: NOW, cancelledBy: manager.userId, cancelReason: 'Chuva' })
      .where(eq(events.id, eventId));
    await refused(() => edit(id, manager, { position: 1 }), 409, 'event_cancelled');
    await refused(() => erase(id, manager), 409, 'event_cancelled');
  });

  it('lets the family change and delete its own rows, which stay family rows when staff edit them', async () => {
    const { member, participationId, disciplineId } = await scene();
    const guardian = await f.guardianOf(member.athleteId);
    const id = await insertResult(participationId, disciplineId, { enteredAs: 'family' });
    expect((await edit(id, member, { position: 5 })).statusCode).toBe(200);
    expect((await edit(id, guardian, { position: 6 })).statusCode).toBe(200);
    const byStaff = await edit(id, await caller(['coach']), { position: 7 });
    expect(byStaff.json<Result>().enteredAs).toBe('family');
    expect((await erase(id, guardian)).statusCode).toBe(204);
    expect(await rowById(id)).toBeUndefined();
  });

  it('answers 403 result_staff_entered to the family on a staff row, database unchanged', async () => {
    const { member, participationId, disciplineId } = await scene();
    const guardian = await f.guardianOf(member.athleteId);
    const id = await insertResult(participationId, disciplineId);
    for (const who of [member, guardian]) {
      await refused(() => edit(id, who, { position: 1 }), 403, 'result_staff_entered');
      await refused(() => erase(id, who), 403, 'result_staff_entered');
    }
  });

  it('answers 404 result_not_found to another family and for unknown ids, database unchanged', async () => {
    const stranger = await f.athleteCaller();
    const manager = await caller(['management']);
    for (const access of ['exclusive', 'open'] as const) {
      const { participationId, disciplineId } = await scene({ access });
      const id = await insertResult(participationId, disciplineId, { enteredAs: 'family' });
      for (const who of [stranger, await f.guardianOf(stranger.athleteId), await caller()]) {
        await refused(() => edit(id, who, { position: 1 }), 404, 'result_not_found');
        await refused(() => erase(id, who), 404, 'result_not_found');
      }
    }
    await refused(() => edit(UNKNOWN, manager, { position: 1 }), 404, 'result_not_found');
    await refused(() => erase(UNKNOWN, manager), 404, 'result_not_found');
  });

  it('answers 404 for the athlete whose person was deleted', async () => {
    const manager = await caller(['management']);
    const { member, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    await deletePerson(member.athleteId);
    await refused(() => edit(id, manager, { position: 1 }), 404, 'result_not_found');
    await refused(() => erase(id, manager), 404, 'result_not_found');
  });

  it('answers 401 without a session, database unchanged', async () => {
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    await refused(() => edit(id, null, { position: 1 }), 401, 'unauthorized');
    await refused(() => erase(id, null), 401, 'unauthorized');
  });
});

describe('DELETE /competition-results/:id', () => {
  it('lets any coach delete a row and audits what it held', async () => {
    const coach = await caller(['coach']);
    const { member, eventId, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 2 });

    const response = await erase(id, coach);

    expect(response.statusCode).toBe(204);
    expect(await rowById(id)).toBeUndefined();
    const [audit] = await auditFor(id);
    expect(audit).toMatchObject({ action: 'competition_result.delete', actorUserId: coach.userId });
    expect(audit!.changes).toMatchObject({
      eventId: { before: eventId, after: null },
      athleteId: { before: member.athleteId, after: null },
      disciplineId: { before: disciplineId, after: null },
      phase: { before: 'final', after: null },
      position: { before: 2, after: null },
      mark: { before: '12"50', after: null },
    });
  });
});

// The scene event runs from Mon 7 to Thu 10 December 2026 in Rio Verde (DEV-255, M7-D17).
describe('the result date (DEV-255)', () => {
  const FIRST_DAY = '2026-12-07';
  const LAST_DAY = '2026-12-10';

  it('answers the first day of the event when no date is sent, and stores none', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();

    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().resultDate).toBe(FIRST_DAY);
    const [row] = await rowsOf(participationId);
    expect(row!.resultDate).toBeNull();
  });

  it('answers the first day for a date sent as null', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();

    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
      resultDate: null,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().resultDate).toBe(FIRST_DAY);
    const [row] = await rowsOf(participationId);
    expect(row!.resultDate).toBeNull();
  });

  it.each([
    ['the first day', FIRST_DAY],
    ['a day in the middle', '2026-12-08'],
    ['the last day', LAST_DAY],
  ])('keeps a date on %s', async (_name, resultDate) => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();

    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
      resultDate,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().resultDate).toBe(resultDate);
    const [row] = await rowsOf(participationId);
    expect(row!.resultDate).toBe(resultDate);
  });

  it('lets a family record a date of its own athlete', async () => {
    const { member, participationId, disciplineId } = await scene();

    const response = await create(participationId, member, {
      disciplineId,
      phase: 'final',
      position: 1,
      resultDate: LAST_DAY,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Result>()).toMatchObject({ enteredAs: 'family', resultDate: LAST_DAY });
  });

  it('counts the last day by the Rio Verde clock, even when the event ends at 00:00 UTC the day after', async () => {
    const coach = await caller(['coach']);
    // 21:00 on Thu 10 December in Rio Verde is 00:00 UTC on Fri 11 December.
    const { participationId, disciplineId } = await scene({
      endsAt: new Date('2026-12-11T00:00:00Z'),
    });

    const response = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
      resultDate: LAST_DAY,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().resultDate).toBe(LAST_DAY);
  });

  it.each([
    ['before the first day', '2026-12-06'],
    ['after the last day', '2026-12-11'],
  ])(
    'answers 400 result_date_out_of_event to a date %s, database unchanged',
    async (_name, resultDate) => {
      const coach = await caller(['coach']);
      const { participationId, disciplineId } = await scene();
      await refused(
        () =>
          create(participationId, coach, { disciplineId, phase: 'final', position: 1, resultDate }),
        400,
        'result_date_out_of_event',
      );
    },
  );

  it.each([
    ['a date in the wrong format', '10/12/2026'],
    ['a day that does not exist', '2026-02-30'],
    ['a number', 20_261_210],
  ])('answers 400 validation_failed to %s, database unchanged', async (_name, resultDate) => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    await refused(
      () =>
        create(participationId, coach, { disciplineId, phase: 'final', position: 1, resultDate }),
      400,
      'validation_failed',
    );
  });

  it('audits the date set at the creation, and none when it is left out', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const other = await discipline();

    const dated = await create(participationId, coach, {
      disciplineId,
      phase: 'final',
      position: 1,
      resultDate: LAST_DAY,
    });
    const undated = await create(participationId, coach, {
      disciplineId: other,
      phase: 'final',
      position: 2,
    });

    const [datedAudit] = await auditFor(dated.json<Result>().id);
    expect(datedAudit!.changes).toMatchObject({ resultDate: { before: null, after: LAST_DAY } });
    const [undatedAudit] = await auditFor(undated.json<Result>().id);
    expect(undatedAudit!.changes).not.toHaveProperty('resultDate');
  });

  it('changes the date on an edit and audits before and after', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 4 });

    const response = await edit(id, coach, { resultDate: LAST_DAY });

    expect(response.statusCode).toBe(200);
    expect(response.json<Result>()).toMatchObject({ resultDate: LAST_DAY, position: 4 });
    expect(await rowById(id)).toMatchObject({ resultDate: LAST_DAY, updatedBy: coach.userId });
    const [audit] = await auditFor(id);
    expect(audit!.changes).toMatchObject({ resultDate: { before: null, after: LAST_DAY } });
  });

  it('goes back to the first day when an edit sends null', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { resultDate: LAST_DAY });

    const response = await edit(id, coach, { resultDate: null });

    expect(response.statusCode).toBe(200);
    expect(response.json<Result>().resultDate).toBe(FIRST_DAY);
    expect((await rowById(id))!.resultDate).toBeNull();
  });

  it('keeps the date when an edit does not send it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { resultDate: LAST_DAY });

    const response = await edit(id, coach, { position: 2 });

    expect(response.statusCode).toBe(200);
    expect(response.json<Result>().resultDate).toBe(LAST_DAY);
    expect((await rowById(id))!.resultDate).toBe(LAST_DAY);
  });

  it.each([
    ['before the first day', '2026-12-06'],
    ['after the last day', '2026-12-11'],
  ])(
    'answers 400 result_date_out_of_event to an edit with a date %s, database unchanged',
    async (_name, resultDate) => {
      const coach = await caller(['coach']);
      const { participationId, disciplineId } = await scene();
      const id = await insertResult(participationId, disciplineId, { position: 4 });
      await refused(() => edit(id, coach, { resultDate }), 400, 'result_date_out_of_event');
    },
  );

  it('answers the first day for an old row with no date, on an edit of something else and on the list', async () => {
    const coach = await caller(['coach']);
    const { eventId, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 4 });
    expect((await rowById(id))!.resultDate).toBeNull();

    const listed = await list(eventId, coach);
    expect(listed.json<ResultList>().results.map((r) => r.resultDate)).toEqual([FIRST_DAY]);

    const edited = await edit(id, coach, { position: 3 });
    expect(edited.json<Result>().resultDate).toBe(FIRST_DAY);
    expect((await rowById(id))!.resultDate).toBeNull();
  });

  it('lists each result with its own date', async () => {
    const coach = await caller(['coach']);
    const { eventId, participationId, disciplineId } = await scene();
    const other = await discipline({ name: 'Z 200 m' });
    await insertResult(participationId, disciplineId, { resultDate: LAST_DAY });
    await insertResult(participationId, other, { resultDate: null });

    const body = (await list(eventId, coach)).json<ResultList>();

    expect(body.results.map((r) => r.resultDate).sort()).toEqual([FIRST_DAY, LAST_DAY]);
  });
});

describe('GET /events/:id/results (M7-D27)', () => {
  it('lists by athlete name, then phase, then discipline, never by mark', async () => {
    const coach = await caller(['coach']);
    const eventId = await insertEvent();
    const ana = await f.createAthlete();
    const bia = await f.createAthlete();
    await nameAthlete(ana, 'Ana Souza');
    await nameAthlete(bia, 'Bia Lima');
    const p2 = await participate(eventId, bia);
    const p1 = await participate(eventId, ana);
    const d1 = await discipline({ name: 'A 100 m' });
    const d2 = await discipline({ name: 'B 200 m' });
    // Bia is faster and has the better position: neither moves her first.
    await insertResult(p2, d1, { phase: 'heat', markValue: '10000', markText: '10', position: 1 });
    await insertResult(p1, d2, { phase: 'final', markValue: '20000', markText: '20' });
    await insertResult(p1, d1, { phase: 'final', markValue: '30000', markText: '30' });
    await insertResult(p1, d2, { phase: 'heat', markValue: '40000', markText: '40' });

    const response = await list(eventId, coach);

    expect(response.statusCode).toBe(200);
    expect(
      response
        .json<ResultList>()
        .results.map((r) => [r.athleteName, r.phase, r.discipline.name, r.medal]),
    ).toEqual([
      ['Ana Souza', 'heat', 'B 200 m', null],
      ['Ana Souza', 'final', 'A 100 m', null],
      ['Ana Souza', 'final', 'B 200 m', null],
      ['Bia Lima', 'heat', 'A 100 m', null],
    ]);
  });

  it('gives a family only its own athletes, with canEdit on family rows only', async () => {
    const { member, eventId, participationId, disciplineId } = await scene({ access: 'open' });
    const guardian = await f.guardianOf(member.athleteId);
    const sibling = await f.createAthlete();
    await db()
      .insert(athleteGuardians)
      .values({ athleteId: sibling, guardianPersonId: guardian.personId, relationship: 'mother' });
    const other = await f.createAthlete();
    const otherParticipation = await participate(eventId, other);
    const siblingParticipation = await participate(eventId, sibling);
    const staffRow = await insertResult(participationId, disciplineId, { phase: 'heat' });
    const familyRow = await insertResult(participationId, disciplineId, { enteredAs: 'family' });
    const siblingRow = await insertResult(siblingParticipation, disciplineId);
    await insertResult(otherParticipation, disciplineId);

    const asGuardian = (await list(eventId, guardian)).json<ResultList>().results;
    expect(asGuardian.map((r) => r.id).sort()).toEqual([staffRow, familyRow, siblingRow].sort());
    const asAthlete = (await list(eventId, member)).json<ResultList>().results;
    expect(asAthlete.map((r) => [r.id, r.canEdit])).toEqual([
      [staffRow, false],
      [familyRow, true],
    ]);
  });

  it('shows a coach and management every row, editable', async () => {
    const { eventId, participationId, disciplineId } = await scene();
    await insertResult(participationId, disciplineId, { enteredAs: 'family' });
    for (const who of [await caller(['coach']), await caller(['management'])]) {
      const { results } = (await list(eventId, who)).json<ResultList>();
      expect(results.map((r) => r.canEdit)).toEqual([true]);
    }
  });

  it('shows nothing as editable on a cancelled event, which stays readable', async () => {
    const manager = await caller(['management']);
    const { eventId, participationId, disciplineId } = await scene({
      cancelledAt: NOW,
      cancelledBy: manager.userId,
      cancelReason: 'Chuva',
    });
    await insertResult(participationId, disciplineId);
    const response = await list(eventId, manager);
    expect(response.statusCode).toBe(200);
    expect(response.json<ResultList>().results.map((r) => r.canEdit)).toEqual([false]);
  });

  it('leaves out athletes whose person was deleted', async () => {
    const coach = await caller(['coach']);
    const { member, eventId, participationId, disciplineId } = await scene();
    await insertResult(participationId, disciplineId);
    await deletePerson(member.athleteId);
    expect((await list(eventId, coach)).json<ResultList>().results).toEqual([]);
  });

  it('answers 404 on an exclusive event to who has no participation in it', async () => {
    const { eventId, participationId, disciplineId } = await scene();
    await insertResult(participationId, disciplineId);
    const stranger = await f.athleteCaller();
    for (const who of [stranger, await f.guardianOf(stranger.athleteId), await caller()]) {
      const response = await list(eventId, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('event_not_found');
    }
  });

  it('answers 403 to a family without a participation on an open event, 401 without a session', async () => {
    const { eventId, participationId, disciplineId } = await scene({ access: 'open' });
    await insertResult(participationId, disciplineId);
    const stranger = await f.athleteCaller();
    expect((await list(eventId, stranger)).statusCode).toBe(403);
    expect((await list(eventId, null)).statusCode).toBe(401);
    expect((await list(UNKNOWN, await caller(['management']))).statusCode).toBe(404);
  });

  it('is never cached', async () => {
    const { eventId, member } = await scene();
    for (const who of [await caller(['management']), member]) {
      expect((await list(eventId, who)).headers['cache-control']).toBe('no-store');
    }
  });
});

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
 * Runs `request` while another transaction has run `change` and not committed yet, then commits
 * it. The request must wait for the row and see the change.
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
    await other`rollback`;
    other.release();
  }
}

describe('locks', () => {
  it('waits for a removal being committed and then finds no participation (404, never a 500)', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const response = await racingCommit(
      (sql) => sql`delete from event_participations where id = ${participationId}`,
      () => create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
    );
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('participation_not_found');
  });

  it('waits for a cancel being committed and then refuses (409 event_cancelled)', async () => {
    const coach = await caller(['coach']);
    const { eventId, participationId, disciplineId } = await scene();
    const response = await racingCommit(
      (sql) => sql`
        update events set cancelled_at = now(), cancelled_by = ${coach.userId},
          cancel_reason = 'Chuva' where id = ${eventId}
      `,
      () => create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
    );
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('event_cancelled');
    expect(await rowsOf(participationId)).toEqual([]);
  });

  it('parses the mark of a creation with the discipline as a change being committed leaves it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const response = await racingCommit(
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher'
        where id = ${disciplineId}
      `,
      () => create(participationId, coach, { disciplineId, phase: 'final', mark: '5,20 m' }),
    );
    expect(response.statusCode).toBe(201);
    expect(response.json<Result>().markValue).toBe(5200);
  });

  it('parses the mark of an edit with the discipline as a change being committed leaves it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, {
      markText: null,
      markValue: null,
      position: 1,
    });
    const response = await racingCommit(
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher'
        where id = ${disciplineId}
      `,
      () => edit(id, coach, { mark: '5,20 m' }),
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<Result>().markValue).toBe(5200);
  });

  it('audits the value an edit being committed left, not the one before it', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 4 });
    const response = await racingCommit(
      (sql) => sql`update competition_results set position = 8 where id = ${id}`,
      () => edit(id, coach, { position: 2 }),
    );
    expect(response.statusCode).toBe(200);
    const [audit] = await auditFor(id);
    expect(audit!.changes).toMatchObject({ position: { before: 8, after: 2 } });
  });

  it('audits what a delete really removed after an edit being committed', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { position: 4 });
    const response = await racingCommit(
      (sql) => sql`update competition_results set position = 8 where id = ${id}`,
      () => erase(id, coach),
    );
    expect(response.statusCode).toBe(204);
    const [audit] = await auditFor(id);
    expect(audit!.changes).toMatchObject({ position: { before: 8, after: null } });
  });

  it('refuses a family whose row became a staff row while it waited', async () => {
    const { member, participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId, { enteredAs: 'family' });
    const response = await racingCommit(
      (sql) => sql`update competition_results set entered_as = 'staff' where id = ${id}`,
      () => erase(id, member),
    );
    expect(response.statusCode).toBe(403);
    expect(await rowById(id)).toBeDefined();
  });

  it('answers 404 to an edit of a result being deleted', async () => {
    const coach = await caller(['coach']);
    const { participationId, disciplineId } = await scene();
    const id = await insertResult(participationId, disciplineId);
    const response = await racingCommit(
      (sql) => sql`delete from competition_results where id = ${id}`,
      () => edit(id, coach, { position: 1 }),
    );
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('result_not_found');
  });

  it('refuses a removal while the result is created, or the creation after it: never a 500', async () => {
    const coach = await caller(['coach']);
    for (let round = 0; round < 5; round += 1) {
      const { eventId, participationId, disciplineId } = await scene();
      const [made, removed] = await Promise.all([
        create(participationId, coach, { disciplineId, phase: 'final', position: 1 }),
        call('DELETE', `/api/events/${eventId}/participations/${participationId}`, coach),
      ]);
      expect([
        [201, 409],
        [404, 204],
      ]).toContainEqual([made.statusCode, removed.statusCode]);
    }
  });
});

describe('participant list: the athlete sex (M7-D9)', () => {
  it('gives each row the sex, or null when none is recorded, in both views', async () => {
    const eventId = await insertEvent();
    const female = await f.createAthlete();
    const unknown = await f.createAthlete();
    await nameAthlete(female, 'Ana');
    await nameAthlete(unknown, 'Bia');
    const [row] = await db()
      .select({ personId: athletes.personId })
      .from(athletes)
      .where(eq(athletes.id, female));
    await db().update(people).set({ sex: 'female' }).where(eq(people.id, row!.personId));
    await participate(eventId, female);
    await participate(eventId, unknown);

    for (const who of [await caller(['management']), await caller(['coach'])]) {
      const response = await call('GET', `/api/events/${eventId}/participations`, who);
      expect(
        response.json<{ participants: { sex: string | null }[] }>().participants.map((p) => p.sex),
      ).toEqual(['female', null]);
    }
  });
});
