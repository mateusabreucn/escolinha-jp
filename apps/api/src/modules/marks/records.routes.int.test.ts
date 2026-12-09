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
  athleteRecordHighlights,
  athletes,
  auditLogs,
  competitionResults,
  disciplines,
  eventParticipations,
  events,
  modalities,
  people,
  personalMarks,
  trainingFeedbacks,
  trainingItemResults,
  trainingItems,
  trainingMarkReviews,
  trainings,
} from '../../db/schema/index.js';

// Records, fastest speed, mark history, chart series and highlights (M7 spec §5 Marks,
// M7-D23 to D29; DEV-239).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'records');
const { call, caller } = f;

let modalityId: string;
let staff: Caller;
/** The disciplines of the default highlights, by their seed code. */
let defaults: string[];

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
  staff = await caller(['management']);
  defaults = [];
  // Inserted out of order: the order of the defaults is not the order of the rows.
  for (const [code, name, distanceM] of [
    ['run_5000', '5.000 m', 5000],
    ['run_100', '100 m', 100],
    ['run_3000', '3.000 m', 3000],
    ['run_400', '400 m', 400],
    ['run_1000', '1.000 m', 1000],
  ] as const) {
    await discipline({ code, name, distanceM });
  }
  for (const code of ['run_100', 'run_400', 'run_1000', 'run_3000', 'run_5000']) {
    const [row] = await db().select().from(disciplines).where(eq(disciplines.code, code));
    defaults.push(row!.id);
  }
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

const jump = () => discipline({ measurement: 'distance', better: 'higher' });

async function manual(
  athleteId: string,
  disciplineId: string,
  value: number,
  values: Partial<typeof personalMarks.$inferInsert> = {},
): Promise<string> {
  const competition = values.context === 'competition';
  const [row] = await db()
    .insert(personalMarks)
    .values({
      athleteId,
      disciplineId,
      date: '2026-11-20',
      context: 'training',
      markText: `m${value}`,
      markValue: String(value),
      enteredAs: 'family',
      createdBy: staff.userId,
      ...(competition ? { competitionName: 'Copa Goiás' } : {}),
      ...values,
    })
    .returning({ id: personalMarks.id });
  return row!.id;
}

interface EventOptions {
  startsAt?: Date;
  endsAt?: Date;
  title?: string;
  cancelled?: boolean;
}

async function event(options: EventOptions = {}): Promise<string> {
  const startsAt = options.startsAt ?? new Date('2026-10-10T12:00:00Z');
  const [row] = await db()
    .insert(events)
    .values({
      title: options.title ?? `Troféu ${randomUUID().slice(0, 8)}`,
      type: 'external_competition',
      startsAt,
      endsAt: options.endsAt ?? new Date(startsAt.getTime() + 3_600_000),
      createdBy: staff.userId,
      ...(options.cancelled
        ? { cancelledAt: NOW, cancelledBy: staff.userId, cancelReason: 'Chuva' }
        : {}),
    })
    .returning({ id: events.id });
  return row!.id;
}

/** A competition result of the athlete, on its own event. `value: null` has no mark. */
async function result(
  athleteId: string,
  disciplineId: string,
  value: number | null,
  options: EventOptions & Partial<typeof competitionResults.$inferInsert> = {},
): Promise<{ resultId: string; eventId: string }> {
  const { startsAt, endsAt, title, cancelled, ...values } = options;
  const eventId = await event({ startsAt, endsAt, title, cancelled });
  const [participation] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId })
    .returning({ id: eventParticipations.id });
  const [row] = await db()
    .insert(competitionResults)
    .values({
      participationId: participation!.id,
      disciplineId,
      phase: 'final',
      markText: value === null ? null : `r${value}`,
      markValue: value === null ? null : String(value),
      enteredAs: 'staff',
      createdBy: staff.userId,
      ...values,
    })
    .returning({ id: competitionResults.id });
  return { resultId: row!.id, eventId };
}

interface Training {
  feedbackId: string;
  assignmentId: string;
  trainingId: string;
  title: string;
  itemId: string;
  jumpItemId: string;
}

/**
 * An answered training of `date` assigned to the athlete: the timed item linked to `disciplineId`
 * with one repetition per value (`null` is an empty one).
 */
async function training(
  athleteId: string,
  disciplineId: string | null,
  values: (number | null)[],
  date = '2026-11-25',
  reuse?: { trainingId: string; itemId: string; jumpItemId: string },
): Promise<Training> {
  let base = reuse;
  if (!base) {
    const coach = await caller(['coach']);
    const created = await f.createTraining(coach);
    base = { trainingId: created.id, itemId: created.items.timed, jumpItemId: created.items.jump };
    await db().update(trainingItems).set({ disciplineId }).where(eq(trainingItems.id, base.itemId));
  }
  const assignmentId = await f.insertAssignment(base.trainingId, { athleteId }, { date });
  const [feedback] = await db()
    .insert(trainingFeedbacks)
    .values({ assignmentId, athleteId, completed: true })
    .returning({ id: trainingFeedbacks.id });
  await repetitions(feedback!.id, base.itemId, values);
  const [row] = await db().select().from(trainings).where(eq(trainings.id, base.trainingId));
  return { ...base, feedbackId: feedback!.id, assignmentId, title: row!.title };
}

