import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attendanceFixtures, type SessionBody } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  attendanceMonthReopenings,
  eventParticipations,
  events,
  foundationSettings,
  groupMembers,
  groups,
  people,
} from '../../db/schema/index.js';

// The athlete's month, the report and its CSV (M6-D15, D17, D18, D19, D20, D25; M6 spec §5).
// Every number comes from the shared rules; these tests pin what the routes send.

/** 12:00 in Rio Verde on 2026-12-01: November is still open. */
const READ_AT = new Date('2026-12-01T15:00:00Z');
const MONTH = '2026-11';

/** Any string, typed for object literals (`expect.any` returns `any`). */
const anyString: string = expect.any(String) as string;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let clock = READ_AT;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-freq');
const { call, caller, mark } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
});

beforeEach(() => {
  clock = READ_AT;
});

afterEach(async () => {
  await db().delete(attendanceMonthReopenings);
  await db().delete(foundationSettings);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Shapes

type Status = 'present' | 'absent' | 'excused';

interface SummaryBody {
  present: number;
  absent: number;
  excused: number;
  expectedDays: number;
  percentage: number | null;
  belowThreshold: boolean;
}

interface AthleteMonthBody {
  athlete: { id: string; fullName: string };
  month: string;
  summary: SummaryBody;
  days: {
    date: string;
    status: Status | null;
    sessions: {
      sessionId: string;
      assignmentId: string;
      training: { id: string; title: string };
      group: { id: string; name: string } | null;
      startTime: string | null;
      endTime: string | null;
      status: Status | null;
      effectiveStatus: Status | null;
      note: string | null;
      justification: 'accepted' | 'pending' | null;
    }[];
  }[];
}

interface ReportRow extends Omit<SummaryBody, never> {
  athlete: { id: string; fullName: string };
  groups: { id: string; name: string }[];
  incompleteSessions: number;
  pendingJustifications: number;
}

interface ReportBody {
  month: string;
  threshold: number;
  minDays: number;
  rows: ReportRow[];
}

// Fixtures

let nameCounter = 0;

/** A coached group whose `count` members train on the dates given; names sort as created. */
async function team(count: number, coach?: Caller) {
  const owner = coach ?? (await caller(['coach']));
  const groupId = await f.createGroup(owner);
  const members: string[] = [];
  for (let index = 0; index < count; index++) {
    const id = await f.createAthlete();
    await f.addMember(groupId, id, '2026-10-01');
    await rename(id, `Atleta ${String(nameCounter++).padStart(4, '0')}`);
    members.push(id);
  }
  const training = await f.createTraining(owner);
  return { coach: owner, groupId, members, training };
}

async function rename(athleteId: string, fullName: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ fullName }).where(eq(people.id, row!.personId));
}

/** Opens a roll call of the group on `date` (clock at noon that day) and returns its id. */
async function session(t: Awaited<ReturnType<typeof team>>, date: string): Promise<string> {
  const assignmentId = await f.insertAssignment(
    t.training.id,
    { groupId: t.groupId },
    { date, createdBy: t.coach.userId },
  );
  clock = new Date(`${date}T15:00:00Z`);
  const { id } = await f.opened(assignmentId, t.coach);
  clock = READ_AT;
  return id;
}

/** Marks each athlete with a status on the roll call of `date` (taps at 12:05 that day). */
async function marks(sessionId: string, who: Caller, date: string, set: Record<string, Status>) {
  clock = new Date(`${date}T15:10:00Z`);
  const response = await mark(
    sessionId,
    who,
    Object.entries(set).map(([athleteId, status]) => ({
      athleteId,
      status,
      markedAt: `${date}T15:05:00Z`,
    })),
  );
  clock = READ_AT;
  expect(response.statusCode).toBe(200);
}

const athleteMonth = (athleteId: string, who: Caller | null, month = MONTH) =>
  call('GET', `/api/athletes/${athleteId}/attendance?month=${month}`, who);

const report = (who: Caller | null, query = `?month=${MONTH}`) =>
  call('GET', `/api/attendance/report${query}`, who);

const reportCsv = (who: Caller | null, query = `?month=${MONTH}`) =>
  call('GET', `/api/attendance/report.csv${query}`, who);

async function monthOf(athleteId: string, who: Caller): Promise<AthleteMonthBody> {
  const response = await athleteMonth(athleteId, who);
  expect(response.statusCode).toBe(200);
  return response.json<AthleteMonthBody>();
}

async function reportOf(who: Caller, query?: string): Promise<ReportBody> {
  const response = await report(who, query);
  expect(response.statusCode).toBe(200);
  return response.json<ReportBody>();
}

const rowOf = (body: ReportBody, athleteId: string) =>
  body.rows.find((row) => row.athlete.id === athleteId);

async function settings(values: { threshold?: number; minDays?: number }) {
  await db()
    .insert(foundationSettings)
    .values({
      id: 1,
      lowAttendanceThreshold: values.threshold ?? 60,
      lowAttendanceMinDays: values.minDays ?? 3,
    });
}

// The athlete's month (M6-D17, D18)

