import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { attendanceFixtures, type SessionBody } from '../../../test/helpers/attendance-fixtures.js';
import { errorOf, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { fixtures, multipartForm, type FormPart } from '../../../test/helpers/files.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  attendanceJustifications,
  attendanceMonthReopenings,
  auditLogs,
  files,
  userRoles,
} from '../../db/schema/index.js';

// Justifications of absence (M6-D11, D14, D15, D19; M6 spec §5): submit with an attachment, the
// athlete's list, the decider's queue, accept or refuse, cancel, the file, and the effect on the
// roll call read. Reasons, notes and file names are health tier: never in audit values or errors.

/** 12:00 in Rio Verde on Tuesday 2026-12-01: November is still open (it closes after day 5). */
const NOW = new Date('2026-12-01T15:00:00Z');
const TODAY = '2026-12-01';
/** 12:00 in Rio Verde on 2026-12-07: November is closed. */
const LATER = new Date('2026-12-07T15:00:00Z');
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const COOKIE = 'jp_session';

/** Texts the tests look for: none may reach an audit value, an error body or a log. */
const REASON = 'Motivo-rastreado cirurgia no joelho';
const NOTE = 'Nota-rastreada atestado ilegível';
const FILE_NAME = 'atestado-rastreado.pdf';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let laterApp: FastifyInstance;
let storageDir: string;
const db = () => connection.db;

const f = attendanceFixtures(db, () => app, 'att-just');
const { caller, call } = f;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-justifications-'));
  const config = testConfig(database.url, { storageDriver: 'local', localStorageDir: storageDir });
  app = await buildApp({ config, db: connection.db, now: () => NOW });
  laterApp = await buildApp({ config, db: connection.db, now: () => LATER });
});

// A month takes one open reopening at a time: each test makes its own.
afterEach(async () => {
  await db().delete(attendanceMonthReopenings);
});

afterAll(async () => {
  await laterApp.close();
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

// Shapes

interface Person {
  userId: string;
  fullName: string;
}

interface JustificationBody {
  id: string;
  athlete: { id: string; fullName: string };
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'pending' | 'accepted' | 'refused' | 'cancelled';
  submittedAt: string;
  submittedBy: Person;
  decidedAt: string | null;
  decidedBy: Person | null;
  decisionNote: string | null;
  file: { originalName: string; mimeType: string; sizeBytes: number } | null;
  canDecide: boolean;
  canCancel: boolean;
}

interface ListBody {
  justifications: JustificationBody[];
}

// Requests

type Reply = Promise<LightMyRequestResponse>;

interface Fields {
  fromDate?: string;
  toDate?: string;
  reason?: string;
}

function submit(
  athleteId: string,
  who: Caller | null,
  fields: Fields,
  file?: { filename: string; content: Buffer; contentType?: string },
  target: FastifyInstance = app,
): Reply {
  const parts: FormPart[] = Object.entries(fields).map(([name, value]) => ({
    name,
    value: value as string,
  }));
  if (file) parts.push({ name: 'file', ...file });
  const { payload, headers } = multipartForm(parts);
  return target.inject({
    method: 'POST',
    url: `/api/athletes/${athleteId}/attendance/justifications`,
    headers: { ...headers, origin: TEST_APP_URL },
    ...(who ? { cookies: { [COOKIE]: who.cookie } } : {}),
    payload,
  });
}

/** `call` against another clock: the same database, the same session cookies. */
function callOn(
  target: FastifyInstance,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  who: Caller,
  payload?: Record<string, unknown>,
): Reply {
  return target.inject({
    method,
    url,
    headers: method === 'GET' ? {} : { origin: TEST_APP_URL },
    cookies: { [COOKIE]: who.cookie },
    ...(payload === undefined ? {} : { payload }),
  });
}

const listOf = (athleteId: string, who: Caller | null): Reply =>
  call('GET', `/api/athletes/${athleteId}/attendance/justifications`, who);
const queue = (who: Caller | null, query = '?status=pending'): Reply =>
  call('GET', `/api/attendance/justifications${query}`, who);
const decide = (id: string, who: Caller | null, body: Record<string, unknown>): Reply =>
  call('POST', `/api/attendance/justifications/${id}/decision`, who, body);
const cancel = (id: string, who: Caller | null): Reply =>
  call('DELETE', `/api/attendance/justifications/${id}`, who);
const download = (id: string, who: Caller | null): Reply =>
  call('GET', `/api/attendance/justifications/${id}/file`, who);

const NOVEMBER = { fromDate: '2026-11-20', toDate: '2026-11-22', reason: REASON };
const TODAY_ONLY = { fromDate: TODAY, toDate: TODAY, reason: REASON };
const pdf = () => ({
  filename: FILE_NAME,
  content: fixtures.pdf(),
  contentType: 'application/pdf',
});

// Fixtures

/**
 * A coached group with one member (with a login) assigned a training today, a linked guardian,
 * a coach of another group and a guardian of another athlete.
 */
async function family() {
  const s = await f.scenario(TODAY);
  const athlete = s.member;
  const guardian = await f.guardianOf(athlete.athleteId);
  const otherCoach = await caller(['coach']);
  await f.createGroup(otherCoach);
  const strangerGuardian = await f.guardianOf(await f.createAthlete());
  return { ...s, athlete, guardian, otherCoach, strangerGuardian };
}

async function submitted(
  athleteId: string,
  who: Caller,
  fields: Fields = NOVEMBER,
  file?: Parameters<typeof submit>[3],
): Promise<JustificationBody> {
  const response = await submit(athleteId, who, fields, file);
  expect(response.statusCode).toBe(201);
  return response.json<JustificationBody>();
}

async function rowOf(id: string) {
  const [row] = await db()
    .select()
    .from(attendanceJustifications)
    .where(eq(attendanceJustifications.id, id));
  return row;
}

async function rowsOf(athleteId: string) {
  return db()
    .select()
    .from(attendanceJustifications)
    .where(eq(attendanceJustifications.athleteId, athleteId));
}

async function auditOf(id: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entity, 'attendance_justification'), eq(auditLogs.entityId, id)))
    .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
}