async function repetitions(feedbackId: string, itemId: string, values: (number | null)[]) {
  await db()
    .insert(trainingItemResults)
    .values(
      values.map((value, index) => ({
        feedbackId,
        itemId,
        setNumber: index + 1,
        resultText: value === null ? null : `t${value}`,
        resultValue: value === null ? null : String(value),
      })),
    );
}

async function review(
  trained: { feedbackId: string; itemId: string },
  setNumber: number,
  originalValue: number,
  correctedValue: number | null = null,
) {
  await db()
    .insert(trainingMarkReviews)
    .values({
      feedbackId: trained.feedbackId,
      itemId: trained.itemId,
      setNumber,
      action: correctedValue === null ? 'exclude' : 'correct',
      originalValue: String(originalValue),
      correctedText: correctedValue === null ? null : `c${correctedValue}`,
      correctedValue: correctedValue === null ? null : String(correctedValue),
      reason: 'Cronometragem errada',
      reviewedBy: staff.userId,
    });
}

/** An athlete with a login, a guardian and a coach who coaches them. */
async function scene() {
  const member = await f.athleteCaller();
  const guardian = await f.guardianOf(member.athleteId);
  const coach = await caller(['coach']);
  const groupId = await f.createGroup(coach);
  await f.addMember(groupId, member.athleteId);
  return { member, guardian, coach, athleteId: member.athleteId };
}

async function deletePerson(athleteId: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, row!.personId));
}

interface Discipline {
  id: string;
  name: string;
  measurement: string;
}

interface RecordMark {
  value: number;
  mark: string;
  date: string;
  source: string;
  origin: string;
  title: string | null;
  timing: string | null;
  wind: number | null;
  enteredAs: string | null;
  corrected: boolean;
}

interface Records {
  speed: (RecordMark & { kmh: number; discipline: Discipline }) | null;
  highlights: { discipline: Discipline; record: RecordMark | null }[];
  records: { discipline: Discipline; record: RecordMark }[];
}

interface Entry extends RecordMark {
  discipline: Discipline;
  countsForRecords: boolean;
  resultId?: string;
  eventId?: string;
  phase?: string;
  personalMarkId?: string;
  level?: string | null;
  city?: string | null;
  state?: string | null;
  position?: number | null;
  notes?: string | null;
  canEdit?: boolean;
  feedbackId?: string;
  itemId?: string;
  setNumber?: number;
  typedMark?: string;
  typedValue?: number;
  reviewState?: string;
  reason?: string | null;
  canReview?: boolean;
}

interface Point {
  date: string;
  value: number;
  mark: string;
  origin: string;
  source: string;
  corrected: boolean;
  record: boolean;
}

interface Marks {
  marks: Entry[];
  series: Point[];
  canAddMark: boolean;
}

const getRecords = (athleteId: string, who: Caller | null, query = '') =>
  call('GET', `/api/athletes/${athleteId}/records${query}`, who);
const getMarks = (athleteId: string, who: Caller | null, query = '') =>
  call('GET', `/api/athletes/${athleteId}/marks${query}`, who);
const putHighlights = (athleteId: string, who: Caller | null, disciplineIds: unknown) =>
  call('PUT', `/api/athletes/${athleteId}/record-highlights`, who, { disciplineIds });

async function records(athleteId: string, query = '', who: Caller = staff): Promise<Records> {
  const response = await getRecords(athleteId, who, query);
  expect(response.statusCode).toBe(200);
  return response.json<Records>();
}

async function marks(athleteId: string, query = '', who: Caller = staff): Promise<Marks> {
  const response = await getMarks(athleteId, who, query);
  expect(response.statusCode).toBe(200);
  return response.json<Marks>();
}

const recordOf = (view: Records, disciplineId: string) =>
  view.records.find((row) => row.discipline.id === disciplineId)?.record;
const valuesOf = (view: Marks) => view.marks.map((mark) => mark.value).sort((a, b) => a - b);

const highlightRows = (athleteId: string) =>
  db()
    .select()
    .from(athleteRecordHighlights)
    .where(eq(athleteRecordHighlights.athleteId, athleteId))
    .orderBy(asc(athleteRecordHighlights.position));