describe('GET /athletes/:id/attendance', () => {
  it('sends the summary and each day with its sessions, leaving removed records out', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const first = await session(t, '2026-11-03');
    const second = await session(t, '2026-11-10');
    const removed = await session(t, '2026-11-17');
    await marks(first, t.coach, '2026-11-03', { [athlete]: 'present' });
    await marks(second, t.coach, '2026-11-10', { [athlete]: 'absent' });
    await marks(removed, t.coach, '2026-11-17', { [athlete]: 'absent' });
    clock = new Date('2026-11-17T16:00:00Z');
    const removal = await f.removeAthlete(removed, t.coach, athlete, 'Saiu antes do treino');
    expect(removal.statusCode).toBe(204);
    clock = READ_AT;

    const body = await monthOf(athlete, t.coach);
    expect(body.month).toBe(MONTH);
    expect(body.athlete.id).toBe(athlete);
    expect(body.summary).toEqual({
      present: 1,
      absent: 1,
      excused: 0,
      expectedDays: 2,
      percentage: 50,
      belowThreshold: false,
    });
    expect(body.days.map((day) => [day.date, day.status])).toEqual([
      ['2026-11-03', 'present'],
      ['2026-11-10', 'absent'],
    ]);
    const [day] = body.days;
    expect(day!.sessions).toEqual([
      expect.objectContaining({
        sessionId: first,
        training: { id: t.training.id, title: anyString },
        group: { id: t.groupId, name: anyString },
        status: 'present',
        effectiveStatus: 'present',
        justification: null,
      }),
    ]);
  });

  it('keeps two sessions of one day as one expected day, present if any is present', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const morning = await session(t, '2026-11-04');
    const evening = await session(t, '2026-11-04');
    await marks(morning, t.coach, '2026-11-04', { [athlete]: 'absent' });
    await marks(evening, t.coach, '2026-11-04', { [athlete]: 'present' });

    const body = await monthOf(athlete, t.coach);
    expect(body.summary).toMatchObject({ present: 1, absent: 0, expectedDays: 1, percentage: 100 });
    expect(body.days).toHaveLength(1);
    expect(body.days[0]!.sessions).toHaveLength(2);
  });

  it('never lowers anyone for a forgotten roll call (no marks): 0 expected days, no percentage', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await session(t, '2026-11-05');

    const body = await monthOf(athlete, t.coach);
    expect(body.summary).toEqual({
      present: 0,
      absent: 0,
      excused: 0,
      expectedDays: 0,
      percentage: null,
      belowThreshold: false,
    });
    expect(body.days).toEqual([expect.objectContaining({ date: '2026-11-05', status: null })]);
  });

  it('counts a forgotten roll call for nobody next to a marked one', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const marked = await session(t, '2026-11-06');
    await session(t, '2026-11-13');
    await marks(marked, t.coach, '2026-11-06', { [athlete]: 'present' });

    const body = await monthOf(athlete, t.coach);
    expect(body.summary).toMatchObject({ expectedDays: 1, percentage: 100 });
  });

  it('leaves a session of the next month out of the numbers and the days', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const november = await session(t, '2026-11-30');
    const december = await session(t, '2026-12-01');
    await marks(november, t.coach, '2026-11-30', { [athlete]: 'present' });
    await marks(december, t.coach, '2026-12-01', { [athlete]: 'absent' });

    const body = await monthOf(athlete, t.coach);
    expect(body.summary).toMatchObject({ present: 1, absent: 0, expectedDays: 1, percentage: 100 });
    expect(body.days.map((day) => day.date)).toEqual(['2026-11-30']);
  });

  it('turns an absence into excused only for an accepted justification (M6-D15)', async () => {
    const t = await team(4);
    const [accepted, refused, pending, cancelled] = t.members as [string, string, string, string];
    const id = await session(t, '2026-11-11');
    await marks(id, t.coach, '2026-11-11', {
      [accepted]: 'absent',
      [refused]: 'absent',
      [pending]: 'absent',
      [cancelled]: 'absent',
    });
    const period = { fromDate: '2026-11-10', toDate: '2026-11-12' };
    await f.justify(accepted, t.coach, { ...period, status: 'accepted' });
    await f.justify(refused, t.coach, { ...period, status: 'refused' });
    await f.justify(pending, t.coach, { ...period, status: 'pending' });
    await f.justify(cancelled, t.coach, { ...period, status: 'cancelled' });

    const excused = await monthOf(accepted, t.coach);
    expect(excused.summary).toMatchObject({
      absent: 0,
      excused: 1,
      expectedDays: 1,
      percentage: null,
    });
    expect(excused.days[0]).toMatchObject({ status: 'excused' });
    expect(excused.days[0]!.sessions[0]).toMatchObject({
      status: 'absent',
      effectiveStatus: 'excused',
      justification: 'accepted',
    });

    for (const athlete of [refused, pending, cancelled]) {
      const body = await monthOf(athlete, t.coach);
      expect(body.summary).toMatchObject({ absent: 1, excused: 0, percentage: 0 });
      expect(body.days[0]!.sessions[0]!.effectiveStatus).toBe('absent');
    }
    expect((await monthOf(pending, t.coach)).days[0]!.sessions[0]!.justification).toBe('pending');
    expect((await monthOf(refused, t.coach)).days[0]!.sessions[0]!.justification).toBeNull();
  });

  it('flags below the threshold with at least the minimum expected days', async () => {
    await settings({ threshold: 60, minDays: 2 });
    const t = await team(1);
    const [athlete] = t.members as [string];
    const first = await session(t, '2026-11-02');
    const second = await session(t, '2026-11-09');
    await marks(first, t.coach, '2026-11-02', { [athlete]: 'present' });
    await marks(second, t.coach, '2026-11-09', { [athlete]: 'absent' });

    expect((await monthOf(athlete, t.coach)).summary).toMatchObject({
      percentage: 50,
      belowThreshold: true,
    });
  });

  it('opens to the athlete, a linked guardian, their coach and management', async () => {
    const t = await team(0);
    const member = await f.athleteCaller();
    await f.addMember(t.groupId, member.athleteId, '2026-10-01');
    const guardian = await f.guardianOf(member.athleteId);
    const manager = await caller(['management']);
    for (const who of [member, guardian, t.coach, manager]) {
      expect((await athleteMonth(member.athleteId, who)).statusCode).toBe(200);
    }
  });

  it('answers 404 to a coach of another group, a stranger guardian and for a deleted person', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const otherCoach = await caller(['coach']);
    await f.createGroup(otherCoach);
    const stranger = await f.guardianOf(await f.createAthlete());
    for (const who of [otherCoach, stranger]) {
      const response = await athleteMonth(athlete, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('athlete_not_found');
    }
    await f.deletePersonOf(athlete);
    const manager = await caller(['management']);
    expect((await athleteMonth(athlete, manager)).statusCode).toBe(404);
  });

  it('answers 401 without a session and 400 for a malformed month or id', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    expect((await athleteMonth(athlete, null)).statusCode).toBe(401);
    for (const month of ['2026-13', '2026-1', 'novembro', '']) {
      expect((await athleteMonth(athlete, t.coach, month)).statusCode).toBe(400);
    }
    expect(
      (await call('GET', `/api/athletes/x/attendance?month=${MONTH}`, t.coach)).statusCode,
    ).toBe(400);
  });

  it('is never stored by a cache', async () => {
    const t = await team(1);
    const response = await athleteMonth(t.members[0]!, t.coach);
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

// The report (M6-D20)

describe('GET /attendance/report', () => {
  it('gives an athlete in two groups one percentage over all their sessions, in both filters', async () => {
    const coach = await caller(['coach']);
    const first = await team(1, coach);
    const second = await team(1, coach);
    const [both] = first.members as [string];
    await f.addMember(second.groupId, both, '2026-10-01');
    const a = await session(first, '2026-11-02');
    const b = await session(second, '2026-11-03');
    await marks(a, coach, '2026-11-02', { [both]: 'present' });
    await marks(b, coach, '2026-11-03', { [both]: 'absent', [second.members[0]!]: 'present' });

    for (const groupId of [first.groupId, second.groupId]) {
      const body = await reportOf(coach, `?month=${MONTH}&groupId=${groupId}`);
      expect(rowOf(body, both)).toMatchObject({ present: 1, absent: 1, percentage: 50 });
      expect(
        rowOf(body, both)!
          .groups.map((group) => group.id)
          .sort(),
      ).toEqual([first.groupId, second.groupId].sort());
    }
    const onlyFirst = await reportOf(coach, `?month=${MONTH}&groupId=${first.groupId}`);
    expect(rowOf(onlyFirst, second.members[0]!)).toBeUndefined();
    const all = await reportOf(coach);
    expect(rowOf(all, both)).toMatchObject({ percentage: 50 });
    expect(rowOf(all, second.members[0]!)).toMatchObject({ percentage: 100 });
  });

  it('only selects athletes who were in the group that month', async () => {
    const t = await team(1);
    const [stayed] = t.members as [string];
    const left = await f.createAthlete();
    await db().insert(groupMembers).values({
      groupId: t.groupId,
      athleteId: left,
      joinedAt: '2026-09-01',
      leftAt: '2026-10-15',
    });
    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(rowOf(body, stayed)).toBeDefined();
    expect(rowOf(body, left)).toBeUndefined();
  });

  it('leaves out an athlete who left the group on the first day of the month (M5-D9)', async () => {
    const t = await team(1);
    const leftOnFirst = await f.createAthlete();
    await db().insert(groupMembers).values({
      groupId: t.groupId,
      athleteId: leftOnFirst,
      joinedAt: '2026-09-01',
      leftAt: '2026-11-01',
    });
    // Management sees every athlete: only the month rule can leave this one out.
    const manager = await caller(['management']);
    const body = await reportOf(manager, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(rowOf(body, t.members[0]!)).toBeDefined();
    expect(rowOf(body, leftOnFirst)).toBeUndefined();
  });

  it('leaves out, without a group, an athlete whose only record of the month was removed', async () => {
    const t = await team(0);
    const outsider = await f.createAthlete();
    const id = await session(t, '2026-11-12');
    clock = new Date('2026-11-12T15:20:00Z');
    expect((await f.addAthlete(id, t.coach, outsider)).statusCode).toBe(201);
    expect((await f.removeAthlete(id, t.coach, outsider, 'Adicionado por engano')).statusCode).toBe(
      204,
    );
    clock = READ_AT;

    const manager = await caller(['management']);
    expect(rowOf(await reportOf(manager), outsider)).toBeUndefined();
  });

  it('leaves out, without a group, an athlete who only trained in the next month', async () => {
    const t = await team(0);
    const newcomer = await f.createAthlete();
    await f.addMember(t.groupId, newcomer, '2026-12-01');
    const id = await session(t, '2026-12-01');
    await marks(id, t.coach, '2026-12-01', { [newcomer]: 'present' });

    const manager = await caller(['management']);
    expect(rowOf(await reportOf(manager), newcomer)).toBeUndefined();
  });

  it('never gives a coach a row of an athlete they do not coach, with or without a group', async () => {
    const coach = await caller(['coach']);
    const own = await team(1, coach);
    const other = await team(1);
    const [mine] = own.members as [string];
    const [theirs] = other.members as [string];
    await marks(await session(own, '2026-11-02'), coach, '2026-11-02', { [mine]: 'present' });
    await marks(await session(other, '2026-11-02'), other.coach, '2026-11-02', {
      [theirs]: 'absent',
    });

    const all = await reportOf(coach);
    expect(rowOf(all, mine)).toBeDefined();
    expect(all.rows.every((row) => row.athlete.id !== theirs)).toBe(true);
    const filtered = await reportOf(coach, `?month=${MONTH}&groupId=${other.groupId}`);
    expect(filtered.rows).toEqual([]);

    const csv = (await reportCsv(coach)).body;
    expect(csv).not.toContain(await nameOf(theirs));
    expect(csv).toContain(await nameOf(mine));
    const csvFiltered = (await reportCsv(coach, `?month=${MONTH}&groupId=${other.groupId}`)).body;
    expect(csvFiltered).not.toContain(await nameOf(theirs));

    const manager = await caller(['management']);
    const everything = await reportOf(manager);
    expect(rowOf(everything, mine)).toBeDefined();
    expect(rowOf(everything, theirs)).toBeDefined();
  });

  it('leaves deleted people out of the report and the CSV (M6-D25)', async () => {
    const t = await team(2);
    const [kept, deleted] = t.members as [string, string];
    await marks(await session(t, '2026-11-02'), t.coach, '2026-11-02', {
      [kept]: 'present',
      [deleted]: 'present',
    });
    const name = await nameOf(deleted);
    await f.deletePersonOf(deleted);
    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(body.rows.map((row) => row.athlete.id)).toEqual([kept]);
    expect((await reportCsv(t.coach)).body).not.toContain(name);
  });

  it('counts accepted justifications as excused and pending ones apart', async () => {
    const t = await team(2);
    const [accepted, pending] = t.members as [string, string];
    const id = await session(t, '2026-11-11');
    await marks(id, t.coach, '2026-11-11', { [accepted]: 'absent', [pending]: 'absent' });
    await f.justify(accepted, t.coach, {
      fromDate: '2026-11-11',
      toDate: '2026-11-11',
      status: 'accepted',
    });
    await f.justify(pending, t.coach, {
      fromDate: '2026-11-11',
      toDate: '2026-11-11',
      status: 'pending',
    });

    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(rowOf(body, accepted)).toMatchObject({
      excused: 1,
      absent: 0,
      pendingJustifications: 0,
    });
    expect(rowOf(body, pending)).toMatchObject({ excused: 0, absent: 1, pendingJustifications: 1 });
  });

  it('counts the sessions an athlete was not marked in and shows no percentage at 0', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await session(t, '2026-11-05');
    await session(t, '2026-11-06');
    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(rowOf(body, athlete)).toMatchObject({
      expectedDays: 0,
      percentage: null,
      belowThreshold: false,
      incompleteSessions: 2,
    });
  });

  it('does not flag a session covered by an accepted justification as incomplete', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await session(t, '2026-11-11');
    await f.justify(athlete, t.coach, {
      fromDate: '2026-11-10',
      toDate: '2026-11-12',
      status: 'accepted',
    });
    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(rowOf(body, athlete)).toMatchObject({
      excused: 0,
      expectedDays: 0,
      incompleteSessions: 0,
    });
  });

  it('sorts below the threshold first, then by name, with the settings it used', async () => {
    await settings({ threshold: 60, minDays: 1 });
    const t = await team(3);
    const [a, b, c] = t.members as [string, string, string];
    await marks(await session(t, '2026-11-02'), t.coach, '2026-11-02', {
      [a]: 'present',
      [b]: 'present',
      [c]: 'absent',
    });
    const body = await reportOf(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(body).toMatchObject({ month: MONTH, threshold: 60, minDays: 1 });
    expect(body.rows.map((row) => row.athlete.id)).toEqual([c, a, b]);
    expect(rowOf(body, c)!.belowThreshold).toBe(true);
  });

  it('answers 403 to family, 401 without a session and 400 for a malformed query', async () => {
    const member = await f.athleteCaller();
    const guardian = await f.guardianOf(member.athleteId);
    for (const who of [member, guardian]) {
      expect((await report(who)).statusCode).toBe(403);
      expect((await reportCsv(who)).statusCode).toBe(403);
    }
    expect((await report(null)).statusCode).toBe(401);
    expect((await reportCsv(null)).statusCode).toBe(401);
    const manager = await caller(['management']);
    for (const query of ['', '?month=2026-13', `?month=${MONTH}&groupId=x`]) {
      expect((await report(manager, query)).statusCode).toBe(400);
      expect((await reportCsv(manager, query)).statusCode).toBe(400);
    }
  });

  it('is never stored by a cache', async () => {
    const manager = await caller(['management']);
    expect((await report(manager)).headers['cache-control']).toBe('no-store');
    expect((await reportCsv(manager)).headers['cache-control']).toBe('no-store');
  });
});

// Inactive athletes (M6-D25, DEV-212)

describe('an inactive athlete in the report and the CSV', () => {
  async function leftOn(athleteId: string, day: string) {
    await db()
      .update(athletes)
      .set({ status: 'inactive', leftAt: day })
      .where(eq(athletes.id, athleteId));
  }

  /** Whether the report and the CSV list the athlete, without and with the group filter. */
  async function listed(groupId: string, athleteId: string) {
    const manager = await caller(['management']);
    const name = await nameOf(athleteId);
    const answers: boolean[] = [];
    for (const query of [`?month=${MONTH}`, `?month=${MONTH}&groupId=${groupId}`]) {
      answers.push(rowOf(await reportOf(manager, query), athleteId) !== undefined);
      answers.push((await reportCsv(manager, query)).body.includes(`\n${name};`));
    }
    return answers;
  }
  const everywhere = [true, true, true, true];
  const nowhere = [false, false, false, false];

  it.each([
    ['the day before the month', '2026-10-31', nowhere],
    ['on its first day', '2026-11-01', nowhere],
    ['on its second day', '2026-11-02', everywhere],
    ['after it', '2026-12-01', everywhere],
  ])('made inactive %s, with no record', async (_name, day, expected) => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await leftOn(athlete, day);

    expect(await listed(t.groupId, athlete)).toEqual(expected);
  });

  it('keeps the row of one who left before the month but has a record in it', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await marks(await session(t, '2026-11-02'), t.coach, '2026-11-02', { [athlete]: 'present' });
    await leftOn(athlete, '2026-10-31');

    expect(await listed(t.groupId, athlete)).toEqual(everywhere);
  });

  it('does not count a removed record as a record of the month', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const id = await session(t, '2026-11-02');
    clock = new Date('2026-11-02T15:20:00Z');
    expect((await f.removeAthlete(id, t.coach, athlete, 'Engano')).statusCode).toBe(204);
    clock = READ_AT;
    await leftOn(athlete, '2026-10-31');

    expect(await listed(t.groupId, athlete)).toEqual(nowhere);
  });

  it('uses the Rio Verde day the status changed on, and lists them again once reactivated', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const manager = await caller(['management']);
    const setStatus = async (status: string) =>
      expect(
        (await call('PUT', `/api/athletes/${athlete}/status`, manager, { status })).statusCode,
      ).toBe(200);

    // 22:00 of 1 November in Rio Verde, already 2 November in UTC.
    clock = new Date('2026-11-02T01:00:00Z');
    await setStatus('inactive');
    clock = READ_AT;
    expect(await listed(t.groupId, athlete)).toEqual(nowhere);

    await setStatus('active');
    expect(await listed(t.groupId, athlete)).toEqual(everywhere);
  });
});

