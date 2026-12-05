import { and, asc, eq, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attendanceFixtures } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import { attendanceMonthReopenings, auditLogs } from '../../db/schema/index.js';

// Month status, reopening and "Fechar mês" with the change list (M6-D10, D11, D12, D19; M6 spec
// §5). Reasons and notes of justifications are health tier: never in the change list.

/** 12:00 in Rio Verde on 2026-11-20: November is open. */
const IN_NOVEMBER = new Date('2026-11-20T15:00:00Z');
/** 12:00 in Rio Verde on 2026-12-08: November closed after day 5. */
const CLOSED = new Date('2026-12-08T15:00:00Z');
const MONTH = '2026-11';
const DAY_MS = 86_400_000;

const REASON = 'Motivo-rastreado cirurgia no joelho';
const NOTE = 'Nota-rastreada atestado ilegível';
const REMOVAL = 'Remoção-rastreada suspeita de fratura';

/** Any string, typed for object literals (`expect.any` returns `any`). */
const anyString: string = expect.any(String) as string;

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let clock = CLOSED;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-months');
const { call, caller, mark } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
});

beforeEach(() => {
  clock = CLOSED;
});

// A month takes one open reopening at a time: each test makes its own.
afterEach(async () => {
  await db().delete(attendanceMonthReopenings);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Shapes

interface PersonBody {
  userId: string;
  fullName: string;
}

type ChangeBody =
  | {
      kind: 'attendance';
      action: 'attendance.update' | 'attendance.athlete_add' | 'attendance.athlete_remove';
      at: string;
      author: PersonBody | null;
      athlete: { id: string; fullName: string };
      date: string;
      before: string | null;
      after: string | null;
    }
  | {
      kind: 'justification';
      action: 'attendance_justification.submit' | 'attendance_justification.decide';
      at: string;
      author: PersonBody | null;
      athlete: { id: string; fullName: string };
      fromDate: string;
      toDate: string;
      before: string | null;
      after: string | null;
    };

interface ReopeningBody {
  id: string;
  reason: string;
  reopenedAt: string;
  reopenedBy: PersonBody;
  closesAt: string;
  closedAt: string | null;
  closedBy: PersonBody | null;
  active: boolean;
  changes: ChangeBody[];
}

interface MonthBody {
  month: string;
  status: 'open' | 'closed' | 'reopened';
  closeDate: string;
  reopenings: ReopeningBody[];
  decidedAfterClose: ChangeBody[];
}

// Requests

const monthStatus = (who: Caller | null, month = MONTH) =>
  call('GET', `/api/attendance/months/${month}`, who);
const reopen = (
  who: Caller | null,
  body: unknown = { reason: 'Chamada do dia 20 corrigida' },
  month = MONTH,
) => call('POST', `/api/attendance/months/${month}/reopen`, who, body);
const closeMonth = (who: Caller | null, month = MONTH) =>
  call('POST', `/api/attendance/months/${month}/close`, who);
const decide = (id: string, who: Caller, body: Record<string, unknown>) =>
  call('POST', `/api/attendance/justifications/${id}/decision`, who, body);

/** Decisions after the close are not deleted between tests: each test looks at its athlete. */
const decidedFor = (body: MonthBody, athleteId: string) =>
  body.decidedAfterClose.filter((change) => change.athlete.id === athleteId);

async function statusOf(who: Caller, month = MONTH): Promise<MonthBody> {
  const response = await monthStatus(who, month);
  expect(response.statusCode).toBe(200);
  return response.json<MonthBody>();
}

async function reopened(who: Caller): Promise<MonthBody> {
  const response = await reopen(who);
  expect(response.statusCode).toBe(201);
  return response.json<MonthBody>();
}

async function reopeningRows() {
  return db()
    .select()
    .from(attendanceMonthReopenings)
    .orderBy(asc(attendanceMonthReopenings.reopenedAt));
}

/** The audit log is append-only and shared by the tests: each looks at its own rows. */
async function monthAudit(by: { actor?: Caller; entityId?: string }) {
  const conditions: SQL[] = [eq(auditLogs.entity, 'attendance_month')];
  if (by.actor) conditions.push(eq(auditLogs.actorUserId, by.actor.userId));
  if (by.entityId) conditions.push(eq(auditLogs.entityId, by.entityId));
  return db()
    .select()
    .from(auditLogs)
    .where(and(...conditions))
    .orderBy(asc(auditLogs.id));
}

/** A coached group with one active member and a roll call opened on 2026-11-20. */
async function novemberRollCall() {
  clock = IN_NOVEMBER;
  const s = await f.rollCall('2026-11-20');
  const { id } = await f.opened(s.assignmentId, s.coach);
  clock = CLOSED;
  return { ...s, sessionId: id, athlete: s.athletes.active };
}

// Status

describe('GET /attendance/months/:month', () => {
  it('answers open before the close, with the last day marks are accepted', async () => {
    clock = IN_NOVEMBER;
    const manager = await caller(['management']);
    expect(await statusOf(manager)).toEqual({
      month: MONTH,
      status: 'open',
      closeDate: '2026-12-05',
      reopenings: [],
      decidedAfterClose: [],
    });
  });

  it('answers closed after day 5 and reopened while a reopening is active', async () => {
    const admin = await caller(['admin']);
    expect((await statusOf(admin)).status).toBe('closed');
    await reopened(admin);
    expect((await statusOf(admin)).status).toBe('reopened');
    clock = new Date(CLOSED.getTime() + 8 * DAY_MS);
    expect((await statusOf(admin)).status).toBe('closed');
  });

  it('opens to coaches (the report screen) and refuses family with 403', async () => {
    const coach = await caller(['coach']);
    expect((await monthStatus(coach)).statusCode).toBe(200);
    const member = await f.athleteCaller();
    const guardian = await f.guardianOf(member.athleteId);
    for (const who of [member, guardian]) expect((await monthStatus(who)).statusCode).toBe(403);
    expect((await monthStatus(null)).statusCode).toBe(401);
  });

  it('answers 400 for a malformed month', async () => {
    const manager = await caller(['management']);
    for (const month of ['2026-13', '2026-1', 'novembro', '2026-11-01']) {
      expect((await monthStatus(manager, month)).statusCode).toBe(400);
    }
  });
});

// Reopen (M6-D12)

describe('POST /attendance/months/:month/reopen', () => {
  it('reopens a closed month for 7 days, storing day 1 of the month, audited', async () => {
    const admin = await caller(['admin']);
    const body = await reopened(admin);
    expect(body.status).toBe('reopened');
    expect(body.reopenings).toEqual([
      {
        id: anyString,
        reason: 'Chamada do dia 20 corrigida',
        reopenedAt: CLOSED.toISOString(),
        reopenedBy: { userId: admin.userId, fullName: anyString },
        closesAt: new Date(CLOSED.getTime() + 7 * DAY_MS).toISOString(),
        closedAt: null,
        closedBy: null,
        active: true,
        changes: [],
      },
    ]);
    const [row] = await reopeningRows();
    expect(row!.month).toBe('2026-11-01');
    const audit = await monthAudit({ actor: admin });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'attendance.month_reopen',
      entityId: row!.id,
      actorUserId: admin.userId,
    });
    expect(audit[0]!.changes).toMatchObject({ month: { before: null, after: MONTH } });
  });

  it('refuses a month that is not closed yet with 409 attendance_month_open', async () => {
    clock = IN_NOVEMBER;
    const manager = await caller(['management']);
    for (const month of [MONTH, '2026-12', '2027-03']) {
      const response = await reopen(manager, undefined, month);
      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('attendance_month_open');
    }
    expect(await reopeningRows()).toEqual([]);
  });

  it('refuses a second reopening while one is active', async () => {
    const admin = await caller(['admin']);
    await reopened(admin);
    const response = await reopen(admin);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_month_already_reopened');
    expect(await reopeningRows()).toHaveLength(1);
  });

  it('gives one reopening to two requests at once', async () => {
    const admin = await caller(['admin']);
    const manager = await caller(['management']);
    const results = await Promise.all([reopen(admin), reopen(manager)]);
    expect(results.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    expect(await reopeningRows()).toHaveLength(1);
  });

  it('reopens again after the earlier reopening expired, closing it at its end', async () => {
    const admin = await caller(['admin']);
    const first = await reopened(admin);
    const firstClosesAt = first.reopenings[0]!.closesAt;
    clock = new Date(CLOSED.getTime() + 8 * DAY_MS);

    const response = await reopen(admin, { reason: 'Outra correção' });
    expect(response.statusCode).toBe(201);
    const body = response.json<MonthBody>();
    expect(body.status).toBe('reopened');
    expect(body.reopenings.map((r) => [r.reason, r.active])).toEqual([
      ['Chamada do dia 20 corrigida', false],
      ['Outra correção', true],
    ]);
    const rows = await reopeningRows();
    expect(rows).toHaveLength(2);
    // Nobody closed it: it ended on its own at `closes_at`.
    expect(rows[0]).toMatchObject({ closedBy: null });
    expect(rows[0]!.closedAt?.toISOString()).toBe(firstClosesAt);
    expect(rows[1]!.month).toBe('2026-11-01');
  });

  it('refuses a coach with 403 and changes nothing', async () => {
    const coach = await caller(['coach']);
    const response = await reopen(coach);
    expect(response.statusCode).toBe(403);
    expect(await reopeningRows()).toEqual([]);
    expect(await monthAudit({ actor: coach })).toEqual([]);
    expect((await reopen(null)).statusCode).toBe(401);
  });

  it('needs a reason of at most 500 characters', async () => {
    const admin = await caller(['admin']);
    for (const body of [{}, { reason: '' }, { reason: '   ' }, { reason: 'x'.repeat(501) }]) {
      expect((await reopen(admin, body)).statusCode).toBe(400);
    }
    expect((await reopen(admin, { reason: 'x'.repeat(500) })).statusCode).toBe(201);
  });
});

// Close (M6-D12)

describe('POST /attendance/months/:month/close', () => {
  it('ends the active reopening, audited, and the month refuses writes again', async () => {
    const s = await novemberRollCall();
    const admin = await caller(['admin']);
    const { reopenings } = await reopened(admin);
    clock = new Date(CLOSED.getTime() + DAY_MS);

    const response = await closeMonth(admin);
    expect(response.statusCode).toBe(204);
    const [row] = await reopeningRows();
    expect(row).toMatchObject({ closedBy: admin.userId });
    expect(row!.closedAt?.toISOString()).toBe(clock.toISOString());
    const audit = await monthAudit({ entityId: reopenings[0]!.id });
    expect(audit.map((entry) => entry.action)).toEqual([
      'attendance.month_reopen',
      'attendance.month_close',
    ]);
    expect(audit[1]!.entityId).toBe(reopenings[0]!.id);

    const status = await statusOf(admin);
    expect(status.status).toBe('closed');
    expect(status.reopenings[0]).toMatchObject({
      active: false,
      closedBy: { userId: admin.userId, fullName: anyString },
    });
    const write = await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'present', markedAt: '2026-11-20T15:10:00Z' },
    ]);
    expect(write.statusCode).toBe(409);
  });

  it('answers 409 when the month has no active reopening', async () => {
    const admin = await caller(['admin']);
    const response = await closeMonth(admin);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_month_not_reopened');
    await reopened(admin);
    clock = new Date(CLOSED.getTime() + 8 * DAY_MS);
    expect(errorOf(await closeMonth(admin)).code).toBe('attendance_month_not_reopened');
  });

  it('closes only its own month when two months are reopened at once', async () => {
    const admin = await caller(['admin']);
    expect((await reopen(admin, undefined, '2026-10')).statusCode).toBe(201);
    await reopened(admin);

    expect((await closeMonth(admin)).statusCode).toBe(204);
    expect((await statusOf(admin)).status).toBe('closed');
    const october = await statusOf(admin, '2026-10');
    expect(october.status).toBe('reopened');
    expect(october.reopenings[0]).toMatchObject({ active: true, closedAt: null });
  });

  it('refuses a coach with 403 and leaves the reopening active', async () => {
    const admin = await caller(['admin']);
    const { reopenings } = await reopened(admin);
    const coach = await caller(['coach']);
    expect((await closeMonth(coach)).statusCode).toBe(403);
    expect((await closeMonth(null)).statusCode).toBe(401);
    const [row] = await reopeningRows();
    expect(row!.closedAt).toBeNull();
    expect(
      (await monthAudit({ entityId: reopenings[0]!.id })).map((entry) => entry.action),
    ).toEqual(['attendance.month_reopen']);
  });
});

