import { PassThrough } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attendanceFixtures } from '../../../test/helpers/attendance-fixtures.js';
import type { Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp, type AppDeps } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  attendanceSessions,
  emailOutbox,
  eventParticipations,
  events,
  foundationSettings,
  groupMembers,
  groups,
  people,
  scheduledRuns,
} from '../../db/schema/index.js';
import type { EmailMessage } from '../email/email.drivers.js';
import { processNextEmail } from '../email/email.worker.js';
import type { CronEngine } from './monthly-email.scheduler.js';
import { runMonthlyAttendanceEmail } from './monthly-email.service.js';

// The monthly attendance email (M6-D21, D22) against a real Postgres: the ledger, the outbox row
// built from the M6-6 report, and the scheduler inside the app. The clock is always injected.

/** 07:00 in Rio Verde on 6 December 2026: November has closed and its email is due. */
const DUE = new Date('2026-12-06T10:00:00Z');
const MONTH = '2026-11';
const NOTICE_EMAIL = 'gestao@example.org';

let database: TestDatabase;
let connection: DbConnection;
/** A second pool, standing for a second API instance. */
let second: DbConnection;
let app: FastifyInstance;
let clock = DUE;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-email');
let manager: Caller;
const ids = { ana: '', bruno: '', carla: '', davi: '', sub14: '', sub16: '' };

async function rename(athleteId: string, fullName: string) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set({ fullName }).where(eq(people.id, row!.personId));
}

async function namedGroup(coach: Caller, name: string) {
  const groupId = await f.createGroup(coach);
  await db().update(groups).set({ name }).where(eq(groups.id, groupId));
  return groupId;
}

/** Opens a roll call on `date` and marks the athletes given. */
async function rollCallOn(
  coach: Caller,
  trainingId: string,
  target: { groupId: string } | { athleteId: string },
  date: string,
  set: Record<string, 'present' | 'absent' | 'excused'>,
) {
  const assignmentId = await f.insertAssignment(trainingId, target, {
    date,
    createdBy: coach.userId,
  });
  clock = new Date(`${date}T15:00:00Z`);
  const session = await f.opened(assignmentId, coach);
  clock = new Date(`${date}T15:10:00Z`);
  const response = await f.mark(
    session.id,
    coach,
    Object.entries(set).map(([athleteId, status]) => ({
      athleteId,
      status,
      markedAt: `${date}T15:05:00Z`,
    })),
  );
  expect(response.statusCode).toBe(200);
  clock = DUE;
}

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  second = createDb(database.url);
  app = await buildApp({
    config: testConfig(database.url),
    db: connection.db,
    email: { worker: false },
    now: () => clock,
  });

  // November: Ana below the threshold (2 present, 2 absent, 1 justified), in two groups; Bruno
  // present; Carla only in an individual training; Davi on leave all month.
  const coach = await f.caller(['coach']);
  manager = await f.caller(['management']);
  ids.sub14 = await namedGroup(coach, 'Sub-14');
  ids.sub16 = await namedGroup(coach, 'Sub-16');
  for (const key of ['ana', 'bruno', 'carla', 'davi'] as const) ids[key] = await f.createAthlete();
  await rename(ids.ana, 'Ana Souza');
  await rename(ids.bruno, 'Bruno Lima');
  await rename(ids.carla, 'Carla Dias');
  await rename(ids.davi, 'Davi Rocha');
  for (const id of [ids.ana, ids.bruno, ids.davi]) await f.addMember(ids.sub14, id, '2026-10-01');
  await f.addMember(ids.sub16, ids.ana, '2026-10-01');
  await f.setStatus(ids.davi, 'on_leave');
  const training = await f.createTraining(coach);
  const days = [
    ['2026-11-02', 'absent'],
    ['2026-11-09', 'absent'],
    ['2026-11-16', 'absent'],
    ['2026-11-23', 'present'],
  ] as const;
  for (const [date, status] of days) {
    await rollCallOn(coach, training.id, { groupId: ids.sub14 }, date, {
      [ids.ana]: status,
      [ids.bruno]: 'present',
    });
  }
  await rollCallOn(coach, training.id, { groupId: ids.sub16 }, '2026-11-03', {
    [ids.ana]: 'present',
  });
  await rollCallOn(coach, training.id, { athleteId: ids.carla }, '2026-11-05', {
    [ids.carla]: 'present',
  });
  // Both carry the fixture's reason, "Consulta médica": it must never leave the database.
  await f.justify(ids.ana, coach, {
    fromDate: '2026-11-16',
    toDate: '2026-11-16',
    status: 'accepted',
  });
  await f.justify(ids.ana, coach, {
    fromDate: '2026-11-30',
    toDate: '2026-11-30',
    status: 'pending',
  });
});