describe('GET /attendance/report.csv', () => {
  it('opens in Excel: BOM, semicolons, pt-BR headers, accents intact', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await rename(athlete, 'Zélia Conceição');
    await marks(await session(t, '2026-11-02'), t.coach, '2026-11-02', { [athlete]: 'present' });

    const response = await reportCsv(t.coach, `?month=${MONTH}&groupId=${t.groupId}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="frequencia-2026-11.csv"',
    );
    expect([...response.rawPayload.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = response.rawPayload.subarray(3).toString('utf8').trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'Atleta;Grupos;Presenças;Faltas;Faltas justificadas;Dias esperados;Frequência;Abaixo do limite;Chamadas incompletas;Justificativas pendentes',
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^Zélia Conceição;Grupo [^;]+;1;0;0;1;100%;Não;0;0$/);
  });

  it('neutralizes cells that a spreadsheet would run as a formula', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await rename(athlete, '=HYPERLINK("http://x";"y")');
    await session(t, '2026-11-02');

    const csv = (await reportCsv(t.coach, `?month=${MONTH}&groupId=${t.groupId}`)).body;
    const line = csv.split('\r\n')[1]!;
    expect(line.startsWith(`"'=HYPERLINK(""http://x"";""y"")"`)).toBe(true);
    expect(line).toContain(';—;');
  });

  it('neutralizes a group name that a spreadsheet would run as a formula', async () => {
    const t = await team(1);
    await db().update(groups).set({ name: '=cmd|calc' }).where(eq(groups.id, t.groupId));

    const csv = (await reportCsv(t.coach, `?month=${MONTH}&groupId=${t.groupId}`)).body;
    const cells = csv.split('\r\n')[1]!.split(';');
    expect(cells[1]).toBe(`'=cmd|calc`);
  });
});

