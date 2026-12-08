import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { racingCommit } from '../../../test/helpers/lock-race.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  disciplines,
  modalities,
  people,
  personalMarks,
} from '../../db/schema/index.js';

// Manual personal marks (M7 spec §5 Marks, M7-D19; DEV-233).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'marks');
const { call, caller } = f;

let modalityId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  gate = postgres(database.url, { max: 3, onnotice: () => undefined });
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

/** An athlete with a login, a guardian, a coach who coaches them, and a timed discipline. */
async function scene() {
  const member = await f.athleteCaller();
  const guardian = await f.guardianOf(member.athleteId);
  const coach = await caller(['coach']);
  const groupId = await f.createGroup(coach);
  await f.addMember(groupId, member.athleteId);
  const disciplineId = await discipline({ windMeasured: true });
  return { member, guardian, coach, disciplineId };
}

async function insertMark(
  athleteId: string,
  disciplineId: string,
  values: Partial<typeof personalMarks.$inferInsert> = {},
): Promise<string> {
  const staff = await caller(['management']);
  const [row] = await db()
    .insert(personalMarks)
    .values({
      athleteId,
      disciplineId,
      date: '2026-11-20',
      context: 'training',
      markText: '12"50',
      markValue: '12500',
      enteredAs: 'staff',
      createdBy: staff.userId,
      ...values,
    })
    .returning({ id: personalMarks.id });
  return row!.id;
}

async function markById(id: string) {
  const [row] = await db().select().from(personalMarks).where(eq(personalMarks.id, id));
  return row;
}

const auditFor = (entityId: string) =>
  db().select().from(auditLogs).where(eq(auditLogs.entityId, entityId)).orderBy(asc(auditLogs.id));

/** Everything a refused write could have changed. */
async function snapshot() {
  return {
    marks: await db().select().from(personalMarks).orderBy(asc(personalMarks.id)),
    audit: await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity, 'personal_mark'))
      .orderBy(asc(auditLogs.id)),
  };
}

async function deletePerson(athleteId: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
}

const create = (athleteId: string, who: Caller | null, body: object) =>
  call('POST', `/api/athletes/${athleteId}/personal-marks`, who, body);
const edit = (id: string, who: Caller | null, body: object) =>
  call('PATCH', `/api/personal-marks/${id}`, who, body);
const erase = (id: string, who: Caller | null) => call('DELETE', `/api/personal-marks/${id}`, who);

interface Mark {
  id: string;
  athleteId: string;
  discipline: { id: string; name: string; measurement: string };
  date: string;
  context: string;
  mark: string;
  markValue: number;
  timing: string | null;
  wind: number | null;
  competitionName: string | null;
  level: string | null;
  city: string | null;
  state: string | null;
  position: number | null;
  notes: string | null;
  enteredAs: string;
  canEdit: boolean;
}

const TRAINING = { date: '2026-11-30', context: 'training', mark: '12,5' } as const;
const COMPETITION = {
  date: '2026-11-15',
  context: 'competition',
  mark: '12"40',
  timing: 'electronic',
  wind: '+1,2',
  competitionName: 'Torneio de Goiânia',
  level: 'state',
  city: 'Goiânia',
  state: 'GO',
  position: 2,
} as const;