afterEach(async () => {
  clock = DUE;
  await db().delete(scheduledRuns);
  await db().delete(emailOutbox);
  await db().delete(foundationSettings);
});

afterAll(async () => {
  await app.close();
  await second.close();
  await connection.close();
  await database.stop();
});

async function noticeEmail(address: string | null) {
  await db()
    .insert(foundationSettings)
    .values({ id: 1, noticeEmail: address })
    .onConflictDoUpdate({ target: foundationSettings.id, set: { noticeEmail: address } });
}

function recordingLog() {
  const lines: { level: string; data: object; message: string }[] = [];
  const at = (level: string) => (data: object, message: string) => {
    lines.push({ level, data, message });
  };
  return { lines, info: at('info'), warn: at('warn'), error: at('error'), debug: at('debug') };
}

const run = (now: Date, log = recordingLog(), on = db()) =>
  runMonthlyAttendanceEmail(on, { now: () => now, log });

const outbox = () => db().select().from(emailOutbox);
const runs = () => db().select().from(scheduledRuns).orderBy(scheduledRuns.period);

/** Makes every insert into the outbox fail until the returned function is called. */
async function breakOutbox() {
  await db().execute(sql`
    create function fail_outbox() returns trigger language plpgsql as
    $$ begin raise exception 'outbox unavailable'; end $$`);
  await db().execute(sql`
    create trigger fail_outbox before insert on email_outbox
    for each row execute function fail_outbox()`);
  return async () => {
    await db().execute(sql`drop trigger fail_outbox on email_outbox`);
    await db().execute(sql`drop function fail_outbox()`);
  };
}

function fakeCron() {
  const jobs: (() => Promise<void>)[] = [];
  /** Whether the job at the same index was stopped. */
  const stopped: boolean[] = [];
  const cron: CronEngine = {
    schedule(_expression, _timeZone, task) {
      const index = jobs.push(task) - 1;
      stopped.push(false);
      return {
        stop: () => {
          stopped[index] = true;
        },
      };
    },
  };
  return { cron, jobs, stopped };
}

