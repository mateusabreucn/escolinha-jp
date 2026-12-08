import type { StoredRole } from '@escolinha/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_APP_URL, testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { createTestUser } from '../../../test/helpers/test-users.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athletes,
  auditLogs,
  categories,
  disciplines,
  documentTypes,
  locations,
  modalities,
  people,
  technicalLevels,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const IP = '10.9.0.1';
/** The parts of a response body the tests read. */
interface Body {
  id: string;
  error: { code: string; message: string; affectedAthletes: number };
  [field: string]: unknown;
}

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;

const db = () => connection.db;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db });
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

// Every test starts from empty catalogs: tables in foreign key order. audit_logs is append-only,
// so a test looks at its own rows by entity id.
beforeEach(async () => {
  await db().delete(athletes);
  await db().delete(disciplines);
  await db().delete(modalities);
  await db().delete(categories);
  await db().delete(technicalLevels);
  await db().delete(documentTypes);
  await db().delete(locations);
});

interface Caller {
  userId: string;
  cookie: string;
}

let counter = 0;
async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `catalogo-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

type Method = 'GET' | 'POST' | 'PATCH';

function call(method: Method, url: string, who: Caller | null, payload?: unknown) {
  return app.inject({
    method,
    url,
    remoteAddress: IP,
    headers: {
      ...(method === 'GET' ? {} : { origin: TEST_APP_URL }),
      ...(who ? { cookie: `${COOKIE}=${who.cookie}` } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function auditOf(entityId: string) {
  return db().select().from(auditLogs).where(eq(auditLogs.entityId, entityId));
}

async function auditCount() {
  return (await db().select().from(auditLogs)).length;
}

async function aModality(name = 'Corrida', parentId: string | null = null) {
  const [row] = await db().insert(modalities).values({ name, parentId }).returning();
  return row!;
}

interface CatalogCase {
  label: string;
  path: string;
  entity: string;
  rows: () => Promise<unknown[]>;
  /** A valid create body (async: disciplines need a modality). */
  createBody: () => Promise<Record<string, unknown>>;
  /** The fields the response must carry for that body. */
  expectCreated: (body: Record<string, unknown>) => Record<string, unknown>;
  patchBody: Record<string, unknown>;
  expectPatched: Record<string, unknown>;
  /** A body the validation must refuse. */
  invalidBodies: Record<string, unknown>[];
  seed: () => Promise<{ id: string }>;
}

const CASES: CatalogCase[] = [
  {
    label: 'categories',
    path: '/api/catalogs/categories',
    entity: 'categories',
    rows: () => db().select().from(categories),
    createBody: () => Promise.resolve({ name: 'Sub-14', ageMin: 12, ageMax: 13, position: 2 }),
    expectCreated: () => ({ name: 'Sub-14', ageMin: 12, ageMax: 13, position: 2, active: true }),
    patchBody: { name: 'Sub-14 (regional)', position: 3 },
    expectPatched: { name: 'Sub-14 (regional)', position: 3, ageMin: 12, ageMax: 13 },
    invalidBodies: [{ name: '   ' }, { name: 'a\u0000b' }, { name: 'x'.repeat(201) }],
    seed: async () => {
      const [row] = await db()
        .insert(categories)
        .values({ name: 'Sub-14', ageMin: 12, ageMax: 13, position: 2 })
        .returning();
      return row!;
    },
  },
  {
    label: 'technical levels',
    path: '/api/catalogs/technical-levels',
    entity: 'technical_levels',
    rows: () => db().select().from(technicalLevels),
    createBody: () => Promise.resolve({ name: 'Iniciante', position: 1 }),
    expectCreated: () => ({ name: 'Iniciante', position: 1, active: true }),
    patchBody: { name: 'Base' },
    expectPatched: { name: 'Base', position: 1 },
    invalidBodies: [{ name: '' }, { name: 'a\u0000b' }, { name: 'Iniciante', position: -1 }],
    seed: async () => {
      const [row] = await db()
        .insert(technicalLevels)
        .values({ name: 'Iniciante', position: 1 })
        .returning();
      return row!;
    },
  },
  {
    label: 'modalities',
    path: '/api/catalogs/modalities',
    entity: 'modalities',
    rows: () => db().select().from(modalities),
    createBody: () => Promise.resolve({ name: 'Corrida' }),
    expectCreated: () => ({ name: 'Corrida', parentId: null, active: true }),
    patchBody: { name: 'Provas de pista' },
    expectPatched: { name: 'Provas de pista', parentId: null },
    invalidBodies: [{ name: ' ' }, { name: 'a\u0000b' }, { name: 'Corrida', parentId: 'nao-uuid' }],
    seed: () => aModality(),
  },
  {
    label: 'disciplines',
    path: '/api/catalogs/disciplines',
    entity: 'disciplines',
    rows: () => db().select().from(disciplines),
    createBody: async () => ({
      modalityId: (await aModality('Velocidade')).id,
      name: '100 m',
      measurement: 'time',
      better: 'lower',
    }),
    expectCreated: (body) => ({
      modalityId: body.modalityId,
      name: '100 m',
      measurement: 'time',
      better: 'lower',
      active: true,
      code: null,
      kind: 'individual',
      distanceM: null,
      windMeasured: false,
      official: false,
    }),
    patchBody: { name: '100 m rasos', measurement: 'points', better: 'higher' },
    expectPatched: { name: '100 m rasos', measurement: 'points', better: 'higher' },
    invalidBodies: [
      { modalityId: MISSING_ID, name: '', measurement: 'time', better: 'lower' },
      { modalityId: MISSING_ID, name: '100 m', measurement: 'speed', better: 'lower' },
      { modalityId: MISSING_ID, name: '100 m', measurement: 'time', better: 'faster' },
      { name: '100 m', measurement: 'time', better: 'lower' },
    ],
    seed: async () => {
      const modality = await aModality('Velocidade');
      const [row] = await db()
        .insert(disciplines)
        .values({ modalityId: modality.id, name: '100 m', measurement: 'time', better: 'lower' })
        .returning();
      return row!;
    },
  },
  {
    label: 'document types',
    path: '/api/catalogs/document-types',
    entity: 'document_types',
    rows: () => db().select().from(documentTypes),
    createBody: () =>
      Promise.resolve({
        name: 'Atestado médico',
        requirement: 'competition',
        minorsOnly: false,
        validityMonths: 12,
      }),
    expectCreated: () => ({
      name: 'Atestado médico',
      requirement: 'competition',
      minorsOnly: false,
      validityMonths: 12,
      code: null,
      active: true,
    }),
    patchBody: { requirement: 'enrollment', validityMonths: null, minorsOnly: true },
    expectPatched: {
      name: 'Atestado médico',
      requirement: 'enrollment',
      validityMonths: null,
      minorsOnly: true,
    },
    invalidBodies: [
      { name: '', requirement: 'enrollment' },
      { name: 'Doc', requirement: 'mandatory' },
      { name: 'Doc', requirement: 'enrollment', validityMonths: 0 },
      { name: 'a\u0000b', requirement: 'enrollment' },
    ],
    seed: async () => {
      const [row] = await db()
        .insert(documentTypes)
        .values({ name: 'Atestado médico', requirement: 'competition', validityMonths: 12 })
        .returning();
      return row!;
    },
  },
  {
    label: 'locations',
    path: '/api/catalogs/locations',
    entity: 'locations',
    rows: () => db().select().from(locations),
    createBody: () => Promise.resolve({ name: 'Pista municipal', address: 'Av. Central, 100' }),
    expectCreated: () => ({ name: 'Pista municipal', address: 'Av. Central, 100', active: true }),
    patchBody: { address: null },
    expectPatched: { name: 'Pista municipal', address: null },
    invalidBodies: [
      { name: '' },
      { name: 'a\u0000b' },
      { name: 'Pista', address: 'x'.repeat(301) },
    ],
    seed: async () => {
      const [row] = await db()
        .insert(locations)
        .values({ name: 'Pista municipal', address: 'Av. Central, 100' })
        .returning();
      return row!;
    },
  },
];

describe.each(CASES)('catalogs: $label', (c) => {
  describe('management and admin', () => {
    it.each([['management' as const], ['admin' as const]])(
      'a %s user creates, updates, deactivates and reactivates; every write is audited',
      async (role) => {
        const who = await caller([role]);
        const body = await c.createBody();

        const created = await call('POST', c.path, who, body);
        expect(created.statusCode).toBe(201);
        const item = created.json<Body>();
        expect(item).toMatchObject(c.expectCreated(body));
        expect(item.id).toEqual(expect.any(String));
        expect(await c.rows()).toHaveLength(1);

        const updated = await call('PATCH', `${c.path}/${item.id}`, who, c.patchBody);
        expect(updated.statusCode).toBe(200);
        expect(updated.json<Body>()).toMatchObject(c.expectPatched);

        const off = await call('POST', `${c.path}/${item.id}/deactivate`, who);
        expect(off.statusCode).toBe(200);
        expect(off.json<Body>()).toMatchObject({ id: item.id, active: false });

        const on = await call('POST', `${c.path}/${item.id}/reactivate`, who);
        expect(on.statusCode).toBe(200);
        expect(on.json<Body>()).toMatchObject({ id: item.id, active: true });

        const entries = await auditOf(item.id);
        expect(entries.map((e) => e.action).sort()).toEqual([
          'catalog.create',
          'catalog.deactivate',
          'catalog.reactivate',
          'catalog.update',
        ]);
        for (const entry of entries) {
          expect(entry).toMatchObject({ entity: c.entity, actorUserId: who.userId, ip: IP });
        }
        const update = entries.find((e) => e.action === 'catalog.update');
        expect(JSON.stringify(update?.changes)).toContain('before');
      },
    );

    it('never deletes: a deactivated row stays in the table', async () => {
      const who = await caller(['management']);
      const row = await c.seed();
      const response = await call('POST', `${c.path}/${row.id}/deactivate`, who);
      expect(response.statusCode).toBe(200);
      expect(await c.rows()).toEqual([expect.objectContaining({ id: row.id, active: false })]);
    });

    it('deactivating or reactivating twice answers 200 and audits once', async () => {
      const who = await caller(['management']);
      const row = await c.seed();
      expect((await call('POST', `${c.path}/${row.id}/reactivate`, who)).statusCode).toBe(200);
      expect((await call('POST', `${c.path}/${row.id}/deactivate`, who)).statusCode).toBe(200);
      expect((await call('POST', `${c.path}/${row.id}/deactivate`, who)).statusCode).toBe(200);
      expect((await auditOf(row.id)).map((e) => e.action)).toEqual(['catalog.deactivate']);
    });

    it('answers 404 for an unknown id', async () => {
      const who = await caller(['management']);
      const known = await c.seed();
      expect((await call('PATCH', `${c.path}/${known.id}`, who, {})).statusCode).toBe(200);
      for (const response of [
        await call('PATCH', `${c.path}/${MISSING_ID}`, who, c.patchBody),
        await call('POST', `${c.path}/${MISSING_ID}/deactivate`, who),
        await call('POST', `${c.path}/${MISSING_ID}/reactivate`, who),
      ]) {
        expect(response.statusCode).toBe(404);
        expect(response.json<Body>().error.code).toBe('not_found');
      }
    });

    it('answers 400 for an invalid body and writes nothing', async () => {
      const who = await caller(['management']);
      const before = await auditCount();
      for (const body of c.invalidBodies) {
        const response = await call('POST', c.path, who, body);
        expect(response.statusCode).toBe(400);
      }
      expect(await c.rows()).toHaveLength(0);
      expect(await auditCount()).toBe(before);
    });

    it('trims text inputs', async () => {
      const who = await caller(['management']);
      const body = await c.createBody();
      const padded = { ...body, name: `  ${String(body.name)}  ` };
      const response = await call('POST', c.path, who, padded);
      expect(response.statusCode).toBe(201);
      expect(response.json<Body>().name).toBe(body.name);
    });
  });

  describe('denied access', () => {
    it.each([
      ['coach', ['coach'] as StoredRole[]],
      ['a user with no role', [] as StoredRole[]],
    ])('%s gets 403 on every write and the database is unchanged', async (_label, roles) => {
      const who = await caller(roles);
      const row = await c.seed();
      const rowsBefore = await c.rows();
      const auditBefore = await auditCount();
      const body = await c.createBody();
      const rowsWithBody = await c.rows();

      const responses = [
        await call('POST', c.path, who, body),
        await call('PATCH', `${c.path}/${row.id}`, who, c.patchBody),
        await call('POST', `${c.path}/${row.id}/deactivate`, who),
        await call('POST', `${c.path}/${row.id}/reactivate`, who),
      ];

      for (const response of responses) {
        expect(response.statusCode).toBe(403);
        expect(response.json<Body>().error.code).toBe('forbidden');
      }
      expect(rowsBefore.length).toBeGreaterThan(0);
      expect(await c.rows()).toEqual(rowsWithBody);
      expect(await auditCount()).toBe(auditBefore);
    });

    it('no session gets 401 on every route and the database is unchanged', async () => {
      const row = await c.seed();
      const body = await c.createBody();
      const rowsBefore = await c.rows();
      const auditBefore = await auditCount();
      const responses = [
        await call('GET', c.path, null),
        await call('POST', c.path, null, body),
        await call('PATCH', `${c.path}/${row.id}`, null, c.patchBody),
        await call('POST', `${c.path}/${row.id}/deactivate`, null),
        await call('POST', `${c.path}/${row.id}/reactivate`, null),
      ];
      for (const response of responses) expect(response.statusCode).toBe(401);
      expect(await c.rows()).toEqual(rowsBefore);
      expect(await auditCount()).toBe(auditBefore);
    });
  });

  describe('list', () => {
    it('any session lists the active rows; inactive ones are hidden', async () => {
      const row = await c.seed();
      const manager = await caller(['management']);
      await call('POST', `${c.path}/${row.id}/deactivate`, manager);
      const second = await c.createBody();
      await call('POST', c.path, manager, second);

      for (const roles of [['coach'], [], ['management'], ['admin']] as StoredRole[][]) {
        const who = await caller(roles);
        const response = await call('GET', c.path, who);
        expect(response.statusCode).toBe(200);
        const items = response.json<{ id: string; active: boolean }[]>();
        expect(items).toHaveLength(1);
        expect(items.every((item) => item.active)).toBe(true);
        expect(items.map((item) => item.id)).not.toContain(row.id);
      }
    });

    it('includeInactive=true adds the inactive rows for management and admin', async () => {
      const row = await c.seed();
      const manager = await caller(['management']);
      await call('POST', `${c.path}/${row.id}/deactivate`, manager);

      for (const role of ['management', 'admin'] as const) {
        const response = await call('GET', `${c.path}?includeInactive=true`, await caller([role]));
        expect(response.statusCode).toBe(200);
        expect(response.json<Body>()).toEqual([
          expect.objectContaining({ id: row.id, active: false }),
        ]);
      }
    });

    it.each([
      ['coach', ['coach'] as StoredRole[]],
      ['a user with no role', [] as StoredRole[]],
    ])('includeInactive=true is refused to %s with 403', async (_label, roles) => {
      const response = await call('GET', `${c.path}?includeInactive=true`, await caller(roles));
      expect(response.statusCode).toBe(403);
    });

    it('rejects an invalid includeInactive value with 400', async () => {
      const response = await call(
        'GET',
        `${c.path}?includeInactive=maybe`,
        await caller(['management']),
      );
      expect(response.statusCode).toBe(400);
    });
  });
});

describe('catalogs: categories rules', () => {
  const PATH = '/api/catalogs/categories';

  it('refuses a new range that overlaps an active category', async () => {
    const who = await caller(['management']);
    await call('POST', PATH, who, { name: 'Sub-14', ageMin: 12, ageMax: 13, position: 1 });

    const response = await call('POST', PATH, who, {
      name: 'Sub-16',
      ageMin: 13,
      ageMax: 15,
      position: 2,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('overlapping_range');
    expect(await db().select().from(categories)).toHaveLength(1);
  });

  it('treats a missing bound as open: an open-ended range overlaps a higher one', async () => {
    const who = await caller(['management']);
    await call('POST', PATH, who, { name: 'Adulto', ageMin: 23, ageMax: null, position: 7 });

    const response = await call('POST', PATH, who, {
      name: 'Sub-23',
      ageMin: 20,
      ageMax: 24,
      position: 6,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('overlapping_range');
  });

  it('accepts touching but not overlapping ranges, and ignores inactive categories', async () => {
    const who = await caller(['management']);
    const first = await call('POST', PATH, who, { name: 'Sub-14', ageMin: 12, ageMax: 13 });
    expect(first.statusCode).toBe(201);
    expect(
      (await call('POST', PATH, who, { name: 'Sub-16', ageMin: 14, ageMax: 15 })).statusCode,
    ).toBe(201);
    await call('POST', `${PATH}/${first.json<Body>().id}/deactivate`, who);

    const reuse = await call('POST', PATH, who, { name: 'Sub-14 novo', ageMin: 12, ageMax: 14 });
    expect(reuse.json<Body>().error.code).toBe('overlapping_range');
    const fits = await call('POST', PATH, who, { name: 'Sub-14 novo', ageMin: 11, ageMax: 13 });
    expect(fits.statusCode).toBe(201);
  });

  it('refuses reactivating a category whose range now overlaps an active one', async () => {
    const who = await caller(['management']);
    const old = await call('POST', PATH, who, { name: 'Sub-14', ageMin: 12, ageMax: 13 });
    await call('POST', `${PATH}/${old.json<Body>().id}/deactivate`, who);
    await call('POST', PATH, who, { name: 'Novo', ageMin: 12, ageMax: 13 });

    const response = await call('POST', `${PATH}/${old.json<Body>().id}/reactivate`, who);

    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('overlapping_range');
    const [row] = await db()
      .select()
      .from(categories)
      .where(eq(categories.id, old.json<Body>().id));
    expect(row?.active).toBe(false);
  });

  it('refuses an update that makes the range overlap, and a range with min above max', async () => {
    const who = await caller(['management']);
    await call('POST', PATH, who, { name: 'Sub-14', ageMin: 12, ageMax: 13 });
    const other = await call('POST', PATH, who, { name: 'Sub-18', ageMin: 16, ageMax: 17 });

    const overlap = await call('PATCH', `${PATH}/${other.json<Body>().id}`, who, {
      ageMin: 13,
      confirm: true,
    });
    expect(overlap.statusCode).toBe(400);
    expect(overlap.json<Body>().error.code).toBe('overlapping_range');

    const inverted = await call('PATCH', `${PATH}/${other.json<Body>().id}`, who, {
      ageMin: 18,
      confirm: true,
    });
    expect(inverted.statusCode).toBe(400);
    expect(inverted.json<Body>().error.code).toBe('invalid_range');
    const [row] = await db()
      .select()
      .from(categories)
      .where(eq(categories.id, other.json<Body>().id));
    expect(row).toMatchObject({ ageMin: 16, ageMax: 17 });
  });

  describe('range change confirmation', () => {
    const YEAR = Number(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(
        new Date(),
      ),
    );
    let registration = 1000;

    async function athleteBornAge(
      age: number,
      status: 'active' | 'on_leave' | 'inactive' = 'active',
    ) {
      const [person] = await db()
        .insert(people)
        .values({ fullName: `Atleta ${registration}`, birthDate: `${YEAR - age}-06-15` })
        .returning();
      await db()
        .insert(athletes)
        .values({
          personId: person!.id,
          registrationNumber: registration++,
          status,
          enrolledAt: `${YEAR}-01-10`,
        });
    }

    async function sub14() {
      const who = await caller(['management']);
      const created = await call('POST', PATH, who, {
        name: 'Sub-14',
        ageMin: 12,
        ageMax: 13,
        position: 2,
      });
      return { who, id: created.json<Body>().id };
    }

    it('answers 409 confirmation_required with the count of active athletes who would change', async () => {
      const { who, id } = await sub14();
      // Widening to 14 pulls in the age-14 athletes: 2 active ones count, the inactive one does not.
      await athleteBornAge(14);
      await athleteBornAge(14);
      await athleteBornAge(14, 'inactive');
      await athleteBornAge(12);
      await athleteBornAge(20);
      const auditBefore = await auditOf(id);

      const response = await call('PATCH', `${PATH}/${id}`, who, { ageMax: 14 });

      expect(response.statusCode).toBe(409);
      expect(response.json<Body>().error).toMatchObject({
        code: 'confirmation_required',
        affectedAthletes: 2,
      });
      expect(typeof response.json<Body>().error.message).toBe('string');
      const [row] = await db().select().from(categories).where(eq(categories.id, id));
      expect(row?.ageMax).toBe(13);
      expect(await auditOf(id)).toHaveLength(auditBefore.length);
    });

    it('counts athletes who leave the range too, and not those who stay', async () => {
      const { who, id } = await sub14();
      await athleteBornAge(12);
      await athleteBornAge(12);
      await athleteBornAge(13);

      const response = await call('PATCH', `${PATH}/${id}`, who, { ageMin: 13 });

      expect(response.statusCode).toBe(409);
      expect(response.json<Body>().error.affectedAthletes).toBe(2);
    });

    it('saves with confirm: true and audits the new range', async () => {
      const { who, id } = await sub14();
      await athleteBornAge(14);

      const response = await call('PATCH', `${PATH}/${id}`, who, { ageMax: 14, confirm: true });

      expect(response.statusCode).toBe(200);
      expect(response.json<Body>()).toMatchObject({ ageMin: 12, ageMax: 14 });
      const update = (await auditOf(id)).find((e) => e.action === 'catalog.update');
      expect(update?.entity).toBe('categories');
      expect(JSON.stringify(update?.changes)).toContain('ageMax');
      expect(JSON.stringify(update?.changes)).not.toContain('confirm');
    });

    describe('deactivation', () => {
      const deactivateUrl = (id: string) => `${PATH}/${id}/deactivate`;

      it('answers 409 confirmation_required with the count of active athletes in the category', async () => {
        const { who, id } = await sub14();
        await athleteBornAge(12);
        await athleteBornAge(13);
        await athleteBornAge(13, 'inactive');
        await athleteBornAge(20);
        const auditBefore = await auditOf(id);

        const response = await call('POST', deactivateUrl(id), who);

        expect(response.statusCode).toBe(409);
        expect(response.json<Body>().error).toMatchObject({
          code: 'confirmation_required',
          affectedAthletes: 2,
        });
        const [row] = await db().select().from(categories).where(eq(categories.id, id));
        expect(row?.active).toBe(true);
        expect(await auditOf(id)).toHaveLength(auditBefore.length);
      });

      it('deactivates with confirm: true and audits it', async () => {
        const { who, id } = await sub14();
        await athleteBornAge(12);

        const response = await call('POST', deactivateUrl(id), who, { confirm: true });

        expect(response.statusCode).toBe(200);
        expect(response.json<Body>()).toMatchObject({ id, active: false });
        const entries = await auditOf(id);
        expect(entries.map((e) => e.action)).toContain('catalog.deactivate');
        const entry = entries.find((e) => e.action === 'catalog.deactivate');
        expect(JSON.stringify(entry?.changes)).not.toContain('confirm');
      });

      it('deactivates directly when no active athlete is in the category', async () => {
        const { who, id } = await sub14();
        await athleteBornAge(20);
        await athleteBornAge(12, 'inactive');

        const response = await call('POST', deactivateUrl(id), who);

        expect(response.statusCode).toBe(200);
        expect(response.json<Body>().active).toBe(false);
      });

      it('rejects a non-boolean confirm with 400', async () => {
        const { who, id } = await sub14();
        const response = await call('POST', deactivateUrl(id), who, { confirm: 'yes' });
        expect(response.statusCode).toBe(400);
      });

      it('still refuses a coach with 403 before any count', async () => {
        const { id } = await sub14();
        await athleteBornAge(12);
        const response = await call('POST', deactivateUrl(id), await caller(['coach']), {
          confirm: true,
        });
        expect(response.statusCode).toBe(403);
      });
    });

    it('needs no confirmation when no athlete would change, or for a name or position edit', async () => {
      const { who, id } = await sub14();
      await athleteBornAge(20);

      const range = await call('PATCH', `${PATH}/${id}`, who, { ageMax: 14 });
      const rename = await call('PATCH', `${PATH}/${id}`, who, { name: 'Sub-14 B', position: 5 });
      const same = await call('PATCH', `${PATH}/${id}`, who, { ageMin: 12 });

      expect(range.statusCode).toBe(200);
      expect(rename.statusCode).toBe(200);
      expect(same.statusCode).toBe(200);
    });
  });
});

describe('catalogs: modalities rules', () => {
  const PATH = '/api/catalogs/modalities';

  it('creates a child under a top-level modality', async () => {
    const who = await caller(['management']);
    const parent = await aModality('Corrida');

    const response = await call('POST', PATH, who, { name: 'Velocidade', parentId: parent.id });

    expect(response.statusCode).toBe(201);
    expect(response.json<Body>()).toMatchObject({ name: 'Velocidade', parentId: parent.id });
  });

  it('refuses a third level with 400 invalid_parent', async () => {
    const who = await caller(['management']);
    const parent = await aModality('Corrida');
    const child = await aModality('Velocidade', parent.id);

    const response = await call('POST', PATH, who, { name: '100 m rasos', parentId: child.id });

    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('invalid_parent');
    expect(await db().select().from(modalities)).toHaveLength(2);
  });

  it('refuses an unknown parent', async () => {
    const who = await caller(['management']);
    const response = await call('POST', PATH, who, { name: 'Velocidade', parentId: MISSING_ID });
    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('invalid_parent');
  });

  it('refuses an update that would create a third level or a self-parent', async () => {
    const who = await caller(['management']);
    const top = await aModality('Corrida');
    const child = await aModality('Velocidade', top.id);
    const other = await aModality('Campo');

    // top has a child: it cannot become one itself.
    const nest = await call('PATCH', `${PATH}/${top.id}`, who, { parentId: other.id });
    // child under a child.
    const grandchild = await call('PATCH', `${PATH}/${other.id}`, who, { parentId: child.id });
    const self = await call('PATCH', `${PATH}/${other.id}`, who, { parentId: other.id });

    for (const response of [nest, grandchild, self]) {
      expect(response.statusCode).toBe(400);
      expect(response.json<Body>().error.code).toBe('invalid_parent');
    }
    const [row] = await db().select().from(modalities).where(eq(modalities.id, top.id));
    expect(row?.parentId).toBeNull();
  });

  it('moves a childless modality under another, and back to the top with null', async () => {
    const who = await caller(['management']);
    const top = await aModality('Corrida');
    const leaf = await aModality('Saltos');

    const moved = await call('PATCH', `${PATH}/${leaf.id}`, who, { parentId: top.id });
    expect(moved.json<Body>()).toMatchObject({ parentId: top.id });
    const back = await call('PATCH', `${PATH}/${leaf.id}`, who, { parentId: null });
    expect(back.json<Body>()).toMatchObject({ parentId: null });
  });
});

describe('catalogs: disciplines rules', () => {
  const PATH = '/api/catalogs/disciplines';

  it('refuses an unknown modality with 400 invalid_modality', async () => {
    const who = await caller(['management']);
    const response = await call('POST', PATH, who, {
      modalityId: MISSING_ID,
      name: '100 m',
      measurement: 'time',
      better: 'lower',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('invalid_modality');
    expect(await db().select().from(disciplines)).toHaveLength(0);
  });

  it('refuses moving a discipline to an unknown modality', async () => {
    const who = await caller(['management']);
    const modality = await aModality('Velocidade');
    const created = await call('POST', PATH, who, {
      modalityId: modality.id,
      name: '100 m',
      measurement: 'time',
      better: 'lower',
    });
    const response = await call('PATCH', `${PATH}/${created.json<Body>().id}`, who, {
      modalityId: MISSING_ID,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<Body>().error.code).toBe('invalid_modality');
  });

  const kindOf = async (id: string) => {
    const [row] = await db().select().from(disciplines).where(eq(disciplines.id, id));
    return row?.kind;
  };

  async function aDiscipline(who: Caller, measurement: 'time' | 'points') {
    const modality = await aModality('Velocidade');
    const response = await call('POST', PATH, who, {
      modalityId: modality.id,
      name: 'Prova',
      measurement,
      better: measurement === 'time' ? 'lower' : 'higher',
    });
    expect(response.statusCode).toBe(201);
    return response.json<Body>();
  }

  it.each([
    ['points', 'combined'],
    ['time', 'individual'],
  ] as const)('creates a %s discipline as %s', async (measurement, kind) => {
    const created = await aDiscipline(await caller(['management']), measurement);

    expect(await kindOf(created.id)).toBe(kind);
  });

  it.each([
    ['time', 'points', 'combined'],
    ['points', 'distance', 'individual'],
  ] as const)('changing %s to %s makes the discipline %s', async (from, to, kind) => {
    const who = await caller(['management']);
    const created = await aDiscipline(who, from);

    const response = await call('PATCH', `${PATH}/${created.id}`, who, { measurement: to });

    expect(response.statusCode).toBe(200);
    expect(await kindOf(created.id)).toBe(kind);
  });

  it.each([
    ['a rename', { name: '4x75 m misto' }],
    ['another measurement that is not points', { measurement: 'distance' }],
  ])('keeps a relay a relay after %s', async (_label, patch) => {
    const who = await caller(['management']);
    const modality = await aModality('Velocidade');
    const [relay] = await db()
      .insert(disciplines)
      .values({
        modalityId: modality.id,
        name: '4x75 m',
        measurement: 'time',
        better: 'lower',
        kind: 'relay',
      })
      .returning();

    const response = await call('PATCH', `${PATH}/${relay!.id}`, who, patch);

    expect(response.statusCode).toBe(200);
    expect(await kindOf(relay!.id)).toBe('relay');
  });
});

describe('catalogs: pt-BR messages', () => {
  it('answers a refusal with a pt-BR message', async () => {
    const who = await caller(['coach']);
    const response = await call('POST', '/api/catalogs/locations', who, { name: 'Pista' });
    expect(response.json<Body>().error.message).toBe('Você não tem permissão para isso.');
  });

  it('answers an overlapping range with a pt-BR message', async () => {
    const who = await caller(['management']);
    await call('POST', '/api/catalogs/categories', who, { name: 'A', ageMin: 1, ageMax: 5 });
    const response = await call('POST', '/api/catalogs/categories', who, {
      name: 'B',
      ageMin: 3,
      ageMax: 8,
    });
    expect(response.json<Body>().error.message).toMatch(/faixa/i);
  });
});