describe('who reads and who picks highlights (M7-D26, D28)', () => {
  it('answers 401 without a session and writes nothing', async () => {
    const { athleteId } = await scene();
    expect((await getRecords(athleteId, null)).statusCode).toBe(401);
    expect((await getMarks(athleteId, null)).statusCode).toBe(401);
    expect((await putHighlights(athleteId, null, [defaults[0]])).statusCode).toBe(401);
    expect(await highlightRows(athleteId)).toEqual([]);
  });

  it('lets the athlete, a guardian, staff, admin and a coach of the athlete read', async () => {
    const s = await scene();
    for (const who of [s.member, s.guardian, s.coach, staff, await caller(['admin'])]) {
      expect((await getRecords(s.athleteId, who)).statusCode).toBe(200);
      expect((await getMarks(s.athleteId, who)).statusCode).toBe(200);
    }
  });

  it('answers 404 to another family and to a coach of other athletes', async () => {
    const { athleteId } = await scene();
    const other = await scene();
    for (const who of [other.member, other.guardian, other.coach]) {
      for (const response of [
        await getRecords(athleteId, who),
        await getMarks(athleteId, who),
        await putHighlights(athleteId, who, [defaults[0]]),
      ]) {
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('athlete_not_found');
      }
    }
    expect(await highlightRows(athleteId)).toEqual([]);
  });

  it('answers 404 for an unknown athlete and for a deleted person, staff included', async () => {
    const { athleteId } = await scene();
    await manual(athleteId, defaults[0]!, 12_500);
    await deletePerson(athleteId);
    for (const id of [athleteId, UNKNOWN]) {
      for (const response of [
        await getRecords(id, staff),
        await getMarks(id, staff),
        await putHighlights(id, staff, [defaults[0]]),
      ]) {
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('athlete_not_found');
      }
    }
    expect(await highlightRows(athleteId)).toEqual([]);
  });

  it('lets a coach of the athlete read but not pick highlights', async () => {
    const s = await scene();
    const response = await putHighlights(s.athleteId, s.coach, [defaults[0]]);
    expect(response.statusCode).toBe(403);
    expect(await highlightRows(s.athleteId)).toEqual([]);
  });

  it('marks both reads as never cached', async () => {
    const { athleteId } = await scene();
    expect((await getRecords(athleteId, staff)).headers['cache-control']).toBe('no-store');
    expect((await getMarks(athleteId, staff)).headers['cache-control']).toBe('no-store');
  });

  it('shows a coach of the athlete the training marks of another coach', async () => {
    const s = await scene();
    const disciplineId = await discipline();
    const trained = await training(s.athleteId, disciplineId, [12_500]);
    expect(recordOf(await records(s.athleteId, '', s.coach), disciplineId)).toMatchObject({
      value: 12_500,
      title: trained.title,
    });
  });
});