async function storedObjects(): Promise<number> {
  const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).length;
}

async function fileRows() {
  return db()
    .select({ id: files.id })
    .from(files)
    .where(eq(files.kind, 'attendance_justification'));
}

/** Nothing of a refused request may stay: no row, no file row, no stored object. */
async function snapshot(athleteId: string) {
  return {
    rows: await rowsOf(athleteId),
    files: (await fileRows()).length,
    objects: await storedObjects(),
  };
}

/** The global cap on justifications read at once (see MAX_CONCURRENT_JUSTIFICATION_UPLOADS). */
const UPLOAD_CAPACITY = 3;

/**
 * A submission whose body stops in the middle of its file until the test releases it, as a slow
 * phone upload would. `reading` resolves when the API starts reading the body, which it only does
 * after the permission check and a free slot; it rejects if the API answers before reading.
 */
function stalledSubmission(athleteId: string, who: Caller) {
  const { payload, headers } = multipartForm([
    ...Object.entries(TODAY_ONLY).map(([name, value]) => ({ name, value })),
    { name: 'file', ...pdf(), content: fixtures.pdf(2000) },
  ]);
  const splitAt = payload.length - 500;
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => (markStarted = resolve));
  let first = true;
  const stream = new Readable({
    read() {
      if (!first) return;
      first = false;
      this.push(payload.subarray(0, splitAt));
      markStarted();
    },
  });
  const response = app.inject({
    method: 'POST',
    url: `/api/athletes/${athleteId}/attendance/justifications`,
    headers: { ...headers, origin: TEST_APP_URL },
    cookies: { [COOKIE]: who.cookie },
    payload: stream,
  });
  const answeredEarly = response.then((early) => {
    throw new Error(`answered ${early.statusCode} before reading the body`);
  });
  return {
    reading: Promise.race([started, answeredEarly]),
    finish() {
      stream.push(payload.subarray(splitAt));
      stream.push(null);
      return response;
    },
  };
}

const leaks = (response: LightMyRequestResponse) => {
  for (const tracked of [REASON, NOTE, FILE_NAME, 'rastread']) {
    expect(response.body).not.toContain(tracked);
  }
};

// Submit