/** A moment after November closed, and when a reopening made then closes again. */
const AFTER_CLOSE = new Date('2026-12-08T15:00:00Z');
const REOPENING_ENDS = new Date('2026-12-15T15:00:00Z');

/** The athlete's CSV line without the name and the groups. */
async function csvFigures(who: Caller, athleteId: string, query: string) {
  const name = await nameOf(athleteId);
  const csv = (await reportCsv(who, query)).body;
  return csv
    .split('\r\n')
    .find((line) => line.startsWith(`${name};`))
    ?.split(';')
    .slice(2)
    .join(';');
}

// Blank records after the month deadline (M6-D17, DEV-206)

describe('blank records after the month deadline', () => {
  /** The last instant November is open: 23:59:59.999 of 5 December in Rio Verde. */
  const BEFORE_CLOSE = new Date('2026-12-06T02:59:59.999Z');
  const CLOSE = new Date('2026-12-06T03:00:00.000Z');

  /** `count` members, one roll call on 10 November where only the first is marked present. */
  async function partlyMarked(count = 2) {
    const t = await team(count);
    const sessionId = await session(t, '2026-11-10');
    await marks(sessionId, t.coach, '2026-11-10', { [t.members[0]!]: 'present' });
    const query = `?month=${MONTH}&groupId=${t.groupId}`;
    return { ...t, sessionId, query };
  }

  it('ignores a blank record until the last instant of day 5 in Rio Verde', async () => {
    const { coach, members, query } = await partlyMarked();
    const [, blank] = members as [string, string];
    clock = BEFORE_CLOSE;

    const month = await monthOf(blank, coach);
    expect(month.summary).toMatchObject({ absent: 0, expectedDays: 0, percentage: null });
    expect(month.days[0]).toMatchObject({ status: null });
    expect(month.days[0]!.sessions[0]).toMatchObject({ status: null, effectiveStatus: null });
    expect(rowOf(await reportOf(coach, query), blank)).toMatchObject({
      absent: 0,
      expectedDays: 0,
      incompleteSessions: 1,
    });
    expect(await csvFigures(coach, blank, query)).toBe('0;0;0;0;—;Não;1;0');
  });

  it('counts it as absent from the deadline on, in the month, the report and the CSV', async () => {
    await settings({ threshold: 60, minDays: 1 });
    const { coach, members, query } = await partlyMarked();
    const [came, blank] = members as [string, string];
    clock = CLOSE;

    const month = await monthOf(blank, coach);
    expect(month.summary).toEqual({
      present: 0,
      absent: 1,
      excused: 0,
      expectedDays: 1,
      percentage: 0,
      belowThreshold: true,
    });
    expect(month.days[0]).toMatchObject({ status: 'absent' });
    expect(month.days[0]!.sessions[0]).toMatchObject({ status: null, effectiveStatus: 'absent' });

    const body = await reportOf(coach, query);
    expect(rowOf(body, blank)).toMatchObject({
      present: 0,
      absent: 1,
      expectedDays: 1,
      percentage: 0,
      belowThreshold: true,
      incompleteSessions: 0,
    });
    expect(rowOf(body, came)).toMatchObject({ present: 1, absent: 0, percentage: 100 });
    expect(await csvFigures(coach, blank, query)).toBe('0;1;0;1;0%;Sim;0;0');
  });

  it('writes nothing, and the roll call read keeps showing what was marked', async () => {
    const { coach, members, sessionId } = await partlyMarked();
    const [, blank] = members as [string, string];
    const stored = await f.recordRows(sessionId);
    clock = AFTER_CLOSE;

    const month = await monthOf(blank, coach);
    expect(month.summary.absent).toBe(1);
    const response = await f.read(month.days[0]!.sessions[0]!.assignmentId, coach);
    expect(response.statusCode).toBe(200);
    const record = response.json<SessionBody>().records.find((r) => r.athleteId === blank);
    expect(record).toMatchObject({ status: null, effectiveStatus: null, markedAt: null });
    expect(await f.recordRows(sessionId)).toEqual(stored);
  });

  it('never lets a removed record make the roll call taken', async () => {
    const { coach, members, sessionId, query } = await partlyMarked();
    const [came, blank] = members as [string, string];
    clock = new Date('2026-11-10T16:00:00Z');
    const removal = await f.removeAthlete(sessionId, coach, came, 'Marcado por engano');
    expect(removal.statusCode).toBe(204);
    clock = AFTER_CLOSE;

    expect((await monthOf(blank, coach)).summary).toMatchObject({ absent: 0, expectedDays: 0 });
    expect(rowOf(await reportOf(coach, query), blank)).toMatchObject({ expectedDays: 0 });
    expect(rowOf(await reportOf(coach, query), came)).toMatchObject({ expectedDays: 0 });
  });

  it('keeps the roll call taken when the person who was marked is deleted later', async () => {
    const { coach, members } = await partlyMarked();
    const [came, blank] = members as [string, string];
    await f.deletePersonOf(came);
    clock = AFTER_CLOSE;

    expect((await monthOf(blank, coach)).summary).toMatchObject({ absent: 1, expectedDays: 1 });
  });

  it('excuses the day when the justification is accepted after the deadline', async () => {
    const { coach, members, query } = await partlyMarked();
    const [, blank] = members as [string, string];
    const justification = await f.justify(blank, coach, {
      fromDate: '2026-11-10',
      toDate: '2026-11-10',
      status: 'pending',
    });
    clock = AFTER_CLOSE;
    expect((await monthOf(blank, coach)).summary).toMatchObject({ absent: 1, excused: 0 });

    const decision = await call(
      'POST',
      `/api/attendance/justifications/${justification}/decision`,
      coach,
      { decision: 'accepted' },
    );
    expect(decision.statusCode).toBe(200);

    expect((await monthOf(blank, coach)).summary).toMatchObject({
      absent: 0,
      excused: 1,
      expectedDays: 1,
    });
    expect(rowOf(await reportOf(coach, query), blank)).toMatchObject({ absent: 0, excused: 1 });
    expect(await csvFigures(coach, blank, query)).toBe('0;0;1;1;—;Não;0;0');
  });

  it('keeps it absent and incomplete while the month is reopened, until it is marked', async () => {
    const { coach, members, sessionId, query } = await partlyMarked();
    const [, blank] = members as [string, string];
    const manager = await caller(['management']);
    await f.reopen('2026-11-01', manager, { closesAt: REOPENING_ENDS });
    clock = AFTER_CLOSE;

    expect(rowOf(await reportOf(coach, query), blank)).toMatchObject({
      absent: 1,
      expectedDays: 1,
      incompleteSessions: 1,
    });
    expect((await monthOf(blank, coach)).summary).toMatchObject({ absent: 1 });
    expect(await csvFigures(coach, blank, query)).toBe('0;1;0;1;0%;Não;1;0');

    const marked = await mark(sessionId, coach, [
      { athleteId: blank, status: 'present', markedAt: AFTER_CLOSE.toISOString() },
    ]);
    expect(marked.statusCode).toBe(200);
    expect(rowOf(await reportOf(coach, query), blank)).toMatchObject({
      present: 1,
      absent: 0,
      incompleteSessions: 0,
    });
  });

  it('shows no incomplete roll call in a closed month, a forgotten one included', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    await session(t, '2026-11-05');
    const manager = await caller(['management']);
    await f.reopen('2026-11-01', manager, { closesAt: REOPENING_ENDS });
    const query = `?month=${MONTH}&groupId=${t.groupId}`;

    clock = AFTER_CLOSE;
    expect(rowOf(await reportOf(t.coach, query), athlete)).toMatchObject({
      expectedDays: 0,
      incompleteSessions: 1,
    });
    clock = REOPENING_ENDS;
    expect(rowOf(await reportOf(t.coach, query), athlete)).toMatchObject({
      expectedDays: 0,
      incompleteSessions: 0,
    });
  });

  it('applies the December deadline in January of the next year', async () => {
    const t = await team(2);
    const [came, blank] = t.members as [string, string];
    const id = await session(t, '2026-12-15');
    await marks(id, t.coach, '2026-12-15', { [came]: 'present' });
    const query = `?month=2026-12&groupId=${t.groupId}`;
    const december = async () => {
      const response = await athleteMonth(blank, t.coach, '2026-12');
      return response.json<AthleteMonthBody>().summary;
    };

    clock = new Date('2027-01-06T02:59:59.999Z');
    expect(await december()).toMatchObject({ absent: 0, expectedDays: 0 });
    expect(rowOf(await reportOf(t.coach, query), blank)).toMatchObject({ incompleteSessions: 1 });

    clock = new Date('2027-01-06T03:00:00.000Z');
    expect(await december()).toMatchObject({ absent: 1, expectedDays: 1 });
    expect(rowOf(await reportOf(t.coach, query), blank)).toMatchObject({
      absent: 1,
      incompleteSessions: 0,
    });
  });
});