describe('runMonthlyAttendanceEmail', () => {
  it('at day 6 07:00 queues one email with the report of the closed month and records the run', async () => {
    await noticeEmail(NOTICE_EMAIL);

    expect(await run(DUE)).toBe('queued');

    expect(await runs()).toEqual([{ job: 'attendance_monthly', period: MONTH, ranAt: DUE }]);
    const rows = await outbox();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      toEmail: NOTICE_EMAIL,
      template: 'attendance_monthly',
      status: 'queued',
    });
    const group14 = { id: ids.sub14, name: 'Sub-14' };
    const group16 = { id: ids.sub16, name: 'Sub-16' };
    const row = (
      fullName: string,
      memberOf: { id: string; name: string }[],
      [percentage, present, expectedDays, excused]: [number | null, number, number, number],
      belowThreshold = false,
    ) => ({
      fullName,
      groups: memberOf,
      percentage,
      present,
      expectedDays,
      excused,
      belowThreshold,
    });
    expect(rows[0]!.payload).toEqual({
      month: MONTH,
      threshold: 60,
      minDays: 3,
      totals: {
        athletes: 4,
        belowThreshold: 1,
        present: 7,
        absent: 2,
        excused: 5,
        expectedDays: 14,
      },
      athletes: [
        row('Ana Souza', [group14, group16], [50, 2, 5, 1], true),
        row('Bruno Lima', [group14], [100, 4, 4, 0]),
        row('Carla Dias', [], [100, 1, 1, 0]),
        row('Davi Rocha', [group14], [null, 0, 4, 4]),
      ],
      pendingJustifications: 1,
    });
    expect(JSON.stringify(rows[0]!.payload)).not.toMatch(/Consulta|Afastado/);
  });

  it('leaves out an athlete made inactive before the month, with no record in it', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const gone = await f.createAthlete();
    await rename(gone, 'Elisa Prado');
    await f.addMember(ids.sub14, gone, '2026-10-01');
    await db()
      .update(athletes)
      .set({ status: 'inactive', leftAt: '2026-11-01' })
      .where(eq(athletes.id, gone));
    try {
      await run(DUE);

      const [row] = await outbox();
      const sent = row!.payload as { athletes: { fullName: string }[] };
      expect(sent.athletes.map((a) => a.fullName)).toEqual([
        'Ana Souza',
        'Bruno Lima',
        'Carla Dias',
        'Davi Rocha',
      ]);
    } finally {
      await db().delete(groupMembers).where(eq(groupMembers.athleteId, gone));
    }
  });

  it('carries the same numbers as GET /attendance/report', async () => {
    await noticeEmail(NOTICE_EMAIL);
    await run(DUE);
    const response = await f.call('GET', `/api/attendance/report?month=${MONTH}`, manager);
    const report = response.json<{
      rows: { athlete: { fullName: string }; percentage: number | null; present: number }[];
    }>();
    const [row] = await outbox();
    const sent = row!.payload as {
      athletes: { fullName: string; percentage: number | null; present: number }[];
    };
    expect(sent.athletes.map((a) => [a.fullName, a.percentage, a.present])).toEqual(
      report.rows.map((r) => [r.athlete.fullName, r.percentage, r.present]),
    );
  });

  it('queues nothing on a second run for the same month', async () => {
    await noticeEmail(NOTICE_EMAIL);
    await run(DUE);

    expect(await run(new Date('2026-12-06T11:00:00Z'))).toBe('already_run');
    expect(await run(new Date('2026-12-31T12:00:00Z'))).toBe('already_run');

    expect(await outbox()).toHaveLength(1);
    expect(await runs()).toHaveLength(1);
  });

  it.each([
    ['on day 5', '2026-12-05T15:00:00Z'],
    ['on day 6 at 06:59', '2026-12-06T09:59:00Z'],
  ])('does nothing %s', async (_name, now) => {
    await noticeEmail(NOTICE_EMAIL);
    expect(await run(new Date(now))).toBe('not_due');
    expect(await runs()).toHaveLength(0);
    expect(await outbox()).toHaveLength(0);
  });

  it('sends December in January of the next year, as its own run', async () => {
    await noticeEmail(NOTICE_EMAIL);
    await run(DUE);

    expect(await run(new Date('2027-01-06T10:00:00Z'))).toBe('queued');

    expect((await runs()).map((row) => row.period)).toEqual([MONTH, '2026-12']);
    expect((await outbox()).map((row) => (row.payload as { month: string }).month).sort()).toEqual([
      MONTH,
      '2026-12',
    ]);
  });

  it('records the run without an email when the notice email is empty, and warns', async () => {
    await noticeEmail(null);
    const log = recordingLog();

    expect(await run(DUE, log)).toBe('no_notice_email');

    expect(await runs()).toHaveLength(1);
    expect(await outbox()).toHaveLength(0);
    expect(log.lines).toEqual([
      {
        level: 'warn',
        data: { job: 'attendance_monthly', period: MONTH },
        message: 'monthly attendance email not sent: the notice email is empty',
      },
    ]);
    // Filling the address in afterwards does not send a month already recorded.
    await noticeEmail(NOTICE_EMAIL);
    expect(await run(DUE)).toBe('already_run');
    expect(await outbox()).toHaveLength(0);
  });

  it('treats a missing settings row as an empty notice email', async () => {
    expect(await run(DUE)).toBe('no_notice_email');
    expect(await outbox()).toHaveLength(0);
  });

  it('queues one email when two instances run at once', async () => {
    await noticeEmail(NOTICE_EMAIL);

    const outcomes = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        run(DUE, recordingLog(), index % 2 === 0 ? db() : second.db),
      ),
    );

    expect(outcomes.filter((outcome) => outcome === 'queued')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === 'already_run')).toHaveLength(5);
    expect(await outbox()).toHaveLength(1);
    expect(await runs()).toHaveLength(1);
  });

  it('makes a second instance wait for a run in progress, then do nothing', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const blocker = createDb(database.url);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    // Holds the outbox, so the first run stops with its ledger row inserted and not committed.
    const holder = blocker.db.transaction(async (tx) => {
      await tx.execute(sql`lock table email_outbox in exclusive mode`);
      locked();
      await held;
    });
    await lockTaken;
    const waiting = async () => {
      const result = await blocker.db.execute(
        sql`select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`,
      );
      return (result[0] as { n: number }).n;
    };

    const started: Promise<string>[] = [];
    try {
      started.push(run(DUE));
      await vi.waitFor(async () => expect(await waiting()).toBe(1), { timeout: 10_000 });
      started.push(run(DUE, recordingLog(), second.db));
      await vi.waitFor(async () => expect(await waiting()).toBe(2), { timeout: 10_000 });
    } finally {
      // Always let go of the outbox, or a failure here would hang every later test.
      release();
      await holder;
      await blocker.close();
    }

    expect(await Promise.all(started)).toEqual(['queued', 'already_run']);
    expect(await outbox()).toHaveLength(1);
  });

  it('leaves no run behind when queueing the email fails, so the next run sends it', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const repair = await breakOutbox();

    await expect(run(DUE)).rejects.toThrow();
    expect(await runs()).toHaveLength(0);
    await repair();

    expect(await run(new Date('2026-12-06T11:00:00Z'))).toBe('queued');
    expect(await outbox()).toHaveLength(1);
  });

  it('leaves no email behind when the run cannot be committed (one transaction)', async () => {
    await noticeEmail(NOTICE_EMAIL);
    // Deferred to the commit, so it fails after the email was already queued.
    await db().execute(sql`
      create function fail_run() returns trigger language plpgsql as
        'begin raise exception ''commit refused''; end'`);
    await db().execute(sql`
      create constraint trigger fail_run after insert on scheduled_runs
        deferrable initially deferred for each row execute function fail_run()`);
    try {
      await expect(run(DUE)).rejects.toThrow();
    } finally {
      await db().execute(sql`drop trigger fail_run on scheduled_runs`);
      await db().execute(sql`drop function fail_run()`);
    }

    expect(await runs()).toHaveLength(0);
    expect(await outbox()).toHaveLength(0);
  });

  it('is delivered with the report and leaves only the month in the outbox', async () => {
    await noticeEmail(NOTICE_EMAIL);
    await run(DUE);
    const sent: EmailMessage[] = [];

    await processNextEmail(db(), {
      config: testConfig(database.url),
      driver: {
        send: (message) => {
          sent.push(message);
          return Promise.resolve();
        },
      },
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(NOTICE_EMAIL);
    expect(sent[0]!.text).toContain('- Ana Souza (Sub-14, Sub-16): frequência: 50%');
    expect(sent[0]!.text).toContain('/frequencia?month=2026-11');
    expect(`${sent[0]!.text}${sent[0]!.html}`).not.toMatch(/Consulta|Afastado/);
    expect((await outbox())[0]).toMatchObject({ status: 'sent', payload: { month: MONTH } });
    expect(await run(DUE)).toBe('already_run');
  });
});