describe('the three sources of a mark (M7-D23, D24)', () => {
  it('combines a competition result, a manual mark and a training repetition', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline({ windMeasured: true });
    const competed = await result(athleteId, disciplineId, 12_700, {
      title: 'Troféu Rio Verde',
      startsAt: new Date('2026-10-10T12:00:00Z'),
      windMps: '1.8',
      timing: 'electronic',
    });
    const typed = await manual(athleteId, disciplineId, 12_600, {
      date: '2026-11-02',
      context: 'competition',
      competitionName: 'Copa Goiás',
      level: 'state',
      city: 'Goiânia',
      state: 'GO',
      position: 2,
      notes: 'Pista molhada',
      timing: 'manual',
      windMps: '-0.4',
    });
    const trained = await training(athleteId, disciplineId, [12_900], '2026-11-25');

    const view = await marks(athleteId);
    expect(view.marks).toEqual([
      {
        source: 'training',
        discipline: { id: disciplineId, name: expect.any(String) as string, measurement: 'time' },
        value: 12_900,
        mark: 't12900',
        date: '2026-11-25',
        origin: 'training',
        title: trained.title,
        timing: 'manual',
        wind: null,
        enteredAs: null,
        corrected: false,
        countsForRecords: true,
        feedbackId: trained.feedbackId,
        itemId: trained.itemId,
        setNumber: 1,
        typedMark: 't12900',
        typedValue: 12_900,
        reviewState: 'counted',
        reason: null,
        canReview: true,
      },
      {
        source: 'personal_mark',
        discipline: expect.any(Object) as Discipline,
        value: 12_600,
        mark: 'm12600',
        date: '2026-11-02',
        origin: 'competition',
        title: 'Copa Goiás',
        timing: 'manual',
        wind: -0.4,
        enteredAs: 'family',
        corrected: false,
        countsForRecords: true,
        personalMarkId: typed,
        level: 'state',
        city: 'Goiânia',
        state: 'GO',
        position: 2,
        notes: 'Pista molhada',
        canEdit: true,
      },
      {
        source: 'competition_result',
        discipline: expect.any(Object) as Discipline,
        value: 12_700,
        mark: 'r12700',
        date: '2026-10-10',
        origin: 'competition',
        title: 'Troféu Rio Verde',
        timing: 'electronic',
        wind: 1.8,
        enteredAs: 'staff',
        corrected: false,
        countsForRecords: true,
        resultId: competed.resultId,
        eventId: competed.eventId,
        phase: 'final',
      },
    ]);
    expect(recordOf(await records(athleteId), disciplineId)).toEqual({
      value: 12_600,
      mark: 'm12600',
      date: '2026-11-02',
      source: 'personal_mark',
      origin: 'competition',
      title: 'Copa Goiás',
      timing: 'manual',
      wind: -0.4,
      enteredAs: 'family',
      corrected: false,
    });
  });

  it('lets each source hold the record', async () => {
    const { athleteId } = await scene();
    const [byResult, byManual, byTraining] = [
      await discipline(),
      await discipline(),
      await discipline(),
    ];
    for (const [id, winner] of [
      [byResult, 'result'],
      [byManual, 'manual'],
      [byTraining, 'training'],
    ] as const) {
      await result(athleteId, id, winner === 'result' ? 11_000 : 12_000);
      await manual(athleteId, id, winner === 'manual' ? 11_000 : 12_000);
      await training(athleteId, id, [winner === 'training' ? 11_000 : 12_000]);
    }
    const view = await records(athleteId);
    expect(recordOf(view, byResult)?.source).toBe('competition_result');
    expect(recordOf(view, byManual)?.source).toBe('personal_mark');
    expect(recordOf(view, byTraining)?.source).toBe('training');
  });

  it('dates a competition result by the day the event starts in Rio Verde', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    // 22:30 of 10 October in Rio Verde.
    await result(athleteId, disciplineId, 12_000, {
      startsAt: new Date('2026-10-11T01:30:00Z'),
    });
    expect(recordOf(await records(athleteId), disciplineId)?.date).toBe('2026-10-10');
  });

  it('leaves out results without a mark', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, null, { status: 'dnf' });
    await result(athleteId, disciplineId, null, { status: 'dns' });
    await result(athleteId, disciplineId, null, { status: 'dq' });
    await result(athleteId, disciplineId, null, { position: 1 });
    expect((await marks(athleteId)).marks).toEqual([]);
    expect((await records(athleteId)).records).toEqual([]);
  });

  it('never counts a cancelled event', async () => {
    const { athleteId } = await scene();
    await result(athleteId, defaults[0]!, 11_000, { cancelled: true });
    await result(athleteId, defaults[0]!, 13_000);
    const view = await records(athleteId);
    expect(recordOf(view, defaults[0]!)?.value).toBe(13_000);
    expect(view.speed?.value).toBe(13_000);
    expect(valuesOf(await marks(athleteId))).toEqual([13_000]);
  });

  it('lists a relay mark but never counts it', async () => {
    const { athleteId } = await scene();
    // A distance on a relay is refused by the catalogue; even then it would not count.
    const relay = await discipline({ kind: 'relay', distanceM: 400 });
    await result(athleteId, relay, 45_000);
    await manual(athleteId, relay, 46_000);
    const view = await records(athleteId);
    expect(view.records).toEqual([]);
    expect(view.speed).toBeNull();
    const history = await marks(athleteId, `?disciplineId=${relay}`);
    expect(history.marks.map((mark) => mark.countsForRecords)).toEqual([false, false]);
    expect(history.series).toEqual([]);
  });

  it('counts only repetitions with a value of items linked to a discipline', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    const trained = await training(athleteId, disciplineId, [null, 12_500]);
    // The jump item is not linked.
    await repetitions(trained.feedbackId, trained.jumpItemId, [5_200]);
    await training(athleteId, null, [9_000]);
    expect(valuesOf(await marks(athleteId))).toEqual([12_500]);
    expect((await records(athleteId)).records).toHaveLength(1);
  });

  it('never mixes in the marks of another athlete', async () => {
    const mine = await scene();
    const other = await scene();
    const disciplineId = await discipline({ distanceM: 100 });
    await result(other.athleteId, disciplineId, 10_000);
    await manual(other.athleteId, disciplineId, 10_100);
    await training(other.athleteId, disciplineId, [10_200]);
    await db()
      .insert(athleteRecordHighlights)
      .values({ athleteId: other.athleteId, disciplineId, position: 1 });
    await manual(mine.athleteId, disciplineId, 13_000);

    expect(valuesOf(await marks(mine.athleteId))).toEqual([13_000]);
    const view = await records(mine.athleteId);
    expect(recordOf(view, disciplineId)?.value).toBe(13_000);
    expect(view.speed?.value).toBe(13_000);
    expect(view.highlights.map((row) => row.discipline.id)).toEqual(defaults);
  });
});

