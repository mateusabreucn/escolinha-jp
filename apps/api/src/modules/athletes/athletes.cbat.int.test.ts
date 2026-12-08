import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { StoredRole } from '@escolinha/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextCpf } from '../../../test/helpers/enrollment-forms.js';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  auditLogs,
  coaches,
  groupCoaches,
  groupMembers,
  groups,
  people,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

/**
 * Athlete CBAt data (M7-12, M7-D30): CBAt number, inscription validity and SUS card number. The
 * SUS number follows the CPF's rule: a coach never gets the key, and it never reaches the audit
 * log, the application log or an error message.
 */

const NOW = new Date('2026-12-01T15:00:00Z');
const COOKIE = 'jp_session';
const STORED_SUS = '898001160000001';
const NEW_SUS = '706003555000002';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
let storageDir: string;
const logLines: string[] = [];

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  storageDir = await mkdtemp(join(tmpdir(), 'escolinha-athletes-cbat-'));
  app = await buildApp({
    config: testConfig(database.url, {
      storageDriver: 'local',
      localStorageDir: storageDir,
      logLevel: 'trace',
    }),
    db: connection.db,
    now: () => NOW,
    logStream: new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
  await rm(storageDir, { recursive: true, force: true });
});

// Callers and fixtures

interface Caller {
  userId: string;
  personId: string;
  cookie: string;
}

let counter = 0;

async function caller(roles: StoredRole[] = []): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `cbat-${counter++}@example.org`,
    password: 'Senha-Senha-1',
    roles,
  });
  const { token } = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, personId: user.personId, cookie: token };
}

let registrationCounter = 9100;
let cbatCounter = 500000;
const nextCbatNumber = () => String(cbatCounter++);

interface CbatColumns {
  cbatNumber: string | null;
  cbatInscriptionValidUntil: string | null;
  susCardNumber: string | null;
}

async function createAthlete(
  options: { personId?: string; cbat?: Partial<CbatColumns> } = {},
): Promise<{ id: string; personId: string; cbat: CbatColumns }> {
  let personId = options.personId;
  if (!personId) {
    const [person] = await db()
      .insert(people)
      .values({ fullName: `Atleta CBAt ${counter++}`, cpf: nextCpf(), birthDate: '2012-05-10' })
      .returning({ id: people.id });
    personId = person!.id;
  }
  const cbat: CbatColumns = {
    cbatNumber: nextCbatNumber(),
    cbatInscriptionValidUntil: '2026-12-31',
    susCardNumber: STORED_SUS,
    ...options.cbat,
  };
  const [athlete] = await db()
    .insert(athletes)
    .values({
      personId,
      registrationNumber: registrationCounter++,
      enrolledAt: '2026-02-01',
      ...cbat,
    })
    .returning({ id: athletes.id });
  return { id: athlete!.id, personId, cbat };
}

async function guardianOf(athleteId: string, who?: Caller): Promise<Caller> {
  const guardian = who ?? (await caller());
  await db()
    .insert(athleteGuardians)
    .values({ athleteId, guardianPersonId: guardian.personId, relationship: 'mother' });
  return guardian;
}

async function selfOf(): Promise<{
  who: Caller;
  athlete: Awaited<ReturnType<typeof createAthlete>>;
}> {
  const who = await caller();
  return { who, athlete: await createAthlete({ personId: who.personId }) };
}

/** A coach who coaches the athlete through a group they lead (M5-D1). */
async function coachOf(athleteId: string): Promise<Caller> {
  const trainer = await caller(['coach']);
  const [row] = await db()
    .select({ id: coaches.id })
    .from(coaches)
    .where(eq(coaches.userId, trainer.userId));
  const [group] = await db()
    .insert(groups)
    .values({ name: `Grupo ${counter++}` })
    .returning({ id: groups.id });
  await db().insert(groupCoaches).values({ groupId: group!.id, coachId: row!.id, role: 'lead' });
  await db().insert(groupMembers).values({ groupId: group!.id, athleteId, joinedAt: '2026-03-01' });
  return trainer;
}