describe('POST /athletes/:id/personal-marks (M7-D19)', () => {
  it('lets the athlete add a training mark of their own, entered as family, audited', async () => {
    const { member, disciplineId } = await scene();
    const response = await create(member.athleteId, member, { ...TRAINING, disciplineId });
    expect(response.statusCode).toBe(201);
    const mark = response.json<Mark>();
    expect(mark).toMatchObject({
      athleteId: member.athleteId,
      discipline: { id: disciplineId, measurement: 'time' },
      date: '2026-11-30',
      context: 'training',
      mark: '12,5',
      markValue: 12_500,
      timing: null,
      wind: null,
      competitionName: null,
      enteredAs: 'family',
      canEdit: true,
    });
    const [audit] = await auditFor(mark.id);
    expect(audit).toMatchObject({
      action: 'personal_mark.create',
      entity: 'personal_mark',
      actorUserId: member.userId,
    });
    expect(audit!.changes).toMatchObject({
      athleteId: { before: null, after: member.athleteId },
      disciplineId: { before: null, after: disciplineId },
      mark: { before: null, after: '12,5' },
      markValue: { before: null, after: 12_500 },
      enteredAs: { before: null, after: 'family' },
    });
  });

  it('lets a linked guardian add a competition mark with its data', async () => {
    const { member, guardian, disciplineId } = await scene();
    const response = await create(member.athleteId, guardian, { ...COMPETITION, disciplineId });
    expect(response.statusCode).toBe(201);
    expect(response.json<Mark>()).toMatchObject({
      context: 'competition',
      markValue: 12_400,
      timing: 'electronic',
      wind: 1.2,
      competitionName: 'Torneio de Goiânia',
      level: 'state',
      city: 'Goiânia',
      state: 'GO',
      position: 2,
      enteredAs: 'family',
    });
  });

  it('enters a mark of a coach of the athlete, management and admin as staff', async () => {
    const { member, coach, disciplineId } = await scene();
    for (const who of [coach, await caller(['management']), await caller(['admin'])]) {
      const response = await create(member.athleteId, who, { ...TRAINING, disciplineId });
      expect(response.statusCode).toBe(201);
      expect(response.json<Mark>().enteredAs).toBe('staff');
    }
  });

  it('answers 404 to a coach who does not coach the athlete and to another family: database unchanged', async () => {
    const { member, disciplineId } = await scene();
    const other = await f.athleteCaller();
    const before = await snapshot();
    for (const who of [await caller(['coach']), other, await f.guardianOf(other.athleteId)]) {
      const response = await create(member.athleteId, who, { ...TRAINING, disciplineId });
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('athlete_not_found');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('answers 401 without a session', async () => {
    const { member, disciplineId } = await scene();
    const before = await snapshot();
    expect((await create(member.athleteId, null, { ...TRAINING, disciplineId })).statusCode).toBe(
      401,
    );
    expect(await snapshot()).toEqual(before);
  });

  it('answers 404 for an unknown athlete and for one whose person was deleted (M6-D25)', async () => {
    const { member, disciplineId } = await scene();
    const staff = await caller(['management']);
    expect((await create(UNKNOWN, staff, { ...TRAINING, disciplineId })).statusCode).toBe(404);
    await deletePerson(member.athleteId);
    const before = await snapshot();
    const response = await create(member.athleteId, staff, { ...TRAINING, disciplineId });
    expect(response.statusCode).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    [{ mark: 'rápido' }, 'invalid_mark'],
    [{ date: '2026-12-09' }, 'date_in_future'],
    [{ context: 'competition' }, 'competition_name_required'],
    [{ wind: 'muito' }, 'invalid_wind'],
    [{ disciplineId: UNKNOWN }, 'discipline_not_found'],
    [{ competitionName: 'Torneio' }, 'validation_failed'],
  ])('refuses %o with 400 %s, database unchanged', async (change, code) => {
    const { member, disciplineId } = await scene();
    const before = await snapshot();
    const response = await create(member.athleteId, member, {
      ...TRAINING,
      disciplineId,
      ...change,
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe(code);
    expect(await snapshot()).toEqual(before);
  });

  it('takes today in Rio Verde, not in UTC, as the latest date', async () => {
    const { member, disciplineId } = await scene();
    const response = await create(member.athleteId, member, {
      ...TRAINING,
      disciplineId,
      date: '2026-12-08',
    });
    expect(response.statusCode).toBe(201);
  });

  it('refuses a wind on a discipline that does not measure it (400 invalid_wind)', async () => {
    const { member } = await scene();
    const jump = await discipline({ measurement: 'distance', better: 'higher' });
    const response = await create(member.athleteId, member, {
      ...COMPETITION,
      mark: '5,20',
      disciplineId: jump,
    });
    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('invalid_wind');
  });

  it('refuses an inactive discipline (409 discipline_inactive), database unchanged', async () => {
    const { member } = await scene();
    const inactive = await discipline({ active: false });
    const before = await snapshot();
    const response = await create(member.athleteId, member, {
      ...TRAINING,
      disciplineId: inactive,
    });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('discipline_inactive');
    expect(await snapshot()).toEqual(before);
  });
});

describe('PATCH /personal-marks/:id (M7-D19)', () => {
  it('lets the family change its own mark, audited with before and after', async () => {
    const { member, guardian, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const response = await edit(id, guardian, { mark: '12,3', notes: 'Vento forte' });
    expect(response.statusCode).toBe(200);
    expect(response.json<Mark>()).toMatchObject({ mark: '12,3', markValue: 12_300 });
    const [audit] = await auditFor(id);
    expect(audit).toMatchObject({ action: 'personal_mark.update', actorUserId: guardian.userId });
    expect(audit!.changes).toEqual({
      athleteId: { before: member.athleteId, after: member.athleteId },
      mark: { before: '12"50', after: '12,3' },
      markValue: { before: 12_500, after: 12_300 },
      notes: { before: null, after: 'Vento forte' },
    });
  });

  it('refuses the family on a staff mark (403 mark_staff_entered), database unchanged', async () => {
    const { member, guardian, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'staff' });
    const before = await snapshot();
    for (const who of [member, guardian]) {
      const response = await edit(id, who, { mark: '12,3' });
      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('mark_staff_entered');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('lets a coach of the athlete and management change a family mark', async () => {
    const { member, coach, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    expect((await edit(id, coach, { mark: '12,4' })).statusCode).toBe(200);
    const response = await edit(id, await caller(['management']), { mark: '12,2' });
    expect(response.statusCode).toBe(200);
    // The author never changes.
    expect(response.json<Mark>().enteredAs).toBe('family');
  });

  it('answers 404 to a coach of another athlete and to another family: database unchanged', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const other = await f.athleteCaller();
    const before = await snapshot();
    for (const who of [await caller(['coach']), other]) {
      const response = await edit(id, who, { mark: '12,3' });
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('personal_mark_not_found');
    }
    expect((await edit(UNKNOWN, await caller(['admin']), { mark: '12,3' })).statusCode).toBe(404);
    expect((await edit(id, null, { mark: '12,3' })).statusCode).toBe(401);
    expect(await snapshot()).toEqual(before);
  });

  it('clears the competition data when the mark moves to the training context', async () => {
    const { member, disciplineId } = await scene();
    const created = await create(member.athleteId, member, { ...COMPETITION, disciplineId });
    const { id } = created.json<Mark>();
    const response = await edit(id, member, { context: 'training' });
    expect(response.statusCode).toBe(200);
    expect(response.json<Mark>()).toMatchObject({
      context: 'training',
      competitionName: null,
      level: null,
      city: null,
      state: null,
      position: null,
    });
  });

  it('refuses a competition without a name and a future date on the merged mark', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const before = await snapshot();
    const named = await edit(id, member, { context: 'competition' });
    expect(named.statusCode).toBe(400);
    expect(errorOf(named).code).toBe('competition_name_required');
    const future = await edit(id, member, { date: '2026-12-09' });
    expect(future.statusCode).toBe(400);
    expect(errorOf(future).code).toBe('date_in_future');
    expect(await snapshot()).toEqual(before);
  });

  it('reads the stored mark again with the measurement of a new discipline', async () => {
    const { member } = await scene();
    const jump = await discipline({ measurement: 'distance', better: 'higher' });
    const id = await insertMark(member.athleteId, jump, {
      markText: '5,20',
      markValue: '5200',
      enteredAs: 'family',
    });
    const timed = await discipline();
    const response = await edit(id, member, { disciplineId: timed });
    expect(response.statusCode).toBe(200);
    expect(response.json<Mark>().markValue).toBe(5200);
    expect(response.json<Mark>().discipline.measurement).toBe('time');
  });

  it.each([
    ['whose measurement cannot read the stored mark', {}, 'invalid_mark'],
    ['that measures no wind, keeping the stored one', { windMps: '1.2' }, 'invalid_wind'],
  ] as const)(
    'refuses moving to a discipline %s: database unchanged',
    async (_name, stored, code) => {
      const { member, disciplineId } = await scene();
      const id = await insertMark(member.athleteId, disciplineId, {
        enteredAs: 'family',
        ...stored,
      });
      const other = await discipline(
        code === 'invalid_mark' ? { measurement: 'distance', better: 'higher' } : {},
      );
      const before = await snapshot();
      const response = await edit(id, member, { disciplineId: other });
      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe(code);
      expect(await snapshot()).toEqual(before);
    },
  );

  it('refuses moving to an inactive discipline, but keeps editing a mark of one', async () => {
    const { member } = await scene();
    const inactive = await discipline({ active: false });
    const active = await discipline();
    const moved = await insertMark(member.athleteId, active, { enteredAs: 'family' });
    const response = await edit(moved, member, { disciplineId: inactive });
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('discipline_inactive');
    const kept = await insertMark(member.athleteId, inactive, { enteredAs: 'family' });
    expect((await edit(kept, member, { notes: 'Ok' })).statusCode).toBe(200);
  });

  it('writes and audits nothing when nothing changes', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const before = await markById(id);
    const response = await edit(id, member, { mark: '12"50' });
    expect(response.statusCode).toBe(200);
    expect(await markById(id)).toEqual(before);
    expect(await auditFor(id)).toEqual([]);
  });

  it('refuses an empty body (400)', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    expect((await edit(id, member, {})).statusCode).toBe(400);
  });
});

describe('DELETE /personal-marks/:id (M7-D19)', () => {
  it('lets the family delete its own mark, audited with what was removed', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const response = await erase(id, member);
    expect(response.statusCode).toBe(204);
    expect(await markById(id)).toBeUndefined();
    const [audit] = await auditFor(id);
    expect(audit).toMatchObject({ action: 'personal_mark.delete', actorUserId: member.userId });
    expect(audit!.changes).toMatchObject({
      athleteId: { before: member.athleteId, after: null },
      markValue: { before: 12_500, after: null },
    });
  });

  it('refuses the family on a staff mark and outsiders, database unchanged', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'staff' });
    const before = await snapshot();
    const refused = await erase(id, member);
    expect(refused.statusCode).toBe(403);
    expect(errorOf(refused).code).toBe('mark_staff_entered');
    expect((await erase(id, await caller(['coach']))).statusCode).toBe(404);
    expect((await erase(id, null)).statusCode).toBe(401);
    expect(await snapshot()).toEqual(before);
  });

  it('lets a coach of the athlete delete any mark', async () => {
    const { member, coach, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    expect((await erase(id, coach)).statusCode).toBe(204);
  });
});

describe('personal marks: locks', () => {
  it('parses the mark of a creation with the discipline as a change being committed leaves it', async () => {
    const { member, disciplineId } = await scene();
    const response = await racingCommit(
      gate,
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher', wind_measured = false
        where id = ${disciplineId}
      `,
      () => create(member.athleteId, member, { ...TRAINING, disciplineId, mark: '5,20 m' }),
    );
    expect(response.statusCode).toBe(201);
    expect(response.json<Mark>().markValue).toBe(5200);
  });

  it('parses the mark of an edit with the discipline as a change being committed leaves it', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const response = await racingCommit(
      gate,
      (sql) => sql`
        update disciplines set measurement = 'distance', better = 'higher'
        where id = ${disciplineId}
      `,
      () => edit(id, member, { mark: '5,20 m' }),
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<Mark>().markValue).toBe(5200);
  });

  it('refuses a family whose mark became a staff mark while it waited', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const response = await racingCommit(
      gate,
      (sql) => sql`update personal_marks set entered_as = 'staff' where id = ${id}`,
      () => erase(id, member),
    );
    expect(response.statusCode).toBe(403);
    expect(await markById(id)).toBeDefined();
  });

  it('audits what a delete really removed after an edit being committed', async () => {
    const { member, disciplineId } = await scene();
    const id = await insertMark(member.athleteId, disciplineId, { enteredAs: 'family' });
    const response = await racingCommit(
      gate,
      (sql) => sql`update personal_marks set notes = 'Corrigida' where id = ${id}`,
      () => erase(id, member),
    );
    expect(response.statusCode).toBe(204);
    const [audit] = await auditFor(id);
    expect(audit!.changes).toMatchObject({ notes: { before: 'Corrigida', after: null } });
  });
});