describe('POST /athletes/:id/attendance/justifications (submit, M6-D14)', () => {
  it('stores a guardian submission with its file as pending, cancellable by them', async () => {
    const s = await family();
    const response = await submit(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());

    expect(response.statusCode).toBe(201);
    const body = response.json<JustificationBody>();
    expect(body).toMatchObject({
      athlete: { id: s.athlete.athleteId },
      fromDate: '2026-11-20',
      toDate: '2026-11-22',
      reason: REASON,
      status: 'pending',
      submittedAt: NOW.toISOString(),
      submittedBy: { userId: s.guardian.userId },
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
      file: { originalName: FILE_NAME, mimeType: 'application/pdf' },
      canDecide: false,
      canCancel: true,
    });
    const row = await rowOf(body.id);
    expect(row).toMatchObject({ status: 'pending', submittedBy: s.guardian.userId });
    const [file] = await db().select().from(files).where(eq(files.id, row!.fileId!));
    expect(file).toMatchObject({ kind: 'attendance_justification', isPublic: false });
  });

  it('stores a submission without a file from the athlete themself', async () => {
    const s = await family();
    const body = await submitted(s.athlete.athleteId, s.athlete, TODAY_ONLY);
    expect(body).toMatchObject({ status: 'pending', file: null, canCancel: true });
    expect((await rowOf(body.id))?.fileId).toBeNull();
  });

  it('accepts at once a submission by management, decided by its author', async () => {
    const s = await family();
    const manager = await caller(['management']);
    const body = await submitted(s.athlete.athleteId, manager);

    expect(body).toMatchObject({
      status: 'accepted',
      decidedAt: NOW.toISOString(),
      decidedBy: { userId: manager.userId },
      canDecide: true,
      canCancel: false,
    });
  });

  it('accepts at once a submission by a coach of the athlete', async () => {
    const s = await family();
    const body = await submitted(s.athlete.athleteId, s.coach);
    expect(body).toMatchObject({ status: 'accepted', decidedBy: { userId: s.coach.userId } });
  });

  it('answers 400 with a pt-BR message for each period rule, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    const cases = [
      { fromDate: '2026-11-22', toDate: '2026-11-20' },
      { fromDate: '2026-11-01', toDate: '2026-12-02' },
      { fromDate: '2027-01-30', toDate: '2027-02-01' },
      { fromDate: '2026-02-30', toDate: '2026-03-01' },
    ];
    for (const period of cases) {
      const response = await submit(
        s.athlete.athleteId,
        s.guardian,
        { ...period, reason: REASON },
        pdf(),
      );
      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('invalid_justification_period');
      expect(errorOf(response).message).toMatch(/[a-zà-ú]/);
      leaks(response);
    }
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('answers 400 for a missing or too long reason and an unknown part, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    const bodies: Fields[] = [
      { fromDate: TODAY, toDate: TODAY },
      { ...TODAY_ONLY, reason: '   ' },
      { ...TODAY_ONLY, reason: 'x'.repeat(1001) },
    ];
    for (const fields of bodies) {
      const response = await submit(s.athlete.athleteId, s.guardian, fields, pdf());
      expect(response.statusCode).toBe(400);
      leaks(response);
    }
    const extra = await submit(s.athlete.athleteId, s.guardian, {
      ...TODAY_ONLY,
      ['status' as 'reason']: 'accepted',
    });
    expect(extra.statusCode).toBe(400);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('answers 400 file_type_not_allowed for a file that is not PDF, JPEG or PNG, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    const response = await submit(s.athlete.athleteId, s.guardian, TODAY_ONLY, {
      filename: FILE_NAME,
      content: fixtures.html(),
      contentType: 'application/pdf',
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('file_type_not_allowed');
    leaks(response);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('answers 400 file_too_large for a file over 10 MB, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    const response = await submit(s.athlete.athleteId, s.guardian, TODAY_ONLY, {
      ...pdf(),
      content: fixtures.pdf(10 * 1024 * 1024),
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toMatchObject({
      code: 'file_too_large',
      message: 'O arquivo passa do limite de 10 MB.',
    });
    leaks(response);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('counts a line break sent as CRLF, as browsers do, as one character and stores \\n', async () => {
    const s = await family();
    // 1000 characters as the panel counts them, in ten lines of the widest (3 bytes each).
    const reason = Array.from({ length: 10 }, (_, line) => '€'.repeat(line === 9 ? 100 : 99)).join(
      '\n',
    );
    expect(reason).toHaveLength(1000);

    const body = await submitted(s.athlete.athleteId, s.guardian, {
      ...TODAY_ONLY,
      reason: reason.replaceAll('\n', '\r\n'),
    });

    expect(body.reason).toBe(reason);
    expect((await rowOf(body.id))?.reason).toBe(reason);
  });

  it('accepts a PNG and a JPEG attachment', async () => {
    const s = await family();
    for (const [content, mimeType] of [
      [fixtures.png(), 'image/png'],
      [fixtures.jpeg(), 'image/jpeg'],
    ] as const) {
      const body = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY, {
        filename: 'foto',
        content,
      });
      expect(body.file?.mimeType).toBe(mimeType);
    }
  });

  it('answers 409 attendance_month_closed for a date in a closed month, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    const response = await submit(
      s.athlete.athleteId,
      s.guardian,
      { fromDate: '2026-10-30', toDate: '2026-11-02', reason: REASON },
      pdf(),
    );

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_month_closed');
    expect(errorOf(response).message).toContain('outubro de 2026');
    leaks(response);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('accepts a date in a closed month while that month is reopened', async () => {
    const s = await family();
    const admin = await caller(['admin']);
    await f.reopen('2026-09-01', admin, { closesAt: new Date('2026-12-05T15:00:00Z') });
    const body = await submitted(s.athlete.athleteId, s.guardian, {
      fromDate: '2026-09-10',
      toDate: '2026-09-10',
      reason: REASON,
    });
    expect(body.status).toBe('pending');
  });

  it('checks every month of the period: a closed one after a reopened one refuses it', async () => {
    const s = await family();
    const admin = await caller(['admin']);
    await f.reopen('2026-09-01', admin, { closesAt: new Date('2026-12-05T15:00:00Z') });
    const before = await snapshot(s.athlete.athleteId);
    const response = await submit(
      s.athlete.athleteId,
      s.guardian,
      { fromDate: '2026-09-30', toDate: '2026-10-02', reason: REASON },
      pdf(),
    );

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('attendance_month_closed');
    expect(errorOf(response).message).toContain('outubro de 2026');
    leaks(response);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('audits a submission during a reopening with every reopening it goes through (M6-D10, D12)', async () => {
    const s = await family();
    const admin = await caller(['admin']);
    const closesAt = new Date('2026-12-05T15:00:00Z');
    const september = await f.reopen('2026-09-01', admin, { closesAt });
    const october = await f.reopen('2026-10-01', admin, { closesAt });
    const period = { fromDate: '2026-09-30', toDate: '2026-10-02', reason: REASON };
    const accepted = await submitted(s.athlete.athleteId, admin, period);
    const pending = await submitted(s.athlete.athleteId, s.guardian, period);
    expect([accepted.status, pending.status]).toEqual(['accepted', 'pending']);

    for (const sent of [accepted, pending]) {
      const [row] = await auditOf(sent.id);
      expect(row!.changes).toMatchObject({
        reopeningIds: { before: null, after: [september, october] },
      });
    }
    const normal = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    const [row] = await auditOf(normal.id);
    expect(row!.changes).not.toHaveProperty('reopeningIds');
  });

  it(`reads at most ${UPLOAD_CAPACITY} justifications at once and answers 429 to the next`, async () => {
    const s = await family();
    const stalled = Array.from({ length: UPLOAD_CAPACITY }, () =>
      stalledSubmission(s.athlete.athleteId, s.guardian),
    );
    await Promise.all(stalled.map((pending) => pending.reading));
    const before = await snapshot(s.athlete.athleteId);
    const extra = await submit(s.athlete.athleteId, s.coach, TODAY_ONLY, pdf());
    // The permission comes first: a caller who may not reach the athlete still gets 404.
    const denied = await submit(s.athlete.athleteId, s.otherCoach, TODAY_ONLY, pdf());
    const during = await snapshot(s.athlete.athleteId);
    // Released before any assertion, so a failure leaves no request hanging.
    const finished = await Promise.all(stalled.map((pending) => pending.finish()));

    expect(extra.statusCode).toBe(429);
    expect(errorOf(extra).code).toBe('rate_limited');
    leaks(extra);
    expect(denied.statusCode).toBe(404);
    expect(during).toEqual(before);
    expect(finished.map((response) => response.statusCode)).toEqual([201, 201, 201]);
    expect((await submit(s.athlete.athleteId, s.guardian, TODAY_ONLY)).statusCode).toBe(201);
  });

  it('answers 401 without a session and 404 to outsiders, storing nothing', async () => {
    const s = await family();
    const before = await snapshot(s.athlete.athleteId);
    expect((await submit(s.athlete.athleteId, null, TODAY_ONLY, pdf())).statusCode).toBe(401);
    for (const who of [s.otherCoach, s.strangerGuardian, await caller([])]) {
      const response = await submit(s.athlete.athleteId, who, TODAY_ONLY, pdf());
      expect(response.statusCode).toBe(404);
    }
    expect((await submit(MISSING_ID, s.guardian, TODAY_ONLY)).statusCode).toBe(404);
    expect(await snapshot(s.athlete.athleteId)).toEqual(before);
  });

  it('answers 404 for an athlete whose person was deleted', async () => {
    const s = await family();
    await f.deletePersonOf(s.athlete.athleteId);
    const manager = await caller(['management']);
    expect((await submit(s.athlete.athleteId, manager, TODAY_ONLY)).statusCode).toBe(404);
    expect(await rowsOf(s.athlete.athleteId)).toEqual([]);
  });
});

// Reads

describe('GET /athletes/:id/attendance/justifications', () => {
  it("lists the athlete's justifications newest first, with flags for the caller", async () => {
    const s = await family();
    const first = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER);
    const second = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    await db()
      .update(attendanceJustifications)
      .set({ submittedAt: new Date('2026-11-30T12:00:00Z') })
      .where(eq(attendanceJustifications.id, first.id));

    const asGuardian = (await listOf(s.athlete.athleteId, s.guardian)).json<ListBody>();
    expect(asGuardian.justifications.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(asGuardian.justifications[0]).toMatchObject({ canDecide: false, canCancel: true });

    const asCoach = await listOf(s.athlete.athleteId, s.coach);
    expect(asCoach.statusCode).toBe(200);
    expect(asCoach.json<ListBody>().justifications[0]).toMatchObject({
      reason: REASON,
      canDecide: true,
      canCancel: false,
    });
  });

  it('answers the athlete list and the queue with cache-control no-store (health data)', async () => {
    const s = await family();
    await submitted(s.athlete.athleteId, s.guardian);
    for (const response of [await listOf(s.athlete.athleteId, s.guardian), await queue(s.coach)]) {
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('answers 401 without a session and 404 to outsiders', async () => {
    const s = await family();
    await submitted(s.athlete.athleteId, s.guardian);
    expect((await listOf(s.athlete.athleteId, null)).statusCode).toBe(401);
    for (const who of [s.otherCoach, s.strangerGuardian]) {
      const response = await listOf(s.athlete.athleteId, who);
      expect(response.statusCode).toBe(404);
      leaks(response);
    }
  });
});

describe('GET /attendance/justifications?status=pending (the decider queue, M6-D19)', () => {
  it('shows management every pending one, oldest first, and a coach only the athletes they coach', async () => {
    const s = await family();
    const other = await family();
    const mine = await submitted(s.athlete.athleteId, s.guardian);
    const theirs = await submitted(other.athlete.athleteId, other.guardian);
    await db()
      .update(attendanceJustifications)
      .set({ submittedAt: new Date('2026-11-29T12:00:00Z') })
      .where(eq(attendanceJustifications.id, mine.id));
    const accepted = await submitted(s.athlete.athleteId, s.coach, TODAY_ONLY);

    const manager = await caller(['management']);
    const all = (await queue(manager)).json<ListBody>().justifications.map((item) => item.id);
    expect(all).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(all).not.toContain(accepted.id);
    expect(all.indexOf(mine.id)).toBeLessThan(all.indexOf(theirs.id));

    const coached = (await queue(s.coach)).json<ListBody>().justifications;
    expect(coached.map((item) => item.id)).toEqual([mine.id]);
    expect(coached[0]).toMatchObject({
      athlete: { id: s.athlete.athleteId },
      canDecide: true,
    });
    expect((await queue(s.otherCoach)).json<ListBody>().justifications).toEqual([]);
  });

  it('answers 401 without a session, 403 to family and 400 for another status', async () => {
    const s = await family();
    expect((await queue(null)).statusCode).toBe(401);
    expect((await queue(s.guardian)).statusCode).toBe(403);
    expect((await queue(s.coach, '?status=whatever')).statusCode).toBe(400);
  });
});

describe('justifications of an athlete whose person was deleted (M6-D25)', () => {
  it('leave the queue and answer 404 on file, decision and cancel, changing nothing', async () => {
    const s = await family();
    const kept = await family();
    const gone = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());
    const stays = await submitted(kept.athlete.athleteId, kept.guardian);
    await f.deletePersonOf(s.athlete.athleteId);
    const manager = await caller(['management']);
    const before = await rowOf(gone.id);

    const listed = (await queue(manager)).json<ListBody>().justifications.map((item) => item.id);
    expect(listed).toContain(stays.id);
    expect(listed).not.toContain(gone.id);
    for (const response of [
      await download(gone.id, manager),
      await decide(gone.id, manager, { decision: 'accepted' }),
      await cancel(gone.id, s.guardian),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('justification_not_found');
    }
    expect(await rowOf(gone.id)).toEqual(before);
  });
});

// Decide

describe('POST /attendance/justifications/:id/decision', () => {
  it('guardian submits with a file, the coach accepts, the roll call shows excused (M6-D15)', async () => {
    const s = await family();
    const session = await f.opened(s.assignmentId, s.coach);
    await f.mark(session.id, s.coach, [
      { athleteId: s.athlete.athleteId, status: 'absent', markedAt: NOW.toISOString() },
    ]);
    const sent = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY, pdf());

    const pending = (await f.read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(pending.records[0]).toMatchObject({
      effectiveStatus: 'absent',
      justification: 'pending',
    });

    const response = await decide(sent.id, s.coach, { decision: 'accepted', note: NOTE });
    expect(response.statusCode).toBe(200);
    expect(response.json<JustificationBody>()).toMatchObject({
      status: 'accepted',
      decidedAt: NOW.toISOString(),
      decidedBy: { userId: s.coach.userId },
      decisionNote: NOTE,
      canDecide: true,
    });

    const after = (await f.read(s.assignmentId, s.coach)).json<SessionBody>();
    expect(after.records[0]).toMatchObject({
      status: 'absent',
      effectiveStatus: 'excused',
      justification: 'accepted',
    });
  });

  it('undoes the effect when refused later, and cancelling a pending one drops its badge', async () => {
    const s = await family();
    const session = await f.opened(s.assignmentId, s.coach);
    await f.mark(session.id, s.coach, [
      { athleteId: s.athlete.athleteId, status: 'absent', markedAt: NOW.toISOString() },
    ]);
    const sent = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    await decide(sent.id, s.coach, { decision: 'accepted' });
    const refused = await decide(sent.id, s.coach, { decision: 'refused', note: NOTE });
    expect(refused.statusCode).toBe(200);
    expect(refused.json<JustificationBody>().status).toBe('refused');

    const read = async () => (await f.read(s.assignmentId, s.coach)).json<SessionBody>();
    expect((await read()).records[0]).toMatchObject({
      effectiveStatus: 'absent',
      justification: null,
    });

    const another = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    expect((await read()).records[0]?.justification).toBe('pending');
    expect((await cancel(another.id, s.guardian)).statusCode).toBe(204);
    expect((await read()).records[0]).toMatchObject({
      effectiveStatus: 'absent',
      justification: null,
    });
  });

  it('answers 404 to the coach of another athlete and a guardian of another, changing nothing', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());
    const before = await rowOf(sent.id);
    for (const who of [s.otherCoach, s.strangerGuardian]) {
      const response = await decide(sent.id, who, { decision: 'accepted' });
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('justification_not_found');
    }
    expect((await decide(MISSING_ID, s.coach, { decision: 'accepted' })).statusCode).toBe(404);
    expect(await rowOf(sent.id)).toEqual(before);
    expect((await auditOf(sent.id)).map((row) => row.action)).toEqual([
      'attendance_justification.submit',
    ]);
  });

  it('answers 403 to a reader who does not decide (the guardian), changing nothing', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    const response = await decide(sent.id, s.athlete, { decision: 'accepted' });
    expect(response.statusCode).toBe(403);
    expect((await rowOf(sent.id))?.status).toBe('pending');
  });

  it('answers 409 justification_cancelled for a cancelled one, before the permission check', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    await cancel(sent.id, s.guardian);
    for (const who of [s.coach, s.guardian]) {
      const response = await decide(sent.id, who, { decision: 'accepted' });
      expect(response.statusCode).toBe(409);
      expect(errorOf(response)).toMatchObject({ code: 'justification_cancelled' });
      expect(errorOf(response).message).toMatch(/cancelada/);
    }
    expect((await rowOf(sent.id))?.status).toBe('cancelled');
  });

  it('decides after the close one submitted before it (M6-D11)', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER);
    const response = await callOn(
      laterApp,
      'POST',
      `/api/attendance/justifications/${sent.id}/decision`,
      s.coach,
      { decision: 'accepted' },
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<JustificationBody>()).toMatchObject({
      status: 'accepted',
      decidedAt: LATER.toISOString(),
      canDecide: false,
    });
    const [submitRow, decideRow] = await auditOf(sent.id);
    expect(submitRow!.action).toBe('attendance_justification.submit');
    expect(decideRow!.changes).toMatchObject({ afterClose: { before: null, after: true } });
  });

  it('decides again while its months are open, but not after they close', async () => {
    const s = await family();
    const manager = await caller(['management']);
    const sent = await submitted(s.athlete.athleteId, manager, NOVEMBER);
    expect(sent.status).toBe('accepted');

    const late = await callOn(
      laterApp,
      'POST',
      `/api/attendance/justifications/${sent.id}/decision`,
      manager,
      { decision: 'refused' },
    );
    expect(late.statusCode).toBe(409);
    expect(errorOf(late).code).toBe('attendance_month_closed');
    expect((await rowOf(sent.id))?.status).toBe('accepted');

    const inTime = await decide(sent.id, manager, { decision: 'refused' });
    expect(inTime.statusCode).toBe(200);
    expect((await rowOf(sent.id))?.status).toBe('refused');
  });

  it('decides again after the close while the month is reopened', async () => {
    const s = await family();
    const admin = await caller(['admin']);
    const sent = await submitted(s.athlete.athleteId, admin, {
      fromDate: '2026-11-03',
      toDate: '2026-11-03',
      reason: REASON,
    });
    const reopeningId = await f.reopen('2026-11-01', admin, {
      closesAt: new Date('2026-12-10T15:00:00Z'),
    });
    const response = await callOn(
      laterApp,
      'POST',
      `/api/attendance/justifications/${sent.id}/decision`,
      admin,
      { decision: 'refused' },
    );
    expect(response.statusCode).toBe(200);
    const decideRow = (await auditOf(sent.id)).at(-1)!;
    expect(decideRow.action).toBe('attendance_justification.decide');
    expect(decideRow.changes).toMatchObject({
      reopeningIds: { before: null, after: [reopeningId] },
    });
    expect(decideRow.changes).not.toHaveProperty('afterClose');
  });

  it('offers deciding a decided one again after the close only while its month is reopened', async () => {
    const s = await family();
    const admin = await caller(['admin']);
    const sent = await submitted(s.athlete.athleteId, admin, NOVEMBER);
    const listed = async () => {
      const url = `/api/athletes/${s.athlete.athleteId}/attendance/justifications`;
      return (await callOn(laterApp, 'GET', url, admin)).json<ListBody>().justifications[0];
    };
    expect(await listed()).toMatchObject({ id: sent.id, status: 'accepted', canDecide: false });

    await f.reopen('2026-11-01', admin, { closesAt: new Date('2026-12-10T15:00:00Z') });

    expect(await listed()).toMatchObject({ status: 'accepted', canDecide: true });
  });

  it('answers 400 for an unknown decision or a note over 500 characters', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    for (const body of [
      { decision: 'cancelled' },
      { decision: 'accepted', note: 'x'.repeat(501) },
      {},
    ]) {
      expect((await decide(sent.id, s.coach, body)).statusCode).toBe(400);
    }
    expect((await rowOf(sent.id))?.status).toBe('pending');
  });
});

