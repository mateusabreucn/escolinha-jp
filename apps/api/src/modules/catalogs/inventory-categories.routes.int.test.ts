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
  athleteGuardians,
  athletes,
  auditLogs,
  inventoryCategories,
  people,
} from '../../db/schema/index.js';
import { createSession } from '../auth/auth.service.js';

const PASSWORD = 'Senha-Senha-1';
const COOKIE = 'jp_session';
const IP = '10.9.0.1';
const PATH = '/api/catalogs/inventory-categories';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const SEEDED_NAMES = ['Uniformes', 'Material de treino', 'Material de prova', 'Outros'];

interface CategoryBody {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  error: { code: string; message: string };
}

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

async function resetInventoryCategoriesToSeed() {
  await db().delete(inventoryCategories);
  await db()
    .insert(inventoryCategories)
    .values([
      { name: 'Uniformes', sortOrder: 1, active: true },
      { name: 'Material de treino', sortOrder: 2, active: true },
      { name: 'Material de prova', sortOrder: 3, active: true },
      { name: 'Outros', sortOrder: 4, active: true },
    ]);
}

let counter = 0;
let regSeq = 5000;

interface Caller {
  userId: string;
  cookie: string;
}

async function caller(roles: StoredRole[]): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inv-cat-${counter++}@example.org`,
    password: PASSWORD,
    roles,
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

async function athleteCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inv-cat-athlete-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  await db().insert(athletes).values({
    personId: user.personId,
    registrationNumber: regSeq++,
    status: 'active',
    enrolledAt: '2026-01-10',
  });
  const session = await createSession(db(), user.id, { ip: null, userAgent: null });
  return { userId: user.id, cookie: session.token };
}

async function guardianCaller(): Promise<Caller> {
  const user = await createTestUser(db(), {
    email: `inv-cat-guardian-${counter++}@example.org`,
    password: PASSWORD,
    roles: [],
  });
  const [childPerson] = await db()
    .insert(people)
    .values({ fullName: `Atleta Filho ${counter}`, birthDate: '2012-05-01' })
    .returning();
  const [childAthlete] = await db()
    .insert(athletes)
    .values({
      personId: childPerson!.id,
      registrationNumber: regSeq++,
      status: 'active',
      enrolledAt: '2026-01-10',
    })
    .returning();
  await db().insert(athleteGuardians).values({
    athleteId: childAthlete!.id,
    guardianPersonId: user.personId,
    relationship: 'mother',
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

describe('catalogs: inventory-categories (seeded defaults)', () => {
  it('lists the four seeded defaults from migration 0012 in sortOrder for management and admin', async () => {
    for (const role of ['management', 'admin'] as const) {
      const response = await call('GET', PATH, await caller([role]));
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const rows = response.json<CategoryBody[]>();
      expect(rows.map((r) => r.name)).toEqual(SEEDED_NAMES);
      expect(rows.map((r) => r.sortOrder)).toEqual([1, 2, 3, 4]);
      expect(rows.every((r) => r.active)).toBe(true);
    }
  });
});

describe('catalogs: inventory-categories (CRUD and access control)', () => {
  beforeEach(async () => {
    await resetInventoryCategoriesToSeed();
  });

  describe('denied access (inventoryCategories.* — coaches and family NEVER)', () => {
    it('no session gets 401 on every route and the database is unchanged', async () => {
      const [existing] = await db().select().from(inventoryCategories).limit(1);
      const rowsBefore = await db().select().from(inventoryCategories);
      const auditBefore = await auditCount();

      const responses = [
        await call('GET', PATH, null),
        await call('GET', `${PATH}?includeInactive=true`, null),
        await call('POST', PATH, null, { name: 'Calçados' }),
        await call('PATCH', `${PATH}/${existing!.id}`, null, { name: 'Renomeada' }),
        await call('POST', `${PATH}/${existing!.id}/deactivate`, null),
        await call('POST', `${PATH}/${existing!.id}/reactivate`, null),
      ];

      for (const response of responses) {
        expect(response.statusCode).toBe(401);
      }
      expect(await db().select().from(inventoryCategories)).toEqual(rowsBefore);
      expect(await auditCount()).toBe(auditBefore);
    });

    it.each([
      ['coach', () => caller(['coach'])],
      ['athlete', () => athleteCaller()],
      ['guardian', () => guardianCaller()],
      ['a user with no role', () => caller([])],
    ])(
      '%s gets 403 on EVERY route including GET list and the database is unchanged',
      async (_label, makeCaller) => {
        const who = await makeCaller();
        const [existing] = await db().select().from(inventoryCategories).limit(1);
        const rowsBefore = await db().select().from(inventoryCategories);
        const auditBefore = await auditCount();

        const responses = [
          await call('GET', PATH, who),
          await call('GET', `${PATH}?includeInactive=true`, who),
          await call('POST', PATH, who, { name: 'Calçados' }),
          await call('PATCH', `${PATH}/${existing!.id}`, who, { name: 'Renomeada' }),
          await call('POST', `${PATH}/${existing!.id}/deactivate`, who),
          await call('POST', `${PATH}/${existing!.id}/reactivate`, who),
        ];

        for (const response of responses) {
          expect(response.statusCode).toBe(403);
          expect(response.json<CategoryBody>().error.code).toBe('forbidden');
        }
        expect(await db().select().from(inventoryCategories)).toEqual(rowsBefore);
        expect(await auditCount()).toBe(auditBefore);
      },
    );
  });

  describe('management and admin', () => {
    it.each([['management' as const], ['admin' as const]])(
      'a %s user creates, renames, deactivates and reactivates; every write is audited',
      async (role) => {
        const who = await caller([role]);

        const created = await call('POST', PATH, who, { name: '  Calçados  ' });
        expect(created.statusCode).toBe(201);
        const item = created.json<CategoryBody>();
        expect(item).toMatchObject({ name: 'Calçados', sortOrder: 5, active: true });

        const updated = await call('PATCH', `${PATH}/${item.id}`, who, {
          name: 'Tênis e sapatilhas',
          sortOrder: 10,
        });
        expect(updated.statusCode).toBe(200);
        expect(updated.json<CategoryBody>()).toMatchObject({
          id: item.id,
          name: 'Tênis e sapatilhas',
          sortOrder: 10,
          active: true,
        });

        const off = await call('POST', `${PATH}/${item.id}/deactivate`, who);
        expect(off.statusCode).toBe(200);
        expect(off.json<CategoryBody>()).toMatchObject({ id: item.id, active: false });

        // Inactive hidden by default, shown with includeInactive=true
        const activeOnly = await call('GET', PATH, who);
        expect(activeOnly.json<CategoryBody[]>().map((r) => r.id)).not.toContain(item.id);
        const withInactive = await call('GET', `${PATH}?includeInactive=true`, who);
        expect(withInactive.json<CategoryBody[]>().map((r) => r.id)).toContain(item.id);

        // Idempotent deactivate does not write a second audit row
        expect((await call('POST', `${PATH}/${item.id}/deactivate`, who)).statusCode).toBe(200);

        const on = await call('POST', `${PATH}/${item.id}/reactivate`, who);
        expect(on.statusCode).toBe(200);
        expect(on.json<CategoryBody>()).toMatchObject({ id: item.id, active: true });

        const entries = await auditOf(item.id);
        expect(entries.map((e) => e.action).sort()).toEqual([
          'catalog.create',
          'catalog.deactivate',
          'catalog.reactivate',
          'catalog.update',
        ]);
        for (const entry of entries) {
          expect(entry).toMatchObject({
            entity: 'inventory_categories',
            actorUserId: who.userId,
            ip: IP,
          });
        }
      },
    );

    it('rejects duplicate names on create and rename with 409', async () => {
      const who = await caller(['management']);

      const dupCreate = await call('POST', PATH, who, { name: 'Uniformes' });
      expect(dupCreate.statusCode).toBe(409);

      const created = await call('POST', PATH, who, { name: 'Acessórios' });
      expect(created.statusCode).toBe(201);
      const id = created.json<CategoryBody>().id;

      const dupRename = await call('PATCH', `${PATH}/${id}`, who, { name: 'Uniformes' });
      expect(dupRename.statusCode).toBe(409);
    });

    it('rejects invalid input with 400 and unknown ids with 404', async () => {
      const who = await caller(['management']);

      for (const body of [{ name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }]) {
        expect((await call('POST', PATH, who, body)).statusCode).toBe(400);
      }

      expect((await call('PATCH', `${PATH}/${MISSING_ID}`, who, { name: 'Nova' })).statusCode).toBe(
        404,
      );
      expect((await call('POST', `${PATH}/${MISSING_ID}/deactivate`, who)).statusCode).toBe(404);
      expect((await call('POST', `${PATH}/${MISSING_ID}/reactivate`, who)).statusCode).toBe(404);
    });
  });
});