// Roll calls that were not taken (M6-D17, DEV-210)

describe('a roll call with no presence or absence', () => {
  const NOTHING = {
    present: 0,
    absent: 0,
    excused: 0,
    expectedDays: 0,
    percentage: null,
    belowThreshold: false,
  };

  /** One session of the athlete's month, whichever day it is on. */
  const sessionOf = (month: AthleteMonthBody, sessionId: string) =>
    month.days.flatMap((day) => day.sessions).find((s) => s.sessionId === sessionId);

  it.each([
    { when: 'before the deadline', at: READ_AT, reopened: false, incomplete: 1 },
    { when: 'after the deadline', at: AFTER_CLOSE, reopened: false, incomplete: 0 },
    { when: 'while the month is reopened', at: AFTER_CLOSE, reopened: true, incomplete: 1 },
  ])('counts for nobody $when, whatever excuses a record', async ({ at, reopened, incomplete }) => {
    const t = await team(3);
    const [marked, justified, blank] = t.members as [string, string, string];
    const onLeave = await f.createAthlete();
    await f.addMember(t.groupId, onLeave, '2026-10-01');
    await f.setStatus(onLeave, 'on_leave');
    const id = await session(t, '2026-11-10');
    await marks(id, t.coach, '2026-11-10', { [marked]: 'excused' });
    await f.justify(justified, t.coach, {
      fromDate: '2026-11-10',
      toDate: '2026-11-10',
      status: 'accepted',
    });
    if (reopened) {
      await f.reopen('2026-11-01', await caller(['management']), { closesAt: REOPENING_ENDS });
    }
    const stored = await f.recordRows(id);
    clock = at;

    const query = `?month=${MONTH}&groupId=${t.groupId}`;
    const body = await reportOf(t.coach, query);
    for (const athlete of [marked, justified, onLeave, blank]) {
      const month = await monthOf(athlete, t.coach);
      expect(month.summary).toEqual(NOTHING);
      expect(month.days).toEqual([expect.objectContaining({ date: '2026-11-10', status: null })]);
      // The session still reads what excuses the record.
      expect(sessionOf(month, id)!.effectiveStatus).toBe(athlete === blank ? null : 'excused');

      const pending = athlete === blank ? incomplete : 0;
      expect(rowOf(body, athlete)).toMatchObject({ ...NOTHING, incompleteSessions: pending });
      expect(await csvFigures(t.coach, athlete, query)).toBe(`0;0;0;0;—;Não;${pending};0`);
    }

    const { assignmentId } = sessionOf(await monthOf(marked, t.coach), id)!;
    const rollCall = (await f.read(assignmentId, t.coach)).json<SessionBody>();
    expect(rollCall.records.find((r) => r.athleteId === marked)).toMatchObject({
      status: 'excused',
      effectiveStatus: 'excused',
    });
    expect(await f.recordRows(id)).toEqual(stored);
  });

  it('still counts for nobody with a justification accepted after the deadline', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const id = await session(t, '2026-11-10');
    const justification = await f.justify(athlete, t.coach, {
      fromDate: '2026-11-10',
      toDate: '2026-11-10',
      status: 'pending',
    });
    clock = AFTER_CLOSE;
    const decision = await call(
      'POST',
      `/api/attendance/justifications/${justification}/decision`,
      t.coach,
      { decision: 'accepted' },
    );
    expect(decision.statusCode).toBe(200);

    const month = await monthOf(athlete, t.coach);
    expect(month.summary).toEqual(NOTHING);
    expect(month.days[0]).toMatchObject({ status: null });
    expect(sessionOf(month, id)).toMatchObject({
      effectiveStatus: 'excused',
      justification: 'accepted',
    });
  });

  it.each(['present', 'absent'] as const)(
    'counts as soon as someone is marked %s, and stops when that mark is cleared',
    async (status) => {
      const t = await team(2);
      const [excused, other] = t.members as [string, string];
      const id = await session(t, '2026-11-10');
      await marks(id, t.coach, '2026-11-10', { [excused]: 'excused' });
      const put = async (value: Status | null, at: string) => {
        clock = new Date(at);
        const response = await mark(id, t.coach, [
          { athleteId: other, status: value, markedAt: at },
        ]);
        expect(response.statusCode).toBe(200);
      };

      await put(status, '2026-12-01T15:00:00Z');
      const taken = await monthOf(excused, t.coach);
      expect(taken.summary).toMatchObject({ excused: 1, expectedDays: 1 });
      expect(taken.days[0]).toMatchObject({ status: 'excused' });

      await put(null, '2026-12-01T15:01:00Z');
      const cleared = await monthOf(excused, t.coach);
      expect(cleared.summary).toEqual(NOTHING);
      expect(cleared.days[0]).toMatchObject({ status: null });
      expect(sessionOf(cleared, id)!.effectiveStatus).toBe('excused');
    },
  );

  it('stops counting when the only record marked present is removed', async () => {
    const t = await team(2);
    const [excused, came] = t.members as [string, string];
    const id = await session(t, '2026-11-10');
    await marks(id, t.coach, '2026-11-10', { [excused]: 'excused', [came]: 'present' });
    expect((await monthOf(excused, t.coach)).summary).toMatchObject({ expectedDays: 1 });

    expect((await f.removeAthlete(id, t.coach, came, 'Marcado por engano')).statusCode).toBe(204);

    expect((await monthOf(excused, t.coach)).summary).toEqual(NOTHING);
  });

  it('adds nothing to a day that also has a taken session', async () => {
    const t = await team(2);
    const [athlete, other] = t.members as [string, string];
    const untaken = await session(t, '2026-11-04');
    const taken = await session(t, '2026-11-04');
    await marks(untaken, t.coach, '2026-11-04', { [athlete]: 'excused' });
    await marks(taken, t.coach, '2026-11-04', { [other]: 'present' });

    const open = await monthOf(athlete, t.coach);
    expect(open.summary).toEqual(NOTHING);
    expect(open.days).toEqual([expect.objectContaining({ status: null })]);
    expect(sessionOf(open, untaken)!.effectiveStatus).toBe('excused');
    expect(sessionOf(open, taken)!.effectiveStatus).toBeNull();

    clock = AFTER_CLOSE;
    const closed = await monthOf(athlete, t.coach);
    expect(closed.summary).toMatchObject({ absent: 1, excused: 0, expectedDays: 1 });
    expect(closed.days).toEqual([expect.objectContaining({ status: 'absent' })]);
    expect(sessionOf(closed, untaken)!.effectiveStatus).toBe('excused');
  });

  it('gives no day status and no expected day to a day with only such sessions', async () => {
    const t = await team(1);
    const [athlete] = t.members as [string];
    const first = await session(t, '2026-11-04');
    const second = await session(t, '2026-11-04');
    await marks(first, t.coach, '2026-11-04', { [athlete]: 'excused' });
    await marks(second, t.coach, '2026-11-04', { [athlete]: 'excused' });

    const month = await monthOf(athlete, t.coach);
    expect(month.summary).toEqual(NOTHING);
    expect(month.days).toEqual([expect.objectContaining({ status: null })]);
    expect(month.days[0]!.sessions.map((s) => s.effectiveStatus)).toEqual(['excused', 'excused']);
  });

  it('never reaches the minimum days of the low attendance alert', async () => {
    await settings({ threshold: 60, minDays: 3 });
    const t = await team(1);
    const [athlete] = t.members as [string];
    await marks(await session(t, '2026-11-02'), t.coach, '2026-11-02', { [athlete]: 'present' });
    await marks(await session(t, '2026-11-09'), t.coach, '2026-11-09', { [athlete]: 'absent' });
    await marks(await session(t, '2026-11-16'), t.coach, '2026-11-16', { [athlete]: 'excused' });
    const query = `?month=${MONTH}&groupId=${t.groupId}`;
    const expected = { expectedDays: 2, excused: 0, percentage: 50, belowThreshold: false };

    expect((await monthOf(athlete, t.coach)).summary).toMatchObject(expected);
    expect(rowOf(await reportOf(t.coach, query), athlete)).toMatchObject(expected);
    expect(await csvFigures(t.coach, athlete, query)).toBe('1;1;0;2;50%;Não;0;0');
  });
});