describe('blank records in the monthly email (M6-D17)', () => {
  // February 2027, apart from the November of the tests above: its own group and athletes.
  /** 23:59:59.999 of 5 March in Rio Verde: February is still open. */
  const BEFORE_CLOSE = new Date('2027-03-06T02:59:59.999Z');
  /** 07:00 of 6 March: the first moment February's email may run. */
  const FEBRUARY_DUE = new Date('2027-03-06T10:00:00Z');
  const FEBRUARY = '2027-02';

  interface Figures {
    present: number;
    excused: number;
    expectedDays: number;
    percentage: number | null;
    belowThreshold: boolean;
  }
  const figures = (name: string, row: Figures) => [
    name,
    row.present,
    row.excused,
    row.expectedDays,
    row.percentage,
    row.belowThreshold,
  ];

  async function februaryReport() {
    const response = await f.call('GET', `/api/attendance/report?month=${FEBRUARY}`, manager);
    expect(response.statusCode).toBe(200);
    return response.json<{
      rows: (Figures & { athlete: { fullName: string }; absent: number })[];
    }>();
  }

  it('counts them as absences, the same numbers as the report and the CSV', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const coach = await f.caller(['coach']);
    const groupId = await namedGroup(coach, 'Fevereiro');
    const came = await f.createAthlete();
    const blank = await f.createAthlete();
    await rename(came, 'Elisa Prado');
    await rename(blank, 'Fabio Nunes');
    for (const id of [came, blank]) await f.addMember(groupId, id, '2027-02-01');
    const training = await f.createTraining(coach);
    for (const date of ['2027-02-02', '2027-02-09', '2027-02-16']) {
      await rollCallOn(coach, training.id, { groupId }, date, { [came]: 'present' });
    }

    // Still open: the blank records count for nothing, and the email is not due.
    clock = BEFORE_CLOSE;
    const open = (await februaryReport()).rows.find(
      (row) => row.athlete.fullName === 'Fabio Nunes',
    );
    expect(open).toMatchObject({ absent: 0, expectedDays: 0 });
    expect(await run(BEFORE_CLOSE)).toBe('not_due');

    clock = FEBRUARY_DUE;
    expect(await run(FEBRUARY_DUE)).toBe('queued');
    const [queued] = await outbox();
    const sent = queued!.payload as {
      totals: { absent: number; belowThreshold: number };
      athletes: (Figures & { fullName: string })[];
    };
    const report = await februaryReport();
    expect(sent.athletes.map((row) => figures(row.fullName, row))).toEqual(
      report.rows.map((row) => figures(row.athlete.fullName, row)),
    );
    expect(sent.athletes[0]).toMatchObject({
      fullName: 'Fabio Nunes',
      percentage: 0,
      expectedDays: 3,
      belowThreshold: true,
    });
    expect(sent.totals).toMatchObject({ absent: 3, belowThreshold: 1 });
    expect(report.rows.reduce((total, row) => total + row.absent, 0)).toBe(3);

    const csv = await f.call('GET', `/api/attendance/report.csv?month=${FEBRUARY}`, manager);
    expect(csv.body).toContain('Fabio Nunes;Fevereiro;0;3;0;3;0%;Sim;0;0\r\n');
  });
});