describe('staff reviews of training marks (M7-D22)', () => {
  it('leaves an excluded repetition out and lists it as not counting', async () => {
    const { athleteId, member } = await scene();
    const disciplineId = await discipline({ distanceM: 100 });
    const trained = await training(athleteId, disciplineId, [11_000, 12_500]);
    await review(trained, 1, 11_000);

    const view = await records(athleteId);
    expect(recordOf(view, disciplineId)?.value).toBe(12_500);
    expect(view.speed?.value).toBe(12_500);
    for (const who of [staff, member]) {
      const history = await marks(athleteId, `?disciplineId=${disciplineId}`, who);
      expect(history.marks.find((mark) => mark.setNumber === 1)).toMatchObject({
        value: 11_000,
        mark: 't11000',
        countsForRecords: false,
        corrected: false,
        reviewState: 'excluded',
      });
      expect(history.series.map((point) => point.value)).toEqual([12_500]);
    }
  });

  it('counts the corrected value, labelled, and keeps what the athlete typed', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    const trained = await training(athleteId, disciplineId, [11_000, 12_500]);
    await review(trained, 1, 11_000, 13_000);
    await review(trained, 2, 12_500, 12_000);

    expect(recordOf(await records(athleteId), disciplineId)).toMatchObject({
      value: 12_000,
      mark: 'c12000',
      corrected: true,
    });
    const history = await marks(athleteId, `?disciplineId=${disciplineId}`);
    expect(history.marks.find((mark) => mark.setNumber === 1)).toMatchObject({
      value: 13_000,
      mark: 'c13000',
      typedMark: 't11000',
      typedValue: 11_000,
      corrected: true,
      countsForRecords: true,
      reviewState: 'corrected',
      reason: 'Cronometragem errada',
    });
    expect(history.series).toMatchObject([{ value: 12_000, mark: 'c12000', corrected: true }]);
  });

  it('counts the new value once the review lapses; only reviewers are told', async () => {
    const s = await scene();
    const disciplineId = await discipline();
    const trained = await training(s.athleteId, disciplineId, [11_000]);
    // Reviewed when the repetition held another value.
    await review(trained, 1, 12_000);

    expect(recordOf(await records(s.athleteId), disciplineId)).toMatchObject({
      value: 11_000,
      corrected: false,
    });
    for (const who of [staff, s.coach]) {
      expect((await marks(s.athleteId, '', who)).marks[0]).toMatchObject({
        reviewState: 'lapsed',
        reason: 'Cronometragem errada',
        countsForRecords: true,
        canReview: true,
      });
    }
    for (const who of [s.member, s.guardian]) {
      expect((await marks(s.athleteId, '', who)).marks[0]).toMatchObject({
        reviewState: 'counted',
        reason: null,
        canReview: false,
      });
    }
  });

  it('never tells the family why a mark was excluded or corrected', async () => {
    const s = await scene();
    const disciplineId = await discipline();
    const trained = await training(s.athleteId, disciplineId, [11_000, 12_000]);
    await review(trained, 1, 11_000);
    await review(trained, 2, 12_000, 12_100);
    for (const who of [s.member, s.guardian]) {
      const response = await getMarks(s.athleteId, who);
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain('Cronometragem errada');
    }
  });

  it('applies a review only to its own repetition: set, item and answer', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    const first = await training(athleteId, disciplineId, [11_000, 11_000], '2026-11-20');
    await db()
      .update(trainingItems)
      .set({ disciplineId, resultMeasurement: 'time' })
      .where(eq(trainingItems.id, first.jumpItemId));
    await repetitions(first.feedbackId, first.jumpItemId, [11_000]);
    await training(athleteId, disciplineId, [11_000], '2026-11-21', first);
    await review(first, 1, 11_000);

    const history = await marks(athleteId);
    const excluded = history.marks.filter((mark) => !mark.countsForRecords);
    expect(excluded).toMatchObject([
      { feedbackId: first.feedbackId, itemId: first.itemId, setNumber: 1 },
    ]);
    expect(history.marks).toHaveLength(4);
  });
});

describe('records (M7-D23)', () => {
  it('takes the highest value when higher is better', async () => {
    const { athleteId } = await scene();
    const disciplineId = await jump();
    await manual(athleteId, disciplineId, 5_200);
    await manual(athleteId, disciplineId, 5_600);
    await manual(athleteId, disciplineId, 5_100);
    expect(recordOf(await records(athleteId), disciplineId)?.value).toBe(5_600);
  });

  it('keeps the earliest of two equal marks', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, 12_000, { startsAt: new Date('2026-10-10T12:00:00Z') });
    await manual(athleteId, disciplineId, 12_000, { date: '2026-09-01' });
    expect(recordOf(await records(athleteId), disciplineId)?.date).toBe('2026-09-01');
  });

  it('keeps the competition mark of two equal ones of the same day', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await manual(athleteId, disciplineId, 12_000, { date: '2026-11-20' });
    await manual(athleteId, disciplineId, 12_000, { date: '2026-11-20', context: 'competition' });
    expect(recordOf(await records(athleteId), disciplineId)?.origin).toBe('competition');
    expect((await marks(athleteId, `?disciplineId=${disciplineId}`)).series).toMatchObject([
      { origin: 'competition', record: true },
    ]);
  });

  it('lists every discipline with a counted mark, by distance and then by name', async () => {
    const { athleteId } = await scene();
    const field = await discipline({
      name: 'Zzz salto',
      measurement: 'distance',
      better: 'higher',
    });
    const hurdles = await discipline({ name: 'Aaa barreiras' });
    const long = await discipline({ name: 'Aaa 2.000 m', distanceM: 2000 });
    const short = await discipline({ name: 'Zzz 150 m', distanceM: 150 });
    // Inactive disciplines keep their records.
    const retired = await discipline({ name: 'Mmm antiga', active: false });
    for (const id of [field, hurdles, long, short, retired]) await manual(athleteId, id, 5_000);
    expect((await records(athleteId)).records.map((row) => row.discipline.id)).toEqual([
      short,
      long,
      hurdles,
      retired,
      field,
    ]);
  });

  it('answers empty records for an athlete without marks', async () => {
    const { athleteId } = await scene();
    const view = await records(athleteId);
    expect(view).toMatchObject({ speed: null, records: [] });
  });
});