async function nameOf(athleteId: string): Promise<string> {
  const [row] = await db()
    .select({ fullName: people.fullName })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(eq(athletes.id, athleteId));
  return row!.fullName;
}

// Event roll calls (M7-D35): they count under the same rules, only while the event counts and is
// not cancelled.

describe('event sessions', () => {
  const DAY = '2026-11-14';

  /** An exclusive event of `DAY` with these athletes confirmed, its roll call opened and marked. */
  async function eventDay(
    manager: Caller,
    set: Record<string, Status>,
    values: Partial<typeof events.$inferInsert> = {},
  ) {
    const [event] = await db()
      .insert(events)
      .values({
        title: 'Festival de Atletismo',
        type: 'foundation_event',
        access: 'exclusive',
        startsAt: new Date(`${DAY}T12:00:00Z`),
        endsAt: new Date(`${DAY}T20:00:00Z`),
        countsForAttendance: true,
        createdBy: manager.userId,
        ...values,
      })
      .returning({ id: events.id });
    const eventId = event!.id;
    await db()
      .insert(eventParticipations)
      .values(
        Object.keys(set).map((athleteId) => ({
          eventId,
          athleteId,
          origin: 'convoked' as const,
          addedBy: manager.userId,
          rsvp: 'yes' as const,
          rsvpBy: manager.userId,
          rsvpAt: READ_AT,
        })),
      );
    clock = new Date(`${DAY}T15:00:00Z`);
    const opening = await call('POST', `/api/events/${eventId}/attendance/${DAY}`, manager);
    expect(opening.statusCode, opening.body).toBe(201);
    const sessionId = opening.json<{ id: string }>().id;
    await marks(sessionId, manager, DAY, set);
    return { eventId, sessionId };
  }

  /** A change to the event through the API, on its own day (it is locked afterwards). */
  async function onTheDay(
    method: 'PATCH' | 'POST',
    url: string,
    who: Caller,
    body: object,
  ): Promise<void> {
    clock = new Date(`${DAY}T16:00:00Z`);
    const response = await call(method, url, who, body);
    expect(response.statusCode, response.body).toBe(200);
    clock = READ_AT;
  }

  const NOTHING = {
    present: 0,
    absent: 0,
    excused: 0,
    expectedDays: 0,
    percentage: null,
    belowThreshold: false,
  };

  it('counts an event day with the training days and labels it with the event', async () => {
    const manager = await caller(['management']);
    const t = await team(1);
    const [athlete] = t.members as [string];
    const training = await session(t, '2026-11-03');
    await marks(training, t.coach, '2026-11-03', { [athlete]: 'absent' });
    const { eventId, sessionId } = await eventDay(manager, { [athlete]: 'present' });

    const body = await monthOf(athlete, manager);
    expect(body.summary).toMatchObject({ present: 1, absent: 1, expectedDays: 2, percentage: 50 });
    expect(body.days[1]).toEqual({
      date: DAY,
      status: 'present',
      sessions: [
        {
          sessionId,
          assignmentId: null,
          training: null,
          group: null,
          event: { id: eventId, title: 'Festival de Atletismo', type: 'foundation_event' },
          startTime: null,
          endTime: null,
          status: 'present',
          effectiveStatus: 'present',
          note: null,
          justification: null,
        },
      ],
    });
    expect(body.days[0]!.sessions[0]).toMatchObject({
      training: { id: t.training.id },
      event: null,
    });
    expect(rowOf(await reportOf(manager), athlete)).toMatchObject({
      present: 1,
      absent: 1,
      expectedDays: 2,
      percentage: 50,
    });
  });

  it('lists an athlete whose only record is an event one, in the report and the CSV', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    await rename(athlete, '=Só Evento');
    await eventDay(manager, { [athlete]: 'present' }, { title: '=EVENT_TITLE()' });

    expect(rowOf(await reportOf(manager), athlete)).toMatchObject({
      present: 1,
      expectedDays: 1,
      percentage: 100,
      groups: [],
    });
    const csv = (await reportCsv(manager)).body;
    const line = csv.split('\r\n').find((row) => row.includes('Só Evento'));
    expect(line).toBe("'=Só Evento;;1;0;0;1;100%;Não;0;0");
    expect(csv).not.toContain('EVENT_TITLE');
  });

  it('leaves an event that does not count out of the month, the report and the CSV', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    await rename(athlete, 'Evento Sem Contar');
    const { eventId } = await eventDay(manager, { [athlete]: 'absent' });
    await db().update(events).set({ countsForAttendance: false }).where(eq(events.id, eventId));

    const body = await monthOf(athlete, manager);
    expect(body.summary).toEqual(NOTHING);
    expect(body.days).toEqual([]);
    expect(rowOf(await reportOf(manager), athlete)).toBeUndefined();
    expect((await reportCsv(manager)).body).not.toContain('Evento Sem Contar');
  });

  it('keeps a group member listed with no day from an event that does not count', async () => {
    const manager = await caller(['management']);
    const t = await team(1);
    const [athlete] = t.members as [string];
    const { eventId } = await eventDay(manager, { [athlete]: 'absent' });
    await db().update(events).set({ countsForAttendance: false }).where(eq(events.id, eventId));

    expect(rowOf(await reportOf(manager), athlete)).toMatchObject(NOTHING);
  });

  it('drops the day when the event is unchecked and restores it when checked again', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const { eventId } = await eventDay(manager, { [athlete]: 'present' });
    const url = `/api/events/${eventId}`;

    await onTheDay('PATCH', url, manager, { countsForAttendance: false });
    expect((await monthOf(athlete, manager)).summary).toEqual(NOTHING);

    await onTheDay('PATCH', url, manager, { countsForAttendance: true });
    expect((await monthOf(athlete, manager)).summary).toMatchObject({
      present: 1,
      expectedDays: 1,
      percentage: 100,
    });
  });

  it('drops the days of a cancelled event', async () => {
    const manager = await caller(['management']);
    const athlete = await f.createAthlete();
    const { eventId } = await eventDay(manager, { [athlete]: 'present' });

    await onTheDay('POST', `/api/events/${eventId}/cancel`, manager, { reason: 'Chuva' });

    expect((await monthOf(athlete, manager)).days).toEqual([]);
    expect(rowOf(await reportOf(manager), athlete)).toBeUndefined();
  });
});