// The change list (M6-D10, D12, D19)

describe('the changes of a reopening', () => {
  it('lists every write made during it, first marks included, never a reason or a note', async () => {
    const s = await novemberRollCall();
    const other = await f.createAthlete();
    const guardian = await f.guardianOf(s.athlete);
    const pending = await f.justify(s.athlete, guardian, {
      fromDate: '2026-11-18',
      toDate: '2026-11-18',
      status: 'pending',
    });
    // A mark made while the month was open is not a change of the reopening.
    clock = IN_NOVEMBER;
    expect(
      (
        await mark(s.sessionId, s.coach, [
          { athleteId: s.athletes.onLeave, status: 'present', markedAt: '2026-11-20T15:01:00Z' },
        ])
      ).statusCode,
    ).toBe(200);
    clock = CLOSED;
    const admin = await caller(['admin']);
    await reopened(admin);

    // A first mark, then a change of it, an athlete added and removed, a justification submitted
    // and one decided.
    await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'absent', markedAt: '2026-12-08T15:00:00Z' },
    ]);
    clock = new Date(CLOSED.getTime() + 60_000);
    await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'present', markedAt: '2026-12-08T15:01:00Z' },
    ]);
    expect((await f.addAthlete(s.sessionId, s.coach, other)).statusCode).toBe(201);
    expect((await f.removeAthlete(s.sessionId, s.coach, other, REMOVAL)).statusCode).toBe(204);
    const submitted = await f.submitJustification(s.athlete, s.coach, {
      fromDate: '2026-11-19',
      toDate: '2026-11-19',
      reason: REASON,
    });
    expect(submitted.statusCode).toBe(201);
    expect((await decide(pending, s.coach, { decision: 'accepted', note: NOTE })).statusCode).toBe(
      200,
    );

    const response = await monthStatus(admin);
    expect(response.body).not.toContain(REASON);
    expect(response.body).not.toContain(NOTE);
    expect(response.body).not.toContain(REMOVAL);
    // The change list names athletes: never kept by a browser or proxy cache.
    expect(response.headers['cache-control']).toBe('no-store');
    const { reopenings } = response.json<MonthBody>();
    const changes = reopenings[0]!.changes;
    expect(
      changes.map((change) => [change.action, change.athlete.id, change.before, change.after]),
    ).toEqual([
      ['attendance.update', s.athlete, null, 'absent'],
      ['attendance.update', s.athlete, 'absent', 'present'],
      ['attendance.athlete_add', other, null, 'present'],
      ['attendance.athlete_remove', other, null, null],
      ['attendance_justification.submit', s.athlete, null, 'accepted'],
      ['attendance_justification.decide', s.athlete, 'pending', 'accepted'],
    ]);
    expect(changes[0]).toMatchObject({
      kind: 'attendance',
      date: '2026-11-20',
      author: { userId: s.coach.userId, fullName: anyString },
      at: anyString,
    });
    expect(changes[4]).toMatchObject({
      kind: 'justification',
      fromDate: '2026-11-19',
      toDate: '2026-11-19',
    });
  });

  it('lists under each reopening of the same month only the writes made during it', async () => {
    const s = await novemberRollCall();
    const admin = await caller(['admin']);
    await reopened(admin);
    await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'absent', markedAt: '2026-12-08T15:00:00Z' },
    ]);
    clock = new Date(CLOSED.getTime() + 60_000);
    expect((await closeMonth(admin)).statusCode).toBe(204);
    clock = new Date(CLOSED.getTime() + 2 * 60_000);
    expect((await reopen(admin, { reason: 'Segunda correção' })).statusCode).toBe(201);
    clock = new Date(CLOSED.getTime() + 3 * 60_000);
    await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'present', markedAt: '2026-12-08T15:03:00Z' },
    ]);

    const { reopenings } = await statusOf(admin);
    expect(reopenings).toHaveLength(2);
    expect(reopenings.map((r) => r.changes.map((change) => [change.before, change.after]))).toEqual(
      [[[null, 'absent']], [['absent', 'present']]],
    );
  });

  it('shows a coach only the changes of athletes they coach', async () => {
    const mine = await novemberRollCall();
    const theirs = await novemberRollCall();
    const admin = await caller(['admin']);
    await reopened(admin);
    for (const s of [mine, theirs]) {
      await mark(s.sessionId, s.coach, [
        { athleteId: s.athlete, status: 'present', markedAt: '2026-12-08T15:00:00Z' },
      ]);
    }

    const coachView = await statusOf(mine.coach);
    expect(coachView.reopenings[0]!.reason).toBe('Chamada do dia 20 corrigida');
    expect(coachView.reopenings[0]!.changes.map((change) => change.athlete.id)).toEqual([
      mine.athlete,
    ]);
    const adminView = await statusOf(admin);
    expect(adminView.reopenings[0]!.changes.map((change) => change.athlete.id).sort()).toEqual(
      [mine.athlete, theirs.athlete].sort(),
    );
  });

  it('lists decisions made after the close without a reopening, for the coach of the athlete only', async () => {
    const s = await novemberRollCall();
    const guardian = await f.guardianOf(s.athlete);
    const pending = await f.justify(s.athlete, guardian, {
      fromDate: '2026-11-20',
      toDate: '2026-11-20',
      status: 'pending',
    });
    clock = new Date('2026-12-07T15:00:00Z');
    const decided = await decide(pending, s.coach, { decision: 'refused', note: NOTE });
    expect(decided.statusCode).toBe(200);

    const manager = await caller(['management']);
    const response = await monthStatus(manager);
    expect(response.body).not.toContain(NOTE);
    const body = response.json<MonthBody>();
    expect(body.reopenings).toEqual([]);
    expect(decidedFor(body, s.athlete)).toEqual([
      {
        kind: 'justification',
        action: 'attendance_justification.decide',
        at: anyString,
        author: { userId: s.coach.userId, fullName: anyString },
        athlete: { id: s.athlete, fullName: anyString },
        fromDate: '2026-11-20',
        toDate: '2026-11-20',
        before: 'pending',
        after: 'refused',
      },
    ]);
    // Not a change of October, and invisible to a coach of another group.
    expect(decidedFor(await statusOf(manager, '2026-10'), s.athlete)).toEqual([]);
    const otherCoach = await caller(['coach']);
    await f.createGroup(otherCoach);
    expect(decidedFor(await statusOf(otherCoach), s.athlete)).toEqual([]);
  });

  it('lists a decision after the close under the closed months of its period only', async () => {
    const s = await novemberRollCall();
    const guardian = await f.guardianOf(s.athlete);
    const pending = await f.justify(s.athlete, guardian, {
      fromDate: '2026-10-30',
      toDate: '2026-11-02',
      status: 'pending',
    });
    // October closed after 2026-11-05; November is still open.
    clock = new Date('2026-11-10T15:00:00Z');
    expect((await decide(pending, s.coach, { decision: 'accepted' })).statusCode).toBe(200);

    const manager = await caller(['management']);
    expect(decidedFor(await statusOf(manager, '2026-10'), s.athlete)).toEqual([
      expect.objectContaining({ fromDate: '2026-10-30', toDate: '2026-11-02', after: 'accepted' }),
    ]);
    expect(decidedFor(await statusOf(manager, MONTH), s.athlete)).toEqual([]);
  });

  it('leaves out the changes of a deleted person (M6-D25)', async () => {
    const s = await novemberRollCall();
    const admin = await caller(['admin']);
    await reopened(admin);
    await mark(s.sessionId, s.coach, [
      { athleteId: s.athlete, status: 'present', markedAt: '2026-12-08T15:00:00Z' },
    ]);
    await f.deletePersonOf(s.athlete);
    expect((await statusOf(admin)).reopenings[0]!.changes).toEqual([]);
  });
});