// Cancel

describe('DELETE /attendance/justifications/:id (cancel)', () => {
  it('lets the submitter cancel their pending one', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    const response = await cancel(sent.id, s.guardian);
    expect(response.statusCode).toBe(204);
    expect(await rowOf(sent.id)).toMatchObject({
      status: 'cancelled',
      decidedBy: null,
      decidedAt: null,
    });
  });

  it('answers 409 justification_decided for an accepted or refused one', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    await decide(sent.id, s.coach, { decision: 'refused' });
    const response = await cancel(sent.id, s.guardian);
    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('justification_decided');
    expect((await rowOf(sent.id))?.status).toBe('refused');
  });

  it('answers 403 to another reader who did not submit it', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    for (const who of [s.athlete, s.coach]) {
      expect((await cancel(sent.id, who)).statusCode).toBe(403);
    }
    expect((await rowOf(sent.id))?.status).toBe('pending');
  });

  it('answers 404 to a submitter who no longer reads the athlete (unlinked guardian, ex-coach)', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    await db()
      .delete(athleteGuardians)
      .where(
        and(
          eq(athleteGuardians.athleteId, s.athlete.athleteId),
          eq(athleteGuardians.guardianPersonId, s.guardian.personId),
        ),
      );
    expect((await cancel(sent.id, s.guardian)).statusCode).toBe(404);
    expect((await rowOf(sent.id))?.status).toBe('pending');

    // A coach whose own submission stays pending: inserted, since theirs is accepted at once.
    const coach = await caller(['coach']);
    await f.justify(s.athlete.athleteId, coach, {
      fromDate: TODAY,
      toDate: TODAY,
      status: 'pending',
    });
    const [own] = (await rowsOf(s.athlete.athleteId)).filter(
      (row) => row.submittedBy === coach.userId,
    );
    await db().delete(userRoles).where(eq(userRoles.userId, coach.userId));
    expect((await cancel(own!.id, coach)).statusCode).toBe(404);
    expect((await rowOf(own!.id))?.status).toBe('pending');
  });

  it('answers 401 without a session and 404 to outsiders', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian);
    expect((await cancel(sent.id, null)).statusCode).toBe(401);
    expect((await cancel(sent.id, s.otherCoach)).statusCode).toBe(404);
    expect((await cancel(MISSING_ID, s.guardian)).statusCode).toBe(404);
    expect((await rowOf(sent.id))?.status).toBe('pending');
  });
});