describe('a roll call nobody took in the monthly email (M6-D17)', () => {
  // April 2027, apart from the months above: its own group and athletes.
  /** 07:00 of 6 May: the first moment April's email may run. */
  const APRIL_DUE = new Date('2027-05-06T10:00:00Z');
  const APRIL = '2027-04';

  it('adds no expected day, the same numbers as the report and the CSV', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const coach = await f.caller(['coach']);
    const groupId = await namedGroup(coach, 'Abril');
    const marked = await f.createAthlete();
    const onLeave = await f.createAthlete();
    await rename(marked, 'Gabi Moraes');
    await rename(onLeave, 'Hugo Reis');
    for (const id of [marked, onLeave]) await f.addMember(groupId, id, '2027-04-01');
    const training = await f.createTraining(coach);
    await rollCallOn(coach, training.id, { groupId }, '2027-04-06', {
      [marked]: 'present',
      [onLeave]: 'present',
    });
    await rollCallOn(coach, training.id, { groupId }, '2027-04-13', {
      [marked]: 'absent',
      [onLeave]: 'present',
    });
    // Nobody is marked present or absent: one excused by hand, one "Afastado".
    await f.setStatus(onLeave, 'on_leave');
    await rollCallOn(coach, training.id, { groupId }, '2027-04-20', { [marked]: 'excused' });

    clock = APRIL_DUE;
    expect(await run(APRIL_DUE)).toBe('queued');
    const [queued] = await outbox();
    const sent = queued!.payload as {
      totals: { excused: number; expectedDays: number; belowThreshold: number };
      athletes: { fullName: string; expectedDays: number; excused: number }[];
    };
    expect(sent.totals).toMatchObject({ excused: 0, expectedDays: 4, belowThreshold: 0 });
    const gabi = sent.athletes.find((row) => row.fullName === 'Gabi Moraes');
    expect(gabi).toMatchObject({
      percentage: 50,
      expectedDays: 2,
      excused: 0,
      belowThreshold: false,
    });

    const response = await f.call('GET', `/api/attendance/report?month=${APRIL}`, manager);
    const report = response.json<{
      rows: { athlete: { fullName: string }; expectedDays: number; excused: number }[];
    }>();
    expect(sent.athletes.map((row) => [row.fullName, row.expectedDays, row.excused])).toEqual(
      report.rows.map((row) => [row.athlete.fullName, row.expectedDays, row.excused]),
    );
    const csv = await f.call('GET', `/api/attendance/report.csv?month=${APRIL}`, manager);
    expect(csv.body).toContain('Gabi Moraes;Abril;1;1;0;2;50%;Não;0;0\r\n');
    expect(csv.body).toContain('Hugo Reis;Abril;2;0;0;2;100%;Não;0;0\r\n');
  });
});

