import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attendanceFixtures,
  type MarksResult,
  type SessionBody,
} from '../../../test/helpers/attendance-fixtures.js';
import { errorOf } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  attendanceJustifications,
  attendanceMonthReopenings,
  trainingAssignments,
} from '../../db/schema/index.js';

// Concurrency of the attendance writes (M6-D4, D7, D12, D14, D24). Each test forces one
// interleaving. Either a test-only trigger makes one transaction wait, at a chosen statement, on an
// advisory lock the test holds, or the test's own transaction holds the row; while it is held the
// other request starts, and the row locks must make it wait too.

const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
const GATE = 4343;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let gate: postgres.Sql;
let clock = NOW;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-locks');
const { call, caller, rollCall, open, opened, mark } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  gate = postgres(database.url, { max: 1, onnotice: () => undefined });
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => clock });
  await gate.unsafe(`
    create function test_gate() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock_shared(${GATE});
      return null;
    end $$;
  `);
});

beforeEach(() => {
  clock = NOW;
});

afterEach(async () => {
  await gate.unsafe(`
    drop trigger if exists test_gate on attendance_sessions;
    drop trigger if exists test_gate on attendance_records;
    drop trigger if exists test_gate on training_assignments;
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

async function closeGate(table: string, event: 'insert' | 'update' | 'delete') {
  await gate.unsafe(
    `create trigger test_gate before ${event} on ${table}
     for each statement execute function test_gate()`,
  );
  await gate`select pg_advisory_lock(${GATE})`;
}

async function openGate() {
  await gate`select pg_advisory_unlock(${GATE})`;
}

/** Waits until `count` backends of this database wait on a lock (the gate or a row lock). */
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

describe('opening', () => {
  it('gives one session to two opens at once: 201 and 200', async () => {
    const s = await rollCall(TODAY);
    const manager = await caller(['management']);
    await closeGate('attendance_sessions', 'insert');

    const first = open(s.assignmentId, s.coach);
    await waitForWaiters(1);
    const second = open(s.assignmentId, manager);
    await waitForWaiters(2);
    await openGate();

    const results = await Promise.all([first, second]);
    expect(results.map((response) => response.statusCode).sort()).toEqual([200, 201]);
    const [a, b] = results.map((response) => response.json<SessionBody>().id);
    expect(a).toBe(b);
    expect(await f.sessionRows(s.assignmentId)).toHaveLength(1);
  });

  it('makes a date change wait for an open in progress, then refuse it', async () => {
    const s = await rollCall(TODAY);
    await closeGate('attendance_sessions', 'insert');

    const opening = open(s.assignmentId, s.coach);
    await waitForWaiters(1);
    const moving = call('PATCH', `/api/assignments/${s.assignmentId}`, s.coach, {
      date: '2026-11-30',
    });
    await waitForWaiters(2);
    await openGate();

    const [openedResponse, moved] = await Promise.all([opening, moving]);
    expect(openedResponse.statusCode).toBe(201);
    expect(moved.statusCode).toBe(409);
    expect(errorOf(moved).code).toBe('assignment_has_attendance');
    const [row] = await db()
      .select()
      .from(trainingAssignments)
      .where(eq(trainingAssignments.id, s.assignmentId));
    expect(row!.date).toBe(TODAY);
  });

  it('makes a delete wait for an open in progress, then refuse it', async () => {
    const s = await rollCall(TODAY);
    await closeGate('attendance_sessions', 'insert');

    const opening = open(s.assignmentId, s.coach);
    await waitForWaiters(1);
    const deleting = call('DELETE', `/api/assignments/${s.assignmentId}`, s.coach);
    await waitForWaiters(2);
    await openGate();

    const [openedResponse, deleted] = await Promise.all([opening, deleting]);
    expect(openedResponse.statusCode).toBe(201);
    expect(deleted.statusCode).toBe(409);
    expect(await f.sessionRows(s.assignmentId)).toHaveLength(1);
  });

  it('makes an open wait for a date change in progress, then judge the new date', async () => {
    const s = await rollCall(TODAY);
    await closeGate('training_assignments', 'update');

    const moving = call('PATCH', `/api/assignments/${s.assignmentId}`, s.coach, {
      date: '2026-12-02',
    });
    await waitForWaiters(1);
    const opening = open(s.assignmentId, s.coach);
    await waitForWaiters(2);
    await openGate();

    const [moved, openedResponse] = await Promise.all([moving, opening]);
    expect(moved.statusCode).toBe(200);
    expect(openedResponse.statusCode).toBe(409);
    expect(errorOf(openedResponse).code).toBe('attendance_not_open_yet');
    expect(await f.sessionRows(s.assignmentId)).toEqual([]);
  });
});

describe('two batches on the same records', () => {
  it('never lets an older tap win when the newer batch is still writing', async () => {
    const s = await rollCall(TODAY);
    const manager = await caller(['management']);
    const { id } = await opened(s.assignmentId, s.coach);
    clock = new Date(at(10));
    await closeGate('attendance_records', 'update');

    const newer = mark(id, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: at(6) },
    ]);
    await waitForWaiters(1);
    const older = mark(id, manager, [
      { athleteId: s.athletes.active, status: 'absent', markedAt: at(4) },
    ]);
    await waitForWaiters(2);
    await openGate();

    const [first, second] = await Promise.all([newer, older]);
    expect(first.json<MarksResult>().applied).toHaveLength(1);
    expect(second.json<MarksResult>().stale).toHaveLength(1);
    expect((await f.recordOf(id, s.athletes.active))?.status).toBe('present');
  });

  it('settles two batches touching the same athletes in opposite orders without a deadlock', async () => {
    const s = await rollCall(TODAY);
    const manager = await caller(['management']);
    const { id } = await opened(s.assignmentId, s.coach);
    clock = new Date(at(10));
    const { active, onLeave } = s.athletes;

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        mark(id, index % 2 === 0 ? s.coach : manager, [
          { athleteId: index % 2 === 0 ? active : onLeave, status: 'present', markedAt: at(index) },
          { athleteId: index % 2 === 0 ? onLeave : active, status: 'absent', markedAt: at(index) },
        ]),
      ),
    );
    expect(results.map((response) => response.statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
    // The last taps (index 5, manager): onLeave present, active absent.
    expect((await f.recordOf(id, active))?.status).toBe('absent');
    expect((await f.recordOf(id, onLeave))?.status).toBe('present');
  });
});

describe('a write and the close of the month reopening (DEV-192 must update the row)', () => {
  async function reopenedSession() {
    clock = new Date('2026-11-20T15:00:00Z');
    const s = await rollCall('2026-11-20');
    const { id } = await opened(s.assignmentId, s.coach);
    const admin = await caller(['admin']);
    const reopeningId = await f.reopen('2026-11-01', admin, {
      closesAt: new Date('2026-12-12T15:00:00Z'),
    });
    clock = new Date('2026-12-08T15:00:00Z');
    return { ...s, sessionId: id, admin, reopeningId };
  }

  it('makes a write wait for a close in progress, then refuse it with 409', async () => {
    const s = await reopenedSession();
    const closer = postgres(database.url, { max: 1, onnotice: () => undefined });
    let writing: ReturnType<typeof mark> | undefined;
    try {
      await closer.begin(async (tx) => {
        await tx`
          update attendance_month_reopenings
          set closed_at = now(), closed_by = ${s.admin.userId}
          where id = ${s.reopeningId}
        `;
        writing = mark(s.sessionId, s.coach, [
          { athleteId: s.athletes.active, status: 'present', markedAt: '2026-11-20T15:10:00Z' },
        ]);
        await waitForWaiters(1);
      });
    } finally {
      await closer.end({ timeout: 2 });
    }
    const response = await writing!;
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_month_closed');
    expect((await f.recordOf(s.sessionId, s.athletes.active))?.status).toBeNull();
  });

  it('makes a close wait for a write in progress, so the write lands inside the reopening', async () => {
    const s = await reopenedSession();
    await closeGate('attendance_records', 'update');
    const writing = mark(s.sessionId, s.coach, [
      { athleteId: s.athletes.active, status: 'present', markedAt: '2026-11-20T15:10:00Z' },
    ]);
    await waitForWaiters(1);
    const closer = postgres(database.url, { max: 1, onnotice: () => undefined });
    try {
      const closing = closer`
        update attendance_month_reopenings
        set closed_at = now(), closed_by = ${s.admin.userId}
        where id = ${s.reopeningId}
      `.execute();
      await waitForWaiters(2);
      await openGate();
      const response = await writing;
      expect(response.statusCode).toBe(200);
      await closing;
    } finally {
      await closer.end({ timeout: 2 });
    }
    const audit = (await f.auditOf(s.sessionId)).filter(
      (row) => row.action === 'attendance.update',
    );
    expect(audit).toHaveLength(1);
  });
});

describe('a justification decided while its submitter cancels it (M6-D14)', () => {
  it('makes the cancel wait for the decision, then refuse it with 409', async () => {
    const s = await rollCall(TODAY);
    const guardian = await f.guardianOf(s.athletes.active);
    const id = await f.justify(s.athletes.active, guardian, {
      fromDate: TODAY,
      toDate: TODAY,
      status: 'pending',
    });
    const decider = postgres(database.url, { max: 1, onnotice: () => undefined });
    let cancelling: ReturnType<typeof call> | undefined;
    try {
      await decider.begin(async (tx) => {
        await tx`select 1 from attendance_justifications where id = ${id} for update`;
        cancelling = call('DELETE', `/api/attendance/justifications/${id}`, guardian);
        await waitForWaiters(1);
        await tx`
          update attendance_justifications
          set status = 'accepted', decided_by = ${s.coach.userId}, decided_at = now()
          where id = ${id}
        `;
      });
    } finally {
      await decider.end({ timeout: 2 });
    }

    const response = await cancelling!;
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('justification_decided');
    const [row] = await db()
      .select()
      .from(attendanceJustifications)
      .where(eq(attendanceJustifications.id, id));
    expect(row).toMatchObject({ status: 'accepted', decidedBy: s.coach.userId });
  });
});

describe('a justification submit and "Fechar mês" (M6-D12)', () => {
  it('makes the close wait for a submit in progress, so the submit lands inside the reopening', async () => {
    const s = await rollCall('2026-11-20');
    const admin = await caller(['admin']);
    const reopeningId = await f.reopen('2026-11-01', admin, {
      closesAt: new Date('2026-12-12T15:00:00Z'),
    });
    clock = new Date('2026-12-08T15:00:00Z');
    await closeGate('attendance_justifications', 'insert');

    const submitting = f.submitJustification(s.athletes.active, s.coach, {
      fromDate: '2026-11-20',
      toDate: '2026-11-20',
      reason: 'Consulta médica',
    });
    await waitForWaiters(1);
    // The close updates the reopening row: it must wait for the submit's share lock.
    const closing = call('POST', '/api/attendance/months/2026-11/close', admin);
    await waitForWaiters(2);
    await openGate();

    const [submitted, closed] = await Promise.all([submitting, closing]);
    expect(submitted.statusCode).toBe(201);
    expect(closed.statusCode).toBe(204);
    const [row] = await db()
      .select()
      .from(attendanceMonthReopenings)
      .where(eq(attendanceMonthReopenings.id, reopeningId));
    expect(row!.closedBy).toBe(admin.userId);
  });
});