describe('"Velocidade mais rápida" (M7-D25)', () => {
  it('takes the best average speed, not the lowest time', async () => {
    const { athleteId } = await scene();
    const sprint = await discipline({ name: '100 metros', distanceM: 100 });
    const long = await discipline({ name: '1000 metros', distanceM: 1000 });
    await manual(athleteId, sprint, 13_100, { date: '2026-11-01' });
    await manual(athleteId, long, 120_000, { date: '2026-11-02' }); // 30 km/h
    const view = await records(athleteId);
    expect(view.speed).toMatchObject({
      kmh: 30,
      value: 120_000,
      mark: 'm120000',
      date: '2026-11-02',
      discipline: { id: long, name: '1000 metros', measurement: 'time' },
    });
  });

  it('ignores disciplines without a flat distance', async () => {
    const { athleteId } = await scene();
    const hurdles = await discipline();
    await manual(athleteId, hurdles, 5_000);
    expect((await records(athleteId)).speed).toBeNull();
  });

  it('breaks a speed tie by the earliest date, then competition', async () => {
    const { athleteId } = await scene();
    const sprint = await discipline({ distanceM: 100 });
    const double = await discipline({ distanceM: 200 });
    await manual(athleteId, sprint, 12_000, { date: '2026-11-10' });
    await manual(athleteId, double, 24_000, { date: '2026-11-05' });
    expect((await records(athleteId)).speed?.date).toBe('2026-11-05');
    await manual(athleteId, sprint, 12_000, { date: '2026-11-05', context: 'competition' });
    expect((await records(athleteId)).speed?.origin).toBe('competition');
  });
});

describe('the origin filter (M7-D23)', () => {
  /** Training marks beat the competition ones, so the filter changes every answer. */
  async function mixed() {
    const { athleteId } = await scene();
    const disciplineId = defaults[0]!;
    await training(athleteId, disciplineId, [11_000]);
    await manual(athleteId, disciplineId, 11_500, { date: '2026-11-21' });
    await manual(athleteId, disciplineId, 12_500, { date: '2026-11-22', context: 'competition' });
    await result(athleteId, disciplineId, 13_000);
    const trainingOnly = await discipline();
    await manual(athleteId, trainingOnly, 20_000);
    return { athleteId, disciplineId, trainingOnly };
  }

  it('counts everything by default and with origin=all', async () => {
    const { athleteId, disciplineId } = await mixed();
    for (const query of ['', '?origin=all']) {
      const view = await records(athleteId, query);
      expect(recordOf(view, disciplineId)?.value).toBe(11_000);
      expect(view.speed?.value).toBe(11_000);
      expect(view.highlights[0]?.record?.value).toBe(11_000);
      expect(view.records).toHaveLength(2);
      expect((await marks(athleteId, query)).marks).toHaveLength(5);
    }
  });

  it('keeps only competition marks with origin=competition', async () => {
    const { athleteId, disciplineId } = await mixed();
    const view = await records(athleteId, '?origin=competition');
    expect(recordOf(view, disciplineId)?.value).toBe(12_500);
    expect(view.speed?.value).toBe(12_500);
    expect(view.highlights[0]?.record?.value).toBe(12_500);
    expect(view.records.map((row) => row.discipline.id)).toEqual([disciplineId]);
    expect(valuesOf(await marks(athleteId, '?origin=competition'))).toEqual([12_500, 13_000]);
    const chart = await marks(athleteId, `?disciplineId=${disciplineId}&origin=competition`);
    expect(chart.series.map((point) => [point.value, point.record])).toEqual([
      [13_000, false],
      [12_500, true],
    ]);
  });

  it('refuses another origin', async () => {
    const { athleteId } = await scene();
    expect((await getRecords(athleteId, staff, '?origin=training')).statusCode).toBe(400);
    expect((await getMarks(athleteId, staff, '?origin=other')).statusCode).toBe(400);
  });
});