describe('scheduler in the app', () => {
  const build = (deps: Pick<AppDeps, 'scheduler' | 'logStream'> & { enabled: boolean; at: Date }) =>
    buildApp({
      config: testConfig(database.url, {
        schedulerEnabled: deps.enabled,
        logLevel: deps.logStream ? 'info' : 'fatal',
      }),
      db: connection.db,
      email: { worker: false },
      now: () => deps.at,
      ...(deps.scheduler ? { scheduler: deps.scheduler } : {}),
      ...(deps.logStream ? { logStream: deps.logStream } : {}),
    });

  it('catches up on startup on day 9 and sends nothing more on later ticks or restarts', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const now = new Date('2026-12-09T14:00:00Z');
    for (let start = 0; start < 2; start += 1) {
      const { cron, jobs } = fakeCron();
      const instance = await build({ enabled: true, at: now, scheduler: { cron } });
      await instance.ready();
      // The monthly and the hourly schedules, then the daily purge of unattached site images.
      expect(jobs).toHaveLength(3);
      for (const tick of jobs) await tick();
      await instance.close();
    }
    expect((await runs()).map((row) => row.period)).toEqual([MONTH]);
    expect(await outbox()).toHaveLength(1);
  });

  it('stops the schedules when the app closes, and a tick after that runs nothing (DEV-202)', async () => {
    const { cron, jobs, stopped } = fakeCron();
    const instance = await build({ enabled: true, at: DUE, scheduler: { cron } });
    await instance.ready();
    expect(stopped.slice(0, 2)).toEqual([false, false]);
    await instance.close();

    // The monthly and the hourly schedules are the first two.
    expect(stopped.slice(0, 2)).toEqual([true, true]);
    await connection.db.delete(scheduledRuns);
    await jobs[1]!();
    expect(await runs()).toHaveLength(0);
  });

  it('schedules nothing and sends nothing when disabled', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const { cron, jobs } = fakeCron();
    const instance = await build({ enabled: false, at: DUE, scheduler: { cron } });
    await instance.ready();
    await instance.close();
    expect(jobs).toHaveLength(0);
    expect(await runs()).toHaveLength(0);
  });

  it('keeps serving after a failed run and logs no personal data', async () => {
    await noticeEmail(NOTICE_EMAIL);
    const repair = await breakOutbox();
    const lines: string[] = [];
    const logStream = new PassThrough();
    logStream.on('data', (chunk: Buffer) => lines.push(chunk.toString()));
    const { cron, jobs } = fakeCron();
    const instance = await build({ enabled: true, at: DUE, scheduler: { cron }, logStream });
    await instance.ready();
    await jobs[1]!();

    expect((await instance.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect(await runs()).toHaveLength(0);
    await repair();
    await jobs[1]!();
    expect(await outbox()).toHaveLength(1);
    await instance.close();

    const log = lines.join('');
    expect(log).toContain('scheduled job failed');
    expect(log).not.toMatch(/Ana Souza|Consulta|gestao@example\.org/);
  });
});