async function call(method: 'GET' | 'PATCH', url: string, who: Caller | null, body?: unknown) {
  return app.inject({
    method,
    url,
    headers: {
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
    },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

const url = (athleteId: string) => `/api/athletes/${athleteId}/cbat`;

async function stored(athleteId: string): Promise<CbatColumns> {
  const [row] = await db()
    .select({
      cbatNumber: athletes.cbatNumber,
      cbatInscriptionValidUntil: athletes.cbatInscriptionValidUntil,
      susCardNumber: athletes.susCardNumber,
    })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  return row!;
}

async function auditRows(athleteId: string) {
  return db()
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, athleteId), eq(auditLogs.action, 'athlete.cbat_update')))
    .orderBy(asc(auditLogs.id));
}

const errorCode = (response: { json: () => unknown }) =>
  (response.json() as { error: { code: string } }).error.code;

describe('GET /athletes/:id/cbat', () => {
  it('answers 401 without a session', async () => {
    const athlete = await createAthlete();

    const response = await call('GET', url(athlete.id), null);

    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain(STORED_SUS);
  });

  it.each(['admin', 'management'] as const)('gives %s the full view', async (role) => {
    const athlete = await createAthlete();

    const response = await call('GET', url(athlete.id), await caller([role]));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ view: 'full', ...athlete.cbat });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('gives the athlete and a linked guardian the full view', async () => {
    const { who, athlete } = await selfOf();
    const guardian = await guardianOf(athlete.id);

    for (const reader of [who, guardian]) {
      const response = await call('GET', url(athlete.id), reader);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ view: 'full', ...athlete.cbat });
    }
  });

  it('gives a coach of the athlete a view with no susCardNumber key', async () => {
    const athlete = await createAthlete();

    const response = await call('GET', url(athlete.id), await coachOf(athlete.id));

    expect(response.statusCode).toBe(200);
    const body = response.json<Record<string, unknown>>();
    expect(body).not.toHaveProperty('susCardNumber');
    expect(body).toEqual({
      view: 'coach',
      cbatNumber: athlete.cbat.cbatNumber,
      cbatInscriptionValidUntil: athlete.cbat.cbatInscriptionValidUntil,
    });
    expect(response.body).not.toContain(STORED_SUS);
  });

  it('keeps the full view for a coach who is also a guardian of the athlete', async () => {
    const athlete = await createAthlete();
    const trainer = await guardianOf(athlete.id, await coachOf(athlete.id));

    const response = await call('GET', url(athlete.id), trainer);

    expect(response.json()).toEqual({ view: 'full', ...athlete.cbat });
  });

  it('answers 404 to another family, another coach and a user with no role', async () => {
    const athlete = await createAthlete();
    const other = await createAthlete();
    const { who: otherAthlete } = await selfOf();
    const outsiders = [
      await guardianOf(other.id),
      otherAthlete,
      await coachOf(other.id),
      await caller(),
    ];

    for (const outsider of outsiders) {
      const response = await call('GET', url(athlete.id), outsider);
      expect(response.statusCode).toBe(404);
      expect(errorCode(response)).toBe('not_found');
      expect(response.body).not.toContain(STORED_SUS);
    }
  });

  it('answers 404 for an unknown athlete and for a deleted person', async () => {
    const admin = await caller(['admin']);
    const athlete = await createAthlete();
    await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, athlete.personId));

    for (const id of [athlete.id, '00000000-0000-4000-8000-000000000000']) {
      const response = await call('GET', url(id), admin);
      expect(response.statusCode).toBe(404);
      expect(errorCode(response)).toBe('not_found');
    }
  });
});