describe('the history and the chart (M7-D29)', () => {
  it('filters by discipline, for every source', async () => {
    const { athleteId } = await scene();
    const wanted = await discipline();
    const other = await discipline();
    for (const [id, value] of [
      [wanted, 1_000],
      [other, 2_000],
    ] as const) {
      await result(athleteId, id, value + 1);
      await manual(athleteId, id, value + 2);
      await training(athleteId, id, [value + 3]);
    }
    expect(valuesOf(await marks(athleteId, `?disciplineId=${wanted}`))).toEqual([
      1_001, 1_002, 1_003,
    ]);
  });

  it('filters by date, both ends included', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    for (const [date, value] of [
      ['2026-11-01', 1_000],
      ['2026-11-02', 2_000],
      ['2026-11-03', 3_000],
      ['2026-11-04', 4_000],
    ] as const) {
      await manual(athleteId, disciplineId, value, { date });
    }
    const view = await marks(
      athleteId,
      `?disciplineId=${disciplineId}&from=2026-11-02&to=2026-11-03`,
    );
    expect(view.marks.map((mark) => mark.date)).toEqual(['2026-11-03', '2026-11-02']);
    expect(view.series.map((point) => point.date)).toEqual(['2026-11-02', '2026-11-03']);
    // The record is over every date, so no point of this window is it.
    expect(view.series.map((point) => point.record)).toEqual([false, false]);
  });

  it('draws one point per day, the best of it, and marks the record', async () => {
    const { athleteId } = await scene();
    const disciplineId = await jump();
    await manual(athleteId, disciplineId, 5_100, { date: '2026-11-10' });
    await manual(athleteId, disciplineId, 5_400, { date: '2026-11-10' });
    await result(athleteId, disciplineId, 5_300, { startsAt: new Date('2026-11-20T12:00:00Z') });
    const view = await marks(athleteId, `?disciplineId=${disciplineId}`);
    expect(view.series).toEqual([
      {
        date: '2026-11-10',
        value: 5_400,
        mark: 'm5400',
        origin: 'training',
        source: 'personal_mark',
        corrected: false,
        record: true,
      },
      {
        date: '2026-11-20',
        value: 5_300,
        mark: 'r5300',
        origin: 'competition',
        source: 'competition_result',
        corrected: false,
        record: false,
      },
    ]);
  });

  it('charts the last 12 months by default while the history keeps every mark', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await manual(athleteId, disciplineId, 10_000, { date: '2025-12-07' });
    await manual(athleteId, disciplineId, 12_000, { date: '2025-12-08' });
    const view = await marks(athleteId, `?disciplineId=${disciplineId}`);
    expect(view.marks).toHaveLength(2);
    expect(view.series).toMatchObject([{ date: '2025-12-08', record: false }]);

    const wider = await marks(athleteId, `?disciplineId=${disciplineId}&from=2025-01-01`);
    expect(wider.series.map((point) => point.date)).toEqual(['2025-12-07', '2025-12-08']);
    // With only `to`, the 12 months end there.
    const earlier = await marks(athleteId, `?disciplineId=${disciplineId}&to=2025-12-07`);
    expect(earlier.series.map((point) => point.date)).toEqual(['2025-12-07']);
  });

  it('has no chart without a discipline', async () => {
    const { athleteId } = await scene();
    await manual(athleteId, defaults[0]!, 12_000);
    expect((await marks(athleteId)).series).toEqual([]);
  });

  it('says what the caller may change', async () => {
    const s = await scene();
    const disciplineId = await discipline();
    await manual(s.athleteId, disciplineId, 12_000, { enteredAs: 'family' });
    await manual(s.athleteId, disciplineId, 13_000, { enteredAs: 'staff' });
    const editable = async (who: Caller) => {
      const view = await marks(s.athleteId, '', who);
      const byValue = new Map(view.marks.map((mark) => [mark.value, mark.canEdit]));
      return [view.canAddMark, byValue.get(12_000), byValue.get(13_000)];
    };
    expect(await editable(s.member)).toEqual([true, true, false]);
    expect(await editable(s.guardian)).toEqual([true, true, false]);
    expect(await editable(s.coach)).toEqual([true, true, true]);
    expect(await editable(staff)).toEqual([true, true, true]);
  });

  it('refuses a filter that is not a date or an id', async () => {
    const { athleteId } = await scene();
    for (const query of ['?from=2026-13-01', '?to=ontem', '?disciplineId=100m']) {
      expect((await getMarks(athleteId, staff, query)).statusCode).toBe(400);
    }
  });
});

describe('the result date of a multi-day competition (DEV-255)', () => {
  // Rio Verde 10 to 12 October 2026.
  const MULTI_DAY = {
    startsAt: new Date('2026-10-10T12:00:00Z'),
    endsAt: new Date('2026-10-12T20:00:00Z'),
  };

  it('dates the record, the history and the chart by the result date, not the first day', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, 12_000, { ...MULTI_DAY, resultDate: '2026-10-12' });

    expect(recordOf(await records(athleteId), disciplineId)?.date).toBe('2026-10-12');
    const view = await marks(athleteId, `?disciplineId=${disciplineId}`);
    expect(view.marks.map((mark) => mark.date)).toEqual(['2026-10-12']);
    expect(view.series.map((point) => point.date)).toEqual(['2026-10-12']);
  });

  it('keeps the first day for a result with no date', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, 12_000, { ...MULTI_DAY });

    expect(recordOf(await records(athleteId), disciplineId)?.date).toBe('2026-10-10');
    const view = await marks(athleteId, `?disciplineId=${disciplineId}`);
    expect(view.marks.map((mark) => mark.date)).toEqual(['2026-10-10']);
  });

  it('filters the history by the result date', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, 12_000, { ...MULTI_DAY, resultDate: '2026-10-12' });

    const first = await marks(athleteId, `?disciplineId=${disciplineId}&to=2026-10-11`);
    const last = await marks(athleteId, `?disciplineId=${disciplineId}&from=2026-10-12`);
    expect(first.marks).toHaveLength(0);
    expect(last.marks).toHaveLength(1);
  });

  it('keeps the earliest date on a tie by the result date', async () => {
    const { athleteId } = await scene();
    const disciplineId = await discipline();
    await result(athleteId, disciplineId, 12_000, { ...MULTI_DAY, resultDate: '2026-10-12' });
    await manual(athleteId, disciplineId, 12_000, { date: '2026-10-11' });

    expect(recordOf(await records(athleteId), disciplineId)?.date).toBe('2026-10-11');
  });
});