// Last in the file: these event days stay in November (M7-D35).
describe('event roll calls in the monthly email (M7-D35)', () => {
  /** A roll call of an event day of November with `athleteId` present. */
  async function eventDay(athleteId: string, countsForAttendance: boolean) {
    const [event] = await db()
      .insert(events)
      .values({
        title: 'Festival de Atletismo',
        type: 'foundation_event',
        access: 'exclusive',
        startsAt: new Date('2026-11-14T12:00:00Z'),
        endsAt: new Date('2026-11-14T20:00:00Z'),
        countsForAttendance: true,
        createdBy: manager.userId,
      })
      .returning({ id: events.id });
    await db().insert(eventParticipations).values({
      eventId: event!.id,
      athleteId,
      origin: 'convoked',
      addedBy: manager.userId,
      rsvp: 'yes',
      rsvpBy: manager.userId,
      rsvpAt: DUE,
    });
    clock = new Date('2026-11-14T15:00:00Z');
    const url = `/api/events/${event!.id}/attendance/2026-11-14`;
    const opening = await f.call('POST', url, manager);
    expect(opening.statusCode, opening.body).toBe(201);
    const [session] = await db()
      .select({ id: attendanceSessions.id })
      .from(attendanceSessions)
      .where(eq(attendanceSessions.eventId, event!.id));
    const marked = await f.mark(session!.id, manager, [
      { athleteId, status: 'present', markedAt: '2026-11-14T15:00:00Z' },
    ]);
    expect(marked.statusCode).toBe(200);
    if (!countsForAttendance) {
      await db().update(events).set({ countsForAttendance: false }).where(eq(events.id, event!.id));
    }
    clock = DUE;
  }

  it('lists an athlete with only a counting event day, and nobody for one that does not count', async () => {
    const counted = await f.createAthlete();
    const ignored = await f.createAthlete();
    await rename(counted, 'Eva Evento');
    await rename(ignored, 'Igor Ignorado');
    await eventDay(counted, true);
    await eventDay(ignored, false);
    await noticeEmail(NOTICE_EMAIL);

    expect(await run(DUE)).toBe('queued');

    const [queued] = await outbox();
    const sent = queued!.payload as { athletes: { fullName: string }[] };
    expect(sent.athletes.find((row) => row.fullName === 'Eva Evento')).toMatchObject({
      groups: [],
      present: 1,
      expectedDays: 1,
      percentage: 100,
    });
    expect(sent.athletes.map((row) => row.fullName)).not.toContain('Igor Ignorado');
  });
});