// File

describe('GET /attendance/justifications/:id/file', () => {
  it('streams the file to its readers, never cached', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());
    for (const who of [s.guardian, s.athlete, s.coach, await caller(['management'])]) {
      const response = await download(sent.id, who);
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('application/pdf');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.rawPayload.equals(fixtures.pdf())).toBe(true);
    }
  });

  it('answers 404 to outsiders and when there is no file', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());
    expect((await download(sent.id, null)).statusCode).toBe(401);
    for (const who of [s.otherCoach, s.strangerGuardian]) {
      const response = await download(sent.id, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('justification_not_found');
    }
    const bare = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    const response = await download(bare.id, s.guardian);
    expect(response.statusCode).toBe(404);
    expect(errorOf(response).code).toBe('justification_file_not_found');
  });
});

// Audit

describe('audit (M6-D14)', () => {
  it('audits submit, decide and cancel on the justification, without the reason, note or file name', async () => {
    const s = await family();
    const sent = await submitted(s.athlete.athleteId, s.guardian, NOVEMBER, pdf());
    await decide(sent.id, s.coach, { decision: 'accepted', note: NOTE });
    const other = await submitted(s.athlete.athleteId, s.guardian, TODAY_ONLY);
    await cancel(other.id, s.guardian);

    const decided = await auditOf(sent.id);
    expect(decided.map((row) => row.action)).toEqual([
      'attendance_justification.submit',
      'attendance_justification.decide',
    ]);
    expect(decided[0]).toMatchObject({ actorUserId: s.guardian.userId });
    expect(decided[0]!.changes).toMatchObject({
      athleteId: { after: s.athlete.athleteId },
      reason: { redacted: true },
      status: { after: 'pending' },
    });
    expect(decided[1]!.changes).toMatchObject({
      status: { before: 'pending', after: 'accepted' },
      note: { redacted: true },
    });
    const cancelled = await auditOf(other.id);
    expect(cancelled.map((row) => row.action)).toEqual([
      'attendance_justification.submit',
      'attendance_justification.cancel',
    ]);
    expect(cancelled[1]!.changes).toMatchObject({
      status: { before: 'pending', after: 'cancelled' },
    });
    for (const row of [...decided, ...cancelled]) {
      const text = JSON.stringify(row.changes);
      for (const tracked of [REASON, NOTE, FILE_NAME, 'rastread']) {
        expect(text).not.toContain(tracked);
      }
    }
  });
});