describe('highlighted disciplines (M7-D26)', () => {
  const highlighted = async (athleteId: string) =>
    (await records(athleteId)).highlights.map((row) => row.discipline.id);

  it('shows 100 m, 400 m, 1.000 m, 3.000 m and 5.000 m while none was chosen', async () => {
    const { athleteId } = await scene();
    await manual(athleteId, defaults[1]!, 60_000);
    const view = await records(athleteId);
    expect(view.highlights.map((row) => row.discipline.id)).toEqual(defaults);
    expect(view.highlights.map((row) => row.record?.value ?? null)).toEqual([
      null,
      60_000,
      null,
      null,
      null,
    ]);
  });

  it('lets the athlete, a guardian and staff choose them, in order, and replace them', async () => {
    const s = await scene();
    const own = await discipline();
    for (const [who, chosen] of [
      [s.member, [own, defaults[2]!]],
      [s.guardian, [defaults[2]!, own]],
      [staff, [own]],
      [await caller(['admin']), [defaults[4]!, own]],
    ] as const) {
      const response = await putHighlights(s.athleteId, who, chosen);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ disciplineIds: chosen });
      expect(await highlighted(s.athleteId)).toEqual(chosen);
    }
  });

  it('goes back to the defaults when the list is emptied', async () => {
    const s = await scene();
    await putHighlights(s.athleteId, s.member, [defaults[4]]);
    expect((await putHighlights(s.athleteId, s.member, [])).statusCode).toBe(200);
    expect(await highlighted(s.athleteId)).toEqual(defaults);
  });

  it('accepts 8 and refuses 9, repeated or malformed ones', async () => {
    const s = await scene();
    const nine = [...defaults];
    while (nine.length < 9) nine.push(await discipline());
    expect((await putHighlights(s.athleteId, s.member, nine.slice(0, 8))).statusCode).toBe(200);
    const before = await highlightRows(s.athleteId);
    for (const body of [
      nine,
      [nine[0], nine[0]],
      [nine[0], nine[0]!.toUpperCase()],
      ['100m'],
      undefined,
    ]) {
      const response = await putHighlights(s.athleteId, s.member, body);
      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('validation_failed');
    }
    expect(await highlightRows(s.athleteId)).toEqual(before);
  });

  it('refuses an unknown or inactive discipline and keeps what was there', async () => {
    const s = await scene();
    await putHighlights(s.athleteId, s.member, [defaults[0]]);
    const before = await highlightRows(s.athleteId);
    const unknown = await putHighlights(s.athleteId, s.member, [defaults[1], UNKNOWN]);
    expect(unknown.statusCode).toBe(400);
    expect(errorOf(unknown).code).toBe('discipline_not_found');
    const inactive = await putHighlights(s.athleteId, s.member, [
      defaults[1],
      await discipline({ active: false }),
    ]);
    expect(inactive.statusCode).toBe(409);
    expect(errorOf(inactive).code).toBe('discipline_inactive');
    expect(await highlightRows(s.athleteId)).toEqual(before);
  });

  it('stops showing a highlight whose discipline was deactivated, keeping its record', async () => {
    const s = await scene();
    const retiring = await discipline();
    await manual(s.athleteId, retiring, 12_000);
    await putHighlights(s.athleteId, s.member, [retiring, defaults[0]]);
    await db().update(disciplines).set({ active: false }).where(eq(disciplines.id, retiring));
    const view = await records(s.athleteId);
    expect(view.highlights.map((row) => row.discipline.id)).toEqual([defaults[0]]);
    expect(recordOf(view, retiring)?.value).toBe(12_000);
    // Having chosen, an athlete with no active highlight left does not get the defaults.
    await putHighlights(s.athleteId, s.member, [defaults[0]]);
    await db()
      .update(athleteRecordHighlights)
      .set({ disciplineId: retiring })
      .where(eq(athleteRecordHighlights.athleteId, s.athleteId));
    expect(await highlighted(s.athleteId)).toEqual([]);
  });

  it('skips a default discipline that was deactivated', async () => {
    const s = await scene();
    const retired = eq(disciplines.id, defaults[3]!);
    await db().update(disciplines).set({ active: false }).where(retired);
    try {
      expect(await highlighted(s.athleteId)).toEqual(defaults.filter((id) => id !== defaults[3]));
    } finally {
      await db().update(disciplines).set({ active: true }).where(retired);
    }
  });

  it('is not audited (M7-D38)', async () => {
    const s = await scene();
    const before = await db().select().from(auditLogs);
    expect((await putHighlights(s.athleteId, s.member, [defaults[0]])).statusCode).toBe(200);
    expect(await db().select().from(auditLogs)).toHaveLength(before.length);
  });

  it('waits for another change of the same athlete’s highlights', async () => {
    const s = await scene();
    const response = await racingCommit(
      gate,
      async (sql) => {
        await sql`select id from athletes where id = ${s.athleteId} for no key update`;
        await sql`insert into athlete_record_highlights (athlete_id, discipline_id, position)
          values (${s.athleteId}, ${defaults[0]!}, 1)`;
      },
      () => putHighlights(s.athleteId, s.member, [defaults[0]]),
    );
    expect(response.statusCode).toBe(200);
    expect(await highlightRows(s.athleteId)).toHaveLength(1);
  });

  it('waits for a deactivation in flight before accepting a discipline', async () => {
    const s = await scene();
    const retiring = await discipline();
    const response = await racingCommit(
      gate,
      (sql) => sql`update disciplines set active = false where id = ${retiring}`,
      () => putHighlights(s.athleteId, s.member, [retiring]),
    );
    expect(response.statusCode).toBe(409);
    expect(await highlightRows(s.athleteId)).toEqual([]);
  });
});