describe('PATCH /athletes/:id/cbat', () => {
  const change = () => ({
    cbatNumber: nextCbatNumber(),
    cbatInscriptionValidUntil: '2027-12-31',
    susCardNumber: NEW_SUS,
  });

  async function expectUntouched(athlete: { id: string; cbat: CbatColumns }) {
    expect(await stored(athlete.id)).toEqual(athlete.cbat);
    expect(await auditRows(athlete.id)).toEqual([]);
  }

  it('answers 401 without a session and changes nothing', async () => {
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), null, change());

    expect(response.statusCode).toBe(401);
    await expectUntouched(athlete);
  });

  it.each(['admin', 'management'] as const)('lets %s save the three fields', async (role) => {
    const athlete = await createAthlete();
    const body = change();

    const response = await call('PATCH', url(athlete.id), await caller([role]), body);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ view: 'full', ...body });
    expect(await stored(athlete.id)).toEqual(body);
  });

  it('lets the athlete and a linked guardian save', async () => {
    const { who, athlete } = await selfOf();
    const guardian = await guardianOf(athlete.id);

    for (const writer of [who, guardian]) {
      const body = change();
      const response = await call('PATCH', url(athlete.id), writer, body);
      expect(response.statusCode).toBe(200);
      expect(await stored(athlete.id)).toEqual(body);
    }
  });

  it('refuses a coach of the athlete with 403 and changes nothing', async () => {
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), await coachOf(athlete.id), change());

    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('forbidden');
    await expectUntouched(athlete);
  });

  it('answers 404 to another family, another coach and a user with no role', async () => {
    const athlete = await createAthlete();
    const other = await createAthlete();
    const { who: otherAthlete } = await selfOf();
    const outsiders = [
      await guardianOf(other.id),
      otherAthlete,
      await coachOf(other.id),
      await caller(),
    ];

    for (const outsider of outsiders) {
      const response = await call('PATCH', url(athlete.id), outsider, change());
      expect(response.statusCode).toBe(404);
      expect(errorCode(response)).toBe('not_found');
    }
    await expectUntouched(athlete);
  });

  it('answers 404 for a deleted person and changes nothing', async () => {
    const athlete = await createAthlete();
    await db().update(people).set({ deletedAt: NOW }).where(eq(people.id, athlete.personId));

    const response = await call('PATCH', url(athlete.id), await caller(['admin']), change());

    expect(response.statusCode).toBe(404);
    await expectUntouched(athlete);
  });

  it.each([
    ['cbatNumber', '123456789012'],
    ['cbatInscriptionValidUntil', '2028-01-15'],
    ['susCardNumber', NEW_SUS],
  ] as const)('changes only %s when it is the one field sent', async (field, value) => {
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), await caller(['management']), {
      [field]: value,
    });

    expect(response.statusCode).toBe(200);
    expect(await stored(athlete.id)).toEqual({ ...athlete.cbat, [field]: value });
  });

  it.each([null, '', '   '])('clears every field sent as %j', async (empty) => {
    const athlete = await createAthlete();
    const body = { cbatNumber: empty, cbatInscriptionValidUntil: empty, susCardNumber: empty };

    const response = await call('PATCH', url(athlete.id), await caller(['management']), body);

    expect(response.statusCode).toBe(200);
    expect(await stored(athlete.id)).toEqual({
      cbatNumber: null,
      cbatInscriptionValidUntil: null,
      susCardNumber: null,
    });
  });

  it('accepts the SUS number with the spaces printed on the card', async () => {
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), await caller(['management']), {
      susCardNumber: '706 0035 5500 0002',
    });

    expect(response.statusCode).toBe(200);
    expect((await stored(athlete.id)).susCardNumber).toBe(NEW_SUS);
  });

  it.each(['70600355500000', '7060035550000023', '70600355500000a', 'abc'])(
    'answers 400 invalid_sus_card for %s and changes nothing',
    async (susCardNumber) => {
      const athlete = await createAthlete();

      const response = await call('PATCH', url(athlete.id), await caller(['management']), {
        cbatNumber: nextCbatNumber(),
        susCardNumber,
      });

      expect(response.statusCode).toBe(400);
      expect(errorCode(response)).toBe('invalid_sus_card');
      expect(response.body).not.toContain(susCardNumber);
      await expectUntouched(athlete);
    },
  );

  it.each([
    { cbatNumber: '1234567890123' },
    { cbatNumber: '12a4' },
    { cbatInscriptionValidUntil: '2027-02-30' },
    { cbatInscriptionValidUntil: '31/12/2027' },
    // Postgres has no year zero: it must be refused before the database.
    { cbatInscriptionValidUntil: '0000-01-01' },
    { susCardNumber: 706003555000002 },
    { cbatNumber: '1', unknown: true },
    {},
  ])('answers 400 validation_failed for %j and changes nothing', async (body) => {
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), await caller(['management']), body);

    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('validation_failed');
    await expectUntouched(athlete);
  });

  it('answers 409 cbat_number_taken and saves nothing from that request', async () => {
    const owner = await createAthlete();
    const athlete = await createAthlete();

    const response = await call('PATCH', url(athlete.id), await caller(['management']), {
      cbatNumber: owner.cbat.cbatNumber,
      susCardNumber: NEW_SUS,
    });

    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('cbat_number_taken');
    expect(response.body).not.toContain(NEW_SUS);
    await expectUntouched(athlete);
  });

  it('answers 200 and 409 when two athletes save the same number at once', async () => {
    const manager = await caller(['management']);
    const first = await createAthlete();
    const second = await createAthlete();
    const cbatNumber = nextCbatNumber();

    const responses = await Promise.all(
      [first, second].map((athlete) => call('PATCH', url(athlete.id), manager, { cbatNumber })),
    );

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const refused = responses.find((response) => response.statusCode === 409)!;
    expect(errorCode(refused)).toBe('cbat_number_taken');
  });

  it('audits the change with the SUS number redacted, old and new', async () => {
    const manager = await caller(['management']);
    const athlete = await createAthlete();
    const body = change();

    await call('PATCH', url(athlete.id), manager, body);

    const rows = await auditRows(athlete.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: 'athlete', actorUserId: manager.userId });
    expect(rows[0]!.changes).toEqual({
      cbatNumber: { before: athlete.cbat.cbatNumber, after: body.cbatNumber },
      cbatInscriptionValidUntil: { before: '2026-12-31', after: '2027-12-31' },
      susCardNumber: { redacted: true },
    });
    const everyRow = JSON.stringify(await db().select().from(auditLogs));
    expect(everyRow).not.toContain(STORED_SUS);
    expect(everyRow).not.toContain(NEW_SUS);
  });

  it('waits for a concurrent change and audits the value it replaced', async () => {
    const manager = await caller(['management']);
    const athlete = await createAthlete();
    const theirs = nextCbatNumber();
    const mine = nextCbatNumber();
    const gate = postgres(database.url, { max: 2 });
    const other = await gate.reserve();
    try {
      await other`begin`;
      await other`update athletes set cbat_number = ${theirs} where id = ${athlete.id}`;
      const pending = call('PATCH', url(athlete.id), manager, { cbatNumber: mine });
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
      await other`commit`;
      expect((await pending).statusCode).toBe(200);
    } finally {
      other.release();
      await gate.end();
    }

    const rows = await auditRows(athlete.id);
    expect(rows.map((row) => row.changes)).toEqual([
      { cbatNumber: { before: theirs, after: mine } },
    ]);
  });

  it('writes no audit entry when the values sent are the stored ones', async () => {
    const athlete = await createAthlete();

    const response = await call(
      'PATCH',
      url(athlete.id),
      await caller(['management']),
      athlete.cbat,
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ view: 'full', ...athlete.cbat });
    await expectUntouched(athlete);
  });

  it('keeps the SUS number out of the log when the database fails', async () => {
    const athlete = await createAthlete();
    const manager = await caller(['management']);
    await db().execute(
      sql`create function refuse_cbat() returns trigger language plpgsql
          as $$ begin raise exception 'refused for the test'; end $$`,
    );
    await db().execute(
      sql`create trigger refuse_cbat before update on athletes
          for each row execute function refuse_cbat()`,
    );
    try {
      const response = await call('PATCH', url(athlete.id), manager, { susCardNumber: NEW_SUS });

      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain(NEW_SUS);
    } finally {
      await db().execute(sql`drop trigger refuse_cbat on athletes`);
      await db().execute(sql`drop function refuse_cbat()`);
    }
    const log = logLines.join('');
    expect(log).toContain('request failed');
    expect(log).not.toContain(NEW_SUS);
    expect(log).not.toContain(STORED_SUS);
  });
});
