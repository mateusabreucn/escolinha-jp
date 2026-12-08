import { asc, count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../../test/helpers/test-database.js';
import { createTestUser } from '../../test/helpers/test-users.js';
import { createDb, type DbConnection } from './client.js';
import {
  auditLogs,
  categories,
  disciplines,
  documentTypes,
  emailOutbox,
  locations,
  modalities,
  people,
  technicalLevels,
  userRoles,
  users,
  userTokens,
} from './schema/index.js';
import { runSeed } from './seed.js';

const EMAIL = 'mateus@example.org';

describe('seed: bootstrap admin (M3-D11)', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  const db = () => connection.db;

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  // Each test starts from an empty identity: tables in foreign key order. audit_logs is
  // append-only, so the bootstrap rows are told apart by entity id instead.
  beforeEach(async () => {
    await db().delete(emailOutbox);
    await db().delete(userTokens);
    await db().delete(userRoles);
  });

  async function snapshot() {
    const [userCount] = await db().select({ n: count() }).from(users);
    const [personCount] = await db().select({ n: count() }).from(people);
    return {
      users: userCount?.n,
      people: personCount?.n,
      roles: await db().select().from(userRoles).orderBy(asc(userRoles.userId)),
      tokens: await db().select().from(userTokens).orderBy(asc(userTokens.id)),
      outbox: await db().select().from(emailOutbox).orderBy(asc(emailOutbox.id)),
      audit: await db().select().from(auditLogs).orderBy(asc(auditLogs.id)),
    };
  }

  it('does nothing when BOOTSTRAP_ADMIN_EMAIL is not set', async () => {
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: null, name: 'Administrador' },
    });

    expect(result.bootstrapAdmin).toBe('not_configured');
    expect(await snapshot()).toEqual(before);
  });

  it('creates the person, an invited admin, an invite token and queues the invite', async () => {
    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: EMAIL, name: 'Mateus Abreu' },
    });

    expect(result.bootstrapAdmin).toBe('invited');
    const [user] = await db().select().from(users).where(eq(users.email, EMAIL));
    expect(user).toMatchObject({ status: 'invited', passwordHash: null });
    const [person] = await db().select().from(people).where(eq(people.id, user!.personId));
    expect(person?.fullName).toBe('Mateus Abreu');
    expect(await db().select().from(userRoles).where(eq(userRoles.userId, user!.id))).toEqual([
      expect.objectContaining({ role: 'admin', grantedBy: null }),
    ]);
    const tokens = await db().select().from(userTokens).where(eq(userTokens.userId, user!.id));
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.type).toBe('invite');
    const outbox = await db().select().from(emailOutbox).where(eq(emailOutbox.toEmail, EMAIL));
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.template).toBe('invite');
    expect(Object.keys(outbox[0]?.payload as object)).toEqual(['token']);
    const audit = await db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, user!.id))
      .orderBy(asc(auditLogs.id));
    expect(audit.map((row) => [row.action, row.actorUserId])).toEqual([
      ['user.invite', null],
      ['role.grant', null],
    ]);
  });

  it('changes nothing on a second run', async () => {
    await runSeed(database.url, { bootstrapAdmin: { email: 'segunda@example.org', name: 'X' } });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'segunda@example.org', name: 'X' },
    });

    expect(result.bootstrapAdmin).toBe('admin_exists');
    expect(await snapshot()).toEqual(before);
  });

  it('does nothing when another user already holds admin', async () => {
    await createTestUser(db(), {
      email: 'admin-existente@example.org',
      password: 'Senha-Senha-1',
      roles: ['admin'],
    });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'outra@example.org', name: 'Outra' },
    });

    expect(result.bootstrapAdmin).toBe('admin_exists');
    expect(await snapshot()).toEqual(before);
  });

  it('does not take over an existing account with that email', async () => {
    await createTestUser(db(), {
      email: 'ja-existe@example.org',
      password: 'Senha-Senha-1',
      roles: ['coach'],
    });
    const before = await snapshot();

    const result = await runSeed(database.url, {
      bootstrapAdmin: { email: 'ja-existe@example.org', name: 'Ja Existe' },
    });

    expect(result.bootstrapAdmin).toBe('email_taken');
    expect(await snapshot()).toEqual(before);
  });

  it('still seeds the foundation settings without a bootstrap admin', async () => {
    const result = await runSeed(database.url);

    expect(result.bootstrapAdmin).toBe('not_configured');
  });
});

describe('seed: catalog defaults (M4 spec 4.4)', () => {
  let database: TestDatabase;
  let connection: DbConnection;
  const db = () => connection.db;
  const NO_ADMIN = { bootstrapAdmin: { email: null, name: 'Administrador' } };

  beforeAll(async () => {
    database = await startTestDatabase();
    connection = createDb(database.url);
  });

  afterAll(async () => {
    await connection.close();
    await database.stop();
  });

  async function catalogs() {
    return {
      categories: await db().select().from(categories).orderBy(asc(categories.position)),
      levels: await db().select().from(technicalLevels).orderBy(asc(technicalLevels.position)),
      modalities: await db().select().from(modalities).orderBy(asc(modalities.name)),
      documentTypes: await db().select().from(documentTypes).orderBy(asc(documentTypes.name)),
    };
  }

  it('seeds the CBAt categories, four levels, the CBAt catalogue and the document types', async () => {
    await runSeed(database.url, NO_ADMIN);

    const seeded = await catalogs();
    expect(seeded.categories.map((c) => [c.name, c.ageMin, c.ageMax])).toEqual([
      ['Iniciação', null, 11],
      ['Sub-14', 12, 13],
      ['Sub-16', 14, 15],
      ['Sub-18', 16, 17],
      ['Sub-20', 18, 19],
      ['Sub-23', 20, 22],
      ['Adulto', 23, null],
    ]);
    expect(seeded.categories.every((c) => c.active)).toBe(true);
    expect(seeded.levels.map((l) => l.name)).toEqual([
      'Iniciante',
      'Intermediário',
      'Avançado',
      'Alto Rendimento',
    ]);
    const byId = new Map(seeded.modalities.map((m) => [m.id, m.name]));
    const tree = seeded.modalities.map((m) => [m.name, m.parentId ? byId.get(m.parentId) : null]);
    expect(tree).toEqual(
      expect.arrayContaining([
        ['Corrida', null],
        ['Campo', null],
        ['Velocidade', 'Corrida'],
        ['Meio-fundo', 'Corrida'],
        ['Fundo', 'Corrida'],
        ['Barreiras', 'Corrida'],
        ['Saltos', 'Campo'],
        ['Arremessos', 'Campo'],
        ['Obstáculos', 'Corrida'],
        ['Marcha atlética', 'Corrida'],
        ['Revezamentos', 'Corrida'],
        ['Corrida de rua', 'Corrida'],
        ['Lançamentos', 'Campo'],
        ['Provas combinadas', null],
      ]),
    );
    expect(seeded.modalities).toHaveLength(14);
    expect(seeded.documentTypes).toHaveLength(7);
    for (const type of seeded.documentTypes) {
      // The public form shows these names to families: no placeholder note in them.
      expect(type.name.toLowerCase()).not.toContain('a confirmar');
      expect(type.code).toEqual(expect.any(String));
    }
    const medical = seeded.documentTypes.find((t) => t.name.startsWith('Atestado médico'));
    expect(medical).toMatchObject({ requirement: 'competition', validityMonths: 12 });
    const guardian = seeded.documentTypes.find((t) =>
      t.name.startsWith('Documento do responsável'),
    );
    expect(guardian).toMatchObject({ requirement: 'enrollment', minorsOnly: true });
    expect(await db().select().from(disciplines)).toHaveLength(81);
    expect(await db().select().from(locations)).toHaveLength(0);
  });

  it('a second run changes nothing', async () => {
    await runSeed(database.url, NO_ADMIN);
    const before = await catalogs();
    expect(before.categories).toHaveLength(7);

    await runSeed(database.url, NO_ADMIN);

    expect(await catalogs()).toEqual(before);
  });

  it('never overwrites or recreates an edited row', async () => {
    await runSeed(database.url, NO_ADMIN);
    await db()
      .update(categories)
      .set({ name: 'Sub-14 regional', ageMax: 14 })
      .where(eq(categories.name, 'Sub-14'));
    await db()
      .update(technicalLevels)
      .set({ active: false })
      .where(eq(technicalLevels.name, 'Iniciante'));
    await db()
      .update(modalities)
      .set({ name: 'Provas de pista' })
      .where(eq(modalities.name, 'Corrida'));
    await db()
      .update(documentTypes)
      .set({ name: 'Identidade', validityMonths: 60 })
      .where(eq(documentTypes.code, 'athlete_identity'));
    const before = await catalogs();

    await runSeed(database.url, NO_ADMIN);

    const after = await catalogs();
    expect(after).toEqual(before);
    expect(after.categories).toHaveLength(7);
    expect(after.categories.find((c) => c.name === 'Sub-14 regional')?.ageMax).toBe(14);
    expect(after.levels.find((l) => l.name === 'Iniciante')?.active).toBe(false);
    expect(after.modalities).toHaveLength(14);
    expect(after.documentTypes).toHaveLength(7);
  });

  it('adds the defaults of a catalog that is still empty without touching the others', async () => {
    await runSeed(database.url, NO_ADMIN);
    await db().delete(technicalLevels);
    const before = await catalogs();

    await runSeed(database.url, NO_ADMIN);

    const after = await catalogs();
    expect(after.levels).toHaveLength(4);
    expect(after.categories).toEqual(before.categories);
    expect(after.modalities).toEqual(before.modalities);
  });
});
